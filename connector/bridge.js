/* Runs inside the GPX Cinematic page, injected by the connector: index.html
   itself is not modified. It calls the app's own functions, so an edit made
   from here is the same as one made by hand, and shows in the window. */
(() => {
const NEEDED = () => [openProjectDir, saveProjectFlow, buildProjectData, activate, refreshPhotos, photoLink, photoIncluded, reelIncluded,
  writePhotoMemo, renderFrame, exportVideo, frameAt, roadTime, distAtProgress, notesChanged, renderNoteList, renderWpList, renderRoadList,
  renderPoiList, renderMusicPanel, loadPhotos, loadMusic, loadVoice, anchorAt, TL, PERSIST, curNotes, curRoads, curPois, curMusic, curVoice];
NEEDED();                                   // throws, naming what is missing, if the app has changed too much

const G = window.__gc = { version: 1 };
let job = null, inJob = false;
const round = (x, n = 2) => x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n;
const km = d => round(d / 1000, 3);
const fail = m => { throw new Error(m); };
const free = () => {
  if (job && !job.done && !inJob) fail(`Still busy with: ${job.key.slice(0, 80)}. Try again in a moment.`); if (exporting) fail('An export or a preload is running: wait for it, or cancel it, before changing anything.'); };
const need = () => { free(); if (!track) fail('No track is open: use open_project first.'); };

/* ---- messages the app shows, reported with each answer ---- */
let messages = [];
const appToast = toast;
toast = (m, err) => { messages.push({ text: String(m), error: !!err }); if (messages.length > 50) messages.shift(); appToast(m, err); };
G.takeMessages = () => { const m = messages; messages = []; return m; };

/* ---- long operations: started once, then waited for in short calls ---- */

G.begin = (key, fn) => {
  if (job && !job.done) { if (job.key === key) return; fail(`Still busy with: ${job.key.slice(0, 80)}. Try again in a moment.`); }
  if (job && job.key === key && !job.taken) return;          // finished while nobody was waiting
  const j = job = { key, done: false, taken: false };
  (async () => {
    try { inJob = true; let r; try { r = fn(); } finally { inJob = false; } j.value = await r; } catch (e) { j.error = e.message || String(e); }
    j.done = true;
  })();
};
G.wait = async (key, ms) => {
  const j = job; if (!j || j.key !== key) return { pending: false, error: 'The operation was interrupted.' };
  for (const end = performance.now() + ms; !j.done && performance.now() < end;) await delay(100);
  if (!j.done) return { pending: true };
  j.taken = true; const v = j.value; j.value = null;
  return { pending: false, error: j.error, value: v };
};

/* ---- files of this computer, seen as the folder the app would have opened ---- */
let input = null;
G.newInput = () => { input = document.createElement('input'); input.type = 'file'; input.multiple = true; return input; };
G.inputCount = () => input ? input.files.length : -1;

const asks = new Map(); let askId = 0;
G.hostReply = (id, out) => { const a = asks.get(id); if (!a) return; asks.delete(id); out.error ? a.rej(new Error(out.error)) : a.res(out.ok); };
function askHost(q) {
  return new Promise((res, rej) => {
    const id = `${Date.now()}-${++askId}`; asks.set(id, { res, rej });
    setTimeout(() => { if (asks.delete(id)) rej(new Error('no-answer')); }, 8000);
    if (!window.gpxcineHost) { asks.delete(id); return rej(new Error('no-answer')); }
    gpxcineHost(JSON.stringify({ ...q, id }));
  });
}
let force = false;
class Entry {
  constructor(name, root, parts, kind) {
    this.name = name; this.root = root; this.parts = parts; this.kind = kind; this.kids = new Map(); this.file = null; this.mtime = null;
    this.live = () => true;                 // a function: the browser must not try to remember this folder as a real one
  }
  async *entries() { yield* this.kids; }
  async getDirectoryHandle(n, o) {
    let k = this.kids.get(n);
    if (!k && o && o.create) this.kids.set(n, k = new Entry(n, this.root, [...this.parts, n], 'directory'));
    if (!k || k.kind !== 'directory') throw new DOMException(n, 'NotFoundError'); return k;
  }
  async getFileHandle(n, o) {
    let k = this.kids.get(n);
    if (!k && o && o.create) this.kids.set(n, k = new Entry(n, this.root, [...this.parts, n], 'file'));
    if (!k) throw new DOMException(n, 'NotFoundError');
    return k;
  }
  async getFile() { return this.file; }
  async queryPermission() { return 'granted'; }
  async requestPermission() { return 'granted'; }
  async isSameEntry(o) { return o === this; }
  async resolve(o) { return o && o.root === this.root && this.parts.every((p, i) => o.parts[i] === p) ? o.parts.slice(this.parts.length) : null; }
  async createWritable() {
    const chunks = [], self = this;
    return {
      async write(x) { chunks.push(x); },
      async close() {
        const blob = new Blob(chunks), project = /\.json$/i.test(self.name);
        try {
          const data = await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result.split(',')[1] || ''); f.onerror = () => rej(f.error); f.readAsDataURL(blob); });
          const r = await askHost({ root: self.root, rel: self.parts.join('/'), data, mtime: self.mtime, force });
          self.mtime = r.mtime; self.file = new File([blob], self.name, { lastModified: r.mtime }); if (project) G.markSaved();
        } catch (e) {
          if (e.message === 'no-answer') {                    // Claude is closed: nothing may be lost
            download(blob, self.name);
            throw new Error(`The connector is not running: ${self.name} was downloaded instead.`);
          }
          if (project) toast('Project not saved: ' + e.message, true); throw e;
        }
      },
    };
  }
}
function makeTree(root, name, list) {
  const top = new Entry(name, root, [], 'directory'), files = [...input.files];
  list.forEach(([rel, mtime], i) => {
    const parts = rel.split('/'); let d = top;
    parts.slice(0, -1).forEach((n, k) => { if (!d.kids.has(n)) d.kids.set(n, new Entry(n, root, parts.slice(0, k + 1), 'directory')); d = d.kids.get(n); });
    const e = new Entry(parts.at(-1), root, parts, 'file'); e.file = files[i]; e.mtime = mtime; d.kids.set(e.name, e);
  });
  return top;
}

/* ---- project ---- */
let savedSig = null;
const signature = () => tracks.length ? JSON.stringify(buildProjectData(), (k, v) => k === 'savedAt' || k === 'ar' ? undefined : v) : null;
G.markSaved = () => { savedSig = signature(); };
G.dirty = () => tracks.length > 0 && signature() !== savedSig;
const lastError = () => messages.filter(m => m.error).map(m => m.text).pop();

G.openProject = async (root, name, list) => {
  free();
  const dir = makeTree(root, name, list);
  if (tab !== 'video') setTab('video');
  await openProjectDir(dir);
  if (projectDir !== dir) fail(lastError() || 'The folder could not be opened.');
  G.markSaved();
  inJob = true; try { return G.project(); } finally { inJob = false; }
};
G.save = async f => {
  need(); if (!projectDir || !(projectDir instanceof Entry)) fail('This project was not opened with open_project, so there is no folder to save it in.');
  force = !!f;
  try { await saveProjectFlow(); } finally { force = false; }
  return { saved: `${projectDir.root}/${projectFilePath}` };
};
G.attach = async (kind, root, name, list) => {
  need();
  const e = activeEntry(), dir = makeTree(root, name, list), files = list.map((_, i) => input.files[i]);
  if (kind === 'media') {
    await loadPhotos(files, e, true); e.mediaDir = dir;
    e.mediaFolder = projectDir && await projectDir.resolve(dir) ? (await projectDir.resolve(dir)).join('/') || '.' : name;
  } else await (kind === 'music' ? loadMusic : loadVoice)(e, files, dir, name);
  refreshPhotos();
  return { files: files.length };
};
G.folderOf = () => projectDir instanceof Entry ? projectDir.root : null;

const FIELDS = () => [...PERSIST, 'endSubtitle', 'startName', 'endName'];
G.settings = () => Object.fromEntries(FIELDS().map(id => {
  const el = $('#' + id), lab = el.closest('label'); let label = '';
  if (lab) { const c = lab.cloneNode(true); c.querySelectorAll('select,.v').forEach(x => x.remove()); label = c.textContent.replace(/\s+/g, ' ').trim(); }
  const o = { value: el.type === 'checkbox' ? el.checked : /number|range/.test(el.type) ? +el.value : el.value, label };
  if (el.tagName === 'SELECT') o.options = Object.fromEntries([...el.options].map(x => [x.value, x.textContent.trim()]));
  if (el.min !== undefined && el.min !== '') o.range = [+el.min, +el.max];
  return [id, o];
}));
G.setSettings = o => {
  need();
  const ids = Object.keys(o);
  for (const id of ids) {                    // all checked before anything changes
    const el = FIELDS().includes(id) ? $('#' + id) : fail(`Unknown setting “${id}”. get_project with details "settings" lists them.`), v = o[id];
    if (el.type === 'checkbox' && typeof v !== 'boolean') fail(`${id} takes true or false.`);
    if (el.tagName === 'SELECT' && ![...el.options].some(x => x.value === String(v))) fail(`${id} takes one of: ${[...el.options].map(x => x.value).join(', ')}.`);
    if (/number|range/.test(el.type) && (typeof v !== 'number' || (el.min !== '' && v < +el.min) || (el.max !== '' && v > +el.max))) fail(`${id} takes a number from ${el.min || '−∞'} to ${el.max || '∞'}.`);
    if (el.type === 'color' && !/^#[0-9a-f]{6}$/i.test(v)) fail(`${id} takes a color such as #ffd23f.`);
  }
  setPlaying(false);
  for (const id of ids) {
    const el = $('#' + id);
    if (el.type === 'checkbox') el.checked = o[id]; else el.value = o[id];
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  rememberTrackFields();
  return { video_length_s: round(TL.total, 1), ...Object.fromEntries(ids.map(id => [id, G.settings()[id].value])) };
};

const kindOf = l => ({ photos: l.filter(p => p.kind !== 'video').length, videos: l.filter(p => p.kind === 'video').length });
G.status = () => ({
  project_folder: G.folderOf(), project_file: projectFilePath || null, tracks: tracks.length, unsaved_changes: G.dirty(),
  busy: exporting ? { label: $('#expHint').textContent, percent: round(parseFloat($('#expBar').style.width) || 0, 0) } : job && !job.done && !inJob ? { label: job.key.slice(0, 80) } : null,
});
G.project = details => {
  const e = activeEntry();
  const out = { ...G.status(), tracks: tracks.map(t => ({ id: t.id, active: t.id === activeId, title: t.title, gpx: t.gpxName, km: round(t.track.total / 1000, 1), ...kindOf(t.media),
    songs: t.music ? t.music.items.length : 0, voice_comments: t.voice ? t.voice.items.length : 0, media_missing: t.expectedMedia && !t.media.length ? t.expectedMedia : undefined })) };
  if (!e) return out;
  const u = t => round(TL.intro + t, 1);
  out.video = { length_s: round(TL.total, 1), intro_s: TL.intro, route_s: round(TL.travel, 1), of_which_stops_s: round(warp ? warp.extra : 0, 1), outro_s: TL.outro,
    shown_in_video: kindOf(photoPlan.map(x => x.photo)), in_strip: reelOn() ? kindOf(photos.filter(reelIncluded)) : 'strip off',
    empty_stretches: contentGaps().map(([a, b]) => ({ from_s: u(a), to_s: u(b), from_km: km(distAtProgress(a / TL.travel)), to_km: km(distAtProgress(b / TL.travel)) })) };
  out.recorded = { timed: !!track.timed, altitude_m: track.hasEle ? [round(track.minEle, 0), round(track.maxEle, 0)] : null, gain_m: track.hasEle ? round(track.gain, 0) : null,
    start: track.timed ? new Date(track.t0).toISOString() : null, end: track.timed ? new Date(track.t1).toISOString() : null };
  out.waypoints = waypoints.map((w, index) => ({ index, name: w.name, km: km(w.d), at_s: round(roadTime(w.d), 1), endpoint: w.kind || undefined }));
  out.notes = curNotes().map((n, index) => ({ index, km: km(n.d), at_s: round(roadTime(n.d), 1), style: n.style === 'card' ? 'card' : 'caption', title: n.title, text: n.text, seconds: round(noteDur(n), 1) }));
  out.signs = curPois().map((p, index) => ({ index, name: p.name, type: p.type, lat: round(p.lat, 6), lon: round(p.lon, 6), background: p.bg, foreground: p.fg, aim: aimOf(p) ? { lat: round(p.aim[1], 6), lon: round(p.aim[0], 6) } : undefined }));
  out.roads = curRoads().map((r, index) => ({ index, name: r.name, km: km(r.d), color: r.color }));
  if (spoken) out.narration = passages().map((p, index) => { const a = mp3Of(p), at = a || p; return { index, text: p.text, km: at.d == null ? null : km(at.d), at_s: at.d == null ? null : round(anchorTime(at), 1), spoken: a ? `${a.name}, ${round(a.dur, 1)} s` : 'not generated yet' }; });
  if (details === 'settings') out.settings = G.settings();
  const m = curMusic(), v = curVoice();
  if (m) out.music = { volume: m.vol, crossfade_s: m.xfade, end_fade_s: m.endFade, loop: m.loop,
    songs: m.items.map(i => ({ name: i.name, seconds: round(i.dur, 1), on: i.on, volume: i.vol, fade_in_s: i.fin, fade_out_s: i.fout, starts_at_s: musicPlan(m).filter(s => s.it === i && s.start < TL.total).map(s => round(s.start, 1)) })) };
  if (v) out.voice = { volume: v.vol, music_level_under_voice: v.duck, duck_fade_s: v.duckFade,
    comments: v.items.map(i => ({ name: i.name, seconds: round(i.dur, 1), on: i.on, volume: i.vol, km: i.d == null ? null : km(i.d), at_s: i.d == null ? null : round(anchorTime(i), 1) })) };
  return out;
};
G.selectTrack = id => { free(); if (!tracks.some(t => t.id === id)) fail(`No track with id ${id}.`); if (id !== activeId) activate(id); return G.project(); };

/* ---- photos and videos ---- */
const media = ref => {
  const l = photos.filter(p => p.key === ref || p.name === ref);
  if (!l.length) fail(`No photo or video named “${ref}” in this track.`);
  if (l.length > 1) fail(`Several files are named “${ref}”: use the “key” given by list_media.`);
  return l[0];
};
const describe = p => {
  const l = photoLink(p), e = photoPlan.find(x => x.photo === p), dup = photos.some(q => q !== p && q.name === p.name);
  const o = { name: p.name, key: dup ? p.key : undefined, kind: p.kind === 'video' ? 'video' : 'photo',
    taken: p.date ? `${p.date.getFullYear()}-${String(p.date.getMonth() + 1).padStart(2, '0')}-${String(p.date.getDate()).padStart(2, '0')} ${p.date.toTimeString().slice(0, 8)}` : null,
    km: l ? km(l.d) : null, position: p.lat == null ? 'none' : p.est ? 'estimated from time' : p.manual ? 'by hand' : 'GPS',
    off_track_m: l && !l.near ? round(l.off, 0) : undefined, in_video: photoIncluded(p), in_strip: reelIncluded(p),
    at_s: e ? round(TL.intro + e.t0, 1) : undefined, shown_s: e ? round(e.t1 - e.t0, 1) : undefined, stop: e && e.count > 1 ? `${e.idx + 1}/${e.count}` : undefined,
    unreadable: p.bad || undefined };
  if (p.kind === 'video') { o.seconds = round(p.duration, 2); if (isTrimmed(p)) { o.segments = effSegs(p).map((g, k) => ({ start: g.a, end: g.b, transition: k ? g.tr : undefined })); o.transition_s = p.xd ?? undefined; } }
  return o;
};
const when = p => p.date ? p.date.getTime() : Infinity;
G.listMedia = ({ kind = 'all', state = 'all', from_km, to_km, offset = 0, limit = 100 }) => {
  if (!track) fail('No track is open: use open_project first.');
  const F = { all: () => true, in_video: photoIncluded, not_in_video: p => !photoIncluded(p), in_strip: reelIncluded, unplaced: p => p.lat == null, estimated: p => !!p.est,
              off_track: p => { const l = photoLink(p); return !!l && !l.near; }, unreadable: p => !!p.bad };
  const l = photos.filter(p => kind === 'all' || (p.kind === 'video') === (kind === 'video')).filter(F[state] || fail(`Unknown state “${state}”.`))
    .filter(p => { if (from_km == null && to_km == null) return true; const k = photoLink(p); return !!k && k.d >= (from_km ?? 0) * 1000 && k.d <= (to_km ?? 1e9) * 1000; })
    .sort((a, b) => when(a) - when(b) || a.name.localeCompare(b.name, 'en', { numeric: true }));
  return { total: l.length, offset, media: l.slice(offset, offset + limit).map(describe) };
};
const TR = () => Object.keys(TRANSITIONS);
function segments(p, list) {
  if (p.kind !== 'video') fail(`${p.name} is a photo: it has no segments.`);
  const D = p.duration || 0; if (!D) fail(`${p.name} could not be read by the browser.`);
  const S = list.map(g => ({ a: +g.start, b: Math.min(+g.end, D), tr: g.transition || 'fade' })).sort((x, y) => x.a - y.a);
  S.forEach((g, k) => {
    if (!(g.a >= 0) || !(g.b - g.a >= CLIP_MIN)) fail(`${p.name}: each segment needs a start and an end at least ${CLIP_MIN} s apart, within ${round(D)} s.`);
    if (k && g.a < S[k - 1].b - 1e-6) fail(`${p.name}: two segments overlap.`);
    if (!TR().includes(g.tr)) fail(`Transitions: ${TR().join(', ')}.`);
  });
  if (!S.length || (S.length === 1 && S[0].a < 0.02 && S[0].b > D - 0.02)) return null;
  return S.map((g, k) => ({ a: round(g.a, 3), b: round(g.b, 3), tr: k ? g.tr : 'cut' }));
}
G.editMedia = edits => {
  need();
  const work = edits.map(x => {              // all checked before anything changes
    const p = media(x.name);
    if (x.km != null && !(x.km >= 0 && x.km <= track.total / 1000 + 0.01)) fail(`${p.name}: km must be from 0 to ${km(track.total)}.`);
    if ((x.lat == null) !== (x.lon == null)) fail(`${p.name}: give both lat and lon.`);
    if (x.km != null && x.lat != null) fail(`${p.name}: give either km, or lat and lon.`);
    if (x.restore_gps && !p.exifGeo) fail(`${p.name} has no GPS position of its own.`);
    if (p.lat == null && x.km == null && x.lat == null && (x.in_video || x.in_strip)) fail(`${p.name} has no position yet: give its km too.`);
    if (x.confirm_position && !p.est && x.km == null && x.lat == null) fail(`${p.name}: there is no estimated position to confirm.`);
    return { x, p, segs: x.segments ? segments(p, x.segments) : undefined };
  });
  for (const { x, p, segs } of work) {
    if (x.restore_gps) { p.lat = p.exifLat; p.lon = p.exifLon; p.manual = false; p.est = null; p.passD = null; }
    let lat = x.lat, lon = x.lon, d = null;
    if (x.km != null) { d = clamp(x.km * 1000, 0, track.total); ({ lat, lon } = stateAt(track, d)); }
    else if (x.confirm_position && p.est) { lat = p.lat; lon = p.lon; }
    if (lat != null) { rememberPlace(p); p.lat = lat; p.lon = lon; p.passD = d; p.manual = true; p.est = null; p.proposal = null; }
    if (typeof x.in_video === 'boolean') p.include = x.in_video;
    if (typeof x.in_strip === 'boolean') p.reel = x.in_strip;
    if (Number.isFinite(x.order)) p.ord = x.order;
    if (segs !== undefined) p.segs = segs;
    if (Number.isFinite(x.transition_s)) p.xd = clamp(x.transition_s, 0, 5);
  }
  const ps = work.map(w => w.p);
  setPlaying(false); writePhotoMemo(ps); reelDirty = true; refreshPhotos();
  if (tab === 'clips') renderClipEditor();
  return { video_length_s: round(TL.total, 1), media: ps.map(describe) };
};

/* ---- waypoints, notes, signs, roads ---- */
const spoken = typeof scriptFromSaved === 'function';     // the narration of the ✍ Text & voice tab
const passages = () => { const e = activeEntry(); return spoken ? (e.script || (e.script = scriptFromSaved())).items : []; };
const mp3Of = p => passageItem(activeEntry(), p);
const LISTS = { passage: () => spoken ? passages() : fail('This version of the app has no Text & voice tab.'), note: curNotes, waypoint: () => waypoints, sign: curPois, road: curRoads };
G.editItems = ops => {
  need();
  const at = k => { if (!(k >= 0 && k <= track.total / 1000 + 0.01)) fail(`km must be from 0 to ${km(track.total)}.`); const d = clamp(k * 1000, 0, track.total), s = stateAt(track, d); return { d, lat: s.lat, lon: s.lon }; };
  const hex = c => cleanColor(c) || fail('Colors are written like #ffd23f.');
  const work = ops.map(o => {
    const list = (LISTS[o.kind] || fail('kind: note, passage, waypoint, sign or road.'))();
    const it = o.action === 'add' ? null : list[o.index] || fail(`There is no ${o.kind} number ${o.index}.`);
    if (o.kind === 'waypoint' && it && it.kind) fail('The start and the finish are changed with the settings startName and endName (empty: removed).');
    if (o.action === 'delete') return { list, it, del: true };
    if (!it && o.km == null && !(o.kind === 'sign' && o.lat != null && o.lon != null)) fail(`A new ${o.kind} needs its km.`);
    const set = o.km != null ? at(o.km) : {};
    if (o.kind === 'sign') { delete set.d; if (o.lat != null && o.lon != null) Object.assign(set, { lat: o.lat, lon: o.lon }); }
    if (o.name != null) set.name = o.name;
    if (o.kind === 'note') {
      delete set.name;
      if (o.title != null) set.title = o.title; if (o.text != null) set.text = o.text;
      if (o.style != null) set.style = o.style === 'card' ? 'card' : 'band';
      if (o.seconds !== undefined) set.dur = o.seconds > 0 ? o.seconds : null;
    }
    if (o.kind === 'passage') { delete set.name; if (o.text != null) set.text = o.text; if (o.km != null) set.off = 0; }
    if (o.kind === 'road' && o.color !== undefined) set.color = o.color ? hex(o.color) : null;
    if (o.kind === 'sign') {
      if (o.type != null) { const T = POI_TYPES[o.type] || fail(`Sign types: ${Object.keys(POI_TYPES).join(', ')}.`); set.type = o.type; if (T.bg) { set.bg = T.bg; set.fg = T.fg; } }
      const keep = POI_TYPES[set.type || (it && it.type)]?.arrow;      // a direction sign keeps its shape in any color
      if (o.aim_lat != null && o.aim_lon != null) set.aim = cleanAim([o.aim_lon, o.aim_lat]) || fail('aim_lat and aim_lon are degrees.');
      if (set.type === 'aim' && !set.aim && !(it && it.aim)) fail('A sign of type aim needs aim_lat and aim_lon.');
      if (o.background) { set.bg = hex(o.background); if (!keep) set.type = 'custom'; } if (o.foreground) { set.fg = hex(o.foreground); if (!keep) set.type = 'custom'; }
    }
    const blank = { passage: spoken ? scriptFromSaved({ items: [{}] }).items[0] : null, note: { style: 'band', title: '', text: '', dur: null }, waypoint: { name: 'Point', kind: null, color: null },
      sign: { name: '', type: 'town', bg: POI_BG, fg: POI_FG }, road: { name: '', color: null } }[o.kind];
    return { list, it, set, blank };
  });
  const placed = ({ d, off, lat, lon }) => d == null ? {} : { d, off, lat, lon };
  for (const w of work) {
    if (w.list === (spoken && passages()) && w.it && mp3Of(w.it)) {      // spoken already: its MP3 holds the placement
      const v = curVoice().items, a = mp3Of(w.it);
      if (w.del) v.splice(v.indexOf(a), 1); else Object.assign(a, placed(w.set));
    }
    if (w.del) { const i = w.list.indexOf(w.it); if (i >= 0) w.list.splice(i, 1); }
    else if (w.it) Object.assign(w.it, w.set); else w.list.push({ ...w.blank, ...w.set });
  }
  for (const f of [curNotes(), waypoints, curRoads()]) f.sort((a, b) => a.d - b.d);
  setPlaying(false); wpTimesDirty = true; lastDoneIdx = -1;
  renderNoteList(); renderWpList(); renderRoadList(); renderPoiList();
  if (editing) { refreshMarkers(); refreshPoiMarkers(); refreshRoadMarkers(); }
  voiceVer++; if (tab === 'text') renderTextPanel();
  notesChanged(true);
  const { notes, narration, waypoints: w, signs, roads, video } = G.project();
  return { video_length_s: video.length_s, notes, narration, waypoints: w, signs, roads };
};

/* ---- music and voice ---- */
G.editSound = o => {
  need();
  const m = curMusic(), v = curVoice(), num = (x, a, b, n) => Number.isFinite(x) && x >= a && x <= b ? x : fail(`${n} must be from ${a} to ${b}.`);
  const find = (l, n) => l.find(i => i.name === n) || fail(`No sound file named “${n}” in this track.`);
  const todo = [], M = o.music || {}, V = o.voice || {};
  const put = (src, key, obj, to, a, b) => { if (src[key] != null) { const x = num(src[key], a, b, key); todo.push(() => { obj[to] = x; }); } };
  put(M, 'volume', m, 'vol', 0, 1); put(M, 'crossfade_s', m, 'xfade', 0, 30); put(M, 'end_fade_s', m, 'endFade', 0, 30);
  if (typeof M.loop === 'boolean') todo.push(() => { m.loop = M.loop; });
  for (const s of M.songs || []) {
    const it = find(m.items, s.name);
    put(s, 'volume', it, 'vol', 0, 1.5); put(s, 'fade_in_s', it, 'fin', 0, 30); put(s, 'fade_out_s', it, 'fout', 0, 30);
    if (typeof s.on === 'boolean') todo.push(() => { it.on = s.on; });
  }
  if (M.order) { const first = M.order.map(n => find(m.items, n)); todo.push(() => { m.items = [...new Set([...first, ...m.items])]; }); }
  put(V, 'volume', v, 'vol', 0, 2); put(V, 'music_level_under_voice', v, 'duck', 0, 1); put(V, 'duck_fade_s', v, 'duckFade', 0.05, 10);
  for (const c of V.comments || []) {
    const it = find(v.items, c.name);
    put(c, 'volume', it, 'vol', 0, 2);
    if (typeof c.on === 'boolean') todo.push(() => { it.on = c.on; });
    if (c.remove_from_timeline) todo.push(() => { it.d = null; });
    else if (c.at_s != null) { const t = num(c.at_s, 0, TL.total, 'at_s'); todo.push(() => Object.assign(it, anchorAt(t))); }
    else if (c.km != null) { const d = num(c.km, 0, track.total / 1000 + 0.01, 'km') * 1000, s = stateAt(track, d); todo.push(() => Object.assign(it, { d: Math.min(d, track.total), off: 0, lat: s.lat, lon: s.lon })); }
  }
  todo.forEach(f => f()); voiceVer++; renderMusicPanel(); musicRestart();
  const { music, voice } = G.project(); return { music, voice };
};

/* ---- pictures sent to Claude ---- */
function sheet(cells) {                      // [{ src, w, h, label }]
  const one = cells.length === 1, cols = one ? 1 : cells.length <= 4 ? 2 : 3, cw = one ? 1280 : cols === 2 ? 760 : 520, ch = Math.round(cw * 9 / 16), lab = one ? 0 : 26;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = cols * cw; c.height = Math.ceil(cells.length / cols) * (ch + lab);
  x.fillStyle = '#111'; x.fillRect(0, 0, c.width, c.height); x.font = '15px Helvetica, Arial, sans-serif';
  cells.forEach((k, i) => {
    const X = i % cols * cw, Y = Math.floor(i / cols) * (ch + lab);
    if (k.src) { const s = Math.min((cw - 4) / k.w, ch / k.h), w = k.w * s, h = k.h * s; x.drawImage(k.src, X + (cw - w) / 2, Y + (ch - h) / 2, w, h); }
    x.fillStyle = '#fff'; if (lab || !k.src) x.fillText(k.label, X + 8, Y + (k.src ? ch + 18 : ch / 2), cw - 16);
  });
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}
const copy = (src, w, h, max) => { const s = Math.min(1, max / w), c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return { src: c, w: c.width, h: c.height }; };
G.preview = async ({ at_s = [], at_km = [], media: names = [], evenly = 0 }) => {
  need();
  const T = [], add = (t, why) => T.push({ t: clamp(t, 0, Math.max(0, TL.total - 0.05)), why });
  at_s.forEach(t => add(t, '')); at_km.forEach(k => add(roadTime(clamp(k * 1000, 0, track.total)), `km ${k}`));
  names.forEach(n => { const p = media(n), e = photoPlan.find(x => x.photo === p), l = photoLink(p); if (!l) fail(`${n} has no position, so it is not in the video.`); add(e ? TL.intro + (e.t0 + e.t1) / 2 : roadTime(l.d), n); });
  for (let i = 0; i < evenly; i++) add((i + 0.5) / evenly * TL.total, '');
  if (!T.length) add(curT, '');
  if (T.length > 9) fail('9 pictures at most in one call.');
  if (tab !== 'video') setTab('video');
  setPlaying(false);
  await Promise.race([delay(5000), document.fonts ? Promise.all(['500 40px Caveat', '700 40px Caveat'].map(f => document.fonts.load(f))).catch(() => {}) : 0]);
  if ($('#showMinimap').checked && !mini) await Promise.race([buildMinimap(), delay(10000)]);
  for (let i = 0; i < 150 && !ensureStyle(); i++) await delay(100);        // the map style may still be loading
  const cells = [];
  for (const { t, why } of T) {
    curT = t;
    for (const e of photoPlan) if (t > TL.intro + e.t0 - 1.5 && t < TL.intro + e.t1 + 1.5) await photoBitmap(e.photo);
    let f = await renderFrame(t, true);
    for (let i = 0; i < 4 && mapIsBlank(); i++) { await delay(500); f = await renderFrame(t, true); }
    if (mapIsBlank()) messages.push({ text: 'The map tiles did not arrive: check the internet connection.', error: true });
    cells.push({ ...copy(view, W, H, T.length === 1 ? 1280 : 760), label: `${mmss(t)} (${round(t, 1)} s) · km ${round(f.d / 1000, 1)}${why ? ' · ' + why : ''}` });
  }
  updateClock(frameAt(curT));
  return { image: sheet(cells), frames: cells.map(c => c.label) };
};
G.viewMedia = async ({ names, frames }) => {
  if (!track) fail('No track is open: use open_project first.');
  const ps = names.map(media), cells = [];
  const per = frames || (ps.length === 1 ? 9 : 1);
  if (ps.reduce((n, p) => n + (p.kind === 'video' ? per : 1), 0) > 12) fail('12 pictures at most in one call: ask for fewer files or frames.');
  for (const p of ps) {
    try {
      if (p.kind !== 'video') { const b = await createImageBitmap(p.file); cells.push({ ...copy(b, b.width, b.height, 1280), label: p.name }); b.close(); continue; }
      const v = document.createElement('video'), url = URL.createObjectURL(p.file);
      try {
        v.muted = true; v.preload = 'auto'; v.src = url;
        await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('unreadable')); setTimeout(() => rej(new Error('too slow to read')), 10000); });
        for (let i = 0; i < per; i++) { const t = (i + 0.5) / per * v.duration; await seekVideo(v, t); cells.push({ ...copy(v, v.videoWidth, v.videoHeight, 760), label: `${p.name} · ${round(t, 1)} s / ${round(v.duration, 1)} s` }); }
      } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
    } catch (e) { cells.push({ label: `${p.name}: cannot be shown (${e.message})` }); }
  }
  return { image: sheet(cells), frames: cells.map(c => c.label) };
};

/* ---- export ---- */
let exp = null;
G.exportStart = target => {
  need(); if (exp && exp.state === 'running') fail('An export is already running.');
  const e = exp = { state: 'running', target, file: null }, appDownload = download, from = messages.length;
  download = (blob, name) => { e.name = name; e.bytes = blob.size; appDownload(blob, name); };
  exportVideo().finally(() => {
    download = appDownload;
    e.state = e.name ? 'rendered' : cancelFlag ? 'canceled' : 'failed';
    if (e.state === 'failed') e.error = messages.slice(from).filter(m => m.error).map(m => m.text).pop() || 'No video was produced.';
  });
  return { video_length_s: round(TL.total, 1), fps: +$('#fps').value };
};
G.exportState = () => exp && { ...exp, percent: exporting ? round(parseFloat($('#expBar').style.width) || 0, 0) : undefined, label: exporting ? $('#expHint').textContent : undefined };
G.exportFiled = file => { if (exp) { exp.state = 'done'; exp.file = file; } };
G.cancel = () => { if (!exporting) return { canceled: false, reason: 'Nothing is running.' }; cancelFlag = true; return { canceled: true }; };
})();
