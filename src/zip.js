"use strict";
/* ======================================================================== */
/*  ZIP FILES                                                               */
/* ======================================================================== */
/* Written piece by piece, straight to the disk: a project weighs far more than
   the memory. Photos, videos and songs are already compressed, so files are put
   in as they are (method “stored”), which any computer can unpack. Files and
   archives over 4 GB use the zip64 fields. Reading also accepts compressed files:
   the folder may have been zipped again by hand. */
const Zip = (() => {
  const PIECE = 8*2**20, BIG = 0xFFFFFFFF, enc = new TextEncoder(), dec = new TextDecoder();
  const T = (() => {                                       // CRC-32, eight bytes at a time
    const t = Array.from({ length:8 }, () => new Uint32Array(256));
    for (let i = 0; i < 256; i++){ let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[0][i] = c; }
    for (let i = 0; i < 256; i++) for (let k = 1; k < 8; k++) t[k][i] = (t[k-1][i] >>> 8) ^ t[0][t[k-1][i] & 255];
    return t;
  })();
  function crc(u8, c = 0){
    if (u8.byteOffset & 3) u8 = u8.slice();
    const [a, b, d, e, f, g, h, i] = T, w = new Uint32Array(u8.buffer, u8.byteOffset, (u8.length >>> 3)*2);
    c = ~c;
    for (let k = 0; k < w.length; k += 2){
      const x = w[k] ^ c, y = w[k+1];
      c = i[x & 255] ^ h[x >>> 8 & 255] ^ g[x >>> 16 & 255] ^ f[x >>> 24] ^ e[y & 255] ^ d[y >>> 8 & 255] ^ b[y >>> 16 & 255] ^ a[y >>> 24];
    }
    for (let k = w.length*4; k < u8.length; k++) c = a[(c ^ u8[k]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }
  const stopped = () => new DOMException('stopped', 'AbortError');

  /* ---- writing ---- */
  /* Fields one after the other: [bytes, value]…, or bytes as they are. */
  function pack(...L){
    const out = new Uint8Array(L.reduce((n, x) => n + (Array.isArray(x) ? x[0] : x.length), 0)), v = new DataView(out.buffer); let o = 0;
    for (const x of L){
      if (!Array.isArray(x)){ out.set(x, o); o += x.length; continue; }
      const [n, val] = x;
      if (n === 2) v.setUint16(o, val, true); else if (n === 4) v.setUint32(o, val, true); else v.setBigUint64(o, BigInt(val), true);
      o += n;
    }
    return out;
  }
  function dosTime(ms){
    const d = new Date(ms), y = clamp(d.getFullYear(), 1980, 2107);
    return [[2, d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1], [2, (y - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()]];
  }
  const unixTime = ms => pack([2, 0x5455], [2, 5], new Uint8Array([1]), [4, Math.max(0, Math.floor(ms/1000))]);
  function localHeader(e){
    const big = e.size >= BIG, extra = pack(...(big ? [[2, 1], [2, 16], [8, e.size], [8, e.size]] : []), unixTime(e.time)), n = big ? BIG : e.size;
    return pack([4, 0x04034b50], [2, big ? 45 : 20], [2, 0x800], [2, 0], ...dosTime(e.time), [4, e.crc], [4, n], [4, n], [2, e.name.length], [2, extra.length], e.name, extra);
  }
  function centralHeader(e){
    const big = e.size >= BIG, far = e.at >= BIG, z = [...(big ? [[8, e.size], [8, e.size]] : []), ...(far ? [[8, e.at]] : [])];
    const extra = pack(...(z.length ? [[2, 1], [2, z.length*8], ...z] : []), unixTime(e.time)), n = big ? BIG : e.size;
    return pack([4, 0x02014b50], [2, 3 << 8 | 45], [2, z.length ? 45 : 20], [2, 0x800], [2, 0], ...dosTime(e.time), [4, e.crc], [4, n], [4, n], [2, e.name.length], [2, extra.length],
      [2, 0], [2, 0], [2, 0], [4, 0o100644*65536], [4, far ? BIG : e.at], e.name, extra);
  }
  /* `handle`: the file chosen by the user; without one, the archive is put
     together by the browser from the files themselves, for a download. */
  async function writer(handle){
    const out = handle ? await handle.createWritable() : null, parts = [], list = [], used = new Set();
    let pos = 0;
    const put = (at, data) => out.write({ type:'write', position:at, data });
    return {
      get size(){ return pos; },
      /* onBytes(n) is called after each piece, and may throw to stop. A file that
         cannot be read to its end leaves nothing in the archive. */
      async add(path, file, onBytes = () => {}){
        if (used.has(path)) throw new Error('twice in the archive: ' + path);
        const e = { name:enc.encode(path), size:file.size, time:file.lastModified || Date.now(), crc:0, at:pos };
        const head = localHeader(e).length;
        for (let a = 0; a < file.size; a += PIECE){
          const b = Math.min(file.size, a + PIECE), u8 = new Uint8Array(await file.slice(a, b).arrayBuffer());
          if (u8.length !== b - a) throw Object.assign(new Error('changed while being read'), { source:true });
          e.crc = crc(u8, e.crc);
          if (out) try { await put(pos + head + a, u8); } catch(err){ err.target = true; throw err; }
          onBytes(u8.length);
        }
        if (out) await put(pos, localHeader(e)); else parts.push(localHeader(e), typeof file.blob === 'function' ? await file.blob() : file);
        used.add(path); list.push(e); pos += head + e.size;
      },
      async close(){
        const start = pos, dir = list.map(centralHeader), size = dir.reduce((n, x) => n + x.length, 0), n = list.length, far = n >= 0xFFFF || start >= BIG || size >= BIG;
        const end = pack(...dir, ...(far ? [[4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, n], [8, n], [8, size], [8, start], [4, 0x07064b50], [4, 0], [8, start + size], [4, 1]] : []),
          [4, 0x06054b50], [2, 0], [2, 0], [2, Math.min(n, 0xFFFF)], [2, Math.min(n, 0xFFFF)], [4, Math.min(size, BIG)], [4, Math.min(start, BIG)], [2, 0]);
        if (!out) return new Blob([...parts, end], { type:'application/zip' });
        await put(pos, end); pos += end.length;
        await out.truncate(pos); await out.close();         // a file given up may have gone further
      },
      async abort(){ if (out) await out.abort().catch(() => {}); }
    };
  }

  /* ---- reading ---- */
  const bad = why => Object.assign(new Error(why), { zip:true });
  const broken = () => bad(tr('this zip is incomplete or damaged: copy or download it again'));
  const view = async (file, a, n) => { if (a < 0 || a + n > file.size) throw broken(); return new DataView(await file.slice(a, a + n).arrayBuffer()); };
  const num = (v, o) => { const x = v.getBigUint64(o, true); if (x > 2n**52n) throw broken(); return Number(x); };
  /* What the archive holds: [{ path, size, packed, method, crc, at }], folders left out. */
  async function read(file){
    const n = Math.min(file.size, 65557), v = n < 22 ? null : await view(file, file.size - n, n); let o = n - 22;
    while (v && o >= 0 && !(v.getUint32(o, true) === 0x06054b50 && o + 22 + v.getUint16(o + 20, true) === n)) o--;
    if (!v || o < 0) throw broken();
    let count = v.getUint16(o + 10, true), size = v.getUint32(o + 12, true), start = v.getUint32(o + 16, true);
    if ((count === 0xFFFF || size === BIG || start === BIG) && o >= 20 && v.getUint32(o - 20, true) === 0x07064b50){
      const z = await view(file, num(v, o - 12), 56); if (z.getUint32(0, true) !== 0x06064b50) throw broken();
      count = num(z, 32); size = num(z, 40); start = num(z, 48);
    }
    if (size > 64*2**20 || count > 200000) throw bad(tr('this zip holds too many files'));
    const d = await view(file, start, size), out = []; let sum = 0;
    for (let i = 0, p = 0; i < count; i++){
      if (p + 46 > size || d.getUint32(p, true) !== 0x02014b50) throw broken();
      const flags = d.getUint16(p + 8, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true);
      if (p + 46 + nl + xl + cl > size) throw broken();
      const e = { path:dec.decode(new Uint8Array(d.buffer, p + 46, nl)), method:d.getUint16(p + 10, true), crc:d.getUint32(p + 16, true), packed:d.getUint32(p + 20, true), size:d.getUint32(p + 24, true), at:d.getUint32(p + 42, true) };
      for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;){
        const id = d.getUint16(x, true), len = d.getUint16(x + 2, true); let q = x + 4; if (q + len > end) break;
        if (id === 1) for (const k of ['size', 'packed', 'at']) if (e[k] === BIG && q + 8 <= x + 4 + len){ e[k] = num(d, q); q += 8; }
        x += 4 + len;
      }
      p += 46 + nl + xl + cl;
      if (e.path.endsWith('/')) continue;
      if (flags & 1) throw bad(tr('this zip is protected by a password'));
      if (e.method !== 0 && e.method !== 8 || e.method === 0 && e.packed !== e.size || e.at + e.packed > start) throw broken();
      sum += e.packed; out.push(e);
    }
    if (sum > file.size) throw broken();                   // the same bytes given for several files
    return out;
  }
  /* The content of one file, piece by piece; its length and checksum are checked. */
  async function* pieces(file, e){
    const h = await view(file, e.at, 30); if (h.getUint32(0, true) !== 0x04034b50) throw broken();
    const a = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true); let c = 0, n = 0;
    if (a + e.packed > file.size) throw broken();
    const see = u8 => { n += u8.length; if (n > e.size) throw broken(); c = crc(u8, c); return u8; };
    if (!e.method) for (let x = 0; x < e.size; x += PIECE) yield see(new Uint8Array(await file.slice(a + x, a + Math.min(e.size, x + PIECE)).arrayBuffer()));
    else {
      const r = file.slice(a, a + e.packed).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      try { for (;;){ const { done, value } = await r.read().catch(() => { throw broken(); }); if (done) break; yield see(value); } } finally { r.cancel().catch(() => {}); }
    }
    if (n !== e.size || c !== e.crc) throw broken();
  }
  async function text(file, e, max = 200*2**20){
    if (e.size > max) throw broken();
    const L = []; for await (const u8 of pieces(file, e)) L.push(u8);
    return new Blob(L).text();
  }
  return { writer, read, pieces, text, stopped, crc };
})();
