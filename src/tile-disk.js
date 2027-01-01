"use strict";
/* ===========================================================================
   MAP TILES KEPT ON THE DISK
   The store of map.js dies with the page: without this, a reload downloads
   the whole map again. Each tile downloaded is also kept by the browser
   (IndexedDB), and fetchTile looks in memory, then here, then online.

   - Its own database: the remembered folders (folders.js) are in another one,
     which older versions of the app open too, and emptying this one is safe.
   - At most TILE_DISK_MAX, the oldest downloads leave first. A tile is
     downloaded again after 30 days.
   - Writing waits for idle moments, by batches: an export never waits for it.
   - A comfort, never a condition: whatever fails here, slow or full disk,
     private window, the tile comes from the network as before.
=========================================================================== */
const TILE_DISK_MAX = 500 * 1024 * 1024, TILE_DAYS = 30, TILE_BATCH = 64;
const TileDisk = (() => {
  const known = new Map();                       // url → { size, at }, oldest first
  const waiting = new Map();                     // url → ArrayBuffer, to be written
  let bytes = 0, max = TILE_DISK_MAX, off = !window.indexedDB, listed = false, planned = false, busy = null, dbp = null, era = 0;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('gpxcine-tiles', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('tiles').createIndex('meta', ['at', 'size']);
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };   // cleared from another tab
    r.onerror = () => rej(r.error);
  }));
  /* One transaction; `fn` gets the store at once: it would close during an await. */
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('tiles', mode), q = fn(t.objectStore('tiles'));
    t.oncomplete = () => res(q && q.result); t.onabort = t.onerror = () => rej(t.error || new Error('IndexedDB'));
  }));
  const forget = url => { const m = known.get(url); if (m){ bytes -= m.size; known.delete(url); } };
  const giveUp = e => { off = true; waiting.clear(); console.warn('map tiles: not kept on the disk', e); };

  async function get(url){
    if (off || (listed && !known.has(url))) return waiting.get(url) || null;
    const r = await Promise.race([tx('readonly', s => s.get(url)).catch(() => null), new Promise(r => setTimeout(r, 3000))]);
    return r && r.buf && r.buf.byteLength && r.at > Date.now() - TILE_DAYS*864e5 ? r.buf : null;
  }
  function put(url, buf){ if (!off){ waiting.set(url, buf); plan(); } }
  function plan(){
    if (planned || busy || off || !listed || !waiting.size) return;
    planned = true;
    const go = () => { planned = false; busy = flush().finally(() => { busy = null; plan(); }); };
    // sooner when many wait: they are held in memory meanwhile
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout:waiting.size > 256 ? 200 : 3000 }); else setTimeout(go, 200);
  }
  async function write(batch){
    const at = Date.now();
    await tx('readwrite', s => { for (const [url, buf] of batch) s.put({ buf, size:buf.byteLength, at }, url); });
    for (const [url, buf] of batch){ forget(url); known.set(url, { size:buf.byteLength, at }); bytes += buf.byteLength; }
  }
  async function drop(need){                     // frees at least that much, oldest first
    const L = []; let n = 0;
    for (const [url, m] of known){ if (n >= need) break; L.push(url); n += m.size; }
    if (L.length) await tx('readwrite', s => { for (const u of L) s.delete(u); });
    L.forEach(forget);
  }
  async function flush(){
    const batch = [...waiting].slice(0, TILE_BATCH), size = batch.reduce((n, [, b]) => n + b.byteLength, 0), was = era;
    try {
      if (bytes + size > max) await drop(bytes + size - max);
      try { await write(batch); }
      catch(e){                                  // less room than announced: makes some, once, and stays under it
        if (e.name !== 'QuotaExceededError' || !known.size) throw e;
        await drop(Math.max(bytes*.25, size)); max = Math.max(size, bytes + size); await write(batch);
      }
    } catch(e){ if (was === era) giveUp(e); }
    for (const [url, buf] of batch) if (waiting.get(url) === buf) waiting.delete(url);
  }
  /* What is there, without reading the pictures: the key of the index says it all. */
  async function list(){
    if (off) return;
    try {
      const est = await navigator.storage?.estimate?.().catch(() => null), old = Date.now() - TILE_DAYS*864e5, L = [];
      if (est && est.quota) max = Math.min(max, Math.floor(est.quota/2));
      await tx('readonly', s => { s.index('meta').openKeyCursor().onsuccess = ev => {
        const c = ev.target.result; if (!c) return;
        const [at, size] = c.key; if (at < old) L.push(c.primaryKey); else { known.set(c.primaryKey, { size, at }); bytes += size; }
        c.continue();
      }; });
      listed = true;
      if (L.length) await tx('readwrite', s => { for (const u of L) s.delete(u); });
      if (bytes > max) await drop(bytes - max);
      plan();
    } catch(e){ giveUp(e); }
  }
  async function clear(){
    era++; waiting.clear(); if (busy) await busy;
    if (off && !window.indexedDB) return;
    // the whole database goes: emptied only, the browser would keep the space for a long time
    const db = await open().catch(() => null); if (db) db.close(); dbp = null;
    await new Promise((res, rej) => {
      const r = indexedDB.deleteDatabase('gpxcine-tiles');
      r.onsuccess = () => res(); r.onerror = () => rej(r.error);
    });
    known.clear(); bytes = 0; listed = true; off = false;
  }
  list();
  return { get, put, clear, state:() => ({ off, tiles:known.size, bytes, waiting:waiting.size, max }) };
})();
