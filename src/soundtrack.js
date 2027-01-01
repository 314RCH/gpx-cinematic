"use strict";
/* ======================================================================== */
/*  SOUNDTRACK                                                              */
/* ======================================================================== */
/* Each track has its own music folder (mp3, m4a, wav…). The songs play one
   after the other from the very start of the video, in the order chosen in
   the 🎵 Soundtrack tab, each with its own volume and fade in / fade out;
   consecutive songs overlap by the crossfade time, a song is extended when
   they are shorter than the video, and everything fades out
   over the last seconds of the video. The same plan drives the preview
   (Web Audio, clocked on the audio so picture and sound stay in sync) and
   the export (rendered offline, then encoded to AAC into the MP4). */
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
const MUSIC_DEFAULTS = { vol:0.8, xfade:3, endFade:3, loop:false, extend:true };
function musicFromSaved(m){
  m = m || {};
  return { folder:m.folder || '', dir:null, vol:Number.isFinite(m.vol) ? m.vol : MUSIC_DEFAULTS.vol,
           xfade:Number.isFinite(m.xfade) ? m.xfade : MUSIC_DEFAULTS.xfade,
           endFade:Number.isFinite(m.endFade) ? m.endFade : MUSIC_DEFAULTS.endFade,
           loop:!!m.loop, extend:m.extend !== false, items:[], saved:Array.isArray(m.items) ? m.items : [] };
}
function musicForSave(t){
  const m = t.music; if (!m) return null;
  const items = m.items.map(i => ({ name:i.name, on:i.on, vol:i.vol, fin:i.fin, fout:i.fout }));
  for (const x of m.saved) if (!items.some(i => i.name === x.name)){       // file missing: kept, after the song it followed
    const { after, ...it } = x, k = items.findIndex(i => i.name === after);
    items.splice(after === undefined ? items.length : k + 1, 0, it);
  }
  return { folder:m.folder, vol:m.vol, xfade:m.xfade, endFade:m.endFade, loop:m.loop, extend:m.extend, items };
}
const curMusic = () => { const e = activeEntry(); return e ? (e.music || (e.music = musicFromSaved())) : null; };
const hasMusic = (m = curMusic()) => !!(m && m.items.some(i => i.on && i.dur > 0.5));

/* ---- voice comments ----
   Recorded comments from the track's audio folder, placed freely on the
   timeline. Each one is anchored to a km of the track plus an offset in
   seconds (so it stays at its place when durations change, even inside a
   photo stop, where the marker is still). While a comment plays, the music
   is lowered automatically (ducking) and comes back up afterwards. */
const VOICE_DEFAULTS = { vol:1, duck:0.25, duckFade:0.6, clips:0.6 };
const num0 = (x, d) => Number.isFinite(x) ? x : d;
function voiceFromSaved(v){
  v = v || {};
  return { folder:v.folder || '', vol:num0(v.vol, VOICE_DEFAULTS.vol), duck:num0(v.duck, VOICE_DEFAULTS.duck),
           duckFade:num0(v.duckFade, VOICE_DEFAULTS.duckFade), clips:num0(v.clips, VOICE_DEFAULTS.clips), items:[], saved:Array.isArray(v.items) ? v.items : [] };
}
function voiceForSave(t){
  const v = t.voice; if (!v) return null;
  const items = v.items.map(i => ({ name:i.name, on:i.on, vol:i.vol, d:i.d == null ? null : Math.round(i.d*100)/100,
      off:i.off == null ? null : Math.round(i.off*1000)/1000, lat:i.lat ?? null, lon:i.lon ?? null })).concat(v.saved.filter(x => !v.items.some(i => i.name === x.name)));
  return { folder:v.folder, vol:v.vol, duck:v.duck, duckFade:v.duckFade, clips:v.clips, items };
}
const curVoice = () => { const e = activeEntry(); return e ? (e.voice || (e.voice = voiceFromSaved())) : null; };
const hasVoice = (v = curVoice()) => !!(v && v.items.some(i => i.on && i.d != null && i.dur > 0.05));
const hasSound = () => hasMusic() || hasVoice() || clipsWithSound().length > 0;
/* video time of an anchor, and the anchor of a video time */
const anchorTime = it => TL.intro + progressForDistance(it.d)*TL.travel + (it.off || 0);
function anchorAt(t){
  t = clamp(t, 0, TL.total);
  const f = frameAt(t), d = f.phase === 'intro' ? 0 : f.phase === 'outro' ? track.total : f.d, st = stateAt(track, d);
  return { d, off:t - (TL.intro + progressForDistance(d)*TL.travel), lat:st.lat, lon:st.lon };
}
var voiceVer = 0, voiceMemo = null;   // var: bumped by rebuildMotion, which may run before this script
function voicePlan(v = curVoice()){
  if (!v || !track) return [];
  if (voiceMemo && voiceMemo.v === v && voiceMemo.ver === voiceVer && voiceMemo.warp === warp && voiceMemo.T === TL.total && voiceMemo.tr === TL.travel)
    return voiceMemo.plan;
  const plan = v.items.filter(i => i.on && i.d != null && i.dur > 0.05)
    .map(it => { const start = clamp(anchorTime(it), 0, TL.total); return { it, start, end:start + it.dur }; })
    .filter(p => p.start < TL.total).sort((a, b) => a.start - b.start);
  voiceMemo = { v, ver:voiceVer, warp, T:TL.total, tr:TL.travel, plan };
  return plan;
}
/* Music level at video time t: lowered to v.duck while a comment plays. */
/* ---- sound of the clips ----
   What was recorded with the videos, over the extracts actually shown, with
   their transitions. The music goes down less than under a comment, and the
   clips themselves go down while a comment plays. */
const clipVol = p => (curVoice()?.clips ?? VOICE_DEFAULTS.clips) * (p.vol ?? 1);
const clipsWithSound = () => ($('#showPhotos').checked ? shownMedia() : bestPlan).filter(e => e.photo.kind === 'video' && !e.photo.bad && clipVol(e.photo) > 0.005);
const sndKey = p => clipPlan(p).segs.map(s => s.a.toFixed(3) + '-' + s.b.toFixed(3)).join();
const CLIP_SOUND_MAX = 1.9e9;                        // a bigger file cannot be read at once
async function decodeClipSound(p){
  const key = sndKey(p);
  if (p.snd && p.snd.key === key) return false;
  const snd = { key, parts:[] };
  try {
    if (p.file.size > CLIP_SOUND_MAX) throw new Error(tr('file too big'));
    const all = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await p.file.arrayBuffer());
    for (const s of clipPlan(p).segs){                 // only the extracts are kept
      const a = Math.round(s.a*48000), n = Math.min(Math.round(s.len*48000), all.length - a);
      if (n < 1){ snd.parts.push(null); continue; }
      const b = new AudioBuffer({ length:n, numberOfChannels:2, sampleRate:48000 });
      for (let c = 0; c < 2; c++) b.copyToChannel(all.getChannelData(Math.min(c, all.numberOfChannels - 1)).subarray(a, a + n), c);
      snd.parts.push(b);
    }
  } catch(e){ snd.none = true; }                       // no sound recorded, or unreadable
  p.snd = snd; return !snd.none;
}
/* One file after the other: they are big. Returns whether anything new can be heard. */
let clipJob = Promise.resolve();
function decodeClipSounds(from = 0, to = Infinity){
  return clipJob = clipJob.then(async () => {
    let any = false;
    for (const e of clipsWithSound()) if (TL.intro + e.t1 > from && TL.intro + e.t0 < to) if (!cancelFlag || !exporting) any = await decodeClipSound(e.photo) || any;
    return any;
  }).catch(() => false);
}
/* How long the sound of each extract takes to come in and to go out. */
const clipFades = S => S.map((s, i) => {
  const n = S[i+1], half = x => x ? (OVERLAP[x.tr] ? x.T : x.T/2) : 0;
  return { i, fin:Math.max(i ? 0.02 : 0.25, i ? half(s) : 0), fout:Math.max(n ? 0.02 : 0.25, half(n)) };
});
function clipSounds(){
  const out = [];
  for (const e of clipsWithSound()){
    const p = e.photo; if (!p.snd || p.snd.key !== sndKey(p)) continue;
    const S = clipPlan(p).segs;
    clipFades(S).forEach(({ i, fin, fout }) => {
      const s = S[i], buf = p.snd.parts[i];
      if (buf) out.push({ p, buf, start:TL.intro + e.t0 + s.pos, end:TL.intro + e.t0 + s.pos + buf.duration, fin, fout });
    });
  }
  return out;
}
function scheduleClips(ctx, dest, fromT, when0){
  const nodes = [], vp = voicePlan();
  for (const c of clipSounds()){
    const endT = Math.min(c.end, TL.total); if (endT <= fromT + 0.02) continue;
    const t0 = Math.max(fromT, c.start), dur = endT - t0, g = ctx.createGain(), src = ctx.createBufferSource();
    const N = Math.max(2, Math.ceil(dur*40)), curve = new Float32Array(N), q = x => Math.sin(Math.PI/2*clamp(x, 0, 1));
    for (let i = 0; i < N; i++){
      const t = t0 + dur*i/(N-1);
      curve[i] = clipVol(c.p) * q((t - c.start)/c.fin) * q((c.end - t)/c.fout) * duckAt(t, vp, []);
    }
    src.buffer = c.buf; g.gain.value = curve[0];
    g.gain.setValueCurveAtTime(curve, when0 + (t0 - fromT), dur);
    src.connect(g).connect(dest);
    src.start(when0 + (t0 - fromT), t0 - c.start, dur);
    nodes.push(src);
  }
  return nodes;
}
function duckAt(t, vp = voicePlan(), cp = clipSounds()){
  const v = curVoice(); if (!v || !(vp.length || cp.length)) return 1;
  const F = Math.max(0.05, v.duckFade); let k = 0;
  for (const p of vp){
    if (t < p.start - F || t > p.end + F) continue;
    k = Math.max(k, t < p.start ? (t - (p.start - F))/F : t > p.end ? ((p.end + F) - t)/F : 1);
  }
  for (const p of cp){
    if (t < p.start - F || t > p.end + F) continue;
    k = Math.max(k, 0.45 * Math.min(1, clipVol(p.p)*2) * (t < p.start ? (t - (p.start - F))/F : t > p.end ? ((p.end + F) - t)/F : 1));
  }
  k = Math.sin(Math.PI/2 * clamp(k, 0, 1));
  return 1 - k*(1 - v.duck);
}
function scheduleVoice(ctx, dest, fromT, when0){
  const v = curVoice(), nodes = [];
  if (!v) return nodes;
  for (const p of voicePlan(v)){
    const endT = Math.min(p.end, TL.total);
    if (endT <= fromT + 0.01 || !p.it.buf) continue;
    const t0 = Math.max(fromT, p.start), dur = endT - t0, g = ctx.createGain(), src = ctx.createBufferSource();
    src.buffer = p.it.buf;
    const N = Math.max(2, Math.ceil(dur*40)), curve = new Float32Array(N), E = 0.03;
    for (let i = 0; i < N; i++){
      const t = t0 + dur*i/(N-1), a = t - p.start, b = p.end - t;
      curve[i] = v.vol * (p.it.vol ?? 1) * clamp(a/E, 0, 1) * clamp(b/E, 0, 1);
    }
    g.gain.value = curve[0];
    g.gain.setValueCurveAtTime(curve, when0 + (t0 - fromT), dur);
    src.connect(g).connect(dest);
    src.start(when0 + (t0 - fromT), t0 - p.start, dur);
    nodes.push(src);
  }
  return nodes;
}

/* ---- extending a song that is too short ----
   The song is joined to itself: at a strong beat it jumps to another strong
   beat whose surroundings sound alike (timbre, harmony, pulse, level), so it
   keeps its real beginning and its real ending. The search runs in a worker:
   once per song for the comparison, then quickly for each length. */
const EXTEND_OVER = [[0.8, 1.1], [1.7, 2]];          // how far past the end it may finish: centre ± tolerance (s)
function extendWorker(){
  const SR = 48000, HOP = 960, FA = SR/HOP, NF = 4096;     // 50 frames per second
  const cos = new Float64Array(NF/2), sin = new Float64Array(NF/2), rev = new Uint16Array(NF), win = new Float64Array(NF);
  for (let i = 0; i < NF/2; i++){ cos[i] = Math.cos(2*Math.PI*i/NF); sin[i] = Math.sin(2*Math.PI*i/NF); }
  for (let i = 0; i < NF; i++){ win[i] = 0.5 - 0.5*Math.cos(2*Math.PI*i/(NF-1)); let x = i, y = 0; for (let b = 1; b < NF; b <<= 1){ y = y << 1 | x & 1; x >>= 1; } rev[i] = y; }
  const re = new Float64Array(NF), im = new Float64Array(NF);
  function fft(){
    for (let i = 0; i < NF; i++){ const j = rev[i]; if (j > i){ let q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q; } }
    for (let s = 2; s <= NF; s <<= 1) for (let h = s/2, st = NF/s, i = 0; i < NF; i += s) for (let k = 0; k < h; k++){
      const c = cos[k*st], d = -sin[k*st], a = i + k, b = a + h, x = re[b]*c - im[b]*d, y = re[b]*d + im[b]*c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  const second = a => {                                    // sum over one second, centred
    const n = a.length, o = new Float64Array(n), c = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) c[i+1] = c[i] + a[i];
    for (let i = 0; i < n; i++) o[i] = c[Math.min(n, i + FA/2)] - c[Math.max(0, i - FA/2)];
    return o;
  };
  const sorted = a => Float32Array.from(a).sort();
  const quant = (s, q) => { const p = (s.length - 1)*q, k = Math.floor(p); return s[k] + (p - k)*((s[k+1] ?? s[k]) - s[k]); };

  /* Strong beats t (frames) and D[i*n+j]: how much is heard when the song
     plays up to t[i] and goes on from t[j] (0 = the same, 1 = at random). */
  function analyse(m){
    const n = Math.floor(m.length/HOP), H = NF/2, BN = 32, K = BN + 12, F = new Float32Array(n*K);
    const lo = [], hi = [];
    for (let b = 0; b < BN; b++){
      const e0 = 50*Math.pow(280, b/BN), e1 = Math.max(50*Math.pow(280, (b+1)/BN), e0 + 12);
      lo.push(Math.ceil(e0*NF/SR)); hi.push(Math.max(lo[b] + 1, Math.ceil(e1*NF/SR)));
    }
    const note = new Int8Array(H + 1).fill(-1);
    for (let k = 1; k <= H; k++){ const f = k*SR/NF; if (f >= 80 && f < 4000) note[k] = ((Math.round(12*Math.log2(f/440)) % 12) + 12) % 12; }
    const mag = new Float64Array(H + 1);
    const frame = i => {
      const o = i*K; let s = 0;
      for (let b = 0; b < BN; b++){ let v = 0; for (let k = lo[b]; k < hi[b]; k++) v += mag[k]; F[o+b] = Math.log1p(20*v/(hi[b]-lo[b])); }
      for (let k = 1; k <= H; k++) if (note[k] >= 0) F[o+BN+note[k]] += mag[k];
      for (let c = BN; c < K; c++) s += F[o+c]*F[o+c];
      s = Math.sqrt(s) + 1e-6; for (let c = BN; c < K; c++) F[o+c] /= s;
    };
    for (let i = 0; i < n; i += 2){                        // two real frames per transform
      const a = i*HOP - H, b = a + HOP;
      for (let k = 0; k < NF; k++){ re[k] = (m[a+k] || 0)*win[k]; im[k] = i + 1 < n ? (m[b+k] || 0)*win[k] : 0; }
      fft();
      for (let k = 0; k <= H; k++){ const q = (NF - k) % NF; mag[k] = Math.hypot(re[k] + re[q], im[k] - im[q])/2; } frame(i);
      if (i + 1 < n){ for (let k = 0; k <= H; k++){ const q = (NF - k) % NF; mag[k] = Math.hypot(im[k] + im[q], re[q] - re[k])/2; } frame(i + 1); }
    }
    const raw = new Float64Array(n), att = new Float64Array(n), pw = new Float64Array(n);
    for (let i = 1; i < n; i++) for (let b = 0; b < BN; b++) raw[i] += Math.max(0, F[i*K+b] - F[(i-1)*K+b]);
    for (let i = 0; i < n; i++){
      att[i] = 0.25*(raw[i-1] || 0) + 0.5*raw[i] + 0.25*(raw[i+1] || 0);
      for (let k = i*HOP; k < (i+1)*HOP; k++) pw[i] += m[k]*m[k]/HOP;
    }
    const vol = second(pw).map(v => Math.sqrt(v/FA));
    for (const [a, b, w] of [[0, BN, 1/Math.sqrt(BN)], [BN, K, 1.2/Math.sqrt(12)]]){
      let s = 0, s2 = 0; const mean = new Float64Array(K);
      for (let i = 0; i < n; i++) for (let c = a; c < b; c++){ const v = F[i*K+c]; mean[c] += v/n; s += v; s2 += v*v; }
      const N = n*(b-a), sd = Math.sqrt(Math.max(0, s2/N - (s/N)*(s/N))) + 1e-6;
      for (let i = 0; i < n; i++) for (let c = a; c < b; c++) F[i*K+c] = (F[i*K+c] - mean[c])/sd*w;
    }
    // strong beats
    const loc = second(att).map(v => v/FA), edge = Math.min(8, m.length/SR/6)*FA; let t = [];
    for (let i = 2; i < n - 2; i++)
      if (i > edge && i < n - edge && att[i] > 1.35*loc[i] && att[i] >= Math.max(att[i-2], att[i-1], att[i+1], att[i+2])) t.push(i);
    if (t.length > 1200) t = t.sort((a, b) => att[b] - att[a]).slice(0, 1200).sort((a, b) => a - b);
    const N = t.length; if (N < 2) return { t:new Int32Array(0), D:new Float32Array(0) };
    // likeness over 3 s before and after
    const W = 3*FA, off = []; for (let o = -W; o <= W; o += 5) off.push(o);
    const L = off.length*K, G = new Float32Array(N*L), P = 2*W + 1, A = new Float32Array(N*P), cl = i => Math.max(0, Math.min(n-1, i));
    t.forEach((c, i) => {
      off.forEach((o, q) => { const x = cl(c + o)*K; G.set(F.subarray(x, x + K), i*L + q*K); });
      let s = 0, z = 0; for (let k = 0; k < P; k++) s += A[i*P+k] = att[cl(c + k - W)];
      for (let k = 0; k < P; k++){ A[i*P+k] -= s/P; z += A[i*P+k]*A[i*P+k]; }
      z = Math.sqrt(z) + 1e-6; for (let k = 0; k < P; k++) A[i*P+k] /= z;
    });
    const D = new Float32Array(N*N), Q = new Float32Array(N*N);
    for (let i = 0; i < N; i++) for (let j = i; j < N; j++){
      let s = 0, q = 0; const a = i*L, b = j*L, c = i*P, d = j*P;
      for (let k = 0; k < L; k++){ const v = G[a+k] - G[b+k]; s += v*v; }
      for (let k = 0; k < P; k++) q += A[c+k]*A[d+k];
      D[i*N+j] = D[j*N+i] = Math.sqrt(s); Q[i*N+j] = Q[j*N+i] = q;
    }
    const ref = quant(sorted(D), 0.5) || 1, top = quant(sorted(t.map(i => att[i])), 0.9) || 1;
    // no change of timbre at the join sharper than the song's own
    const mean = (a, b) => { const o = new Float32Array(K); a = Math.max(0, a); for (let i = a; i < b; i++) for (let c = 0; c < K; c++) o[c] += F[i*K+c]/(b-a); return o; };
    const av = t.map(c => mean(c - 28, c - 3)), ap = t.map(c => mean(c + 3, c + 28));
    const gap = (i, j) => { let s = 0; for (let c = 0; c < K; c++) s += Math.abs(ap[j][c] - av[i][c]); return s/K; };
    const own = sorted(t.map((_, i) => gap(i, i))), db = t.map(i => 20*Math.log10(vol[i] + 1e-5));
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++){
      const g = gap(i, j); let a = 0, b = N; while (a < b){ const c = (a + b) >> 1; own[c] < g ? a = c + 1 : b = c; }
      D[i*N+j] = D[i*N+j]/ref + 0.35*(1 - Q[i*N+j]) + 0.03*Math.max(0, Math.abs(db[i] - db[j]) - 1)
        + 0.08*Math.max(0, 0.6 - Math.min(att[t[i]], att[t[j]])/top) + 0.3*Math.max(0, a/N - 0.5);
    }
    return { t:Int32Array.from(t), D };
  }

  /* Jumps [[from, to]…] (frames) that add `miss` seconds, give or take tol. */
  function search(t, D, miss, tol){
    const N = t.length, short = g => 0.012*Math.max(0, 25 - g);      // a short or repeated loop is noticed: it costs
    let best = null;
    for (let n = 1; n <= 12; n++){                         // the same jump n times
      const g = miss/n; let m = 9, bi = 0, bj = 0;
      for (let i = 0; i < N; i++) for (let j = 0; j < i; j++){
        const e = (t[i] - t[j])/FA, x = Math.abs(e - g); if (x > tol/n || e < 2) continue;
        const v = D[i*N+j] + 0.02*x*n/tol; if (v < m){ m = v; bi = i; bj = j; }
      }
      const s = m + 0.05*(n-1) + short(g)*(1 + 0.5*(n-1));
      if (m < 9 && (!best || s < best.s)) best = { s, d:D[bi*N+bj], jumps:Array.from({ length:n }, () => [t[bi], t[bj]]) };
    }
    // two different jumps, the first one possibly repeated; one of them may go forward
    let c = []; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (Math.abs(t[i] - t[j]) > 8*FA) c.push(i*N+j);
    if (c.length > 5000){ const lim = sorted(c.map(k => D[k]))[4999]; c = c.filter(k => D[k] <= lim).slice(0, 5000); }
    const M = c.length, a = c.map(k => t[Math.floor(k/N)]), b = c.map(k => t[k % N]), d = Float32Array.from(c, k => D[k]);
    const e = Float64Array.from(c, (_, k) => (a[k] - b[k])/FA), cv = e.map(x => x > 0 ? short(x) : 0);
    for (let rep = 1; rep <= 4; rep++) for (let p = 0; p < M; p++){
      if (rep > 1 && e[p] <= 0) continue;
      for (let q = 0; q < M; q++){
        const x = Math.abs(rep*e[p] + e[q] - miss);
        if (x > tol || a[q] < b[p] + 8*FA) continue;       // at least 8 s of music between two jumps
        const s = Math.max(d[p], d[q]) + 0.07*rep + 0.02*x/tol + cv[p]*rep + cv[q];
        if (!best || s < best.s) best = { s, d:Math.max(d[p], d[q]), jumps:[...Array.from({ length:rep }, () => [a[p], b[p]]), [a[q], b[q]]] };
      }
    }
    // three different jumps, among the cleanest ones
    const o = Array.from(d.keys()).sort((p, q) => d[p] - d[q]).slice(0, 400), next = (p, q) => a[q] >= b[p] + 8*FA;
    for (const p of o) for (const q of o){
      if (!next(p, q)) continue;
      const base = Math.max(d[p], d[q]) + 0.14 + cv[p] + cv[q]; if (best && base >= best.s) continue;
      for (const r of o){
        const x = Math.abs(e[p] + e[q] + e[r] - miss); if (x > tol || !next(q, r)) continue;
        const s = Math.max(base, d[r] + 0.14 + cv[p] + cv[q]) + 0.02*x/tol + cv[r];
        if (s < best?.s || !best) best = { s, d:Math.max(d[p], d[q], d[r]), jumps:[p, q, r].map(k => [a[k], b[k]]) };
      }
    }
    return best;
  }
  onmessage = ({ data }) => {
    try {
      const an = data.mono ? analyse(data.mono) : { t:data.t, D:data.D };
      let best = null;
      for (const [over, tol] of data.over){               // nothing clean: a later ending is accepted
        const x = search(an.t, an.D, data.miss + over, tol);
        if (x && (!best || x.d < best.d - 0.03)) best = x;
        if (best && best.d <= 0.78) break;
      }
      postMessage({ id:data.id, an, best }, [an.t.buffer, an.D.buffer]);
    } catch(e){ postMessage({ id:data.id, error:String(e && e.message || e) }); }
  };
}
let extW = null, extSeq = 0; const extWait = new Map();
function askExtend(msg, transfer){
  if (!extW){
    extW = new Worker(URL.createObjectURL(new Blob([`(${extendWorker})()`], { type:'text/javascript' })));
    extW.onmessage = ({ data }) => { const w = extWait.get(data.id); extWait.delete(data.id); if (w) data.error ? w[1](new Error(data.error)) : w[0](data); };
    extW.onerror = e => { for (const w of extWait.values()) w[1](new Error(e.message || 'worker')); extWait.clear(); extW = null; };
  }
  return new Promise((ok, no) => { const id = ++extSeq; extWait.set(id, [ok, no]); extW.postMessage({ ...msg, id }, transfer); });
}
/* Writes the song with its jumps into a new buffer. Each arrival point is
   shifted by up to 30 ms to line up the waveforms, and the short fade ends
   just before the beat. */
function joinSong(buf, end, jumps){
  const SR = buf.sampleRate, U = SR/50, X = [0, Math.min(1, buf.numberOfChannels - 1)].map(c => buf.getChannelData(c));
  const mono = i => (X[0][i] || 0) + (X[1][i] || 0), parts = [], early = Math.round(0.012*SR); let from = 0;
  for (const [a0, b0] of jumps){
    const a = Math.round(a0*U), b = Math.round(b0*U), W = Math.round(0.12*SR), R = Math.round(0.03*SR), n = 2*W;
    const u = new Float32Array(n), z = new Float32Array(n + 2*R); let uu = 0, zz = 0, c = -2, at = 0;
    for (let i = 0; i < n; i++){ u[i] = mono(a - W + i); uu += u[i]*u[i]; }
    for (let i = 0; i < z.length; i++) z[i] = mono(b - W - R + i);
    for (let i = 0; i < n; i++) zz += z[i]*z[i];
    for (let k = 0; k <= 2*R; k++){
      let s = 0; for (let i = 0; i < n; i++) s += u[i]*z[i+k];
      const q = s/Math.sqrt(uu*zz + 1e-9); if (q > c){ c = q; at = k; }
      zz = Math.max(0, zz + (z[k+n] || 0)**2 - z[k]**2);
    }
    c = Math.max(0, c);
    const to = a - early, next = b + at - R - early, f = Math.round((c > 0.6 ? 0.05 : 0.12)*SR);
    if (to - from < f || next < f) throw new Error('joins too close');
    parts.push({ from, to, next, f, c }); from = next;
  }
  const len = parts.reduce((s, p) => s + p.to - p.from, 0) + end - from, joins = [];
  const out = new AudioBuffer({ length:len, numberOfChannels:2, sampleRate:SR });
  X.forEach((x, ch) => {
    const y = out.getChannelData(ch); let pos = 0;
    for (const p of parts){
      y.set(x.subarray(p.from, p.to), pos); pos += p.to - p.from;
      for (let i = 0; i < p.f; i++){
        const h = i/(p.f - 1)*Math.PI/2, g0 = Math.cos(h), g1 = Math.sin(h), o = pos - p.f + i;
        y[o] = (y[o]*g0 + x[p.next - p.f + i]*g1)/Math.sqrt(1 + 2*p.c*g0*g1);
      }
      if (!ch) joins.push(pos/SR);
    }
    y.set(x.subarray(from, end), pos);
  });
  return { buf:out, dur:out.duration, joins };
}
/* Prepares it.ext, the song lengthened by `miss` seconds; it.ext.fail when no join is good enough to exist. */
function extendSong(it, miss){
  const key = miss.toFixed(1);
  if (it.ext && it.ext.key === key) return Promise.resolve();
  if (it.extJob && it.extJob.key === key) return it.extJob.p;
  const buf = it.buf, end = Math.min(buf.length, Math.round(songLen(it)*buf.sampleRate)), job = it.extJob = { key };
  job.p = (async () => {
    let ext;
    try {
      let msg, tr;
      if (it.an) msg = { t:it.an.t.slice(), D:it.an.D.slice() }, tr = [msg.t.buffer, msg.D.buffer];
      else {
        const L = buf.getChannelData(0), R = buf.getChannelData(Math.min(1, buf.numberOfChannels - 1)), mono = new Float32Array(end);
        for (let i = 0; i < end; i++) mono[i] = (L[i] + R[i])/2;
        msg = { mono }; tr = [mono.buffer];
      }
      const res = await askExtend({ ...msg, miss, over:EXTEND_OVER }, tr);
      if (it.buf !== buf || it.extJob !== job) return;     // released, or another length asked meanwhile
      it.an = res.an;
      ext = res.best ? { ...joinSong(buf, end, res.best.jumps), d:res.best.d } : { fail:true };
      if (ext.buf) ext.peaks = peaksOf(ext.buf);
    } catch(e){ console.warn('extend', it.name, e); ext = { fail:true }; }
    if (it.buf === buf && it.extJob === job) it.ext = { ...ext, key };
  })().finally(() => { if (it.extJob === job) it.extJob = null; });
  return job.p;
}
const songLen = it => Math.min(it.len || it.dur, it.dur);      // without the silence at the end of the file

/* ---- plan: when each song plays, with its fades ----
   plan.need: the song to extend and by how much, while it is not ready.
   plan.ext: the extended song in use. */
function musicPlan(m = curMusic()){
  if (!m) return [];
  const list = m.items.filter(i => i.on && i.dur > 0.5), T = TL.total;
  if (!list.length) return [];
  const lay = (loop, longer) => {
    const out = []; let t = 0;
    const len = it => it === longer ? it.ext.dur : it.dur;
    for (let k = 0; t < T && k < 400; k++){
      if (k >= list.length && !loop) break;
      const it = list[k % list.length], next = list[(k + 1) % list.length], x = it === longer ? it.ext : it;
      const chained = k + 1 < list.length || loop;
      out.push({ it, src:x, dur:x.dur, start:t, end:t + x.dur, k });
      t += x.dur - (chained ? Math.min(m.xfade, x.dur/2, len(next)/2) : 0);
    }
    return out;
  };
  let out = lay(m.loop);
  if (!m.loop && m.extend && out.length === list.length){
    const last = out[out.length-1], miss = T - (last.end - last.dur + songLen(last.it));
    const usable = list.filter(i => !i.bad);
    if (miss > 0.5 && usable.length){
      const it = usable.reduce((a, b) => b.dur > a.dur ? b : a);     // the longest one offers the best joins
      if (!it.ext || it.ext.key !== miss.toFixed(1)) out.need = { it, miss };
      else if (it.ext.fail){ out = lay(true); out.again = true; }
      else { out = lay(false, it); out.ext = it.ext; out.extIt = it; out.miss = miss; }
    }
  }
  out.forEach((s, i) => {
    const prev = out[i-1], next = out[i+1];
    s.fin  = Math.max(s.it.fin || 0, prev ? prev.end - s.start : 0);     // a crossfade is a fade too
    s.fout = Math.max(s.it.fout || 0, next ? s.end - next.start : 0);
  });
  return out;
}
/* Gain of a planned song at video time t: volumes × equal-power fades. */
function segGain(m, s, t, vp, cp){
  if (t < s.start || t > s.end) return 0;
  let g = m.vol * (s.it.vol ?? 1) * duckAt(t, vp, cp);
  const a = t - s.start, b = s.end - t, T = TL.total;
  if (s.fin > 0 && a < s.fin) g *= Math.sin(Math.PI/2 * a/s.fin);
  if (s.fout > 0 && b < s.fout) g *= Math.sin(Math.PI/2 * b/s.fout);
  if (m.endFade > 0 && T - t < m.endFade) g *= Math.sin(Math.PI/2 * clamp((T - t)/m.endFade, 0, 1));
  return Math.max(0, g);
}
/* Schedules the soundtrack from video time fromT at audio time when0. */
function scheduleMusic(ctx, dest, m, fromT, when0){
  const nodes = scheduleVoice(ctx, dest, fromT, when0).concat(scheduleClips(ctx, dest, fromT, when0)), T = TL.total, vp = voicePlan(), cp = clipSounds();
  for (const s of musicPlan(m)){
    const endT = Math.min(s.end, T);
    if (endT <= fromT + 0.01 || !s.src.buf) continue;
    const t0 = Math.max(fromT, s.start), dur = endT - t0;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = s.src.buf;
    const N = Math.max(2, Math.ceil(dur*40)), curve = new Float32Array(N);
    for (let i = 0; i < N; i++) curve[i] = segGain(m, s, t0 + dur*i/(N-1), vp, cp);
    g.gain.value = curve[0];
    g.gain.setValueCurveAtTime(curve, when0 + (t0 - fromT), dur);
    src.connect(g).connect(dest);
    src.start(when0 + (t0 - fromT), t0 - s.start, dur);
    nodes.push(src);
  }
  return nodes;
}

/* ---- decoding (only the songs the video actually reaches) ---- */
const Music = { ctx:null, master:null, nodes:[], on:false, t0:0, c0:0, muted:false };
function musicCtx(){
  if (!Music.ctx){
    Music.ctx = new AudioContext({ sampleRate:48000 });
    Music.master = Music.ctx.createGain();
    Music.master.gain.value = Music.muted ? 0 : 1;
    Music.master.connect(Music.ctx.destination);
  }
  return Music.ctx;
}
/* peaks for the waveform: one value per 25 ms */
function peaksOf(buf){
  const n = Math.max(1, Math.ceil(buf.duration*40)), step = buf.length/n, pk = new Float32Array(n);
  const chans = Array.from({ length:buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++){
    let mx = 0; const a = Math.floor(i*step), b = Math.min(buf.length, Math.floor((i+1)*step));
    for (const ch of chans) for (let j = a; j < b; j += 8){ const v = Math.abs(ch[j]); if (v > mx) mx = v; }
    pk[i] = mx;
  }
  return pk;
}
async function decodeItem(it){
  if (it.buf || it.bad) return;
  if (!it.decoding) it.decoding = (async () => {
    try {
      const buf = await musicCtx().decodeAudioData(await it.file.arrayBuffer());
      it.buf = buf; it.dur = buf.duration;
      it.peaks = peaksOf(buf);
      let top = 0, k = it.peaks.length - 1; for (const v of it.peaks) if (v > top) top = v;
      while (k > 0 && it.peaks[k] < top*0.015) k--;
      it.len = Math.min(buf.duration, (k + 1)/40 + 0.5);
    } catch(e){ it.bad = true; console.warn('audio', it.name, e); }
  })();
  await it.decoding;
}
/* Decodes what the plan needs; durations can shift slightly once decoded,
   so we go round until the set of needed songs is stable. */
async function ensureMusicDecoded(m = curMusic()){
  await Promise.all(voicePlan().map(p => decodeItem(p.it)));
  if (!m) return;
  for (let pass = 0; pass < 8; pass++){
    const plan = musicPlan(m), need = [...new Set(plan.filter(s => s.start < TL.total).map(s => s.it))].filter(i => !i.buf && !i.bad);
    if (need.length) await Promise.all(need.map(decodeItem));
    else if (plan.need) await extendSong(plan.need.it, plan.need.miss);
    else return;
  }
}
function releaseMusic(m){
  if (!m) return;
  for (const it of m.items){ it.buf = null; it.peaks = null; it.decoding = null; it.an = it.ext = it.extJob = null; }
}

/* ---- preview playback, clocked on the audio ---- */
async function musicStart(){
  musicStop();
  const m = curMusic();
  if (!hasSound() || !playing) return;
  const ctx = musicCtx();
  await ctx.resume().catch(() => {});
  await ensureMusicDecoded(m);
  if (!playing || Music.on) return;
  Music.t0 = curT; Music.c0 = ctx.currentTime + 0.06;
  Music.nodes = scheduleMusic(ctx, Music.master, m, curT, Music.c0);
  Music.on = true;
  decodeClipSounds().then(any => { if (any) musicRestart(); });       // big files: playback does not wait for them
}
function musicStop(){
  for (const n of Music.nodes) try { n.stop(); } catch(e){}
  Music.nodes = []; Music.on = false;
  if (Music.ctx && Music.ctx.state === 'suspended') Music.ctx.resume().catch(() => {});
}
const musicClock = () => Music.on ? Music.t0 + Math.max(0, Music.ctx.currentTime - Music.c0) : null;
const musicHold = hold => { if (Music.on) (hold ? Music.ctx.suspend() : Music.ctx.resume()).catch(() => {}); };
function musicRestart(){ if (playing){ musicStop(); musicStart(); } }
function setMuted(v){
  Music.muted = v;
  if (Music.master) Music.master.gain.value = v ? 0 : 1;
  $('#mute').textContent = v ? '🔇' : '🔊';
}

/* ---- export: the whole soundtrack, rendered offline ---- */
async function renderSoundtrack(sampleRate = 48000, from = 0, to = TL.total){
  const m = curMusic();
  if (!hasSound()) return null;
  await ensureMusicDecoded(m); await decodeClipSounds(from, to);
  const off = new OfflineAudioContext(2, Math.ceil((to - from)*sampleRate), sampleRate), out = off.createGain(), edge = 0.01;
  out.connect(off.destination);                         // cut in the middle of a sound: a very short fade, no click
  if (from > 0){ out.gain.setValueAtTime(0, 0); out.gain.linearRampToValueAtTime(1, edge); }
  if (to < TL.total - 0.05){ out.gain.setValueAtTime(1, Math.max(edge, to - from - edge)); out.gain.linearRampToValueAtTime(0, to - from); }
  scheduleMusic(off, out, m, from, 0);
  return limit(await off.startRendering());
}
/* Music, voice and clips added up can exceed full scale, which crackles. The
   gain goes down just before a peak (5 ms) and comes back slowly after it. */
function limit(buf, top = 0.96){
  const ch = [0, 1].map(c => buf.getChannelData(c)), n = buf.length, B = 240, nb = Math.ceil(n/B);
  const need = new Float32Array(nb + 1).fill(1); let any = false;
  for (let b = 0; b < nb; b++){
    let mx = 0; const e = Math.min(n, (b+1)*B);
    for (const x of ch) for (let i = b*B; i < e; i++){ const v = Math.abs(x[i]); if (v > mx) mx = v; }
    if (mx > top){ need[b] = top/mx; any = true; }
  }
  if (!any) return buf;
  // gain at the block edges: under what the blocks on both sides ask for
  const g = new Float32Array(nb + 1), back = Math.exp(-B/48000/0.15);
  for (let b = 0; b <= nb; b++) g[b] = Math.min(need[b], b ? need[b-1] : 1);
  for (let b = 1; b <= nb; b++) g[b] = Math.min(g[b], 1 - (1 - g[b-1])*back);
  for (let b = 0; b < nb; b++){
    const e = Math.min(n, (b+1)*B), a = g[b], d = (g[b+1] - a)/B;
    if (a === 1 && d === 0) continue;
    for (const x of ch) for (let i = b*B; i < e; i++) x[i] *= a + d*(i - b*B);
  }
  return buf;
}
async function audioCodecFor(sampleRate){
  if (!('AudioEncoder' in window)) return null;
  for (const [codec, box] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]){
    const cfg = { codec, sampleRate, numberOfChannels:2, bitrate:192000 };
    try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, box }; } catch(e){}
  }
  return null;
}
/* Encodes the mix little by little: feed(t) goes up to second t of the video, so
   that sound and picture lie side by side in the file. */
function soundFeeder(buf, enc){
  const sr = buf.sampleRate, L = buf.getChannelData(0), R = buf.getChannelData(1), F = 4096; let i = 0;
  return t => {
    for (const to = Math.min(buf.length, t*sr); i < to; i += F){
      const n = Math.min(F, buf.length - i), data = new Float32Array(n*2);
      data.set(L.subarray(i, i + n), 0); data.set(R.subarray(i, i + n), n);
      const ad = new AudioData({ format:'f32-planar', sampleRate:sr, numberOfFrames:n, numberOfChannels:2, timestamp:Math.round(i/sr*1e6), data });
      enc.encode(ad); ad.close();
    }
  };
}
