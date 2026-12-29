"use strict";
/* ======================================================================== */
/*  GPX LOADING                                                             */
/* ======================================================================== */
function snapToTrack(lon, lat, tk=track){
  let best=0, bd=Infinity;
  const S=tk.hooks;
  for (let i=0;i<S.length;i++){
    const dx=(S[i].lon-lon)*Math.cos(lat*D2R), dy=S[i].lat-lat;
    const dd=dx*dx+dy*dy;
    if (dd<bd){ bd=dd; best=i; }
  }
  const s=S[best];
  return { d:s.d, lon:s.lon, lat:s.lat, far: haversine({lon,lat},{lon:s.lon,lat:s.lat}) > 150 };
}

/* ---------------------------------------------------------------------------
   Several tracks can be loaded; only one is “active”: it is the one the
   camera follows and that gets exported. Each track keeps its own
   waypoints, title, subtitle, duration and start/finish names; the
   globals `track` and `waypoints` always refer to those of the active track.
--------------------------------------------------------------------------- */
let tracks = [], activeId = null, nextTrackId = 1, projectBase = null;
const activeEntry = () => tracks.find(t => t.id === activeId) || null;
const curRoads = () => { const e = activeEntry(); return e ? (e.roads || (e.roads = [])) : []; };
/* Notes: text written by the user, tied to a km of the track.
   style 'band' = caption strip (the marker keeps moving), 'card' = story card (the marker stops). */
const curNotes = () => { const e = activeEntry(); return e ? (e.notes || (e.notes = [])) : []; };
/* Points of interest: signs placed anywhere, not tied to the track. */
/* Ready-made sign styles, after the road signs you see out there: a locality
   (yellow, black text), a road number (blue, white), a service such as a shop
   or a filling station (green, white) and a viewpoint or other sight (brown,
   white — the usual color for tourist signs). A direction sign is an arrow
   pointing left or right on the screen, or (aim) toward a point of the map:
   it then turns with the camera, like a real one at a crossroads. The border always takes the
   text color. “Custom” keeps the two swatches as they are. */
const POI_TYPES = {
  town:      { label:'Town',      bg:'#f2d02f', fg:'#111111' },
  road:      { label:'Road',      bg:'#2f62b0', fg:'#ffffff' },
  service:   { label:'Service',   bg:'#0f6b3f', fg:'#ffffff' },
  viewpoint: { label:'Viewpoint', bg:'#6d4326', fg:'#ffffff' },
  left:      { label:'← Direction', bg:'#f2d02f', fg:'#111111', arrow:-1 },
  right:     { label:'→ Direction', bg:'#f2d02f', fg:'#111111', arrow:1 },
  aim:       { label:'↗ Toward a road', bg:'#f2d02f', fg:'#111111', arrow:1 },
  custom:    { label:'Custom' }
};
const poiArrow = q => POI_TYPES[q.type]?.arrow || 0;      // -1: arrow to the left, 1: to the right, 0: plain sign
const aimOf = q => q.type === 'aim' && q.aim ? q.aim : null;      // [lon, lat]
const cleanAim = a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) && Math.abs(a[0]) <= 180 && Math.abs(a[1]) <= 85 ? a.slice() : null;
const POI_BG = POI_TYPES.town.bg, POI_FG = POI_TYPES.town.fg;
const curPois = () => { const e = activeEntry(); return e ? (e.pois || (e.pois = [])) : []; };
const noteHasText = n => !!((n.title || '').trim() || (n.text || '').trim());
const activeNotes = () => curNotes().filter(noteHasText).slice().sort((a, b) => a.d - b.d);
/* Reading time: about 3 words per second for a strip, a bit slower for a card. */
function noteAutoDur(n){
  const words = `${n.title || ''} ${n.text || ''}`.split(/\s+/).filter(Boolean).length;
  return n.style === 'card' ? clamp(2 + words/2.5, 4, 25) : clamp(1.5 + words/3, 3, 15);
}
const noteDur = n => Number.isFinite(n.dur) && n.dur > 0 ? n.dur : noteAutoDur(n);

function defaultSubtitle(tk, withGain, l = vLang(), old){
  const d0 = tk.timed ? new Date(tk.t0) : null, dd = U.dist(tk.total), o = { day:'numeric', month:'long', year:'numeric' };
  return [d0 ? (old ? d0.toLocaleDateString(LANGS[l], o) : vDate(d0, o, l)) : null,
          `${nf(LANGS[l], 1).format(dd.v)} ${dd.u}`,
          withGain && tk.hasEle ? `${nf(LANGS[l], 0).format(tk.gain)} m ${V('gain', l)}` : null].filter(Boolean).join(' · ');
}
/* Subtitle still at a default value (either language, or an older one with elevation gain)? */
const isDefaultSubtitle = (sub, tk) => Object.keys(LANGS).some(l => [false, true].some(g => [false, true].some(old => defaultSubtitle(tk, g, l, old) === sub)));
const defaultDur = tk => clamp(Math.round(tk.total/1000*4), 20, 120);   // ~4 s per km
const cleanColor = c => /^#[0-9a-f]{6}$/i.test(c||'') ? c : null;
/* Projects saved before section colors moved from the waypoints to the roads:
   each colored waypoint becomes (or colors) a road starting at the same km,
   with no name — nothing new is shown, the colors are simply kept. */
function migrateWpColors(e){
  for (const w of e.waypoints){
    if (!w.color || w.kind === 'end') continue;
    let r = e.roads.find(x => Math.abs(x.d - w.d) < 1);
    if (!r){ r = { d:w.d, name:'', color:null, lat:w.lat, lon:w.lon }; e.roads.push(r); }
    if (!r.color) r.color = w.color;
    w.color = null;
  }
  e.roads.sort((a, b) => a.d - b.d);
}

/* Names of the start and the finish left at a default: they follow the language of the video. */
const modernName = n => { for (const k of ['start', 'finish']) for (const l in VIDEO) if (VIDEO[l][k] === n) return V(k); return n; };
/* The language of the video has changed: what the app wrote by itself follows, what was typed stays. */
function followVideoLang(L = tracks){
  for (const e of L){
    if (isDefaultSubtitle(e.subtitle, e.track)) e.subtitle = defaultSubtitle(e.track);
    e.startName = modernName(e.startName); e.endName = modernName(e.endName);
    for (const w of e.waypoints) if (w.kind) w.name = modernName(w.name);
  }
}
/* Creates a track from GPX text. `saved` replays a project track. */
function buildEntry(text, filename, saved){
  const g  = parseGPX(text);
  const tk = buildTrack(g.points);
  const e  = { id:nextTrackId++, gpxText:text, gpxName:filename || 'trace.gpx', g, track:tk, media:[], expectedMedia:0, savedMedia:[], mediaFolder:'' };
  if (saved){
    e.waypoints = (saved.waypoints || []).map(w=>{
      const d = clamp(+w.d || 0, 0, tk.total), s = stateAt(tk, d);
      // exact position if it was saved (GPX waypoint away from the track)
      const own = Number.isFinite(w.lat) && Number.isFinite(w.lon);
      return { name:(w.kind ? modernName(w.name) : w.name) || 'Point', d, lon: own ? w.lon : s.lon, lat: own ? w.lat : s.lat, kind:w.kind || null, color:cleanColor(w.color) };
    }).sort((a,b)=>a.d-b.d);
    e.roads = (Array.isArray(saved.roads) ? saved.roads : []).map(r => {
      const d = clamp(+r.d || 0, 0, tk.total), s = stateAt(tk, d);
      return { d, name:String(r.name ?? ''), color:cleanColor(r.color), lat:Number.isFinite(r.lat) ? r.lat : s.lat, lon:Number.isFinite(r.lon) ? r.lon : s.lon };
    }).sort((a,b)=>a.d-b.d);
    migrateWpColors(e);                                  // colors used to live on the waypoints
    e.pois = (Array.isArray(saved.pois) ? saved.pois : []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon))
      .map(p => ({ lat:p.lat, lon:p.lon, name:String(p.name ?? ''), type:POI_TYPES[p.type] ? p.type : 'custom', aim:cleanAim(p.aim),
                   bg:cleanColor(p.bg) || POI_BG, fg:cleanColor(p.fg) || POI_FG }));
    e.notes = (Array.isArray(saved.notes) ? saved.notes : []).map(n => {
      const d = clamp(+n.d || 0, 0, tk.total), s = stateAt(tk, d);
      return { d, lat:Number.isFinite(n.lat) ? n.lat : s.lat, lon:Number.isFinite(n.lon) ? n.lon : s.lon,
               style:n.style === 'card' ? 'card' : 'band', title:String(n.title ?? ''), text:String(n.text ?? ''),
               dur:Number.isFinite(n.dur) && n.dur > 0 ? n.dur : null };
    }).sort((a,b)=>a.d-b.d);
    e.savedMedia  = Array.isArray(saved.media) ? saved.media : [];
    e.music       = musicFromSaved(saved.music);
    e.voice       = voiceFromSaved(saved.voice);
    e.script      = scriptFromSaved(saved.script);
    e.mediaFolder = saved.mediaFolder || '';
    e.wait        = saved.wait === true;
    e.own         = saved.own && typeof saved.own === 'object' ? Object.fromEntries(Object.entries(saved.own).filter(([id]) => PER_DAY().includes(id))) : {};
    e.exported    = saved.exported && saved.exported.at ? { at:String(saved.exported.at), sig:String(saved.exported.sig || '') } : null;
    e.info        = saved.info && Number.isFinite(saved.info.total) ? saved.info : null;      // what the board of the days shows before the day is opened
    e.title     = saved.title ?? (g.name || '');
    e.subtitle  = saved.subtitle == null || isDefaultSubtitle(saved.subtitle, tk) ? defaultSubtitle(tk) : saved.subtitle;
    e.endSubtitle = saved.endSubtitle ?? '';
    e.bestTitle = String(saved.bestTitle ?? '');
    e.dur       = +saved.dur || defaultDur(tk);
    e.startName = modernName(saved.startName ?? 'Start');
    e.endName   = modernName(saved.endName ?? 'Finish');
  } else {
    e.waypoints = g.waypoints.map(w=>{
      const s = snapToTrack(w.lon, w.lat, tk);
      return { name:w.name || 'Point', d:s.d, lon: s.far?w.lon:s.lon, lat: s.far?w.lat:s.lat, kind:null, color:null };
    }).sort((a,b)=>a.d-b.d);
    e.roads     = [];
    e.pois      = [];
    e.notes     = [];
    e.music     = musicFromSaved();
    e.voice     = voiceFromSaved();
    e.script    = scriptFromSaved();
    e.title     = (g.name || e.gpxName.replace(/\.gpx$/i,'')).trim();
    e.subtitle  = defaultSubtitle(tk);
    e.endSubtitle = '';
    e.dur       = defaultDur(tk);
    e.wait      = true;                                  // its photos wait for a choice
    e.startName = V('start');
    e.endName   = V('finish');
    adoptEndpoints(e);
  }
  return e;
}

/* A <wpt> at one end becomes the start/finish marker and gives it
   its name; otherwise the marker is created with the suggested name. */
function adoptEndpoints(e){
  const tk = e.track, tol = clamp(tk.total*0.01, 25, 200);
  for (const kind of ['start','end']){
    const target = kind==='start' ? 0 : tk.total, key = kind==='start' ? 'startName' : 'endName';
    const near = e.waypoints.find(w => !w.kind && Math.abs(w.d-target) <= tol);
    if (near){ near.kind = kind; e[key] = near.name; }
    else {
      const s = stateAt(tk, target);
      e.waypoints.push({ name:e[key], d:target, lon:s.lon, lat:s.lat, kind, color:null });
    }
  }
  e.waypoints.sort((a,b)=>a.d-b.d);
}

/* Makes a track active: the camera, panel and preview switch to it. */
function activate(id){
  const e = tracks.find(t => t.id === id);
  if (!e || exporting) return;
  const inMap = editing && dockAt;
  if (inMap){ setEditing(false); dockMap(''); }
  setPlaying(false);
  pauseAllVideos();
  if (activeEntry()) absorbSettings();                 // what the fields hold belongs to the day being left
  activeId = id; fillSettings(e); track = e.track; waypoints = e.waypoints; photos = e.media;
  fillTrackFields(e);
  syncLabels(); applyTerrain(); rebuildMotion();
  lastDoneIdx=-1; invalidateOverview(); curT=0;
  mini = null; scheduleMinimap();
  pushRoute(); renderWpList(); renderRoadList(); renderPoiList(); renderNoteList(); showTrackInfo(); renderTrackList();
  updatePhotoInfo(); renderPhotoStrip(); makeThumbs();
  if (inMap){ dockMap(inMap); setEditing(true); drawHere(); if (tab === 'choose') ChooseTab.render(); }
  loadExtras(e);
  if (tab === 'music') renderMusicPanel();
  if (tab === 'text') renderTextPanel();
  renderPreview(); refreshPreviewSoon();
}
function clearActive(){
  if (!TRACKLESS.includes(tab)) setTab('track');
  setPlaying(false);
  pauseAllVideos();
  if (activeEntry()) absorbSettings();
  activeId = null; fillSettings(null); track = null; waypoints = []; photos = []; warp = null; photoPlan = []; planBest(); photoLinkCache = new Map();
  renderPhotoStrip(); updatePhotoInfo();
  $('#title').value = ''; $('#subtitle').value = ''; $('#endSubtitle').value = '';
  pushRoute();
  if (map.getSource('done')) map.getSource('done').setData(EMPTY);
  renderWpList(); renderRoadList(); renderPoiList(); renderNoteList(); renderTrackList(); updateClock();
  picked = null; renderMediaLane();
  $('#trackInfo').textContent = tr('No track loaded.');
  renderPreview();
}
function removeTrack(id){
  if (exporting) return;
  const i = tracks.findIndex(t => t.id === id);
  if (i < 0) return;
  const gone = tracks[i];
  if (!confirm(tr`Remove “${gone.title || gone.gpxName}” from the project? Its places, notes and choices go with it. Your files stay on the computer.`)) return;
  pauseAllVideos();                                    // its files stay in memory: Undo can bring it back
  tracks.splice(i, 1);
  Keep.trackRemoved(gone);
  if (id !== activeId){ pushRoute(); renderTrackList(); renderPreview(); return; }
  if (tracks.length) activate(tracks[Math.min(i, tracks.length-1)].id);
  else clearActive();
}
/* Per-track fields are copied into its entry on every edit. */
const TRACK_FIELDS = ['title', 'subtitle', 'endSubtitle', 'dur', 'startName', 'endName'];
const TRACK_OPTIONS = ['wait', 'own', 'bestTitle'];                  // kept by the entry alone, not by a field of the panel
function fillTrackFields(e){
  for (const k of TRACK_FIELDS) $('#' + k).value = e[k] ?? '';
}
function rememberTrackFields(){
  const e = activeEntry(); if (!e) return;
  e.title = $('#title').value;          e.subtitle = $('#subtitle').value;
  e.endSubtitle = $('#endSubtitle').value;
  e.dur = +$('#dur').value;
  e.startName = $('#startName').value; e.endName = $('#endName').value;
}
