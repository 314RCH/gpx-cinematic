"use strict";
/* ======================================================================== */
/*  FOLLOWING AN OBJECT IN A VIDEO                                          */
/* ======================================================================== */
/* Follows a small part of the picture from one frame to the next, for the labels
   of tags.js. Only arithmetic here: a frame is { data (RGBA), w, h }.
   Each patch is compared by its colours, whatever the light (normalised
   correlation), in two steps: the surroundings first, which tell how the camera
   moved, then the object itself, near where it is expected. The object is
   compared with what it was when pointed at and with what it has become since. */
const followCode = () => {
  const LOST = .5;
  /* Patch of (2r+1)² points around x, y, every `st` pixels: values minus their mean, norm 1. */
  function patch(f, x, y, r, st){
    const n = 2*r + 1, out = new Float32Array(n*n*3), { data, w, h } = f; let k = 0;
    const whole = Number.isInteger(st) && Number.isInteger(x) && Number.isInteger(y);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++){
      const u = Math.min(w - 1, Math.max(0, x + i*st)), v = Math.min(h - 1, Math.max(0, y + j*st));
      if (whole){ const o = (v*w + u)*4; out[k++] = data[o]; out[k++] = data[o+1]; out[k++] = data[o+2]; continue; }
      const X = Math.min(w - 2, Math.floor(u)), Y = Math.min(h - 2, Math.floor(v)), p = u - X, q = v - Y, o = (Y*w + X)*4, d = o + w*4;
      for (let c = 0; c < 3; c++) out[k++] = (data[o+c]*(1-p) + data[o+4+c]*p)*(1-q) + (data[d+c]*(1-p) + data[d+4+c]*p)*q;
    }
    const g = weights(r);                                    // the middle counts most: the edge is often background
    for (let c = 0; c < 3; c++){ let m = 0; for (let i = c, q = 0; i < k; i += 3, q++) m += out[i]*g[q]; for (let i = c, q = 0; i < k; i += 3, q++) out[i] = (out[i] - m)*g.root[q]; }
    let s = 0; for (let i = 0; i < k; i++) s += out[i]*out[i]; s = Math.sqrt(s) || 1; for (let i = 0; i < k; i++) out[i] /= s;
    return out;
  }
  const _w = new Map();
  function weights(r){
    if (_w.has(r)) return _w.get(r);
    const n = 2*r + 1, g = new Float32Array(n*n); let s = 0;
    for (let j = -r, k = 0; j <= r; j++) for (let i = -r; i <= r; i++, k++) s += g[k] = Math.exp(-(i*i + j*j)/(2*(.55*r)**2));
    for (let k = 0; k < g.length; k++) g[k] /= s;
    g.root = g.map(Math.sqrt); _w.set(r, g); return g;
  }
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]*b[i]; return s; };
  const mix = (a, b, q) => { const o = new Float32Array(a.length); let s = 0; for (let i = 0; i < o.length; i++){ o[i] = a[i]*(1 - q) + b[i]*q; s += o[i]*o[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s; return o; };
  /* How much the patch around x, y looks like the patch `m` was made from: the same
     as dot(patch(f, x, y, r, st), …), in one pass and without storing anything. */
  function model(p, r){
    const g = weights(r).root, t = new Float32Array(p.length), S = [0, 0, 0]; for (let i = 0, q = 0; q < g.length; q++) for (let c = 0; c < 3; c++, i++) S[c] += t[i] = p[i]*g[q];
    return { t, S, r, g:weights(r) };
  }
  function like(f, x, y, st, { t, S, r, g }){
    const { data, w, h } = f; let k = 0, n = 0, a = 0, b = 0, c = 0, e = 0, d = 0;
    if (Number.isInteger(st) && Number.isInteger(x) && Number.isInteger(y)){
      for (let j = -r; j <= r; j++){
        const v = y + j*st, row = (v < 0 ? 0 : v > h - 1 ? h - 1 : v)*w;
        for (let i = -r; i <= r; i++, n++, k += 3){
          const u = x + i*st, o = (row + (u < 0 ? 0 : u > w - 1 ? w - 1 : u))*4, A = data[o], B = data[o+1], C = data[o+2], q = g[n];
          a += A*q; b += B*q; c += C*q; e += (A*A + B*B + C*C)*q; d += A*t[k] + B*t[k+1] + C*t[k+2];
        }
      }
    } else for (let j = -r; j <= r; j++){
      const v = Math.min(h - 1, Math.max(0, y + j*st)), Y = Math.min(h - 2, Math.floor(v)), Q = v - Y;
      for (let i = -r; i <= r; i++, n++, k += 3){
        const u = Math.min(w - 1, Math.max(0, x + i*st)), X = Math.min(w - 2, Math.floor(u)), P = u - X, o = (Y*w + X)*4, l = o + w*4, z0 = (1-P)*(1-Q), z1 = P*(1-Q), z2 = (1-P)*Q, z3 = P*Q, q = g[n];
        const A = data[o]*z0 + data[o+4]*z1 + data[l]*z2 + data[l+4]*z3, B = data[o+1]*z0 + data[o+5]*z1 + data[l+1]*z2 + data[l+5]*z3, C = data[o+2]*z0 + data[o+6]*z1 + data[l+2]*z2 + data[l+6]*z3;
        a += A*q; b += B*q; c += C*q; e += (A*A + B*B + C*C)*q; d += A*t[k] + B*t[k+1] + C*t[k+2];
      }
    }
    const z = e - a*a - b*b - c*c; return z > 1e-6 ? (d - a*S[0] - b*S[1] - c*S[2])/Math.sqrt(z) : 0;
  }
  function best(f, cx, cy, R, step, st, m, less){
    let b = { s:-9, x:cx, y:cy };
    for (let dy = -R; dy <= R; dy += step) for (let dx = -R; dx <= R; dx += step){
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= f.w || y >= f.h) continue;
      const s = like(f, x, y, st, m) - (less ? less(x, y) : 0); if (s > b.s) b = { s, x, y };
    }
    return b;
  }
  /* ---- small or far away: hold to what it looked like. `size`: half its width, in pixels ---- */
  function startFar(f, x, y, size){
    const r = Math.max(4, Math.min(12, Math.round(size))), st = Math.max(1, Math.round(size/r)), W = Math.max(3, Math.round(size*5/12));
    const X = Math.round(x), Y = Math.round(y), first = patch(f, X, Y, r, st);
    return { x, y, s:size, size, ox:x - X, oy:y - Y, f, X, Y, r, st, W, first, now:first, around:patch(f, X, Y, 12, W), vx:0, vy:0, k:1, bad:0, score:1 };
  }
  function nextFar(q, f){
    const R = Math.round(Math.max(f.w*.035, q.r*q.st*2));
    // 1. how the surroundings moved
    const A = model(q.around, 12); let c = best(f, q.X, q.Y, R, 3, q.W, A); c = best(f, c.x, c.y, 3, 1, q.W, A);
    // 2. the object, near there or where its own pace leads. What it has become counts
    //    more and more as it stops looking like what it was.
    const st = q.st*q.k, near = Math.max(6, Math.round(q.r*q.st*.9)), px = Math.round(c.x + q.vx), py = Math.round(c.y + q.vy);
    const old = q.firm ? .45 : Math.max(0, Math.min(.45, (q.like ?? 1) - .4)), M = model(q.now.map((v, i) => old*q.first[i] + (1 - old)*v), q.r), pull = .25/(near*near);
    const g = near > 10 ? 3 : 1, less = (x, y) => pull*((x - px)**2 + (y - py)**2);
    let o = best(f, px, py, near, g, st, M, less);
    if (g > 1) o = best(f, o.x, o.y, 2, 1, st, M, less);
    const at = (x, y, z = st) => like(f, x, y, z, M), s = at(o.x, o.y);
    const sub = (a, b, c) => { const d = a - 2*b + c; return d < -1e-6 ? Math.max(-.5, Math.min(.5, .5*(a - c)/d)) : 0; };
    const x = o.x + sub(at(o.x - 1, o.y), s, at(o.x + 1, o.y)), y = o.y + sub(at(o.x, o.y - 1), s, at(o.x, o.y + 1));
    // 3. nearer or farther
    let k = q.k; const here = at(x, y), up = at(x, y, st*1.06), down = at(x, y, st/1.06);
    if (Math.max(up, down) > here + .004) k = Math.max(.35, Math.min(4, k*(up > down ? 1.02 : 1/1.02)));
    const p = patch(f, x, y, q.r, q.st*k), score = Math.max(here, dot(p, q.now)), bad = score < LOST ? q.bad + 1 : 0;
    return { ...q, s:q.size*k, x:x + q.ox, y:y + q.oy, X:Math.round(x), Y:Math.round(y), k, score, bad, lost:bad >= 4, like:.8*(q.like ?? 1) + .2*dot(p, q.first),
             now:score > .55 ? mix(q.now, p, .2) : q.now, around:mix(q.around, patch(f, Math.round(x), Math.round(y), 12, q.W), .5),
             vx:.7*q.vx + .3*(x - c.x), vy:.7*q.vy + .3*(y - c.y) };
  }
  /* ---- growing, shrinking or turning: from each frame to the next, by its small parts ---- */
  const grid = s => { const r = Math.max(4, Math.min(12, Math.round(s))); return [r, Math.max(.5, s/r)]; };
  function startNear(f, x, y, size){
    const [r, st] = grid(size), now = patch(f, x, y, r, st), W = Math.max(3, Math.round(size*5/12));
    return { x, y, s:size, s0:size, r, now, views:[{ p:now, s:size, r }], f, bad:0, score:1, vx:0, vy:0, W, around:patch(f, Math.round(x), Math.round(y), 12, W) };
  }
  const med = L => { L.sort((a, b) => a - b); const m = L.length >> 1; return L.length % 2 ? L[m] : (L[m-1] + L[m])/2; };
  const peak = (a, b, c) => { const d = a - 2*b + c; return d < -1e-6 ? Math.max(-.5, Math.min(.5, .5*(a - c)/d)) : 0; };
  /* Small patches spread over the object, each found again on its own: their common
     move gives the place, their spreading apart gives the change of size. */
  function flow(q, f, x, y){
    const N = 3, L = [], st = Math.max(1, q.s/14), R = Math.max(3, Math.min(8, Math.round(q.s*.12))), r = 3;
    for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++){
      if (i*i + j*j > N*N + 1) continue;
      const a = i/N*q.s*.8, b = j/N*q.s*.8, X = q.x + a, Y = q.y + b; if (X < 2 || Y < 2 || X > q.f.w - 3 || Y > q.f.h - 3) continue;
      const p = model(patch(q.f, X, Y, r, st), r); let c = best(f, x + a, y + b, R, R > 5 ? 2 : 1, st, p); if (R > 5) c = best(f, c.x, c.y, 1, 1, st, p);
      if (c.s < .7) continue;
      const at = (u, v) => like(f, u, v, st, p), cx = c.x + peak(at(c.x - 1, c.y), c.s, at(c.x + 1, c.y)), cy = c.y + peak(at(c.x, c.y - 1), c.s, at(c.x, c.y + 1));
      L.push([a, b, cx - x, cy - y]);
    }
    if (L.length < 8) return null;
    const K = []; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++){ const d = Math.hypot(L[i][0] - L[j][0], L[i][1] - L[j][1]); if (d > q.s*.5) K.push(Math.hypot(L[i][2] - L[j][2], L[i][3] - L[j][3])/d); }
    const k = Math.max(.8, Math.min(1.25, med(K))), dx = med(L.map(v => v[2] - v[0]*k)), dy = med(L.map(v => v[3] - v[1]*k));
    const near = L.filter(v => Math.hypot(v[2] - v[0]*k - dx, v[3] - v[1]*k - dy) < Math.max(1.5, q.s*.08)).length;
    return { x:x + dx, y:y + dy, k, share:near/L.length, n:L.length };
  }
  function nextNear(q, f){
    const R = Math.round(Math.max(f.w*.05, q.s*1.2)), X = Math.round(q.x), Y = Math.round(q.y);
    // 1. how the surroundings moved
    const G = Math.max(4, Math.round(R/14)), A = model(q.around, 12); let c = best(f, X, Y, R, G, q.W, A); if (G > 5) c = best(f, c.x, c.y, G, 3, q.W, A); c = best(f, c.x, c.y, G > 5 ? 2 : 4, 1, q.W, A);
    // 2. the object as it was just before, near there or where its own pace leads
    const st = q.s/q.r, px = q.x + c.x - X + q.vx, py = q.y + c.y - Y + q.vy, near = Math.max(6, Math.round(q.s*.9)), g = near > 10 ? Math.max(3, Math.round(near/9)) : 1, pull = .2/(near*near);
    const M = model(q.now, q.r), less = (x, y) => pull*((x - px)**2 + (y - py)**2);
    let o = best(f, px, py, near, g, st, M, less); if (g > 4) o = best(f, o.x, o.y, g, 3, st, M, less); if (g > 1) o = best(f, o.x, o.y, 2, 1, st, M, less);
    // 3. its small parts: place and size
    const m = flow(q, f, o.x, o.y); let x = o.x, y = o.y, s = q.s;
    if (m && m.share > .4){ x = m.x; y = m.y; s = q.s*m.k; }
    s = Math.max(4, Math.min(f.h*.45, s));
    // 4. a view kept from before, when it still fits, takes back the small errors that add up
    let kept = -1, v = null; for (const w of q.views) if (Math.abs(Math.log(w.s/s)) < .5){ const a = dot(patch(f, x, y, w.r ?? q.r, s/(w.r ?? q.r)), w.p); if (a > kept){ kept = a; v = w; } }
    if (v && kept > .6){
      const r = v.r ?? q.r, K = model(v.p, r), u = Math.max(.5, s*.04), at = (a, b, z) => like(f, a, b, z/r, K); let b = { s:kept, x, y, z:s };
      for (let n = 0; n < 2; n++) for (const [dx, dy, dz] of [[u,0,1],[-u,0,1],[0,u,1],[0,-u,1],[0,0,1.03],[0,0,1/1.03]]){ const e = at(b.x + dx, b.y + dy, b.z*dz); if (e > b.s + .002) b = { s:e, x:b.x + dx, y:b.y + dy, z:b.z*dz }; }
      x += (b.x - x)*.6; y += (b.y - y)*.6; s *= (b.z/s)**.6; kept = b.s;
    }
    const [r] = grid(s), now = patch(f, x, y, r, s/r), same = dot(r === q.r ? now : patch(f, x, y, q.r, s/q.r), q.now), score = Math.max(same, kept), out = x < f.w*.006 || y < f.h*.006 || x > f.w*.994 || y > f.h*.994, bad = out ? 4 : same < LOST ? q.bad + 1 : 0;
    let views = q.views; if (kept < .75 && same > .7) views = [views[0], ...views.slice(1).slice(-5), { p:now, s, r }];
    const W = Math.max(3, Math.round(s*5/12)), d = .3;
    return { ...q, x, y, s, r, now, views, f, score, kept, like:same, share:m ? m.share : 0, bad, lost:bad >= 4, W, around:patch(f, Math.round(x), Math.round(y), 12, W), vx:(1 - d)*q.vx + d*(x - q.x - c.x + X), vy:(1 - d)*q.vy + d*(y - q.y - c.y + Y) };
  }
  /* A second or so of frames, one in 0.04 s. Each way of following is tried, then
     checked by going back from where it ended: a tip that slid onto the background
     does not return to the object. Gives the places found, with the size compared to
     the first one, and where the object was lost, if it was. */
  const start = (f, x, y, size) => ({ x, y, s:size, s0:size, u:1, f, far:startFar(f, x, y, size) });
  const WAYS = [
    { step:2, from:q => ({ ...q.far, firm:true }), next:nextFar, start:startFar }, { step:2, from:q => ({ ...q.far, firm:false }), next:nextFar, start:startFar },
    { step:1, from:q => q.near || startNear(q.f, q.x, q.y, q.s), next:nextNear, start:startNear }];
  async function run(q, frames, pause = async () => {}, tries = (q, frames, pause) => Promise.all(WAYS.map((w, n) => tryWay(n, q, frames, pause)))){
    let o = await attempt(q, frames, tries, pause);
    // lost: a frame drawn around an object holds some background too, its middle may be enough
    for (const u of [.6, .36]) if (o.lost && u < q.u && q.s/q.u*u >= 6){ const t = await attempt(within(q, u), frames, tries, pause); if (!t.lost || t.places.length > o.places.length) o = t; }
    return o;
  }
  const within = (q, u) => ({ ...q, s:q.s/q.u*u, u, near:null, far:startFar(q.f, q.x, q.y, q.s/q.u*u) });      // `u`: share of the object that is followed
  async function tryWay(way, q, frames, pause){
      const n = frames.length, w = WAYS[way], I = []; for (let i = n - 1; i >= 0; i -= w.step) I.unshift(i);
      const F = [], out = a => a.x < 2 || a.y < 2 || a.x > q.f.w - 3 || a.y > q.f.h - 3; let a = w.from(q);
      for (const i of I){ await pause(); a = w.next(a, frames[i]); if (out(a)) a.lost = true; F.push(a); if (a.lost) break; }
      let good = a.lost ? Math.max(0, F.length - 4) : F.length, err = 0;
      if (good){
        const z = F[good-1]; let b = w.start(frames[I[good-1]], z.x, z.y, z.s);
        for (let i = good - 2; i >= -1; i--){
          await pause(); const v = i < 0 ? q : F[i]; b = w.next(b, i < 0 ? q.f : frames[I[i]]);
          const e = Math.hypot(b.x - v.x, b.y - v.y)/Math.max(5, v.s*.7); err = Math.max(err, e); if (e > 1) good = Math.max(0, i);
        }
      }
      // every frame has its place, those skipped by a straight line
      const L = []; let p = { i:-1, x:q.x, y:q.y, s:q.s };
      for (let m = 0; m < good; m++){ const v = F[m], i = I[m]; for (let j = p.i + 1; j <= i; j++){ const u = (j - p.i)/(i - p.i); L.push([p.x + (v.x - p.x)*u, p.y + (v.y - p.y)*u, (p.s + (v.s - p.s)*u)/(q.s0*q.u)]); } p = { i, x:v.x, y:v.y, s:v.s }; }
      return { way, L, a, err, grew:good ? Math.abs(Math.log(F[good-1].s/q.s)) : 0, s:F.reduce((s, v) => s + v.score, 0)/F.length };
  }
  async function attempt(q, frames, tries, pause){
    const n = frames.length, T = await tries(q, frames, pause);
    const all = T.filter(t => t.L.length === n), near = all.find(t => t.way === 2), far = all.filter(t => t !== near).sort((a, b) => Math.abs(a.err - b.err) > .3 ? a.err - b.err : b.s - a.s)[0];
    const t = near && (!far || (near.grew > GREW && near.err < .6)) ? near : far || T.sort((a, b) => b.L.length - a.L.length)[0], ok = t.L.length === n; if (!ok) return { places:t.L, lost:true, state:null };
    const { a } = t, f = frames[n-1], s = a.s; return { places:t.L, lost:false, way:t === near ? 'near' : 'far', state:{ x:a.x, y:a.y, s, s0:q.s0, u:q.u, f, far:t === near ? startFar(f, a.x, a.y, s) : a, near:t === near ? a : null } };
  }
  const GREW = .12;
  /* The ways tried at the same time, each on its own core: this same code, run
     again in a worker. A frame is sent once and then named by its number. Without
     workers, or if one fails, null: everything is then computed here. */
  function team(){
    const W = [], wait = new Map(); let n = 0, ids = 0, dead = false, sent = new Set();
    const close = () => { dead = true; W.forEach(w => w.terminate()); for (const r of wait.values()) r(null); wait.clear(); };
    const url = URL.createObjectURL(new Blob([`"use strict";(${followCode})()`], { type:'text/javascript' }));
    try { for (let i = 0; i < WAYS.length; i++){ const w = new Worker(url); w.onmessage = e => { const r = wait.get(e.data.n); wait.delete(e.data.n); r && r(e.data.t); }; w.onerror = close; W.push(w); } } catch(e){ close(); return null; } finally { setTimeout(() => URL.revokeObjectURL(url), 10000); }
    const id = f => f.id ??= ++ids;
    return { close, get dead(){ return dead; }, async tries(q, frames, pause){
      if (!dead){
        const all = [q.f, ...frames], keep = all.map(id), news = all.filter(f => !sent.has(f.id)).map(({ id, data, w, h }) => ({ id, data, w, h })); sent = new Set(keep);
        const ask = W.map((w, way) => new Promise(r => { const k = ++n; wait.set(k, r); w.postMessage({ n:k, way, keep, news, q:pack(q), frames:frames.map(id) }); }));
        let T = null; Promise.all(ask).then(t => T = t); while (!T){ await new Promise(r => setTimeout(r, 2)); await pause(); }
        if (T.every(Boolean)){ const by = new Map(all.map(f => [f.id, f])); for (const t of T) t.a = unpack(t.a, by); return T; }
        if (!dead) close();
      }
      return Promise.all(WAYS.map((w, way) => tryWay(way, q, frames, pause)));
    } };
  }
  const FRAMES = ['f', 'far', 'near'];
  const pack = q => { const o = { ...q }; for (const k of FRAMES) if (o[k]) o[k] = k === 'f' ? o.f.id : pack(o[k]); return o; };
  const unpack = (q, by) => { const o = { ...q }; for (const k of FRAMES) if (o[k]) o[k] = k === 'f' ? by.get(o.f) : unpack(o[k], by); return o; };
  if (typeof WorkerGlobalScope !== 'undefined'){
    const held = new Map();
    onmessage = async ({ data:m }) => {
      let t = null; try {
        for (const k of held.keys()) if (!m.keep.includes(k)) held.delete(k); for (const f of m.news) held.set(f.id, f);
        t = await tryWay(m.way, unpack(m.q, held), m.frames.map(k => held.get(k)), async () => {}); t.a = pack(t.a);
      } catch(e){ t = null; }
      postMessage({ n:m.n, t });
    };
  }
  return { start, run, tryWay, team };
};
const Follow = followCode();
