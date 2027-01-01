"use strict";
/* ======================================================================== */
/*  PICTURES OF A CLIP, MANY AT ONCE                                        */
/* ======================================================================== */
/* Seeking a <video> for each picture costs 25 to 100 ms. Here the samples of the
   file (MP4 or MOV) go straight to the decoder of the computer, a second at a time.
   Anything unusual in the file, a codec the browser does not have, a picture that
   is not the one the player shows: null, and the caller seeks as before. */
const ClipFrames = (() => {
  const bytes = async (file, a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const name = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o+1), d.getUint8(o+2), d.getUint8(o+3));
  const big = (d, o) => d.getUint32(o)*2**32 + d.getUint32(o+4);
  /* The boxes between a and b: { type: [start of the content, end] }, the first of each, or all with `all`. */
  function boxes(d, a, b, all){
    const out = all ? [] : {};
    while (a + 8 <= b){
      let n = d.getUint32(a), h = 8; const t = name(d, a + 4); if (n === 1){ n = big(d, a + 8); h = 16; } else if (!n) n = b - a; if (n < h) break;
      const e = [a + h, Math.min(b, a + n)]; if (all) out.push([t, ...e]); else out[t] ??= e; a += n;
    }
    return out;
  }
  async function moov(file){
    for (let o = 0; o + 16 <= file.size; ){
      const d = await bytes(file, o, o + 16); let n = d.getUint32(0); if (n === 1) n = big(d, 8); else if (!n) n = file.size - o; if (n < 8) return null;
      if (name(d, 4) === 'moov') return n < 64e6 ? bytes(file, o, o + n) : null; o += n;
    }
    return null;
  }
  function codecOf(d, type, [a, b]){
    const hex = (v, n = 2) => v.toString(16).padStart(n, '0');
    if (type === 'avcC') return 'avc1.' + hex(d.getUint8(a+1)) + hex(d.getUint8(a+2)) + hex(d.getUint8(a+3));
    const p = d.getUint8(a+1); let c = d.getUint32(a+2), r = 0; for (let i = 0; i < 32; i++){ r = (r*2 + (c & 1)) >>> 0; c >>>= 1; }
    const k = []; for (let i = 0; i < 6; i++) k.push(d.getUint8(a + 6 + i)); while (k.length && !k[k.length-1]) k.pop();
    return 'hvc1.' + ['', 'A', 'B', 'C'][p >> 6] + (p & 31) + '.' + r.toString(16).toUpperCase() + '.' + (p & 32 ? 'H' : 'L') + d.getUint8(a+12) + k.map(v => '.' + v.toString(16).toUpperCase()).join('');
  }
  /* The table of the samples: where each one is, when it is shown, whether it stands alone. */
  async function index(file){
    const d = await moov(file); if (!d) return null;
    const top = boxes(d, 8, d.byteLength), scale = top.mvhd && d.getUint32(top.mvhd[0] + (d.getUint8(top.mvhd[0]) ? 20 : 12));
    for (const [t, a, b] of boxes(d, 8, d.byteLength, true)){
      if (t !== 'trak') continue;
      const k = boxes(d, a, b), m = k.mdia && boxes(d, ...k.mdia); if (!m?.hdlr || name(d, m.hdlr[0] + 8) !== 'vide') continue;
      const inf = boxes(d, ...m.minf), s = boxes(d, ...inf.stbl), ts = d.getUint32(m.mdhd[0] + (d.getUint8(m.mdhd[0]) ? 20 : 12));
      const e = boxes(d, s.stsd[0] + 8, s.stsd[1], true)[0]; if (!e || !['avc1', 'avc3', 'hvc1', 'hev1'].includes(e[0])) return null;
      const q = boxes(d, e[1] + 78, e[2]), type = q.avcC ? 'avcC' : 'hvcC'; if (!q[type]) return null;
      let shift = 0;                                         // what the edit list skips at the start
      const el = k.edts && boxes(d, ...k.edts).elst;
      if (el){ const v = d.getUint8(el[0]), N = d.getUint32(el[0] + 4), z = v ? 20 : 12; let seen = 0; for (let i = 0; i < N; i++){ const o = el[0] + 8 + i*z, len = v ? big(d, o) : d.getUint32(o), at = v ? d.getInt32(o + 8)*2**32 + d.getUint32(o + 12) : d.getInt32(o + 4); if (at < 0) shift -= len/scale; else if (seen++) return null; else shift += at/ts; } }
      const n = d.getUint32(s.stsz[0] + 8), same = d.getUint32(s.stsz[0] + 4), S = []; if (!n) return null;
      const runs = (x, f) => { let i = 0; for (let j = 0, N = d.getUint32(x[0] + 4); j < N; j++){ const c = d.getUint32(x[0] + 8 + j*8), v = f(x[0] + 12 + j*8); for (let l = 0; l < c && i < n; l++) S[i] = { ...(S[i] || {}), ...v(i++) }; } };
      let t0 = 0; runs(s.stts, o => { const v = d.getUint32(o); return () => { const r = { t:t0/ts - shift }; t0 += v; return r; }; });
      if (s.ctts){ let i = 0; for (let j = 0, N = d.getUint32(s.ctts[0] + 4); j < N; j++){ const c = d.getUint32(s.ctts[0] + 8 + j*8), v = d.getInt32(s.ctts[0] + 12 + j*8)/ts; for (let l = 0; l < c && i < n; l++) S[i++].t += v; } }
      const co = s.co64 || s.stco, C = d.getUint32(co[0] + 4), N = d.getUint32(s.stsc[0] + 4); let i = 0;
      for (let c = 1, j = 0; c <= C; c++){
        while (j + 1 < N && d.getUint32(s.stsc[0] + 8 + (j + 1)*12) <= c) j++;
        let o = s.co64 ? big(d, co[0] + 8 + (c - 1)*8) : d.getUint32(co[0] + 8 + (c - 1)*4);
        for (let l = d.getUint32(s.stsc[0] + 12 + j*12); l > 0 && i < n; l--, i++){ S[i].o = o; S[i].n = same || d.getUint32(s.stsz[0] + 12 + i*4); o += S[i].n; }
      }
      if (i < n) return null;
      if (s.stss) for (let j = 0, N = d.getUint32(s.stss[0] + 4); j < N; j++) S[d.getUint32(s.stss[0] + 8 + j*4) - 1].key = true; else S.forEach(x => x.key = true);
      const M = k.tkhd[0] + (d.getUint8(k.tkhd[0]) ? 52 : 40), turn = Math.round(Math.atan2(d.getInt32(M + 4), d.getInt32(M))/Math.PI*2);
      return { S, turn, config:{ codec:codecOf(d, type, q[type]), description:new Uint8Array(d.buffer, q[type][0], q[type][1] - q[type][0]).slice(), codedWidth:d.getUint16(e[1] + 24), codedHeight:d.getUint16(e[1] + 26) } };
    }
    return null;
  }
  /* `draw(picture, turn)` gives what is kept of each picture. */
  async function open(file, draw){
    if (typeof VideoDecoder === 'undefined') return null;
    const X = await index(file); if (!X || !(await VideoDecoder.isConfigSupported(X.config)).supported) return null;
    const { S } = X, order = S.map((s, i) => i).sort((a, b) => S[a].t - S[b].t), us = i => Math.round(S[i].t*1e6);
    const at = t => { let a = 0, b = order.length - 1; while (a < b){ const m = (a + b + 1) >> 1; if (S[order[m]].t <= t + 2e-4) a = m; else b = m - 1; } return order[a]; };   // the sample shown at time t
    let line = Promise.resolve(), closed = false;
    /* The pictures shown at these times, in whatever order they are. */
    const many = T => line = line.catch(() => {}).then(async () => {
      if (closed) throw new Error('closed');
      const want = T.map(at), need = new Map(want.map(i => [us(i), null])), last = Math.max(...want); let first = Math.min(...want); while (first > 0 && !S[first].key) first--;
      // samples stored after the last one wanted may come before it on the screen: none of them is needed to show it
      let bad = null; const dec = new VideoDecoder({ error:e => bad = e, output:f => { try { if (need.has(f.timestamp) && !bad) need.set(f.timestamp, draw(f, X.turn)); } catch(e){ bad = e; } f.close(); } });
      try {
        dec.configure(X.config);
        for (let i = first; i <= last; ){                    // read by large pieces: neighbours are together in the file
          let j = i, a = S[i].o, b = a + S[i].n; while (j + 1 <= last && S[j+1].o >= a && S[j+1].o + S[j+1].n - a < 16e6){ j++; b = Math.max(b, S[j].o + S[j].n); }
          const d = new Uint8Array(await file.slice(a, b).arrayBuffer());
          for (; i <= j; i++) dec.decode(new EncodedVideoChunk({ type:S[i].key ? 'key' : 'delta', timestamp:us(i), data:d.subarray(S[i].o - a, S[i].o - a + S[i].n) }));
          while (dec.decodeQueueSize > 40 && !bad) await new Promise(r => setTimeout(r, 2));
          if (bad || closed) throw bad || new Error('closed');
        }
        await dec.flush();
      } finally { if (dec.state !== 'closed') dec.close(); }
      const out = want.map(i => need.get(us(i))); if (bad || out.some(x => !x)) throw bad || new Error('picture missing'); return out;
    });
    return { many, close(){ closed = true; } };
  }
  return { open };
})();
