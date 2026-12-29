/* The Chrome window the connector works in.
   It is a separate Chrome, with its own profile, showing GPX Cinematic. It is
   driven over the DevTools protocol, which gives what a normal page cannot
   have: opening files by path (read from disk when needed, never copied) and
   choosing where an export goes. Pierre's usual Chrome is never touched.
   Several copies of the connector can share the same window. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CANDIDATES = {
  darwin: ['Google Chrome', 'Google Chrome Beta', 'Chromium', 'Brave Browser', 'Microsoft Edge']
    .flatMap(n => ['/Applications', path.join(process.env.HOME || '', 'Applications')].map(d => `${d}/${n}.app/Contents/MacOS/${n}`)),
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Chrome {
  constructor({ profile, url, executable, extraArgs = [], onWrite }) {
    Object.assign(this, { profile, url, executable, extraArgs, onWrite });
    this.ws = null; this.seq = 0; this.waiting = new Map(); this.session = null; this.target = null;
    this.downloads = new Map();
  }
  get connected() { return !!this.ws && this.ws.readyState === 1; }

  send(method, params = {}, sessionId, timeout = 60000) {
    return new Promise((res, rej) => {
      if (!this.connected) return rej(new Error('The GPX Cinematic window is closed.'));
      const id = ++this.seq;
      const timer = setTimeout(() => { this.waiting.delete(id); rej(new Error(`The GPX Cinematic window did not answer (${method}).`)); }, timeout);
      this.waiting.set(id, { res, rej, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  receive(raw) {
    const m = JSON.parse(raw);
    if (m.id) {
      const w = this.waiting.get(m.id); if (!w) return;
      this.waiting.delete(m.id); clearTimeout(w.timer);
      m.error ? w.rej(new Error(m.error.message)) : w.res(m.result);
    } else if (m.method === 'Runtime.bindingCalled' && m.params.name === 'gpxcineHost' && m.sessionId === this.session) {
      this.pageCall(m.params.payload);
    } else if (m.method === 'Browser.downloadProgress') {
      const d = this.downloads.get(m.params.guid) || {};
      this.downloads.set(m.params.guid, { ...d, state: m.params.state });
    } else if (m.method === 'Browser.downloadWillBegin') {
      this.downloads.set(m.params.guid, { name: m.params.suggestedFilename, state: 'inProgress' });
    } else if (m.method === 'Target.detachedFromTarget' && m.params.sessionId === this.session) {
      this.session = this.target = null;
    }
  }
  /* The page asks for a project file to be written (its own Save button too). */
  async pageCall(payload) {
    let id, out;
    try { const q = JSON.parse(payload); id = q.id; out = { ok: await this.onWrite(q) }; }
    catch (e) { out = { error: e.message }; }
    if (id != null) this.eval(`window.__gc && __gc.hostReply(${JSON.stringify(id)}, ${JSON.stringify(out)})`).catch(() => {});
  }

  async endpoint() {
    try {
      const [port, p] = fs.readFileSync(path.join(this.profile, 'DevToolsActivePort'), 'utf8').trim().split('\n');
      return `ws://127.0.0.1:${port}${p}`;
    } catch { return null; }
  }
  open(ws) {
    return new Promise((res, rej) => {
      const s = new WebSocket(ws), t = setTimeout(() => { s.close(); rej(new Error('timeout')); }, 3000);
      s.onopen = () => { clearTimeout(t); res(s); };
      s.onerror = () => { clearTimeout(t); rej(new Error('refused')); };
    });
  }
  async connect(launch = true) {
    if (this.connected) return true;
    if (typeof WebSocket === 'undefined') throw new Error('The connector needs Node 22 or later.');
    let s = null, ep = await this.endpoint();
    if (ep) s = await this.open(ep).catch(() => null);
    if (!s && !launch) return false;
    if (!s) {
      const exe = this.executable || (CANDIDATES[process.platform] || []).find(p => fs.existsSync(p));
      if (!exe) throw new Error('Google Chrome was not found on this computer.');
      fs.mkdirSync(this.profile, { recursive: true, mode: 0o700 });
      fs.rmSync(path.join(this.profile, 'DevToolsActivePort'), { force: true });
      const child = spawn(exe, [
        `--user-data-dir=${this.profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
        // keep rendering at full speed when the window is covered or in the background
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
        '--autoplay-policy=no-user-gesture-required', '--window-size=1440,900', ...this.extraArgs, `--app=${this.url}`,
      ], { detached: true, stdio: 'ignore' });
      let failed = null; child.on('error', e => { failed = e; }); child.unref();
      for (let i = 0; i < 100 && !s; i++) {
        await sleep(200);
        if (failed) throw new Error('Chrome could not start: ' + failed.message);
        if ((ep = await this.endpoint())) s = await this.open(ep).catch(() => null);
      }
      if (!s) throw new Error('Chrome started but does not answer.');
    }
    this.ws = s; this.session = this.target = null;
    s.onmessage = e => this.receive(e.data);
    s.onclose = () => {
      if (this.ws === s) { this.ws = null; this.session = this.target = null; }
      for (const w of this.waiting.values()) { clearTimeout(w.timer); w.rej(new Error('The GPX Cinematic window was closed.')); }
      this.waiting.clear();
    };
    return true;
  }
  /* Attaches to the GPX Cinematic page; opens it if its window was closed. */
  async page(launch = true) {
    if (!await this.connect(launch)) return false;
    if (this.session) return true;
    let t = null;
    for (let i = 0; i < 15 && !t; i++) {
      t = (await this.send('Target.getTargets')).targetInfos.find(x => x.type === 'page' && x.url.startsWith(this.url));
      if (!t) { if (!launch && i > 1) return false; await sleep(200); }
    }
    const id = t ? t.targetId : (await this.send('Target.createTarget', { url: this.url, newWindow: true })).targetId;
    this.session = (await this.send('Target.attachToTarget', { targetId: id, flatten: true })).sessionId;
    this.target = id;
    await this.send('Runtime.enable', {}, this.session);
    await this.send('Runtime.addBinding', { name: 'gpxcineHost' }, this.session);
    return true;
  }
  async eval(expression, { byValue = true, timeout } = {}) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: byValue, userGesture: true }, this.session, timeout);
    if (r.exceptionDetails) {
      const x = r.exceptionDetails.exception;
      throw new Error(((x && x.description) || r.exceptionDetails.text).split('\n')[0].replace(/^(Uncaught )?Error: /, ''));
    }
    return byValue ? r.result.value : r.result;
  }
  async reload() { await this.send('Page.reload', { ignoreCache: true }, this.session); await sleep(500); }
  async front() { await this.send('Page.bringToFront', {}, this.session).catch(() => {}); }

  /* Hands files of this computer to the page, as if they had been chosen there. */
  async giveFiles(files) {
    const input = await this.eval('__gc.newInput()', { byValue: false });
    if (files.length) await this.send('DOM.setFileInputFiles', { files, objectId: input.objectId }, this.session);
    for (let i = 0; i < 100; i++) {
      if (await this.eval('__gc.inputCount()') === files.length) return;
      await sleep(100);
    }
    throw new Error('Chrome could not read the files of this folder.');
  }
  async catchDownloads(dir) {
    fs.mkdirSync(dir, { recursive: true });
    this.downloads.clear();
    await this.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: dir, eventsEnabled: true });
  }
  async releaseDownloads() { await this.send('Browser.setDownloadBehavior', { behavior: 'default' }).catch(() => {}); }
}
