"use strict";
/* ======================================================================== */
/*  LABELS THAT FOLLOW AN OBJECT OF A VIDEO                                 */
/* ======================================================================== */
/* p.tags = [{ text, a, b, c, dx, dy, r, pts }]: shown from a to b (seconds in the
   file, so that a new cut of the clip changes nothing), colour, place of the label
   from the tip, half size of the object (% of the width), and the tip along the
   time: pts = [[t, x, y, 1 if placed by hand, size compared to r]…], in % of the whole picture.
   Between two points, a straight line. A saved list is never changed in place:
   each change makes new objects, for undo and for a search still running. */
const TAG = { color:'#4a9ff8', dx:-6, dy:-20, r:.7, step:.04, chunk:24, side:1280, fade:.35, first:15 };
const round2 = v => Math.round(v*100)/100, round3 = v => Math.round(v*1000)/1000;
const tagsOf = p => p.kind === 'video' && Array.isArray(p.tags) ? p.tags : [];
function readTags(L){
  return L.filter(g => g && isNum(g.a) && isNum(g.b) && Array.isArray(g.pts)).map(g => ({ text:String(g.text ?? ''), a:g.a, b:g.b, c:/^#[0-9a-f]{6}$/i.test(g.c) ? g.c : null,
    dx:isNum(g.dx) ? g.dx : TAG.dx, dy:isNum(g.dy) ? g.dy : TAG.dy, r:isNum(g.r) ? clamp(g.r, .2, 30) : TAG.r,
    pts:g.pts.filter(q => Array.isArray(q) && q.length >= 3 && q.every(isNum)).sort((x, y) => x[0] - y[0]) })).filter(g => g.pts.length);
}
/* The theme of the labels: each name used in the project, whatever the day, with its
   colour (the one it has most often). Nothing is saved for it: it is read from the labels. */
const TAG_COLORS = [TAG.color, '#e0a500', '#7e49f8', '#1fa85a', '#e5484d', '#0f9fa8', '#d6409f', '#e8690b', '#64748b'];
function tagAll(){ return tracks.flatMap(e => e.media.length ? e.media.flatMap(tagsOf) : (e.savedMedia || []).flatMap(m => Array.isArray(m.tags) ? readTags(m.tags) : [])); }
function tagTheme(){
  const M = new Map(); for (const g of tagAll()) if (g.text){ const m = M.get(g.text) || M.set(g.text, new Map()).get(g.text), c = g.c || TAG.color; m.set(c, (m.get(c) || 0) + 1); }
  return [...M].map(([text, m]) => ({ text, c:[...m].reduce((a, b) => b[1] > a[1] ? b : a)[0], n:m.size })).sort((a, b) => a.text.localeCompare(b.text));
}
const tagColor = c => c === TAG.color ? null : c;
/* For a new label: a colour that no name has yet. */
function tagNext(){ const used = new Set(tagAll().map(g => g.c || TAG.color)); return tagColor(TAG_COLORS.find(c => !used.has(c)) || TAG.color); }
/* Where the tip is at time t, and how big the object: held before the first point and after the last. */
function tagTip(g, t){
  const P = g.pts; const of = q => [q[1], q[2], q[4] || 1]; if (t <= P[0][0]) return of(P[0]);
  let i = 1, j = P.length - 1; if (t >= P[j][0]) return of(P[j]);
  while (i < j){ const m = (i + j) >> 1; P[m][0] < t ? i = m + 1 : j = m; }
  const t0 = P[i-1][0], t1 = P[i][0], [x0, y0, z0] = of(P[i-1]), [x1, y1, z1] = of(P[i]), k = t1 > t0 ? (t - t0)/(t1 - t0) : 1;
  return [x0 + (x1 - x0)*k, y0 + (y1 - y0)*k, z0*(z1/z0)**k];
}
/* The label itself does not shake with the road: it goes where the tip is on average. */
function tagRest(g, t){
  let x = 0, y = 0; const N = 9;
  for (let i = 0; i < N; i++){ const q = tagTip(g, clamp(t + (i/(N-1) - .5), g.a, g.b)); x += q[0]/N; y += q[1]/N; }
  return [x, y];
}
/* A label belongs to one extract, the one it was placed in, and is never seen in
   another; without extracts, to the whole clip. Nothing is written for that: it is
   told by the places known in each. Several only for a label once cut in two; none
   when its extract was removed: it is kept, and comes back with it. */
function tagHomes(p, g){
  const S = effSegs(p), over = S.map(s => Math.min(g.b, s.b) - Math.max(g.a, s.a)), L = S.map((s, i) => i).filter(i => over[i] > .05);
  const has = L.filter(i => g.pts.some(q => q[0] > S[i].a - .05 && q[0] < S[i].b + .05)); if (has.length || !L.length) return has;
  return [L.reduce((a, b) => over[b] > over[a] ? b : a)];
}
/* The same labels, each one cut so as to belong to a single extract. */
const tagCut = (p, L) => L.flatMap(g => { const H = tagHomes(p, g), S = effSegs(p); return H.length > 1 ? H.map(i => tagPart(g, S[i].a, S[i].b)) : [g]; });
function tagSeen(p, g, t){
  const H = tagHomes(p, g), S = effSegs(p); return !H.length || H.some(i => t > S[i].a - .05 && t < S[i].b + .05);
}
/* Draws the labels of a clip. R: the whole picture (uncropped) on the canvas;
   V: what can be seen of it, where the labels must hold; k: size, 1 for a full HD
   frame. `edit` (the index of the one being worked on) shows them without fading.
   Gives the boxes, to be taken with the mouse. */
function drawTags(g, p, layers, R, V, k, edit){
  const out = [], base = g.globalAlpha;
  tagsOf(p).forEach((q, n) => {
    for (const l of layers){
      if (l.t < q.a - 1e-3 || l.t > q.b + 1e-3 || !tagSeen(p, q, l.t)) continue;
      const [tx, ty, tz] = tagTip(q, l.t), [sx, sy] = tagRest(q, l.t), at = (x, y) => [R.x + (x/100 + l.dx*V.w/R.w)*R.w, R.y + y*R.h/100];
      const [x, y] = at(tx, ty), away = Math.max(V.x - x, x - V.x - V.w, V.y - y, y - V.y - V.h, 0);
      const come = edit != null ? 1 : easeOutCubic(clamp(Math.min(l.t - q.a, q.b - l.t)/Math.min(TAG.fade, (q.b - q.a)/3 || 1), 0, 1));
      const a = base*l.a*clamp(come*2, 0, 1)*clamp(1 - away/(40*k), 0, 1); if (a < .01) continue;
      const text = q.text || '…', size = 38*k; g.save(); g.globalAlpha = a; g.font = FONT(600, size);
      const w = Math.max(g.measureText(text).width + 44*k, 90*k), h = 68*k, m = 14*k; let [cx, cy] = at(sx + q.dx, sy + q.dy);
      // the object may have grown: the label steps back, so as not to cover it
      const clear = q.r*tz*R.w/100*1.35 + 24*k, far = Math.hypot(cx - x, cy - y) || 1, want = clear + 40*k + h/2 + Math.abs(cx - x)/far*(w - h)/2;
      if (far < want){ cx = x + (cx - x)/far*want; cy = y + (cy - y)/far*want; }
      cx = clamp(cx, V.x + w/2 + m, Math.max(V.x + w/2 + m, V.x + V.w - w/2 - m)); cy = clamp(cy, V.y + h/2 + m, Math.max(V.y + h/2 + m, V.y + V.h - h/2 - m));
      cx = lerp(x, cx, come); cy = lerp(y, cy, come);
      const inside = Math.abs(x - cx) < w/2 && Math.abs(y - cy) < h/2, len = Math.hypot(x - cx, y - cy) || 1, stop = Math.min(len, clear);      // the line ends before the object, which stays in full view
      g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 10*k; g.shadowOffsetY = 2*k;
      if (!inside){ g.strokeStyle = '#fff'; g.lineWidth = 5*k; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(x - (x - cx)/len*stop, y - (y - cy)/len*stop); g.stroke(); }
      const s = .6 + .4*come; g.translate(cx, cy); g.scale(s, s);
      g.beginPath(); g.roundRect(-w/2, -h/2, w, h, 17*k); g.fillStyle = '#fff'; g.fill(); g.shadowColor = 'transparent';
      g.beginPath(); g.roundRect(-w/2 + 5*k, -h/2 + 5*k, w - 10*k, h - 10*k, 12*k); g.fillStyle = q.c || TAG.color; g.fill();
      g.fillStyle = tagInk(q.c || TAG.color); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, 2*k); g.restore();
      out.push({ n, x, y, r:q.r*tz*R.w/100, cx, cy, w, h });
    }
  });
  g.globalAlpha = base; return out;
}
const tagInk = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return .299*r + .587*g + .114*b > 175 ? '#14181f' : '#fff'; };
/* In the video: u, moment of the edit; the clip, cropped, is drawn in x, y, w, h. */
function drawClipTags(g, p, u, x, y, w, h, V, k){
  if (!tagsOf(p).length || w < 60) return;
  const { layers, over, blur } = clipLayers(p, u), [cx, cy, cw, ch] = p.crop || [0, 0, 100, 100], R = { w:w*100/cw, h:h*100/ch }, els = [p.el, p.el2];
  R.x = x - cx*R.w/100; R.y = y - cy*R.h/100; V = V || { x, y, w, h };
  // during playback, the picture shown is the one of the player, a little beside the clock
  const L = layers.map(l => { const v = els[l.k % 2], t = v && !v.paused && Math.abs(v.currentTime - l.t) < .4 ? v.currentTime : l.t; return { ...l, t }; });
  g.save(); g.globalAlpha *= (1 - (over ? over.a : 0))*(1 - blur); drawTags(g, p, L, R, V, k || clamp(V.w/W, .6, 1)); g.restore();
}
/* What is seen of a picture drawn in a frame, less the caption at the bottom. */
function tagRoom(x, y, w, h, mx, my, foot){
  mx = Math.max(0, mx); my = Math.max(0, my); return { x:x + mx, y:y + my, w:w - 2*mx, h:h - my - Math.max(my, foot) };
}

/* ---- following ---- */
/* Reads frames of the file one by one, in a player of its own. */
async function tagReader(p){
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
  await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('video')); v.src = mediaUrl(p); setTimeout(() => j(new Error('video')), 15000); });
  const k = Math.min(1, TAG.side/Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(v.videoWidth*k); c.height = Math.round(v.videoHeight*k);
  const g = c.getContext('2d', { willReadFrequently:true }), grab = () => ({ data:g.getImageData(0, 0, c.width, c.height).data, w:c.width, h:c.height });
  const at = async t => { if (Math.abs(v.currentTime - t) > 1e-3) await seekVideo(v, t); g.drawImage(v, 0, 0, c.width, c.height); return grab(); };
  // straight from the decoder when the file allows it, and when it shows the same picture as the player
  let fast = null;
  try {
    fast = await ClipFrames.open(p.file, (f, turn) => {
      const q = turn % 2, w = q ? c.height : c.width, h = q ? c.width : c.height; g.save(); g.translate(c.width/2, c.height/2); g.rotate(turn*Math.PI/2); g.drawImage(f, -w/2, -h/2, w, h); g.restore(); return grab();
    });
  } catch(e){ fast = null; }
  let sure = false; const same = (a, b) => { let s = 0, n = 0; for (let i = 0; i < a.data.length; i += 388, n++) s += Math.abs(a.data[i] - b.data[i]); return s/n < 4; };
  return { w:c.width, h:c.height, at, team:Follow.team(), get fast(){ return !!fast; },
           async many(T, job){
             if (fast) try { const L = await fast.many(T); if (!sure && !same(L[0], await at(T[0]))) throw new Error('another picture'); sure = true; return L; } catch(e){ fast?.close(); fast = null; }
             const L = []; for (const t of T){ if (job?.stop) return null; L.push(await at(t)); } return L;
           },
           close(){ fast?.close(); this.team?.close(); v.onerror = null; v.removeAttribute('src'); v.load(); c.width = c.height = 0; } };
}
/* From a point to time `end`, forwards or backwards: the places found, and whether it was lost. */
async function tagRun(read, q, r, end, job){
  const dir = end > q[0] ? 1 : -1, T = [], out = []; for (let t = q[0] + dir*TAG.step; dir*(end - t) > .02; t += dir*TAG.step) T.push(t);
  if (Math.abs(end - q[0]) > .02) T.push(end);
  const z = q[4] || 1; let s = Follow.start(await read.at(q[0]), q[1]*read.w/100, q[2]*read.h/100, r*z*read.w/100), last = performance.now();
  const done = job.done, STOP = {}, pause = async () => { if (performance.now() - last > 24){ await nextTask(); last = performance.now(); } if (job.stop) throw STOP; };
  const part = i => { const o = i < T.length ? read.many(T.slice(i, i + TAG.chunk), job) : null; o?.catch(() => {}); return o; };      // the next second is read while this one is computed
  let next = part(0);
  for (let i = 0; i < T.length; i += TAG.chunk){
    const L = T.slice(i, i + TAG.chunk), F = await next; if (job.stop || !F) return { pts:out, stopped:true }; job.done = done + i + L.length/2; job.show(); next = part(i + TAG.chunk);
    let o; try { o = await Follow.run(s, F, pause, read.team?.tries); } catch(e){ if (e === STOP) return { pts:out, stopped:true }; throw e; }
    o.places.forEach(([x, y, k], n) => { if (n % 2 || n === o.places.length - 1) out.push([round3(L[n]), round2(x*100/read.w), round2(y*100/read.h), 0, round2(z*k)]); });      // one in two is enough to draw
    job.done = done + i + L.length; job.show();
    if (o.lost) return { pts:out, lost:true };
    s = o.state;
  }
  return { pts:out };
}
/* Moves the points found between two others so that they arrive on the second. */
function tagBend(L, from, to){
  if (!L.length) return L;
  const e = L[L.length-1], T = to[0] - from[0]; if (Math.abs(e[0] - to[0]) > .05) return L;
  const dx = to[1] - e[1], dy = to[2] - e[2], dz = (to[4] || 1)/(e[4] || 1); return L.map(([t, x, y, , z]) => { const k = (t - from[0])/T; return [t, round2(x + dx*k), round2(y + dy*k), 0, round2((z || 1)*dz**k)]; });
}
/* A tip placed by hand at time t: what was found before it bends to pass there. */
function tagPlace(g, t, x, y, z){
  t = round3(t); const [ox, oy, oz] = tagTip(g, t), me = [t, round2(x), round2(y), 1, round2(z || oz)], dx = x - ox, dy = y - oy, had = t >= g.pts[0][0] && t <= g.pts[g.pts.length-1][0];
  const hand = g.pts.filter(q => q[3]), prev = hand.filter(q => q[0] < t - .02).pop(), next = hand.find(q => q[0] > t + .02), lo = prev ? prev[0] : -1e9, hi = next ? next[0] : 1e9;
  const pts = g.pts.filter(q => Math.abs(q[0] - t) > .02).map(q => {
    if (!had || q[3] || q[0] <= lo || q[0] >= hi) return q;
    const k = q[0] < t ? (prev ? (q[0] - lo)/(t - lo) : 1) : next ? (hi - q[0])/(hi - t) : 1; return [q[0], round2(q[1] + dx*k), round2(q[2] + dy*k), 0, q[4] || 1];
  });
  return { ...g, a:Math.min(g.a, t), b:Math.max(g.b, t), pts:[...pts, me].sort((a, b) => a[0] - b[0]) };
}
/* The part of a label between two moments, or null when no place is known there. */
function tagPart(g, a, b){
  const pts = g.pts.filter(q => q[0] > a - .05 && q[0] < b + .05); return pts.length ? { ...g, a:clamp(g.a, a, b), b:clamp(g.b, a, b), pts } : null;
}
/* Follows the object from the point placed at time t: on to the next one placed
   by hand or to the end, and back to the start when nothing is known there.
   Gives the new label, and the moment where it was lost, if it was. */
async function tagFollow(p, g, t, job){
  const at = q => g.pts.find(x => Math.abs(x[0] - q) < .021), [mx, my, mz] = tagTip(g, t), me = at(t) || [t, mx, my, 0, mz], next = g.pts.find(q => q[3] && q[0] > me[0] + .02), end = next ? next[0] : g.b;
  const before = g.pts.filter(q => q[0] < me[0] - .02), back = !before.length && g.a < me[0] - .05, gap = before.length ? before[before.length-1] : null, fill = gap && me[0] - gap[0] > .2;
  job.total = Math.ceil((end - me[0])/TAG.step) + (back ? Math.ceil((me[0] - g.a)/TAG.step) : 0) + (fill ? Math.ceil((me[0] - gap[0])/TAG.step) : 0); job.done = 0;
  const read = await tagReader(p); let lostA = null, lostB = null;
  try {
    let pts = [...before, me, ...g.pts.filter(q => next && q[0] >= next[0] - .001)], a = g.a, b = g.b; const add = L => { pts = [...pts, ...L].sort((x, y) => x[0] - y[0]); };
    if (end > me[0] + .05){
      const o = await tagRun(read, me, g.r, end, job);
      if (o.stopped){ if (next || !o.pts.length) return null; const z = o.pts[o.pts.length-1][0]; return { tag:{ ...g, b:Math.min(p.duration, Math.max(z, g.a + .5)), pts:[...pts, ...o.pts] }, lostA, lostB }; }   // stopped by hand: up to there
      if (next){ const L = tagBend(o.pts, me, next).filter(q => q[0] < next[0] - .02); add(L); if (o.lost) lostB = L.length ? L[L.length-1][0] : me[0]; }
      else { add(o.pts); if (o.lost){ b = o.pts.length ? o.pts[o.pts.length-1][0] : me[0]; lostB = b; } }
    }
    if (back){ const o = await tagRun(read, me, g.r, g.a, job); if (o.stopped) return null; add(o.pts); if (o.lost){ a = o.pts.length ? o.pts[o.pts.length-1][0] : me[0]; lostA = a; } }
    if (fill){ const o = await tagRun(read, gap, g.r, me[0], job); if (!o.lost && !o.stopped) add(tagBend(o.pts, gap, me).filter(q => q[0] < me[0] - .02)); }
    // seen for less than half a second: shown that long all the same, still
    if (b - a < .5) b = Math.min(p.duration, a + .5);
    return { tag:{ ...g, a, b, pts }, lostA, lostB, kept:!!next };
  } finally { read.close(); }
}
