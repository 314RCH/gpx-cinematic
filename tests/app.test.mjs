/* The app itself: old projects, photos, export, libraries, server, connector. */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

export default ({ test, equal, ok, sleep, ROOT }) => {
  test('a project of the first format opens', async p => {
    equal(await p.run(async () => { openProject({ format: 'gpx-cinematic', gpx: { filename: 'g.gpx', content: await (await T.sample('galibier.gpx')).text() }, settings: { title: 'Old', photoStyle: 'feature' }, waypoints: [{ name: 'Départ', d: 0, kind: 'start', color: '#ff0000' }] });
      return [tracks.length, activeEntry().title, document.querySelector('#photoStyle').value, curRoads()[0].color, waypoints[0].name]; }), [1, 'Old', 'split', '#ff0000', 'Start']);
  });
  test('an old project does not take the settings of the previous one', async p => {
    equal(await p.run(async () => { const v = id => document.querySelector('#' + id).value, d0 = [DEFAULTS.pitch, DEFAULTS.reelW]; await loadFiles([new File([await T.sample('galibier.gpx')], 'g.gpx')]); const d = buildProjectData(); document.querySelector('#pitch').value = 20; document.querySelector('#reelW').value = 300;
      delete d.settings.pitch; delete d.settings.reelW; openProject(d); return [v('pitch') === d0[0], v('reelW') === d0[1]]; }), [true, true]);
  });
  test('a photo does not take the choices of another with the same name', async p => {
    equal(await p.run(async () => { await T.trip(); await T.open(); const a = T.day('galibier'), b = tracks.find(t => t !== a), x = a.media[0]; x.include = false; x.caption = 'Other'; writePhotoMemo([x]);
      const other = await T.sample('photos/IMG_0150.jpg'), same = await T.sample('photos/' + x.name);
      await loadPhotos([new File([other], x.name, { lastModified: 5 })], b, true); await loadPhotos([new File([same], x.name, { lastModified: 6 })], b, true); return b.media.map(m => [m.include, m.caption]); }), [[null, null], [false, 'Other']]);
  });
  test('keys and dropped files do nothing during an export', async p => {
    await p.run(async () => { await loadFiles([new File([await T.sample('galibier.gpx')], 'g.gpx')]); setTab('export'); exporting = true; curT = 5; document.activeElement.blur(); });
    await p.key(' ', 'Space', 32); await p.key('ArrowRight', 'ArrowRight', 39);
    equal(await p.run(async () => { const t = track; const dt = new DataTransfer(); dt.items.add(new File([await T.sample('telegraphe.gpx')], 't.gpx')); document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); await delay(300); const r = [playing, curT, track === t, tracks.length]; exporting = false; return r; }), [false, 5, true, 1]);
    await p.key('ArrowRight', 'ArrowRight', 39); equal(await p.run(() => curT), 6, 'keys work again');
  });
  test('export of a short video gives an MP4 with its sound', async p => {
    const r = await p.run(async () => {
      if (!('VideoEncoder' in window)) return 'none';
      await loadFiles([new File([await T.sample('telegraphe.gpx')], 't.gpx')]);
      for (const [k, v] of Object.entries({ dur: 20, intro: 0, outro: 0, fps: 30 })) document.querySelector('#' + k).value = v; for (const k of ['showMinimap', 'prefetchExport', 'terrain']) document.querySelector('#' + k).checked = false;
      rememberTrackFields(); rebuildMotion(); TL.total = 0.5; waitIdle = async () => {}; mapIsBlank = () => false;    // the map is not what is tested here
      await loadMusic(activeEntry(), [new File([T.wav(3)], 'm.wav')], null, 'm');
      let out = null; const real = download; download = (b, n) => { out = { b, n }; }; await exportVideo({ file: null }); download = real; if (!out) return document.querySelector('#toast').textContent;
      const s = new TextDecoder('latin1').decode(await out.b.arrayBuffer()); return [out.n.endsWith('.mp4') || out.n.endsWith('.webm'), out.b.size > 5000, s.includes('vide') || s.includes('matroska') || s.includes('webm'), exporting, /mp4a|Opus|A_OPUS/.test(s)]; });
    equal(r, [true, true, true, false, true]);
  });
  test('export writes to the chosen file, and a canceled one leaves nothing', async p => {
    const r = await p.run(async () => {
      if (!('VideoEncoder' in window)) return 'none';
      await loadFiles([new File([await T.sample('telegraphe.gpx')], 't.gpx')]);
      for (const [k, v] of Object.entries({ dur: 20, intro: 0, outro: 0, fps: 30 })) document.querySelector('#' + k).value = v; for (const k of ['showMinimap', 'prefetchExport', 'terrain']) document.querySelector('#' + k).checked = false;
      rememberTrackFields(); rebuildMotion(); TL.total = 0.5; waitIdle = async () => true; mapIsBlank = () => false; Exp.ratio = 1;
      const d = await navigator.storage.getDirectory(), size = async n => { try { return (await (await d.getFileHandle(n)).getFile()).size; } catch (e) { return -1; } };
      const a = await exportVideo({ file: await d.getFileHandle('a.mp4', { create: true }) }), sa = await size('a.mp4');
      const job = exportVideo({ file: await d.getFileHandle('b.mp4', { create: true }) }); while (!exporting || !Exp.pct) await delay(5); cancelFlag = true;
      const b = await job; return [a, sa > 5000, b, await size('b.mp4'), exporting, view.width, map.getCenterClampedToGround()]; });
    if (r !== 'none') equal(r, ['done', true, 'canceled', -1, false, 1920, true]);
  });
  test('only a part of the film can be exported', async p => {
    const r = await p.run(async () => {
      if (!('VideoEncoder' in window)) return 'none';
      await loadFiles([new File([await T.sample('telegraphe.gpx')], 't.gpx')]);
      for (const [k, v] of Object.entries({ dur: 20, intro: 0, outro: 0, fps: 30 })) document.querySelector('#' + k).value = v; for (const k of ['showMinimap', 'prefetchExport', 'terrain']) document.querySelector('#' + k).checked = false;
      rememberTrackFields(); rebuildMotion(); waitIdle = async () => true; mapIsBlank = () => false; Exp.ratio = 1;
      await loadMusic(activeEntry(), [new File([T.wav(30)], 'm.wav')], null, 'm');
      const type = (id, v) => { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('change')); }, parts = [];
      type('#partA', 'x'); parts.push(exportPart()); type('#partA', '0:05'); parts.push(exportPart().a); type('#partB', '3'); parts.push(exportPart().a, exportPart().b); type('#partA', '0:02.5');
      const times = [], draw = renderFrame, mix = renderSoundtrack; let sound = 0; renderFrame = async (t, x) => { times.push(t); await draw(t, x); }; renderSoundtrack = async (...a) => { const b = await mix(...a); sound = b.duration; return b; };
      let name = ''; const real = download; download = (b, n) => { name = n; }; const res = await exportVideo({ file: null, part: exportPart() }); download = real;
      document.querySelector('#partAll').click(); return [parts, res, times.length, times[0], Math.abs(sound - 0.5) < 0.001, name.includes('0m02_5s-0m03s'), exportPart()]; });
    if (r !== 'none') equal(r, [[null, 5, 0, 3], 'done', 15, 2.5, true, true, null]);
  });
  test('peaks of the mix are brought under full scale, quiet sound is untouched', async p => {
    equal(await p.run(() => { const b = new AudioBuffer({ length: 48000, numberOfChannels: 2, sampleRate: 48000 }), x = b.getChannelData(0); for (let i = 0; i < 48000; i++) x[i] = (i > 20000 && i < 24000 ? 1.8 : 0.3) * Math.sin(i / 8);
      const q = x[1000]; limit(b); let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return [m <= 0.961, m > 0.9, x[1000] === q]; }), [true, true, true]);
  });
  test('soft terrain in the far north only', async p => {
    equal(await p.run(async () => { const gpx = lat => new File([`<gpx><trk><trkseg>${[0, 1, 2, 3].map(i => `<trkpt lat="${lat + i / 100}" lon="-17"><ele>5</ele></trkpt>`).join('')}</trkseg></trk></gpx>`], lat + '.gpx');
      const z = () => map.getSource('terrainDEM').serialize().maxzoom, out = []; while (!map.getSource('terrainDEM')) await delay(50);
      await loadFiles([gpx(66)]); activate(tracks.at(-1).id); out.push(z()); await loadFiles([gpx(45)]); activate(tracks.at(-1).id); out.push(z()); return out; }), [10, 14]);
  });
  test('without the libraries, the page explains itself', async p => {
    ok((await p.run(() => document.body.textContent)).includes('cannot start'), 'no message');
  }, { at: '/nolib/', errors: true });
  test('nothing is taken from another site to start', async p => {
    equal(await p.run(async () => { await T.trip(); await T.open(); return [!!window.exifr, tracks.some(t => t.media.some(m => m.exifGeo)), performance.getEntriesByType('resource').map(r => new URL(r.name).host).filter(h => h.includes('jsdelivr'))]; }), [true, true, []]);
  });
  test('the connector finds every function it calls', async p => {
    await p.eval(fs.readFileSync(path.join(ROOT, 'connector/bridge.js'), 'utf8'));
    equal(await p.run(async () => { await loadFiles([new File([await T.sample('galibier.gpx')], 'g.gpx')]); const P = __gc.project('settings'), n = waypoints.length;
      __gc.editItems([{ action: 'add', kind: 'note', km: 1, text: 'Hello' }, { action: 'add', kind: 'road', km: 2, name: 'D1' }, { action: 'add', kind: 'sign', km: 2, name: 'Hut' }, { action: 'add', kind: 'waypoint', km: 3, name: 'W' }]); __gc.setSettings({ pitch: 30 });
      return [P.tracks.length, Object.keys(P.settings).length > 30, curNotes().length, curRoads().length, curPois().length, waypoints.length - n, Keep.dirty()]; }), [1, true, 1, 1, 1, 1, false]);
  }, { at: '/connector/' });
  test('serve.py gives the app and nothing else', async () => {
    const port = 20000 + process.pid % 30000, py = spawn('python3', [path.join(ROOT, 'serve.py'), String(port)], { stdio: 'ignore' });
    const get = (p, headers = {}, method = 'GET') => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `localhost:${port}`, ...headers } }, r => { r.resume(); res(r.statusCode); }); q.on('error', rej); q.end(); });
    try {
      for (let i = 0; i < 50; i++) { try { await get('/'); break; } catch { await sleep(100); } }
      const out = {}; for (const p of ['/', '/index.html', '/lib/maplibre-gl.js', '/lib/', '/.git/config', '/serve.py', '/other-photos.txt', '//other-photos.txt', '/./other-photos.txt', '/lib/../other-photos.txt', '/lib/%2e%2e/other-photos.txt', '/README.md']) out[p] = await get(p);
      equal(out, { '/': 200, '/index.html': 200, '/lib/maplibre-gl.js': 200, '/lib/': 404, '/.git/config': 404, '/serve.py': 404, '/other-photos.txt': 404, '//other-photos.txt': 404, '/./other-photos.txt': 404, '/lib/../other-photos.txt': 404, '/lib/%2e%2e/other-photos.txt': 404, '/README.md': 404 });
      equal([await get('/', { Host: 'evil.example' }), await get('/', { Origin: 'https://evil.example' }), await get('/.git/config', {}, 'HEAD'), await get('/fish/ready')], [403, 403, 404, 204]);
    } finally { py.kill(); }
  }, { noPage: true });
};
