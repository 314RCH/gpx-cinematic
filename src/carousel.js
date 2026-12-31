"use strict";
/* ---------------------------------------------------------------------------
   CAROUSEL: a film strip of the photos down the right side of the video.
   Fixed width, each thumbnail keeping its own aspect ratio, so nothing is
   ever cropped. The strip scrolls up WITH the journey: a photo reaches the
   middle of the screen exactly when the marker reaches its spot on the
   track. Between two photos the scroll follows a monotone cubic through
   those instants, so the speed varies smoothly instead of snapping at every
   thumbnail, and it still lands on each one to the frame.
   Showing a photo here costs no time: unlike “in the video”, it does not
   stop the marker — hundreds of photos can go past while only the chosen
   ones open on the right half.
--------------------------------------------------------------------------- */
var reelPlan = null, reelDirty = true;
const REEL = { pad:24, gap:9, decodeH:400, measureH:64, cacheMax:180, radius:7 };
const reelOn      = () => { const c = $('#showReel'); return !!(c && c.checked); };
const reelWidth   = () => clamp(+$('#reelW').value || 200, 100, 320);
const reelSide    = () => clamp(+$('#reelFocus').value || 0.8, 0.4, 1);
/* Aspect ratio known WITHOUT decoding: from EXIF at load time (corrected for
   orientation) or from the video's own size, refined by the thumbnail once
   it is decoded, and remembered from then on. */
const photoAR = p => natAR(p) * (p.crop ? p.crop[2]/p.crop[3] : 1);      // as cropped
function natAR(p){
  if (Number.isFinite(p.ar) && p.ar > 0.05 && p.ar < 20) return p.ar;
  if (p.vw > 0 && p.vh > 0) return p.vw / p.vh;
  return p.kind === 'video' ? 16/9 : 4/3;
}
/* In the strip: on track unless unticked; off track only if ticked — the
   same rule as “in the video”, kept per media and saved. */
const reelIncluded = p => { const l = photoLink(p); return !!(l && !p.bad && (l.near ? (p.reel ?? !waits(p)) : p.reel === true)); };
const reelCount = () => photos.filter(reelIncluded).length;

/* Monotone cubic (Fritsch–Carlson): tangents that never overshoot, so the
   strip can never scroll backwards between two photos. */
function monoTangents(xs, ys){
  const n = xs.length, m = new Array(n).fill(0);
  if (n < 2) return m;
  const d = [];
  for (let i=0; i<n-1; i++) d.push((ys[i+1]-ys[i]) / (xs[i+1]-xs[i]));
  m[0] = d[0]; m[n-1] = d[n-2];
  for (let i=1; i<n-1; i++) m[i] = d[i-1]*d[i] <= 0 ? 0 : (d[i-1]+d[i])/2;
  for (let i=0; i<n-1; i++){
    if (d[i] === 0){ m[i] = m[i+1] = 0; continue; }
    const a = m[i]/d[i], b = m[i+1]/d[i], s = a*a + b*b;
    if (s > 9){ const k = 3/Math.sqrt(s); m[i] = k*a*d[i]; m[i+1] = k*b*d[i]; }
  }
  return m;
}
function rebuildReel(){
  reelDirty = false; reelPlan = null;
  if (!track || !reelOn()) return;
  computePhotoLinks();
  const when = p => p.date ? p.date.getTime() : Infinity;
  const list = photos.filter(reelIncluded).map(p => ({ photo:p, d:photoLink(p).d, est:!!p.est }))
    .sort((a, b) => a.d - b.d || when(a.photo) - when(b.photo) ||
                    a.photo.name.localeCompare(b.photo.name, 'en', { numeric:true }));
  if (!list.length) return;
  const w = reelWidth();
  // a photo that also opens is centred in the middle of its own stop
  const inPlan = new Map(photoPlan.map(e => [e.photo, e]));
  const want = [], cs = [];
  let y = 0;
  for (const it of list){
    it.h = Math.max(40, Math.round(w / photoAR(it.photo)));
    it.y = y; y += it.h + REEL.gap;
    const e = inPlan.get(it.photo);
    want.push(e ? TL.intro + (e.t0 + e.t1)/2 : roadTime(it.d));   // its own moment
    cs.push(it.y + it.h/2);
  }
  const ts = spreadKnots(want, cs);
  list.forEach((it, i) => it.t = ts[i]);
  reelPlan = { items:list, w, total:Math.max(0, y - REEL.gap), ts, cs, m:monoTangents(ts, cs) };
}
/* Photos taken seconds apart at the same spot would ask the strip to fly
   past at thousands of pixels a second. Each thumbnail is kept as near as
   possible to its own moment, under a speed ceiling set from the pace of the
   whole strip — least squares, so a burst parades past centred on the moment
   of the burst instead of flickering by. (Isotonic regression, pool adjacent
   violators: it leaves every knot alone where the ceiling does not bite.) */
function spreadKnots(want, cs){
  const n = want.length;
  if (n < 2) return want.slice();
  const span = Math.max(1, want[n-1] - want[0]);
  const vMax = Math.max(420, (cs[n-1] - cs[0])/span * 1.8);     // px per second
  const cum = [0];
  for (let i=1; i<n; i++) cum.push(cum[i-1] + Math.max(0.02, (cs[i] - cs[i-1])/vMax));
  const w = want.map((t, i) => t - cum[i]);                     // constraint becomes “non-decreasing”
  const v = [], k = [];
  for (let i=0; i<n; i++){
    v.push(w[i]); k.push(1);
    while (v.length > 1 && v[v.length-2] > v[v.length-1]){
      const n2 = k.pop(), x2 = v.pop(), n1 = k.pop(), x1 = v.pop();
      v.push((x1*n1 + x2*n2)/(n1+n2)); k.push(n1+n2);
    }
  }
  const out = [];
  for (let b=0; b<v.length; b++) for (let j=0; j<k[b]; j++) out.push(v[b] + cum[out.length]);
  return out;
}
function reel(){ if (reelDirty) rebuildReel(); return reelPlan; }
/* Room the strip takes on the right: the elevation profile narrows, the
   credits and the corner frame move left by this much, and by nothing when it is off. */
function reelInset(){ const P = reel(); return P ? P.w + REEL.pad : 0; }
/* Opacity of the strip: it gives way to a photo opening on the right half. */
const reelAlpha = f => f.hud * (1 - f.titleA) * (1 - f.endA) * (1 - f.photoF) * (1 - f.split);
/* Where a photo's thumbnail is on screen at time t (null if not in the
   strip): what the half-screen photo opens out of, and returns to. */
function reelRect(p, t){
  const P = reel(), it = P && P.items.find(i => i.photo === p);
  if (!it) return null;
  const y = H/2 + it.y - reelScroll(t);
  return { x:W - REEL.pad - P.w, y:clamp(y, -it.h, H), w:P.w, h:it.h };
}

/* Position in the strip (px) that sits at mid-height of the screen at time t. */
function reelScroll(t){
  const P = reelPlan, { ts, cs, m } = P, n = ts.length;
  if (n === 1) return cs[0];
  if (t <= ts[0])   return Math.max(cs[0]   - H*0.75, cs[0]   + m[0]  *(t - ts[0]));
  if (t >= ts[n-1]) return Math.min(cs[n-1] + H*0.75, cs[n-1] + m[n-1]*(t - ts[n-1]));
  let lo = 0, hi = n-1;
  while (hi - lo > 1){ const k = (lo+hi) >> 1; if (ts[k] <= t) lo = k; else hi = k; }
  const dt = ts[hi] - ts[lo], s = (t - ts[lo])/dt, s2 = s*s, s3 = s2*s;
  return (2*s3 - 3*s2 + 1)*cs[lo] + (s3 - 2*s2 + s)*dt*m[lo]
       + (-2*s3 + 3*s2)*cs[hi]   + (s3 - s2)*dt*m[hi];
}

/* ---- thumbnails: a small bitmap per photo, decoded in a sliding window ----
   Never the 1600 px bitmap of photoBitmap(): with hundreds of photos that
   would be gigabytes. Photos are decoded straight from the file (so EXIF
   orientation is applied), videos from the poster probeVideo() already made. */
const reelH = p => Math.round(REEL.decodeH * (p.crop ? Math.min(4, 100/p.crop[3]) : 1));
const reelBmp = new Map(), reelPend = new Map();       // pending: photo → promise, so that an export waits for it too
function reelRequest(p){
  if (reelBmp.has(p) || p.bad) return null;
  if (reelPend.has(p)) return reelPend.get(p);
  const job = (async () => {
    let bmp = null, known = true; const look = p.look;
    try {
      if (p.kind === 'video'){
        if (!p.thumb && !p.el) await probeVideo(p);  // gave up at load time (slow to decode): try again
        for (let i=0; i<20 && p.el && !p.thumb && !p.bad; i++) await delay(50);    // poster being encoded
        if (!p.thumb) known = false;                 // still nothing: try again later
        else bmp = await createImageBitmap(await (await fetch(p.thumb)).blob(),
                                           { resizeHeight:reelH(p), resizeQuality:'medium' });
      } else {
        bmp = await createImageBitmap(await fileBlob(p.file), { resizeHeight:reelH(p), resizeQuality:'medium' });
      }
    } catch(e){ bmp = null; }
    if (known) reelBmp.set(p, bmp);
    if (bmp){
      const ar = bmp.width / bmp.height;
      if (Math.abs(ar - natAR(p)) > 0.015 || !p.arM){
        p.ar = ar; p.arM = true;
        if (!exporting) reelDirty = true;            // the layout never shifts mid-export
      }
      if (p.crop){ const cut = await createImageBitmap(bmp, ...cropRect(p, bmp.width, bmp.height)); bmp.close(); bmp = cut; reelBmp.set(p, bmp); }
      if (hasLook(p)){ bmp = await lookBitmap(bmp, p.look); reelBmp.set(p, bmp); }
      if (p.look !== look) reelBmp.delete(p);         // adjusted meanwhile: asked for again
      if (!exporting && !playing) refreshPreviewSoon();
    }
    reelPend.delete(p);
    return bmp;
  })();
  reelPend.set(p, job);
  return job;
}
/* Thumbnails on screen at time t, plus a margin above and below. */
function reelWindow(t){
  const P = reel(); if (!P) return [];
  const X = reelScroll(t), half = H/2 + 260;
  return P.items.filter(it => it.y + it.h >= X - half && it.y <= X + half).map(it => it.photo);
}
function reelPrefetch(t){
  const need = reelWindow(t);
  if (!need.length) return null;
  const jobs = [];
  for (const p of need){ const j = reelRequest(p); if (j) jobs.push(j); }
  if (reelBmp.size > REEL.cacheMax){               // free what is far behind
    const keep = new Set(need);
    for (const [p, b] of reelBmp){
      if (reelBmp.size <= REEL.cacheMax) break;
      if (keep.has(p)) continue;
      if (b) b.close();
      reelBmp.delete(p);
    }
  }
  return jobs.length ? Promise.all(jobs) : null;
}
function reelDrop(list){
  for (const p of list || []){ const b = reelBmp.get(p); if (b) b.close(); reelBmp.delete(p); }
}
/* Before an export: settle every aspect ratio, so the strip's layout is
   final from the first frame. Decoded as small as possible and released at
   once — only the ratio is kept (and saved, so this runs once per photo). */
async function reelMeasure(onProgress){
  const P = reel(); if (!P) return;
  const todo = P.items.map(it => it.photo).filter(p => !p.arM && !p.bad && p.kind !== 'video');
  for (let i=0; i<todo.length; i++){
    const p = todo[i];
    if (onProgress && onProgress(i, todo.length) === false) return;
    if (i % 8 === 0) await uiYield();              // keep the progress bar alive
    try {
      const b = await createImageBitmap(await fileBlob(p.file), { resizeHeight:REEL.measureH, resizeQuality:'pixelated' });
      p.ar = b.width / b.height; p.arM = true; b.close();
    } catch(e){ p.arM = true; }
  }
  if (todo.length){ writePhotoMemo(todo); rebuildReel(); }
}

/* “Video” logo: a frame of film, perforated on both edges, with a play sign. */
function drawFilmIcon(x, y, w){
  const h = w*0.76, n = 5, hw = w*0.1, hh = h*0.11;
  shadow(8, 0.5, 2); ctx.fillStyle = 'rgba(12,14,18,0.88)'; rrect(x, y, w, h, w*0.1); ctx.fill(); noShadow();
  ctx.fillStyle = '#fff';
  for (let i=0; i<n; i++){
    const px = x + w*(i + 0.5)/n - hw/2;
    ctx.fillRect(px, y + h*0.075, hw, hh); ctx.fillRect(px, y + h*0.925 - hh, hw, hh);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1, w*0.025);
  ctx.beginPath(); ctx.moveTo(x, y + h*0.25); ctx.lineTo(x + w, y + h*0.25); ctx.moveTo(x, y + h*0.75); ctx.lineTo(x + w, y + h*0.75); ctx.stroke();
  const cx = x + w/2, cy = y + h/2, r = h*0.17;
  ctx.beginPath(); ctx.moveTo(cx - r*0.8, cy - r); ctx.lineTo(cx + r*1.1, cy); ctx.lineTo(cx - r*0.8, cy + r); ctx.closePath(); ctx.fill();
}
function drawReel(f){
  const P = reel(); if (!P) return;
  const a = reelAlpha(f);
  if (a < 0.02) return;
  const right = W - REEL.pad, left = right - P.w, cy = H/2;
  const Y = reelScroll(f.t), side = reelSide(), cur = colorAt(f.d);

  // the thumbnail in the middle: the one whose centre is closest to the playhead
  let foc = null, fd = Infinity;
  for (const it of P.items){ const dd = Math.abs(it.y + it.h/2 - Y); if (dd < fd){ fd = dd; foc = it; } }

  ctx.save();
  ctx.globalAlpha = a;                              // the map darkens a little under the strip
  const g = ctx.createLinearGradient(left - 120, 0, W, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = g; ctx.fillRect(left - 120, 0, W - left + 120, H);

  ctx.textAlign = 'left';
  for (const it of P.items){
    const sy = cy + (it.y - Y);
    if (sy + it.h < -60 || sy > H + 60) continue;
    const focus = it === foc, k = focus ? 1 : side;
    const w = P.w*k, h = it.h*k, x = right - w, y = sy + (it.h - h)/2;
    // fades out towards the top and the bottom, so nothing is cut off hard
    const fade = clamp(1 - (Math.abs(sy + it.h/2 - cy) - H*0.28)/(H*0.24), 0.1, 1);
    ctx.globalAlpha = a * (focus ? 1 : 0.8) * fade;

    if (focus) shadow(26, 0.6, 6);
    ctx.fillStyle = 'rgba(9,12,17,0.9)'; rrect(x, y, w, h, REEL.radius); ctx.fill();
    if (focus) noShadow();

    const bmp = reelBmp.get(it.photo);
    if (bmp){
      ctx.save(); rrect(x, y, w, h, REEL.radius); ctx.clip();
      ctx.drawImage(bmp, x, y, w, h);
      ctx.restore();
    } else {                                        // not decoded yet
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; rrect(x+2, y+2, w-4, h-4, REEL.radius-1); ctx.fill();
    }
    if (it.photo.kind === 'video'){ const s = Math.max(34, w*0.24); drawFilmIcon(x + w - s - 9, y + h - s*0.76 - 9, s); }
    const lw = focus ? 3 : 1.5;
    ctx.strokeStyle = focus ? cur : 'rgba(255,255,255,0.24)'; ctx.lineWidth = lw;
    rrect(x + lw/2, y + lw/2, w - lw, h - lw, REEL.radius); ctx.stroke();
  }

  // playhead of the strip: a small notch on its right, at mid-height, where each photo
  // lands at its own moment
  ctx.globalAlpha = a*0.85; ctx.fillStyle = cur;
  ctx.beginPath(); ctx.moveTo(W-4, cy-10); ctx.lineTo(W-4, cy+10); ctx.lineTo(right+4, cy);
  ctx.closePath(); ctx.fill();

  // caption of the centred photo, to its left
  const lab = foc && $('#reelDates').checked ? reelLabel(foc) : [];
  if (lab.length){
    ctx.globalAlpha = a*0.92; ctx.textAlign = 'right';
    ctx.font = FONT(600, 21); shadow(12, 0.85, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    const LH = 30, y0 = clamp(cy + (foc.y + foc.h/2 - Y), 60, H - 260) + 7 - (lab.length - 1)*LH/2;
    lab.forEach((s, i) => ctx.fillText(s, left - 18, y0 + i*LH));
    noShadow();
  }
  ctx.restore();
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
}
/* One line per entry: the date and the time, then the km. A caption typed by hand stands alone. */
function reelLabel(it){
  const p = it.photo;
  if (p.caption) return [p.caption];
  const dd = U.dist(it.d);
  const when = p.date ? vDate(p.date, { day:'numeric', month:'long' }) + ' · ' +
                        vTime(p.date) : '';
  return [when, `${it.est ? '≈ ' : ''}km ${vfmt(dd.v,1)}`].filter(Boolean);
}
/* Panel line: what the strip holds, and why the rest is not in it. */
function updateReelInfo(){
  const el = $('#reelInfo'); if (!el) return;
  if (!reelOn() || !photos.length){ el.textContent = ''; return; }
  const kinds = list => { const v = list.filter(p => p.kind === 'video').length; return tr`${list.length - v} photo(s), ${v} video(s)`; };
  const out = photos.filter(p => !reelIncluded(p)), why = {};
  for (const p of out){
    const l = photoLink(p);
    const k = p.bad ? tr`unreadable` : isBest(p) ? tr`BestOf` : !l ? tr('no location, and no usable time (📍 to place, or set Clock − UTC)') : p.reel === false ? tr`unticked` : tr('off track (tick “strip” to add)');
    (why[k] = why[k] || []).push(p);
  }
  el.textContent = tr`In the strip: ${kinds(photos.filter(reelIncluded))}.` +
    (out.length ? tr(' Left out — ') + Object.entries(why).map(([k, l]) => `${k}: ${kinds(l)}`).join(' · ') + '.' : '');
}
/* Put every media of the active track in the strip, or take them all out. */
function reelSetAll(on){
  const sel = photos.filter(p => !p.bad && photoLink(p) && !isBest(p));
  for (const p of sel) p.reel = on;
  writePhotoMemo(sel);
  reelDirty = true;
  refreshPhotos();
  toast(on ? tr`${sel.length} added to the carousel.` : tr`${sel.length} removed from the carousel.`);
}
