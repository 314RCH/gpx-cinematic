"use strict";
/* ======================================================================== */
/*  TIMELINE & CAMERA                                                       */
/* ======================================================================== */
let track = null, waypoints = [], overviewCam = null;
let bestPlan = [], bestLen = 0;   // media shown after the film, and how long that lasts (see bestof.js)
let warp = null;          // timeline warped by the photo stops (see rebuildWarp)
const TL = {
  get intro(){ return Math.max(0, +$('#intro').value || 0); },
  get travelBase(){ return Math.max(1, +$('#dur').value || 30); },       // “route duration” setting
  get travel(){ return this.travelBase + (warp ? warp.extra : 0); },   // + time added for photos
  get outro(){ return Math.max(0, +$('#outro').value || 0); },
  get hold(){ return Math.min(1.4, this.intro*0.32); },
  get tail(){ return Math.min(1.8, this.outro*0.34); },
  get film(){ return this.intro + this.travel + this.outro; },          // up to the end card
  get total(){ return this.film + bestLen; }                            // with the BestOf that may follow it
};
function invalidateOverview(){ overviewCam = null; }

function getOverview(){
  if (overviewCam || !track) return overviewCam;
  // cameraForBounds adds the map's own padding: without this, an overview
  // computed while a photo holds the right half would come out half as wide
  const pad = map.getPadding(), split = pad.right > 0;
  if (split) map.setPadding({ ...pad, right:0 });
  const c = docked ? null : map.cameraForBounds(track.bounds, {padding:{top:130,bottom:150,left:170,right:170}, bearing:0, pitch:0});
  if (split) map.setPadding(pad);
  if (!c){
    // map not sized yet (page still loading) or shown beside the photos: framing
    // computed by hand, and not cached
    const [[w0,s0],[e0,n0]] = track.bounds;
    const z = Math.log2(Math.min(1580/(Math.max(1e-9, mercX(e0) - mercX(w0))*512), 800/(Math.max(1e-9, mercY(s0) - mercY(n0))*512)));
    return { center:[(w0+e0)/2, (s0+n0)/2], zoom:Math.min(z, 16.5), bearing:0, pitch:0, padding:{top:0,bottom:0,left:0,right:0} };
  }
  overviewCam = { center:[c.center.lng, c.center.lat], zoom:Math.min(c.zoom, 16.5), bearing:0, pitch:0, padding:{top:0,bottom:0,left:0,right:0} };
  return overviewCam;
}
/* trapezoidal speed profile: smooth start and stop */
function edgeEase(p, e){
  p = clamp(p,0,1); if (e<=0) return p;
  let s;
  if (p < e)          s = p*p/(2*e);
  else if (p > 1-e)   s = (1-e) - (1-p)*(1-p)/(2*e);
  else                s = e/2 + (p-e);
  return s/(1-e);
}
function baseDistAtProgress(p){
  const q = edgeEase(p, 0.05);
  if ($('#pace').value === 'time' && track.timed) return distAtTime(track, lerp(track.t0, track.t1, q));
  return track.total * q;
}
/* Progress → distance, photo stops included. Without photos, this is exactly
   the base progress. Everything else (camera, markers, images) goes through
   this function, so the slowdown applies the same way everywhere. */
function distAtProgress(p){
  if (!warp) return baseDistAtProgress(p);
  const t = clamp(p,0,1) * TL.travel, T = warp.t, D = warp.d;
  let lo = 0, hi = T.length-1;
  if (t <= T[0]) return D[0];
  if (t >= T[hi]) return D[hi];
  while (hi-lo > 1){ const m = (lo+hi)>>1; if (T[m] <= t) lo = m; else hi = m; }
  return lerp(D[lo], D[hi], (t-T[lo]) / ((T[hi]-T[lo]) || 1));
}

/* ---------------------------------------------------------------------------
   Photo stops.
   Selected photos are grouped when they are very close together (under
   150 m, or less than one second of travel apart). On reaching the
   first media item of a group, the marker brakes firmly (≈ 0.8 s), STOPS
   for the whole display — photo durations, full video playback, fly-in
   and return included — then sets off again smoothly. The timeline is
   built in the time domain: t → base time s → distance.
   Braking and restart follow a cosine speed profile (no jolt).
--------------------------------------------------------------------------- */
let photoPlan = [];       // [{ photo, d, t0, t1 }] in seconds of travel
const STOP_RAMP = 0.4;    // base time consumed by braking (and restart); actual duration ×2
let notePlan = [], bandPlan = [];   // story cards (marker stopped) and caption strips, in seconds of travel
const photoSeconds = () => Math.max(1, +$('#photoDur').value || 3.5);
const mediaDur = p => p.kind === 'video' ? clipLen(p) : (p.dur ?? photoSeconds());     // time on screen
function rebuildWarp(){
  warp = null; photoPlan = []; notePlan = []; bandPlan = [];
  if (!track) return;
  const links = includedPhotoLinks(), cards = activeNotes().filter(n => n.style === 'card');
  if (!links.length && !cards.length){ planBands(); return; }
  const slow = $('#photoSlow').checked, itemDur = mediaDur;
  const feature = $('#photoStyle').value !== 'frame';
  const fade = feature ? FEATURE_FADE : 0.4;          // fly-in / fade before t0 and after t1
  const tB = TL.travelBase, M = 3000;

  // base time (without stops) at which the marker passes distance d
  const bT = new Float64Array(M+1), bD = new Float64Array(M+1);
  for (let j=0; j<=M; j++){ bT[j] = j/M*tB; bD[j] = baseDistAtProgress(j/M); }
  const baseTimeAtD = dd => {
    let lo=0, hi=M; if (dd <= bD[0]) return 0; if (dd >= bD[M]) return tB;
    while (hi-lo>1){ const m=(lo+hi)>>1; if (bD[m] < dd) lo=m; else hi=m; }
    return lerp(bT[lo], bT[hi], (dd-bD[lo]) / ((bD[hi]-bD[lo]) || 1));
  };
  const baseDistAtT = t => {
    const x = clamp(t/tB, 0, 1)*M, i = Math.min(M-1, Math.floor(x));
    return lerp(bD[i], bD[i+1], x-i);
  };

  // photo groups, then one stop per story card
  const clusters = [];
  for (const l of links){
    const s = baseTimeAtD(l.d), c = clusters[clusters.length-1];
    if (c && (l.d - c.dmax <= 150 || s - c.smax < 1)){ c.items.push(l); c.dmax = l.d; c.smax = s; }
    else clusters.push({ kind:'photo', items:[l], dmin:l.d, dmax:l.d, s, smax:s });
  }
  for (const c of clusters){
    // order inside a group: the one chosen by the user (▲ ▼ in the media
    // panel), otherwise by distance, then date, then name
    if (c.items.length > 1) c.items.sort((a, b) =>
      (Number.isFinite(a.photo.ord) ? a.photo.ord : 1e9) - (Number.isFinite(b.photo.ord) ? b.photo.ord : 1e9) ||
      a.d - b.d || (a.photo.date?.getTime() ?? 0) - (b.photo.date?.getTime() ?? 0) ||
      a.photo.name.localeCompare(b.photo.name, 'en', { numeric:true }));
    c.span = c.items.reduce((sum, l) => sum + itemDur(l.photo), 0);   // display time of the group
    c.hold = slow ? c.span + 2*fade : 0;                              // marker stopped
  }
  for (const n of cards){
    const sp = noteDur(n), s0 = baseTimeAtD(n.d);
    clusters.push({ kind:'note', note:n, dmin:n.d, dmax:n.d, s:s0, smax:s0, span:sp, hold:sp + 2*CARD_FADE });
  }
  clusters.sort((a, b) => a.s - b.s || (a.kind === 'note') - (b.kind === 'note'));
  const stops = clusters.filter(c => c.hold > 0);

  if (stops.length){
    // ramps: shortened if two stops (or the start / finish) are too close
    stops.forEach((c, k) => {
      const before = k ? c.s - stops[k-1].s : c.s, after = k < stops.length-1 ? stops[k+1].s - c.s : tB - c.s;
      c.r = Math.max(0, Math.min(STOP_RAMP, before/2, after/2));
    });
    // t (actual travel time) → s (base time)
    const extra = stops.reduce((sum, c) => sum + c.hold + 2*c.r, 0);
    const sAt = t => {
      let off = 0;
      for (const c of stops){
        const a = c.s - c.r + off;                     // start of braking
        if (t < a) break;
        const u1 = c.r ? (t - a)/(2*c.r) : 1;
        if (u1 < 1) return c.s - c.r + c.r*(u1 + Math.sin(Math.PI*u1)/Math.PI);
        const h = t - a - 2*c.r;
        if (h < c.hold) return c.s;
        const u2 = c.r ? (h - c.hold)/(2*c.r) : 1;
        if (u2 < 1) return c.s + c.r*(u2 - Math.sin(Math.PI*u2)/Math.PI);
        off += c.hold + 2*c.r;
      }
      return t - off;
    };
    const total = tB + extra, N = Math.max(M, Math.ceil(total*40));
    const T = new Float64Array(N+1), D = new Float64Array(N+1);
    for (let j=0; j<=N; j++){ T[j] = j/N*total; D[j] = baseDistAtT(sAt(T[j])); }
    warp = { t:T, d:D, extra, clusters:stops };
  }

  // timing: during a stop, media are chained (fly-in included) and a story
  // card is shown; without a stop, photos play around the marker's passage
  let off = 0, cursor = 0.3;
  for (const c of clusters){
    if (c.hold > 0){
      const start = c.s - c.r + off + 2*c.r;
      if (c.kind === 'note') notePlan.push({ note:c.note, d:c.dmin, t0:start + CARD_FADE, t1:start + CARD_FADE + c.span });
      else {
        let t = start + fade;
        c.items.forEach((l, i) => { const du = itemDur(l.photo); photoPlan.push({ photo:l.photo, d:l.d, t0:t, t1:t + du, idx:i, count:c.items.length }); t += du; });
      }
      off += c.hold + 2*c.r;
    } else {
      let t = Math.max(cursor, (c.s + baseTimeAtD(c.dmax))/2 + off - c.span/2);
      c.items.forEach((l, i) => { const du = itemDur(l.photo); photoPlan.push({ photo:l.photo, d:l.d, t0:t, t1:t + du, idx:i, count:c.items.length }); t += du; });
      cursor = t;
    }
  }
  photoPlan.sort((a, b) => a.t0 - b.t0);
  planBands();
}
/* Caption strips: shown when the marker passes their km, moved just after
   a photo stop or a story card if they would overlap one, and one at a time. */
function planBands(){
  bandPlan = [];
  const busy = [...photoPlan.map(e => [e.t0 - 1, e.t1 + 1]), ...notePlan.map(e => [e.t0 - CARD_FADE, e.t1 + CARD_FADE])];
  let cursor = 0;
  for (const n of activeNotes().filter(n => n.style !== 'card')){
    const du = noteDur(n);
    let t = Math.max(cursor, progressForDistance(n.d) * TL.travel);
    for (let moved = true, k = 0; moved && k < 50; k++){
      moved = false;
      for (const [a, b] of busy) if (t < b && t + du > a){ t = b; moved = true; }
    }
    bandPlan.push({ note:n, d:n.d, t0:t, t1:t + du });
    cursor = t + du + 0.5;
  }
}
function progressForDistance(dd){
  // first moment the marker reaches dd. 5 cm tolerance: during a stop the
  // marker sits at the stop's km give or take rounding, and must count as there
  let lo=0, hi=1;
  dd -= 0.05;
  for (let k=0;k<40;k++){ const m=(lo+hi)/2; if (distAtProgress(m) < dd) lo=m; else hi=m; }
  return (lo+hi)/2;
}
/* ---------------------------------------------------------------------------
   Camera heading.
   The track's geometric heading changes very fast on switchbacks: even when
   smoothed over distance, it still produces abrupt on-screen rotations, because
   what the eye perceives is degrees per SECOND. So we precompute the
   heading in the animation's time domain:
     1. sample the raw heading at a constant time interval,
     2. unwrap the angles (no jump at 360°),
     3. forward-backward exponential filter: zero-phase smoothing, so the
        camera never lags behind the path,
     4. cap the angular speed in °/s.
   The result depends only on the settings: rendering stays deterministic,
   frame by frame, as the export requires.
--------------------------------------------------------------------------- */
function computeCameraTrack(){
  if (!track) return;
  const dur = TL.travel;
  const N   = clamp(Math.round(dur*24), 400, 24000);
  const dt  = dur/(N-1);
  const a   = new Float64Array(N);

  let prev = 0;
  for (let k=0;k<N;k++){
    const h = stateAt(track, distAtProgress(k/(N-1))).heading;
    if (k===0) a[0] = h;
    else {
      let x = h;
      while (x-prev >  180) x -= 360;
      while (x-prev < -180) x += 360;
      a[k] = x;
    }
    prev = a[k];
  }

  const tau = +$('#inertia').value;
  if (tau > 0.01){
    const al = 1 - Math.exp(-dt/tau);
    for (let k=1;k<N;k++)    a[k] = a[k-1] + (a[k]-a[k-1])*al;
    for (let k=N-2;k>=0;k--) a[k] = a[k+1] + (a[k]-a[k+1])*al;
  }

  const lim = (+$('#maxrot').value) * dt;
  for (let pass=0; pass<3; pass++){
    for (let k=1;k<N;k++)    a[k] = clamp(a[k], a[k-1]-lim, a[k-1]+lim);
    for (let k=N-2;k>=0;k--) a[k] = clamp(a[k], a[k+1]-lim, a[k+1]+lim);
  }
  track.camB = a;
  computeCameraCenter(N, dt);
}

/* ---------------------------------------------------------------------------
   Camera position.
   On a run of hairpins, following the marker exactly sweeps the map
   from one edge to the other at every switchback. So we let the marker drift
   off center: the camera follows a smoothed path (the average line of the
   climb) and the marker oscillates around it, within a bounded radius.
     - forward-backward exponential filter on the position (zero phase: no
       lag on straight lines). Its ground length is tied to the allowed
       radius: if the smoothing were longer than that radius, the offset
       would saturate, the camera would follow the marker at a fixed distance
       and inherit all its kinks,
     - offset limited by a soft saturation (tanh), three iterations,
     - a short final pass to erase the last kinks.
   The radius is a fraction of the frame width, converted to meters at the
   follow zoom: the marker can never leave the frame.
--------------------------------------------------------------------------- */
function computeCameraCenter(N, dt){
  const lat0 = track.samples[0].lat, lon0 = track.samples[0].lon;
  const kx = Math.cos(lat0*D2R) * R_EARTH * D2R, ky = R_EARTH * D2R;
  const px = new Float64Array(N), py = new Float64Array(N);
  for (let k=0;k<N;k++){
    const s = stateAt(track, distAtProgress(k/(N-1)));
    px[k] = (s.lon-lon0)*kx; py[k] = (s.lat-lat0)*ky;
  }
  const cx = Float64Array.from(px), cy = Float64Array.from(py);

  const freedom = (+$('#freedom').value)/100;
  if (freedom > 0){
    const mpp = 40075016.686*Math.cos(lat0*D2R) / (512*Math.pow(2, +$('#zoom').value));
    const R   = freedom * W * mpp;                       // maximum offset, in meters
    const v   = track.total / TL.travel;                 // average ground speed (m/s)
    const tau = clamp(0.8*R / v, 0.3, 10);               // smoothing length ≈ 0.8 R
    const smooth = (t) => {
      const al = 1 - Math.exp(-dt/t);
      for (const c of [cx, cy]){
        for (let k=1;k<N;k++)    c[k] = c[k-1] + (c[k]-c[k-1])*al;
        for (let k=N-2;k>=0;k--) c[k] = c[k+1] + (c[k]-c[k+1])*al;
      }
    };
    const limit = (r, soft) => {
      for (let k=0;k<N;k++){
        const dx=cx[k]-px[k], dy=cy[k]-py[k], n=Math.hypot(dx,dy);
        if (n < 1e-6) continue;
        const m = soft ? r*Math.tanh(n/r) : Math.min(n, r);
        cx[k] = px[k]+dx*m/n; cy[k] = py[k]+dy*m/n;
      }
    };
    for (let it=0; it<3; it++){ smooth(tau); limit(0.9*R, true); }
    smooth(Math.min(0.35, tau));                         // erases the last kinks
    limit(R, false);                                     // guarantee: never outside the radius
  }
  const lon = new Float64Array(N), lat = new Float64Array(N);
  for (let k=0;k<N;k++){ lon[k] = lon0 + cx[k]/kx; lat[k] = lat0 + cy[k]/ky; }
  track.camLon = lon; track.camLat = lat;
  computeCameraHeight(track, dt);
}

/* ---------------------------------------------------------------------------
   Camera height.
   Left to itself, the map keeps the camera at a fixed height above the ground
   right under its center: every bump of the terrain shakes the picture. The
   ground along the camera path is therefore read ahead from the terrain tiles
   and smoothed in time, like the heading. The smoothed height stays close to
   the real one (an eighth of the camera's distance), so that the camera never
   goes underground. Until the tiles are there, the map does as before.
--------------------------------------------------------------------------- */
const GROUND_TAU = 1;                                  // seconds of film
const demGrid = new Map();                             // tile url → 256 × 256 heights
async function demHeights(url){
  let g = demGrid.get(url); if (g) return g;
  const im = await createImageBitmap(new Blob([await fetchTile(url)]), { colorSpaceConversion:'none', premultiplyAlpha:'none' });
  const c = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently:true }); c.drawImage(im, 0, 0); im.close();
  const d = c.getImageData(0, 0, 256, 256).data; g = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) g[i] = d[4*i]*256 + d[4*i+1] + d[4*i+2]/256 - 32768;
  demGrid.set(url, g); if (demGrid.size > 400) demGrid.delete(demGrid.keys().next().value);
  return g;
}
function computeCameraHeight(tk, dt){
  tk.camH = null;
  if (!$('#terrain').checked){ tk.camHJob = null; return; }
  const lon = tk.camLon, lat = tk.camLat, N = lon.length, z = Math.min(demMax, 12), n = 256*2**z, tau = GROUND_TAU;
  const limit = 0.125 * 0.5*H/Math.tan(map.transform.fov/2*D2R) * 40075016.686*Math.cos(lat[0]*D2R)/(512*2**(+$('#zoom').value)) / Math.max(1, +$('#exag').value);
  const job = tk.camHJob = (async () => {
    const at = new Array(N), need = new Set();
    for (let k = 0; k < N; k++){
      const x = mercX(lon[k])*n - .5, y = mercY(lat[k])*n - .5, X = Math.floor(x), Y = Math.floor(y);
      at[k] = [X, Y, x - X, y - Y];
      for (const i of [0, 1]) for (const j of [0, 1]) need.add(((X+i) >> 8) + '/' + ((Y+j) >> 8));
    }
    const urlOf = q => DEM_TILES[0].replace(/^cache:/, 'https:').replace('{z}/{x}/{y}', z + '/' + q), G = new Map();
    await Promise.all([...need].map(async q => G.set(q, await demHeights(urlOf(q)))));
    if (tk.camHJob !== job) return;                    // settings changed meanwhile
    const h = (X, Y) => G.get((X >> 8) + '/' + (Y >> 8))[(Y & 255)*256 + (X & 255)];
    const raw = Float64Array.from(at, ([X, Y, u, v]) => (h(X,Y)*(1-u) + h(X+1,Y)*u)*(1-v) + (h(X,Y+1)*(1-u) + h(X+1,Y+1)*u)*v);
    const c = raw.slice(), smooth = t => {
      const al = 1 - Math.exp(-dt/t);
      for (let k = 1; k < N; k++)    c[k] = c[k-1] + (c[k] - c[k-1])*al;
      for (let k = N-2; k >= 0; k--) c[k] = c[k+1] + (c[k] - c[k+1])*al;
    };
    smooth(tau);
    for (let k = 0; k < N; k++) c[k] = raw[k] + limit*Math.tanh((c[k] - raw[k])/limit);
    smooth(tau/4);
    tk.camH = c;
    if (tk === track && !exporting && !playing) refreshPreviewSoon();
  })().catch(() => {});                                // no terrain there: the map's own height
}
function camHeightAt(p){
  const a = track.camH; if (!a) return null;
  const x = clamp(p,0,1)*(a.length-1), i = Math.min(a.length-2, Math.floor(x));
  return lerp(a[i], a[i+1], x-i) * +$('#exag').value;
}
function camCenterAt(p){
  const x = clamp(p,0,1)*(track.camLon.length-1), i = Math.min(track.camLon.length-2, Math.floor(x)), f = x-i;
  return [lerp(track.camLon[i], track.camLon[i+1], f), lerp(track.camLat[i], track.camLat[i+1], f)];
}
function camBearingAt(p){
  const a = track.camB;
  if (!a) return stateAt(track, distAtProgress(p)).heading;
  const x = clamp(p,0,1)*(a.length-1), i = Math.min(a.length-2, Math.floor(x));
  return lerp(a[i], a[i+1], x-i);
}
function computeCameraTrackSafe(){ if (track) computeCameraTrack(); }
function rebuildMotion(){
  if (!track) return;
  voiceVer++;
  if (playing) laReset(curT);
  computeHeadings(track);
  rebuildWarp(); planBest();   // before the camera: it samples the warped timeline
  computeCameraTrack();
  wpTimesDirty = true;
  reelDirty = laneDirty = true;
}
function followCam(d, p){
  const s = stateAt(track, d);
  const a = (+$('#anchor').value)/100;
  if (p == null) p = progressForDistance(d);
  return {
    center: track.camLon ? camCenterAt(p) : [s.lon, s.lat], zoom:+$('#zoom').value,
    bearing: camBearingAt(p),
    pitch:+$('#pitch').value,
    padding:{ top: H*(2*a-1), bottom:0, left:0, right:0 }, height: camHeightAt(p), _state:s
  };
}
function mixCam(A, B, t){
  return {
    center:[lerp(A.center[0],B.center[0],t), lerp(A.center[1],B.center[1],t)],
    zoom:   lerp(A.zoom, B.zoom, t),
    bearing:lerpAngle(A.bearing, B.bearing, t),
    pitch:  lerp(A.pitch, B.pitch, t),
    padding:{ top:lerp(A.padding.top,B.padding.top,t), bottom:0, left:0, right:0 },
    height: A.height ?? B.height ?? null       // the overview has none: no bobbing during the flight in or out
  };
}
/* Describes the full animation state at time t (seconds). */
function frameAt(t){
  const I=TL.intro, TR=TL.travel, O=TL.outro;
  t = clamp(t, 0, TL.total);
  const at = t, best = bestLen && t > TL.film ? t - TL.film : null;      // seconds into the BestOf: the film waits on its last picture
  if (best != null) t = TL.film;
  const ov = getOverview();
  let phase, cam, d, travelP, hud=1, titleA=0, endA=0;

  if (t < I){                                   // ---- intro
    phase='intro'; d=0; travelP=0;
    const start = followCam(0, 0);
    const u = I<=TL.hold ? 1 : clamp((t-TL.hold)/(I-TL.hold), 0, 1);
    cam = mixCam(ov, start, easeInOut(u));
    hud = easeOutCubic(clamp((u-0.45)/0.55,0,1));
    titleA = clamp(t/0.8, 0, 1);
  } else if (t < I+TR){                          // ---- route
    phase='travel'; travelP=(t-I)/TR; d=distAtProgress(travelP);
    cam = followCam(d, travelP);
    const tt = t-I;
    titleA = clamp(1-(tt-2.2)/1.2, 0, 1);
  } else {                                       // ---- outro
    phase='outro'; travelP=1; d=track.total;
    const end = followCam(track.total, 1);
    const u = O<=TL.tail ? 1 : clamp((t-I-TR)/(O-TL.tail), 0, 1);
    cam = mixCam(end, ov, easeInOut(u));
    hud = 1-clamp((u-0.55)/0.45, 0, 1);
    endA = easeOutCubic(clamp((u-0.35)/0.5, 0, 1));
  }
  // half-screen photo: the map withdraws to the left half, the marker with it
  const split = photoSplit(t, phase, endA);
  if (split > 0){
    cam.padding.right = split * W/2;
    cam.zoom -= SPLIT_ZOOM * split;
  }
  return {t:at, phase, cam, d, travelP, hud, titleA, endA, split, best};
}
