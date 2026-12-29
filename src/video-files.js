"use strict";
/* Reads the useful metadata of an MP4/MOV video (position, date), reading
   only the “moov” box. Two possible places for the position:
   moov/meta (QuickTime keys, iPhone and most recent devices:
   com.apple.quicktime.location.ISO6709) and moov/udta/©xyz (Android, older
   formats). The date comes from com.apple.quicktime.creationdate (with time zone);
   failing that, from mvhd (UTC, but often rewritten by export software). */
function wallFromName(name){
  const m = /(?:^|\D)(20\d\d)[-_.]?(\d\d)[-_.]?(\d\d)[-_ T](\d\d)[-_.h]?(\d\d)[-_.m]?(\d\d)(?!\d)/.exec(name);
  if (!m || /^PXL_/i.test(name)) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number), t = Date.UTC(y, mo - 1, d, h, mi, s), D = new Date(t);
  return D.getUTCMonth() === mo - 1 && D.getUTCDate() === d && h < 24 && mi < 60 && s < 60 ? t : null;
}
async function readVideoMeta(file){
  const out = { lat:null, lon:null, utc:null, wall:null, tzMin:null };
  const size = file.size;
  const u8 = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());
  const typeOf = (b, o) => String.fromCharCode(b[o], b[o+1], b[o+2], b[o+3]);
  const u32 = (b, o) => ((b[o]<<24)>>>0) + (b[o+1]<<16) + (b[o+2]<<8) + b[o+3];
  const u64 = (b, o) => u32(b, o)*4294967296 + u32(b, o+4);
  // 1. top-level boxes up to “moov” (often after “mdat”, which we skip)
  let off = 0, moov = null;
  while (off + 8 <= size){
    const h = await u8(off, Math.min(size, off+16));
    let len = u32(h, 0), hdr = 8;
    if (len === 1){ len = u64(h, 8); hdr = 16; } else if (len === 0) len = size - off;
    if (len < hdr) break;
    if (typeOf(h, 4) === 'moov'){ if (len > 64*1024*1024) break; moov = { b: await u8(off, off+len), hdr }; break; }
    off += len;
  }
  if (!moov) return out;
  const B = moov.b, dec = new TextDecoder();
  const text = (o, n) => dec.decode(B.subarray(o, o+n)).replace(/\0+$/, '');
  const kids = (start, end) => {
    const list = []; let o = start;
    while (o + 8 <= end){
      let len = u32(B, o), hdr = 8;
      if (len === 1){ len = u64(B, o+8); hdr = 16; } else if (len === 0) len = end - o;
      if (len < hdr || o + len > end) break;
      list.push({ type:typeOf(B, o+4), o, start:o+hdr, end:o+len });
      o += len;
    }
    return list;
  };
  const setPos = s => {
    const m = /([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(s || '');
    if (m && out.lat == null){ out.lat = +m[1]; out.lon = +m[2]; }
  };
  const setDate = s => {
    const m = /(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|([+-])(\d\d):?(\d\d))?/.exec(s || '');
    if (!m) return;
    out.wall = Date.UTC(+m[1], m[2]-1, +m[3], +m[4], +m[5], +m[6]);
    if (m[7]){ out.tzMin = m[7] === 'Z' ? 0 : (m[8] === '-' ? -1 : 1) * (+m[9]*60 + +m[10]); out.utc = out.wall - out.tzMin*60e3; }
  };
  let mvhdUtc = null;
  for (const b of kids(moov.hdr, B.length)){
    if (b.type === 'mvhd'){
      const secs = B[b.start] === 1 ? u64(B, b.start+4) : u32(B, b.start+4);
      if (secs > 0) mvhdUtc = (secs - 2082844800) * 1000;          // seconds since 1904
    } else if (b.type === 'udta'){
      for (const c of kids(b.start, b.end)){
        if (c.type === '©xyz') setPos(text(c.start+4, u32(B, c.start) >>> 16));
        else if (c.type === 'date') setDate(text(c.start, c.end - c.start));
        else if (c.type === 'loci' && out.lat == null){        // 3GPP: name ending in 0, role, then longitude and latitude in 16.16
          let o = c.start + 6;
          if (B[o] === 0xFE && B[o+1] === 0xFF){ while (o + 1 < c.end && (B[o] || B[o+1])) o += 2; o += 2; } else { while (o < c.end && B[o]) o++; o++; }
          if (o + 9 <= c.end){ const lon = (u32(B, o+1) | 0)/65536, lat = (u32(B, o+5) | 0)/65536; if ((lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180){ out.lat = lat; out.lon = lon; } }
        }
      }
    } else if (b.type === 'meta'){
      // QuickTime “meta”: no version; ISO “meta”: 4 bytes of version/flags
      let st = b.start;
      if (typeOf(B, st+4) !== 'hdlr' && typeOf(B, st+8) === 'hdlr') st += 4;
      const k = kids(st, b.end), keysB = k.find(x => x.type === 'keys'), ilst = k.find(x => x.type === 'ilst');
      const keys = [];
      if (keysB){
        let o = keysB.start + 4; const n = u32(B, o); o += 4;
        for (let i=0; i<n && o+8 <= keysB.end; i++){ const len = u32(B, o); keys.push(text(o+8, len-8)); o += len; }
      }
      if (ilst) for (const it of kids(ilst.start, ilst.end)){
        const key = keys[u32(B, it.o+4) - 1];
        const data = kids(it.start, it.end).find(x => x.type === 'data');
        if (!key || !data) continue;
        const val = text(data.start + 8, data.end - data.start - 8);
        if (key === 'com.apple.quicktime.location.ISO6709') setPos(val);
        else if (key === 'com.apple.quicktime.creationdate') setDate(val);
      }
    }
  }
  // The plain creation date is often that of a copy or an export: a full date
  // and time in the file name (20260813_082744.MP4) comes first. Pixel phones
  // (PXL_…) name their files in UTC and keep a right creation date.
  if (out.utc == null && out.wall == null) out.wall = wallFromName(file.name);
  if (out.utc == null && out.wall == null && mvhdUtc != null) out.utc = mvhdUtc;
  return out;
}

const VIDEO_RE = /\.(mp4|mov|m4v|webm)$/i;
const MEDIA_RE = /\.(jpe?g|png|webp|heic|heif|mp4|mov|m4v|webm)$/i;

/* A photo or video handed over by serve.py: read from its folder piece by piece
   when needed, never copied whole on opening a day. It answers like a File where
   the app reads one (name, size, date, slice, arrayBuffer); for the picture
   itself use fileBlob(), for a player or an <img> mediaUrl(). */
const SERVED_HEAD = 131072;                            // holds the date, place and small picture of a JPEG
class ServedFile {
  constructor(url, name, size, lastModified){ Object.assign(this, { url, name, size, lastModified, head:null }); }
  async get(range){
    for (let k = 0; ; k++){
      let q = null; try { q = await fetch(this.url, range ? { headers:{ Range:`bytes=${range[0]}-${range[1] - 1}` } } : {}); } catch(e){}
      if (q && q.ok) return q;
      if (k === 2 || (q && q.status < 500)) throw Object.assign(new Error(tr`“${this.name}” cannot be read: is the window of the local server still open, and its folder still there?`), { served:true });
      await delay(400);
    }
  }
  async bytes(a, b){
    a = Math.max(0, a); b = Math.min(this.size, b);
    if (a >= b) return new ArrayBuffer(0);
    if (this.head && b <= this.head.byteLength) return this.head.slice(a, b);
    const q = await this.get([a, b]), all = await q.arrayBuffer();
    return q.status === 206 ? all : all.slice(a, b);
  }
  slice(a = 0, b = this.size){ return { arrayBuffer:() => this.bytes(a, b) }; }
  async arrayBuffer(){ return (await this.get()).arrayBuffer(); }
  blob(){ return this.get().then(q => q.blob()); }
  async readHead(){ this.head = await this.bytes(0, SERVED_HEAD); }
}
const fileBlob = async f => f instanceof ServedFile ? f.blob() : f;
const mediaUrl = p => p.url = p.url || (p.file instanceof ServedFile ? p.file.url : URL.createObjectURL(p.file));
/* What exifr reads: the start is enough for a JPEG; other formats may keep it anywhere. */
const exifPart = async f => !(f instanceof ServedFile) ? f : f.head && /\.jpe?g$/i.test(f.name) ? f.head : f.arrayBuffer();

/* A clip's <video> element: duration, dimensions, thumbnail. It is then used
   for playback in the preview and frame-by-frame extraction at export. */
function probeVideo(p){
  if (p.el && p.duration) return Promise.resolve(true);
  return new Promise(res => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    mediaUrl(p);
    let settled = false;
    const done = ok => { if (settled) return; settled = true; clearTimeout(to); res(ok); };
    const to = setTimeout(() => done(false), 10000);
    v.onloadedmetadata = () => {
      p.duration = v.duration; p.vw = v.videoWidth; p.vh = v.videoHeight;
      v.currentTime = Math.min(0.6, v.duration/2);
    };
    v.onseeked = () => {
      if (settled) return;
      try {
        const k = 320 / Math.max(1, v.videoWidth), c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth*k); c.height = Math.round(v.videoHeight*k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(b => { if (b) p.thumb = URL.createObjectURL(b); updateThumbImg(p); }, 'image/jpeg', 0.8);
      } catch(e){}
      v.onseeked = () => { if (!playing && !exporting) refreshPreviewSoon(); };
      p.el = v; done(true);
    };
    v.onerror = () => {
      if (!settled){ markBadVideo(p, v); done(false); }       // nothing could ever be decoded
      else recoverVideo(p, v);                               // error mid-playback
    };
    v.src = p.url;
  });
}
const MEDIA_ERR = { 1:'playback aborted', 2:'network error', 3:'decoding error', 4:'unsupported format' };
function markBadVideo(p, v){
  const e = v && v.error;
  p.bad = true;
  p.badReason = e ? `${tr(MEDIA_ERR[e.code] || '') || 'error ' + e.code}${e.message ? ' — ' + e.message : ''}` : tr('unknown error');
  console.warn('unreadable video', p.name, p.badReason);
  renderPhotoStrip(); updatePhotoInfo();
}
/* A decoder (especially a hardware one, HDR videos) can fail occasionally:
   we recreate the player once before declaring the video unreadable. */
function recoverVideo(p, v){
  if (p.el !== v) return;                                    // player already replaced or released
  v.onerror = null;
  if (p.retried){ markBadVideo(p, v); return; }
  console.warn('video: playback error, retrying', p.name, v.error && v.error.message);
  p.retried = true; p.el = null;
  probeVideo(p).then(ok => { if (!ok) markBadVideo(p, null); else if (!playing && !exporting) refreshPreviewSoon(); });
}
/* Shows the thumbnail as soon as it exists. */
function updateThumbImg(p){
  const m = document.querySelector(`#mediaLane .m[data-key="${CSS.escape(p.key)}"]`);
  if (m && p.thumb) m.style.backgroundImage = `url("${p.thumb}")`;
  if (tab === 'choose') ChooseTab.thumb(p);
}
function pauseAllVideos(){ for (const t of tracks) for (const p of t.media) pauseClip(p); }
function releaseMedia(list){
  for (const p of list || []){
    if (p.bmp) p.bmp.close();
    // detach the listeners BEFORE clearing the source: clearing the source fires
    // an error that would otherwise wrongly mark the video “unreadable”
    for (const v of [p.el, p.el2]) if (v){ v.onerror = v.onseeked = v.onloadedmetadata = null; v.pause(); v.removeAttribute('src'); v.load(); }
    if (p.thumb && p.thumb.startsWith('blob:')) URL.revokeObjectURL(p.thumb);
    if (p.url) URL.revokeObjectURL(p.url);
  }
  reelDrop(list);
  reelDirty = true;
}
