"use strict";
/* ======================================================================== */
/*  HUD (drawn on a 2D canvas: identical in preview and export)             */
/* ======================================================================== */
const FONT = (w,s) => `${w} ${s}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
const M = 72;

function shadow(blur, a=0.65, dy=2){ ctx.shadowColor=`rgba(0,0,0,${a})`; ctx.shadowBlur=blur*Exp.k; ctx.shadowOffsetY=dy*Exp.k; }
function noShadow(){ ctx.shadowColor='transparent'; ctx.shadowBlur=0; ctx.shadowOffsetY=0; }
function rrect(x,y,w,h,r){
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x,y,w,h,r);
  else { ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
}
const HAS_LS = 'letterSpacing' in CanvasRenderingContext2D.prototype;
function tracked(text, x, y, sp){
  if (HAS_LS){ ctx.letterSpacing=sp+'px'; ctx.fillText(text,x,y); const w=ctx.measureText(text).width; ctx.letterSpacing='0px'; return w; }
  let cx = x;
  for (const ch of text){ ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + sp; }
  return cx - sp - x;
}
function trackedWidth(text, sp){
  if (HAS_LS){ ctx.letterSpacing=sp+'px'; const w=ctx.measureText(text).width; ctx.letterSpacing='0px'; return w; }
  let w=0; for (const ch of text) w += ctx.measureText(ch).width + sp; return w - sp;
}
const hex2rgb = h => { const n=parseInt(h.slice(1),16); return [n>>16&255, n>>8&255, n&255]; };
const rgba = (h,a) => { const [r,g,b]=hex2rgb(h); return `rgba(${r},${g},${b},${a})`; };

let wpTimesDirty = true;
function wpTimes(){
  if (wpTimesDirty && track){
    for (const w of waypoints) w.tReach = TL.intro + progressForDistance(w.d)*TL.travel;
    wpTimesDirty = false;
  }
  return waypoints;
}

function drawHUD(f){
  if (!track){
    ctx.fillStyle='#0c0f14'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#4a566e';
    ctx.textAlign='center'; ctx.font=FONT(600,40);
    ctx.fillText(tr('Load a GPX file to get started'), W/2, H/2-6);
    ctx.font=FONT(400,22); ctx.fillStyle='#39435a';
    ctx.fillText(tr('Format 16:9 · 1920 × 1080'), W/2, H/2+34);
    ctx.textAlign='left'; return;
  }
  const acc = ACCENT();
  const st  = stateAt(track, f.d);

  /* --- readability shading --- */
  let g = ctx.createLinearGradient(0,H-150,0,H);
  g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(1,'rgba(0,0,0,0.45)');
  ctx.fillStyle=g; ctx.fillRect(0,H-150,W,150);
  g = ctx.createLinearGradient(0,0,0,240);
  g.addColorStop(0,'rgba(0,0,0,0.48)'); g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,240);

  const cur = colorAt(f.d);             // color of the current section
  drawPhotoSpheres(f);                  // right on the map: signs, labels, marker and panels go over them
  drawPoiSpots(f);
  drawOtherEndpoints(f);
  drawWaypoints(f, acc);
  drawPois(f, st);
  if (f.endA < 0.85) drawMarker(f, st, cur);
  drawRose(f);
  drawMinimap(f);
  drawRoad(f);
  if (f.titleA > 0.01) drawTitle(f.titleA);
  if (f.hud > 0.01 && f.endA < 0.9) drawStats(f, st, cur);
  drawBanner(f, acc);
  drawCaptionStrips(f);
  drawReel(f);
  if (f.photoF > 0.01){                  // veil: everything fades behind the photo
    ctx.fillStyle = `rgba(4,6,10,${(0.55*f.photoF).toFixed(3)})`; ctx.fillRect(0, 0, W, H);
  }
  drawPhotoCards(f);
  drawStoryCards(f);
  if (f.endA > 0.01) drawEndCard(f, acc);

  /* --- progress bar + credits --- */
  ctx.globalAlpha = 1;
  ctx.fillStyle='rgba(255,255,255,0.18)'; ctx.fillRect(0,H-5,W,5);
  ctx.fillStyle=acc; ctx.fillRect(0,H-5, W*clamp(f.t/TL.total,0,1), 5);
  ctx.globalAlpha=0.5; ctx.fillStyle='#fff'; ctx.font=FONT(400,15); ctx.textAlign='right';
  // credits: left of the strip, then at the edge of the map when a photo holds the right half
  ctx.fillText((BASEMAPS[$('#basemap').value]||BASEMAPS.esri).attr, lerp(W - 18 - reelInset()*reelAlpha(f), W/2 - 18, f.split), H-16);
  ctx.textAlign='left'; ctx.globalAlpha=1;
}

/* ------------------------------------------------------------- title */
function drawTitle(a){
  const title = $('#title').value.trim(), sub = $('#subtitle').value.trim();
  if (!title && !sub) return;
  ctx.globalAlpha = a; ctx.textAlign='left';
  const withRose = $('#showCompass').checked;
  const x = withRose ? ROSE.cx + ROSE.r + 34 : M;
  const y = (withRose ? ROSE.cy + 6 : M + 22) + (1-a)*-14;
  if (title){
    shadow(22,0.7,3); ctx.fillStyle='#fff'; ctx.font=FONT(700,52);
    ctx.fillText(title, x, y);
  }
  if (sub){
    shadow(16,0.6,2); ctx.fillStyle='rgba(255,255,255,0.82)'; ctx.font=FONT(500,24);
    ctx.fillText(sub, x, y + (title?38:0));
  }
  noShadow(); ctx.globalAlpha=1;
}

/* -------------------------------------------------------- live stats */
function statCols(f, st){
  const d = U.dist(f.d), e = U.elev(st.ele);
  const cols = [
    {label:V('DISTANCE'), value:vfmt(d.v,d.d), unit:d.u},
    ...(track.hasEle ? [{label:V('ALTITUDE'), value:vfmt(e.v,0), unit:e.u}] : []),
  ];
  if (track.hasEle){
    const gi = clamp(Math.round(f.d/track.step), 0, track.gainAt.length-1);
    const mx = U.elev(Math.max(track.maxAt[gi], st.ele));
    cols.push({label:V('MAX ALT.'), value:vfmt(mx.v,0), unit:mx.u});
    if ($('#showGain').checked){
      const gain = U.elev(track.gainAt[gi]);
      cols.push({label:V('GAIN'), value:vfmt(gain.v,0), unit:gain.u});
    }
  }
  const sp = speedAt(track, f.d);
  if (sp !== null && f.phase==='travel'){
    const s = U.speed(sp);
    cols.push({label:V('SPEED'), value:vfmt(s.v,1), unit:s.u});
  }
  return cols;
}
/* Panel at the top, right of the minimap: the figures, and the elevation
   profile under them. On half a frame it narrows to stay beside the photo. */
const HUD_H = 196;
const miniShown = () => !!($('#showMinimap').checked && mini && mini.base && mini.track === track);
function statPanel(f){
  const prof = $('#showProfile').checked && track.hasEle, x = miniShown() ? MINI.x + mini.w + 20 : MINI.x;
  const w = lerp(Math.min(600, W - 48 - reelInset() - x), W/2 - 24 - x, f.split);
  return { x, y:MINI.y, w, h:prof ? HUD_H : 100, prof };
}
function drawStats(f, st, acc){
  const cols = statCols(f, st), P = statPanel(f), pad = 18;
  if (!cols.length && !P.prof) return;
  const a = f.hud * (1 - f.titleA) * (1 - f.endA);
  if (a < 0.01) return;
  ctx.globalAlpha = a; ctx.textAlign = 'left';
  shadow(18, 0.45, 3); ctx.fillStyle = 'rgba(9,12,17,0.88)'; rrect(P.x, P.y, P.w, P.h, 12); ctx.fill(); noShadow();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; rrect(P.x, P.y, P.w, P.h, 12); ctx.stroke();

  const GAP = 46, wide = c => {
    ctx.font = FONT(600,15); const lw = trackedWidth(c.label, 2.4);
    ctx.font = FONT(700,58); const vw = ctx.measureText(c.value).width;
    ctx.font = FONT(500,24); return { vw, cw:Math.max(lw, vw + ctx.measureText(' ' + c.unit).width) };
  };
  const ws = cols.map(wide), tot = ws.reduce((s, m) => s + m.cw + GAP, -GAP);
  const k = cols.length ? Math.min(0.88, (P.w - 2*pad)/tot) : 0, base = P.y + pad + 64*k;
  ctx.save(); ctx.translate(P.x + pad, base); ctx.scale(k || 1, k || 1);
  let x = 0;
  cols.forEach((c, i) => {
    ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.font = FONT(600,15); tracked(c.label, x, -52, 2.4);
    ctx.fillStyle = i === 0 ? acc : '#fff'; ctx.font = FONT(700,58); ctx.fillText(c.value, x, 0);
    ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.font = FONT(500,24); ctx.fillText(' ' + c.unit, x + ws[i].vw, 0);
    x += ws[i].cw + GAP;
    if (i < cols.length - 1){ ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x - 24, -62, 1.5, 64); }
  });
  ctx.restore();
  if (P.prof){
    const top = cols.length ? base + 24 : P.y + pad + 6;
    drawProfile(f, acc, a, { x:P.x + pad, y:top, w:P.w - 2*pad, h:P.y + P.h - 14 - top });
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------- elevation profile */
function drawProfile(f, acc, alpha, box){
  const hi=U.elev(track.maxEle), lo=U.elev(track.minEle), top=vfmt(hi.v,0)+' '+hi.u, low=vfmt(lo.v,0)+' '+lo.u;
  ctx.font=FONT(500,15);
  const lab=Math.max(ctx.measureText(top).width, ctx.measureText(low).width)+12;       // room for the two altitudes
  const px=box.x+lab, pw=box.w-lab, py=box.y, ph=box.h;
  const S=track.samples, range=Math.max(30, track.maxEle-track.minEle);
  const yOf = e => py+ph - ((e-track.minEle)/range)*(ph-16) - 6;
  const xOf = d => px + (d/track.total)*pw;

  ctx.globalAlpha = alpha*0.9;
  // full silhouette
  ctx.beginPath(); ctx.moveTo(px, py+ph);
  for (let i=0;i<S.length;i+=Math.max(1,Math.floor(S.length/pw))) ctx.lineTo(xOf(S[i].d), yOf(S[i].ele));
  ctx.lineTo(xOf(track.total), yOf(S[S.length-1].ele)); ctx.lineTo(px+pw, py+ph); ctx.closePath();
  ctx.fillStyle='rgba(255,255,255,0.16)'; ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,0.5)'; ctx.lineWidth=1.5; ctx.stroke();

  // distance covered, in each section's color
  const cx0 = xOf(f.d);
  for (const g of segments()){
    const x0 = xOf(g.d0), x1 = Math.min(xOf(g.d1), cx0);
    if (x1 <= x0) continue;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, py-10, x1-x0, ph+20); ctx.clip();
    ctx.beginPath(); ctx.moveTo(px, py+ph);
    for (let i=0;i<S.length;i+=Math.max(1,Math.floor(S.length/pw))) ctx.lineTo(xOf(S[i].d), yOf(S[i].ele));
    ctx.lineTo(px+pw, py+ph); ctx.closePath();
    const gr=ctx.createLinearGradient(0,py,0,py+ph);
    gr.addColorStop(0, rgba(g.color,0.85)); gr.addColorStop(1, rgba(g.color,0.22));
    ctx.fillStyle=gr; ctx.fill();
    ctx.restore();
  }

  // waypoint ticks
  for (const w of wpTimes()){
    const wx=xOf(w.d);
    ctx.fillStyle = w.d<=f.d ? rgba(colorAt(w.d),0.95) : 'rgba(255,255,255,0.45)';
    ctx.fillRect(wx-1, py-6, 2, ph+6);
  }
  // cursor
  const cx=xOf(f.d), cy=yOf(st_ele(f.d));
  ctx.strokeStyle=rgba(acc,0.9); ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(cx,py-8); ctx.lineTo(cx,py+ph); ctx.stroke();
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(cx,cy,5.5,0,7); ctx.fill();

  ctx.globalAlpha=alpha*0.72; ctx.fillStyle='#fff'; ctx.font=FONT(500,15); ctx.textAlign='right';
  ctx.fillText(top, px-12, py+14);
  ctx.fillText(low, px-12, py+ph);
  ctx.textAlign='left'; ctx.globalAlpha=alpha;
}
const st_ele = d => stateAt(track, d).ele;

/* --------------------------------------------------- current position */
function drawMarker(f, st, acc){
  const p = map.project([st.lon, st.lat]);
  if (!isFinite(p.x) || p.x<-200 || p.x>W+200 || p.y<-200 || p.y>H+200) return;
  const pulse = 0.5 + 0.5*Math.sin(f.t*3.4);
  const g = ctx.createRadialGradient(p.x,p.y,2,p.x,p.y,54);
  g.addColorStop(0, rgba(acc,0.45)); g.addColorStop(1, rgba(acc,0));
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x,p.y,54,0,7); ctx.fill();

  ctx.strokeStyle=rgba(acc, 0.55*(1-pulse*0.7)); ctx.lineWidth=3;
  ctx.beginPath(); ctx.arc(p.x,p.y, 18+pulse*16, 0, 7); ctx.stroke();

  shadow(14,0.6,2);
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(p.x,p.y,16,0,7); ctx.fill();
  noShadow();
  ctx.fillStyle=acc; ctx.beginPath(); ctx.arc(p.x,p.y,11,0,7); ctx.fill();

  // direction chevron (relative to the camera heading)
  if (f.phase === 'outro' && f.endA > 0.2) return;
  const ang = (st.heading - map.getBearing() - 90) * D2R;
  ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(ang);
  ctx.fillStyle='#fff'; shadow(8,0.5,1);
  ctx.beginPath(); ctx.moveTo(34,0); ctx.lineTo(19,-10); ctx.lineTo(23,0); ctx.lineTo(19,10); ctx.closePath(); ctx.fill();
  noShadow(); ctx.restore();
}

/* ---------------------------------- starts / finishes of other tracks */
function drawOtherEndpoints(f){
  const a = 0.85 * (1 - f.endA);
  if (a < 0.02) return;
  ctx.textAlign='left';
  // active track markers: a gray label that would land on one of them is
  // hidden (typically a track starting where the active track finishes)
  const busy = waypoints.map(w => map.project([w.lon, w.lat]));
  for (const t of tracks){
    if (t.id === activeId) continue;
    for (const w of t.waypoints){
      if (!w.kind) continue;
      const p = map.project([w.lon, w.lat]);
      if (!isFinite(p.x) || p.x<-150 || p.x>W+150 || p.y<-150 || p.y>H+120) continue;
      const hideLabel = busy.some(q => Math.abs(q.x-p.x) < 160 && Math.abs(q.y-p.y) < 40);
      ctx.globalAlpha = a;
      const stem = 24, r = 8;
      shadow(8,0.5,1);
      ctx.strokeStyle='rgba(190,198,210,0.9)'; ctx.lineWidth=2.5;
      ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x,p.y-stem); ctx.stroke();
      ctx.fillStyle='#8d96a5';
      ctx.beginPath(); ctx.arc(p.x, p.y-stem-r+2, r, 0, 7); ctx.fill();
      ctx.strokeStyle='rgba(235,239,245,0.9)'; ctx.lineWidth=2; ctx.stroke();
      noShadow();
      if (hideLabel) continue;
      ctx.font=FONT(500,18);
      const tw = ctx.measureText(w.name).width, lx = p.x + r + 9, ly = p.y - stem - r + 2;
      ctx.fillStyle='rgba(0,0,0,0.38)'; rrect(lx, ly-15, tw+18, 30, 15); ctx.fill();
      ctx.fillStyle='rgba(215,221,230,0.9)'; ctx.fillText(w.name, lx+9, ly+6);
    }
  }
  ctx.globalAlpha = 1;
}

/* -------------------------------------------------------- compass rose */
/* Marine compass card: the map rotates and the card rotates with it so
   that N always points to true north; the lubber line (fixed triangle at
   the top) and the heading shown below give the camera direction. The
   card is pre-rendered once, then simply rotated on every frame. */
const ROSE = { r:74, cx:52+74, cy:46+74 };
const WINDS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
let roseCard = null, roseLang = '';
function buildRoseCard(){
  const R = ROSE.r, SC = 2, half = R + 4;
  const c = document.createElement('canvas'); c.width = c.height = half*2*SC;
  const g = c.getContext('2d'); g.scale(SC,SC); g.translate(half, half);
  const pol = (deg, r) => [Math.sin(deg*D2R)*r, -Math.cos(deg*D2R)*r];

  // graduated ring
  g.strokeStyle='rgba(255,255,255,0.22)'; g.lineWidth=1;
  g.beginPath(); g.arc(0,0,R-18,0,7); g.stroke();
  for (let deg=0; deg<360; deg+=5){
    const major = deg%45===0, mid = deg%15===0;
    const len = major ? 11 : mid ? 7 : 4;
    g.strokeStyle = major ? 'rgba(255,255,255,0.95)' : mid ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.32)';
    g.lineWidth = major ? 2 : 1.2;
    const [x0,y0] = pol(deg, R-6-len), [x1,y1] = pol(deg, R-6);
    g.beginPath(); g.moveTo(x0,y0); g.lineTo(x1,y1); g.stroke();
  }
  // 16-point star, each point in two half-faces (light / shaded)
  const branch = (deg, len, w, light, dark) => {
    const tip = pol(deg, len), l = pol(deg-90, w), r = pol(deg+90, w);
    g.fillStyle = light; g.beginPath(); g.moveTo(0,0); g.lineTo(...tip); g.lineTo(...l); g.closePath(); g.fill();
    g.fillStyle = dark;  g.beginPath(); g.moveTo(0,0); g.lineTo(...tip); g.lineTo(...r); g.closePath(); g.fill();
  };
  const L = R - 36;
  for (let k=0;k<8;k++) branch(22.5+45*k, L*0.45, 3.5, '#c3cbd6', '#6f7988');
  for (let k=0;k<4;k++) branch(45+90*k,   L*0.72, 5.5, '#e3e8ef', '#8792a3');
  for (let k=0;k<4;k++) branch(90*k, L, 8, k===0 ? '#ff6f61' : '#f5f7fa', k===0 ? '#b83227' : '#97a1b1');
  // hub
  g.fillStyle='#1b2230'; g.beginPath(); g.arc(0,0,5,0,7); g.fill();
  g.strokeStyle='rgba(255,255,255,0.9)'; g.lineWidth=1.5; g.stroke();
  // letters, oriented as on a compass
  g.textAlign='center'; g.textBaseline='middle';
  for (const [t, deg] of [['N',0],['E',90],['S',180],['W',270]]){
    g.save(); g.rotate(deg*D2R);
    g.font = FONT(800, t==='N' ? 17 : 15);
    g.fillStyle = t==='N' ? '#ff6f61' : 'rgba(255,255,255,0.92)';
    g.fillText(vWind(t), 0, -(R-26));
    g.restore();
  }
  return c;
}
function drawRose(f){
  if (!$('#showCompass').checked) return;
  if (!roseCard || roseLang !== vLang()){ roseCard = buildRoseCard(); roseLang = vLang(); }
  const { r:R, cx, cy } = ROSE;
  ctx.globalAlpha = 1 - 0.6*f.endA;

  // fixed bezel
  shadow(20,0.55,4);
  const bg = ctx.createRadialGradient(cx, cy-R*0.35, R*0.1, cx, cy, R+4);
  bg.addColorStop(0,'rgba(38,47,62,0.80)'); bg.addColorStop(1,'rgba(8,11,17,0.86)');
  ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(cx,cy,R+4,0,7); ctx.fill();
  noShadow();
  ctx.strokeStyle='rgba(255,255,255,0.6)'; ctx.lineWidth=2; ctx.stroke();
  ctx.strokeStyle='rgba(255,255,255,0.14)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.arc(cx,cy,R-1,0,7); ctx.stroke();

  // rotating card
  const b = map.getBearing();
  ctx.save(); ctx.translate(cx,cy); ctx.rotate(-b*D2R);
  ctx.drawImage(roseCard, -(R+4), -(R+4), (R+4)*2, (R+4)*2);
  ctx.restore();

  // glass reflection
  const gl = ctx.createLinearGradient(cx, cy-R, cx, cy);
  gl.addColorStop(0,'rgba(255,255,255,0.13)'); gl.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle = gl; ctx.beginPath(); ctx.ellipse(cx, cy-R*0.42, R*0.78, R*0.5, 0, 0, 7); ctx.fill();

  // true course: direction of travel along the track, in the current
  // section's color. Placed on the bezel at angle (true course − camera heading);
  // larger than the lubber line, it stays visible when the two coincide.
  if (track){
    const course = stateAt(track, f.d).heading;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate((course - b)*D2R);
    shadow(8,0.6,1);
    ctx.fillStyle = colorAt(f.d);
    ctx.beginPath(); ctx.moveTo(0, -R+7); ctx.lineTo(-10, -R-14); ctx.lineTo(10, -R-14); ctx.closePath(); ctx.fill();
    noShadow();
    ctx.strokeStyle='rgba(255,255,255,0.9)'; ctx.lineWidth=1.5; ctx.stroke();
    ctx.restore();
  }
  // lubber line (camera direction), fixed
  ctx.fillStyle='#fff'; shadow(6,0.6,1);
  ctx.beginPath(); ctx.moveTo(cx, cy-R+3); ctx.lineTo(cx-6, cy-R-9); ctx.lineTo(cx+6, cy-R-9); ctx.closePath(); ctx.fill();

  // camera heading
  const hd = ((b % 360) + 360) % 360;
  ctx.font = FONT(600,17); ctx.textAlign='center';
  ctx.fillStyle='rgba(255,255,255,0.9)'; shadow(8,0.75,1);
  ctx.fillText(`${vWind(WINDS[Math.round(hd/22.5)%16])} · ${String(Math.round(hd)%360).padStart(3,'0')}°`, cx, cy+R+28);
  noShadow(); ctx.textAlign='left'; ctx.globalAlpha = 1;
}
