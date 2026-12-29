"use strict";
/* ---- tabs ---- */
/* The one map of the page renders the video at 1920 × 1080, scaled down. In
   the Photos & videos tab it sits beside the photos, at the size of its box; it
   takes its video size back on leaving. */
let dockAt = '';                                // tab whose box the interactive map fills ('' : the preview)
function dockMap(at){
  if (at === dockAt) return;
  if (!docked) getOverview();                  // the video's framing is worked out at the video's size
  dockAt = at; docked = !!at;
  wrap.classList.toggle('docked', docked);
  $(at === 'choose' ? '#chMap' : '#work').prepend(wrap);
  layout();
}
/* The playhead on the map of the Places & roads tab: “At playhead” adds things there. */
let hereMark = null;
function drawHere(){
  if (hereMark && (tab !== 'places' || !track)){ hereMark.remove(); hereMark = null; }
  if (tab !== 'places' || !track || !editing) return;
  const s = stateAt(track, frameAt(curT).d);
  if (!hereMark){ const el = document.createElement('div'); el.className = 'here-marker'; hereMark = new maplibregl.Marker({ element:el }).setLngLat([s.lon, s.lat]).addTo(map); }
  hereMark.setLngLat([s.lon, s.lat]);
}
let mapWhole = false;                           // showing the whole track, until the user moves the map
function fitMap(ms = 0){
  if (!track) return;
  mapWhole = true;
  map.fitBounds(track.bounds, { padding:{ top:34, bottom:44, left:40, right:40 }, bearing:0, pitch:0, maxZoom:16.5, duration:ms });
}
for (const n of ['dragstart', 'zoomstart']) map.on(n, ev => { if (ev.originalEvent) mapWhole = false; });
const mapFar = () => $('#viewport').classList.toggle('far', editing && map.getZoom() < 9.5);
map.on('zoom', mapFar);
/* Close to the track on the screen, a click or a drop means the track itself. */
function nearTrack(lon, lat){
  const s = snapToTrack(lon, lat), a = map.project([lon, lat]), b = map.project([s.lon, s.lat]);
  return Math.hypot(a.x - b.x, a.y - b.y) < 10 ? s : { lon, lat };
}
let tab = 'video';
const MAP_TABS = ['choose', 'places'], TRACKLESS = ['track', 'video', 'look', 'export', 'config'];
function setTab(t){
  if (t === tab || exporting) return;
  if (!TRACKLESS.includes(t) && !track){ toast(tr('Load a GPX track first.'), true); return; }
  if (clickMode) setClickMode(null);
  if (tab === 'choose') ChooseTab.leave();
  if (tab === 'text') TextTab.leave();
  document.body.classList.remove('tab-' + tab); document.body.classList.add('tab-' + t);
  tab = t;
  $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  setPlaying(false);
  dockMap(MAP_TABS.includes(t) ? t : '');
  setEditing(MAP_TABS.includes(t));
  drawHere();
  if (t === 'choose') ChooseTab.enter();
  if (t === 'text') requestAnimationFrame(() => { layout(); renderTextPanel(); renderPreview(); });
  if (t === 'music') requestAnimationFrame(() => { layout(); renderMusicPanel(); renderPreview(); });
  if (t === 'track' || t === 'export') renderTrackList();
  if (t === 'config') showLangs();
  if (['track', 'look', 'export', 'video', 'config'].includes(t)){ layout(); if (t === 'video') renderPhotoStrip(); renderPreview(); refreshPreviewSoon(); }
}
/* What the lists of the Places & roads tab do on the map. */
const mapTab = () => { if (!editing) setTab('places'); };
