/* Sorting, undo, days, settings per day, several exports. */
export default ({ test, equal, ok, sleep }) => {
  const opened = async page => { await page.run(async () => { await T.trip(); await T.open(); await T.settled(); T.day('galibier'); await T.until(() => photos.length === 3); }); };

  test('undo and redo cover photos, places, texts, settings and a removed day', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const out = [], step = async f => { f(); Undo.check(); };
      Undo.reset();
      const see = () => [photos[0].include ?? null, curPois().length, activeEntry().title, document.querySelector('#pitch').value, tracks.length];
      out.push(see());
      await step(() => { photos[0].include = true; });
      await step(() => addPoiAt(track.pts[5].lon, track.pts[5].lat, false));
      await step(() => { const t = document.querySelector('#title'); t.value = 'Day one'; t.dispatchEvent(new Event('input', { bubbles: true })); });
      await step(() => { const t = document.querySelector('#pitch'); t.value = 40; t.dispatchEvent(new Event('input', { bubbles: true })); });
      await step(() => removeTrack(tracks.find(t => t.id !== activeId).id));
      out.push(see()); for (let i = 0; i < 5; i++) Undo.undo(); out.push(see()); for (let i = 0; i < 5; i++) Undo.redo(); out.push(see());
      return [out[0].join() === out[2].join(), out[1].join() === out[3].join(), out[1].slice(0, 2).concat(out[1].slice(3))];
    }), [true, true, [true, 1, '40', 1]]);
  });

  test('photos of a new day wait for a choice, those of a saved day do not change', async page => {
    await opened(page);
    equal(await page.run(() => [activeEntry().wait, photos.filter(photoIncluded).length]), [true, 0]);
    equal(await page.run(async () => {
      setTab('choose'); document.querySelector('#chKeep').click(); await T.until(() => photoPlan.length === 3);
      const d = buildProjectData(); for (const t of d.tracks) { delete t.wait; for (const m of t.media) m.include = m.reel = null; }
      localStorage.removeItem('gpxcine.photos'); await T.put(await T.dir(), 'trip.gpxcine.json', JSON.stringify(d)); Keep.clean();
      await T.open(); T.day('galibier'); await T.until(() => photos.length === 3 && photoPlan.length === 3); return [activeEntry().wait, photoPlan.length];
    }), [false, 3]);
  });

  test('sorting: the next one comes by itself, several at once, the carousel turns on', async page => {
    await opened(page);
    equal(await page.run(async () => {
      setTab('choose'); document.querySelector('[data-mode=sort]').click(); await T.until(() => document.querySelectorAll('#chDay .cc').length === 3);
      const press = async k => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await new Promise(r => setTimeout(r, 60)); };
      const cur = () => photos.findIndex(p => ChooseTab.is(p)), out = [cur()];
      await press('b'); out.push(cur(), document.querySelector('#showReel').checked);
      const c = document.querySelectorAll('#chDay .cc'); c[c.length - 1].dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true })); await press('g');
      out.push(photos.filter(p => p.include === true).length); return out;
    }), [0, 1, true, 2]);
  });

  test('a setting can be an exception for one day, and is saved so', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const v = id => document.querySelector('#' + id).value, put = (id, x) => { const e = document.querySelector('#' + id); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); };
      put('zoom', 14); setScope('zoom', true); put('zoom', 12);
      const out = [v('zoom')]; T.day('telegraphe'); out.push(v('zoom')); put('zoom', 16); T.day('galibier'); out.push(v('zoom'));
      await saveProjectFlow(); const f = await T.file(); out.push(f.settings.zoom, f.tracks.find(t => t.gpx.filename.startsWith('gal')).own);
      await T.open(); T.day('galibier'); out.push(v('zoom')); T.day('telegraphe'); out.push(v('zoom')); T.day('galibier'); setScope('zoom', false); out.push(v('zoom')); return out;
    }), ['12', '14', '12', '16', { zoom: '12' }, '12', '16', '16']);
  });

  test('several days are exported in a row, each in its file, and remembered', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const did = []; exportVideo = async o => { exporting = true; did.push(activeEntry().gpxName + ' ' + o.file.name); await new Promise(r => setTimeout(r, 20)); exporting = false; return 'done'; };
      showDirectoryPicker = () => T.dir('videos'); setTab('export'); document.querySelector('#expAll').click(); await exportDays();
      const still = () => tracks.filter(t => t.exported && t.exported.sig === daySigs().get(t)).length, marked = still();
      await saveProjectFlow(); await T.open(); await T.until(() => tracks[0].media.length + tracks[1].media.length === 3); if (still() !== 2) return 'changed by reopening';
      T.day('telegraphe'); T.day('galibier'); if (still() !== 2) return 'changed by looking'; T.note('new');
      return [did.length, new Set(did).size, marked, tracks.filter(t => t.exported.sig !== daySigs().get(t)).length, queue];
    }), [2, 2, 2, 1, null]);
    equal(await page.run(async () => { let n = 0; exportVideo = async () => { n++; return 'canceled'; }; document.querySelector('#expAll').click(); T.answer = true; await exportDays(); return n; }), 1, 'cancel stops the series');
  });
};
