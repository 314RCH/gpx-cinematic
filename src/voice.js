"use strict";
/* ======================================================================== */
/*  TEXT & VOICE                                                            */
/* ======================================================================== */
/* The narration is written as passages, each tied to a moment of the video.
   fish.audio speaks a passage with the user's own voice; the MP3 it returns
   becomes an ordinary voice comment (see “voice comments” above): same
   timeline, volume, ducking and export. While a passage has its comment, the
   comment holds the placement; before that, the passage does.
   The MP3 goes into the project folder, or into the browser's own storage
   until there is one. Two ways to pay for the speech: the credits of a
   fish.audio plan, by signing in (OAuth, then fish.audio's MCP server, billed
   like its web app), or API credit, with an API key. Key and sign-in stay in
   the browser: never in the project. */
function scriptFromSaved(s){
  const n = x => Number.isFinite(x) ? x : null;
  return { items:(s && Array.isArray(s.items) ? s.items : []).map(p => ({
    id:String(p.id || Math.random().toString(36).slice(2, 8)), text:String(p.text ?? ''),
    file:p.file ? String(p.file) : '', path:p.path ? String(p.path) : '', sig:p.sig ? String(p.sig) : '',
    d:n(p.d), off:n(p.off) ?? 0, lat:n(p.lat), lon:n(p.lon), on:p.on !== false, vol:n(p.vol) ?? 1, after:!!p.after })) };
}
const passageItem = (e, p) => p.file && e.voice ? e.voice.items.find(i => i.name === p.file) || null : null;
function scriptForSave(e){
  return { items:((e.script && e.script.items) || []).filter(p => p.text.trim() || p.file).map(p => {
    const a = passageItem(e, p) || p;
    return { id:p.id, text:p.text, file:p.file, path:p.path, sig:p.sig,
             d:a.d == null ? null : Math.round(a.d*100)/100, off:Math.round((a.off || 0)*1000)/1000,
             lat:a.lat ?? null, lon:a.lon ?? null, on:a.on !== false, vol:a.vol ?? 1, after:!!p.after };
  }) };
}
const mp3Key = (e, p) => `voice:${trackKey(e)}:${p.file}`;
/* Writes the MP3 next to the track's other comments, else in audio/<track>/. */
async function mp3ToProject(e, p, blob){
  const v = e.voice; let dir = null, rel = v.folder;
  if (rel) try { dir = await dirAtPath(projectDir, rel); } catch(err){}
  if (!dir){
    const own = e.gpxName.replace(/\.gpx$/i, '').replace(/[\\/:*?"<>|]/g, '-').replace(/^\.+/, '') || 'track';
    rel = 'audio/' + own;
    dir = await (await projectDir.getDirectoryHandle('audio', { create:true })).getDirectoryHandle(own, { create:true });
    if (!v.folder && !v.saved.length) v.folder = rel;
  }
  const w = await (await dir.getFileHandle(p.file, { create:true })).createWritable();
  await w.write(blob); await w.close();
  p.path = (rel === '.' ? '' : rel + '/') + p.file;
}
/* On saving into a folder: the MP3s that were waiting in the browser go there. */
async function flushPassages(){
  for (const t of tracks) for (const p of (t.script && t.script.items) || []){
    const it = passageItem(t, p);
    if (p.path || !it || !it.file) continue;
    try { await mp3ToProject(t, p, it.file); await idb.del(mp3Key(t, p)); }
    catch(err){ console.warn('voice', p.file, err); toast(tr`“${p.file}” could not be written in the project folder: ${err.message}`, true); }
  }
}
/* On opening a project: the MP3s the voice folder did not already bring. */
async function autoLoadPassages(){
  for (const t of tracks){
    const v = t.voice || (t.voice = voiceFromSaved());
    for (const p of (t.script && t.script.items) || []){
      if (!p.file || passageItem(t, p)) continue;
      let f = null;
      if (projectDir && p.path) try {
        const parts = p.path.split('/'), name = parts.pop();
        f = await (await (await dirAtPath(projectDir, parts.join('/'))).getFileHandle(name)).getFile();
      } catch(err){}
      if (!f){ const b = await idb.get(mp3Key(t, p)); if (b) f = new File([b], p.file, { type:'audio/mpeg' }); }
      if (!f) continue;
      const dur = await audioDuration(f);
      if (!passageItem(t, p)) v.items.push({ name:p.file, file:f, dur, on:p.on, vol:p.vol, d:p.d, off:p.off, lat:p.lat, lon:p.lon });
      v.saved = v.saved.filter(x => x.name !== p.file);
    }
  }
  voiceVer++; renderTrackList(); updatePanelCounts();
  if (tab === 'text') renderTextPanel();
  if (tab === 'music') renderMusicPanel();
}

const TextTab = (() => {
  const API = 'https://api.fish.audio', KEY = 'gpxcine.fishKey', PREFS = 'gpxcine.fish', TOK = 'gpxcine.fishPlan', CLIENT = 'gpxcine.fishClient', PRICE = { 'drama-3':50, 's3-pro':15, 's2.1-pro':15, 's3-pro-free':0 };   // $ per million bytes
  const store = (box, k, v) => { try { v == null ? box.removeItem(k) : box.setItem(k, v); } catch(e){} };
  const read = (box, k) => { try { return box.getItem(k) || ''; } catch(e){ return ''; } };
  let key = read(sessionStorage, KEY) || read(localStorage, KEY), tok = null, voices = null, connecting = false, credit = null, connErr = '';
  /* The voice and model used until another is chosen. After changing them, raise
     std: browsers that kept an earlier choice then take the new ones, once. */
  const DEF = { voiceName:'VOIX DOCUMENTAIRE FR', model:'drama-3', std:1 };
  let pref = { voice:'', voiceName:'', model:DEF.model, speed:1, std:DEF.std };
  try { const p = JSON.parse(localStorage.getItem(PREFS) || '{}'); pref = p.std === DEF.std ? { ...pref, ...p } : { ...pref, speed:p.speed || 1 }; } catch(e){}
  if (!(pref.model in PRICE)) pref.model = DEF.model;
  try { tok = JSON.parse(read(sessionStorage, TOK) || read(localStorage, TOK) || 'null'); } catch(e){}
  let otherId = false, busy = null, abort = null, player = null, playing_ = null;
  const errs = new WeakMap(), links = new Map(), rows = new Map();
  const savePref = () => { store(localStorage, PREFS, JSON.stringify(pref)); refresh(); };
  const linked = () => !!(tok || key);
  const model = () => tok && pref.model === 's3-pro-free' ? 's3-pro' : pref.model;       // the free model is for API keys only
  const speed = () => model() === 's3-pro-free' ? 1 : pref.speed;

  /* ---- fish.audio ---- */
  async function call(path, opt = {}){
    let r;
    try { r = await fetch(API + path, { ...opt, cache:'no-store', headers:{ ...opt.headers, Authorization:'Bearer ' + key } }); }
    catch(e){ if (e.name === 'AbortError') throw e; throw new Error(tr('fish.audio cannot be reached: check your connection')); }
    if (r.ok) return r;
    let m = ''; try { m = (await r.json()).message || ''; } catch(e){}
    const known = { 401:tr('API key refused by fish.audio'), 402:tr('not enough API credit on fish.audio (the credits of the Plus and Pro plans do not pay for the API)'),
                    429:tr('too many requests, try again in a moment'), 503:tr('fish.audio is overloaded, try again in a moment') };
    const err = new Error(known[r.status] || (/reference not found/i.test(m) ? tr('voice not found on fish.audio') : tr`fish.audio error ${r.status}${m ? ': ' + String(m).slice(0, 160) : ''}`));
    err.status = r.status; throw err;
  }

  /* ---- signing in: OAuth in a small window, then MCP calls ---- */
  const fail = (m, status) => Object.assign(new Error(m), { status });
  const net = (url, opt) => fetch(url, { cache:'no-store', credentials:'omit', ...opt })
    .catch(e => { throw e.name === 'AbortError' ? e : new Error(tr('fish.audio cannot be reached: check your connection')); });
  const b64url = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rnd = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
  const redirect = () => location.origin + location.pathname;
  let signing = null;                                             // cancels the sign-in in progress
  function saveTok(j){
    tok = { access:j.access_token, refresh:j.refresh_token || (tok && tok.refresh) || '', until:Date.now() + (j.expires_in || 3600)*1000,
            client:tok ? tok.client : j.client, keep:tok ? tok.keep : j.keep };
    store(tok.keep ? localStorage : sessionStorage, TOK, JSON.stringify(tok));
  }
  async function tokenCall(o){
    const r = await net(API + '/oauth/token', { method:'POST', body:new URLSearchParams({ resource:API + '/mcp', ...o }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token){
      if (j.error === 'invalid_client') store(localStorage, CLIENT, null);
      throw fail(tr('fish.audio refused the sign-in') + (j.error_description ? ': ' + String(j.error_description).slice(0, 160) : ''), 401);
    }
    return j;
  }
  async function signIn(){
    if (signing || connecting || busy) return;
    const w = window.open('', 'gpxcine-fish', 'popup,width=520,height=760');     // now, while the click still counts
    if (!w){ toast(tr('The browser blocked the sign-in window: allow pop-ups for this page.'), true); return; }
    const keep = $('#txRemember').checked, state = 'gpxfish-' + rnd(), verifier = rnd(), bus = new BroadcastChannel('gpxcine.fish');
    let done; const answer = new Promise(res => done = res);
    const timer = setTimeout(() => done({ error:'timeout' }), 5*60e3);
    bus.onmessage = ev => { if (ev.data && ev.data.state === state) done(ev.data); };
    signing = () => done({ error:'cancelled' }); connErr = ''; refresh();
    try {
      let c = {}; try { c = JSON.parse(read(localStorage, CLIENT) || '{}'); } catch(e){}
      if (!c.id || c.redirect !== redirect()){
        const r = await net(API + '/oauth/register', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({
          client_name:'GPX Cinematic', redirect_uris:[redirect()], grant_types:['authorization_code', 'refresh_token'],
          response_types:['code'], token_endpoint_auth_method:'none', scope:'mcp' }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.client_id) throw new Error(tr('fish.audio does not accept this page') + (j.error_description ? ': ' + String(j.error_description).slice(0, 160) : ''));
        c = { id:j.client_id, redirect:redirect() }; store(localStorage, CLIENT, JSON.stringify(c));
      }
      const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      w.location.href = 'https://fish.audio/oauth/authorize?' + new URLSearchParams({ response_type:'code', client_id:c.id, redirect_uri:redirect(),
        scope:'mcp', state, code_challenge:challenge, code_challenge_method:'S256', resource:API + '/mcp' });
      const a = await answer;
      if (a.error || !a.code){
        store(localStorage, CLIENT, null);
        if (a.error === 'cancelled') return;
        throw new Error(a.error === 'timeout' ? tr('the sign-in took too long, try again') : a.error === 'access_denied' ? tr('access was refused in the fish.audio window') : tr('fish.audio sign-in failed: ') + String(a.error).slice(0, 80));
      }
      if (a.iss && a.iss !== API) throw new Error(tr('unexpected answer to the sign-in'));
      const j = await tokenCall({ grant_type:'authorization_code', code:a.code, client_id:c.id, code_verifier:verifier, redirect_uri:redirect() });
      forget(); saveTok({ ...j, client:c.id, keep });
    } catch(e){ connErr = e.message; }
    finally { clearTimeout(timer); bus.close(); signing = null; try { w.close(); } catch(e){} refresh(); }
    if (tok && !connErr) connect();
  }
  let renewing = null;
  async function access(force){
    if (!tok) throw fail(tr('sign in to fish.audio again'), 401);
    if (!force && Date.now() < tok.until - 60e3) return tok.access;
    if (!tok.refresh) throw fail(tr('sign in to fish.audio again'), 401);
    renewing = renewing || tokenCall({ grant_type:'refresh_token', refresh_token:tok.refresh, client_id:tok.client })
      .then(j => { if (tok) saveTok(j); }).finally(() => renewing = null);
    await renewing;
    if (!tok) throw fail(tr('sign in to fish.audio again'), 401);
    return tok.access;
  }
  /* fish.audio's MCP server does not answer web pages: serve.py, the app's local
     server, carries the requests. Without it, tried directly all the same. */
  let relay = null;
  const viaServer = () => relay ? Promise.resolve(true) : fetch('fish/ready', { cache:'no-store' }).then(r => relay = r.status === 204, () => false);
  const why = async r => {                                        // the reason fish.audio gives, if any
    let t = await r.text().catch(() => ''); if (/<html|<!doctype/i.test(t)) return '';
    try { const j = JSON.parse(t), e = j.error && j.error.message || j.error_description || j.message || j.detail || j.error; if (typeof e === 'string') t = e; } catch(e){}
    return t.trim().slice(0, 160);
  };
  let mcp = null, rpcId = 0;                                      // { session, version, tools }
  async function rpc(method, params, signal, retry){
    const id = method.startsWith('notifications/') ? undefined : ++rpcId, version = (mcp && mcp.version) || '2025-06-18';
    const headers = { 'Content-Type':'application/json', Accept:'application/json, text/event-stream', 'MCP-Protocol-Version':version, Authorization:'Bearer ' + await access() };
    if (mcp && mcp.session) headers['Mcp-Session-Id'] = mcp.session;
    const local = await viaServer(), r = await net(local ? 'fish/mcp' : API + '/mcp', { method:'POST', headers, signal, body:JSON.stringify({ jsonrpc:'2.0', id, method, params }) });
    if (r.status === 401 && !retry){ await access(true); return rpc(method, params, signal, true); }     // refused before doing anything
    if (!r.ok){
      if (r.status === 404) mcp = null;
      if (r.status === 403 && !local) throw fail(tr('fish.audio does not answer web pages directly for plans: start the app with “python3 serve.py” (see README)'), 403);
      const reason = await why(r);
      throw fail({ 401:tr('sign in to fish.audio again'), 402:tr('no credits left on your fish.audio plan'), 429:tr('too many requests, try again in a moment') }[r.status] || tr`fish.audio error ${r.status}${reason ? ': ' + reason : ''}`, r.status);
    }
    if (method === 'initialize') mcp = { session:r.headers.get('Mcp-Session-Id'), version:'2025-06-18', tools:{} };
    if (id === undefined) return null;
    let msg = null;
    if (/event-stream/.test(r.headers.get('Content-Type') || '')){
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
      while (!msg){
        const { value, done } = await rd.read(); buf += done ? '\n\n' : value;
        const evs = buf.split(/\r?\n\r?\n/); buf = evs.pop();
        for (const ev of evs){
          const data = ev.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n');
          try { const m = JSON.parse(data); if (m.id === id && ('result' in m || 'error' in m)) msg = m; } catch(e){}
        }
        if (done) break;
      }
      rd.cancel().catch(() => {});
    } else msg = await r.json().catch(() => null);
    if (!msg) throw new Error(tr('no answer from fish.audio'));
    if (msg.error) throw new Error('fish.audio: ' + String(msg.error.message || 'error').slice(0, 200));
    return msg.result;
  }
  async function openMcp(){
    if (mcp && Object.keys(mcp.tools).length) return;
    mcp = null;
    const i = await rpc('initialize', { protocolVersion:'2025-06-18', capabilities:{}, clientInfo:{ name:'GPX Cinematic', version:'1.0' } });
    mcp.version = i.protocolVersion || mcp.version;
    await rpc('notifications/initialized', {});
    let cursor; do {
      const l = await rpc('tools/list', cursor ? { cursor } : {});
      for (const t of l.tools || []) mcp.tools[t.name] = (t.inputSchema && t.inputSchema.properties) || {};
      cursor = l.nextCursor;
    } while (cursor);
  }
  /* Calls a tool; returns { data, text }: its JSON answer if any, and its words. */
  async function tool(name, args, signal){
    await openMcp();
    if (!mcp.tools[name]) throw new Error(tr`fish.audio no longer offers “${name}”`);
    const r = await rpc('tools/call', { name, arguments:args }, signal);
    const text = (r.content || []).map(c => c.text || c.uri || (c.resource && c.resource.uri) || '').join('\n');
    let data = r.structuredContent; if (!data) try { data = JSON.parse(text); } catch(e){}
    if (r.isError) throw new Error('fish.audio: ' + (text || 'error').slice(0, 240));
    return { data:data || {}, text };
  }
  const deep = (o, ok) => {                                       // first value accepted, at any depth
    const q = [['', o]];
    while (q.length){ const [k, v] = q.shift(); if (ok(k, v)) return v; if (v && typeof v === 'object') q.push(...Object.entries(v)); }
    return null;
  };
  const wait = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('', 'AbortError')); }, { once:true });
  });
  async function planVoices(name){                                // your own voices, or the library's by name
    await openMcp();
    const props = mcp.tools.search_voices || {}, args = name ? {} : { self:true };
    if (name){ const k = ['query', 'title', 'q', 'search', 'keyword', 'name'].find(k => props[k]); if (!k) return []; args[k] = name; }
    for (const k of ['page_size', 'limit']) if (props[k]) args[k] = Math.min(props[k].maximum || 50, 100);
    const { data } = await tool('search_voices', args);
    const arr = deep(data, (k, v) => Array.isArray(v) && v.length && v[0] && (v[0].id || v[0]._id || v[0].voice_id)) || [];
    return arr.filter(m => !m.state || m.state === 'trained').map(m => ({ id:String(m.id || m._id || m.voice_id), title:String(m.title || m.name || '') }));
  }
  async function planSpeech(text, signal){
    await openMcp();
    const props = mcp.tools.text_to_speech || {}, args = { text };
    const vk = ['voice_id', 'reference_id', 'voice', 'model_id'].find(k => props[k]);
    if (!vk) throw new Error(tr('fish.audio changed how a voice is chosen: nothing was generated'));       // never another voice
    args[vk] = pref.voice;
    if (props.format) args.format = 'mp3';
    if (props.model) args.model = model();
    if (props.speed && speed() !== 1) args.speed = speed();
    let r = await tool('text_to_speech', args, signal);
    for (const t0 = Date.now(); ; ){
      const found = r.text.match(/https:\/\/[^\s"'<>)\]]+/g) || [];
      const url = deep(r.data, (k, v) => k === 'audio_url' && /^https:/.test(v)) || deep(r.data, (k, v) => k === 'url' && /^https:/.test(v))
               || found.find(u => /\.(mp3|wav|opus|ogg)(\?|$)/i.test(u)) || found[0];
      if (url) return url;
      const id = deep(r.data, (k, v) => k === 'task_id' && typeof v === 'string') || (r.text.match(/task_id\W+([\w-]{6,})/) || [])[1];
      if (!id && !args.task_id) throw new Error(tr('fish.audio returned no audio'));
      if (id) args.task_id = id;
      if (Date.now() - t0 > 6*60e3) throw new Error(tr('fish.audio is taking too long: the audio will be in your fish.audio history'));
      await wait(clamp(+deep(r.data, k => k === 'poll_after_seconds') || 4, 1, 30)*1000, signal);
      r = await tool('get_speech', { task_id:args.task_id }, signal);
    }
  }
  async function planMp3(p, text, signal){
    const url = await planSpeech(text, signal);
    links.set(p, url);                                            // already paid for: reachable even if the page cannot read it
    let r; try { r = await (relay ? fetch('fish/audio', { method:'POST', body:url, signal }) : fetch(url, { credentials:'omit', signal })); } catch(e){ if (e.name === 'AbortError') throw e; }
    if (!r || !r.ok) throw fail(tr('the MP3 is ready, but the page cannot fetch it: open it, save it, then “Import”'), 400);
    return r.blob();
  }
  /* The default voice by its exact name: among your own, else in the library if
     only one has that name. Never another voice in its place. */
  async function defaultVoice(mine){
    const norm = t => String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase(), same = v => norm(v.title) === norm(DEF.voiceName);
    const own = mine.find(same); if (own) return own;
    try {
      const all = (tok ? await planVoices(DEF.voiceName) : await apiVoices('title=' + encodeURIComponent(DEF.voiceName))).filter(same);
      return all.length === 1 ? all[0] : null;
    } catch(e){ if (e.status === 401) throw e; return null; }
  }
  const apiVoices = async q => (((await (await call('/model?page_size=100&' + q)).json()).items) || []).filter(m => m.type === 'tts' && m.state === 'trained').map(m => ({ id:m._id, title:m.title }));
  async function connect(){
    if (!linked() || connecting) return;
    const used = tok ? tok.client : key;
    const now = () => tok ? tok.client : key;
    connecting = true; connErr = ''; refresh();
    try {
      const mine = tok ? await planVoices() : await apiVoices('self=true&sort_by=created_at');
      if (now() !== used) return;
      voices = mine;
      if (!pref.voice){
        const v = await defaultVoice(mine);
        if (now() !== used) return;
        if (!pref.voice && v){ pref.voice = v.id; pref.voiceName = v.title; store(localStorage, PREFS, JSON.stringify(pref)); }
        else if (!pref.voice) toast(tr`Voice “${DEF.voiceName}” not found on fish.audio: choose a voice in the list.`, true);
      }
      readCredit();
    } catch(e){
      if (now() !== used) return;
      connErr = e.message; voices = null;
      if (e.status === 401) forget();
    } finally { connecting = false; refresh(); }
  }
  async function readCredit(){
    if (tok) try {
      const { data } = await tool('get_credit_balance', {});
      const c = deep(data, (k, v) => /remaining|balance|available/i.test(k) && v !== '' && typeof v !== 'object' && typeof v !== 'boolean' && Number.isFinite(+v));
      credit = c == null ? null : +c;
    } catch(e){ credit = null; }
    else try { const c = parseFloat((await (await call('/wallet/self/api-credit')).json()).available_credit); credit = Number.isFinite(c) ? c : null; }
    catch(e){ credit = null; }
    refresh();
  }
  function forget(){
    key = ''; tok = null; mcp = null; voices = null; credit = null;
    for (const k of [KEY, TOK]){ store(sessionStorage, k, null); store(localStorage, k, null); }
  }
  function logout(){
    if (tok) net(API + '/oauth/revoke', { method:'POST', body:new URLSearchParams({ token:tok.refresh || tok.access, client_id:tok.client }) }).catch(() => {});
    forget(); connErr = ''; refresh();
  }

  /* ---- passages ---- */
  const list = e => (e.script || (e.script = scriptFromSaved())).items;
  const words = t => t.replace(/\[[^\]]*\]|<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const estimate = t => words(t).length/14;                       // about 14 characters a second
  const bytes = t => new TextEncoder().encode(t).length;
  const sigOf = p => { let h = 2166136261; for (const c of [p.text.trim(), pref.voice, model(), speed()].join('\n')){ h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const place = (e, p) => passageItem(e, p) || p;
  const startOf = (e, p) => { const a = place(e, p); return a.d == null ? null : clamp(anchorTime(a), 0, TL.total); };
  const durOf = (e, p) => { const it = passageItem(e, p); return it && it.dur > 0 ? it.dur : estimate(p.text); };
  const todo = e => list(e).filter(p => p.text.trim() && (!passageItem(e, p) || p.sig !== sigOf(p)));
  const add = (e, text, t) => { const p = scriptFromSaved({ items:[{ text, ...(t == null ? {} : anchorAt(t)) }] }).items[0]; list(e).push(p); return p; };
  const slug = t => words(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 32).replace(/-+$/, '') || 'passage';
  const changed = () => { voiceVer++; musicRestart(); };

  /* Passages split from one text follow each other: once the real durations are
     known, one that would start over the previous one moves after it. */
  function chain(e){
    const l = list(e).filter(p => p.text.trim() && startOf(e, p) != null).sort((a, b) => startOf(e, a) - startOf(e, b));
    let end = null;
    for (const p of l){
      if (p.after && end != null && startOf(e, p) < end + 0.5 && end + 0.5 < TL.total) Object.assign(place(e, p), anchorAt(end + 0.5));
      end = Math.max(end ?? 0, startOf(e, p) + durOf(e, p));
    }
  }
  async function apiMp3(text, signal){
    const body = { text, reference_id:pref.voice, format:'mp3', mp3_bitrate:192, latency:'normal' };
    if (speed() !== 1) body.prosody = { speed:speed() };
    return (await call('/v1/tts', { method:'POST', headers:{ 'Content-Type':'application/json', model:model() }, body:JSON.stringify(body), signal })).blob();
  }
  async function speak(e, p){
    const text = p.text.trim(), sig = sigOf(p);
    await keep(e, p, tok ? await planMp3(p, text, abort.signal) : await apiMp3(text, abort.signal), sig);
  }
  /* An MP3 becomes the voice comment of its passage, and is stored. */
  async function keep(e, p, blob, sig){
    const name = p.file || `${slug(p.text)}-${p.id}${(/\.(m4a|aac|wav|ogg|opus|flac)$/i.exec(blob.name || '') || ['.mp3'])[0]}`, file = new File([blob], name, { type:blob.type || 'audio/mpeg' });
    const fresh = { name, file, dur:await audioDuration(file) };
    if (!(fresh.dur > 0)) throw new Error(tr('this MP3 cannot be read'));
    if (!list(e).includes(p)) return;                             // deleted meanwhile
    const v = e.voice || (e.voice = voiceFromSaved()), old = passageItem(e, p);
    p.file = name; p.sig = sig; links.delete(p); errs.delete(p);
    if (old) Object.assign(old, fresh, { buf:null, peaks:null, decoding:null, bad:false });
    else v.items.push({ ...fresh, on:p.on, vol:p.vol, d:p.d, off:p.off, lat:p.lat, lon:p.lon });
    let kept = false;
    if (projectDir) try { if (await projectDir.queryPermission({ mode:'readwrite' }) === 'granted'){ await mp3ToProject(e, p, file); kept = true; } }
      catch(err){ console.warn('voice', name, err); }
    if (!kept){ p.path = ''; await idb.set(mp3Key(e, p), new Blob([blob], { type:'audio/mpeg' })); }
    if (e === activeEntry()) chain(e);
    changed(); renderTrackList(); updatePanelCounts();
  }
  async function run(ps){
    const e = activeEntry();
    if (!e || busy || exporting) return;
    if (!linked()){ toast(tr('Sign in to fish.audio first.'), true); return; }
    if (!pref.voice){ toast(tr('Choose your voice first.'), true); return; }
    ps = ps.filter(p => p.text.trim());
    if (!ps.length) return;
    abort = new AbortController(); stopListening();
    busy = ps[0]; refresh();
    // asked now, while the click still counts as a user gesture
    if (projectDir) try { if (await projectDir.queryPermission({ mode:'readwrite' }) !== 'granted') await projectDir.requestPermission({ mode:'readwrite' }); } catch(err){}
    let n = 0;
    for (const p of ps){
      if (abort.signal.aborted) break;
      busy = p; errs.delete(p); links.delete(p); refresh();
      try { await speak(e, p); n++; }
      catch(err){
        if (err.name === 'AbortError') break;
        errs.set(p, err.message); toast(err.message, true);
        if (err.status === 401){ forget(); connErr = err.message; }
        if (err.status !== 400) break;                            // the next ones would fail too
      }
    }
    busy = null; abort = null; refresh();
    if (linked() && n) readCredit();
    if (n) toast(tr`${n} passage(s) spoken ✔` + (projectDir ? '' : tr(' Save the project (💾) to keep the MP3 in its folder.')));
  }

  function stopListening(){ if (player){ player.pause(); URL.revokeObjectURL(player.src); } player = playing_ = null; }
  function listen(e, p){
    const was = playing_; stopListening();
    if (was !== p){
      const it = passageItem(e, p); if (!it) return;
      setPlaying(false);
      player = new Audio(URL.createObjectURL(it.file)); playing_ = p;
      player.volume = clamp(it.vol ?? 1, 0, 1);
      player.onended = () => { stopListening(); refresh(); };
      player.play().catch(() => { stopListening(); refresh(); });
    }
    refresh();
  }

  /* ---- the panel ---- */
  function row(e, p){
    const el = document.createElement('div'); el.className = 'tx';
    el.innerHTML = trh`<textarea placeholder="What you say here…" spellcheck="true"></textarea>
      <div class="ln"><span class="at"></span><span class="st"></span></div>
      <div class="ln">
        <button class="gen"></button><button class="play" title="Listen to this passage alone"></button>
        <button class="here" title="Say it from the current position of the playhead">⤓ Here</button>
        <button class="go" title="Go to this passage in the video">▸ Go</button>
        <button class="brk" title="Insert a short pause at the cursor">[break]</button>
        <button class="split" title="One passage per paragraph, one after the other">¶ Split</button>
        <a class="lnk" target="_blank" rel="noopener noreferrer">Open the MP3 ↗</a>
        <span class="sp"></span>
        <label class="use" title="Unticked: this passage stays here but is not heard in the video"><input type="checkbox"> In the video</label>
        <label class="vol" title="Volume of this passage">Vol <input type="range" min="0" max="200"></label>
        <button class="imp" title="Use an MP3 you already have for this passage: made on the fish.audio site, or recorded">⇪ Import</button>
        <button class="mp3" title="Download the MP3">MP3</button>
        <button class="del" title="Delete this passage">✕</button></div>`;
    const q = s => el.querySelector(s), ta = q('textarea');
    ta.value = p.text;
    ta.oninput = () => { p.text = ta.value; errs.delete(p); refresh(); };
    q('.gen').onclick = () => run([p]);
    q('.play').onclick = () => listen(e, p);
    q('.here').onclick = () => { Object.assign(place(e, p), anchorAt(curT)); p.after = false; changed(); render(); };
    q('.go').onclick = () => { setPlaying(false); curT = startOf(e, p); renderPreview(); };
    q('.brk').onclick = () => { ta.setRangeText(' [break] ', ta.selectionStart, ta.selectionEnd, 'end'); p.text = ta.value; ta.focus(); refresh(); };
    q('.split').onclick = () => {
      const parts = p.text.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean); if (parts.length < 2) return;
      let t = startOf(e, p); p.text = parts[0];
      parts.slice(1).forEach((s, i) => { if (t != null) t += estimate(parts[i]) + 0.5; add(e, s, t).after = true; });
      render();
    };
    q('.use input').onchange = ev => { place(e, p).on = ev.target.checked; changed(); refresh(); };
    q('.vol input').oninput = ev => { place(e, p).vol = ev.target.value/100; };
    q('.vol input').onchange = changed;
    q('.imp').onclick = () => {
      const f = document.createElement('input'); f.type = 'file'; f.accept = 'audio/*,.mp3,.m4a,.wav';
      f.onchange = async () => {
        if (!f.files[0]) return;
        try { await keep(e, p, f.files[0], sigOf(p)); } catch(err){ errs.set(p, err.message); }
        refresh();
      };
      f.click();
    };
    q('.mp3').onclick = () => { const it = passageItem(e, p); if (it) download(it.file, it.name); };
    q('.del').onclick = ev => {
      const b = ev.currentTarget;
      if (p.text.trim() && !b.classList.contains('sure')){
        b.classList.add('sure'); b.textContent = tr('Delete?');
        setTimeout(() => { b.classList.remove('sure'); b.textContent = '✕'; }, 3000); return;
      }
      if (playing_ === p) stopListening();
      const it = passageItem(e, p); if (it) e.voice.items.splice(e.voice.items.indexOf(it), 1);
      if (p.file && !p.path) idb.del(mp3Key(e, p));
      list(e).splice(list(e).indexOf(p), 1); changed(); renderTrackList(); updatePanelCounts(); render();
    };
    rows.set(p, () => {
      const it = passageItem(e, p), t = startOf(e, p), dur = durOf(e, p), text = p.text.trim(), st = q('.st');
      el.classList.toggle('busy', busy === p);
      q('.at').textContent = (t == null ? tr('not placed') : `▶ ${mmss(t)} · km ${fmt(U.dist(place(e, p).d).v, 1)}`) + (text ? ` · ${it ? '' : '≈ '}${fmtS(dur)}` : '');
      const next = t == null ? null : list(e).filter(x => x !== p && x.text.trim()).map(x => startOf(e, x)).filter(x => x != null && x > t).sort((a, b) => a - b)[0];
      const say = (c, s) => { st.className = 'st ' + c; st.textContent = s; };
      if (busy === p) say('warn', tr('fish.audio is speaking…'));
      else if (errs.has(p)) say('err', '⚠ ' + errs.get(p));
      else if (!text) say('', '');
      else if (p.file && !it) say('warn', tr('MP3 not found: generate it again'));
      else if (it && p.sig !== sigOf(p)) say('warn', tr('text or voice changed since the MP3'));
      else if (text && t != null && next != null && next < t + dur) say('warn', tr`overlaps the next one by ${fmtS(t + dur - next)}`);
      else if (text && t != null && t + dur > TL.total + 0.05) say('warn', tr('cut by the end of the video'));
      else if (it && t == null) say('warn', tr('MP3 ready, but not in the video: click ⤓ Here'));
      else say(it ? 'ok' : '', it ? tr('✓ MP3 ready') : tr('no MP3 yet'));
      q('.gen').textContent = it ? tr('↻ Again') : tr('🎙 Generate'); q('.gen').disabled = !!busy || !text;
      q('.play').textContent = playing_ === p ? tr('⏹ Stop') : tr('▶ Listen'); q('.play').disabled = !it;
      q('.use').hidden = q('.vol').hidden = !it; if (it){ q('.use input').checked = it.on !== false; q('.vol input').value = Math.round((it.vol ?? 1)*100); el.classList.toggle('off', it.on === false); }
      q('.imp').disabled = !!busy; q('.lnk').hidden = !links.has(p); if (links.has(p)) q('.lnk').href = links.get(p);
      q('.go').disabled = t == null; q('.mp3').hidden = !it;
      q('.split').hidden = !/\S[^\S\n]*\n\s*\n\s*\S/.test(p.text); q('.split').disabled = !!busy;
      q('.del').disabled = busy === p;
    });
    return el;
  }
  function refresh(){
    if (tab !== 'text') return;
    const on = linked() && !!voices, e = activeEntry(), st = $('#txStatus');
    $('#txPlanLn').hidden = !!tok || !!signing; $('#txKeyBox').hidden = linked() || !!signing; $('#txLoginOpt').hidden = !!tok || !!signing;
    $('#txCancel').hidden = !signing; $('#txPlan').disabled = connecting || !!busy;
    st.className = connErr ? 'err' : on ? 'ok' : '';
    st.textContent = signing ? tr('Sign in and accept in the fish.audio window…') : connecting ? tr('Connecting to fish.audio…') : connErr ? '⚠ ' + connErr
      : on ? tr('Connected to fish.audio') + (tok ? tr(' with your plan') + (credit == null ? '' : tr` · ${fmt(credit)} credits left`) : tr(' with an API key') + (credit == null ? '' : tr` · API credit $${fmt(credit, 2)}`)) : tr('Not connected to fish.audio.');
    $('#txConnect').disabled = connecting || !!busy; $('#txRefresh').hidden = $('#txLogout').hidden = !linked();
    $('#txRefresh').disabled = $('#txLogout').disabled = connecting || !!busy;
    // voices
    const sel = $('#txVoice'), opts = (voices || []).map(v => [v.id, v.title || v.id]);
    if (pref.voice && !opts.some(o => o[0] === pref.voice)) opts.push([pref.voice, pref.voiceName || tr`Voice ${pref.voice.slice(0, 8)}…`]);
    if (!pref.voice) opts.unshift(['', voices && !voices.length ? tr('No voice of your own on this account') : tr('Choose a voice…')]);
    opts.push(['*', tr('Other voice (ID)…')]);
    const sig = JSON.stringify(opts);
    if (sel._sig !== sig){ sel._sig = sig; sel.replaceChildren(...opts.map(([v, t]) => new Option(t, v))); }
    sel.value = otherId ? '*' : pref.voice; $('#txVoiceId').hidden = !otherId;
    $('#txModel').querySelector('[value="s3-pro-free"]').hidden = !!tok; $('#txModel').value = model();
    $('#txSpeed').value = speed(); $('#txSpeed').disabled = model() === 's3-pro-free'; $('#txSpeedV').textContent = fmt(speed(), 2) + '×';
    sel.disabled = $('#txVoiceId').disabled = $('#txModel').disabled = !!busy; if (busy) $('#txSpeed').disabled = true;
    // passages
    for (const f of rows.values()) f();
    const left = e ? todo(e) : [], b = left.reduce((s, p) => s + bytes(p.text.trim()), 0), cost = b*PRICE[model()]/1e6;
    $('#txAll').hidden = !!busy; $('#txStop').hidden = !busy;
    $('#txAll').disabled = !left.length; $('#txAll').textContent = left.length ? tr`🎙 Generate all (${left.length})` : tr('🎙 Generate all');
    $('#txInfo').textContent = !e || !list(e).length ? tr('Nothing is sent to fish.audio until you click Generate.')
      : left.length ? tr`${left.length} passage(s) to generate · ${tok ? tr`about ${fmt(b)} credits of your plan` : cost ? tr('about $') + (cost < 0.01 ? tr('0.01 or less') : fmt(cost, 2)) : tr('free model')}. Only the text is sent.`
      : tr('Every passage has its MP3. The level of the music under the voice is in 🎵 Soundtrack.');
  }
  function render(){
    const e = activeEntry(), box = $('#txList'), top = box.scrollTop;
    rows.clear(); box.replaceChildren();
    if (e){
      const at = new Map(list(e).map(p => [p, startOf(e, p) ?? Infinity]));
      list(e).sort((a, b) => at.get(a) === at.get(b) ? 0 : at.get(a) - at.get(b));
      list(e).forEach(p => box.appendChild(row(e, p)));
      if (!list(e).length){
        const h = document.createElement('p'); h.className = 'hint';
        h.textContent = tr('Put the playhead where you want to speak, then add a passage. You can also paste a whole text and split it by paragraph. Cues such as [break], [long-break] or [whispering] are acted, not read.');
        box.appendChild(h);
      }
    }
    box.scrollTop = top;
    renderVoiceList(); if (e && e.voice && e.voice.items.some(i => !list(e).some(p => p.file === i.name))) $('#txRec').open = true;
    if (linked() && !voices && !connecting && !connErr) connect(); else refresh();
  }
  function init(){
    const login = () => {
      const k = $('#txKey').value.trim();
      if (!/^[\x21-\x7e]{8,}$/.test(k)){ toast(tr('Paste your fish.audio API key first.'), true); return; }
      $('#txKey').value = ''; forget(); key = k;
      store($('#txRemember').checked ? localStorage : sessionStorage, KEY, k); connect();
    };
    $('#txConnect').onclick = login;
    $('#txKey').onkeydown = ev => { if (ev.key === 'Enter') login(); };
    $('#txRefresh').onclick = () => { connErr = ''; connect(); };
    // online, the browser's storage is shared with the other sites of the same address
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)){ const c = $('#txRemember'); c.checked = false; c.disabled = true; c.parentElement.title = tr('Only when the app runs on your own computer (python3 serve.py).'); }
    $('#txLogout').onclick = logout;
    $('#txPlan').onclick = signIn;
    $('#txCancel').onclick = () => { if (signing) signing(); };
    $('#txVoice').onchange = ev => {
      const v = ev.target.value; otherId = v === '*';
      if (otherId){ refresh(); $('#txVoiceId').focus(); return; }
      pref.voice = v; pref.voiceName = ev.target.selectedOptions[0].text; savePref();
    };
    $('#txVoiceId').onchange = ev => {
      const m = ev.target.value.match(/[0-9a-f]{32}/i); if (!m){ toast(tr('This is not a fish.audio voice ID (32 characters).'), true); return; }
      pref.voice = m[0].toLowerCase(); pref.voiceName = ''; otherId = false; ev.target.value = ''; savePref();
    };
    $('#txModel').onchange = ev => { pref.model = ev.target.value; savePref(); };
    $('#txSpeed').oninput = ev => { pref.speed = +ev.target.value; savePref(); };
    $('#txAdd').onclick = () => {
      const e = activeEntry(); if (!e) return;
      setPlaying(false); const p = add(e, '', curT); render();
      const el = $('#txList').children[list(e).indexOf(p)]; el.scrollIntoView({ block:'nearest' }); el.querySelector('textarea').focus();
    };
    $('#txAll').onclick = () => { const e = activeEntry(); if (e) run(todo(e)); };
    $('#txStop').onclick = () => { if (abort) abort.abort(); };
  }
  return { init, render, leave(){ stopListening(); } };
})();
const renderTextPanel = TextTab.render;
