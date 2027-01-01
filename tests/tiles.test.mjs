/* Map tiles kept on the disk between two visits. The page's own map may add a few
   tiles at any time: only those of tiles.test are counted exactly. */
export default ({ test, equal, ok }) => {
  const URLS = `const U = i => 'https://tiles.test/' + i; const online = () => { let n = 0; const real = window.fetch; window.fetch = (u, o) => String(u).startsWith('https://tiles.test/') ? (n++, Promise.resolve(new Response(new Uint8Array(1000).fill(+String(u).split('/').pop() % 256)))) : real(u, o); return () => n; };`;

  test('map tiles: found on the disk after a reload, and cleared on request', async page => {
    equal(await page.run(`(async () => { ${URLS} const n = online(); await Promise.all([...Array(150).keys()].map(i => fetchTile(U(i)))); await fetchTile(U(3)); await T.until(() => TileDisk.state().tiles >= 150 && !TileDisk.state().waiting); return [n(), TileDisk.state().bytes >= 150000]; })()`), [150, true]);
    await page.refresh();
    equal(await page.run(`(async () => { ${URLS} const n = online(), b = await Promise.all([...Array(150).keys()].map(i => fetchTile(U(i)))); updateCacheInfo();
      return [n(), b.every((x, i) => x.byteLength === 1000 && new Uint8Array(x)[5] === i % 256), document.querySelector('#cacheInfo').textContent.includes('on the disk')]; })()`), [0, true, true]);
    equal(await page.run(`(async () => { ${URLS} const n = online(); await clearTiles(); await fetchTile(U(1)); return [TileDisk.state().tiles < 100, n(), tileStore.has(U(2))]; })()`), [true, 1, false]);
  });

  test('map tiles: a disk full once makes room, one that stays full leaves the map working', async page => {
    equal(await page.run(`(async () => { ${URLS} const n = online(), real = IDBObjectStore.prototype.put; let full = 0;
      IDBObjectStore.prototype.put = function (...a) { if (full-- > 0) throw new DOMException('full', 'QuotaExceededError'); return real.apply(this, a); };
      const kept = () => T.until(() => !TileDisk.state().waiting);
      await TileDisk.clear(); const n0 = n(); await Promise.all([...Array(20).keys()].map(i => fetchTile(U(300 + i)))); await T.until(() => TileDisk.state().tiles >= 20 && !TileDisk.state().waiting); const t0 = TileDisk.state().tiles;
      full = 1; await fetchTile(U(400)); await kept(); const a = TileDisk.state();
      full = 1e9; const b = await fetchTile(U(401)); await T.until(() => TileDisk.state().off); const c = await fetchTile(U(402));
      IDBObjectStore.prototype.put = real; return [a.off, a.tiles > 0 && a.tiles <= t0, b.byteLength, c.byteLength, n() - n0, TileDisk.state().waiting]; })()`), [false, true, 1000, 1000, 23, 0]);
  });
};
