"use strict";
/* ---------------------------------------------------------------- photos */
/* Sphere drawn on the map at the location of a selected photo. */
function drawPhotoSphere(x, y, r, hot){
  if (hot){
    const g = ctx.createRadialGradient(x, y, r*0.5, x, y, r*3.2);
    g.addColorStop(0, 'rgba(127,211,255,0.55)'); g.addColorStop(1, 'rgba(127,211,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r*3.2, 0, 7); ctx.fill();
  }
  const g = ctx.createRadialGradient(x - r*0.35, y - r*0.4, r*0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, '#7fd3ff'); g.addColorStop(0.75, '#1f6fb8'); g.addColorStop(1, '#0b3a66');
  shadow(8, 0.6, 2); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); noShadow();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
}
const photosActive = f => photoPlan.length && f.phase !== 'intro' && $('#showPhotos').checked;
const featureStyle = () => $('#photoStyle').value === 'feature';
const splitStyle   = () => $('#photoStyle').value === 'split';
const FEATURE_FADE = 0.55;
const CARD_FADE = 0.6;          // story card: fade in / out around its reading time
/* Spotlight amount (0 to 1): drives the map blur and veil. */
function photoFocus(f){
  const tt = f.t - TL.intro;
  let m = 0;
  if (f.phase !== 'intro') for (const e of notePlan){          // story cards
    if (tt < e.t0 - CARD_FADE || tt > e.t1 + CARD_FADE) continue;
    m = Math.max(m, easeInOut(clamp((tt - (e.t0 - CARD_FADE))/(2*CARD_FADE), 0, 1)) * easeInOut(clamp(((e.t1 + CARD_FADE) - tt)/(2*CARD_FADE), 0, 1)));
  }
  if (!photosActive(f) || !featureStyle()) return m * (1 - f.endA);
  const F = FEATURE_FADE;
  for (const e of photoPlan){
    if (tt < e.t0 - F || tt > e.t1 + F) continue;
    m = Math.max(m, easeInOut(clamp((tt - (e.t0 - F))/(2*F), 0, 1)) * easeInOut(clamp(((e.t1 + F) - tt)/(2*F), 0, 1)));
  }
  return m * (1 - f.endA);
}
/* Half-screen amount (0 to 1): how far the map has withdrawn to the left.
   Photos chained at the same stop count as one stretch, so the map holds
   still while they follow one another. */
const SPLIT_ZOOM = 0.6;         // the map also steps back a little: half the width, about as much context
/* Two media of the same stop follow each other, without going back to the map. */
const chained = (a, b) => !!(a && b) && Math.abs(b.t0 - a.t1) < 0.05;
function photoSplit(t, phase, endA){
  if (!splitStyle() || !photosActive({ phase })) return 0;
  const tt = t - TL.intro, F = FEATURE_FADE;
  let m = 0;
  for (let i=0; i<photoPlan.length; i++){
    const t0 = photoPlan[i].t0; let half = !photoPlan[i].photo.full;
    while (chained(photoPlan[i], photoPlan[i+1])) half = !photoPlan[++i].photo.full || half;
    const t1 = photoPlan[i].t1;
    if (!half) continue;                                 // full screen only: the map has no need to move
    if (tt < t0 - F || tt > t1 + F) continue;
    m = Math.max(m, Math.min(easeInOut(clamp((tt - (t0 - F))/(2*F), 0, 1)), easeInOut(clamp(((t1 + F) - tt)/(2*F), 0, 1))));
  }
  return m * (1 - endA);
}
/* Sphere on the map for each selected photo. */
function drawPhotoSpheres(f){
  if (!photosActive(f)) return;
  const tt = f.t - TL.intro, fade = 0.4, fadeOut = 1 - f.endA;
  const shown = photoPlan.filter(e => tt > e.t0 - fade && tt < e.t1 + fade);
  for (const e of photoPlan){
    const p = map.project([e.photo.lon, e.photo.lat]);
    if (!isFinite(p.x) || p.x < -60 || p.x > W+60 || p.y < -60 || p.y > H+60) continue;
    const hot = shown.includes(e);
    ctx.globalAlpha = (hot ? 1 : 0.8) * fadeOut;
    drawPhotoSphere(p.x, p.y, hot ? 12 : 8, hot);
  }
  ctx.globalAlpha = 1;
}
/* The photo itself: large in the foreground, or as a corner frame. */
function drawPhotoCards(f){
  if (!photosActive(f)) return;
  if (splitStyle()) drawPhotoSplit(f); else if (featureStyle()) drawPhotoFeature(f); else drawPhotoPrints(f);
  drawPhotoFull(f);
}
function drawPhotoPrints(f){
  const tt = f.t - TL.intro, fade = 0.4, fadeOut = 1 - f.endA;
  const shown = photoPlan.filter(e => tt > e.t0 - fade && tt < e.t1 + fade && !e.photo.full);
  for (const e of shown){
    const a = clamp((tt - (e.t0 - fade))/(2*fade), 0, 1) * clamp(((e.t1 + fade) - tt)/(2*fade), 0, 1) * fadeOut;
    if (a < 0.01) continue;
    const src = mediaSource(e.photo, tt - e.t0);
    if (!src) continue;                                   // decoding started, shown as soon as it is ready
    const maxW = 540, maxH = 400, k = Math.min(maxW/src.w, maxH/src.h);
    const iw = Math.round(src.w*k), ih = Math.round(src.h*k);
    const dt = e.photo.date, dd = U.dist(e.d), vt = src.video ? videoClock(e, tt) : null;
    const cap0 = e.photo.caption || (dt ? vDate(dt, { day:'numeric', month:'long' }) + ' · ' +
                                          vTime(dt)
                                       : e.photo.name.replace(/\.[^.]+$/, ''));
    const info = (vt ? `▶ ${vt.txt} · ` : '') + `${e.photo.est ? '≈ ' : ''}km ${vfmt(dd.v,1)}`;
    // print at least wide enough for the caption; otherwise caption and info on two lines
    const pad = 10, fw = Math.max(iw + 2*pad, 400);
    ctx.font = FONT(500, 17); const wi = ctx.measureText(info).width;
    ctx.font = FONT(600, 20);
    const oneLine = ctx.measureText(cap0).width + wi + 24 <= fw - 2*pad - 4;
    const capH = oneLine ? 40 : 64, fh = ih + pad + capH;
    let txt = cap0;
    const maxCap = fw - 2*pad - 4;
    if (ctx.measureText(txt).width > maxCap){
      while (ctx.measureText(txt + '…').width > maxCap && txt.length > 4) txt = txt.slice(0, -1);
      txt += '…';
    }
    const s = 0.94 + 0.06*easeOutCubic(a);
    const x = W - 48 - fw - reelInset(), y = 48, ix = (fw - iw)/2;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x + fw/2, y + fh/2); ctx.scale(s, s); ctx.translate(-fw/2, -fh/2);
    shadow(34, 0.55, 10);
    ctx.fillStyle = '#f7f5f0'; rrect(0, 0, fw, fh, 6); ctx.fill();
    noShadow();
    ctx.drawImage(src.img, ix, pad, iw, ih);
    ctx.fillStyle = '#2b2b2b'; ctx.font = FONT(600, 20); ctx.textAlign = 'left';
    ctx.fillText(txt, pad + 2, ih + pad + 27);
    ctx.fillStyle = '#7a7a7a'; ctx.font = FONT(500, 17);
    if (oneLine){ ctx.textAlign = 'right'; ctx.fillText(info, fw - pad - 2, ih + pad + 27); }
    else { ctx.textAlign = 'left'; ctx.fillText(info, pad + 2, ih + pad + 52); }
    if (vt){
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(ix, pad + ih - 5, iw, 5);
      ctx.fillStyle = ACCENT(); ctx.fillRect(ix, pad + ih - 5, iw*vt.k, 5);
    }
    ctx.restore();
  }
  ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}

/* Crop: p.crop = [x, y, width, height], in % of the picture the right way up. */
function cropRect(p, w, h){
  const [x, y, cw, ch] = p.crop, sx = Math.round(x*w/100), sy = Math.round(y*h/100);
  return [sx, sy, Math.max(1, Math.min(w - sx, Math.round(cw*w/100))), Math.max(1, Math.min(h - sy, Math.round(ch*h/100)))];
}
/* The picture itself has changed (crop, light, colour): decoded again when needed. */
function cropChanged(p){
  if (p.bmp){ p.bmp.close(); p.bmp = null; }
  reelDrop([p]); reelDirty = true;
}
function cropVideo(p, s){
  if (!s || !p.crop) return s;
  const [x, y, w, h] = cropRect(p, s.w, s.h), k = Math.min(1, 1920/Math.max(w, h)), c = p.cropCv || (p.cropCv = document.createElement('canvas'));
  const cw = Math.max(1, Math.round(w*k)), ch = Math.max(1, Math.round(h*k));
  if (c.width !== cw || c.height !== ch){ c.width = cw; c.height = ch; }
  c.getContext('2d').drawImage(s.img, x, y, w, h, 0, 0, cw, ch);
  return { img:c, w:cw, h:ch, video:true };
}
/* Image to draw for a media item: the photo bitmap, or the clip's current frame. */
function mediaSource(p, u){
  if (p.kind === 'video'){
    const v = p.el;
    if (!v || v.readyState < 2 || !v.videoWidth){ if (!v && !p.bad) probeVideo(p); return null; }
    if (u == null){ clipEls(p); return cropVideo(p, { img:v, w:v.videoWidth, h:v.videoHeight, video:true }); }
    return cropVideo(p, clipFrame(p, u));
  }
  if (!p.bmp){ photoBitmap(p); return null; }
  return { img:p.bmp, w:p.bmp.width, h:p.bmp.height, video:false };
}
/* “Spotlight”: the photo flies from its sphere on the map to a large centered
   view, zooms very slowly (Ken Burns), then flies back. Photos in the same
   group crossfade into one another without returning to the map. */
function photoCaption(e){
  const dt = e.photo.date;
  return e.photo.caption || (dt ? vDate(dt, { weekday:'long', day:'numeric', month:'long' }) + ' · ' +
                                  vTime(dt)
                               : e.photo.name.replace(/\.[^.]+$/, ''));
}
/* ---------------------------------------------------------------------------
   Clip edit (cut in the Photos & videos tab): a list of kept segments
   p.segs = [{ a, b, tr }] (seconds in the file; tr = transition leading into
   the segment), and p.xd the transition duration. With no segment, the clip
   plays in full. Two <video> players on the same file take turns from one
   segment to the next: while one plays, the other already waits cued at the
   start of the next segment, which allows seamless hard cuts and
   crossfades (two frames at once). Rendering goes through a canvas.
--------------------------------------------------------------------------- */
const TRANSITIONS = { cut:'Hard cut', fade:'Crossfade', slide:'Slide', black:'Fade to black', white:'Fade to white', blur:'Blur' };
const OVERLAP = { fade:true, slide:true };             // transitions where the two segments overlap
const isTrimmed = p => p.kind === 'video' && !!(p.segs && p.segs.length);
function clipPlan(p){
  const D = p.duration || 5, raw = isTrimmed(p) ? p.segs : [{ a:0, b:D }];
  const xd = Number.isFinite(p.xd) ? p.xd : 0.8;
  const sig = JSON.stringify(raw) + '|' + D + '|' + xd;
  if (p._plan && p._plan.sig === sig) return p._plan;
  const segs = []; let pos = 0;
  raw.forEach((r, k) => {
    const a = clamp(r.a, 0, D), len = Math.max(0.1, Math.min(r.b, D) - a);
    const tr = k ? (TRANSITIONS[r.tr] ? r.tr : 'fade') : 'cut';
    const T = k && tr !== 'cut' ? Math.min(xd, segs[k-1].len/2, len/2) : 0;
    if (OVERLAP[tr]) pos -= T;
    segs.push({ a, b:a + len, len, pos, tr, T });
    pos += len;
  });
  return p._plan = { sig, segs, L:Math.max(0.1, pos) };
}
const clipLen = p => clipPlan(p).L;
/* What to show at time u of the edit: layers (segment, time in the
   file, opacity, offset) and transition effect (veil, blur). */
function clipLayers(p, u){
  const { segs, L } = clipPlan(p);
  u = clamp(u, 0, L - 1e-4);
  const layers = []; let over = null, blur = 0;
  for (let k=0; k<segs.length; k++){
    const s = segs[k], n = segs[k+1];
    if (u < s.pos || u >= s.pos + s.len) continue;
    const lt = u - s.pos; let a = 1, dx = 0;
    if (k && s.T){                                          // in
      const x = lt / (OVERLAP[s.tr] ? s.T : s.T/2);
      if (x < 1){
        const q = easeInOut(clamp(x, 0, 1));
        if (s.tr === 'fade') a = q;
        else if (s.tr === 'slide') dx = 1 - q;
        else if (s.tr === 'blur') blur = Math.max(blur, 1 - q);
        else over = { c: s.tr === 'white' ? '#fff' : '#000', a: 1 - q };
      }
    }
    if (n && n.T){                                          // out
      if (OVERLAP[n.tr]){
        if (n.tr === 'slide' && u >= n.pos) dx = -easeInOut(clamp((u - n.pos)/n.T, 0, 1));
      } else {
        const x = (s.pos + s.len - u) / (n.T/2);
        if (x < 1){
          const q = easeInOut(clamp(x, 0, 1));
          if (n.tr === 'blur') blur = Math.max(blur, 1 - q);
          else over = { c: n.tr === 'white' ? '#fff' : '#000', a: 1 - q };
        }
      }
    }
    layers.push({ k, t: s.a + clamp(lt, 0, s.len - 0.04), a, dx });
  }
  return { layers, over, blur };
}
function clipEls(p){
  if (clipPlan(p).segs.length > 1 && p.el && !p.el2 && !p.bad){
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onseeked = () => { if (!playing && !exporting) refreshPreviewSoon(); };
    v.src = p.url;
    p.el2 = v;
  }
  return [p.el, p.el2];
}
/* Cues a clip's players to time u of the edit.
   mode: 'exact' (export, waits for frames), 'play' (playback), 'still'. */
function driveClip(p, u, mode, waits){
  const plan = clipPlan(p), els = clipEls(p);
  const uu = clamp(u, 0, plan.L - 1e-4);
  const want = [null, null], active = [false, false];
  for (const l of clipLayers(p, uu).layers){ want[l.k % 2] = l.t; active[l.k % 2] = true; }
  for (let i=0; i<2; i++) if (want[i] == null){        // the other player waits for the next segment
    const s = plan.segs.find((s, k) => k % 2 === i && s.pos > uu);
    if (s) want[i] = s.a;
  }
  for (let i=0; i<2; i++){
    const v = els[i]; if (!v) continue;
    const t = want[i];
    if (t == null){ if (!v.paused) v.pause(); continue; }
    if (mode === 'exact'){
      if (!v.paused) v.pause();
      if (v.readyState < 1) waits.push(new Promise(r => { v.addEventListener('loadedmetadata', r, { once:true }); setTimeout(r, 4000); }).then(() => seekVideo(v, t)));
      else if (Math.abs(v.currentTime - t) > 0.001) waits.push(seekVideo(v, t));
    } else if (mode === 'play' && active[i] && u >= 0 && u < plan.L){
      if (Math.abs(v.currentTime - t) > 0.3) v.currentTime = t;
      if (v.paused) v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - t) > 0.04) v.currentTime = t;
    }
  }
}
/* The edit heard from its own players, as loud as an extract alone and with the
   fades of the video; without `u`, they are silent again. */
function hearClip(p, u){
  const S = clipPlan(p).segs, g = [0, 0], q = x => Math.sin(Math.PI/2*clamp(x, 0, 1));
  if (u != null) for (const c of clipFades(S)) if (u >= S[c.i].pos && u < S[c.i].pos + S[c.i].len) g[c.i % 2] = q((u - S[c.i].pos)/c.fin)*q((S[c.i].pos + S[c.i].len - u)/c.fout);
  [p.el, p.el2].forEach((v, i) => { if (v){ v.muted = g[i] < .005; v.volume = clamp(g[i], 0, 1); } });
}
function pauseClip(p){ for (const v of [p.el, p.el2]) if (v && !v.paused) v.pause(); }
/* Frame of the edit at time u, composited on the clip's own canvas. */
function clipFrame(p, u){
  const plan = clipPlan(p), v0 = p.el;
  const w = v0.videoWidth, h = v0.videoHeight;
  if (plan.segs.length === 1) return { img:v0, w, h, video:true };
  const k = Math.min(1, 1920 / Math.max(w, h)), cw = Math.round(w*k), ch = Math.round(h*k);
  const c = p.comp || (p.comp = document.createElement('canvas'));
  if (c.width !== cw || c.height !== ch){ c.width = cw; c.height = ch; }
  const g = c.getContext('2d'), els = clipEls(p), { layers, over, blur } = clipLayers(p, u);
  g.globalAlpha = 1; g.filter = 'none'; g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch);
  if (blur > 0.01) g.filter = `blur(${(blur*28*k*w/1280).toFixed(1)}px)`;
  for (const l of layers){
    let v = els[l.k % 2];
    if (!v || v.readyState < 2) v = v0;
    g.globalAlpha = l.a;
    const s = blur > 0.01 ? 1 + 0.08*blur : 1;           // slight enlargement: no blurred edge
    g.drawImage(v, l.dx*cw - (s-1)*cw/2, -(s-1)*ch/2, cw*s, ch*s);
  }
  g.filter = 'none';
  if (over && over.a > 0.001){ g.globalAlpha = over.a; g.fillStyle = over.c; g.fillRect(0, 0, cw, ch); }
  g.globalAlpha = 1;
  return { img:c, w:cw, h:ch, video:true };
}
/* Playback position of a clip: “0:04 / 0:12” and fraction played. */
function videoClock(e, tt){
  const tot = e.t1 - e.t0, cur = clamp(tt - e.t0, 0, tot);
  return { txt:`${mmss(cur + 1e-6)} / ${mmss(Math.round(tot))}`, k: tot > 0 ? cur/tot : 0 };
}
function drawPhotoFeature(f){
  const tt = f.t - TL.intro, F = FEATURE_FADE, fadeOut = 1 - f.endA;
  for (let i=0; i<photoPlan.length; i++){
    const e = photoPlan[i];
    if (tt < e.t0 - F || tt > e.t1 + F || e.photo.full) continue;
    const src = mediaSource(e.photo, tt - e.t0);
    if (!src) continue;
    const prev = photoPlan[i-1], next = photoPlan[i+1];
    const chainIn = chained(prev, e), chainOut = chained(e, next);
    // beside a full-screen one, which comes and goes above it, it simply waits underneath
    const kin  = chainIn && prev.photo.full ? 1 : easeInOut(clamp((tt - (e.t0 - F))/(2*F), 0, 1));
    const kout = chainOut && next.photo.full ? 1 : easeInOut(clamp(((e.t1 + F) - tt)/(2*F), 0, 1));
    // g: 0 = resting on its sphere, 1 = full size; a: opacity
    let g = 1, a = 1;
    if (chainIn) a = Math.min(a, kin);  else { g = Math.min(g, kin);  a = Math.min(a, clamp(kin*2.5, 0, 1)); }
    if (chainOut) a = Math.min(a, kout); else { g = Math.min(g, kout); a = Math.min(a, clamp(kout*2.5, 0, 1)); }
    a *= fadeOut;
    if (a < 0.01) continue;

    const k = Math.min(1500/src.w, 800/src.h);
    const iw = src.w*k, ih = src.h*k;
    const cx = W/2, cy = H/2 - 50;                        // room for the caption below the image
    const q = map.project([e.photo.lon, e.photo.lat]);
    const sx = isFinite(q.x) ? clamp(q.x, 0, W) : cx, sy = isFinite(q.y) ? clamp(q.y, 0, H) : cy;
    const s = lerp(0.05, 1, g), x = lerp(sx, cx, g), y = lerp(sy, cy, g);

    // Ken Burns (photos only): slow zoom, slight alternating pan
    const prog = clamp((tt - (e.t0 - F)) / ((e.t1 - e.t0) + 2*F), 0, 1);
    const z = src.video ? 1 : 1 + 0.08*prog, dir = i % 2 ? 1 : -1;
    const sw = src.w/z, sh = src.h/z;
    const srcX = (src.w - sw) * (0.5 + 0.4*dir*(prog - 0.5)), srcY = (src.h - sh) * (0.5 - 0.2*(prog - 0.5));

    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y); ctx.scale(s, s);
    shadow(70, 0.75, 22);
    ctx.fillStyle = '#000'; rrect(-iw/2, -ih/2, iw, ih, 16); ctx.fill();
    noShadow();
    ctx.save(); rrect(-iw/2, -ih/2, iw, ih, 16); ctx.clip();
    ctx.drawImage(src.img, srcX, srcY, sw, sh, -iw/2, -ih/2, iw, ih);
    if (src.video) drawClipTags(ctx, e.photo, tt - e.t0, -iw/2, -ih/2, iw, ih);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2.5/s; rrect(-iw/2, -ih/2, iw, ih, 16); ctx.stroke();
    ctx.restore();

    // caption BELOW the image, once the photo is in place: never on top,
    // whatever the format (a portrait photo is narrow)
    const la = a * clamp((g - 0.75)/0.25, 0, 1);
    if (la > 0.01){
      const bx = cx - iw/2, by = cy + ih/2;
      ctx.save(); ctx.globalAlpha = la;
      const dd = U.dist(e.d), vt = src.video ? videoClock(e, tt) : null;
      if (vt){                                   // playback progress, flush with the bottom of the image
        ctx.save(); rrect(bx, by - ih, iw, ih, 16); ctx.clip();
        ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(bx, by - 6, iw, 6);
        ctx.fillStyle = ACCENT(); ctx.fillRect(bx, by - 6, iw*vt.k, 6);
        ctx.restore();
      }
      const info = (vt ? `▶ ${vt.txt}  ·  ` : '') + `${e.photo.est ? '≈ ' : ''}km ${vfmt(dd.v,1)}`;
      ctx.font = FONT(500, 22); const wi = ctx.measureText(info).width;
      ctx.font = FONT(600, 30);
      let cap = photoCaption(e);
      const oneLine = iw >= 900 && ctx.measureText(cap).width + wi + 90 <= iw;
      const maxCap = oneLine ? iw : W - 240;
      if (ctx.measureText(cap).width > maxCap){
        while (ctx.measureText(cap + '…').width > maxCap && cap.length > 4) cap = cap.slice(0, -1);
        cap += '…';
      }
      // dark plate under the caption: legible even over the stats at the bottom
      const tw = Math.max(ctx.measureText(cap).width, wi);
      const pw = oneLine ? iw : tw + 64, ph = oneLine ? 62 : 96;
      shadow(24, 0.6, 4); ctx.fillStyle = 'rgba(10,12,16,0.86)';
      rrect(cx - pw/2, by + 10, pw, ph, 14); ctx.fill(); noShadow();
      ctx.font = FONT(600, 30);
      shadow(6, 0.7, 1);
      ctx.fillStyle = '#fff';
      if (oneLine){                              // wide image: caption left, info right
        ctx.textAlign = 'left'; ctx.fillText(cap, bx + 26, by + 52);
        ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = FONT(500, 22);
        ctx.fillText(info, bx + iw - 26, by + 51);
      } else {                                   // narrow image: two centered lines
        ctx.textAlign = 'center'; ctx.fillText(cap, cx, by + 51);
        ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = FONT(500, 22);
        ctx.fillText(info, cx, by + 87);
      }
      noShadow(); ctx.restore();
    }
  }
  ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}

/* “Half screen”: the photo opens out of its thumbnail in the carousel (or
   out of its sphere on the map if it is not in the strip) until it fills the
   right half of the frame, while the map withdraws to the left half. The
   photo is shown whole, never cropped: what its shape leaves free is filled
   with a blurred, darkened copy of itself. */
const _fill = document.createElement('canvas'); _fill.width = 48; _fill.height = 54;
const _fillCtx = _fill.getContext('2d');
function drawBackdrop(src, x, y, w, h){
  const cover = Math.max(_fill.width/src.w, _fill.height/src.h), fw = src.w*cover, fh = src.h*cover;
  _fillCtx.imageSmoothingQuality = 'high';
  _fillCtx.drawImage(src.img, (_fill.width - fw)/2, (_fill.height - fh)/2, fw, fh);
  // darkened here rather than on the frame, so that two photos crossfade without a dip to black
  _fillCtx.fillStyle = 'rgba(6,8,12,0.5)'; _fillCtx.fillRect(0, 0, _fill.width, _fill.height);
  // same proportions as the panel while it opens: crop the small copy, never squash it
  const k = Math.min(_fill.width/w, _fill.height/h), sw = w*k, sh = h*k;
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  if (HAS_FILTER) ctx.filter = `blur(${14*Exp.k}px)`;
  ctx.drawImage(_fill, (_fill.width - sw)/2, (_fill.height - sh)/2, sw, sh, x - 30, y - 30, w + 60, h + 60);
  ctx.restore();
}
function drawPhotoSplit(f){
  const tt = f.t - TL.intro, F = FEATURE_FADE, fadeOut = 1 - f.endA;
  const CAP = 112;                                       // room kept under the image for the caption
  for (let i=0; i<photoPlan.length; i++){
    const e = photoPlan[i];
    if (tt < e.t0 - F || tt > e.t1 + F || e.photo.full) continue;
    const src = mediaSource(e.photo, tt - e.t0);
    if (!src) continue;
    const prev = photoPlan[i-1], next = photoPlan[i+1];
    const chainIn = chained(prev, e), chainOut = chained(e, next);
    // beside a full-screen one, which comes and goes above it, it simply waits underneath
    const kin  = chainIn && prev.photo.full ? 1 : easeInOut(clamp((tt - (e.t0 - F))/(2*F), 0, 1));
    const kout = chainOut && next.photo.full ? 1 : easeInOut(clamp(((e.t1 + F) - tt)/(2*F), 0, 1));
    // g: 0 = resting in the strip, 1 = right half; a: opacity. In a chain only
    // the incoming photo fades: the one below stays opaque, the map never shows through
    let g = 1, a = 1;
    if (chainIn) a = Math.min(a, kin);  else { g = Math.min(g, kin);  a = Math.min(a, clamp(kin*6, 0, 1)); }
    if (!chainOut){ g = Math.min(g, kout); a = Math.min(a, clamp(kout*6, 0, 1)); }
    a *= fadeOut;
    if (a < 0.01) continue;

    let from = reelRect(e.photo, f.t);
    if (!from){
      const q = map.project([e.photo.lon, e.photo.lat]), h0 = 60, w0 = h0*src.w/src.h;
      const sx = isFinite(q.x) ? clamp(q.x, 0, W) : W*0.75, sy = isFinite(q.y) ? clamp(q.y, 0, H) : H/2;
      from = { x:sx - w0/2, y:sy - h0/2, w:w0, h:h0 };
    }
    const x = lerp(from.x, W/2, g), y = lerp(from.y, 0, g), w = lerp(from.w, W/2, g), h = lerp(from.h, H, g);
    const rad = REEL.radius*(1 - g);

    // the image, whole, in what the caption leaves free
    const pad = 28*g, capH = CAP*g;
    const k = Math.min((w - 2*pad)/src.w, (h - 2*pad - capH)/src.h), iw = src.w*k, ih = src.h*k;
    const ix = x + (w - iw)/2, iy = y + (h - capH - ih)/2;
    const prog = clamp((tt - (e.t0 - F)) / ((e.t1 - e.t0) + 2*F), 0, 1);

    ctx.save();
    ctx.globalAlpha = a;
    if (g < 1){ shadow(50, 0.6, 12); ctx.fillStyle = '#05070a'; rrect(x, y, w, h, rad); ctx.fill(); noShadow(); }
    rrect(x, y, w, h, rad); ctx.clip();
    drawBackdrop(src, x, y, w, h);
    ctx.globalAlpha = a*clamp((a - 0.7)/0.3, 0, 1);      // its shadow comes last, for the same reason
    shadow(40*g, 0.55, 10*g); ctx.fillStyle = '#000'; rrect(ix, iy, iw, ih, 10*g); ctx.fill(); noShadow();
    ctx.globalAlpha = a;
    ctx.save(); rrect(ix, iy, iw, ih, 10*g); ctx.clip();
    const z = src.video ? 1 : 1 + 0.04*prog, zw = iw*z, zh = ih*z;   // very slow push-in (photos only)
    ctx.drawImage(src.img, ix - (zw - iw)/2, iy - (zh - ih)/2, zw, zh);
    if (src.video) drawClipTags(ctx, e.photo, tt - e.t0, ix, iy, iw, ih);
    const vt = src.video ? videoClock(e, tt) : null;
    if (vt){
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(ix, iy + ih - 6, iw, 6);
      ctx.fillStyle = ACCENT(); ctx.fillRect(ix, iy + ih - 6, iw*vt.k, 6);
    }
    ctx.restore();

    // caption, once the photo is in place
    const la = clamp((g - 0.75)/0.25, 0, 1);
    if (la > 0.01){
      ctx.globalAlpha = a*la; ctx.textAlign = 'center';
      const cx = x + w/2, by = iy + ih, dd = U.dist(e.d), maxCap = w - 80;
      ctx.font = FONT(600, 30);
      let cap = photoCaption(e);
      if (ctx.measureText(cap).width > maxCap){
        while (ctx.measureText(cap + '…').width > maxCap && cap.length > 4) cap = cap.slice(0, -1);
        cap += '…';
      }
      shadow(8, 0.7, 1);
      ctx.fillStyle = '#fff'; ctx.fillText(cap, cx, by + 52);
      ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = FONT(500, 22);
      ctx.fillText((vt ? `▶ ${vt.txt}  ·  ` : '') + `${e.photo.est ? '≈ ' : ''}km ${vfmt(dd.v,1)}`, cx, by + 88);
      noShadow();
    }
    ctx.restore();
    ctx.globalAlpha = a; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2.5;
    if (g < 1){ rrect(x, y, w, h, rad); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }     // edge between the map and the photo
  }
  ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}

/* “Full screen”, chosen photo by photo (p.full): out of its thumbnail in the
   strip, or of its sphere, until it fills the whole frame. Drawn above the
   others of its stop. As in the BestOf, a landscape picture fills the frame and
   loses what sticks out; another shape is shown whole on a blurred copy of itself. */
const fillsFrame = src => src.w/src.h > 1.3 && src.w/src.h < 2.4;
function drawPhotoFull(f){
  const tt = f.t - TL.intro, F = FEATURE_FADE, fadeOut = 1 - f.endA;
  photoPlan.forEach((e, i) => {
    if (!e.photo.full || tt < e.t0 - F || tt > e.t1 + F) return;
    const src = mediaSource(e.photo, tt - e.t0); if (!src) return;
    const prev = photoPlan[i-1], next = photoPlan[i+1], chainIn = chained(prev, e), chainOut = chained(e, next);
    const kin = easeInOut(clamp((tt - (e.t0 - F))/(2*F), 0, 1)), kout = easeInOut(clamp(((e.t1 + F) - tt)/(2*F), 0, 1));
    let g = 1, a = 1;
    if (chainIn) a = kin; else { g = kin; a = clamp(kin*6, 0, 1); }
    if (!chainOut){ g = Math.min(g, kout); a = Math.min(a, clamp(kout*6, 0, 1)); }
    else if (!next.photo.full) a = Math.min(a, kout);    // uncovers the next one; a full-screen one fades in above it instead
    a *= fadeOut; if (a < 0.01) return;
    let from = { x:0, y:0, w:W, h:H };
    if (g < 1) from = reelRect(e.photo, f.t);
    if (!from){
      const q = map.project([e.photo.lon, e.photo.lat]), h0 = 60, w0 = h0*src.w/src.h;
      from = { x:(isFinite(q.x) ? clamp(q.x, 0, W) : W/2) - w0/2, y:(isFinite(q.y) ? clamp(q.y, 0, H) : H/2) - h0/2, w:w0, h:h0 };
    }
    const x = lerp(from.x, 0, g), y = lerp(from.y, 0, g), w = lerp(from.w, W, g), h = lerp(from.h, H, g), rad = REEL.radius*(1 - g);
    ctx.save(); ctx.globalAlpha = a;
    if (g < 1){ shadow(50, 0.6, 12); ctx.fillStyle = '#05070a'; rrect(x, y, w, h, rad); ctx.fill(); noShadow(); }
    rrect(x, y, w, h, rad); ctx.clip();
    const fill = fillsFrame(src), z = src.video ? 1 : 1 + 0.05*clamp((tt - (e.t0 - F))/(e.t1 - e.t0 + 2*F), 0, 1);
    const k = (fill ? Math.max(w/src.w, h/src.h) : Math.min(w/src.w, h/src.h))*z, iw = src.w*k, ih = src.h*k;
    if (!fill) drawBackdrop(src, x, y, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.img, x + (w - iw)/2, y + (h - ih)/2, iw, ih);
    const la = clamp((g - 0.75)/0.25, 0, 1);
    if (la > 0.01){                                      // caption, over a shade at the bottom
      ctx.globalAlpha = a*la;
      const s = ctx.createLinearGradient(0, H - 210, 0, H); s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,0.65)');
      ctx.fillStyle = s; ctx.fillRect(0, H - 210, W, 210);
      const vt = src.video ? videoClock(e, tt) : null; ctx.textAlign = 'center';
      const cap = bestText(photoCaption(e), 600, 32, 22, W - 200);
      shadow(8, 0.7, 1); ctx.fillStyle = '#fff'; ctx.fillText(cap, W/2, H - 74);
      ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = FONT(500, 22);
      ctx.fillText((vt ? `▶ ${vt.txt}  ·  ` : '') + `${e.photo.est ? '≈ ' : ''}km ${vfmt(U.dist(e.d).v, 1)}`, W/2, H - 38); noShadow();
    }
    ctx.globalAlpha = a;                                 // above the shade, the labels stay clear of the caption
    if (src.video) drawClipTags(ctx, e.photo, tt - e.t0, x + (w - iw)/2, y + (h - ih)/2, iw, ih, tagRoom(x, y, w, h, (w - iw)/2, (h - ih)/2, 130*g));
    ctx.restore();
    if (g < 1){ ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2.5; rrect(x, y, w, h, rad); ctx.stroke(); ctx.restore(); }
  });
  ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}
