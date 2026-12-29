"use strict";
/* ---------------------------------------------------------------------------
   Remembered media folders.
   A .json file can't contain a path (the browser never provides
   them). Where possible (Chrome, Edge), the chosen folder is therefore
   remembered by the browser itself (IndexedDB), tied to the track by a
   fingerprint of its GPX: when the project is reopened, one click is
   enough to reload everything. With a root folder, a single permission
   covers all tracks. Elsewhere, we fall back to the standard folder picker.
--------------------------------------------------------------------------- */
const HAS_FSA = 'showDirectoryPicker' in window;
const idb = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('gpxcine', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('dirs');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = (mode, fn) => open().then(db => new Promise(res => {
    const tx = db.transaction('dirs', mode), q = fn(tx.objectStore('dirs'));
    tx.oncomplete = () => res(q && q.result); tx.onerror = () => res(null);
  })).catch(() => null);
  return { keys:() => run('readonly', s => s.getAllKeys()), get:k => run('readonly', s => s.get(k)), set:(k,v) => run('readwrite', s => s.put(v, k)), del:k => run('readwrite', s => s.delete(k)) };
})();
function trackKey(e){
  if (!e.key){
    let h = 2166136261;                                   // FNV-1a over the GPX content
    for (let i = 0; i < e.gpxText.length; i++){ h ^= e.gpxText.charCodeAt(i); h = Math.imul(h, 16777619); }
    e.key = e.gpxName + '|' + (h >>> 0).toString(36);
  }
  return e.key;
}
const rememberDir = (e, rec) => HAS_FSA ? idb.set(trackKey(e), rec) : null;
const forgetDir = e => HAS_FSA ? idb.del(trackKey(e)) : null;

async function filesFromHandle(dir){
  const out = [];
  for await (const [name, h] of dir.entries()){
    if (name.startsWith('.')) continue;
    if (h.kind === 'file'){ if (MEDIA_RE.test(name)) out.push(await h.getFile()); }
    else out.push(...await filesFromHandle(h));
  }
  return out;
}

/* A folder belongs to a track if it bears its name (20260816 ↔ 20260816.gpx)
   or its YYYYMMDD date. No fuzzy matching: better to load nothing
   than load photos from another day. */
const plainName = s => String(s || '').replace(/\.[^.\/]+$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const dateKey = s => { const m = String(s || '').match(/(20\d\d)[-_.]?(\d\d)[-_.]?(\d\d)/); return m ? m[1]+m[2]+m[3] : null; };
function trackMatchesName(t, name){
  const b = plainName(name);
  if (b && b === plainName(t.gpxName)) return true;
  const dk = dateKey(name);
  return !!dk && (dk === dateKey(t.gpxName) || dk === dateKey(t.title));
}

/* ---------------------------------------------------------------------------
   Project = folder.
   “Open” asks for the project folder: that choice grants access to all its
   contents, which lets us find the .gpxcine.json file on our own (the most
   recent one) and then each track's photo/video folders — the one noted in
   the project (relative path), otherwise the subfolder bearing the GPX's
   name or date. “Save” writes directly into this folder.
   Without this capability (Safari, Firefox): open a .json file, save by
   download, and media folders have to be chosen again.
--------------------------------------------------------------------------- */
let projectDir = null, projectFileHandle = null, projectFilePath = '';

async function findFiles(dir, re, depth, path = []){
  const out = [];
  for await (const [name, h] of dir.entries()){
    if (name.startsWith('.')) continue;
    if (h.kind === 'file'){ if (re.test(name)) out.push({ h, path:[...path, name] }); }
    else if (depth > 0) out.push(...await findFiles(h, re, depth-1, [...path, name]));
  }
  return out;
}
async function listDirs(dir, depth, path = []){
  const out = [];
  for await (const [name, h] of dir.entries()){
    if (name.startsWith('.') || h.kind !== 'directory') continue;
    out.push({ h, path:[...path, name] });
    if (depth > 0) out.push(...await listDirs(h, depth-1, [...path, name]));
  }
  return out;
}
async function dirAtPath(root, rel){
  let d = root;
  for (const part of String(rel).split('/').filter(p => p && p !== '.')) d = await d.getDirectoryHandle(part);
  return d;
}
function updateProjectInfo(){
  const el = $('#projectInfo');
  if (projectDir){
    el.textContent = `📁 ${projectDir.name}` + (projectFilePath ? ` › ${projectFilePath}` : tr(' · not saved yet'));
    el.title = el.textContent;
  } else el.textContent = tracks.length ? tr('Unsaved project') : tr('No project open');
  updateReopen();
}

/* Replaces an entry's track with a new version of the GPX without losing the
   work done on it: waypoints re-placed from their position (start and
   finish follow the ends), titles and settings kept; subtitle and
   duration recomputed only if they were still at their default value. */
function refreshTrackFromGpx(e, text){
  const g = parseGPX(text), tk = buildTrack(g.points), old = e.track;
  const wasDefaultSub = isDefaultSubtitle(e.subtitle, old), defDur = defaultDur(old);
  e.gpxText = text; e.g = g; e.track = tk; e.key = null;
  for (const w of e.waypoints){
    if (w.kind === 'start' || w.kind === 'end'){
      const d = w.kind === 'start' ? 0 : tk.total, s = stateAt(tk, d);
      w.d = d; w.lat = s.lat; w.lon = s.lon;
    } else {
      const s = snapToTrack(w.lon, w.lat, tk);
      w.d = s.d;
      if (!s.far){ w.lat = s.lat; w.lon = s.lon; }        // a distant waypoint keeps its position
    }
  }
  e.waypoints.sort((a, b) => a.d - b.d);
  for (const r of e.roads || []){                         // road starts re-placed from their position
    if (r.d < 1){ r.d = 0; continue; }
    const s = snapToTrack(r.lon, r.lat, tk); r.d = s.d;
  }
  if (e.roads) e.roads.sort((a, b) => a.d - b.d);
  for (const n of e.notes || []){ const s = snapToTrack(n.lon, n.lat, tk); n.d = s.d; }
  if (e.notes) e.notes.sort((a, b) => a.d - b.d);
  for (const it of (e.voice && e.voice.items) || []) if (it.d != null && Number.isFinite(it.lat)) it.d = snapToTrack(it.lon, it.lat, tk).d;
  for (const p of (e.script && e.script.items) || []) if (p.d != null && Number.isFinite(p.lat)) p.d = snapToTrack(p.lon, p.lat, tk).d;
  voiceVer++;
  if (wasDefaultSub) e.subtitle = defaultSubtitle(tk);
  if (+e.dur === defDur) e.dur = defaultDur(tk);
}
/* GPX files in the project folder: they take precedence over the embedded copy. */
async function syncGpxFromDir(dir){
  const found = new Map();
  for (const g of await findFiles(dir, /\.gpx$/i, 2)){
    const f = await g.h.getFile(), k = f.name.toLowerCase();
    if (!found.has(k) || found.get(k).lastModified < f.lastModified) found.set(k, f);   // the most recent
  }
  const updated = [], added = [], failed = [];
  for (const t of tracks){
    const f = found.get(t.gpxName.toLowerCase());
    if (!f) continue;
    found.delete(t.gpxName.toLowerCase());
    const text = await f.text();
    if (text === t.gpxText) continue;
    try { refreshTrackFromGpx(t, text); updated.push(t); } catch(err){ failed.push(`${f.name}: ${err.message}`); }
  }
  const out = new Set(Keep.removedNames());
  for (const f of found.values()){
    if (out.has(f.name.toLowerCase())) continue;             // removed from the project by the user
    try { tracks.push(buildEntry(await f.text(), f.name)); added.push(f.name); } catch(err){ failed.push(`${f.name}: ${err.message}`); }
  }
  if ((updated.length || added.length) && activeEntry()) activate(activeId);    // recompute everything
  else if (added.length && tracks.length) activate(tracks[0].id);
  renderTrackList();
  return { updated, added, failed };
}

/* Reloads the media of every track that has none yet. */
async function autoLoadMedia(){
  if (!projectDir) return { tracks:0, files:0 };
  const dirs = (await listDirs(projectDir, 3)).filter(d => d.path[0] !== OTHERS);        // these belong to someone else
  let n = 0, files = 0;
  for (const t of tracks){
    if (t.media.length) continue;
    let h = null, rel = '';
    if (t.mediaFolder && t.mediaFolder !== '.'){
      try { h = await dirAtPath(projectDir, t.mediaFolder); rel = t.mediaFolder; } catch(e){}
    }
    let fs = null;
    if (!h){                               // a folder with the track's name that holds photos/videos (not its music)
      for (const c of dirs.filter(d => trackMatchesName(t, d.h.name))){
        const got = await filesFromHandle(c.h);
        if (got.length){ h = c.h; rel = c.path.join('/'); fs = got; break; }
      }
    }
    if (!h && HAS_FSA){                    // folder chosen outside the project, if access is already granted
      const rec = await idb.get(trackKey(t));
      if (rec && rec.handle && await rec.handle.queryPermission({ mode:'read' }) === 'granted'){ h = rec.handle; rel = t.mediaFolder || h.name; }
    }
    if (!h) continue;
    $('#projectInfo').textContent = tr`Loading media for “${t.title || t.gpxName}”…`;
    fs = fs || await filesFromHandle(h);
    if (!fs.length) continue;
    await loadPhotos(fs, t, true);
    t.mediaDir = h; t.mediaFolder = rel;
    n++; files += fs.length;
  }
  updateProjectInfo(); updatePhotoInfo(); renderPhotoStrip(); renderTrackList();
  return { tracks:n, files };
}

async function openProjectDir(dir){
  extrasHold = true;                                   // each track's own folder first
  try { await readProjectDir(dir); } finally { extrasHold = false; Keep.done(); loadExtras(); }
}
async function readProjectDir(dir){
  reopenCard();
  $('#projectInfo').textContent = tr`Reading “${dir.name}”…`;
  const projs = await findFiles(dir, /\.gpxcine\.json$/i, 2);
  let draft = null;
  if (projs.length){
    for (const p of projs) p.file = await p.h.getFile();
    projs.sort((a, b) => b.file.lastModified - a.file.lastModified);   // the most recent
    let data;
    try { data = JSON.parse(await projs[0].file.text()); }
    catch(e){ toast(tr('Unreadable project: ') + e.message, true); updateProjectInfo(); return; }
    const path = projs[0].path.join('/');
    draft = await Keep.draftFor(dir, path, data.savedAt || null);
    openProject(draft || data, true);
    projectDir = dir; projectFileHandle = projs[0].h; projectFilePath = path;
    Keep.opened(data.savedAt || null, projs[0].file.lastModified);
  } else {
    // no project here yet: load the folder's GPX files
    const gpx = await findFiles(dir, /\.gpx$/i, 2);
    if (!gpx.length){ toast(tr('This folder contains neither a project (.gpxcine.json) nor a GPX track.'), true); updateProjectInfo(); return; }
    draft = await Keep.draftFor(dir, '', null);              // worked on, never saved
    if (draft) openProject(draft, true);
    else {
      tracks.forEach(t => releaseMedia(t.media)); tracks = []; Keep.removed = []; clearActive();
      await loadFiles(await Promise.all(gpx.map(g => g.h.getFile())), dir.name);
    }
    projectDir = dir; projectFileHandle = null; projectFilePath = '';
    Keep.opened(null, null);
  }
  projectBase = dir.name;
  rememberProjectDir(dir);
  const sync = projs.length || draft ? await syncGpxFromDir(dir) : { updated:[], added:[], failed:[] };
  const r = await autoLoadMedia();
  const allDirs = await listDirs(dir, 3);
  const nm = await autoLoadMusic(allDirs), nvo = await autoLoadVoice(allDirs);
  await autoLoadPassages();
  Keep.loaded();
  const quiet = tracks.reduce((n, t) => n + (t.music && t.music.items.length ? t.music.saved.length : 0) + (t.voice && t.voice.items.length ? t.voice.saved.length : 0), 0);
  const missing = tracks.filter(t => t.expectedMedia && !t.media.length).length;
  toast(tr`Project “${dir.name}” opened · ${tracks.length} track(s)` +
        (sync.updated.length ? tr` · GPX updated: ${sync.updated.map(t => t.gpxName).join(', ')}` : '') +
        (sync.added.length ? tr` · new GPX: ${sync.added.join(', ')}` : '') +
        (r.files ? tr` · ${r.files} photo(s)/video(s) reloaded for ${r.tracks} track(s)` : '') +
        (nm ? tr` · music for ${nm} track(s)` : '') +
        (nvo ? tr` · voice comments for ${nvo} track(s)` : '') +
        (missing ? tr` · ⚠ folder not found for ${missing} track(s)` : '') +
        (quiet ? tr` · ⚠ ${quiet} sound file(s) missing, their settings are kept (see 🎵 Soundtrack)` : '') +
        (sync.failed.length ? tr` · unreadable GPX: ${sync.failed[0]}` : ''), !!(missing || quiet || sync.failed.length));
  if (sync.updated.length || sync.added.length) $('#projectInfo').textContent += tr(' · modified, remember to save');
}
/* Last project folder: a browser cannot target a path
   (“/Users/…/replay”) by itself, but it keeps the handle of the folder
   it opened. The picker then opens inside it, the folder is reopened on page
   load (autoReopen), and the ↻ button does it by hand. */
const LAST_PROJECT = '__lastProject';
async function rememberProjectDir(dir){ if (HAS_FSA){ await idb.set(LAST_PROJECT, dir); updateReopen(); } }
async function updateReopen(){
  const b = $('#reopenProject'); if (!b || !HAS_FSA) return;
  const h = await idb.get(LAST_PROJECT);
  const same = h && projectDir && await h.isSameEntry(projectDir).catch(() => false);
  b.style.display = h && !same ? 'block' : 'none';
  if (h) b.textContent = tr`↻ Reopen “${h.name}”`;
}
/* Reading is enough to open a project: 💾 Save asks for the right to write. */
async function dirAllowed(h, ask){
  const ok = async (f, mode) => await h[f]({ mode }).catch(() => 'denied') === 'granted';
  return await ok('queryPermission', 'readwrite') || await ok('queryPermission', 'read') ||
         !!ask && (await ok('requestPermission', 'readwrite') || await ok('queryPermission', 'read') || await ok('requestPermission', 'read'));
}
/* In the middle of the empty preview: what to do to get the project back. */
function reopenCard(name, refused){
  let c = $('#reopenCard');
  if (!name){ if (c) c.remove(); return; }
  if (!c){ c = document.createElement('div'); c.id = 'reopenCard'; $('#welcome').append(c); }
  c.innerHTML = '<b></b><span></span>';
  c.firstChild.textContent = refused ? tr`“${name}” is not open` : tr`↻ Click to reopen “${name}”`;
  c.lastChild.textContent = refused ? tr('Chrome did not give access to this folder. Click 📂 Open and choose it again.')
                                    : tr('If Chrome asks, choose “Allow on every visit”: the project will then open by itself.');
}
async function reopenLastProject(){
  if (exporting) return;
  const h = await idb.get(LAST_PROJECT);
  if (!h) return openProjectFlow();
  try {
    if (!await dirAllowed(h, true)){
      reopenCard(h.name, true); updateProjectInfo();
      toast(tr`Chrome did not give access to “${h.name}”: click 📂 Open and choose this folder again.`, true); return;
    }
    reopenCard();
    await openFolder(h);
  } catch(e){
    console.error('reopen', e); updateProjectInfo();
    toast(e.name === 'NotFoundError' ? tr`“${h.name}” not found (moved or renamed?): use 📂 Open.` : tr`“${h.name}” could not be reopened (${e.message || e.name}): use 📂 Open.`, true);
  }
}
/* On page load, reopens the last project. If Chrome kept the access (“Allow on
   every visit”) nothing is asked. Otherwise it only accepts to ask after a user
   gesture: the first click, on a tab or outside the controls, triggers its
   confirmation.
   The connector's window (window.__gcBuild) opens its own project. */
async function autoReopen(){
  if (!HAS_FSA || window.__gcBuild !== undefined) return;
  const h = await idb.get(LAST_PROJECT);
  if (!h) return;
  const allowed = await dirAllowed(h);
  const idle = () => !tracks.length && !projectDir && !exporting;    // nothing opened in the meantime
  if (!idle()) return;
  if (allowed) return reopenLastProject();
  const b = $('#reopenProject');
  b.classList.add('pri');
  $('#projectInfo').textContent = tr`Click anywhere to reopen “${h.name}”`;
  reopenCard(h.name);
  const onClick = e => {
    const own = e.target.closest('button, input, select, textarea, label, summary, a'), tb = own && own.closest('.tab');
    if (own && own !== b && !tb && idle()) return;      // that control does its own job; the tabs have nothing to show yet
    document.removeEventListener('click', onClick, true);
    b.classList.remove('pri');
    if (!idle()){ reopenCard(); return; }
    if (tb){ e.preventDefault(); e.stopPropagation(); }
    if (own !== b){ updateProjectInfo(); reopenLastProject(); }
  };
  document.addEventListener('click', onClick, true);
}
/* Chrome only opens a folder picker or asks for access right after a click:
   a shortcut it uses itself, such as ⌘S, does not count. When the click is
   missing, says which button to click, and highlights it. */
function needsClick(sel, what){
  if (!navigator.userActivation || navigator.userActivation.isActive) return false;
  const b = $(sel); b.classList.add('pri');
  b.addEventListener('click', () => b.classList.remove('pri'), { once:true });
  toast(what, true); return true;
}
let openPlain = false;                                 // the remembered folder made the picker fail
let openRead = false;                                  // write access was not given: ask to read only, 💾 Save asks again
/* Opens a project folder, showing what is going on and why it stops. */
async function openFolder(dir){
  if (exporting || !await Keep.mayReplace()) return;
  toast(tr`Opening “${dir.name}”…`);
  const tick = setInterval(() => {
    const now = $('#projectInfo').textContent;
    toast(/…$/.test(now) ? now : tr`Opening “${dir.name}”…`);
  }, 2000);
  try { await openProjectDir(dir); openRead = openPlain = false; }
  catch(e){
    console.error('open', e);
    updateProjectInfo();
    toast(tr`“${dir.name}” could not be opened: ${e.message || e.name}`, true);
  } finally { clearInterval(tick); }
}
async function openProjectFlow(){
  if (exporting) return;
  if (!HAS_FSA){ $('#projectFile').click(); return; }
  const last = openPlain ? null : await idb.get(LAST_PROJECT);
  let dir;
  const mode = openRead ? 'read' : 'readwrite';
  const cancelled = () => { openRead = true; toast(tr('No folder opened: the choice or the access was cancelled. Click 📂 Open to try again, or drop the folder onto the page.'), true); };
  try { dir = await showDirectoryPicker({ id:'gpxcine-project', mode, ...(last ? { startIn:last } : {}) }); }
  catch(e){
    console.warn('open', e);
    if (e.name === 'AbortError') return cancelled();
    // remembered folder is gone: retry without a starting point
    openPlain = true;
    if (needsClick('#openProject', tr('The folder could not be opened. Click 📂 Open again.'))) return;
    try { dir = await showDirectoryPicker({ id:'gpxcine-project', mode }); }
    catch(e2){ if (e2.name === 'AbortError') cancelled(); else toast(tr('Folder not accessible: ') + e2.message, true); return; }
  }
  await openFolder(dir);
}

/* Media folder paths, relative to the project folder. */
async function refreshMediaPaths(){
  if (!projectDir) return;
  for (const t of tracks){
    if (!t.mediaDir) continue;
    const rel = await projectDir.resolve(t.mediaDir);
    t.mediaFolder = rel ? (rel.join('/') || '.') : t.mediaDir.name;
  }
}
let saving = null;                                     // one save at a time
function saveProjectFlow(){ return saving = saving || saveNow().finally(() => { saving = null; }); }
async function saveNow(){
  if (!tracks.length){ toast(tr('Load a GPX track first.'), true); return; }
  if (!HAS_FSA){
    const data = buildProjectData();
    download(new Blob([JSON.stringify(data, null, 1)], {type:'application/json'}), `${projectSlug()}.gpxcine.json`);
    await Keep.saved(data, null); toast(tr('Project downloaded ✔')); return;
  }
  const ask = tr('Chrome needs a click to give access to the folder: click 💾 Save.');
  if (!projectDir){
    if (needsClick('#saveProject', ask)) return;
    let dir;
    try { dir = await showDirectoryPicker({ id:'gpxcine-project', mode:'readwrite' }); }
    catch(e){ if (e.name !== 'AbortError') toast(tr('Folder not accessible: ') + e.message, true); return; }
    projectDir = dir; projectBase = projectDir.name; projectFileHandle = null;
    rememberProjectDir(projectDir);
  }
  try {
    let perm = await projectDir.queryPermission({ mode:'readwrite' });
    if (perm !== 'granted' && needsClick('#saveProject', ask)) return;
    if (perm !== 'granted') perm = await projectDir.requestPermission({ mode:'readwrite' });
    if (perm !== 'granted'){ Keep.failed(new Error(tr('write access to the project folder was denied'))); return; }
    await refreshMediaPaths();
    await flushPassages();
    const path = projectFileHandle ? projectFilePath : `${projectSlug()}.gpxcine.json`;
    if (!await Keep.mayWrite(path)){ toast(tr('Not saved.'), true); return; }
    const handle = projectFileHandle || await projectDir.getFileHandle(path, { create:true });
    const data = buildProjectData(), w = await handle.createWritable();
    try { await w.write(JSON.stringify(data, null, 1)); await w.close(); }
    catch(e){ if (w.abort) await w.abort().catch(() => {}); throw e; }     // the previous file is still intact
    projectFileHandle = handle; projectFilePath = path;
    await Keep.saved(data, (await handle.getFile()).lastModified);
  } catch(e){
    console.error('save', e); Keep.failed(e);
    if (Keep.off) throw e;                               // the connector reports it itself
    return;
  }
  updateProjectInfo();
  toast(tr`Project saved ✔ ${projectDir.name}/${projectFilePath}`);
}
/* Media for a single track. */
async function pickTrackFolder(){
  const e = activeEntry();
  if (!e){ toast(tr('Select a track first.'), true); return; }
  if (!HAS_FSA){ $('#photoDirInput').click(); return; }
  let dir;
  try { dir = await showDirectoryPicker({ id:'gpxcine-media', mode:'read', startIn: projectDir || 'pictures' }); }
  catch(err){ if (err.name !== 'AbortError') toast(tr('Folder not accessible: ') + err.message, true); return; }
  await loadPhotos(await filesFromHandle(dir), e);
  e.mediaDir = dir; e.mediaFolder = dir.name;
  if (projectDir && !(await projectDir.resolve(dir))){
    await rememberDir(e, { handle:dir, mode:'dir' });
    toast(tr`“${dir.name}” is not inside the project folder: it will be reloaded automatically as long as the browser keeps the permission. To be safe, move it into “${projectDir.name}”.`, true);
  }
}

/* A file's remembered settings (hand-placed position, video choice,
   pass). Exact key first, then the same name and size (a copied file has another
   date; photos of others only go this far); if the file was edited (different size or
   date), they are found by its name, in the project then in the browser —
   where all tracks are mixed, so only for a picture shot at the same second. */
function metaFor(memo, owner, key, p){
  const name = p.name, shot = shotOf(p);
  const saved = owner.savedMedia || [];
  const exact = memo[key] || saved.find(m => m.key === key)
    || saved.find(m => !m.extra === !p.extra && sizeKey(m.key) === sizeKey(key) && sameShot(m.shot, shot));
  if (exact || p.extra) return exact || null;
  return saved.find(m => m.name === name && !m.extra && sameShot(m.shot, shot))
      || (shot != null && Object.entries(memo).filter(([k, m]) => m.shot === shot && k.startsWith(name + '|')).pop() || [])[1] || null;
}
