"use strict";
/* ======================================================================== */
/*  BESTOF: PHOTOS AND VIDEOS SHOWN AFTER THE FILM                          */
/* ======================================================================== */
/* What has no place in the journey but deserves to be seen: after the end card,
   a title, then these media one after the other, filling the picture, without
   map nor figures. Optional, one per day. Nothing here depends on the track: a
   file without a position can be in it. A medium is in the film or in the
   BestOf, never both: a choice for the film (include, reel) wins.
   bestPlan has the entries of photoPlan, with the same clock (seconds after the
   intro), so that sound, preloading and export treat them alike. */
const BEST = { title:3.2, veil:0.8, end:1.4 };         // seconds: the title card; its fade over the end card; the final fade to black
const isBest = p => p.best === true && p.include !== true && p.reel !== true && !p.bad;
const bestCompare = (a, b) => (a.ord ?? 1e9) - (b.ord ?? 1e9) || (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity) || a.name.localeCompare(b.name, 'en', { numeric:true });
const bestList = () => photos.filter(isBest).sort(bestCompare);
const bestLength = L => L.length ? BEST.title + L.reduce((s, p) => s + mediaDur(p), 0) + BEST.end : 0;
const bestTitle = e => ((e && e.bestTitle) || '').trim() || 'BestOf';
function planBest(){
  const L = track ? bestList() : [];
  bestLen = bestLength(L);
  let t = TL.travel + TL.outro + BEST.title;
  bestPlan = L.map((p, i) => { const e = { photo:p, t0:t, t1:t + mediaDur(p), idx:i, count:L.length }; t = e.t1; return e; });
}
/* All that opens in the video, before and after its end card. */
const shownMedia = () => photoPlan.concat(bestPlan);
/* The BestOf hides the map: no need to draw it, nor to wait for its tiles. */
const bestCovers = f => f.best != null && f.best >= BEST.veil;

function drawBest(f){
  const tt = f.t - TL.intro, F = FEATURE_FADE, last = bestPlan[bestPlan.length - 1];
  ctx.save();
  ctx.globalAlpha = easeInOut(clamp(f.best/BEST.veil, 0, 1)); ctx.fillStyle = '#05070a'; ctx.fillRect(0, 0, W, H);
  if (tt < bestPlan[0].t0 + F) drawBestTitle(clamp((f.best - BEST.veil*0.9)/0.6, 0, 1));
  bestPlan.forEach((e, i) => {
    if (tt < e.t0 - F || (tt > e.t1 + F && e !== last)) return;      // the last one stays under the fade to black
    const src = mediaSource(e.photo, tt - e.t0); if (!src) return;
    // the one coming in fades over the one before, which stays: no dip to black
    ctx.save(); ctx.globalAlpha = easeInOut(clamp((tt - (e.t0 - F))/(2*F), 0, 1));
    const fill = fillsFrame(src), prog = clamp((tt - (e.t0 - F))/(e.t1 - e.t0 + 2*F), 0, 1);
    const z = src.video ? 1 : 1 + 0.05*(i % 2 ? 1 - prog : prog);      // very slow, in then out
    const k = (fill ? Math.max(W/src.w, H/src.h) : Math.min(W/src.w, H/src.h))*z, w = src.w*k, h = src.h*k;
    if (!fill){ ctx.save(); drawBackdrop(src, 0, 0, W, H); ctx.restore(); shadow(50, 0.6, 0); ctx.fillStyle = '#000'; ctx.fillRect((W - w)/2, (H - h)/2, w, h); noShadow(); }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.img, (W - w)/2, (H - h)/2, w, h);
    drawBestCaption(e.photo);
    if (src.video) drawClipTags(ctx, e.photo, tt - e.t0, (W - w)/2, (H - h)/2, w, h, tagRoom(0, 0, W, H, (W - w)/2, (H - h)/2, 90));
    ctx.restore();
  });
  const out = easeInOut(clamp((tt - (last.t1 - 0.2))/(BEST.end - 0.3), 0, 1));
  if (out > 0){ ctx.globalAlpha = out; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
  ctx.restore(); ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}
/* Biggest size, up to `size`, at which the text holds in the width; then cut short. */
function bestText(text, weight, size, min, room){
  do ctx.font = FONT(weight, size); while (ctx.measureText(text).width > room && (size -= 2) >= min);
  if (ctx.measureText(text).width <= room) return text;
  while (text.length > 4 && ctx.measureText(text + '…').width > room) text = text.slice(0, -1);
  return text + '…';
}
function drawBestTitle(a){
  if (a <= 0) return;
  const day = $('#title').value.trim(), y = H/2 + (1 - easeOutCubic(a))*20;
  ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center';
  ctx.fillStyle = '#fff'; ctx.fillText(bestText(bestTitle(activeEntry()), 700, 110, 48, W - 260), W/2, y + 10);
  ctx.fillStyle = ACCENT(); ctx.fillRect(W/2 - 60, y + 48, 120, 5);
  if (day){ ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText(bestText(day, 500, 34, 24, W - 260), W/2, y + 112); }
  ctx.restore();
}
function drawBestCaption(p){
  const text = p.caption || (p.date ? vDate(p.date, { weekday:'long', day:'numeric', month:'long' }) + ' · ' + vTime(p.date) : ''); if (!text) return;
  const g = ctx.createLinearGradient(0, H - 170, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = g; ctx.fillRect(0, H - 170, W, 170);
  ctx.textAlign = 'center'; const s = bestText(text, 600, 32, 22, W - 200);
  shadow(8, 0.7, 1); ctx.fillStyle = '#fff'; ctx.fillText(s, W/2, H - 44); noShadow();
}
