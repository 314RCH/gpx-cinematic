/* The BestOf: photos and videos shown after the film. */
export default ({ test, equal, ok }) => {
  const opened = async page => { await page.run(async () => { await T.trip(); await T.open(); await T.settled(); T.day('galibier'); await T.until(() => photos.length === 3); setTab('choose'); document.querySelector('#chKeep').click(); await T.until(() => photoPlan.length === 3); }); };
  const PRESS = `T.key = async k => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await new Promise(r => setTimeout(r, 60)); };`;

  test('bestof: a medium leaves the film and comes after it, and undo brings it back', async page => {
    await opened(page);
    equal(await page.run(PRESS + `(async () => { Undo.reset(); const was = TL.total, sig = daySigs().get(activeEntry()), p = photos[1]; ChooseTab.show(p); await T.key('f'); Undo.check();
      rememberDayInfo(); const e = bestPlan[0], out = [isBest(p), photoIncluded(p), reelIncluded(p), photoPlan.length, bestPlan.length, TL.intro + e.t0 >= TL.film, Math.abs(TL.total - TL.film - BEST.title - BEST.end - mediaDur(p)) < 1e-6, frameAt(TL.film).best, frameAt(TL.total).best > 0, daySigs().get(activeEntry()) !== sig, dayInfo(activeEntry()).kept];
      Undo.undo(); out.push(bestPlan.length, photoPlan.length, TL.total === was, daySigs().get(activeEntry()) === sig); Undo.redo(); out.push(bestPlan.length); ChooseTab.show(p); await T.key('g'); out.push(bestPlan.length, photoPlan.length, reelIncluded(p)); return out; })()`),
      [true, false, false, 2, 1, true, true, null, true, true, 3, 0, 3, true, true, 1, 0, 3, true]);
  });

  test('bestof: order, title and choices are saved, without needing a position', async page => {
    await opened(page);
    equal(await page.run(PRESS + `(async () => { const [a, b, c] = photos; Object.assign(b, { lat: null, lon: null, exifGeo: false, manual: false }); refreshPhotos();
      for (const p of [a, b, c]) { ChooseTab.show(p); await T.key('f'); }
      const names = () => bestPlan.map(e => e.photo.name), first = names(), cards = [...document.querySelectorAll('.chBest .cc')], dt = new DataTransfer(), fire = (el, t) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
      fire(cards[2], 'dragstart'); fire(cards[0], 'dragover'); fire(cards[0], 'drop'); const moved = names();
      const i = document.querySelector('.chBest .chName'); i.focus(); i.value = 'Bonus'; i.dispatchEvent(new Event('change')); i.blur();
      reelSetAll(true); const kept = bestPlan.length; await saveProjectFlow(); localStorage.removeItem('gpxcine.photos'); document.querySelector('#toast').textContent = ''; await T.open(); T.day('galibier'); await T.until(() => photos.length === 3 && bestPlan.length === 3);
      return [first.join() === [a, b, c].map(p => p.name).join(), moved.join() === [c, a, b].map(p => p.name).join(), kept, names().join() === moved.join(), bestTitle(activeEntry()), Keep.dirty()]; })()`),
      [true, true, 3, true, 'Bonus', false]);
  });

  test('bestof: a day without one is saved and signed as before', async page => {
    await opened(page);
    equal(await page.run(() => [bestLen, TL.total === TL.film, 'bestTitle' in JSON.parse(JSON.stringify(buildProjectData().tracks[0])), frameAt(TL.total).best]), [0, true, false, null]);
  });

  test('bestof: its photos go in the light zip', async page => {
    await opened(page);
    equal(await page.run(async () => {
      photos[0].include = photos[0].reel = false; photos[0].best = true; photos[1].include = photos[1].reel = false; writePhotoMemo(photos); refreshPhotos();
      const h = await (await T.dir('zips')).getFileHandle('o.zip', { create: true }); window.showSaveFilePicker = async () => h; const press = t => T.until(() => { const b = [...document.querySelectorAll('#zipBox button')].find(b => b.textContent.startsWith(t)); if (!b || b.disabled) return false; b.click(); return true; });
      $('#zipMake').click(); await T.until(() => document.querySelectorAll('#zipBox .what').length === 2); document.querySelectorAll('#zipBox input')[1].click(); await press('Choose where'); await T.until(() => /is ready/.test($('#zipBox h2').textContent), 40000);
      const L = (await Zip.read(await h.getFile())).map(e => e.path); return [photos[0], photos[1], photos[2]].map(p => L.some(x => x.endsWith('/' + p.name)));
    }), [true, false, true]);
  });

  test('bestof: pictures are drawn after the end card, up to black, and exported', async page => {
    await opened(page);
    equal(await page.run(async () => {
      photos[0].include = photos[0].reel = false; photos[0].best = true; photos[0].dur = 1; refreshPhotos(); await photoBitmap(photos[0]);
      const light = t => { curT = t; composite(frameAt(t)); const c = document.createElement('canvas'); c.width = 32; c.height = 18; const g = c.getContext('2d'); g.drawImage(view, 0, 0, 32, 18); return g.getImageData(0, 0, 32, 18).data.filter((v, i) => i % 4 < 3).reduce((a, b) => a + b, 0) / 1728; };
      const e = bestPlan[0], out = [light(TL.intro + (e.t0 + e.t1) / 2) > 40, light(TL.total) < 1, light(TL.film + 2) > 1];
      if (!('VideoEncoder' in window)) return [...out, true, 'done'];
      for (const k of ['showMinimap', 'prefetchExport', 'terrain']) document.querySelector('#' + k).checked = false; waitIdle = async () => { throw new Error('waited for the map'); };
      const h = await (await T.dir('films')).getFileHandle('b.mp4', { create: true }), r = await exportVideo({ file: h, part: { a: TL.film + 2.5, b: TL.total } }); return [...out, (await h.getFile()).size > 3000, r];
    }), [true, true, true, true, 'done']);
  });
};
