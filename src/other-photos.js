"use strict";
/* ---- photos kept elsewhere, sorted by day ----
   A folder holding one subfolder per day (someone else's photos, say). Only
   the active track's day is read. Its files wait in “To sort” and are in the
   video only once chosen. The browser remembers the folder for the project. */
let sources = [], sourcesFor = null, sourcesJob = null, extrasHold = false;
const sourcesKey = () => '__sources:' + (projectBase || '');
async function readSources(){
  if (sourcesFor !== sourcesKey()){                      // everyone waits for the same reading
    const key = sourcesFor = sourcesKey();
    sourcesJob = (async () => { const L = (HAS_FSA && await idb.get(key)) || []; for (const s of L) s.wait = false; if (key === sourcesFor) sources = L; })();
  }
  await sourcesJob;
  return sources;
}
const extraWaiting = () => sources.find(s => s.wait) || null;
async function pickedFiles(e){
  for (const s of await readSources()){
    if (e.extraDone.has(s.name)){ s.wait = false; continue; }
    s.wait = await s.handle.queryPermission({ mode:'read' }).catch(() => 'denied') !== 'granted';
    if (s.wait){
      const n = (e.savedMedia || []).filter(m => m.extra === s.name && (m.include || m.reel || m.best)).length;
      if (n) toast(tr`${n} chosen file(s) of “${s.name}” are missing from the video until you click ↻ in 📷 Photos & videos.`, true);
      continue;
    }
    const files = [];
    for (const d of (await listDirs(s.handle, 2)).filter(d => trackMatchesName(e, d.h.name))) files.push(...await filesFromHandle(d.h));
    e.extraDone.add(s.name);
    if (files.length) await loadPhotos(files, e, true, s.name);
  }
}
/* Folders listed in other-photos.txt: serve.py hands them over, nothing to
   choose and no access to give; only their start is read at first. Without serve.py, only “＋ Other photos…”. */
async function servedFiles(e){
  const r = await fetch('/photos/list').catch(() => null);
  if (!r || !r.ok || !/json/.test(r.headers.get('Content-Type') || '')) return;
  for (const s of await r.json()){
    if (e.extraDone.has(s.name)) continue;
    if (!s.found){ toast(tr`The folder “${s.name}” of other-photos.txt was not found.`, true); continue; }
    const day = s.files.filter(f => f.path.split('/').slice(0, -1).some(d => trackMatchesName(e, d))), files = [];
    let i = 0, lost = 0;
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (i < day.length){
        const f = day[i++];
        try {
          const x = new ServedFile(`/photos/file?id=${s.id}&path=${encodeURIComponent(f.path)}&v=${f.mtime}`, f.path.split('/').pop(), f.size, f.mtime);
          await x.readHead(); files.push(x);
        } catch(err){ lost++; }
      }
    }));
    if (files.length) await loadPhotos(files, e, true, s.name);
    if (lost) toast(tr`${lost} file(s) of “${s.name}” could not be read.`, true); else e.extraDone.add(s.name);
  }
}
function loadExtras(e = activeEntry()){
  if (!e || extrasHold) return Promise.resolve();
  return e.extraJob = e.extraJob || (async () => {
    e.extraDone = e.extraDone || new Set();
    ChooseTab.render();
    try { await projectExtras(e); await servedFiles(e); await pickedFiles(e); }
    catch(err){ toast(tr('Other photos not read: ') + err.message, true); }
    e.extraJob = null;
    ChooseTab.render();
  })();
}
async function addSource(){
  const e = activeEntry(); if (!e){ toast(tr('Select a track first.'), true); return; }
  let dir; try { dir = await showDirectoryPicker({ id:'gpxcine-source', mode:'read' }); }
  catch(err){ if (err.name !== 'AbortError') toast(tr('Folder not accessible: ') + err.message, true); return; }
  await readSources();
  const old = sources.find(s => s.name === dir.name);
  if (old){ old.handle = dir; old.wait = false; if (e.extraDone) e.extraDone.delete(dir.name); }
  else sources.push({ name:dir.name, handle:dir, wait:false });
  await idb.set(sourcesFor, sources.map(({ name, handle }) => ({ name, handle })));
  await e.extraJob;
  const n = e.media.length; await loadExtras(e);
  const got = e.media.length - n;
  toast(got ? tr`${got} file(s) of “${dir.name}” to sort for this day` : tr`No new photo in “${dir.name}” for this day: its subfolders must bear the date, like 20260814.`, !got);
}
async function allowSources(){
  for (const s of sources) if (s.wait) s.wait = await s.handle.requestPermission({ mode:'read' }).catch(() => 'denied') !== 'granted';
  await loadExtras();
}
ChooseTab.init();

/* Media shown one after the other during the same stop, in display order. */
function photoGroups(){
  const groups = [], of = new Map();
  for (const e of photoPlan){
    if (!e.idx) groups.push([]);
    const g = groups[groups.length-1];
    if (!g) continue;
    of.set(e.photo, { g, i:g.length });
    g.push(e.photo);
  }
  return { groups, of };
}
/* Everything that shows the media of the active track. */
function renderPhotoStrip(){
  updateReelInfo();
  laneDirty = true;
  updatePanelCounts();
  ChooseTab.badges(); if (tab === 'choose') ChooseTab.render();
}
function flashPhoto(p){ if (tab === 'choose') ChooseTab.show(p); }
/* Out-and-back: move a medium to the next pass of the track through here.
   */
function passInfo(p){
  const l = photoLink(p);
  if (!l || !l.passes || l.passes.length < 2 || p.proposal) return null;
  const ps = [...l.passes].sort((a, b) => a.d - b.d);
  const i = Math.max(0, ps.findIndex(x => Math.abs(x.d - l.d) < 1));
  return { l, ps, i, others:ps.filter((x, k) => k !== i).map(x => 'km ' + fmt(U.dist(x.d).v, 1)) };
}
function swapPass(p){
  const info = passInfo(p); if (!info) return;
  p.passD = info.ps[(info.i + 1) % info.ps.length].d;
  writePhotoMemo([p]); refreshPhotos();
  toast(tr`“${p.name}”: pass at km ${fmt(U.dist(p.passD).v, 1)}`);
}
/* ---- spheres on the interactive map ---- */
let photoMarkers = [];
function refreshPhotoMarkers(){
  photoMarkers.forEach(m => m.remove()); photoMarkers = [];
  if (!editing) return;
  for (const p of photos){
    const pos = photoPos(p);
    if (!pos) continue;
    const l = photoLink(p);
    const el = document.createElement('div');
    el.className = 'photo-marker' + (p.proposal || p.est ? ' prop' : p.manual ? ' man' : '') + (p.proposal || (l && l.near) ? '' : tr(' out')) + (p.kind === 'video' ? ' vid' : '') + (photoIncluded(p) || p.proposal ? '' : ' dim') + (ChooseTab.is(p) ? ' cur' : '');
    el.title = p.name + (p.proposal ? tr(' (suggested)') : p.est ? tr(' (estimated from time)') : '') + tr(' — drag to move it');
    let moved = false;
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      if (moved){ moved = false; return; }          // end of a drag, not a click
      ChooseTab.show(p);
    });
    const mk = new maplibregl.Marker({ element:el, draggable:true }).setLngLat([pos.lon, pos.lat]).addTo(map);
    mk.on('dragstart', () => { moved = true; });
    mk._photo = p;
    mk.on('dragend', () => {
      const ll = mk.getLngLat();
      placePhoto(p, ll.lng, ll.lat, true);           // the strip and the markers are rebuilt
      const l = photoLink(p);
      toast(tr`“${p.name}” moved${l ? (l.near ? tr` · km ${fmt(U.dist(l.d).v, 1)}` : tr` · off track, ${fmt(U.dist(l.off).v, 1)} ${U.dist(0).u} away`) : ''}`);
    });
    photoMarkers.push(mk);
  }
}
