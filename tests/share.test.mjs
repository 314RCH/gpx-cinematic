/* The whole project in a zip: made, opened elsewhere, and the same as before. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

/* In the page: a trip with everything a project can hold, and what the pickers answer. */
const SETUP = `
  T.all = async () => {
    const d = await T.trip(), sub = async (...n) => { let x = d; for (const k of n) x = await x.getDirectoryHandle(k, { create: true }); return x; };
    await T.put(await sub('galibier', 'phone'), 'IMG_0101.jpg', await T.sample('photos/IMG_0128.jpg'));      // same name, another picture
    for (const n of ['1.wav', '2.wav', 'été & <b>.wav']) await T.put(await sub('music', 'galibier'), n, T.wav());
    await T.put(await sub('audio', 'galibier'), 'a.wav', T.wav(2));
    const o = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Clément', { create: true })).getDirectoryHandle('galibier', { create: true });
    for (const n of ['IMG_0101.jpg', 'IMG_0141.jpg', 'IMG_0150.jpg']) await T.put(o, n, await T.sample('photos/' + n));
    await openFolder(d); T.day('galibier');
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Clément'); await addSource();
    const by = (n, extra) => photos.filter(p => p.name === n && (p.extra || '') === (extra || ''));
    Object.assign(by('IMG_0101.jpg')[0], { include: true, crop: [.1, .1, .5, .5], caption: 'Col du <i>Galibier</i>' });
    Object.assign(by('IMG_0101.jpg')[1], { include: false, reel: true, dur: 6 }); by('IMG_0112.jpg')[0].include = false; by('IMG_0112.jpg')[0].reel = false;
    Object.assign(by('IMG_0101.jpg', 'Clément')[0], { include: true, dur: 5 }); Object.assign(by('IMG_0141.jpg', 'Clément')[0], { include: false, reel: false });
    placePhoto(by('IMG_0127.jpg')[0], 6.41, 45.06, true); by('IMG_0127.jpg')[0].include = true; writePhotoMemo(photos); refreshPhotos();
    T.note('A note'); addPoiAt(6.4, 45.1); curPois()[0].name = 'Hut'; curRoads().push({ d: 0, name: 'D902', color: '#ff0000', lat: 45, lon: 6 });
    const M = curMusic(); M.items.reverse(); M.items[0].vol = .3; M.xfade = 1.5; Object.assign(curVoice().items[0], { d: 2000, off: 1, lat: 45, lon: 6, vol: .5 });
    const f = new File([T.wav()], 'bonjour-abc.wav'); activeEntry().script = scriptFromSaved({ items: [{ id: 'abc', text: 'Bonjour', file: f.name, sig: 'x' }] });      // spoken, not saved in the folder yet
    curVoice().items.push({ name: f.name, file: f, dur: 1, on: true, vol: 1, d: 100, off: 0, lat: 45, lon: 6 });
    $('#exag').value = 2; $('#videoLang').value = 'fr'; $('#showReel').checked = true; settingsShown(); setScope('zoom', true); $('#zoom').value = 14; settingsShown(); followVideoLang(); fillTrackFields(activeEntry()); refreshPhotos();
    activeEntry().exported = { at: '2026-01-01T00:00:00.000Z', sig: '' }; activeEntry().exported.sig = daySigs().get(activeEntry()); renderTrackList();
    localStorage['gpxcine.fishKey'] = 'SECRET-KEY';
  };
  /* What the user would miss: decisions, texts, order, and the content of every file. */
  T.state = async film => { const out = { settings: collectSettings(), days: [] }; for (const k of ['title', 'subtitle', 'dur']) delete out.settings[k];
    for (const t of buildProjectData().tracks){ const e = T.day(t.gpx.filename.replace('.gpx', '')); await e.extraJob; await loadExtras(e); refreshPhotos();
      const sum = async f => Zip.crc(new Uint8Array(await f.slice(0, f.size).arrayBuffer())), D = buildProjectData().tracks[tracks.indexOf(e)], { gpx, media, mediaFolder, info, music, voice, script, ...o } = D;
      out.days.push({ ...o, exported: o.exported && daySigs().get(e) === o.exported.sig, gpx: gpx.content.length, music: { ...music, folder: 0 }, voice: { ...voice, folder: 0, items: voice.items.slice().sort((a, b) => a.name < b.name ? -1 : 1) }, script: script.items.map(p => ({ ...p, path: 0 })),
        media: film ? 0 : (await Promise.all(e.media.map(async (p, i) => choiceSig(media[i]) + p.name + p.extra + await sum(p.file)))).sort(), more: film ? 0 : media.length,
        sounds: await Promise.all([...e.music.items, ...e.voice.items].map(async i => i.name + i.dur + await sum(i.file))).then(L => L.sort()),
        film: photoPlan.map(x => [x.photo.name, x.photo.extra, x.photo.crop, x.photo.caption, x.t0.toFixed(2), x.t1.toFixed(2), +photoPos(x.photo).lat.toFixed(6), x.photo.date && x.photo.date.getTime()]), total: TL.total.toFixed(2) }); }
    return out; };
  T.press = t => T.until(() => { const b = [...document.querySelectorAll('#zipBox button')].find(b => b.textContent.startsWith(t)); if (!b || b.disabled) return false; b.click(); return true; });
  T.pick = async (name = 'out.zip') => { const h = await (await T.dir('zips')).getFileHandle(name, { create: true }); window.showSaveFilePicker = async () => h; return h; };
  T.make = async (light, name) => { const h = await T.pick(name); $('#zipMake').click(); await T.until(() => document.querySelectorAll('#zipBox .what').length === 2);
    if (light) document.querySelectorAll('#zipBox input')[1].click(); await T.press('Choose where'); await T.until(() => /is ready/.test($('#zipBox h2').textContent), 40000); const said = $('#zipBox').textContent; await T.press('Close'); return { h, said }; };
  T.receive = async (zip, where = 'received') => { window.showDirectoryPicker = async () => T.dir(where); await loadFiles([zip]); await T.press('Choose the place'); await T.until(() => projectDir && !exporting && !document.querySelector('#zipBox').open && document.querySelector('#toast').textContent.startsWith('Project “')); };
`;
const forget = `(async () => { Keep.forget(); for (const k of await idb.keys()) await idb.del(k); const L = localStorage['gpxcine.lang']; localStorage.clear(); localStorage['gpxcine.lang'] = L; localStorage.gpxcine = JSON.stringify({ terrain: false }); tracks = []; clearActive(); window.onbeforeunload = null; })()`;
const EMPTY = `(async () => { for (const n of ['trip', 'Clément']) await (await navigator.storage.getDirectory()).removeEntry(n, { recursive: true }); })()`;

export default ({ test, equal, ok, sleep, ROOT }) => {
  for (const light of [false, true]) test(light ? 'the light zip of a project gives the same film elsewhere' : 'the zip of a project gives everything back elsewhere', async p => {
    await p.run(SETUP + 'T.all()');
    const before = await p.run(`T.state(${light})`), made = await p.run(`(async () => { const { h, said } = await T.make(${light}); const z = await h.getFile(), L = await Zip.read(z);
      return { said, paths: L.map(e => e.path).sort(), json: await Zip.text(z, L.find(e => e.path.endsWith('.json'))) }; })()`);
    ok(!/missing/.test(made.said), made.said);
    ok(!/SECRET|idb|\/Users/.test(made.json), 'something private in the zip');
    equal(made.paths.filter(x => /other-photos/.test(x)).length, light ? 1 : 3, 'photos of others');
    equal(made.paths.filter(x => /\/photos\//.test(x)).length, light ? 3 : 4, 'own photos');
    ok(made.paths.includes('trip/audio/galibier/bonjour-abc.wav') && made.paths.includes('trip/music/galibier/été & <b>.wav') && made.paths.includes('trip/gpx/telegraphe.gpx') && made.paths.includes('trip/READ ME.txt'), made.paths.join('\n'));
    // another computer: nothing remembered, the original folders gone
    await p.run(forget); await p.refresh(); await p.run(EMPTY);
    await p.run(SETUP + `(async () => { await T.receive(await (await (await T.dir('zips')).getFileHandle('out.zip')).getFile()); await T.until(() => tracks.length === 2); })()`);
    const after = await p.run(`T.state(${light})`);
    equal(after.settings, before.settings, 'settings');
    for (const [i, d] of before.days.entries()) for (const k in d) equal(after.days[i][k], d[k], `day ${i + 1}, ${k}`);
    equal(await p.run(() => [projectDir.name, Keep.dirty()]), ['trip', false]);
    // saved there and opened again, still the same
    await p.run(async () => { await saveProjectFlow(); document.querySelector('#toast').textContent = ''; await openFolder(projectDir); });
    const again = await p.run(`T.state(${light})`); equal(again.days.map(d => [d.media, d.more, d.film]), before.days.map(d => [d.media, d.more, d.film]), 'after saving');
  });

  test('a zip made by the app is read by the usual tools, and theirs by the app', async p => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpxcine-zip-'));
    try {
      await p.run(SETUP + 'T.all()');
      const b = await p.run(async () => { const { h } = await T.make(false); const u = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); });
      fs.writeFileSync(path.join(dir, 'a.zip'), Buffer.from(b, 'base64'));
      const py = `import sys,zipfile,os
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); n=len(z.namelist())
r=zipfile.ZipFile(sys.argv[3],'w',zipfile.ZIP_DEFLATED); r.writestr('__MACOSX/trip/._x.jpg',b'x'); r.writestr('trip/',b''); r.writestr('trip/.DS_Store',b'x'); r.writestr('trip/run.command',b'x')
for d,_,fs in os.walk(sys.argv[2]):
  for f in fs: r.write(os.path.join(d,f), os.path.relpath(os.path.join(d,f),sys.argv[2]))
r.close(); print(n)`;
      ok(+execFileSync('python3', ['-I', '-c', py, path.join(dir, 'a.zip'), path.join(dir, 'x'), path.join(dir, 'b.zip')]).toString() > 12, 'files');
      const again = fs.readFileSync(path.join(dir, 'b.zip')).toString('base64');
      equal(await p.run(`(async () => { Keep.clean(); await T.receive(new File([Uint8Array.from(atob('${again}'), c => c.charCodeAt(0))], 'b.zip')); T.day('galibier'); await activeEntry().extraJob; await loadExtras();
        const top = []; for await (const k of projectDir.keys()) top.push(k); return [photos.length, curMusic().items.length, photos.filter(x => x.extra).length, top.filter(x => /^\\.|command|MACOSX/.test(x))]; })()`), [7, 3, 3, []]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('photos given by serve.py go in the zip, and come back with their choices without it', async p => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpxcine-shared-')), day = path.join(dir, 'gps', 'galibier'), port = 21000 + process.pid % 9000; let py;
    try {
      fs.mkdirSync(day, { recursive: true }); fs.mkdirSync(path.join(dir, 'app'));
      for (const f of ['index.html', 'lib', 'src', 'serve.py', 'samples']) fs.cpSync(path.join(ROOT, f), path.join(dir, 'app', f), { recursive: true });
      fs.writeFileSync(path.join(dir, 'app', 'other-photos.txt'), path.join(dir, 'gps') + '\n');
      for (const n of ['IMG_0101.jpg', 'IMG_0112.jpg']) fs.writeFileSync(path.join(day, n), Buffer.concat([fs.readFileSync(path.join(ROOT, 'samples/photos', n)), Buffer.alloc(9e6, n)]));
      const gpx = JSON.stringify(fs.readFileSync(path.join(ROOT, 'samples/galibier.gpx'), 'utf8'));
      py = spawn('python3', [path.join(dir, 'app', 'serve.py'), String(port)], { stdio: 'ignore' }); await sleep(800);
      await p.go(`http://localhost:${port}/`);
      equal(await p.run(SETUP + `(async () => {
        await loadFiles([new File([${gpx}], 'galibier.gpx')]); await activeEntry().extraJob; const x = photos.find(p => p.name === 'IMG_0101.jpg'); x.include = true; x.caption = 'Hello'; writePhotoMemo([x]); refreshPhotos(); T.note('n');
        const { h } = await T.make(false), z = await h.getFile(), L = await Zip.read(z), it = L.filter(e => /other-photos/.test(e.path)); for (const e of L) for await (const u of Zip.pieces(z, e));
        fetch = async () => new Response('', { status: 404 }); localStorage.removeItem('gpxcine.photos'); Keep.clean(); await T.receive(z); await activeEntry().extraJob; await loadExtras();
        return [it.map(e => e.path.replace(/^[^/]+/, '')).sort(), it.every(e => e.size > 9e6), photos.map(p => [p.name, p.extra, p.include, p.caption, p.file instanceof ServedFile]).sort(), Keep.dirty()]; })()`),
        [['/other-photos/gps/galibier/IMG_0101.jpg', '/other-photos/gps/galibier/IMG_0112.jpg'], true, [['IMG_0101.jpg', 'gps', true, 'Hello', false], ['IMG_0112.jpg', 'gps', null, null, false]], false]);
    } finally { if (py) py.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('missing files are named, and one that vanishes meanwhile does not spoil the zip', async p => {
    equal(await p.run(SETUP + `(async () => { await T.all(); await saveProjectFlow();
      const d = await T.dir(), g = await d.getDirectoryHandle('galibier'); await g.removeEntry('IMG_0127.jpg'); await (await (await d.getDirectoryHandle('music')).getDirectoryHandle('galibier')).removeEntry('1.wav');
      document.querySelector('#toast').textContent = ''; await T.open(); T.day('galibier'); await activeEntry().extraJob;
      const h = await T.pick(); $('#zipMake').click(); await T.until(() => document.querySelectorAll('#zipBox .what').length === 2); const first = [...document.querySelectorAll('#zipBox .lost li')].map(x => x.textContent.split(' · ').pop());
      await g.removeEntry('IMG_0112.jpg'); await T.press('Choose where'); await T.until(() => /is ready/.test($('#zipBox h2').textContent));
      const z = await h.getFile(), L = await Zip.read(z); for (const e of L) for await (const x of Zip.pieces(z, e));      // all the others are whole
      const note = await Zip.text(z, L.find(e => e.path.endsWith('.txt')));
      return [first.sort(), document.querySelectorAll('#zipBox .lost li').length, L.some(e => /0112/.test(e.path)), ['0127', '1.wav', '0112'].every(x => note.includes(x))]; })()`), [['1.wav', 'IMG_0127.jpg'], 3, false, true]);
  });

  test('a canceled zip, or a full disk, leaves nothing', async p => {
    equal(await p.run(SETUP + `(async () => { await T.all(); const out = [], left = async () => { const L = []; for await (const k of (await T.dir('zips')).keys()) L.push(k); return L.length; };
      const W = FileSystemWritableFileStream.prototype, w = W.write; W.write = async function(x){ await delay(150); return w.call(this, x); };
      await T.pick(); $('#zipMake').click(); await T.press('Choose where'); await T.until(() => exporting && /Making/.test($('#zipBox h2').textContent)); await T.press('Cancel'); await T.until(() => !exporting); out.push(await left(), $('#zipBox').open);
      W.write = async () => { throw new DOMException('x', 'QuotaExceededError'); }; await T.pick(); $('#zipMake').click(); await T.press('Choose where'); await T.until(() => $('#errs').textContent.includes('the disk is full')); await T.until(() => !exporting); out.push(await left());
      W.write = w; return out; })()`), [0, false, 0]);
  });

  test('a zip from someone else cannot write elsewhere, nor lie about its content', async p => {
    equal(await p.run(SETUP + `(async () => { await T.trip(); await T.open(); const proj = new File([JSON.stringify({ ...buildProjectData(), name: '<img src=x onerror=alert(1)>' })], 'p');
      const pack = async L => { const w = await Zip.writer(null); for (const [n, f] of L) await w.add(n, f); return w.close(); }, jpg = new File([await T.sample('photos/IMG_0101.jpg')], 'x.jpg');
      const z = await pack([['../out.jpg', jpg], ['/abs.jpg', jpg], ['trip/../../b.jpg', jpg], ['trip/a\\\\b.jpg', jpg], ['trip/.hidden.jpg', jpg], ['trip/x.html', jpg], ['trip/x.gpxcine.json', proj], ['trip/photos/galibier/ok.jpg', jpg]]);
      await T.receive(new File([z], 'z.zip')); const got = (await findFiles(projectDir, /./, 5)).map(f => f.path.join('/')).sort(), around = []; for await (const k of (await T.dir('received')).keys()) around.push(k);
      const says = async (b, n = 'bad.zip') => { document.querySelector('#errs').replaceChildren(); await loadFiles([new File([b], n)]); const t = document.querySelector('#errs').textContent; if ($('#zipBox').open) return 'opened'; return t.replace(/^.*opened: |✕$/g, ''); };
      const cut = await says(z.slice(0, z.size - 5000)), none = await says(await pack([['a.jpg', jpg]])), text = await says(new Blob(['hello']));
      // a photo changed on the way: left out and named; the rest opens
      const u = new Uint8Array(await z.arrayBuffer()), at = (await Zip.read(z)).find(e => /ok.jpg/.test(e.path)).at; u[at + 3000] ^= 1; document.querySelector('#errs').replaceChildren(); document.querySelector('#toast').textContent = '';
      await T.receive(new File([u], 'z.zip')); return [got, around, cut.slice(0, 22), none, text.slice(0, 22), projectDir.name, /could not be unpacked: photos.galibier.ok.jpg/.test(document.querySelector('#errs').textContent)]; })()`),
      [['photos/galibier/ok.jpg', 'x.gpxcine.json'], ['trip'], 'this zip is incomplete', 'it holds no GPX Cinematic project', 'this zip is incomplete', 'trip-2', true]);
  });

  test('files over 4 GB go in a zip and come out whole', async (p, open) => {
    // sizes and places beyond 4 GB, without writing them: the pieces are kept in a map
    equal(await p.run(async () => {
      const store = [], G = 2 ** 30, real = 4 * G + 123, zeros = new ArrayBuffer(8 * 2 ** 20), tail = new Uint8Array([1, 2, 3, 4, 5, 6, 7]);
      const big = { size: real, lastModified: Date.UTC(2026, 7, 14), slice: (a, b) => ({ arrayBuffer: async () => { const u = new Uint8Array(b - a === zeros.byteLength ? zeros.slice(0) : b - a); if (b === real) u.set(tail, u.length - 7); return u.buffer; } }) };
      const handle = { createWritable: async () => ({ write: async ({ position, data }) => { if (data.length < 1e6 || data.some?.call(data.subarray(-8), x => x)) store.push([position, data.slice()]); }, truncate: async n => { handle.size = n; }, close: async () => {}, abort: async () => {} }) };
      const w = await Zip.writer(handle); await w.add('trip/film.mov', big); await w.add('trip/after.txt', new File(['after'], 'a')); await w.close();
      const file = { size: handle.size, slice: (a, b) => ({ arrayBuffer: async () => { const u = new Uint8Array(b - a); for (const [at, d] of store) { const x = Math.max(a, at), y = Math.min(b, at + d.length); if (x < y) u.set(d.subarray(x - at, y - at), x - a); } return u.buffer; } }) };
      const L = await Zip.read(file); let n = 0, last; for await (const u of Zip.pieces(file, L[0])) { n += u.length; last = u.slice(-7); }
      return [L.map(e => [e.path, e.size]), L[1].at > 4 * G, n === real, [...last], await Zip.text(file, L[1])]; }), [[['trip/film.mov', 4 * 2 ** 30 + 123], ['trip/after.txt', 5]], true, true, [1, 2, 3, 4, 5, 6, 7], 'after']);
  });
};
