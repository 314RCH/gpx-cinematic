"use strict";
/* ======================================================================== */
/*  A WHOLE PROJECT IN ONE FILE                                             */
/* ======================================================================== */
/* To move a project to another computer, or send it to someone who also uses
   the app: a zip of the project file, the GPX tracks, and every photo, video,
   song and voice recording of all the days, wherever they are kept here. They
   are laid out as a project folder, so the zip can be opened by the app, or
   unpacked by hand and opened with 📂. What belongs to this browser (fish.audio
   sign-in, folders, language of the interface) is never in it.
   The photos of other people (“＋ Other photos…”, other-photos.txt) go to
   other-photos/<their folder>/<day>/, where projectExtras() finds them. */
const OTHERS = 'other-photos';
/* The name of a day's folders in the zip, from its GPX file. */
const cleanName = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 120) || 'track';
const dayFolder = e => cleanName(e.gpxName.replace(/\.gpx$/i, ''));
/* The photos of others that came with the project. */
async function projectExtras(e){
  if (!projectDir) return;
  let root; try { root = await projectDir.getDirectoryHandle(OTHERS); } catch(err){ return; }
  for await (const [name, h] of root.entries()){
    if (h.kind !== 'directory' || name.startsWith('.') || e.extraDone.has(name)) continue;
    e.extraDone.add(name);                               // not read a second time from this computer's own folders
    let d; try { d = await h.getDirectoryHandle(dayFolder(e)); } catch(err){ continue; }
    const files = await filesFromHandle(d); if (files.length) await loadPhotos(files, e, true, name);
  }
}

const Share = (() => {
  const box = $('#zipBox'), mk = (tag, o, ...k) => { const e = Object.assign(document.createElement(tag), o); e.append(...k.filter(Boolean)); return e; };
  const size = n => n >= 1e9 ? tr`${fmt(n/1e9, n < 1e10 ? 1 : 0)} GB` : tr`${fmt(Math.max(0.1, n/1e6), n < 1e7 ? 1 : 0)} MB`;
  let busy = false, stop = false;

  /* ---- the window ---- */
  box.addEventListener('keydown', e => e.stopPropagation());
  box.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
  box.addEventListener('close', () => { if (busy) box.showModal(); });         // Esc pressed twice closes it anyway
  const closeBtn = txt => mk('button', { textContent:txt || tr`Close`, onclick:() => box.close() });
  const row = (...k) => mk('div', { className:'ln' }, ...k);
  function show(title, ...k){
    box.replaceChildren(mk('h2', { textContent:title }), ...k.filter(Boolean)); if (!box.open) box.showModal();
  }
  function progress(title){
    const bar = mk('i'), said = mk('p', { className:'hint' }), b = mk('button', { textContent:tr`Cancel` }), t0 = performance.now(); let last = 0;
    b.onclick = () => { stop = true; b.disabled = true; };
    show(title, mk('div', { className:'bar' }, bar), said, row(mk('span', { className:'sp' }), b));
    return (done, total, what, now) => {
      if (stop) throw Zip.stopped();
      const t = performance.now(); if (!now && t - last < 200 && done < total) return; last = t;
      const left = (t - t0)*(total - done)/Math.max(1, done)/1000;
      bar.style.width = 100*done/Math.max(1, total) + '%'; said.textContent = what + (t - t0 > 4000 && done && left > 5 ? ' · ' + tr`about ${left < 90 ? Math.ceil(left) + ' s' : Math.ceil(left/60) + ' min'} left` : '');
    };
  }
  const begin = () => { busy = true; stop = false; }, end = () => { busy = false; };
  function names(title, L){
    if (!L.length) return null;
    const ul = mk('ul', {}, ...L.slice(0, 300).map(x => mk('li', { textContent:x }))); if (L.length > 300) ul.append(mk('li', { textContent:'…' }));
    return mk('details', { className:'lost' }, mk('summary', { textContent:title }), ul);
  }

  /* ---- what goes in ---- */
  /* What the film of each day shows, and what depends on the photos left out:
     positions worked out from their neighbours, and the pass on an out-and-back. */
  function filmOf(e){
    const was = [activeId, track, photos], own = e.own || {}, out = new Map();
    activeId = e.id; track = e.track; photos = e.media;
    try {
      computePhotoLinks();
      const strip = 'showReel' in own ? own.showReel : common.showReel;
      for (const p of photos) if (isBest(p)) out.set(p, {}); else if (photoIncluded(p) || strip && reelIncluded(p)){
        const l = photoLink(p);
        out.set(p, p.est ? { manual:true, lat:p.lat, lon:p.lon, pass:l.d } : p.passD == null && l.passes.length > 1 ? { pass:l.d } : {});
      }
      // the clock of a camera is worked out from its photos with GPS: one is needed
      const fitted = photos.filter(p => !p.bad && p.wall != null && p.gpsUtc != null);
      for (const cam of new Set(['', ...[...out.keys()].map(camOf)])){
        const L = fitted.filter(p => !cam || camOf(p) === cam); if (!L.length || L.some(p => out.has(p))) continue;
        const ms = cameraOffset(cam)?.ms; out.set(L.find(p => Math.abs(p.wall - p.gpsUtc - ms) < 900e3) || L[0], {});
      }
    } finally { [activeId, track, photos] = was; computePhotoLinks(); }
    return out;
  }
  /* The project as it goes in the zip, its files, and what could not be found. */
  function plan(light){
    const data = buildProjectData(), sigs = daySigs(data), files = [], folders = new Map(), taken = new Set(), lost = [];
    const key = s => s.normalize('NFC').toLowerCase();
    const free = (base, ext = '') => { let n = base; for (let i = 2; taken.has(key(n + ext)); i++) n = `${base}-${i}`; taken.add(key(n + ext)); return n; };
    /* A folder for these files; the same one for two days that share them all. */
    const folder = (kind, name, L) => {
      if (!L.length) return '';
      const id = kind + '\n' + L.map(x => photoKey(x.file)).sort().join('\n');
      if (!folders.has(id)){
        const dir = `${kind}/${name}`;
        for (const { file, name:n } of L){ let p = `${dir}/${n}`; for (let i = 2; taken.has(key(p)); i++) p = `${dir}/${i}/${n}`; taken.add(key(p)); files.push({ path:p, file }); }
        folders.set(id, dir);
      }
      return folders.get(id);
    };
    tracks.forEach((e, i) => {
      const t = data.tracks[i], day = free(dayFolder(e)), miss = n => lost.push(`${dayName(e)} · ${n}`), film = light ? filmOf(e) : null;
      t.gpx = { filename:day + '.gpx', content:t.gpx.content };
      files.push({ path:`gpx/${day}.gpx`, file:new File([t.gpx.content], day + '.gpx') });
      const here = e.media.filter(p => !film || film.has(p)), gone = t.media.slice(e.media.length).filter(m => !film || m.include || m.reel || m.best);
      gone.forEach(m => miss((m.extra ? m.extra + '/' : '') + m.name));
      if (film) t.media = [...e.media.map((p, k) => film.has(p) ? { ...t.media[k], ...film.get(p) } : null).filter(Boolean), ...gone];
      t.mediaFolder = folder('photos', day, here.filter(p => !p.extra));
      for (const who of new Set(here.map(p => p.extra).filter(Boolean))) folder(`${OTHERS}/${who}`, day, here.filter(p => p.extra === who));
      const m = e.music, v = e.voice;
      if (t.music){ t.music.folder = folder('music', day, m.items); m.saved.forEach(x => miss(x.name)); }
      if (t.voice){ t.voice.folder = folder('audio', day, v.items); v.saved.forEach(x => miss(x.name)); }
      for (const p of t.script ? t.script.items : []){
        const it = p.file && v && v.items.find(x => x.name === p.file);
        p.path = it ? files.find(f => f.file === it.file)?.path || `${t.voice.folder}/${p.file}` : '';
        if (p.file && !it && !v?.saved.some(x => x.name === p.file)) miss(p.file);
      }
    });
    // a day whose video is up to date stays so: only the names of its folders have changed
    const now = daySigs(data);
    tracks.forEach((e, i) => { if (e.exported && sigs.get(e) === e.exported.sig) data.tracks[i].exported = { ...e.exported, sig:now.get(e) }; });
    return { data, files, lost, count:files.length - tracks.length, bytes:files.reduce((n, f) => n + f.file.size, 0) };
  }

  /* ---- making it ---- */
  async function start(){
    if (exporting || busy) return;
    if (!tracks.length){ toast(tr('Load a GPX track first.'), true); return; }
    begin(); const refused = [];
    try {
      for (const s of await readSources()) if (await s.handle.queryPermission({ mode:'read' }).catch(() => '') !== 'granted') await s.handle.requestPermission({ mode:'read' }).catch(() => {});
      const said = progress(tr`Looking for the files of the project`);
      for (const [i, e] of tracks.entries()){                // the photos of others are only read for the day on screen
        said(i, tracks.length, dayName(e), true);
        await e.extraJob; await loadExtras(e);
      }
      for (const s of sources) if (s.wait) refused.push(s.name);
    } catch(err){ end(); box.close(); if (err.name !== 'AbortError'){ console.error('zip', err); toast(tr`The project could not be put in a zip: ${err.message || err.name}`, true); } return; }
    end(); choose(refused);
  }
  function choose(refused){
    const all = plan(false), film = plan(true); let pick = all;
    const lost = mk('div'), go = mk('button', { className:'pri', textContent:HAS_FSA ? tr`Choose where to save it…` : tr`Make the zip`, onclick:() => make(pick) });
    const see = () => lost.replaceChildren(...[names(tr`⚠ ${pick.lost.length} file(s) of the project were not found: they will be missing from the zip`, pick.lost)].filter(Boolean));
    const opt = (p, name, what) => { const r = mk('input', { type:'radio', name:'zipWhat', checked:p === pick }); r.onchange = () => { pick = p; see(); };
      return mk('label', { className:'what' }, r, mk('span', {}, mk('b', { textContent:`${name} · ${size(p.bytes)}` }), mk('span', { textContent:what }))); };
    see();
    show(tr`The whole project in one file`,
      opt(all, tr`Everything`, tr`${all.count} photos, videos and sounds of the ${tracks.length} day(s), also those still to sort or left out. To move the project, or go on working on it elsewhere.`),
      opt(film, tr`What the film shows`, tr`${film.count} photos, videos and sounds: the photos and videos left out or still to sort stay here. Lighter to send.`),
      ...refused.map(n => mk('p', { className:'warn', textContent:tr`⚠ Chrome did not give access to “${n}”: its photos will be missing.` })), lost,
      mk('p', { className:'hint', textContent:tr`Also inside: the tracks, places, texts, crops, cuts and settings. Not inside: the MP4 videos already made, and your fish.audio sign-in. The disk needs that much free space.` }),
      row(mk('span', { className:'sp' }), closeBtn(tr`Cancel`), go));
  }
  function readMe(root, lost){
    return [tr`GPX CINEMATIC PROJECT`, root, '',
      tr`To open it, in Chrome or Edge:`,
      tr`1. Open GPX Cinematic: https://314rch.github.io/gpx-cinematic/ or your own copy.`,
      tr`2. Drop the .zip file onto the page and choose where to put the project. If you have already unzipped it, click 📂 Open and choose this folder.`, '',
      ...(lost.length ? [tr`Files of the project that were not found when this zip was made:`, ...lost.map(x => '- ' + x), ''] : [])].join('\r\n');
  }
  async function make(p){
    const root = projectSlug(), name = root + '.zip'; let handle = null, zip = null, done = false;
    if (HAS_FSA && window.showSaveFilePicker) try { handle = await showSaveFilePicker({ id:'gpxcine-zip', suggestedName:name, types:[{ description:'ZIP', accept:{ 'application/zip':['.zip'] } }] }); }
      catch(e){ if (e.name !== 'AbortError') toast(e.message, true); return; }
    begin(); exporting = true;                             // nothing changes meanwhile
    const lost = [...p.lost], unread = [];
    try {
      const said = progress(tr`Making the zip`); let n = 0; said(0, p.bytes, '', true);
      zip = await Zip.writer(handle);
      for (const f of p.files){
        const from = n, step = k => { n += k; said(n, p.bytes, `${size(n)} / ${size(p.bytes)} · ${f.path.split('/').pop()}`); };
        try { await zip.add(`${root}/${f.path}`, f.file, step); }
        catch(e){
          if (e.name === 'AbortError' || e.target || e.name === 'QuotaExceededError') throw e;
          console.warn('zip', f.path, e); unread.push(f.path); n = from + f.file.size;      // moved or erased since the project was opened
        }
      }
      lost.push(...unread);
      await zip.add(`${root}/${root}.gpxcine.json`, new File([JSON.stringify(p.data, null, 1)], 'p.json'));
      await zip.add(`${root}/${tr`READ ME`}.txt`, new File([readMe(root, lost)], 'r.txt'));
      const blob = await zip.close(); done = true;
      if (blob) download(blob, name);
      end();
      show(tr`The zip is ready ✔`, mk('p', { textContent:`${handle ? handle.name : name} · ${size(handle ? (await handle.getFile()).size : blob.size)}` }),
        mk('p', { className:'hint', textContent:tr`On the other computer: open GPX Cinematic in Chrome or Edge and drop this file onto the page.` }),
        names(tr`⚠ ${lost.length} file(s) are missing from it`, lost), row(mk('span', { className:'sp' }), closeBtn()));
    } catch(e){
      end(); box.close();
      if (e.name === 'AbortError') toast(tr('Zip canceled: nothing was kept.'));
      else { console.error('zip', e); toast(tr`The zip was not made: ${e.name === 'QuotaExceededError' ? tr('the disk is full') : e.message || e.name}`, true); }
    } finally {
      if (zip && !done) await zip.abort();
      if (handle && !done) try { if ((await handle.getFile()).size === 0) await handle.remove(); } catch(x){}     // the empty file made by the file picker
      exporting = false; end(); renderPreview();
    }
  }

  /* ---- opening one ---- */
  /* It may come from anyone: only the kinds of files a project is made of are
     taken, under plain names, inside a new folder. */
  const KNOWN = f => MEDIA_RE.test(f) || AUDIO_RE.test(f) || /\.(gpx|gpxcine\.json|txt)$/i.test(f);
  const plainPart = s => s && !s.startsWith('.') && s.length < 256 && !/[\\\u0000-\u001f\u007f]/.test(s);
  function sift(L){
    const good = L.filter(e => { e.parts = e.path.split('/'); return e.parts.every(plainPart) && e.parts.length < 12 && KNOWN(e.path) && e.parts[0] !== '__MACOSX'; });
    let root = '';
    while (good.length && good.every(e => e.parts.length > 1 && e.parts[0] === good[0].parts[0])){ root = root || good[0].parts[0]; for (const e of good) e.parts = e.parts.slice(1); }
    return { root, files:good };
  }
  async function open(zip){
    if (exporting || busy) return;
    try {
      const { root, files } = sift(await Zip.read(zip)), proj = files.filter(e => /\.gpxcine\.json$/i.test(e.path) && e.parts.length < 4).sort((a, b) => a.parts.length - b.parts.length)[0];
      if (!proj) throw new Error(tr('it holds no GPX Cinematic project'));
      let data; try { data = JSON.parse(await Zip.text(zip, proj)); } catch(e){ throw e.zip ? e : new Error(tr('its project file cannot be read')); }
      if (!data || data.format !== 'gpx-cinematic') throw new Error(tr('it holds no GPX Cinematic project'));
      if (!HAS_FSA) throw new Error(tr('this browser cannot unpack it: use Chrome or Edge'));
      const name = cleanName(root || zip.name.replace(/\.zip$/i, '')), n = Array.isArray(data.tracks) ? data.tracks.length : 1, bytes = files.reduce((s, e) => s + e.size, 0);
      show(tr`Open the project “${name}”`,
        mk('p', { textContent:tr`${n} day(s) · ${files.filter(e => MEDIA_RE.test(e.path)).length} photos and videos · ${size(bytes)}` }),
        mk('p', { className:'hint', textContent:tr`Choose where to put it: a new folder “${name}” is made there, and opened. The zip itself is not changed and can be erased afterwards.` }),
        row(mk('span', { className:'sp' }), closeBtn(tr`Cancel`), mk('button', { className:'pri', textContent:tr`Choose the place…`, onclick:() => unpack(zip, name, files, bytes) })));
    } catch(e){ console.error('zip', e); toast(tr`“${zip.name}” cannot be opened: ${e.message || e.name}`, true); }
  }
  async function unpack(zip, name, files, bytes){
    let place; try { place = await showDirectoryPicker({ id:'gpxcine-unzip', mode:'readwrite' }); }
    catch(e){ if (e.name !== 'AbortError') toast(tr('Folder not accessible: ') + e.message, true); return; }
    begin(); exporting = true; let dir = null, full = name; const wrong = [];
    try {
      const there = new Set(); for await (const k of place.keys()) there.add(k.normalize('NFC').toLowerCase());
      for (let i = 2; there.has(full.normalize('NFC').toLowerCase()); i++) full = `${name}-${i}`;
      const said = progress(tr`Unpacking “${full}”`), dirs = new Map(); let n = 0; said(0, bytes, '', true);
      dir = await place.getDirectoryHandle(full, { create:true });
      const into = async parts => { const k = parts.join('/'); if (!parts.length) return dir; if (!dirs.has(k)) dirs.set(k, await (await into(parts.slice(0, -1))).getDirectoryHandle(parts.at(-1), { create:true })); return dirs.get(k); };
      for (const e of files){
        const from = n, last = e.parts.at(-1); let w = null;
        try {
          w = await (await (await into(e.parts.slice(0, -1))).getFileHandle(last, { create:true })).createWritable();
          for await (const u8 of Zip.pieces(zip, e)){ await w.write(u8); n += u8.length; said(n, bytes, `${size(n)} / ${size(bytes)} · ${last}`); }
          await w.close();
        } catch(err){
          if (w) await w.abort().catch(() => {});
          if (err.name === 'AbortError' || err.name === 'QuotaExceededError' || /\.gpxcine\.json$/i.test(last)) throw err;
          console.warn('zip', e.path, err); wrong.push(e.parts.join('/')); n = from + e.size;
          await into(e.parts.slice(0, -1)).then(d => d.removeEntry(last)).catch(() => {});
        }
      }
      exporting = false; end(); box.close();
    } catch(e){
      exporting = false; end(); box.close();
      if (dir) await place.removeEntry(full, { recursive:true }).catch(() => {});     // the folder made just above
      if (e.name === 'AbortError') toast(tr('Opening canceled: nothing was kept.'));
      else { console.error('zip', e); toast(tr`“${zip.name}” cannot be opened: ${e.name === 'QuotaExceededError' ? tr('the disk is full') : e.message || e.name}`, true); }
      return;
    }
    if (wrong.length) toast(tr`${wrong.length} file(s) of the zip could not be unpacked: ${wrong.slice(0, 5).join(', ')}`, true);
    await openFolder(dir);
  }
  $('#zipMake').onclick = start;
  $('#zipOpen').onclick = $('#wZip').onclick = () => $('#zipFile').click();
  $('#zipFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
  return { start, open, plan };
})();
