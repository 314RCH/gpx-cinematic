/* The user's work is never lost: saving, reopening, safety copy, conflicts, missing files. */
export default ({ test, equal, ok }) => {
  const saved = async p => p.run(async () => { await T.trip(); await T.open(); T.day('galibier'); await saveProjectFlow(); });

  test('save then reopen brings everything back', async p => {
    await saved(p);
    await p.run(async () => { T.note('A note'); const x = photos[0]; x.crop = [.1, .1, .5, .5]; x.caption = 'Pass'; x.include = false; writePhotoMemo([x]); refreshPhotos();
      addPoiAt(6.4, 45.1); curPois()[0].name = 'Hut'; curRoads().push({ d: 0, name: 'D902', color: '#ff0000', lat: 45, lon: 6 }); await saveProjectFlow(); });
    equal(await p.run(() => Keep.dirty()), false, 'dirty after saving');
    await p.refresh(); await p.run('T.settled()');
    equal(await p.run(() => { const t = T.day('galibier'), m = t.media[0]; return [t.notes[0].title, m.crop, m.caption, m.include, t.pois[0].name, t.roads[0].name, Keep.dirty(), document.querySelector('#keepBar').hidden]; }),
      ['A note', [.1, .1, .5, .5], 'Pass', false, 'Hut', 'D902', false, true]);
  });

  test('unsaved work comes back after a reload', async p => {
    await saved(p);
    await p.run(async () => { T.note('Not saved'); const x = photos[0]; x.crop = [.2, .2, .5, .5]; x.caption = 'New'; writePhotoMemo([x]); refreshPhotos(); await Keep.flush(); });
    await p.refresh(); await p.run('T.settled()');
    equal(await p.run(() => { const t = T.day('galibier'); return [t.notes.map(n => n.title), t.media[0].crop, t.media[0].caption, Keep.dirty(), document.querySelector('#keepBar').hidden, document.querySelector('#saveProject').classList.contains('dirty')]; }),
      [['Not saved'], [.2, .2, .5, .5], 'New', true, false, true]);
    // the bar's own button: back to the file
    await p.run(async () => { document.querySelector('#toast').textContent = ''; document.querySelectorAll('#keepBar button')[1].click(); await T.settled(); });
    equal(await p.run(async () => [T.day('galibier').notes.length, T.day('galibier').media[0].caption, Keep.dirty(), (await idb.keys()).filter(k => /^(draft|gpx):/.test(k))]), [0, null, false, []]);
  });

  test('unsaved work is copied by itself after a few seconds', async p => {
    await saved(p); await p.run(() => T.note('Alone'));
    ok(await p.run(() => T.until(async () => (await idb.keys()).some(k => String(k).startsWith('draft:')))), 'no copy');
    await p.run(() => saveProjectFlow());
    equal(await p.run(async () => (await idb.keys()).filter(k => /^(draft|gpx):/.test(k))), [], 'copies left after saving');
  });

  test('opening, looking around and changing tabs is not a change', async p => {
    await saved(p); await p.refresh(); await p.run('T.settled()');
    equal(await p.run(async () => { const out = []; for (const t of ['choose', 'places', 'text', 'music', 'look', 'export', 'video']) { setTab(t); await delay(60); if (Keep.dirty()) out.push(t); } T.day('telegraphe'); if (Keep.dirty()) out.push('other day'); T.day('galibier'); if (Keep.dirty()) out.push('back'); return out; }), []);
    await p.refresh(); equal(p.alert, undefined, 'alert on leaving');
  });

  test('leaving with unsaved work asks first', async p => {
    await saved(p);
    const leave = () => p.run(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
    equal(await leave(), false, 'nothing to lose'); await p.run(() => T.note('x')); equal(await leave(), true, 'unsaved');
  });

  test('a safety copy older than the file is offered, not imposed', async p => {
    await saved(p);
    await p.run(async () => { T.note('Mine'); await Keep.flush(); const f = await T.file(); f.savedAt = '2030-01-01T00:00:00.000Z'; f.tracks[0].title = 'Other window'; await T.put(await T.dir(), 'trip.gpxcine.json', JSON.stringify(f)); });
    await p.refresh(); await p.run('T.settled()');
    equal(await p.run(() => [tracks[0].title, tracks.flatMap(t => t.notes).length, document.querySelectorAll('#keepBar button').length]), ['Other window', 0, 2]);
    await p.run(async () => { document.querySelectorAll('#keepBar button')[1].click(); await T.until(() => tracks.some(t => t.notes.length)); await T.until(() => tracks.some(t => t.media.length)); });
    equal(await p.run(() => tracks.flatMap(t => t.notes.map(n => n.title))), ['Mine']);
  });

  test('work never saved in a folder is offered at the next start', async p => {
    await p.run(async () => { await loadFiles([new File([await T.sample('galibier.gpx')], 'galibier.gpx')]); });
    equal(await p.run(() => Keep.dirty()), false, 'a track just dropped');
    await p.run(async () => { T.note('Loose'); await Keep.flush(); }); await p.refresh();
    await p.run(async () => { (await T.until(() => document.querySelector('#keepBar button'))).click(); await T.until(() => tracks.length); });
    equal(await p.run(() => curNotes().map(n => n.title)), ['Loose']);
  });

  test('a folder worked on but never saved comes back', async p => {
    await p.run(async () => { await T.trip(); await T.open(); T.note('First'); await Keep.flush(); }); await p.refresh(); await p.run('T.settled()');
    equal(await p.run(() => [tracks.length, tracks.flatMap(t => t.notes.map(n => n.title)), tracks.reduce((n, t) => n + t.media.length, 0)]), [2, ['First'], 3]);
  });

  test('a failed save says so and leaves the file intact', async p => {
    await saved(p);
    const r = await p.run(async () => { T.note('Full'); const W = FileSystemWritableFileStream.prototype, w = W.write; W.write = async () => { throw new DOMException('no room', 'QuotaExceededError'); };
      await saveProjectFlow(); W.write = w; const b = document.querySelector('#keepBar'); return [b.hidden, b.textContent.includes('NOT saved: the disk is full'), (await T.file()).tracks.flatMap(t => t.notes).length, Keep.dirty()]; });
    equal(r, [false, true, 0, true]);
    await p.run(async () => { document.querySelector('#keepBar button').click(); await T.until(() => !Keep.dirty()); });
    equal(await p.run(async () => (await T.file()).tracks.flatMap(t => t.notes).length), 1, 'saved on trying again');
  });

  test('two windows do not overwrite each other', async (p, open) => {
    await saved(p); const q = await open(); await q.run('T.settled()');
    await p.run(async () => { T.note('Window 1'); await saveProjectFlow(); });
    equal(await q.run(async () => { T.answer = false; T.day('galibier'); T.note('Window 2'); await saveProjectFlow(); return [T.asked.length, (await T.file()).tracks.flatMap(t => t.notes.map(n => n.title))]; }), [1, ['Window 1']], 'refused');
    equal(await q.run(async () => { T.answer = true; await saveProjectFlow(); const bak = JSON.parse(await T.get(await T.dir(), 'trip.gpxcine.json.bak')); return [(await T.file()), bak].map(f => f.tracks.flatMap(t => t.notes.map(n => n.title))); }), [['Window 2'], ['Window 1']], 'accepted');
  });

  test('a missing sound keeps its settings and its place', async p => {
    equal(await p.run(async () => {
      const d = await T.trip(), put = async (k, ns) => { const m = await (await d.getDirectoryHandle(k, { create: true })).getDirectoryHandle('galibier', { create: true }); for (const n of ns) await T.put(m, n, T.wav()); return m; };
      const m = await put('music', ['1.wav', '2.wav', '3.wav']), v = await put('audio', ['a.wav', 'b.wav']); await T.open(); T.day('galibier');
      const M = curMusic(), V = curVoice(); M.items = ['3.wav', '1.wav', '2.wav'].map(n => M.items.find(i => i.name === n)); M.items[1].vol = .3; Object.assign(V.items[1], { d: 2000, off: 0, lat: 45, lon: 6, vol: .5 }); await saveProjectFlow();
      await m.removeEntry('1.wav'); await v.removeEntry('b.wav'); await T.open(); T.day('galibier'); const seen = document.querySelector('#toast').textContent.includes('2 sound file(s) missing'); setTab('music'); await delay(100); const listed = document.querySelectorAll('.mnote button').length; await saveProjectFlow();
      await T.put(m, '1.wav', T.wav()); await T.put(v, 'b.wav', T.wav()); await T.open(); T.day('galibier');
      return [seen, listed, curMusic().items.map(i => i.name + i.vol), curVoice().items.map(i => [i.name, i.d, i.vol])]; }), [true, 2, ['3.wav1', '1.wav0.3', '2.wav1'], [['a.wav', null, 1], ['b.wav', 2000, .5]]]);
  });

  test('sounds deleted on purpose leave the project in one click', async p => {
    equal(await p.run(async () => {
      const d = await T.trip(), put = async (k, ns) => { const m = await (await d.getDirectoryHandle(k, { create: true })).getDirectoryHandle('galibier', { create: true }); for (const n of ns) await T.put(m, n, T.wav()); return m; };
      await put('music', ['1.wav']); const v = await put('audio', ['a.wav', 'b.wav']); await T.open(); T.day('galibier'); await saveProjectFlow();
      await v.removeEntry('a.wav'); await v.removeEntry('b.wav'); await T.open(); T.day('galibier'); setTab('text'); await delay(100); const empty = document.querySelectorAll('#vList .mnote').length; await (await d.getDirectoryHandle('audio')).removeEntry('galibier'); await T.open(); T.day('galibier'); setTab('text'); await delay(100);
      const names = async () => (await T.file()).tracks.find(t => t.gpx.filename === 'galibier.gpx').voice.items.length, info = () => document.querySelector('#voiceInfo').textContent, out = [empty, info().includes('without their file'), Keep.dirty()];
      T.answer = false; document.querySelector('#vList .forgetAll').click(); out.push(curVoice().saved.length); T.answer = true; document.querySelector('#vList .forgetAll').click();
      out.push(curVoice().saved.length, Keep.dirty(), document.querySelectorAll('#vList .mnote').length); await saveProjectFlow(); await T.open(); T.day('galibier'); return [...out, await names(), info(), curMusic().items.length]; }), [3, true, false, 2, 0, true, 0, 0, 'No voice comments yet.', 1]);
  });

  test('a removed track stays out, until added again', async p => {
    await saved(p);
    equal(await p.run(async () => { T.answer = false; const t = tracks.find(t => t.gpxName.startsWith('tele')); removeTrack(t.id); const kept = tracks.length; T.answer = true; removeTrack(t.id); await saveProjectFlow(); await T.open(); const after = tracks.length;
      await loadFiles([new File([await T.sample('telegraphe.gpx')], 'telegraphe.gpx')]); await saveProjectFlow(); await T.open(); return [kept, after, tracks.length]; }), [2, 1, 2]);
  });

  test('opening something else over unsaved work asks first', async p => {
    await saved(p);
    equal(await p.run(async () => { T.note('x'); T.answer = false; const f = new File([JSON.stringify(await T.file())], 'x.json'); await loadFiles([f]); const a = [curNotes().length, !!projectDir, T.asked.length]; await T.open(); return [...a, curNotes().length, T.asked.length]; }), [1, true, 1, 1, 2]);
  });

  test('each choice about a photo or a clip is noticed, saved, restored and undone', async p => {
    await p.run(async () => { await T.trip(); await T.open(); T.day('galibier'); await saveProjectFlow(); });
    equal(await p.run(async () => {
      const give = { include: false, pass: 1234, segs: [{ a: 1, b: 2, tr: 'fade' }], xd: 0.5, ord: 0, reel: false, crop: [10, 10, 50, 50], dur: 7, cap: 'Hello', vol: 0, look: [20, -10, 0, 5], full: true, best: true, tags: [{ text: 'Bob', a: 1, b: 2, c: null, dx: -6, dy: -20, r: 1, pts: [[1, 40, 50, 1], [1.5, 42, 50]] }] }, bad = [];
      const x = () => photos[0], show = v => JSON.stringify(v);
      for (const k in MEDIA_CHOICES) {
        if (!(k in give)) { bad.push(k + ': no value in this test'); continue; }
        const c = MEDIA_CHOICES[k], prop = c.prop || k; x().kind = c.clip ? 'video' : 'photo'; Keep.clean(); Undo.reset();
        const sig = daySigs().get(activeEntry()), before = x()[prop] ?? null; x()[prop] = give[k];
        if (!Keep.dirty()) bad.push(k + ': not noticed'); if (daySigs().get(activeEntry()) === sig) bad.push(k + ': day not marked as changed');
        const project = buildProjectData().tracks[tracks.indexOf(activeEntry())].media.find(m => m.key === x().key); writePhotoMemo([x()]);
        for (const from of [project, readPhotoMemo()[x().key]]) { const q = {}; applyPhotoMeta(q, JSON.parse(show(from))); if (show(q[prop]) !== show(give[k])) bad.push(k + ': read back as ' + show(q[prop])); }
        Undo.check(); Undo.undo(); if (show(x()[prop] ?? null) !== show(before)) bad.push(k + ': not undone');
        x()[prop] = before; x().kind = 'photo';
      }
      return bad; }), []);
  });
};
