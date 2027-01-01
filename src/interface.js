"use strict";
/* ======================================================================== */
/*  INTERFACE                                                               */
/* ======================================================================== */
function syncLabels(){
  $('#zoomV').textContent   = (+$('#zoom').value).toFixed(1);
  $('#pitchV').textContent  = $('#pitch').value+'°';
  $('#anchorV').textContent = $('#anchor').value+'%';
  $('#aheadV').textContent  = $('#ahead').value+' m';
  $('#smoothV').textContent = $('#smooth').value+' m';
  $('#inertiaV').textContent= (+$('#inertia').value).toFixed(1)+' s';
  $('#maxrotV').textContent = $('#maxrot').value+' °/s';
  $('#trackWidthV').textContent = (+$('#trackWidth').value).toFixed(1)+'×';
  $('#freedomV').textContent = +$('#freedom').value ? $('#freedom').value+'%' : tr`none`;
  $('#durV').textContent    = $('#dur').value+' s';
  $('#exagV').textContent   = (+$('#exag').value).toFixed(1)+'×';
}
const PERSIST = ['title','subtitle','accent','units','showProfile','showGain','showCompass','showMinimap','showRoad','trackWidth','prefetchExport',
                 'photoDur','photoMaxDist','photoSlow','showPhotos','photoStyle','photoClock','photoClocks','basemap','terrain','relief','exag',
                 'showReel','reelW','reelFocus','reelDates',
                 'zoom','pitch','anchor','ahead','smooth','inertia','maxrot','freedom',
                 'dur','intro','outro','pace','fps','bitrate','outSize','videoLang'];
/* Settings saved before the half-screen style existed: Spotlight, the default
   back then, becomes the new default. The corner frame, a choice, is kept. */
function migrateSettings(o){
  return o.reelW === undefined && o.photoStyle === 'feature' ? { ...o, photoStyle:'split' } : o;
}
function saveSettings(){
  const o = collectSettings();
  try{ localStorage.setItem('gpxcine', JSON.stringify(o)); }catch(e){}
}
function restoreSettings(){
  try{
    const o=migrateSettings(JSON.parse(localStorage.getItem('gpxcine')||'{}'));
    PERSIST.forEach(id=>{ if(o[id]===undefined) return; const el=$('#'+id);
      if (el.type==='checkbox') el.checked=o[id]; else el.value=o[id]; });
    $('#title').value=''; $('#subtitle').value='';   // titles are specific to each track
  }catch(e){}
  syncLabels();
}

/* ---- file ---- */
$('#file').addEventListener('change', e=>{ if (e.target.files.length) loadFiles(e.target.files); e.target.value=''; });
$('#clearTracks').onclick = ()=>{
  if (!tracks.length || exporting) return;
  if (Keep.dirty() ? !confirm(tr('This project has changes that are not saved. Clear the list and lose them?'))
                   : tracks.length > 1 && !confirm(tr`Remove the ${tracks.length} tracks from the list?`)) return;
  Keep.forget();
  pauseAllVideos();
  tracks = []; projectBase = null; projectDir = null; projectFileHandle = null; projectFilePath = '';
  clearActive(); updateProjectInfo();
};
['dragenter','dragover'].forEach(ev=>document.addEventListener(ev, e=>{
  e.preventDefault(); $('#drop').classList.add('hot');
}));
['dragleave','drop'].forEach(ev=>document.addEventListener(ev, e=>{
  e.preventDefault(); if (ev==='drop'||e.target===document.documentElement) $('#drop').classList.remove('hot');
}));
document.addEventListener('drop', e=>{
  if (!e.dataTransfer) return;
  if (exporting){ toast(tr('Wait for the end of the export, or cancel it, before opening something else.'), true); return; }
  // a single dropped folder is a project, opened as with “📂 Open”
  const items = [...(e.dataTransfer.items || [])];
  if (HAS_FSA && items.length === 1 && items[0].getAsFileSystemHandle && items[0].webkitGetAsEntry && items[0].webkitGetAsEntry()?.isDirectory){
    items[0].getAsFileSystemHandle().then(h => h && h.kind === 'directory' && openFolder(h));
    return;
  }
  const entries = entriesFromDrop(e.dataTransfer);          // must be read right away
  const plain = [...(e.dataTransfer.files || [])];
  (async ()=>{
    const { files, dirName } = entries.length ? await filesFromEntries(entries) : { files:plain, dirName:null };
    if (files.some(f => /\.(gpx|json|zip)$/i.test(f.name) || MEDIA_RE.test(f.name))) loadFiles(files, dirName);
    else if (files.length) toast(tr('Drop .gpx files, photos/videos, a folder, a .json or a .zip project'), true);
  })();
});

/* ---- settings ---- */
const onChange = (ids, fn) => ids.forEach(id => $('#'+id).addEventListener('input', ()=>{
  syncLabels(); fn && fn(); saveSettings(); if (!exporting) renderPreview();
}));
onChange(['title','subtitle','endSubtitle'], ()=>{ rememberTrackFields(); renderTrackList(); });
onChange(['showProfile','showCompass','showMinimap','showRoad','prefetchExport']);
onChange(['showGain'], () => { if (track) showTrackInfo(); });
onChange(['trackWidth'], applyTrackWidth);
onChange(['photoDur','photoMaxDist','photoSlow','showPhotos','photoStyle'], refreshPhotos);
onChange(['showReel','reelW','reelFocus','reelDates'], () => { reelDirty = true; renderPhotoStrip(); });
$('#reelAll').onclick  = () => reelSetAll(true);
$('#reelNone').onclick = () => reelSetAll(false);
onChange(['photoClock'], refreshPhotos);        // estimated positions depend on it
onChange(['accent'], ()=>{ refreshAccent(); renderWpList(); if (editing) refreshMarkers(); });
onChange(['pitch','anchor']);
onChange(['zoom'], computeCameraTrackSafe);          // the freedom radius depends on the zoom
onChange(['ahead','smooth','inertia','maxrot','freedom'], rebuildMotion);
onChange(['dur','intro','outro','pace'], ()=>{ rememberTrackFields(); rebuildMotion(); curT=Math.min(curT, TL.total); });
/* ---- the two languages ---- */
function showLangs(){
  const d = new Date(2026, 7, 13, 14, 32);
  $('#uiLang').value = uiLang;
  $('#langEx').textContent = `${V('SPEED')} ${vfmt(62.5, 1)} km/h · ${V('MAX ALT.')} ${vfmt(1240)} m · ${vDate(d, { weekday:'long', day:'numeric', month:'long' })} · ${V('start')}, ${V('finish')}`;
}
function setUiLang(l){
  if (!LANGS[l]) return;
  uiLang = l; try { localStorage.setItem(UI_LANG, l); } catch(e){}
  if (!tracks.length) $('#videoLang').value = l;       // nothing open yet: the next project starts in this language
  DEFAULTS.videoLang = l; Ui.apply();
  // everything the code writes itself
  applyTheme(theme); syncLabels(); updateReopen(); updateProjectInfo(); updateCacheInfo(); renderTrackList(); renderScopes(); showTrackInfo(); updatePanelCounts(); updatePhotoInfo(); updateReelInfo();
  renderWpList(); renderRoadList(); renderPoiList(); renderNoteList(); renderMusicPanel(); Undo.relabel(); showLangs(); updateClock(); $('#chBig').textContent = tr`⤢ Larger map`; renderPreview();
}
$('#uiLang').onchange = ev => setUiLang(ev.target.value);
onChange(['videoLang'], () => {
  followVideoLang(); const e = activeEntry(); showLangs(); if (!e) return;
  fillTrackFields(e); reelDirty = true; renderWpList(); renderTrackList(); if (editing) refreshMarkers();
});
onChange(['units'], ()=>{ renderTrackList(); if (track){ renderWpList(); showTrackInfo(); } });
onChange(['terrain','relief','exag'], ()=>{ applyTerrain(); computeCameraTrackSafe(); invalidateOverview(); });
$('#basemap').addEventListener('change', ()=>{ saveSettings(); setBasemap($('#basemap').value); });

/* ---- transport ---- */
$('#play').onclick = ()=> setPlaying(!playing);
$('#rewind').onclick = ()=>{ setPlaying(false); curT=0; renderPreview(); };
$('#scrub').addEventListener('input', e=>{
  setPlaying(false); curT = (+e.target.value/1000)*TL.total; renderPreview();
});
document.addEventListener('keydown', e=>{
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
  if (e.code==='Space' && tab !== 'track'){ e.preventDefault(); setPlaying(!playing); }
  if (e.code==='PageUp' || e.code==='PageDown'){ e.preventDefault(); stepDay(e.code==='PageUp' ? -1 : 1); return; }
  if (tab === 'track') return;
  if (e.code==='ArrowLeft'){ setPlaying(false); curT=Math.max(0,curT-1); renderPreview(); }
  if (e.code==='ArrowRight'){ setPlaying(false); curT=Math.min(TL.total,curT+1); renderPreview(); }
  if (e.metaKey || e.ctrlKey) return;
  if (e.key.toLowerCase() === 'p' && !e.altKey && tab === 'video' && !e.repeat){
    if (picked && photos.includes(picked)) placeHere(picked); else toast(tr('Click a photo of the strip above the time bar first.'), true);
  }
});

/* ---- the shortcuts, the same everywhere ---- */
const KEYS = () => [
  [tr`Everywhere`, [['⌘S', tr`Save`], ['⌘Z / ⇧⌘Z', tr`Undo / redo`], ['1 … 9', tr`Go to a tab, in their order`], [tr('Page ↑ / Page ↓'), tr`Previous day / next day`], ['?', tr`This list`], [tr('Esc'), tr`Close, or stop what is in progress`]]],
  [tr`Photos & videos`, [['G', tr`Keep`], ['B', tr`Strip only`], ['F', tr`BestOf`], ['E', tr`Leave out`], ['← / →', tr`Previous / next (with ⇧: select several)`], [tr('⇧ click, ⌘ click'), tr`Select several`], ['T', tr`Sort the day / stops of the video`]]],
  [tr`Cutting a video`, [[tr`Space`, tr`Play / pause`], ['I / O', tr`Start here / end here`], ['S', tr`Split here`], [tr`Delete`, tr`Remove the extract`], ['M', tr`Play the edit`], [', / .', tr`0.1 s back / forward`]]],
  [tr`Preview`, [[tr`Space`, tr`Play / pause`], ['← / →', tr`1 s back / forward`], ['P', tr`Place the picked photo where the marker is`]]],
];
function showHelp(){
  const h = $('#help'); if (h.open){ h.close(); return; }
  const mk = (t, txt, ...k) => { const e = document.createElement(t); if (txt) e.textContent = txt; e.append(...k); return e; };
  const close = mk('button', tr`Close`); close.onclick = () => h.close();
  h.replaceChildren(mk('h2', tr`Keyboard shortcuts`), mk('div', '', ...KEYS().map(([name, L]) => mk('section', '', mk('h3', name), ...L.map(([k, what]) => mk('p', '', mk('kbd', k), mk('span', what)))))), close);
  h.onclick = ev => { if (ev.target === h) h.close(); }; h.showModal();
}
$('#helpBtn').onclick = showHelp;
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || $('#help').open && e.key !== '?') return;
  const el = document.activeElement; if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'INPUT' && !/^(checkbox|range|color|button)$/.test(el.type))) return;
  if (e.key === '?'){ e.preventDefault(); showHelp(); }
  else if (e.key === 'Escape' && $('#errs').lastChild) $('#errs').lastChild.remove();
  else if (/^Digit[1-9]$/.test(e.code) && !e.shiftKey){ const b = $$('.tab')[+e.code.slice(5) - 1]; if (b){ e.preventDefault(); b.click(); } }
});
$$('.tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
$('#trackSel').onchange = e => { const id = tracks.find(t => String(t.id) === e.target.value)?.id; e.target.blur(); if (id != null) activate(id); };
$('#plWhole').onclick = () => fitMap(400);
$$('#textSub button').forEach(b => b.onclick = () => {
  $('#textCol').classList.toggle('notes', b.dataset.sub === 'notes');
  $$('#textSub button').forEach(x => x.classList.toggle('on', x === b));
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && clickMode) setClickMode(null); });
/* ---- photos ---- */
$('#openPhotos').onclick = pickTrackFolder;
$('#photoUseGps').onclick = () => useGps(photos.filter(p => p.manual));
setupMediaDrop();
$('#photoByTime').onclick = () => { if (!photos.length) toast(tr('Load a photo folder first.'), true); else proposePhotoPositions(); };
$('#photoDirInput').addEventListener('change', e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  const a = activeEntry(), rel = files[0].webkitRelativePath;
  loadPhotos(files).then(() => { if (a && rel) a.mediaFolder = rel.split('/')[0]; });
});
$('#clearPhotos').onclick = () => {
  const e = activeEntry();
  if (!e || !e.media.length || exporting) return;
  releaseMedia(e.media);
  e.media = []; photos = e.media; e.savedMedia = []; e.expectedMedia = 0; e.mediaFolder = '';
  forgetDir(e);
  refreshPhotos(); renderTrackList();
  toast(tr('Track media removed (hand-placed positions remain remembered).'));
};
$('#wpToPoi').onclick = waypointsToPois;
$('#placeHere').onclick = () => {
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  const s = stateAt(track, frameAt(curT).d); addPoiAt(s.lon, s.lat);
};
$('#poiMap').onclick = () => {
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  if (clickMode && clickMode.type === 'poi'){ setClickMode(null); return; }
  mapTab();
  setClickMode({ type:'poi' });
};
$('#roadHere').onclick = addRoadHere;
$('#roadMap').onclick = () => {
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  if (clickMode && clickMode.type === 'road'){ setClickMode(null); return; }
  mapTab();
  setClickMode({ type:'road' });
};
$('#noteHere').onclick = addNoteHere;
$('#noteGap').onclick = nextGap;
$('#roadDetect').onclick = detectRoads;
/* ---- start / finish ---- */
$('#startName').addEventListener('input', ()=> syncEndpoint('start'));
$('#endName').addEventListener('input',  ()=> syncEndpoint('end'));

/* ---- project ---- */
$('#saveProject').onclick = saveProjectFlow;
/* ---- interface theme: auto (system) → light → dark ---- */
const THEMES = { auto:'◐ Auto', light:'☀ Light', dark:'☾ Dark' };
function applyTheme(t){
  const dark = t === 'dark' || (t === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeBtn').textContent = tr(THEMES[t]);
}
let theme = 'auto';
try { theme = THEMES[localStorage.getItem('gpxcine.theme')] ? localStorage.getItem('gpxcine.theme') : 'auto'; } catch(e){}
applyTheme(theme);
$('#themeBtn').onclick = () => {
  theme = { auto:'light', light:'dark', dark:'auto' }[theme];
  try { localStorage.setItem('gpxcine.theme', theme); } catch(e){}
  applyTheme(theme);
};
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (theme === 'auto') applyTheme('auto'); });
/* Collapsible bands: state remembered, and a counter on each summary. */
const PANELS = 'gpxcine.bands';
(() => {
  let st = {}; try { st = JSON.parse(localStorage.getItem(PANELS) || '{}'); } catch(e){}
  for (const d of $$('.pan')){
    const k = d.dataset.pan;
    if (typeof st[k] === 'boolean') d.open = st[k];
    d.addEventListener('toggle', () => {
      st[k] = d.open;
      try { localStorage.setItem(PANELS, JSON.stringify(st)); } catch(e){}
    });
  }
})();
/* The ground must not rush past: beyond about 14 pixels a frame, the eye sees jerks. */
const RUSH = 14;
function updateZoomHint(){
  const el = $('#zoomHint'), z = +$('#zoom').value; if (!el) return;
  const mpp = 40075016.686*Math.cos(track ? track.samples[0].lat*D2R : 0)/(512*2**z);
  const px = track ? track.total/TL.travelBase/(+$('#fps').value || 30)/mpp : 0, best = Math.max(11, Math.floor((z - Math.log2(px/RUSH))*10)/10);
  el.hidden = !(px > RUSH && best < z); if (el.hidden || +el.dataset.z === best) return;
  el.dataset.z = best;
  const b = document.createElement('button'); b.textContent = tr`Zoom ${best.toFixed(1)}`; b.style.cssText = 'padding:1px 7px;margin-left:4px';
  b.onclick = () => { $('#zoom').value = best; $('#zoom').dispatchEvent(new Event('input')); };
  el.replaceChildren(tr('The ground goes by very fast for this distance: farther away, the film is smoother.'), b);
}
function updatePanelCounts(){
  updateZoomHint();
  const e = activeEntry(), set = (k, v) => { const el = document.querySelector(`.cnt[data-cnt="${k}"]`); if (el) el.textContent = v || ''; };
  set('track', tracks.length ? tr`${tracks.length} track${tracks.length > 1 ? 's' : ''}` : '');
  set('spots', waypoints.length + (e && e.pois ? e.pois.length : 0) || '');
  set('roads', e && e.roads && e.roads.length ? String(e.roads.length) : '');
  set('notes', e && e.notes ? String(e.notes.filter(noteHasText).length || '') : '');
  const nv = photos.filter(p => p.kind === 'video').length, np = photos.length - nv;
  const na = e && e.music ? e.music.items.length : 0, nvo = e && e.voice ? e.voice.items.length : 0;
  const nr = reelOn() ? reelCount() : 0;
  set('media', [np ? `📷 ${np}` : '', nv ? `🎬 ${nv}` : '', nr ? `🎞 ${nr}` : '', na ? `🎵 ${na}` : '', nvo ? `🎙 ${nvo}` : ''].filter(Boolean).join(' '));
  updatePart(); const part = exportPart();
  set('export', track ? tr`${mmss(part ? part.b - part.a : TL.total)} · ${$('#fps').value} fps` : '');
}
initMusicTab();
TextTab.init();
if (document.fonts) document.fonts.load('700 40px Caveat').then(() => { if (!exporting) renderPreview(); }).catch(() => {});
$('#openProject').onclick = $('#wOpen').onclick = openProjectFlow;
$('#reopenProject').onclick = reopenLastProject;
updateReopen();
$('#projectFile').addEventListener('change', e=>{
  if (e.target.files.length) loadFiles(e.target.files);
  e.target.value='';
});
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's'){ e.preventDefault(); saveProjectFlow(); }
});

/* ---- export ---- */
$('#export').onclick = () => exportDay();
$('#expRun').onclick = exportDays;
$('#expAll').onclick = () => { tracks.forEach(e => ticked.add(e)); renderQueue(); };
$('#expNone').onclick = () => { ticked.clear(); renderQueue(); };
$('#expNew').onclick = () => { const s = daySigs(); ticked.clear(); tracks.forEach(e => { if (!e.exported || e.exported.sig && s.get(e) !== e.exported.sig) ticked.add(e); }); renderQueue(); };
$('#dayPrev').onclick = () => stepDay(-1); $('#dayNext').onclick = () => stepDay(1);
$('#prefetch').onclick = runPrefetch;
$('#tilesClear').onclick = clearTiles;
setInterval(updateCacheInfo, 1500);
$('#cancelExport').onclick = ()=>{ cancelFlag=true; $('#cancelExport').disabled=true; };

/* ---- the frame keeps exactly 16:9, the map follows at scale ---- */
const vp=$('#viewport'), wrap=$('#vpWrap'), scaler=$('#mapScaler');
function layout(){
  const r = wrap.getBoundingClientRect(), css = (el, o) => Object.assign(el.style, o);
  if (docked){
    if (r.width < 20 || r.height < 20) return;
    css(vp, { width:'100%', height:'100%' }); css(scaler, { width:'100%', height:'100%', transform:'none' });
    map.resize(); if (editing && mapWhole) fitMap(); return;
  }
  const w = Math.max(160, Math.min(r.width, r.height*W/H));
  css(vp, { width:w + 'px', height:w*H/W + 'px' }); css(scaler, { width:'', height:'', transform:`scale(${w/W})` });
  if (map.getContainer().clientWidth === W && map.transform.width !== W) map.resize();
}
new ResizeObserver(layout).observe(wrap);
layout();

$('#videoLang').value = uiLang;                        // a new project speaks like the interface, until told otherwise
DEFAULTS = collectSettings();
restoreSettings();
renderWpList();
renderPreview();
window.addEventListener('beforeunload', e => { saveSettings(); Keep.leaving(e); });
document.body.classList.add('tab-video', 'empty'); setTab('track');      // first, choose the day
Keep.start();
Undo.init();
autoReopen();
