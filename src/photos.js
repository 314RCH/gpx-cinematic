"use strict";
/* ======================================================================== */
/*  PHOTOS                                                                  */
/* ======================================================================== */
/* Photos come from a local folder; their EXIF can't be rewritten.
   A hand-placed position and the inclusion choice are therefore remembered
   per photo (key: name + size + modification date) in the browser and
   in the .json project: they come back when the same folder is reopened. */
let photos = [];
const PHOTO_MEMO = 'gpxcine.photos';
const photoKey = f => `${f.name}|${f.size}|${f.lastModified}`;
/* The same without the date, which changes when a file is copied. */
const sizeKey = k => String(k).slice(0, String(k).lastIndexOf('|'));
/* When it was shot, by the camera's own clock: tells apart two files of the same name. */
const shotOf = p => p.shot ?? p.wall ?? p.utc ?? null;
const sameShot = (a, b) => a == null || b == null || a === b;
/* What the user decides about a photo or a video, besides its position: the one
   list used by the browser's memory, the project, the safety copy, the mark
   “changed since its export” and undo. A new choice is added here and nowhere
   else. `prop`: its name on the loaded media, when it is not the saved one;
   `ok`: a valid value; `write`, `read`: to and from the file; `clip`: videos
   only; `added`: came after the first exports were marked (see choiceSig). */
const isNum = Number.isFinite, isBool = v => typeof v === 'boolean';
const MEDIA_CHOICES = {
  include:{ ok:isBool },                               // opens in the video
  pass:{ prop:'passD', ok:isNum },                     // which pass of the track
  segs:{ clip:true, ok:v => Array.isArray(v) && v.length > 0, write:(v, p) => SEGS_OUT(p),
         read:v => v.map(([a, b, tr]) => ({ a:+a || 0, b:+b || 1e9, tr:tr || 'fade' })) },
  xd:{ clip:true, ok:isNum },                          // length of the transitions
  ord:{ ok:isNum },                                    // rank inside a stop, or in the BestOf
  reel:{ ok:isBool },                                  // in the strip
  crop:{ ok:v => Array.isArray(v) && v.length === 4 && v.every(isNum) && v[2] > 0 && v[3] > 0 },
  dur:{ ok:isNum },
  cap:{ prop:'caption', ok:v => !!v, read:String },
  vol:{ ok:isNum, added:true },
  look:{ ok:v => Array.isArray(v) && v.length === 4 && v.every(isNum), read:v => lookValue(v), added:true },   // light and colour of a photo (look.js)
  full:{ ok:isBool, added:true },                      // fills the whole frame at its stop, whatever the presentation
  tags:{ clip:true, ok:v => Array.isArray(v) && v.length > 0, read:v => { const L = readTags(v); return L.length ? L : null; }, added:true },   // labels that follow an object (tags.js)
  best:{ ok:isBool, added:true },                      // shown after the film (bestof.js)
};
/* The choices of a loaded media item, or of a saved entry, as they are saved. */
function mediaChoices(p){
  const o = { manual:!!p.manual, lat:p.manual ? p.lat : null, lon:p.manual ? p.lon : null };
  for (const k in MEDIA_CHOICES){
    const c = MEDIA_CHOICES[k], v = p[c.prop || k] ?? p[k] ?? null;
    o[k] = v === null || (c.clip && p.kind === 'photo') ? null : c.write ? c.write(v, p) : v;
  }
  o.ar = isNum(p.ar) && (p.arM || p.arM === undefined && !p.file) ? Math.round(p.ar*1e4)/1e4 : null;
  o.shot = shotOf(p);
  return o;
}
/* Saved choices in one line, '' if there is none: to compare two states. */
function choiceSig(m){
  const v = [m.manual ? m.lat : null, m.manual ? m.lon : null], more = {};
  for (const k in MEDIA_CHOICES) if (!MEDIA_CHOICES[k].added) v.push(m[k] ?? null); else if (m[k] != null) more[k] = m[k];
  if (Object.keys(more).length) v.push(more);
  return v.some(x => x !== null) ? JSON.stringify([m.name, m.extra, ...v]) : '';
}
function readPhotoMemo(){ try { return JSON.parse(localStorage.getItem(PHOTO_MEMO) || '{}'); } catch(e){ return {}; } }
function writePhotoMemo(entries){
  const m = readPhotoMemo();
  for (const e of entries) m[e.key] = { ...mediaChoices(e), tin:e.tin ?? null, tout:e.tout ?? null };   // trim from an older project
  try { localStorage.setItem(PHOTO_MEMO, JSON.stringify(m)); } catch(e){}
}
function applyPhotoMeta(p, m){
  if (!m) return;
  if (m.manual && Number.isFinite(m.lat) && Number.isFinite(m.lon)){ p.lat = m.lat; p.lon = m.lon; p.manual = true; }
  for (const k in MEDIA_CHOICES){ const c = MEDIA_CHOICES[k]; if (c.ok(m[k])) p[c.prop || k] = c.read ? c.read(m[k]) : m[k]; }
  if (!p.segs && (Number.isFinite(m.tin) || Number.isFinite(m.tout))) p.segs = [{ a:m.tin ?? 0, b:m.tout ?? 1e9 }];   // old in/out trim
  if (Number.isFinite(m.ar) && m.ar > 0.05 && m.ar < 20){ p.ar = m.ar; p.arM = true; }   // measured once, kept
}
function SEGS_OUT(p){ return (p.segs && p.segs.length ? p.segs.map(g => Array.isArray(g) ? g : [Math.round(g.a*1000)/1000, Math.round(Math.min(g.b, p.duration || g.b)*1000)/1000, g.tr || null]) : null); }

/* Link to the active track: nearest point, and lateral offset. */
let photoLinkCache = new Map();
/* All passes of the track near a point: on an out-and-back or a loop,
   the same road is traveled several times. A pass = a continuous
   stretch of track within maxD; we keep its nearest point. */
function trackPasses(tk, lon, lat, maxD){
  const S = tk.hooks, kx = Math.cos(lat*D2R) * 111320, ky = 110574, runs = [];
  let cur = null;
  for (let i = 0; i < S.length; i++){
    const off = Math.hypot((S[i].lon - lon)*kx, (S[i].lat - lat)*ky);
    if (off <= maxD){
      if (!cur){ cur = { d:S[i].d, off }; runs.push(cur); }
      else if (off < cur.off){ cur.d = S[i].d; cur.off = off; }
    } else cur = null;
  }
  return runs;
}
/* A media item's time, on a common clock (UTC if possible, otherwise the device's). */
function mediaTime(p, off){
  const utc = p.utc != null ? p.utc : p.wall == null ? null
            : p.tzMin != null ? p.wall - p.tzMin*60e3 : off ? p.wall - off.ms : null;
  return utc != null ? utc : p.wall;
}
const wallDate = ms => { const w = new Date(ms); return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds()); };
/* A video whose exact moment is known (a camera left on the time of home, say)
   shows the same clock as the photos of the day, so both sort together. */
function alignVideoDates(){
  const offs = offsets(), off = offs();
  for (const p of photos)
    if (p.kind === 'video' && p.utc != null) p.date = off ? wallDate(p.utc + off.ms) : p.wall != null ? wallDate(p.wall) : new Date(p.utc);
    else if (p.wall != null && p.tzMin == null && off && offs(p) && offs(p).ms !== off.ms) p.date = wallDate(p.wall - offs(p).ms + off.ms);      // a camera set otherwise
    else if (p.wall != null) p.date = wallDate(p.wall);
}
/* Links each media item to the active track.
   When a media item is near several passes (out-and-back), the nearest
   is not necessarily the right one: for all media at once, we choose the
   passes that respect the chronological order of the shots (a later
   photo is further along the track) while staying as close as possible
   to the track. Dynamic programming over the media sorted by time; going
   backwards is not forbidden (wrong clock) but heavily penalized.
   A manual choice (⇄) always wins. */
function computePhotoLinks(){
  alignVideoDates();
  for (const p of photos) if (p.est){ p.lat = p.lon = null; p.est = null; }     // always worked out afresh
  linkPlacedPhotos();
  if (!track) return;
  // Media without a location: placed from their time, without asking. The
  // estimate follows the reference photos and the clock setting, is never
  // saved, and gives way to a position set by hand (or confirmed with ✓).
  const { found } = positionsFromTime(photos.filter(p => p.lat == null && !p.bad && !p.proposal), true);
  for (const [p, e] of found){
    p.lat = e.lat; p.lon = e.lon; p.est = e.detail;
    photoLinkCache.set(p, { d:e.d, off:0, near:true, passes:[] });
  }
}
function linkPlacedPhotos(){
  photoLinkCache = new Map();
  if (!track) return;
  const maxD = Math.max(1, +$('#photoMaxDist').value || 200), offs = offsets();
  const seq = [];
  for (const p of photos){
    if (p.lat == null) continue;
    const passes = trackPasses(track, p.lon, p.lat, maxD);
    if (!passes.length){
      const s = snapToTrack(p.lon, p.lat);
      photoLinkCache.set(p, { d:s.d, off:haversine({ lon:p.lon, lat:p.lat }, s), near:false, passes:[] });
      continue;
    }
    let cands = passes;
    if (p.passD != null) cands = [passes.reduce((a, b) => Math.abs(b.d - p.passD) < Math.abs(a.d - p.passD) ? b : a)];
    const nearest = cands.reduce((a, b) => b.off < a.off ? b : a);
    photoLinkCache.set(p, { d:nearest.d, off:nearest.off, near:true, passes });
    const t = mediaTime(p, offs(p));
    if (t != null) seq.push({ p, t, cands });
  }
  if (seq.length < 2) return;
  seq.sort((a, b) => a.t - b.t);
  const TOL = 60, BACK = 1e6;                   // tolerance (m) and penalty for going backwards
  const cost = seq.map(s => s.cands.map(() => ({ v:Infinity, from:-1 })));
  seq[0].cands.forEach((c, j) => { cost[0][j].v = c.off; });
  for (let i = 1; i < seq.length; i++)
    seq[i].cands.forEach((c, j) => {
      seq[i-1].cands.forEach((pc, k) => {
        const v = cost[i-1][k].v + c.off + (c.d + TOL < pc.d ? BACK : 0);
        if (v < cost[i][j].v) cost[i][j] = { v, from:k };
      });
    });
  let j = cost[seq.length-1].reduce((b, c, k, arr) => c.v < arr[b].v ? k : b, 0);
  for (let i = seq.length - 1; i >= 0; i--){
    const c = seq[i].cands[j], link = photoLinkCache.get(seq[i].p);
    link.d = c.d; link.off = c.off;
    j = cost[i][j].from;
  }
}
const photoLink = p => photoLinkCache.get(p) || null;
/* A medium that is in the video only once chosen: those of another folder, and
   all of them on a day where the photos wait for a choice (days created since
   that setting exists; older days keep showing everything). */
const waits = p => !!(p.extra || activeEntry()?.wait);
/* Near the track: included unless unchecked. Off track (detour on foot…):
   only if checked by hand; it is shown at the nearest point on the track. */
const photoIncluded = p => { const l = photoLink(p); return !!(l && !p.bad && (l.near ? (p.include ?? !waits(p)) : p.include === true)); };
function includedPhotoLinks(){
  computePhotoLinks();
  if (!$('#showPhotos').checked) return [];
  return photos.filter(photoIncluded).map(p => ({ photo:p, d:photoLink(p).d })).sort((a,b) => a.d - b.d);
}
