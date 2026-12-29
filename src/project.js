"use strict";
/* ---- file loading ------------------------------------------------------- */
async function loadFiles(files, dirName){
  files = [...files];
  const zip = files.find(f => /\.zip$/i.test(f.name)); if (zip) return Share.open(zip);
  const imgs = files.filter(f => MEDIA_RE.test(f.name));
  if (imgs.length){
    files = files.filter(f => !imgs.includes(f));
    if (!files.some(f => /\.(gpx|json)$/i.test(f.name))) return loadPhotos(imgs);
    setTimeout(() => loadPhotos(imgs), 0);          // tracks first, photos afterwards
  }
  const proj = files.filter(f => /\.json$/i.test(f.name));
  const gpx  = files.filter(f => /\.gpx$/i.test(f.name))
                    .sort((a,b) => a.name.localeCompare(b.name, 'en', {numeric:true}));
  if (!gpx.length && proj.length){
    try { const data = JSON.parse(await proj[0].text()); if (!await Keep.mayReplace()) return; openProject(data); Keep.opened(null, null); return; }
    catch(e){ console.error(e); return toast(tr('Unreadable project: ')+(e.message||e), true); }
  }
  if (!gpx.length) return toast(tr('No .gpx file found.'), true);

  const added = [], errors = [], first = !tracks.length;
  for (const f of gpx){
    try {
      const text = await f.text();
      if (tracks.some(t => t.gpxText === text)) continue;          // already loaded
      const e = buildEntry(text, f.name);
      tracks.push(e); added.push(e);
    } catch(err){ errors.push(`${f.name}: ${err.message}`); }
  }
  if (dirName) projectBase = dirName;
  if (added.length) activate(added[0].id);
  else renderTrackList();
  if (first) Keep.clean();                              // nothing done on them yet
  updateProjectInfo();
  if (errors.length) toast(tr`${errors.length} file(s) skipped — ${errors[0]}`, true);
  else if (added.length === 1){
    const dd = U.dist(added[0].track.total);
    toast(tr`Track loaded: ${added[0].title} · ${fmt(dd.v,1)} ${dd.u}`);
  } else if (added.length) toast(tr`${added.length} tracks loaded`);
  else toast(tr('These tracks are already loaded.'));
}

/* Drop: files and folders (recursive walk). Entries must be
   read during the event, before any await. */
function entriesFromDrop(dt){
  return [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
}
async function filesFromEntries(entries){
  const out = []; let dirName = null;
  const walk = async entry => {
    if (entry.isFile) out.push(await new Promise((res,rej) => entry.file(res, rej)));
    else if (entry.isDirectory){
      if (!dirName) dirName = entry.name;
      const reader = entry.createReader();
      for (;;){
        const batch = await new Promise((res,rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const e of entries) await walk(e);
  return { files:out, dirName };
}

/* ---- start and finish markers (active track) ----------------------------- */
const endpointInput = kind => kind==='start' ? $('#startName') : $('#endName');
const endpointWp    = kind => waypoints.find(w => w.kind === kind);

function syncEndpoint(kind, quiet){
  if (!track) return;
  const name = endpointInput(kind).value.trim();
  const w = endpointWp(kind);
  if (!name){
    if (w) waypoints.splice(waypoints.indexOf(w), 1);
  } else if (w){
    w.name = name;
  } else {
    const d = kind==='start' ? 0 : track.total;
    const s = stateAt(track, d);
    waypoints.push({ name, d, lon:s.lon, lat:s.lat, kind, color:null });
    waypoints.sort((a,b)=>a.d-b.d);
  }
  rememberTrackFields();
  wpTimesDirty = true;
  if (!quiet){ renderWpList(); if (editing) refreshMarkers(); renderPreview(); }
}

/* ---- project (.json) ----------------------------------------------------- */
/* The fields of the panel show the settings of the active day. `common` holds
   what applies to all days; an entry's `own` holds the exceptions of its day. */
const common = {};
const valueOf = id => { const el = $('#'+id); return el.type==='checkbox' ? el.checked : el.value; };
const putValue = (id, v) => { const el = $('#'+id); if (el.type==='checkbox') el.checked = !!v; else el.value = v; };
function absorbSettings(){
  const own = (activeEntry() || {}).own || {};
  for (const id of PERSIST) (id in own ? own : common)[id] = valueOf(id);
}
function collectSettings(){
  absorbSettings();
  const o = {}; for (const id of PERSIST) o[id] = common[id];
  return o;
}
let perDay = null;
const PER_DAY = () => perDay || (perDay = PERSIST.filter(id => !['units', 'dur'].includes(id) && $('#'+id).closest('[data-for=look]')));
/* The fields take the values of this day. */
function fillSettings(e){
  const own = (e && e.own) || {}; let look = false;
  for (const id of PER_DAY()){ const v = id in own ? own[id] : common[id]; if (v !== undefined && v !== valueOf(id)){ putValue(id, v); look = true; } }
  if (look) settingsShown();
  renderScopes();
}
function settingsShown(){
  syncLabels(); reelDirty = true;
  const bm = BASEMAPS[$('#basemap').value] ? $('#basemap').value : 'esri';
  $('#basemap').value = bm;
  invalidateOverview();
  if (bm !== currentBasemap) setBasemap(bm);      // reloads the style and the preview
  else { refreshAccent(); applyTerrain(); applyTrackWidth(); }
}
let DEFAULTS = {};                                     // the settings of a new project, read when the page starts
function applySettings(o){
  o = { ...DEFAULTS, ...o };                            // an old project does not take what the previous one had set
  putSettings(o);
}
function putSettings(o){
  const own = (activeEntry() || {}).own || {};
  for (const id of Object.keys(o)) if ($('#'+id)){ if (PERSIST.includes(id)) common[id] = o[id]; if (!(id in own)) putValue(id, o[id]); }
  settingsShown();
}
/* One small button beside each setting of the Look tab: all days, or this day alone. */
function renderScopes(){
  const e = activeEntry(), own = (e && e.own) || {};
  document.body.classList.toggle('many', tracks.length > 1);
  for (const id of [...PER_DAY(), 'dur']){
    const lab = $('#'+id).closest('label'); if (!lab) continue;
    let b = lab.querySelector('.scope');
    if (!b){
      b = document.createElement('button'); b.type = 'button'; b.className = 'scope'; lab.classList.contains('chk') ? lab.append(b) : lab.prepend(b);
      b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); if (id !== 'dur') setScope(id, !((activeEntry() || {}).own || {})[id] && !(id in ((activeEntry() || {}).own || {}))); };
    }
    const day = id === 'dur' || id in own;
    b.classList.toggle('on', day); b.disabled = id === 'dur';
    b.textContent = day ? tr`this day` : tr`all days`;
    b.title = id === 'dur' ? tr`Each day has its own duration` : day ? tr`This value is for this day only. Click: back to the value of all days` : tr`This value is for all days. Click to make an exception for this day`;
  }
}
function setScope(id, day){
  const e = activeEntry(); if (!e || exporting) return;
  absorbSettings();
  e.own = { ...(e.own || {}) };
  if (day) e.own[id] = valueOf(id);
  else { delete e.own[id]; putValue(id, common[id]); settingsShown(); }
  renderScopes(); refreshPhotos(); saveSettings();
}
/* Media metadata to save: that of the loaded media, plus whatever the
   original project held for files not (yet) reloaded.
   Without this, re-saving a project without reloading every folder
   erased the hand-placed positions of the tracks not reloaded. */
function mediaMetaForSave(t){
  const loaded = t.media.map(p => ({ key:p.key, name:p.name, kind:p.kind, ...mediaChoices(p), extra:p.extra ?? null }));
  // a reloaded file replaces the old entry with the same name (even if its key
  // changed: edited file, modified date…) — no duplicates piling up
  const keys = new Set(loaded.map(m => m.key)), names = new Map(), others = new Set(loaded.filter(m => m.extra).map(m => sizeKey(m.key)));
  for (const m of loaded) if (!m.extra) names.set(m.name, [...(names.get(m.name) || []), m.shot]);
  return loaded.concat((t.savedMedia || []).filter(m => !keys.has(m.key) && (m.extra ? !others.has(sizeKey(m.key)) : !(names.get(m.name) || []).some(s => sameShot(s, m.shot)))));
}
function buildProjectData(){
  rememberTrackFields();
  return {
    format:'gpx-cinematic', version:2, savedAt:new Date().toISOString(),
    name: projectBase || null, removed: Keep.removedNames(),
    settings: collectSettings(),
    active: Math.max(0, tracks.findIndex(t => t.id === activeId)),
    tracks: tracks.map(t => ({
      gpx:{ filename:t.gpxName, content:t.gpxText },
      title:t.title, subtitle:t.subtitle, endSubtitle:t.endSubtitle || '', bestTitle:t.bestTitle || undefined, dur:t.dur, startName:t.startName, endName:t.endName,
      waypoints: t.waypoints.map(w=>({ name:w.name, d:Math.round(w.d*100)/100, kind:w.kind||null, color:w.color||null,
                                       lat:Math.round(w.lat*1e7)/1e7, lon:Math.round(w.lon*1e7)/1e7 })),
      roads: (t.roads || []).map(r=>({ name:r.name, color:r.color || null, d:Math.round(r.d*100)/100, lat:Math.round(r.lat*1e7)/1e7, lon:Math.round(r.lon*1e7)/1e7 })),
      mediaFolder: t.mediaFolder || '', wait: !!t.wait, own: t.own && Object.keys(t.own).length ? t.own : undefined, exported: t.exported || undefined, info: t.info || undefined,
      pois: (t.pois || []).filter(p => (p.name || '').trim()).map(p=>({ name:p.name, type:p.type || 'custom', bg:p.bg, fg:p.fg, aim: aimOf(p) ? p.aim.map(v => Math.round(v*1e7)/1e7) : undefined,
                                                                        lat:Math.round(p.lat*1e7)/1e7, lon:Math.round(p.lon*1e7)/1e7 })),
      notes: (t.notes || []).filter(noteHasText).map(n=>({ d:Math.round(n.d*100)/100, lat:Math.round(n.lat*1e7)/1e7, lon:Math.round(n.lon*1e7)/1e7,
                                                         style:n.style, title:n.title, text:n.text, dur:n.dur ?? null })),
      music: musicForSave(t),
      voice: voiceForSave(t),
      script: scriptForSave(t),
      // media are not embedded: only what can't be recovered from their files
      media: mediaMetaForSave(t)
    }))
  };
}
function openProject(data, fromDir){
  if (!data || data.format !== 'gpx-cinematic') throw new Error(tr('This file is not a GPX Cinematic project.'));
  let list, active = 0;
  if (Array.isArray(data.tracks) && data.tracks.length){ list = data.tracks; active = data.active|0; }
  else if (data.gpx && data.gpx.content){              // v1 format: a single track
    const st = data.settings || {};
    list = [{ gpx:data.gpx, title:st.title, subtitle:st.subtitle, dur:st.dur,
              startName:st.startName, endName:st.endName, waypoints:data.waypoints }];
  } else throw new Error(tr('Project has no GPX track.'));

  const built = list.map(it => buildEntry(it.gpx.content, it.gpx.filename, it));   // throws if a GPX is invalid
  // manual positions and remembered choices: applied when the folders are reloaded
  if (Array.isArray(data.photos) && data.photos.length){                  // old format: a single global list
    writePhotoMemo(data.photos);
    const owner = built[clamp(active, 0, built.length-1)];                 // it belonged to the active track
    if (!owner.savedMedia.length){ owner.savedMedia = data.photos; owner.expectedMedia = data.photos.length; }
  }
  list.forEach((it, i) => {
    if (Array.isArray(it.media) && it.media.length){ writePhotoMemo(it.media); built[i].expectedMedia = it.media.length; }
  });
  if (!fromDir){                                     // opened from a plain .json file
    projectDir = null; projectFileHandle = null; projectFilePath = '';
    const waiting = built.filter(e => e.expectedMedia).length;
    if (waiting) setTimeout(() => toast(HAS_FSA
      ? tr`${waiting} track(s) have photos/videos: to reload them automatically, open the project folder instead (📂 Open).`
      : tr`${waiting} track(s) have photos/videos: select each track (⚠) and choose its folder again.`), 800);
  }
  applySettings(migrateSettings(data.settings || {})); followVideoLang(built);
  tracks.forEach(t => releaseMedia(t.media));
  tracks = built;
  projectBase = data.name || null; Keep.removed = Array.isArray(data.removed) ? data.removed.map(String) : [];
  activate(tracks[clamp(active, 0, tracks.length-1)].id);
  if (!fromDir) autoLoadPassages();
  if (!fromDir) toast(tr`Project reloaded: ${tracks.length} track${tracks.length>1?'s':''}`);
  updateProjectInfo();
}

function showTrackInfo(){
  const e = activeEntry();
  if (!e){ $('#trackInfo').textContent = tr('No track loaded.'); return; }
  const tk = e.track, d=U.dist(tk.total), el=U.elev(tk.gain);
  const rows = [
    tr`Distance <b>${fmt(d.v,2)} ${d.u}</b>`,
    tk.hasEle ? tr`Altitude <b>${fmt(U.elev(tk.minEle).v,0)}–${fmt(U.elev(tk.maxEle).v,0)} ${el.u}</b>` +
                ($('#showGain').checked ? tr` · Elevation gain <b>${fmt(el.v,0)} ${el.u}</b>` : '') : tr('No elevation data'),
    tk.timed ? tr`Actual duration <b>${hms((tk.t1-tk.t0)/1000)}</b>` : tr('No timestamps'),
    tr`${fmt(tk.pts.length,0)} points · ${e.g.waypoints.length} wpt tag(s)`,
    tr`File <b>${e.gpxName.replace(/[<>&]/g,'')}</b>`
  ];
  $('#trackInfo').innerHTML = rows.join('<br>');
}
