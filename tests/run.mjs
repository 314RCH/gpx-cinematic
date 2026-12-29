#!/usr/bin/env node
/* Tests of GPX Cinematic, in a real Chrome without a window:  node tests/run.mjs
   Needs Node 22 and Chrome, nothing to install, no internet: the map tiles are
   replaced by a plain picture. Add words to run only the tests whose name holds
   one of them:  node tests/run.mjs save export
   Projects live in Chrome's private storage: no file of the computer is touched. */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Chrome } from '../connector/chrome.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const only = process.argv.slice(2).map(s => s.toLowerCase());
const tests = [];
const test = (name, fn, opt = {}) => tests.push({ name, fn, ...opt });
const equal = (a, b, what = 'value') => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${what}: got ${x}, expected ${y}`); };
const ok = (v, what) => { if (!v) throw new Error(what); };

/* ---- the page, served as it is; /nolib/ hides the libraries, /nosrc/ a part of
   the app, /slow/ brings its parts one by one, /connector/ mimics the connector's window ---- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' };
let turn = 0;
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), rel = decodeURIComponent(u.pathname).replace(/^\/(full|nolib|nosrc|slow|connector)\//, '/'), f = path.join(ROOT, rel.endsWith('/') ? 'index.html' : rel);
  if (u.pathname.startsWith('/nolib/lib/') || u.pathname === '/nosrc/src/export.js' || !f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  if (u.pathname.startsWith('/slow/src/')) await sleep(60 * ++turn);       // each a little after the one before
  let b = fs.readFileSync(f);
  if (u.pathname === '/connector/') b = b.toString().replace('<head>', "<head><script>window.__gcBuild='test'</script>");
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://localhost:${server.address().port}`;

/* ---- put in each page before the app ---- */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';
const BEFORE = `
  window.T = { asked: [], answer: true, errors: [] };
  window.confirm = m => { T.asked.push(m); return T.answer; };
  addEventListener('error', e => { if (e.error) T.errors.push(String(e.error.message)); });
  addEventListener('unhandledrejection', e => T.errors.push(String(e.reason && e.reason.message || e.reason)));
  { const real = window.fetch, tile = Uint8Array.from(atob('${PNG}'), c => c.charCodeAt(0));
    window.fetch = (u, o) => /^https:/.test(String(u && u.url || u)) ? Promise.resolve(new Response(tile.slice(), { headers: { 'content-type': 'image/png' } })) : real(u, o); }
  // the map itself is only drawn in pages opened at /full/: it takes very long without a graphics card
  if (!localStorage['gpxcine.lang']) localStorage['gpxcine.lang'] = 'en';
  if (!localStorage.gpxcine) localStorage.gpxcine = JSON.stringify({ terrain: false });
  if (!location.pathname.startsWith('/full/')) document.addEventListener('DOMContentLoaded', () => { if (!window.maplibregl) return;
    map.redraw = () => map; map.triggerRepaint = () => {}; renderPreview = () => { if (track) updateClock(frameAt(curT)); }; buildMinimap = async () => {}; });
  T.dir = async (n = 'trip') => (await navigator.storage.getDirectory()).getDirectoryHandle(n, { create: true });
  T.put = async (dir, name, body) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(body); await w.close(); };
  T.get = async (dir, name) => (await (await dir.getFileHandle(name)).getFile()).text();
  T.sample = async n => (await fetch('/samples/' + n)).blob();
  T.wav = (s = 1) => { const n = 8000 * s, b = new DataView(new ArrayBuffer(44 + n)), t = (o, x) => [...x].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    t(0, 'RIFF'); b.setUint32(4, 36 + n, true); t(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); t(36, 'data'); b.setUint32(40, n, true);
    for (let i = 0; i < n; i++) b.setUint8(44 + i, 128 + 60 * Math.sin(i / 6)); return new Blob([b.buffer], { type: 'audio/wav' }); };
  /* A trip of two days: a project folder with photos for the first. */
  T.trip = async () => { const d = await T.dir(); for (const g of ['galibier', 'telegraphe']) await T.put(d, g + '.gpx', await T.sample(g + '.gpx'));
    const p = await d.getDirectoryHandle('galibier', { create: true }); for (const n of ['IMG_0101.jpg', 'IMG_0112.jpg', 'IMG_0127.jpg']) await T.put(p, n, await T.sample('photos/' + n)); return d; };
  T.open = async () => { await openFolder(await T.dir()); };
  T.day = n => { const t = tracks.find(t => t.gpxName.startsWith(n)); if (t && t.id !== activeId) activate(t.id); return t; };
  T.note = title => { curNotes().push({ d: 1000, lat: stateAt(track, 1000).lat, lon: stateAt(track, 1000).lon, style: 'band', title, text: 'x', dur: null }); notesChanged(true); };
  T.file = async () => JSON.parse(await T.get(await T.dir(), 'trip.gpxcine.json'));
  T.until = async (f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { const v = await f(); if (v) return v; } catch (e) {} await new Promise(r => setTimeout(r, 50)); } throw new Error('waited in vain for ' + f); };
  T.settled = () => T.until(() => projectDir && tracks.length && !activeEntry().extraJob && document.querySelector('#toast').textContent.startsWith('Project “'));
`;

class Page extends Chrome {
  constructor(url, port) { super({ profile: PROFILE, url }); }
  async start(ctx) {
    await this.connect(false);
    this.target = (await this.send('Target.createTarget', { url: 'about:blank', browserContextId: ctx })).targetId;
    this.session = (await this.send('Target.attachToTarget', { targetId: this.target, flatten: true })).sessionId;
    for (const d of ['Runtime', 'Page']) await this.send(d + '.enable', {}, this.session);
    await this.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 750, deviceScaleFactor: 1, mobile: false }, this.session);
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: BEFORE }, this.session);
    await this.go(this.url);
  }
  receive(raw) {                                          // a leaving alert would freeze the page: noted, and accepted
    const m = JSON.parse(raw);
    if (m.method === 'Page.javascriptDialogOpening' && m.sessionId === this.session) { this.alert = m.params.type; this.send('Page.handleJavaScriptDialog', { accept: true }, this.session).catch(() => {}); }
    else super.receive(raw);
  }
  async go(url) {
    await this.send('Page.navigate', { url }, this.session);
    for (let i = 0; i < 150; i++) { await sleep(100); try { if (await this.run(`document.readyState === 'complete' && !!window.T`)) return; } catch {} }
    throw new Error('the page did not load');
  }
  async refresh() { await this.run('window.__old = 1'); await this.send('Page.reload', {}, this.session); for (let i = 0; i < 150; i++) { await sleep(100); try { if (await this.run(`!window.__old && document.readyState === 'complete' && !!window.T`)) return; } catch {} } throw new Error('the page did not reload'); }
  run(code) { return this.eval(typeof code === 'function' ? `(${code})()` : code, { timeout: 50000 }); }
  async key(key, code, vk) { for (const type of ['keyDown', 'keyUp']) await this.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk }, this.session); }
}

for (const f of fs.readdirSync(path.join(ROOT, 'tests')).filter(f => f.endsWith('.test.mjs')).sort()) (await import('./' + f)).default({ test, equal, ok, sleep, ROOT });

/* ---- Chrome ---- */
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'gpxcine-test-'));
const exe = process.env.GPXCINE_CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => fs.existsSync(p));
if (!exe) { console.error('Chrome was not found: give its path in GPXCINE_CHROME.'); process.exit(2); }
const child = spawn(exe, [`--user-data-dir=${PROFILE}`, '--remote-debugging-port=0', '--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost',
  ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : []), ...(process.platform === 'linux' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []), 'about:blank'], { stdio: 'ignore' });
const stop = () => { child.kill(); server.close(); };
for (let i = 0; i < 100 && !fs.existsSync(path.join(PROFILE, 'DevToolsActivePort')); i++) await sleep(100);

/* ---- four tests at a time, each with a storage of its own ---- */
const root = new Page(ORIGIN); await root.connect(false);
const todo = tests.filter(t => !only.length || only.some(w => t.name.toLowerCase().includes(w))); let failed = 0, next = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, async () => {
  while (next < todo.length) {
    const t = todo[next++], from = Date.now(), pages = []; let ctx, err = null, timer;
    try {
      ctx = (await root.send('Target.createBrowserContext')).browserContextId;
      const open = async (at = '/') => { const p = new Page(ORIGIN + at); pages.push(p); await p.start(ctx); return p; };
      await Promise.race([(async () => { await t.fn(t.noPage ? null : await open(t.at), open); for (const p of pages) if (!t.errors) equal(await p.run('T.errors'), [], 'unexpected errors in the page'); })(),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('took more than 60 s')), 60000); })]);
    } catch (e) { err = e; failed++; }
    clearTimeout(timer);
    console.log(`${err ? '✗' : '✓'} ${t.name} (${((Date.now() - from) / 1000).toFixed(1)} s)${err ? '\n    ' + err.message : ''}`);
    for (const p of pages) p.ws && p.ws.close();
    if (ctx) await root.send('Target.disposeBrowserContext', { browserContextId: ctx }).catch(() => {});
  }
}));
console.log(`\n${todo.length - failed} of ${todo.length} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
stop(); await sleep(300);
fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5 });
process.exit(failed ? 1 : 0);
