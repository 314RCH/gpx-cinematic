"use strict";
/* Loads photos and videos into the active track. */
async function loadPhotos(files, owner, quiet, extra){
  owner = owner || activeEntry();
  if (!owner){ toast(tr('Select a track first: photos and videos are stored per track.'), true); return; }
  files = [...files].filter(f => MEDIA_RE.test(f.name))
                    .sort((a,b) => a.name.localeCompare(b.name, 'en', {numeric:true}));
  if (!files.length){ if (!quiet) toast(tr('No photos or videos (jpg, png, webp, heic, mp4, mov) in this selection.'), true); return; }
  if (!window.exifr){
    // full build: the “lite” build only reads JPEG and HEIC, not PNG
    try { await loadLib('exifr.full.umd.js', 'exifr@7.1.3/dist/full.umd.js', 'sha384-KrOocIA+lZcNUz2MDavnT/FuX+CbTREJihUi0bp8QUSwhE2AkGTNpv2b7yMbBkx5'); }
    catch(e){ Keep.bar(tr('The dates and positions of the photos could not be read: the “lib” folder is missing and the internet cannot be reached. Reload the page once it is back.'), [['OK']], true); }
  }
  const memo = readPhotoMemo();
  let added = 0, unreadable = 0;
  const list = owner.media;
  setPhotoInfo(tr`Reading ${files.length} file(s)…`);
  for (const f of files){
    const key = photoKey(f);
    if (list.some(p => p.key === key)) continue;
    const kind = VIDEO_RE.test(f.name) ? 'video' : 'photo';
    const p = { key, kind, file:f, name:f.name, lat:null, lon:null, exifGeo:false, exifLat:null, exifLon:null, manual:false, date:null,
                wall:null, tzMin:null, gpsUtc:null, utc:null, proposal:null,
                include:null, thumb:null, bmp:null, el:null, url:null, duration:0, bad:false, caption:null, crop:null, dur:null, extra:extra || null };
    if (kind === 'video'){
      try {
        const m = await readVideoMeta(f);
        if (m.lat != null){ p.lat = p.exifLat = m.lat; p.lon = p.exifLon = m.lon; p.exifGeo = true; }
        p.wall = m.wall; p.tzMin = m.tzMin; p.utc = m.utc;
        if (m.wall != null) p.date = wallDate(m.wall);
        else if (m.utc != null) p.date = new Date(m.utc);
      } catch(e){ unreadable++; console.warn('unreadable video metadata', f.name, e.message); }
      applyPhotoMeta(p, metaFor(memo, owner, key, p));
      list.push(p); added++;
      continue;
    }
    if (window.exifr){
      try {
        const x = await exifr.parse(await exifPart(f), { gps:true, exif:true, tiff:true, xmp:false, icc:false, iptc:false, jfif:false, ihdr:false });
        if (x && Number.isFinite(x.latitude) && Number.isFinite(x.longitude)){
          p.lat = p.exifLat = x.latitude; p.lon = p.exifLon = x.longitude; p.exifGeo = true;
        }
        const dt = x && (x.DateTimeOriginal || x.CreateDate);
        if (dt instanceof Date){
          p.date = dt;
          // camera “wall-clock” time, without time zone (EXIF doesn't give one)
          p.wall = Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate(), dt.getHours(), dt.getMinutes(), dt.getSeconds());
        }
        const off = x && (x.OffsetTimeOriginal || x.OffsetTime);
        if (typeof off === 'string' && /^[+-]\d\d:\d\d$/.test(off))
          p.tzMin = (off[0] === '-' ? -1 : 1) * (+off.slice(1,3)*60 + +off.slice(4,6));
        p.gpsUtc = gpsUtcOf(x); if (x && x.Model) p.cam = String(x.Model).trim();
        // pixel size, corrected for orientation: lets the carousel lay the
        // strip out without decoding a single image
        const ow = x && (x.ExifImageWidth || x.ImageWidth), oh = x && (x.ExifImageHeight || x.ImageHeight);
        const or = x && x.Orientation;
        const turned = typeof or === 'number' ? or >= 5 && or <= 8 : typeof or === 'string' ? /rotate (90|270)/i.test(or) : false;
        if (Number.isFinite(ow) && Number.isFinite(oh) && ow > 0 && oh > 0) p.ar = turned ? oh/ow : ow/oh;
      } catch(e){ unreadable++; console.warn('unreadable EXIF', f.name, e.message); }
    }
    applyPhotoMeta(p, metaFor(memo, owner, key, p));
    list.push(p); added++;
  }
  owner.expectedMedia = 0;
  // videos need their duration before the timeline is computed
  for (const p of list) if (p.kind === 'video' && !p.el && !p.bad){ setPhotoInfo(tr`Preparing ${p.name}…`); await probeVideo(p); }
  if (owner === activeEntry()){ refreshPhotos(); makeThumbs(); }
  renderTrackList();
  if (quiet) return { added, unreadable };
  const geo = list.filter(p => p.lat != null).length, nv = list.filter(p => p.kind === 'video').length;
  const both = list.filter(p => p.manual && p.exifGeo).length;
  toast(added ? tr`${added} media file(s) added to “${owner.title || owner.gpxName}” · ${nv ? nv + ' video(s) · ' : ''}${geo} geotagged` +
                (unreadable ? tr` · unreadable metadata for ${unreadable}` : '') +
                (both ? tr` · ${both} placed by hand even though they have GPS` : '')
              : tr('These files are already loaded for this track.'), unreadable > 0);
}
/* ---------------------------------------------------------------------------
   Placement by time (suggestions to accept).
   1. If a loaded track is timestamped and covers the photo's time, the
      position comes from the GPX. EXIF time has no time zone, so it is
      converted to UTC: EXIF time zone if present, otherwise an offset fitted
      to photos that have a GPS (UTC) time, otherwise an offset typed by hand.
   2. Otherwise, interpolation between the geotagged photos of the active
      track (same clock, so no offset needed), in proportion to time.
      Before the first or after the last reference photo: extrapolation at
      average speed, flagged as such.
   What is sure enough is applied as an estimate (see computePhotoLinks);
   the rest is only suggested.
--------------------------------------------------------------------------- */
function gpsUtcOf(x){
  if (!x || !x.GPSDateStamp || x.GPSTimeStamp == null) return null;
  const dm = String(x.GPSDateStamp).match(/(\d{4})\D(\d\d)\D(\d\d)/);
  if (!dm) return null;
  const ts = Array.isArray(x.GPSTimeStamp) ? x.GPSTimeStamp : String(x.GPSTimeStamp).split(':').map(Number);
  if (ts.length < 3 || ts.some(v => !Number.isFinite(+v))) return null;
  return Date.UTC(+dm[1], +dm[2]-1, +dm[3], +ts[0], +ts[1], Math.floor(+ts[2]));
}
const fmtOffset = ms => { const h = ms/3600e3; return (h >= 0 ? '+' : '−') + fmt(Math.abs(h), Number.isInteger(h) ? 0 : 2) + ' h'; };
/* A camera: whose photos, and which device. Each has its own clock. */
const camOf = p => [p.extra || '', p.cam || ''].filter(Boolean).join(' · ') || '-';
const readClocks = () => { try { return JSON.parse($('#photoClocks').value || '{}') || {}; } catch(e){ return {}; } };
/* For one medium the clock of its camera; without a medium, the general one. */
function offsets(){
  const seen = new Map(), own = readClocks();
  return p => { const k = p ? camOf(p) : ''; if (!seen.has(k)) seen.set(k, cameraOffset(p && k, own)); return seen.get(k); };
}
function cameraOffset(cam, own = {}){
  const v = String((cam && own[cam]) || $('#photoClock').value).trim().replace(',', '.');
  if (v !== '' && Number.isFinite(+v)) return { ms:+v*3600e3, how:tr('entered manually') };
  const fitted = photos.filter(p => p.wall != null && p.gpsUtc != null), mine = cam ? fitted.filter(p => camOf(p) === cam) : fitted;
  const diffs = (mine.length ? mine : fitted).map(p => p.wall - p.gpsUtc).sort((a,b) => a-b);
  if (!diffs.length) return null;
  return { ms: Math.round(diffs[diffs.length >> 1] / 900e3) * 900e3, how:tr`fitted to ${diffs.length} GPS photo(s)` };
}
const photoPos = p => p.lat != null ? { lat:p.lat, lon:p.lon } : p.proposal ? { lat:p.proposal.lat, lon:p.proposal.lon } : null;

/* Positions worked out from time, without applying anything.
   `strict` (applied without confirmation): only the active track, only
   reference photos on the same clock — UTC with UTC, camera time with camera
   time — and at most 3 h before the first or after the last of them. */
const EST_REACH = 3*3600e3;
function positionsFromTime(cands, strict){
  const offs = offsets(), found = new Map();
  // absolute time (UTC) if it can be known, otherwise the camera time:
  // to interpolate, all media only need to share the same clock
  const times = p => {
    const off = offs(p), utc = p.utc != null ? p.utc : p.wall == null ? null
              : p.tzMin != null ? p.wall - p.tzMin*60e3 : off ? p.wall - off.ms : null;
    return { utc, rel: utc != null ? utc : p.wall };
  };
  const refs = !track ? [] : photos
    .filter(p => p.lat != null && !p.est && times(p).rel != null && photoLink(p) && photoLink(p).near)
    .map(p => ({ t:times(p).rel, abs:times(p).utc != null, d:photoLink(p).d })).sort((a,b) => a.t - b.t);
  let noDate = 0, none = 0;
  for (const p of cands){
    const tm = times(p);
    if (tm.rel == null){ noDate++; continue; }
    // 1. a timestamped track covers the photo's time
    const utc = tm.utc;
    if (utc != null){
      const order = strict ? [activeEntry()].filter(Boolean) : [activeEntry(), ...tracks.filter(t => t.id !== activeId)].filter(Boolean);
      const hit = order.find(t => t.track.timed && utc >= t.track.t0 - 300e3 && utc <= t.track.t1 + 300e3);
      if (hit){
        const d = distAtTime(hit.track, clamp(utc, hit.track.t0, hit.track.t1)), s = stateAt(hit.track, d);
        found.set(p, { d, lat:s.lat, lon:s.lon, method:'gpx',
          detail:tr`from the time of GPX “${hit.title || hit.gpxName}”` +
                 (p.utc != null || p.tzMin != null ? tr(' (file time zone)') : tr` (offset ${fmtOffset(offs(p).ms)}, ${offs(p).how})`) });
        continue;
      }
    }
    // 2. between the reference photos of the active track
    const anchors = strict ? refs.filter(a => a.abs === (utc != null)) : refs;
    if (anchors.length >= 2){
      const t = tm.rel, i = anchors.findIndex(a => a.t >= t);
      let d, detail, method = 'photos';
      if (i > 0){
        const a = anchors[i-1], b = anchors[i];
        d = lerp(a.d, b.d, (t - a.t) / ((b.t - a.t) || 1));
        detail = tr('interpolated between two geotagged photos');
      } else {
        const A = anchors[0], B = anchors[anchors.length-1], v = (B.d - A.d) / ((B.t - A.t) || 1);
        const ref = i === 0 ? A : B;
        if (strict && Math.abs(t - ref.t) > EST_REACH){ none++; continue; }     // another day, most likely
        d = clamp(ref.d + v*(t - ref.t), 0, track.total);
        method = 'extrapolated';
        detail = i === 0 ? tr('extrapolated: taken before the first geotagged photo')
                         : tr('extrapolated: taken after the last geotagged photo');
      }
      const s = stateAt(track, d);
      found.set(p, { d, lat:s.lat, lon:s.lon, method, detail });
      continue;
    }
    none++;
  }
  return { found, noDate, none };
}
function proposePhotoPositions(){
  const cands = photos.filter(p => p.lat == null && !p.bad);
  if (!cands.length){ toast(tr('All photos already have a position.')); return; }
  const { found, noDate, none } = positionsFromTime(cands);
  let byGpx = 0, byPhotos = 0, extrap = 0;
  for (const p of cands){
    const e = found.get(p);
    p.proposal = e ? { lat:e.lat, lon:e.lon, method:e.method, detail:e.detail } : null;
    if (e) e.method === 'gpx' ? byGpx++ : e.method === 'extrapolated' ? extrap++ : byPhotos++;
  }
  const n = byGpx + byPhotos + extrap;
  refreshPhotoMarkers(); renderPhotoStrip();
  const parts = [];
  if (byGpx) parts.push(tr`${byGpx} from GPX time`);
  if (byPhotos) parts.push(tr`${byPhotos} between geotagged photos`);
  if (extrap) parts.push(tr`${extrap} extrapolated, to check`);
  if (noDate) parts.push(tr`${noDate} undated`);
  if (none) parts.push(tr`${none} without reference (track not timestamped and fewer than 2 geotagged photos)`);
  toast(n ? tr`${n} position(s) suggested — ${parts.join(', ')}. Accept them in the Photos & videos tab.`
          : tr`No suggestions possible — ${parts.join(', ')}.`, !n);
  if (n && tab !== 'choose') setTab('choose');
}
function acceptProposals(list){
  list = list.filter(p => p.proposal);
  for (const p of list){ p.lat = p.proposal.lat; p.lon = p.proposal.lon; p.manual = true; p.proposal = null; p.est = null; }
  writePhotoMemo(list);
  refreshPhotos();
  toast(tr`${list.length} position(s) accepted`);
}
function rejectProposals(list){
  list.forEach(p => { p.proposal = null; });
  renderPhotoStrip(); refreshPhotoMarkers();
}

/* Revert to the GPS position of a photo that had been placed by hand. */
function useGps(list){
  list = list.filter(p => p.exifGeo);
  for (const p of list){ p.lat = p.exifLat; p.lon = p.exifLon; p.manual = false; }
  writePhotoMemo(list);
  refreshPhotos();
  toast(tr`${list.length} photo(s) moved back to their GPS position`);
}
function setPhotoInfo(txt){ $('#photoInfo').textContent = txt; }
function updateGpsButton(){
  const n = photos.filter(p => p.manual && p.exifGeo).length;
  const b = $('#photoUseGps');
  b.style.display = n ? '' : 'none';
  b.textContent = tr`⌖ Restore GPS positions (${n} placed by hand)`;
}
function updatePhotoInfo(){
  updateGpsButton();
  const e = activeEntry();
  if (!e){ setPhotoInfo(tr('Each track has its own photos and videos: select a track, then load its folder.')); return; }
  if (!photos.length){ setPhotoInfo(tr`No media for “${e.title || e.gpxName}”. Load this track’s photo/video folder.`); return; }
  const geo = photos.filter(p => p.lat != null && !p.est).length, est = photos.filter(p => p.est).length;
  const near = photos.filter(p => { const l = photoLink(p); return l && l.near; }).length;
  const inc = photoPlan.length;
  const nv = photos.filter(p => p.kind === 'video').length;
  setPhotoInfo(tr`“${e.title || e.gpxName}”: ${photos.length - nv} photo(s)${nv ? tr`, ${nv} video(s)` : ''} · ${geo} geotagged${est ? tr` · ${est} placed by time` : ''} · ` +
               tr`${near} near the track · ${inc} in the video` + (warp && warp.extra ? tr` (+${fmt(warp.extra,1)} s of stops)` : ''));
}
/* Everything that depends on the photos: timeline, camera, strip, markers. */
/* A stop added or removed shifts everything after it: the playhead stays at
   the same km, not at the same second, so nothing jumps — not even during
   playback, where the sound is picked up from the new time. */
function keepPlayhead(change){
  const I = TL.intro, TR = TL.travel, u = curT - I;
  let d = null, off = 0;
  if (track && u > 0 && u < TR){ d = distAtProgress(u/TR); off = u - progressForDistance(d)*TR; }
  const past = track && u >= TR ? u - TR : null, was = curT;
  change();
  if (past != null) curT = TL.intro + TL.travel + past;
  else if (d != null){
    const T2 = TL.travel, t0 = progressForDistance(d)*T2;
    curT = TL.intro + (Math.abs(distAtProgress((t0 + off)/T2) - d) < 1 ? t0 + off : t0);
  }
  curT = clamp(curT, 0, TL.total);
  if (playing && Math.abs(curT - was) > 0.02){ laReset(curT); musicRestart(); }
}
function refreshPhotos(){
  keepPlayhead(rebuildMotion);
  renderPhotoStrip(); refreshPhotoMarkers(); updatePhotoInfo();
  if (!exporting) renderPreview();
}
/* ---- placing by the playhead, the timeline or a drop ----
   `picked`: the medium that key P places; after each one the next in the
   list is picked, so a whole series is placed in a single playback. */
var picked = null, dragMedia = null, laneDirty = true, laneDrag = null;
function pickMedia(p){
  picked = p;
  for (const el of $$('#mediaLane .m')) el.classList.toggle('sel', !!p && el.dataset.key === p.key);
}
/* At km d of the track. The pass is recorded too: on an out-and-back, the
   place alone would not say which way. */
function placeAt(p, d){
  if (!track || exporting || p.bad) return;
  d = clamp(d, 0, track.total);
  const s = stateAt(track, d);
  placePhoto(p, s.lon, s.lat, true, d);
  if (!playing && tab === 'video'){                // paused: show the result, photo open
    const e = photoPlan.find(e => e.photo === p);
    curT = e ? TL.intro + Math.min(e.t1, e.t0 + FEATURE_FADE) : Math.min(TL.total, roadTime(photoLink(p) ? photoLink(p).d : d));
    renderPreview();
  }
  toast(tr`“${p.name}” placed at km ${fmt(U.dist(d).v, 1)} · ⌘Z to undo`);
}
function placeHere(p){
  if (!p || !track || exporting) return;
  const when = p => p.date ? p.date.getTime() : Infinity;
  const list = photos.filter(x => !x.bad && (x === p || photoIncluded(x) || !photoLink(x) && !isBest(x))).sort((a, b) => when(a) - when(b) || a.name.localeCompare(b.name, 'en', { numeric:true }));
  const next = list[list.indexOf(p) + 1] || null;
  placeAt(p, frameAt(curT).d);
  pickMedia(next);
  if (next) toast(tr`“${p.name}” placed · ⌘Z to undo · P now places “${next.name}”`);
}
function gotoMedia(p){
  const l = photoLink(p), e = shownMedia().find(e => e.photo === p); if (!(l || e) || exporting) return;
  setPlaying(false);
  curT = e ? TL.intro + Math.min(e.t1, e.t0 + FEATURE_FADE) : roadTime(l.d);
  pickMedia(p); renderPreview();
}
/* ---- media lane, above the scrub bar ---- */
const laneTime = p => { const e = photoPlan.find(e => e.photo === p); return e ? TL.intro + e.t0 : roadTime(photoLink(p).d); };
const laneX = ev => { const r = $('#mediaLane').getBoundingClientRect(); return clamp((ev.clientX - r.left)/r.width, 0, 1); };
const laneDist = t => t <= TL.intro ? 0 : distAtProgress((t - TL.intro)/TL.travel);
function laneLabel(x, d){
  const box = $('#mediaLane'); let b = box.querySelector('.lab');
  if (x == null){ if (b) b.remove(); return; }
  if (!b){ b = document.createElement('div'); b.className = 'lab'; box.appendChild(b); }
  b.style.left = x*100 + '%'; b.textContent = `km ${fmt(U.dist(d).v, 1)}`;
}
function renderMediaLane(){
  laneDirty = false;
  const box = $('#mediaLane'); box.innerHTML = '';
  if (!track) return;
  const at = new Map(photoPlan.map(e => [e.photo, e]));
  for (const p of photos){
    const l = photoLink(p), b = bestPlan.find(e => e.photo === p);
    if (b){                                            // after the film: click to go there, nothing to drag
      const el = document.createElement('div'); el.className = 'm best' + (p.kind === 'video' ? ' v' : '') + (picked === p ? ' sel' : ''); el.dataset.key = p.key;
      el.style.left = (TL.intro + b.t0)/TL.total*100 + '%'; el.style.filter = lookCss(p); if (p.thumb) el.style.backgroundImage = `url("${p.thumb}")`;
      el.title = tr`${p.name} · BestOf — click to go there`; el.onclick = () => gotoMedia(p); box.appendChild(el); continue;
    }
    if (!l || p.bad || !(l.near || at.has(p) || reelIncluded(p))) continue;
    const e = at.get(p), el = document.createElement('div');
    el.className = 'm' + (p.est ? ' est' : '') + (p.kind === 'video' ? ' v' : '') + (e ? '' : tr(' off')) + (picked === p ? ' sel' : '');
    el.dataset.key = p.key;
    el.style.left = (e ? TL.intro + e.t0 : roadTime(l.d))/TL.total*100 + '%';
    el.style.filter = lookCss(p);
    if (p.thumb) el.style.backgroundImage = `url("${p.thumb}")`;
    el.title = tr`${p.name} · ${p.est ? '≈ ' : ''}km ${fmt(U.dist(l.d).v, 1)} — drag to move it, click to go there`;
    el.addEventListener('pointerdown', ev => laneGrab(ev, p, el));
    box.appendChild(el);
  }
}
function laneGrab(ev, p, el){
  if (ev.button || exporting) return;
  ev.preventDefault();
  const x0 = ev.clientX, e = photoPlan.find(e => e.photo === p), own = e && e.count === 1 && $('#photoSlow').checked ? e : null;
  const grab = laneX(ev) - laneTime(p)/TL.total;
  let moved = false, d = null, raf = 0;
  laneDrag = p; el.setPointerCapture(ev.pointerId);
  // to the right, its own stop is skipped: it moves along with it
  const timeAt = v => { const x = clamp(laneX(v) - grab, 0, 1), t = x*TL.total; return { x, t: own && t > TL.intro + own.t0 ? Math.min(TL.total, t + own.t1 - own.t0 + 2*FEATURE_FADE) : t }; };
  const move = v => {
    if (!moved && Math.abs(v.clientX - x0) < 4) return;
    if (!moved){ moved = true; el.classList.add('drag'); pickMedia(p); }
    const { x, t } = timeAt(v);
    d = laneDist(t);
    el.style.left = x*100 + '%'; laneLabel(x, d);
    if (!playing && !raf) raf = requestAnimationFrame(() => { raf = 0; if (!laneDrag) return; curT = t; renderPreview(); });   // the map follows the finger
  };
  const end = v => {
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
    laneDrag = null; laneLabel(null); laneDirty = true;
    if (raf) cancelAnimationFrame(raf);
    if (v.type === 'pointercancel') renderPreview();
    else if (moved && d != null) placeAt(p, d);
    else gotoMedia(p);
  };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
/* A card of the Photos & videos tab dropped on its map. */
function setupMediaDrop(){
  const vp = $('#viewport');
  vp.addEventListener('dragover', ev => {
    if (!dragMedia || !editing) return;
    ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer.dropEffect = 'move';
  });
  vp.addEventListener('drop', ev => {
    if (!dragMedia || !track || !editing) return;
    ev.preventDefault(); ev.stopPropagation();
    $('#drop').classList.remove('hot');
    const p = dragMedia, r = vp.getBoundingClientRect(), q = map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
    dragMedia = null; ChooseTab.dropOnMap(p, q.lng, q.lat);
  });
}

function placePhoto(p, lon, lat, quiet, d){
  if (d != null) p.passD = d;
  else if (p.passD != null && !trackPasses(track, lon, lat, Math.max(1, +$('#photoMaxDist').value || 200)).some(x => Math.abs(x.d - p.passD) < 500)) p.passD = null;   // moved away: that pass no longer applies
  p.lat = lat; p.lon = lon; p.manual = true; p.proposal = null; p.est = null;
  writePhotoMemo([p]);
  refreshPhotos();
  flashPhoto(p);
  if (!quiet) toast(tr`Position of “${p.name}” saved`);
}

/* ---- thumbnails and images for the video ---- */
let thumbsRunning = false;
/* Thumbnails, one at a time (15 MB iPhone PNGs are slow to downscale).
   Always picks from the list of the currently active track: switching
   tracks during generation gives that track's thumbnails priority. */
async function makeThumbs(){
  if (thumbsRunning) return; thumbsRunning = true;
  try {
    for (;;){
      const p = photos.find(x => !x.thumb && !x.bad && !x.thumbTried && x.kind !== 'video');
      if (!p) break;
      p.thumbTried = true;
      try {
        let url = null;
        try { url = window.exifr ? await exifr.thumbnailUrl(await exifPart(p.file)) : null; } catch(e){}
        if (!url){
          const bmp = await createImageBitmap(await fileBlob(p.file), { resizeWidth:320, resizeQuality:'medium' });
          const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
          c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
          url = await new Promise(r => c.toBlob(b => r(URL.createObjectURL(b)), 'image/jpeg', 0.8));
        }
        p.thumb = url;
        updateThumbImg(p);
      } catch(e){
        if (e.served){ console.warn(e.message); continue; }    // the server, not the picture
                                             // format this browser cannot decode (HEIC outside Safari…)
        p.bad = true; p.badReason = tr('image this browser cannot decode');
        refreshPhotos();
      }
    }
  } finally { thumbsRunning = false; }
}
/* Image for the video: decoded once, at most 1600 px on the long side. */
const bmpPending = new Map();
/* Only the photos around time t are kept open (some 8 MB each). Export: waits
   for those about to show, opens the next ones ahead, closes the others. */
let photoPx = 1600;                    // longest side kept; more for a 4K export
function photosAround(t, wait){
  const tt = t - TL.intro, near = new Set(), jobs = [];
  for (const e of shownMedia()){
    const p = e.photo; if (p.kind === 'video') continue;
    if (tt < e.t0 - (wait ? 6 : 25) || tt > e.t1 + 3) continue;
    near.add(p);
    if (wait && !p.bmp && !p.bad){ const j = photoBitmap(p); if (tt > e.t0 - 1.5) jobs.push(j); }
  }
  const open = photos.filter(p => p.bmp && !near.has(p));
  if (open.length > (wait ? 2 : 20)) closePhotos(open);
  return jobs.length ? Promise.all(jobs) : null;
}
function closePhotos(list){ for (const p of list) if (p.bmp){ p.bmp.close(); p.bmp = null; } }
function photoBitmap(p){
  if (p.kind === 'video') return probeVideo(p).then(() => null);
  if (p.bmp) return Promise.resolve(p.bmp);
  if (bmpPending.has(p)) return bmpPending.get(p);
  const job = (async () => {
    try {
      const { crop, look } = p, again = () => p.crop !== crop || p.look !== look;      // changed meanwhile
      let full = await createImageBitmap(await fileBlob(p.file));
      if (crop){ const cut = await createImageBitmap(full, ...cropRect({ crop }, full.width, full.height)); full.close(); full = cut; }
      if (again()){ full.close(); bmpPending.delete(p); return photoBitmap(p); }
      const k = photoPx*(isBest(p) || p.full ? 1.3 : 1) / Math.max(full.width, full.height);
      if (k < 1){
        const small = await createImageBitmap(full, { resizeWidth:Math.round(full.width*k), resizeHeight:Math.round(full.height*k), resizeQuality:'high' });
        full.close(); full = small;
      }
      full = await lookBitmap(full, look);
      if (again()){ full.close(); bmpPending.delete(p); return photoBitmap(p); }
      p.bmp = full;
      if (!exporting && !playing) refreshPreviewSoon();
    } catch(e){ if (e.served) Keep.bar(e.message, [['OK']], true); else p.bad = true; }
    bmpPending.delete(p);
    return p.bmp;
  })();
  bmpPending.set(p, job);
  return job;
}
