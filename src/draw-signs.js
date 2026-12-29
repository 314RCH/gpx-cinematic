"use strict";
/* ------------------------------------------------------------------- minimap */
/* North-up inset, to the right of the compass rose: the active track's
   bounds enlarged by 20 %, other tracks in gray, the distance covered in
   color, the position and a cone showing the camera direction.
   The background is captured once by a second, off-screen MapLibre map
   (it never disturbs the main camera), then reused on every frame.
   It appears once the title fades out. */
const MINI = { x: ROSE.cx + ROSE.r + 30, y: 42, maxW: 330, maxH: 196 };
let miniMap = null, mini = null, miniToken = 0, miniTimer = null;
const mercX = lon => (lon + 180) / 360;
const mercY = lat => { const s = Math.sin(clamp(lat,-85,85)*D2R); return 0.5 - Math.log((1+s)/(1-s))/(4*Math.PI); };
const unmercY = y => Math.atan(Math.sinh(Math.PI*(1 - 2*y))) * R2D;

function scheduleMinimap(){
  clearTimeout(miniTimer);
  miniTimer = setTimeout(() => { if (track) buildMinimap(); }, 120);
}
function miniStyle(){ const st = buildStyle(currentBasemap); delete st.sky; return st; }
async function waitMapTiles(m, timeout=9000){
  const t0 = performance.now();
  m.redraw();
  while (performance.now()-t0 < timeout){
    if (m.isStyleLoaded() && m.areTilesLoaded()){ m.redraw(); if (m.areTilesLoaded()) return true; }
    await delay(60); m.redraw();
  }
  return false;
}
async function buildMinimap(){
  if (!track) { mini = null; return; }
  const token = ++miniToken, tk = track;
  // Mercator bounds, +20 %, avoiding an overly narrow inset
  const [[w0,s0],[e0,n0]] = tk.bounds;
  const cx = (mercX(w0)+mercX(e0))/2, cy = (mercY(n0)+mercY(s0))/2;
  let dx = (mercX(e0)-mercX(w0))*1.2, dy = (mercY(s0)-mercY(n0))*1.2;
  const floor = Math.max(dx, dy)*0.6;
  dx = Math.max(dx, floor, 1e-7); dy = Math.max(dy, floor, 1e-7);
  const scale = Math.min(MINI.maxW/dx, MINI.maxH/dy);
  const w = Math.round(dx*scale), h = Math.round(dy*scale);
  const bx = cx - dx/2, by = cy - dy/2;
  const px = (lon, lat) => [(mercX(lon)-bx)*scale, (mercY(lat)-by)*scale];

  const wrap = $('#miniWrap'); wrap.style.width = w+'px'; wrap.style.height = h+'px';
  try {
    if (!miniMap){
      miniMap = new maplibregl.Map({ container:'mini', style:miniStyle(), center:[0,0], zoom:1,
        interactive:false, attributionControl:false, canvasContextAttributes:{ preserveDrawingBuffer:true }, fadeDuration:0 });
      miniMap._bm = currentBasemap;
      await Promise.race([ new Promise(r => miniMap.once('load', r)), delay(9000) ]);
    } else if (miniMap._bm !== currentBasemap){
      miniMap._bm = currentBasemap;
      miniMap.setStyle(miniStyle());
      await Promise.race([ new Promise(r => miniMap.once('idle', r)), delay(9000) ]);
    }
    if (token !== miniToken) return;
    miniMap.resize();
    // zoom so the bounds exactly fill the inset (world = 512·2^z px)
    miniMap.jumpTo({ center:[cx*360-180, unmercY(cy)], zoom:Math.log2(w/(dx*512)), bearing:0, pitch:0 });
    await waitMapTiles(miniMap);
    if (token !== miniToken) return;
    const img = document.createElement('canvas'); img.width = w*2; img.height = h*2;
    img.getContext('2d').drawImage(miniMap.getCanvas(), 0, 0, w*2, h*2);
    const pts = new Float32Array(tk.samples.length*2);
    tk.samples.forEach((s,i) => { const [x,y] = px(s.lon, s.lat); pts[2*i] = x; pts[2*i+1] = y; });
    mini = { img, w, h, px, pts, track:tk };
    renderMiniBase();
    if (!exporting && !playing) refreshPreviewSoon();
  } catch(e){ console.warn('minimap', e); mini = null; }
}
/* Background + static tracks (others in gray, active track in light). */
function renderMiniBase(){
  if (!mini) return;
  const { w, h, px } = mini;
  const base = document.createElement('canvas'); base.width = w*2; base.height = h*2;
  const b = base.getContext('2d'); b.scale(2,2);
  b.drawImage(mini.img, 0, 0, w, h);
  b.fillStyle = 'rgba(5,8,12,0.25)'; b.fillRect(0, 0, w, h);
  b.lineCap = 'round'; b.lineJoin = 'round';
  const line = (coords, style, width) => {
    b.beginPath();
    const step = Math.max(1, Math.floor(coords.length/600));
    coords.forEach(([lon,lat], i) => { if (i%step && i !== coords.length-1) return; const [x,y] = px(lon,lat); i ? b.lineTo(x,y) : b.moveTo(x,y); });
    b.strokeStyle = style; b.lineWidth = width; b.stroke();
  };
  for (const t of tracks) if (t.track !== mini.track) line(t.track.coords, 'rgba(190,198,210,0.75)', 1.3);
  mini.base = base;
}
function drawMinimap(f){
  if (!$('#showMinimap').checked || !mini || !mini.base || mini.track !== track) return;
  const a = f.hud * (1 - f.titleA) * (1 - f.endA);
  if (a < 0.02) return;
  const X = MINI.x, Y = MINI.y, { w, h, pts } = mini;
  ctx.globalAlpha = a;
  shadow(18,0.5,3); ctx.fillStyle = '#05070a'; rrect(X, Y, w, h, 12); ctx.fill(); noShadow();
  ctx.save(); rrect(X, Y, w, h, 12); ctx.clip(); ctx.translate(X, Y);
  ctx.drawImage(mini.base, 0, 0, w, h);

  // full track, dimmed, in its sections' colors
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const segs = segments(), last = pts.length/2 - 1;
  ctx.globalAlpha = a*0.5; ctx.lineWidth = 1.8;
  for (const g of segs){
    const k0 = Math.floor(g.d0/track.step), k1 = Math.min(Math.ceil(g.d1/track.step), last);
    ctx.beginPath(); ctx.moveTo(pts[2*k0], pts[2*k0+1]);
    for (let k=k0+1; k<=k1; k++) ctx.lineTo(pts[2*k], pts[2*k+1]);
    ctx.strokeStyle = g.color; ctx.stroke();
  }
  ctx.globalAlpha = a;
  // distance covered, section by section
  ctx.lineWidth = 3.2;
  const st = stateAt(track, f.d), [cx, cy] = mini.px(st.lon, st.lat);
  for (const g of segs){
    const d1 = Math.min(g.d1, f.d);
    if (d1 <= g.d0) continue;
    const k0 = Math.floor(g.d0/track.step), k1 = Math.min(Math.floor(d1/track.step), pts.length/2-1);
    ctx.beginPath(); ctx.moveTo(pts[2*k0], pts[2*k0+1]);
    for (let k=k0+1; k<=k1; k++) ctx.lineTo(pts[2*k], pts[2*k+1]);
    if (d1 === f.d) ctx.lineTo(cx, cy);
    ctx.strokeStyle = g.color; ctx.stroke();
  }
  // selected photos
  for (const e of photoPlan){
    const [x, y] = mini.px(e.photo.lon, e.photo.lat);
    ctx.fillStyle = '#7fd3ff'; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1; ctx.stroke();
  }
  // camera view cone
  const brg = map.getBearing()*D2R - Math.PI/2, L = Math.max(w, h)*0.24, half = 30*D2R;
  const cone = ctx.createRadialGradient(cx, cy, 2, cx, cy, L);
  cone.addColorStop(0, 'rgba(255,255,255,0.45)'); cone.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = cone;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, L, brg-half, brg+half); ctx.closePath(); ctx.fill();
  // position
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, 7); ctx.fill();
  ctx.fillStyle = colorAt(f.d); ctx.beginPath(); ctx.arc(cx, cy, 3.6, 0, 7); ctx.fill();
  ctx.restore();

  // frame and north marker
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2; rrect(X, Y, w, h, 12); ctx.stroke();
  const nx = X + w - 17, ny = Y + 15;
  ctx.fillStyle = '#ff6f61';
  ctx.beginPath(); ctx.moveTo(nx, ny-9); ctx.lineTo(nx-5, ny+1); ctx.lineTo(nx+5, ny+1); ctx.closePath(); ctx.fill();
  ctx.font = FONT(800,12); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; shadow(4,0.8,1);
  ctx.fillText('N', nx, ny+14); noShadow(); ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
}

/* -------------------------------------------------------- current road */
/* Below the minimap: the road number in a shield (colors by prefix:
   A/N red, D yellow, E green…), followed by its name. Crossfade when the
   road changes. */
function roadIndexAt(d){
  const rs = curRoads(); let k = -1;
  for (let i=0; i<rs.length && rs[i].d <= d + 0.01; i++) k = i;
  return k;
}
function parseRoad(name){
  name = (name || '').trim();
  const parts = name.split(/\s+[·•|—–-]\s+/), first = parts[0].trim();
  const isRef = /^[A-Za-z]{0,3}[\s-]?\d{1,4}[A-Za-z]?$/.test(first);
  return isRef ? { ref:first, text:parts.slice(1).join(' · ') } : { ref:null, text:name };
}
function shieldColors(ref){
  const r = ref.toUpperCase().replace(/[\s-]/g, '');
  if (/^[AN]\d/.test(r)) return ['#c8102e', '#fff'];
  if (/^D\d/.test(r))    return ['#ffd200', '#111'];
  if (/^E\d/.test(r))    return ['#00843d', '#fff'];
  if (/^M\d/.test(r))    return ['#0072c6', '#fff'];
  return ['#1f5fae', '#fff'];
}
function drawRoadCard(name, X, Y, a, dy){
  const { ref, text } = parseRoad(name);
  if ((!ref && !text) || a < 0.01) return;
  ctx.save(); ctx.globalAlpha = a; ctx.translate(0, dy);
  const Hc = 50, pad = 8;
  ctx.font = FONT(800, 24); const rw = ref ? Math.max(36, ctx.measureText(ref).width + 22) : 26;
  ctx.font = FONT(600, 21);
  let t = text;
  const maxT = 560;
  while (t && ctx.measureText(t).width > maxT && t.length > 4) t = t.slice(0, -2);
  if (t !== text) t = t.slice(0, -1) + '…';
  const tw = t ? ctx.measureText(t).width : 0;
  const w = pad + rw + (t ? 12 + tw + 14 : pad);
  shadow(18, 0.5, 3); ctx.fillStyle = 'rgba(12,15,20,0.72)'; rrect(X, Y, w, Hc, 12); ctx.fill(); noShadow();
  const sx = X + pad, sy = Y + 7, sh = Hc - 14;
  if (ref){
    const [bg, fg] = shieldColors(ref);
    ctx.fillStyle = bg; rrect(sx, sy, rw, sh, 7); ctx.fill();
    ctx.strokeStyle = fg === '#111' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    rrect(sx + 2.5, sy + 2.5, rw - 5, sh - 5, 5); ctx.stroke();
    ctx.fillStyle = fg; ctx.font = FONT(800, 24); ctx.textAlign = 'center';
    ctx.fillText(ref, sx + rw/2, sy + sh/2 + 8.5);
  } else {                                   // road pictogram
    const cx = sx + rw/2, top = sy + 4, bot = sy + sh - 4;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.moveTo(cx - 3, top); ctx.lineTo(cx + 3, top); ctx.lineTo(cx + 11, bot); ctx.lineTo(cx - 11, bot); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(12,15,20,0.9)'; ctx.lineWidth = 1.6; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(cx, top + 1); ctx.lineTo(cx, bot); ctx.stroke(); ctx.setLineDash([]);
  }
  if (t){
    ctx.fillStyle = '#fff'; ctx.font = FONT(600, 21); ctx.textAlign = 'left'; shadow(6, 0.6, 1);
    ctx.fillText(t, sx + rw + 12, Y + Hc/2 + 7.5); noShadow();
  }
  ctx.restore(); ctx.textAlign = 'left';
}
function drawRoad(f){
  if (!$('#showRoad').checked || !curRoads().length) return;
  const a = f.hud * (1 - f.titleA) * (1 - f.endA);
  if (a < 0.02) return;
  const rs = curRoads(), k = roadIndexAt(f.d);
  if (k < 0) return;
  const X = MINI.x, Y = MINI.y + (miniShown() ? mini.h : statPanel(f).h) + 14;
  // crossfade for 0.6 s after the road changes
  const tk = rs[k].d > 0.5 ? TL.intro + progressForDistance(rs[k].d)*TL.travel : -Infinity;
  const u = easeInOut(clamp((f.t - tk)/0.6, 0, 1));
  if (u < 1 && k > 0) drawRoadCard(rs[k-1].name, X, Y, a*(1 - u), 0);
  drawRoadCard(rs[k].name, X, Y, a*u, (1 - u)*-12);
}

/* ----------------------------------------------------------- waypoints */
/* Points of interest: a sign anywhere on the map (not on the track), with
   its own background and text colors. Drawn in screen space, so the text
   stays upright and readable whatever the camera heading. */
/* The spots the signs point at: drawn before every sign and label, so that
   one place's spot never lands on another one's name. */
const poiAlpha = f => f.hud * (1 - f.titleA) * (1 - f.endA) * (1 - f.photoF);
function drawPoiSpots(f){
  const a = poiAlpha(f);
  if (a < 0.02) return;
  ctx.save(); ctx.globalAlpha = a;
  for (const poi of curPois()){
    if (!(poi.name || '').trim()) continue;
    const p = map.project([poi.lon, poi.lat]);
    if (!isFinite(p.x) || p.x < -10 || p.x > W + 10 || p.y < -10 || p.y > H + 10) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 7); ctx.fill();
    ctx.fillStyle = poi.bg || '#1f6fb8'; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 7); ctx.fill();
  }
  ctx.restore();
}
const ARROW = 26;                                    // length of the point of a direction sign
/* Outline of a direction sign, dir -1 or 1, inside the box given. */
function arrowPath(x, y, w, h, r, dir){
  const X = v => dir > 0 ? x + v : x + w - v, neck = w - ARROW, m = y + h/2;
  ctx.beginPath(); ctx.moveTo(X(r), y);
  ctx.arcTo(X(neck), y, X(w), m, r); ctx.arcTo(X(w), m, X(neck), y + h, r/2); ctx.arcTo(X(neck), y + h, X(0), y + h, r);
  ctx.arcTo(X(0), y + h, X(0), y, r); ctx.arcTo(X(0), y, X(neck), y, r); ctx.closePath();
}
/* Angle on the screen, clockwise from the right, of the way from a sign to its
   aim. Measured on a short piece of ground at the foot of the sign: the aim
   itself may be behind the camera. */
function aimAngle(poi, p){
  const [lon, lat] = aimOf(poi), kx = Math.cos(poi.lat*D2R), dx = (lon - poi.lon)*kx, dy = lat - poi.lat, n = Math.hypot(dx, dy);
  if (!(n > 1e-7)) return 0;
  const len = 40*360/(512*2**map.getZoom());                 // some 40 pixels, in degrees of longitude
  const q = map.project([poi.lon + dx/n*len, poi.lat + dy/n*len*kx]);
  return Math.atan2(q.y - p.y, q.x - p.x);
}
/* A direction sign is fixed by its tail on a short post, and goes off the way it
   points: outline (its four corners) for a turn of the board, tail at x, y. */
const TAIL = 16;                                     // what goes past the post
function boardPts(b){
  const c = Math.cos(b.an), s = Math.sin(b.an), h = b.h/2;
  return [[-TAIL, -h], [b.w - TAIL, -h], [b.w - TAIL, h], [-TAIL, h]].map(([u, v]) => [b.px + u*c - v*s, b.y + u*s + v*c]);
}
/* How far a sign (its outline B) must go up to clear a board (outline A) by
   gap; 0 when they do not touch. Exact, so that nothing jitters. */
function clearUp(B, A, gap){
  const span = (P, x) => {                           // top and bottom of an outline at x
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i++){
      const [x1, y1] = P[i], [x2, y2] = P[(i+1) % P.length];
      if (x < Math.min(x1, x2) - 1e-6 || x > Math.max(x1, x2) + 1e-6) continue;
      const ys = Math.abs(x2 - x1) < 1e-6 ? [y1, y2] : [lerp(y1, y2, (x - x1)/(x2 - x1))];
      for (const y of ys){ lo = Math.min(lo, y); hi = Math.max(hi, y); }
    }
    return [lo, hi];
  };
  const X = P => P.map(p => p[0]), a = Math.max(Math.min(...X(A)), Math.min(...X(B))), z = Math.min(Math.max(...X(A)), Math.max(...X(B)));
  if (a >= z) return 0;
  let up = -Infinity, under = true;
  for (const x of [a, z, ...X(A), ...X(B)]) if (x >= a && x <= z){
    const [at, ab] = span(A, x), [bt, bb] = span(B, x);
    up = Math.max(up, bb + gap - at); if (bt < ab + gap) under = false;
  }
  return under ? 0 : Math.max(0, up);
}
function drawPois(f, st){
  const pois = curPois();
  if (!pois.length) return;
  const a = poiAlpha(f);
  if (a < 0.02) return;
  // lay the signs out first: two nearby spots would otherwise stack on top of
  // each other, so a sign that overlaps another is pushed up, and a stem then
  // links it to its own spot
  const H0 = 54, GAP = 8, boxes = [];
  if (st && f.endA < 0.85){                        // the position marker: never covered by a sign
    const m = map.project([st.lon, st.lat]);
    if (isFinite(m.x)) boxes.push({ px:m.x, py:m.y, w:110, h:96, y:m.y - 52, fixed:true });
  }
  ctx.font = FONT(700, 30);
  for (const poi of pois){
    const name = (poi.name || '').trim();
    if (!name) continue;
    const p = map.project([poi.lon, poi.lat]);
    if (!isFinite(p.x) || p.x < -300 || p.x > W + 300 || p.y < -200 || p.y > H + 200) continue;
    const w = ctx.measureText(name).width + 44 + (poiArrow(poi) ? ARROW - 8 : 0), b = { poi, name, px:p.x, py:p.y, w, h:H0, y:p.y - H0 - 22 };
    if (poiArrow(poi)) Object.assign(b, { arrow:true, an:aimOf(poi) ? aimAngle(poi, p) : poiArrow(poi) < 0 ? Math.PI : 0, y:p.y - 22 - H0/2 });      // y: of its fixing
    boxes.push(b);
  }
  // direction signs first, close to the ground: the others make room for them.
  // They ignore the marker, which is drawn over them.
  const rank = b => b.arrow ? 0 : b.fixed ? 1 : 2, flat = b => [[b.px - b.w/2 - 6, b.y], [b.px + b.w/2 + 6, b.y], [b.px + b.w/2 + 6, b.y + b.h], [b.px - b.w/2 - 6, b.y + b.h]];
  boxes.sort((x, y) => rank(x) - rank(y) || x.py - y.py);
  for (let i = 0; i < boxes.length; i++){
    const b = boxes[i];
    if (b.fixed) continue;
    for (let k = 0; k < 40; k++){
      let up = 0;
      for (const o of boxes.slice(0, i)){
        if (o.arrow) up = clearUp(b.arrow ? boardPts(b) : flat(b), boardPts(o), GAP);
        else if (Math.abs(o.px - b.px) < (o.w + b.w)/2 + 6 && b.y < o.y + o.h + GAP && b.y + b.h + GAP > o.y) up = b.y + b.h + GAP - o.y;
        if (up > 0.01) break;
      }
      if (!(up > 0.01)) break;
      b.y -= up;                                     // stacked upwards
    }
  }
  ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center';
  for (const b of boxes){                          // stems first: no stem crosses a sign
    if (b.fixed || (!b.arrow && b.y + H0 + 14 >= b.py - 2)) continue;
    const bg = b.poi.bg || '#1f6fb8', top = b.arrow ? b.y : b.y + H0;
    ctx.lineCap = 'round';
    ctx.strokeStyle = bg; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(b.px, top); ctx.lineTo(b.px, b.py - 5); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(b.px, top); ctx.lineTo(b.px, b.py - 5); ctx.stroke();
  }
  for (const b of boxes){
    if (b.fixed) continue;
    const poi = b.poi, bg = poi.bg || '#1f6fb8', fg = poi.fg || '#ffffff';
    if (b.arrow){                                  // the text never upside down
      const dir = Math.cos(b.an) < 0 ? -1 : 1, x = dir > 0 ? -TAIL : TAIL - b.w;
      ctx.save(); ctx.translate(b.px, b.y); ctx.rotate(dir > 0 ? b.an : b.an - Math.PI);
      shadow(16, 0.55, 4); ctx.fillStyle = bg; arrowPath(x, -H0/2, b.w, H0, 10, dir); ctx.fill(); noShadow();
      ctx.strokeStyle = fg; ctx.lineWidth = 3.5; arrowPath(x + (dir > 0 ? 3 : 4.5), -H0/2 + 3, b.w - 7.5, H0 - 6, 8, dir); ctx.stroke();
      ctx.fillStyle = fg; ctx.font = FONT(700, 30); ctx.fillText(b.name, x + b.w/2 - dir*(ARROW - 8)/2, 11);
      ctx.restore(); continue;
    }
    const x = b.px - b.w/2, tip = b.y + H0 + 14;
    shadow(16, 0.55, 4);
    ctx.fillStyle = bg; rrect(x, b.y, b.w, H0, 10); ctx.fill();
    noShadow();
    ctx.strokeStyle = fg; ctx.lineWidth = 3.5; rrect(x + 3, b.y + 3, b.w - 6, H0 - 6, 8); ctx.stroke();
    ctx.beginPath();                               // little tip under the sign
    ctx.moveTo(b.px - 5, b.y + H0); ctx.lineTo(b.px + 5, b.y + H0); ctx.lineTo(b.px, Math.min(tip, b.py)); ctx.closePath();
    ctx.fillStyle = bg; ctx.fill();
    ctx.fillStyle = fg; ctx.font = FONT(700, 30);
    ctx.fillText(b.name, b.px, b.y + H0/2 + 11);
  }
  ctx.restore(); ctx.textAlign = 'left';
}
function drawWaypoints(f, acc){
  ctx.textAlign='left';
  for (const w of wpTimes()){
    const p = map.project([w.lon, w.lat]);
    if (!isFinite(p.x) || p.x<-150 || p.x>W+150 || p.y<-150 || p.y>H+120) continue;
    const reached = f.d >= w.d - 1;
    const age = f.t - (w.tReach ?? 1e9);
    const pop = reached && age>=0 && age<0.9 ? 1 + Math.sin(clamp(age/0.9,0,1)*Math.PI)*0.45 : 1;
    const a = (reached ? 1 : 0.55) * (1 - f.endA);
    if (a < 0.02) continue;

    ctx.globalAlpha=a;
    const wc = colorAt(w.d);
    const r = 12*pop, stem=32;
    ctx.strokeStyle= reached ? rgba(wc,0.9) : 'rgba(255,255,255,0.65)';
    ctx.lineWidth=3; shadow(10,0.6,2);
    ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x,p.y-stem); ctx.stroke();
    ctx.fillStyle = reached ? wc : 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(p.x, p.y-stem-r+2, r, 0, 7); ctx.fill();
    ctx.strokeStyle='#fff'; ctx.lineWidth=2.5; ctx.stroke();
    ctx.fillStyle='rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(p.x,p.y,3.5,0,7); ctx.fill();
    noShadow();

    // label: the start and the finish wear the “Town” sign style
    const sign = !!w.kind;
    ctx.font = FONT(sign ? 700 : 600, 22);
    const tw = ctx.measureText(w.name).width;
    const lx = p.x + r + 12, ly = p.y - stem - r + 2;
    if (sign){
      const bw = tw + 30, bh = 40, bx = lx, by = ly - bh/2;
      ctx.fillStyle = POI_TYPES.town.bg;
      shadow(12, 0.5, 3); rrect(bx, by, bw, bh, 9); ctx.fill(); noShadow();
      ctx.strokeStyle = POI_TYPES.town.fg; ctx.lineWidth = 2.5; rrect(bx + 2.5, by + 2.5, bw - 5, bh - 5, 7); ctx.stroke();
      ctx.fillStyle = POI_TYPES.town.fg;
      ctx.fillText(w.name, bx + 15, ly + 8);
    } else {
      ctx.fillStyle = reached ? 'rgba(0,0,0,0.62)' : 'rgba(0,0,0,0.42)';
      rrect(lx, ly-19, tw+24, 38, 19); ctx.fill();
      ctx.fillStyle = reached ? '#fff' : 'rgba(255,255,255,0.85)';
      ctx.fillText(w.name, lx+12, ly+8);
    }
    ctx.globalAlpha=1;
  }
}
