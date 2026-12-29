"use strict";
/* ======================================================================== */
/*  PROTECTING THE WORK                                                     */
/* ======================================================================== */
/* The project file is only written by 💾 Save. Between two saves, a safety copy
   of the whole project (without the GPX texts, stored once) is kept in the
   browser a few seconds after each change. When the project is opened again,
   that copy is put back by itself if the file is still the one it was made
   from; otherwise (saved meanwhile by another window, say) the user chooses.
   The connector's window works on its own: nothing here is active in it. */
/* A problem nobody expected is at least shown; the details are in the console. */
{ let last = 0;
  const seen = e => {
    if (!e || e.name === 'AbortError' || e.name === 'NotAllowedError' || Date.now() - last < 10000) return;
    if (/maplibre/.test(e.stack || '')) return;            // a frame drawn while the map changes style: the next one is right
    last = Date.now(); toast(tr`Unexpected problem: ${String(e.message || e).slice(0, 140)}. If something looks wrong, save the project and reload the page.`, true);
  };
  addEventListener('error', e => seen(e.error));
  addEventListener('unhandledrejection', e => seen(e.reason)); }

const Keep = (() => {
  const off = window.__gcBuild !== undefined, DRAFT = 'draft:', GPX = 'gpx:', OTHER = ':other';
  let cleanSig = null;                                  // the project as it is in its file; null: differs, or no file
  let base = null, mtime = null;                        // savedAt and date of the file, as opened or saved here
  let lastSig = null, busy = null, restored = null, offered = null, told = false, loading = false, later = false, wrote = null;       // wrote: where the last copy went
  const kept = new Set();                               // GPX texts already stored

  /* What the user decided, and nothing else: files found again or not, measured
     proportions and the active track are no change. */
  const hashes = new Map();                             // GPX text → short name, worked out once
  function gpxId(g){
    let h = hashes.get(g.content);
    if (!h){ if (hashes.size > 60) hashes.clear(); hashes.set(g.content, h = trackKey({ gpxText:g.content, gpxName:'' })); }
    return g.filename + h;
  }
  const plain = x => x && ({ ...x, folder:undefined, items:x.items.map(i => ({ ...i, on:i.on !== false, vol:i.vol ?? 1, fin:i.fin || 0, fout:i.fout || 0, off:i.off || 0, d:i.d ?? null, lat:i.lat ?? null, lon:i.lon ?? null })) });
  function signature(data){
    const { savedAt, active, name, removed, tracks:ts, settings, ...rest } = data, { title, subtitle, dur, ...set } = settings;   // those three belong to the track
    return JSON.stringify([rest, set, ts.map(t => { const { gpx, media, mediaFolder, music, voice, script, info, ...o } = t;
      return [gpxId(gpx), o, plain(music), plain(voice), script && script.items.map(({ path, ...p }) => p),
              media.map(m => choiceSig({ ...m, extra:m.extra || '' })).filter(Boolean).sort()]; })]);
  }
  const sigNow = () => signature(buildProjectData());
  const dirty = () => !off && tracks.length > 0 && sigNow() !== cleanSig;
  const key = () => DRAFT + (projectDir ? projectDir.name + '/' + projectFilePath : '');
  const show = d => { const b = $('#saveProject'); if (b) b.classList.toggle('dirty', d); };
  const when = iso => new Date(iso).toLocaleString(uiLocale(), { day:'numeric', month:'long', hour:'2-digit', minute:'2-digit' });

  /* ---- messages that stay until answered ---- */
  function bar(text, buttons, err){
    const b = $('#keepBar'); b.hidden = !text; b.classList.toggle('err', !!err); b.replaceChildren();
    if (!text) return;
    const s = document.createElement('span'); s.textContent = text; b.append(s);
    for (const [label, fn] of buttons){ const x = document.createElement('button'); x.textContent = label; x.onclick = () => { bar(); fn && fn(); }; b.append(x); }
  }

  /* ---- the safety copy ---- */
  async function write(sig){
    const data = buildProjectData(), k = wrote = key();
    data.tracks = await Promise.all(data.tracks.map(async t => {
      const id = GPX + gpxId(t.gpx);
      if (!kept.has(id) && await idb.set(id, t.gpx.content) != null) kept.add(id);
      return { ...t, gpx:{ filename:t.gpx.filename, ref:id } };
    }));
    const ok = data.tracks.every(t => kept.has(t.gpx.ref)) && await idb.set(k, { at:data.savedAt, base, dir:projectDir, data }) != null;
    if (ok){ lastSig = sig; told = false; }
    else if (!told){ told = true; bar(tr('The automatic safety copy could not be written (browser storage full?). Click 💾 Save often.'), [['OK']], true); }
  }
  /* A copy of the current state if it changed; waits for the one in progress. */
  async function flush(){
    if (off || loading || !tracks.length) return;
    if (busy) await busy;
    const sig = sigNow(), d = sig !== cleanSig; show(d);
    if (!d){ if (lastSig){ lastSig = null; await drop(key()); } return; }      // back to what the file holds
    if (sig === lastSig) return;
    busy = write(sig); try { await busy; } finally { busy = null; }
  }
  async function drop(k){
    await idb.del(k);
    const all = await idb.keys() || [], used = new Set();
    for (const x of all) if (String(x).startsWith(DRAFT)) for (const t of (await idb.get(x))?.data.tracks || []) used.add(t.gpx.ref);
    for (const x of all) if (String(x).startsWith(GPX) && !used.has(x)){ kept.delete(x); await idb.del(x); }
  }
  /* The copy with its GPX texts back, or null if one is gone. */
  async function whole(d){
    const ts = [];
    for (const t of d.data.tracks){ const content = await idb.get(t.gpx.ref); if (!content) return null; ts.push({ ...t, gpx:{ filename:t.gpx.filename, content } }); }
    return { ...d.data, tracks:ts };
  }

  /* On opening a project: its safety copy, when it continues the file. */
  async function draftFor(dir, path, savedAt){
    if (off) return null;
    if (busy) await busy;
    loading = true; restored = offered = null; bar();
    const k = DRAFT + dir.name + '/' + path;
    let d = await idb.get(k), o = await idb.get(k + OTHER);
    const same = async x => x && (!x.dir || await x.dir.isSameEntry(dir).catch(() => false));
    if (!await same(d)) d = null;
    if (!await same(o)) o = null;
    if (d && d.base === savedAt){ const w = await whole(d); if (w){ restored = d; return w; } }
    if (d){ if (await idb.set(k + OTHER, d) != null) await idb.del(k); o = d; }       // set aside: not overwritten by the next one
    offered = o ? { d:o, k } : null;
    return null;
  }
  function opened(savedAt, date){ base = savedAt; mtime = date; lastSig = null; cleanSig = null; if (!projectDir && !off){ restored = offered = null; clean(); } }
  function clean(){ cleanSig = sigNow(); show(false); }
  /* Everything is read: from now on, a difference is a change by the user. */
  function loaded(){
    loading = false; if (off) return;
    if (restored){
      const d = restored; restored = null; cleanSig = null; lastSig = sigNow(); show(true);
      bar(tr`Your changes of ${when(d.at)}, not saved in the project file, have been put back.`, [[tr('💾 Save'), saveProjectFlow],
        [tr('Go back to the saved file'), async () => { if (!confirm(tr`Lose the changes of ${when(d.at)} that are not in the project file?`)) return loadedAgain(d); await reopen(); }], ['OK']]);
    } else {
      clean();
      if (offered){ const { d, k } = offered; offered = null;
        bar(tr`Changes of ${when(d.at)} were never saved, but the project file has changed since. Which version do you want?`, [
          [tr('The project file'), () => drop(k + OTHER)],
          [tr('The unsaved changes'), async () => { const w = await whole(d); if (!w){ toast(tr('This safety copy is incomplete.'), true); return; }
            const dir = projectDir, h = projectFileHandle, p = projectFilePath;
            if (!await mayReplace()) return;
            openProject(w, true); projectDir = dir; projectFileHandle = h; projectFilePath = p; projectBase = dir.name;
            const ds = await listDirs(dir, 3); await autoLoadMedia(); await autoLoadMusic(ds); await autoLoadVoice(ds); await autoLoadPassages();
            cleanSig = null; lastSig = null; await flush(); await drop(k + OTHER); updateProjectInfo(); loadExtras();
            toast(tr('Unsaved changes put back: check them, then click 💾 Save.')); }]]); }
      else loose();
    }
  }
  function loadedAgain(d){ restored = d; loaded(); }
  async function reopen(){ if (busy) await busy; await drop(key()); lastSig = null; clean(); await openFolder(projectDir); }

  /* ---- saving ---- */
  async function saved(data, date){
    base = data.savedAt; mtime = date; cleanSig = signature(data); lastSig = null; show(false); bar();
    if (busy) await busy;
    if (off) return;
    if (wrote && wrote !== key()) await drop(wrote);      // the folder or the file name was chosen just now
    wrote = null; await drop(key());
  }
  function failed(e){
    if (off) return;
    const why = e.name === 'QuotaExceededError' ? tr('the disk is full') : e.name === 'NotFoundError' ? tr('the folder or the file was moved or renamed') : e.message || e.name;
    bar(tr`The project was NOT saved: ${why}. Your changes are kept in this browser for now.`, [[tr('Try again'), saveProjectFlow],
      [tr('⤓ Download a copy'), () => download(new Blob([JSON.stringify(buildProjectData(), null, 1)], { type:'application/json' }), `${projectSlug()}.gpxcine.json`)], [tr('Close')]], true);
    flush();
  }
  /* Before writing: is the file still the one opened here? Its previous version
     is kept beside it (.bak). */
  async function mayWrite(path){
    if (off) return true;                               // the connector checks and copies by itself
    let f = null;
    try { f = await (projectFileHandle || await projectDir.getFileHandle(path)).getFile(); } catch(e){ if (e.name !== 'NotFoundError') throw e; }
    if (!f) return true;
    const other = f.lastModified !== mtime;
    if (other && !confirm(tr`“${path}” has been changed since it was opened here, probably in another window. Replace it with this version? The other one will be kept as “${path}.bak”.`)) return false;
    try {
      const parts = path.split('/'), dir = await dirAtPath(projectDir, parts.slice(0, -1).join('/')), w = await (await dir.getFileHandle(parts.at(-1) + '.bak', { create:true })).createWritable();
      try { await w.write(f); await w.close(); } catch(e){ if (w.abort) await w.abort().catch(() => {}); throw e; }
    } catch(e){ if (other) throw e; console.warn('backup', e); }        // never replace another version without its copy
    return true;
  }
  /* Work on tracks never saved in a folder: offered until opened or deleted. */
  async function loose(){
    if (off || later) return;
    let d = await idb.get(DRAFT);
    if (d){ if (await idb.set(DRAFT + OTHER, d) != null) await idb.del(DRAFT); } else d = await idb.get(DRAFT + OTHER);
    const w = d && await whole(d); if (!w || !$('#keepBar').hidden) return;
    bar(tr`Work of ${when(d.at)} was never saved in a folder.`, [
      [tr('Open it'), async () => { if (!await mayReplace()) return; openProject(w); opened(null, null); cleanSig = null; show(true); await flush(); await drop(DRAFT + OTHER); }],
      [tr('Delete it'), () => { if (confirm(tr('Delete this work for good?'))) drop(DRAFT + OTHER); }], [tr('Later'), () => { later = true; }]]);
  }
  /* Before another project takes the place of this one. */
  async function mayReplace(){
    if (!dirty()) return true;
    await flush();
    return confirm(tr('This project has changes that are not saved in its file. Open anyway? They stay in this browser and come back when you open this project again.'));
  }
  function leaving(e){ if (exporting && !off || dirty()){ flush(); e.preventDefault(); e.returnValue = ''; } }

  /* A track removed by the user is not picked up again from the folder. */
  const K = { off, bar, dirty, clean, opened, loaded, draftFor, saved, failed, mayWrite, mayReplace, leaving, flush, removed:[],
    trackRemoved:t => { K.removed.push(t.gpxName); },
    removedNames:() => [...new Set(K.removed.map(n => n.toLowerCase()))].filter(n => !tracks.some(t => t.gpxName.toLowerCase() === n)),
    done:() => { loading = false; },                     // opening is over, even if it failed
    forget:() => { if (!off) drop(key()); lastSig = cleanSig = null; show(false); bar(); },
    start(){
      if (off) return;
      setInterval(() => { if (!exporting && !playing) flush().catch(e => console.warn('safety copy', e)); }, 2500);
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush().catch(() => {}); });
      // work on tracks never saved in a folder
      if (!tracks.length) loose();
    } };
  return K;
})();
