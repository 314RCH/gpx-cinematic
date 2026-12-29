/* Sorting, undo, days, settings per day, several exports. */
import fs from 'node:fs';

export default ({ test, equal, ok, sleep, ROOT }) => {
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

  test('two days really become two MP4 files, in the language of the project', async page => {
    await opened(page);
    equal(await page.run(async () => {
      if (!('VideoEncoder' in window)) return 'none';
      for (const [k, v] of Object.entries({ intro: 0, outro: 0, fps: 30 })) document.querySelector('#' + k).value = v; for (const k of ['showMinimap', 'prefetchExport', 'terrain', 'showPhotos']) document.querySelector('#' + k).checked = false;
      absorbSettings(); for (const e of tracks) e.dur = 1; fillTrackFields(activeEntry()); rebuildMotion(); waitIdle = async () => {}; mapIsBlank = () => false;
      const dir = await T.dir('films'); showDirectoryPicker = async () => dir; setTab('export'); document.querySelector('#expAll').click(); await exportDays();
      const out = []; for await (const [n, h] of dir) { const b = await (await h.getFile()).arrayBuffer(); out.push(n.endsWith('.mp4') && b.byteLength > 3000 && new TextDecoder('latin1').decode(b.slice(4, 8)) === 'ftyp'); }
      return [out, tracks.filter(e => e.exported).length, exporting];
    }), [[true, true], 2, false]);
  });

  test('exporting a part of a day does not mark the day as exported', async page => {
    await opened(page);
    equal(await page.run(async () => { const seen = []; exportVideo = async o => { seen.push(o.part && Math.round(o.part.b), !!o.file); return 'done'; };
      setPart('b', 5); await exportDay(); seen.push(!!activeEntry().exported); setPart('b', null); await exportDay(); seen.push(!!activeEntry().exported); return seen; }), [5, false, false, null, false, true]);
  });

  test('the interface speaks French or English, without touching the project', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const tab = () => document.querySelector('[data-tab=choose]').textContent, out = [uiLang, tab()], same = () => JSON.stringify({ ...buildProjectData(), savedAt: 0 }), before = same();
      setTab('config'); const s = document.querySelector('#uiLang'); s.value = 'fr'; s.dispatchEvent(new Event('change'));
      out.push(tab(), document.querySelector('#wOpen').textContent, same() === before, document.documentElement.lang, localStorage.getItem('gpxcine.lang'), fmt(1.5, 1));
      s.value = 'en'; s.dispatchEvent(new Event('change')); out.push(tab(), document.querySelector('#wOpen').textContent); return out;
    }), ['en', '📷 Photos & videos', '📷 Photos et vidéos', '📂 Ouvrir le dossier du projet', true, 'fr', 'fr', '1,5', '📷 Photos & videos', '📂 Open the project folder']);
  });

  test('the language of the video follows the project, and what was typed stays', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const lang = l => { const s = document.querySelector('#videoLang'); s.value = l; s.dispatchEvent(new Event('input', { bubbles: true })); }, e = () => activeEntry();
      const out = [], see = () => out.push([e().startName, e().endName, /,\d km/.test(e().subtitle), V('SPEED'), vWind('WNW'), uiLang].join(' ')); see();
      document.querySelector('#endName').value = 'Col'; document.querySelector('#endName').dispatchEvent(new Event('input', { bubbles: true }));
      lang('fr'); see(); await saveProjectFlow(); out.push((await T.file()).settings.videoLang); lang('en'); see(); lang('fr'); await saveProjectFlow(); await T.open(); T.day('galibier'); see();
      const old = await T.file(); delete old.settings.videoLang; openProject(old, true); T.day('galibier'); see(); return out;
    }), ['Start Col du Galibier 2642 m false SPEED WNW en', 'Départ Col true VITESSE ONO en', 'fr', 'Start Col false SPEED WNW en', 'Départ Col true VITESSE ONO en', 'Start Col false SPEED WNW en']);
    equal(await page.run(() => ['fr', 'en'].map(l => vDate(new Date(2026, 7, 1), { day: 'numeric', month: 'long' }, l))), ['1er août', '1 August']);
  });

  test('a direction sign points left or right, in any color, and is saved so', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const out = [], q = addPoiAt(track.pts[5].lon, track.pts[5].lat, false), row = () => [...document.querySelector('#placeList').children].find(x => x._src === q);
      const kind = k => { const s = row().querySelector('select.ty'); s.value = k; s.dispatchEvent(new Event('change')); }, see = () => out.push([q.type, q.bg, poiArrow(q)].join(' '));
      q.name = 'Askja 90 km'; Undo.reset(); kind('left'); Undo.check(); see();
      const c = row().querySelector('input[type=color]'); c.value = '#2f62b0'; c.dispatchEvent(new Event('input')); Undo.check(); see(); kind('right'); Undo.check(); see();
      Undo.undo(); out.push(curPois()[0].type); Undo.redo(); await saveProjectFlow(); await T.open(); await T.settled(); T.day('galibier');
      out.push(curPois().map(p => [p.name, p.type, p.bg].join())[0]); return out;
    }), ['left #f2d02f -1', 'left #2f62b0 -1', 'right #2f62b0 1', 'left', 'Askja 90 km,right,#2f62b0']);
  });

  test('a direction sign aimed at a road keeps its aim, and turns with the camera', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const at = track.pts[5], q = addPoiAt(at.lon, at.lat, false), row = () => [...document.querySelector('#placeList').children].find(x => x._src === q), out = [];
      q.name = 'Askja'; setPlaceKind(q, 'left'); Undo.reset(); [...row().querySelectorAll('button')].find(b => b.textContent === '🎯').click(); out.push(clickMode.type);
      aimAt(q, at.lon + 0.1, at.lat); setClickMode(null); Undo.check(); out.push(q.type);
      const angle = bearing => { map.jumpTo({ center: [at.lon, at.lat], zoom: 12, bearing, pitch: 0 }); return Math.round(aimAngle(q, map.project([q.lon, q.lat])) * 180 / Math.PI); };
      out.push(...[0, 90, -90].map(angle)); Undo.undo(); out.push(curPois()[0].type, aimOf(curPois()[0])); Undo.redo();
      await saveProjectFlow(); await T.open(); await T.settled(); T.day('galibier'); const r = curPois()[0]; out.push(r.type, Math.abs(r.aim[0] - at.lon - 0.1) < 1e-6);
      setPlaceKind(r, 'right'); out.push(aimOf(r)); return out;
    }), ['poiAim', 'aim', 0, -90, 90, 'left', null, 'aim', true, null]);
  });

  test('every text of the interface has its French', async page => {
    const src = ['index.html', ...(fs.existsSync(ROOT + '/src') ? fs.readdirSync(ROOT + '/src').map(f => 'src/' + f) : [])].map(f => fs.readFileSync(ROOT + '/' + f, 'utf8')).join('\n'), keys = new Set();
    for (const m of src.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)) keys.add(m[1]);
    for (const m of src.matchAll(/\btr`([^`$]*)`/g)) keys.add(m[1]);
    ok(keys.size > 300, 'texts not found in the code');
    equal(await page.run(`(() => { const keys = ${JSON.stringify([...keys])}; const F = I18N.fr, T = new Set(Object.keys(F).map(k => k.trim())); return [...keys.filter(k => /[a-z]{2}/i.test(k) && !T.has(k.trim())), ...Ui.missing('fr')].filter(k => !/^(GPX Cinematic|km . m|mi . ft|Français|English|1080p|4K)$/.test(k)); })()`), []);
  });
};
