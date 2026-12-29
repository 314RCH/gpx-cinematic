"use strict";
/* ======================================================================== */
/*  RENDER                                                                  */
/* ======================================================================== */
const view = $('#view'), ctx = view.getContext('2d', {alpha:false});
let lastDoneIdx = -1;

/* Coloured sections: a waypoint can change the track color from that point
   on. Without its own color, the previous section continues; the first
   section takes the general color. The finish opens no section. */
/* Section colors follow the ROADS: each road can carry a color, kept until
   the next road that sets one. */
function segments(){
  const segs = [{ d0:0, color:ACCENT() }];
  for (const r of curRoads()){
    if (!r.color) continue;
    const last = segs[segs.length-1];
    if (r.d <= last.d0 + 0.5){ last.color = r.color; continue; }    // road starting at the very beginning
    segs.push({ d0:r.d, color:r.color });
  }
  for (let i=0;i<segs.length;i++) segs[i].d1 = i<segs.length-1 ? segs[i+1].d0 : track.total;
  return segs;
}
function colorAt(d){
  let c = ACCENT();
  for (const g of segments()) if (d >= g.d0) c = g.color;
  return c;
}
/* Track traveled up to `d`, split into one feature per section. */
function doneFC(d){
  const feats = [];
  for (const g of segments()){
    const a = g.d0, b = Math.min(g.d1, d);
    if (b - a < 0.5) continue;
    const pa = stateAt(track, a), pb = stateAt(track, b);
    const c = [[pa.lon, pa.lat]];
    for (let k=Math.floor(a/track.step)+1; k*track.step < b && k < track.coords.length; k++) c.push(track.coords[k]);
    c.push([pb.lon, pb.lat]);
    feats.push({ type:'Feature', properties:{ color:g.color }, geometry:{ type:'LineString', coordinates:c } });
  }
  return { type:'FeatureCollection', features:feats };
}
/* Section signature: as soon as a color, a coloured point or the general
   color changes, both track sources are rebuilt. Checked on
   every frame, which covers every way the sections can be modified. */
let lastSegSig = '';
const segSig = () => segments().map(g => g.color + '@' + Math.round(g.d0)).join('|');
function pushDone(d){
  if (!map.getSource('done')) return;
  const sig = segSig();
  if (sig !== lastSegSig){
    lastSegSig = sig; lastDoneIdx = -1;
    if (map.getSource('route')) map.getSource('route').setData(doneFC(track.total));
  }
  const i = clamp(Math.floor(d/track.step), 0, track.samples.length-1);
  if (i === lastDoneIdx && i!==0) return;
  lastDoneIdx = i;
  map.getSource('done').setData(doneFC(d));
}
function applyCam(cam){
  const own = cam.height != null && !!map.terrain;
  if (map.getCenterClampedToGround() === own) map.setCenterClampedToGround(!own);
  map.jumpTo({center:cam.center, zoom:cam.zoom, bearing:cam.bearing, pitch:cam.pitch, padding:cam.padding, ...(own ? { elevation:cam.height } : {})});
}
/* Yields to the event loop without going through setTimeout:
   MessageChannel tasks are not throttled to 1 Hz when the tab
   goes to the background, which keeps the export at full speed. */
const _chan = new MessageChannel(), _queue = [];
_chan.port1.onmessage = () => { const r=_queue.shift(); r && r(); };
function nextTask(){ return new Promise(r => { _queue.push(r); _chan.port2.postMessage(0); }); }

/* Waits until every tile of the current view is ready.
   We force synchronous renders (map.redraw) rather than waiting for
   the 'idle' event: this stays reliable even if the tab loses focus
   and requestAnimationFrame is suspended. */
/* Chrome slows the timers of a hidden tab down to one per second, which made an
   export crawl; those of a worker are left alone. Returns a cancel function. */
const timer = (() => {
  const todo = new Map(); let w = null, n = 0;
  try {
    w = new Worker(URL.createObjectURL(new Blob(['onmessage = e => setTimeout(() => postMessage(e.data[0]), e.data[1])'], { type:'text/javascript' })));
    w.onmessage = e => { const f = todo.get(e.data); todo.delete(e.data); if (f) f(); };
    w.onerror = () => { w = null; for (const f of todo.values()) f(); todo.clear(); };
  } catch(e){ w = null; }
  return (ms, f) => {
    if (!w){ const t = setTimeout(f, ms); return () => clearTimeout(t); }
    const id = ++n; todo.set(id, f); w.postMessage([id, ms]);
    return () => todo.delete(id);
  };
})();
const delay = ms => new Promise(r => timer(ms, r));
/* Resolves on the map's first 'data' event (a tile loading),
   or after `ms`. Network-driven: stays responsive even in the background. */
function tileEvent(ms){
  return new Promise(res=>{
    const h = ()=>{ stop(); map.off('data', h); res(); };
    const stop = timer(ms, ()=>{ map.off('data', h); res(); });
    map.on('data', h);
  });
}
/* Safeguard: after a terrain or style change, the map may render
   an empty image for a moment even though every tile is marked as
   loaded. A black frame in the video would be the worst possible outcome, so we
   check that the render is not empty (giving up after 1.5 s so as not
   to hang on a genuinely dark area). */
const _probe = document.createElement('canvas');
_probe.width = 32; _probe.height = 18;
const _probeCtx = _probe.getContext('2d', {willReadFrequently:true});
function mapIsBlank(){
  try {
    _probeCtx.clearRect(0,0,32,18);
    _probeCtx.drawImage(map.getCanvas(), 0, 0, 32, 18);
    const d = _probeCtx.getImageData(0,0,32,18).data;
    for (let i=0;i<d.length;i+=4) if (d[i]+d[i+1]+d[i+2] > 45) return false;
    return true;
  } catch(e){ return false; }
}
/* A full-frame render costs ~8 ms of GPU on the main thread. Loading
   a tile emits several 'data' events, so redrawing on
   every event saturated the thread (≈55 renders per frame): the UI
   froze and the tiles themselves arrived more slowly. So we cap
   the rate while waiting, and only force a render to
   confirm the final state. */
const REDRAW_MIN_MS = 60;
const netBusy = () => tileActive > 0 || tileQueue.length > 0;
async function waitIdle(timeout=15000){
  const t0 = performance.now();
  let stable = 0, lastDraw = performance.now();
  map.redraw();                                  // triggers the tile requests
  while (performance.now()-t0 < timeout){
    if (map.isStyleLoaded() && map.areTilesLoaded()){
      stable++;
      map.redraw(); lastDraw = performance.now();
      if (stable >= 2 && (!mapIsBlank() || performance.now()-t0 > 1500)) return true;
    } else {
      stable = 0;
      const now = performance.now();
      if (now-lastDraw >= (netBusy() ? REDRAW_MIN_MS : 16)){ map.redraw(); lastDraw = now; }
    }
    // Network busy: wait for a tile to arrive. Tiles already in memory:
    // MapLibre's internal loading only advances on the next render, no point
    // waiting for an event that will never come.
    // everything is in place: confirm at once, without a timer.
    if (stable === 1) await nextTask();
    else await tileEvent(netBusy() ? 120 : 16);
  }
  map.redraw();
  return false;
}

/* Export: the map of this frame, complete. A tile that failed is asked for
   again; with the network down, the export pauses and resumes by itself. Only a
   tile that keeps failing while its server answers is given up on, and the
   moment is noted in Exp.holes, reported at the end. */
async function settleMap(t){
  for (let k = 1, tries = 0; !cancelFlag && !Exp.lost; k++){
    const ok = await waitIdle(), bad = failedTiles();
    if (ok && !bad.length) return;
    if (!bad.length){
      if (netBusy() && k < 40) continue;                 // slow network, still coming
      if (k < 2) continue;
      Exp.holes.push(t); return;
    }
    const up = await serverUp(bad[0].url);
    if (up && ++tries > 4){ bad.forEach(b => tileGiven.add(b.url)); Exp.holes.push(t); return; }
    Exp.say(up ? tr`${bad.length} map tile(s) missing: trying again…` : tr('No network: export paused, it resumes by itself when the network is back…'));
    await delay(up ? 700*tries : 3000);
    retryTiles(failedTiles());
  }
}
/* State of the running export, and what keeps the computer from stopping it:
   no sleep while the page is visible, no freezing of the hidden tab. */
const Exp = {
  holes:[], lost:false, pct:0, k:1, ratio:2, sized:false,       // k: 2 for a 4K export; ratio: map pixels for one of the page
  say(msg){ setExportUI(true, Exp.pct, msg); },
  async hold(){
    Exp.holes = []; Exp.lost = false; Exp.pct = 0; tileGiven.clear();
    let free; const lock = new Promise(r => free = r);
    if (navigator.locks) navigator.locks.request('gpxcine-export', { mode:'shared' }, () => lock).catch(() => {});
    let wake = null, over = false;
    const awake = async () => {
      if (over || document.hidden || !navigator.wakeLock) return;
      try { const w = await navigator.wakeLock.request('screen'); if (over) w.release(); else wake = w; } catch(e){}
    };
    document.addEventListener('visibilitychange', awake); awake();
    return () => { over = true; free(); document.removeEventListener('visibilitychange', awake); if (wake) wake.release().catch(() => {}); };
  },
  report(){
    if (!Exp.holes.length) return '';
    const at = []; for (const t of Exp.holes) if (!at.length || t - at[at.length-1] > 2) at.push(t);
    return tr`the map is incomplete at ${at.slice(0, 5).map(mmss).join(', ')}${at.length > 5 ? '…' : ''}`;
  }
};
map.on('webglcontextlost', () => { Exp.lost = true; });
/* Outside an export too: holes left by a lost network are filled when it is back. */
function fillHoles(){
  if (exporting || playing) return;
  const bad = failedTiles(); if (!bad.length) return;
  retryTiles(bad); refreshPreviewSoon();
}
window.addEventListener('online', fillHoles);
setInterval(fillHoles, 20000);

/* Yields to the browser so it can repaint the UI during export.
   In the background requestAnimationFrame no longer fires: we switch to
   a MessageChannel task, which is not throttled. */
function uiYield(){
  if (document.hidden) return nextTask();        // hidden tab: rAF no longer fires
  // A window covered by another one can also stop being repainted without
  // document.hidden flipping: never let the export wait more than 60 ms.
  return Promise.race([ new Promise(r => requestAnimationFrame(()=>r())), delay(60) ]);
}
const HAS_FILTER = 'filter' in CanvasRenderingContext2D.prototype;
/* The marker stands still for the whole of a photo stop: from the third
   identical frame of an export on, the map is a copy taken once. */
const still = { sig:'', ok:false, cv:document.createElement('canvas') };
const stillSig = f => {                 // to a tenth of a pixel: the smoothed camera never quite stops
  const px = 512*2**f.cam.zoom/360*10;
  return [Math.round(f.cam.center[0]*px), Math.round(f.cam.center[1]*px), f.cam.zoom.toFixed(4), f.cam.bearing.toFixed(2), f.cam.pitch.toFixed(2),
    Math.round((f.cam.padding.top || 0)*10), Math.round((f.cam.padding.right || 0)*10), Math.round(f.d*10), segSig()].join();
};
function keepStill(){
  const m = map.getCanvas(), c = still.cv;
  if (c.width !== m.width || c.height !== m.height){ c.width = m.width; c.height = m.height; }
  c.getContext('2d').drawImage(m, 0, 0); still.ok = true;
}
const mapImage = () => exporting && still.ok ? still.cv : map.getCanvas();
function composite(f){
  if (bestCovers(f)) return drawBest(f);
  ctx.fillStyle='#05070a'; ctx.fillRect(0,0,W,H);
  ctx.drawImage(mapImage(), 0, 0, W, H);
  f.photoF = track ? photoFocus(f) : 0;
  if (f.photoF > 0.01 && HAS_FILTER){           // the map blurs behind the photo
    ctx.save();
    ctx.filter = `blur(${(9*f.photoF*Exp.k).toFixed(1)}px)`;
    ctx.globalAlpha = Math.min(1, f.photoF*1.3);
    ctx.drawImage(mapImage(), 0, 0, W, H);
    ctx.restore();
  }
  drawHUD(f);
  if (f.best != null) drawBest(f);
}
async function renderFrame(t, wait){
  const f = frameAt(t);
  if (bestCovers(f)){                                   // no map: nothing to wait for but the media
    const media = [syncVideos(f, wait), photosAround(t, wait)]; if (wait) await Promise.all(media);
    composite(f); return f;
  }
  const sig = wait && exporting ? stillSig(f) : '';
  if (sig && still.ok && still.sig === sig){            // same map as the previous frame
    await Promise.all([syncVideos(f, true), reelPrefetch(t), photosAround(t, true)]);
    composite(f); return f;
  }
  still.ok = false;
  applyCam(f.cam);
  pushDone(f.d);
  // The map comes last: it is drawn right before it is copied, with nothing to
  // wait for in between (while a clip seeks, the browser may empty its canvas).
  if (wait){ await syncVideos(f, true); await Promise.all([reelPrefetch(t), photosAround(t, true)]); await settleMap(t); if (sig && still.sig === sig) keepStill(); still.sig = sig; }
  else { map.triggerRepaint(); syncVideos(f, false); reelPrefetch(t); photosAround(t); }
  composite(f);
  return f;
}

/* Places each clip at the right moment. On export (exact): pause and seek
   to the precise frame, awaited before capture. During playback: the clip plays at
   real speed and is only resynced if it drifts. */
function seekVideo(v, t){
  return new Promise(res => {
    const done = () => { clearTimeout(to); v.removeEventListener('seeked', done); res(); };
    const to = setTimeout(done, 4000);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}
async function syncVideos(f, exact){
  const all = shownMedia(); if (!all.length) return;
  const on = track && photosActive(f), tt = f.t - TL.intro, F = FEATURE_FADE + 0.1;
  const waits = [];
  for (const e of all){
    const p = e.photo;
    if (p.kind !== 'video' || !p.el) continue;
    if (!(on || bestPlan.includes(e)) || tt < e.t0 - F || tt > e.t1 + F){ pauseClip(p); continue; }
    driveClip(p, tt - e.t0, exact ? 'exact' : (playing && tt >= e.t0 && tt <= e.t1 ? 'play' : 'still'), waits);
  }
  if (waits.length) await Promise.all(waits);
}
