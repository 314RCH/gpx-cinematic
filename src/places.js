"use strict";
/* ======================================================================== */
/*  ROADS                                                                   */
/* ======================================================================== */
function roadTime(d){ return TL.intro + progressForDistance(d)*TL.travel; }
function renderRoadList(){
  updatePanelCounts();
  const ul = $('#roadList'); if (!ul) return;
  ul.innerHTML = '';
  const rs = curRoads(), cur = track ? roadIndexAt(frameAt(curT).d) : -1;
  rs.forEach((r, i) => {
    const li = document.createElement('li');
    if (i === cur) li.className = 'cur';
    const go = document.createElement('button');
    go.className = 'go'; go.textContent = '▸'; go.title = tr('Go to the start of this road');
    go.onclick = () => { setPlaying(false); curT = Math.min(TL.total, roadTime(r.d) + 0.7); renderPreview(); renderRoadList(); };
    const name = document.createElement('input');
    name.type = 'text'; name.value = r.name; name.placeholder = tr('(nothing shown)');
    name.oninput = () => { r.name = name.value; if (!exporting) renderPreview(); };
    name.onchange = () => { if (editing) refreshRoadMarkers(); };
    const km = document.createElement('input');
    km.type = 'text'; km.className = 'km'; km.value = fmt(U.dist(r.d).v, 2);
    km.onchange = () => {
      const v = parseFloat(km.value.replace(',', '.'));
      if (Number.isFinite(v)){
        r.d = clamp(U.imperial ? v*1609.344 : v*1000, 0, track.total);
        const s = stateAt(track, r.d); r.lat = s.lat; r.lon = s.lon;
        rs.sort((a, b) => a.d - b.d); lastDoneIdx = -1; renderRoadList(); refreshRoadMarkers();
        showRoad(r);                       // follow the change on screen
      } else km.value = fmt(U.dist(r.d).v, 2);
    };
    const unit = document.createElement('span');
    unit.textContent = U.dist(0).u; unit.style.cssText = 'color:#8b97ad;font-size:13px';
    const del = document.createElement('button');
    del.className = 'del'; del.textContent = '×'; del.title = tr('Delete');
    del.onclick = () => { rs.splice(i, 1); lastDoneIdx = -1; renderRoadList(); refreshRoadMarkers(); renderPreview(); };
    // color of the track from this road on
    const tail = [];
    const sw = document.createElement('input');
    sw.type = 'color'; sw.className = 'wc' + (r.color ? '' : ' inh');
    sw.value = r.color || colorAt(r.d);
    sw.title = r.color ? tr('Track color from this road on') : tr('Color inherited from the previous section — click to pick one');
    sw.oninput = () => { r.color = sw.value; sw.classList.remove('inh'); lastDoneIdx = -1; if (!exporting) renderPreview(); };
    sw.onchange = () => { renderRoadList(); if (editing){ refreshMarkers(); refreshRoadMarkers(); } };
    tail.push(sw);
    if (r.color){
      const rst = document.createElement('button');
      rst.className = 'rst'; rst.textContent = '↺'; rst.title = tr('Revert to the inherited color');
      rst.onclick = () => { r.color = null; lastDoneIdx = -1; renderRoadList(); if (editing){ refreshMarkers(); refreshRoadMarkers(); } renderPreview(); };
      tail.push(rst);
    }
    const pin = document.createElement('button');
    pin.className = 'go'; pin.textContent = '📍'; pin.title = tr('Set this road’s start by clicking the map');
    pin.onclick = () => { mapTab(); setClickMode({ type:'roadMove', road:r }); };
    li.append(go, name, km, unit, ...tail, pin, del); ul.appendChild(li);
  });
  if (!rs.length) ul.innerHTML = `<li style="border:none;background:none;color:#8b97ad;font-size:13px;padding:2px 0">${tr('No roads entered.')}</li>`;
}
/* A road placed by clicking the map (Photos & videos tab). */
function addRoadAt(lon, lat){
  if (!track) return;
  const sn = snapToTrack(lon, lat), rs = curRoads();
  const r = { d:sn.d < 1 ? 0 : sn.d, name:'', color:null, lat:sn.lat, lon:sn.lon };
  rs.push(r); rs.sort((a, b) => a.d - b.d);
  lastDoneIdx = -1; renderRoadList(); refreshRoadMarkers(); renderPreview();
  const li = $('#roadList').children[rs.indexOf(r)];
  if (li){ { const d = li.closest('details'); if (d) d.open = true; } li.scrollIntoView({ block:'nearest' }); li.querySelector('input[type=text]').focus(); }
}
function moveRoadTo(r, lon, lat){
  const sn = snapToTrack(lon, lat);
  r.d = sn.d; r.lat = sn.lat; r.lon = sn.lon;
  curRoads().sort((a, b) => a.d - b.d);
  lastDoneIdx = -1; renderRoadList(); refreshRoadMarkers(); showRoad(r);
  toast(tr`“${r.name || tr`road`}” moved to km ${fmt(U.dist(r.d).v, 1)}`);
}
/* Shows where a road now starts: on the interactive map, recenter on it and
   keep the user's zoom, heading and tilt; in the video tab, move the
   playhead there instead. */
function showRoad(r){
  if (editing) mapWhole = false, map.easeTo({ center:[r.lon, r.lat], duration:400 });
  else { setPlaying(false); curT = Math.min(TL.total, roadTime(r.d) + 0.7); }
  renderPreview();
}
function addRoadHere(){
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  const rs = curRoads(), d = frameAt(curT).d;
  let r = rs.find(x => Math.abs(x.d - d) < 1);
  if (!r){
    const s = stateAt(track, d);
    r = { d: d < 1 ? 0 : d, name:'', color:null, lat:s.lat, lon:s.lon };
    rs.push(r); rs.sort((a, b) => a.d - b.d);
  }
  renderRoadList();
  const li = $('#roadList').children[rs.indexOf(r)];
  if (li){ const inp = li.querySelector('input[type=text]'); inp.focus(); inp.select(); }
}

/* ---- places: one list ----
   Two kinds of data underneath, saved apart: the waypoints (pins tied to a km,
   among them the start and the finish) and the signs, placed anywhere. */
const isPin = q => waypoints.includes(q);
const wasPlace = new WeakMap();                  // what a place was before its kind changed, to go back to it
function placesMoved(){
  wpTimesDirty = true;
  renderPlaces(); if (editing){ refreshMarkers(); refreshPoiMarkers(); } renderPreview();
}
function renderPlaces(){
  updatePanelCounts(); ChooseTab.badges(); if (tab === 'choose') ChooseTab.placesChanged();
  const ul = $('#placeList'); ul.replaceChildren();
  const pins = waypoints.filter(w => !w.kind);
  $('#wpToPoi').hidden = pins.length < 2; $('#wpToPoi').textContent = tr`→ Turn the ${pins.length} pins into signs`;
  if (!track) return;
  const mid = [...pins.map(q => ({ q, d:q.d })), ...curPois().map(q => ({ q, d:snapToTrack(q.lon, q.lat).d }))].sort((a, b) => a.d - b.d);
  ul.append(endRow('start'), ...mid.map(x => placeRow(x.q)), endRow('end'));
}
const renderWpList = renderPlaces, renderPoiList = renderPlaces;      // the connector calls them by these names
const placeEl = (t, o) => Object.assign(document.createElement(t), o);
function endRow(kind){
  const w = endpointWp(kind), li = placeEl('li', {}), what = kind === 'start' ? tr`Start` : tr`Finish`; li._src = w;
  const name = placeEl('input', { type:'text', value:w ? w.name : '', placeholder:tr`${what} (not shown)` });
  name.setAttribute('aria-label', what);
  name.oninput = () => { if (!w) return; w.name = endpointInput(kind).value = name.value; rememberTrackFields(); if (!exporting) renderPreview(); };
  name.onchange = () => { endpointInput(kind).value = name.value.trim(); if (!w || !name.value.trim()) syncEndpoint(kind); else { refreshMarkers(); ChooseTab.badges(); } };
  li.append(placeEl('span', { className:'pin', textContent:kind === 'start' ? '▶' : '⏹', title:what }), name, placeEl('span', { className:'un', textContent:what }));
  return li;
}
function placeRow(q){
  const pin = isPin(q), li = placeEl('li', {}); li._src = q;
  const go = placeEl('button', { className:'go', textContent:'▸', title:tr('Center the map on this place') });
  go.onclick = () => { mapTab(); mapWhole = false; map.easeTo({ center:[q.lon, q.lat], zoom:Math.max(map.getZoom(), 13), duration:500 }); };
  const name = placeEl('input', { type:'text', value:q.name, placeholder:tr('Name') });
  name.oninput = () => { q.name = name.value; if (!exporting) renderPreview(); };
  name.onchange = () => { if (editing){ refreshMarkers(); refreshPoiMarkers(); } };
  const ty = placeEl('select', { className:'ty', title:tr('How it shows in the video') });
  for (const [k, v] of Object.entries(POI_TYPES)) ty.add(new Option(tr(v.label), k, false, !pin && (q.type || 'custom') === k));
  ty.add(new Option(tr('Pin on track'), 'pin', false, pin));
  ty.onchange = () => setPlaceKind(q, ty.value);
  li.append(go, name, ty);
  if (pin){
    const km = placeEl('input', { type:'text', className:'km', value:fmt(U.dist(q.d).v, 2), title:tr('Position along the track') });
    km.onchange = () => {
      const v = parseFloat(km.value.replace(',', '.'));
      if (!Number.isFinite(v)){ km.value = fmt(U.dist(q.d).v, 2); return; }
      q.d = clamp(U.imperial ? v*1609.344 : v*1000, 0, track.total);
      const s = stateAt(track, q.d); q.lon = s.lon; q.lat = s.lat;
      waypoints.sort((a, b) => a.d - b.d); placesMoved();
    };
    li.append(km, placeEl('span', { className:'un', textContent:U.dist(0).u }));
  } else for (const [key, title] of [['bg', tr('Background color')], ['fg', tr('Text color')]]){
    const c = placeEl('input', { type:'color', className:'wc', value:q[key] || (key === 'bg' ? POI_BG : POI_FG), title });
    c.oninput = () => { q[key] = c.value; if (!poiArrow(q)) q.type = 'custom'; if (!exporting) renderPreview(); };
    c.onchange = placesMoved;
    li.append(c);
  }
  if (!pin && poiArrow(q)){
    const aim = placeEl('button', { className:'go', textContent:'🎯', title:tr('Aim it: click the road it shows on the map') });
    aim.onclick = () => aimPlace(q); li.append(aim);
  }
  const at = placeEl('button', { className:'go', textContent:'📍', title:tr('Set its place by clicking the map') });
  at.onclick = () => { mapTab(); setClickMode({ type:'poiMove', poi:q }); };
  const del = placeEl('button', { className:'del', textContent:'×', title:tr('Delete') });
  del.onclick = () => { const L = isPin(q) ? waypoints : curPois(); L.splice(L.indexOf(q), 1); placesMoved(); };
  li.append(at, del);
  return li;
}
function focusPlace(q){
  const li = [...$('#placeList').children].find(x => x._src === q); if (!li) return;
  const d = li.closest('details'); if (d) d.open = true;
  li.scrollIntoView({ block:'nearest' }); li.querySelector('input[type=text]').focus();
}
/* The next click on the map says where a direction sign points. */
function aimPlace(q){
  mapTab();
  if (!map.getBounds().contains([q.lon, q.lat]) || map.getZoom() < 11){ mapWhole = false; map.jumpTo({ center:[q.lon, q.lat], zoom:Math.max(map.getZoom(), 13) }); }
  setClickMode({ type:'poiAim', poi:q });
}
function aimAt(q, lon, lat){
  if (!poiArrow(q)) return;
  q.aim = [lon, lat]; q.type = 'aim'; placesMoved();
}
/* A sign becomes a pin at the nearest point of the track, and back. */
function setPlaceKind(q, kind){
  const T = POI_TYPES[kind], old = wasPlace.get(q);
  if (kind === 'pin'){
    const s = snapToTrack(q.lon, q.lat), w = { name:q.name, d:s.d, lon:s.lon, lat:s.lat };
    curPois().splice(curPois().indexOf(q), 1); waypoints.push(w); waypoints.sort((a, b) => a.d - b.d); wasPlace.set(w, { q, d:s.d });
  } else if (isPin(q)){
    const back = old && Math.abs(old.d - q.d) < 1 ? old.q : q;      // not moved meanwhile: its exact spot, even off the track
    waypoints.splice(waypoints.indexOf(q), 1);
    curPois().push({ lat:back.lat, lon:back.lon, name:q.name, type:kind, aim:back.aim || null, bg:T.bg || back.bg || '#1a2130', fg:T.fg || back.fg || '#ffffff' });
  } else { const turned = T.arrow && poiArrow(q); q.type = kind; if (T.bg && !turned){ q.bg = T.bg; q.fg = T.fg; } }
  placesMoved();
  if (kind === 'aim'){ const s = curPois().find(x => x === q) || curPois().at(-1); if (!s.aim) aimPlace(s); }
}
function movePlace(q, lon, lat){
  if (isPin(q)){ const s = snapToTrack(lon, lat); Object.assign(q, { d:s.d, lon:s.lon, lat:s.lat }); waypoints.sort((a, b) => a.d - b.d); }
  else { q.lon = lon; q.lat = lat; }
  placesMoved();
}
function addPoiAt(lon, lat, focus){
  if (!track) return;
  const poi = { lon, lat, name:'', type:'town', bg:POI_TYPES.town.bg, fg:POI_TYPES.town.fg };
  curPois().push(poi); placesMoved();
  if (focus !== false) focusPlace(poi);
  return poi;
}
/* Signs on the interactive map: what you see is what the video shows. */
let poiMarkers = [];
function refreshPoiMarkers(){
  poiMarkers.forEach(m => m.remove()); poiMarkers = [];
  if (!editing || !track) return;
  for (const poi of curPois()){
    const el = document.createElement('div');
    const aim = aimOf(poi), turn = aim ? bearingDeg({ lon:poi.lon, lat:poi.lat }, { lon:aim[0], lat:aim[1] }) : 0;      // 0: north
    const dir = aim ? (turn > 180 ? -1 : 1) : poiArrow(poi);
    el.className = 'poi-marker' + (dir ? dir > 0 ? ' arrow' : ' arrow left' : '');
    el.style.background = poi.bg || POI_BG; el.style.color = poi.fg || POI_FG;
    el.textContent = (poi.name || '').trim() || '▪';
    el.title = (poi.name || tr`sign`) + tr(' — drag to move it');
    const m = new maplibregl.Marker({ element:el, draggable:true, anchor:aim ? 'center' : 'bottom', ...(aim ? { rotationAlignment:'map', rotation:dir > 0 ? turn - 90 : turn - 270 } : {}) }).setLngLat([poi.lon, poi.lat]).addTo(map);
    m.on('dragend', () => { const p = m.getLngLat(); movePlace(poi, p.lng, p.lat); });
    el.addEventListener('click', ev => { ev.stopPropagation(); if (tab === 'places') focusPlace(poi); });
    poiMarkers.push(m);
  }
}

/* ---- notes ---- */
let noteTimer = 0;
function notesChanged(now){
  clearTimeout(noteTimer);
  const go = () => { rebuildMotion(); curT = Math.min(curT, TL.total); if (!exporting) renderPreview(); if (tab === 'music') drawMusicTimeline(true); };
  if (now) go(); else noteTimer = setTimeout(go, 350);
}
function renderNoteList(){
  updatePanelCounts();
  const ul = $('#noteList'); if (!ul) return;
  ul.innerHTML = '';
  const ns = curNotes();
  ns.forEach((n, i) => {
    const li = document.createElement('li');
    li.innerHTML = trh`<div class="nr">
        <button class="go" title="Go to this note">▸</button>
        <select class="st"><option value="band">Caption</option><option value="card">Story card</option></select>
        km <input class="km" type="text">
        <span class="sp"></span>
        <input class="du" type="text" placeholder="auto" title="Reading time (s) — empty: from the length of the text"> s
        <button class="del" title="Delete">×</button></div>
      <input class="ti" type="text" placeholder="Title (optional)">
      <textarea class="tx" placeholder="Your text…"></textarea>`;
    const st = li.querySelector('.st'), km = li.querySelector('.km'), du = li.querySelector('.du');
    const ti = li.querySelector('.ti'), tx = li.querySelector('.tx');
    st.value = n.style; km.value = fmt(U.dist(n.d).v, 2); ti.value = n.title; tx.value = n.text;
    const showDur = () => { du.value = n.dur ? fmt(n.dur, 1) : ''; du.placeholder = 'auto ' + fmt(noteAutoDur(n), 1); };
    showDur();
    st.onchange = () => { n.style = st.value; showDur(); notesChanged(true); };
    ti.oninput = () => { n.title = ti.value; showDur(); notesChanged(); };
    tx.oninput = () => { n.text = tx.value; showDur(); notesChanged(); };
    du.onchange = () => { const x = parseFloat(du.value.replace(',', '.')); n.dur = Number.isFinite(x) && x > 0 ? clamp(x, 1, 60) : null; showDur(); notesChanged(true); };
    km.onchange = () => {
      const v = parseFloat(km.value.replace(',', '.'));
      if (Number.isFinite(v)){
        n.d = clamp(U.imperial ? v*1609.344 : v*1000, 0, track.total);
        const s = stateAt(track, n.d); n.lat = s.lat; n.lon = s.lon;
        ns.sort((a, b) => a.d - b.d); renderNoteList(); notesChanged(true);
      } else km.value = fmt(U.dist(n.d).v, 2);
    };
    li.querySelector('.go').onclick = () => {
      setPlaying(false);
      const e = [...notePlan, ...bandPlan].find(x => x.note === n);
      curT = e ? Math.min(TL.total, TL.intro + e.t0 + 0.6) : TL.intro + progressForDistance(n.d)*TL.travel;
      renderPreview();
    };
    li.querySelector('.del').onclick = () => { ns.splice(i, 1); renderNoteList(); notesChanged(true); };
    ul.appendChild(li);
  });
  if (!ns.length) ul.innerHTML = `<li style="border:none;background:none;color:#8b97ad;font-size:13px;padding:2px 0">${tr('No notes yet.')}</li>`;
}
function addNoteHere(){
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  const f = frameAt(curT), d = f.phase === 'intro' ? 0 : f.phase === 'outro' ? track.total : f.d, s = stateAt(track, d);
  const n = { d, lat:s.lat, lon:s.lon, style:'band', title:'', text:'', dur:null };
  const ns = curNotes(); ns.push(n); ns.sort((a, b) => a.d - b.d);
  renderNoteList();
  const li = $('#noteList').children[ns.indexOf(n)];
  if (li){ { const d = li.closest('details'); if (d) d.open = true; } li.scrollIntoView({ block:'nearest' }); li.querySelector('.tx').focus(); }
}
/* Stretches of the route (in travel seconds) with no photo, clip or note on screen. */
function contentGaps(minLen = 12){
  const busy = [...photoPlan.map(e => [e.t0 - 1, e.t1 + 1]), ...notePlan.map(e => [e.t0 - CARD_FADE, e.t1 + CARD_FADE]), ...bandPlan.map(e => [e.t0, e.t1])]
    .sort((a, b) => a[0] - b[0]);
  const gaps = []; let t = 0;
  for (const [a, b] of busy){ if (a - t >= minLen) gaps.push([t, a]); t = Math.max(t, b); }
  if (TL.travel - t >= minLen) gaps.push([t, TL.travel]);
  return gaps;
}
function nextGap(){
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  const gaps = contentGaps(), now = curT - TL.intro;
  if (!gaps.length){ toast(tr('No long stretch without photos or notes.')); return; }
  const g = gaps.find(([a, b]) => (a + b)/2 > now + 0.5) || gaps[0];
  setPlaying(false);
  curT = TL.intro + (g[0] + g[1])/2; renderPreview();
  const d0 = U.dist(distAtProgress(g[0]/TL.travel)), d1 = U.dist(distAtProgress(g[1]/TL.travel));
  toast(tr`Gap of ${Math.round(g[1] - g[0])} s: km ${fmt(d0.v, 1)} → ${fmt(d1.v, 1)} (${gaps.length} in all). “+ At playhead” adds a note here.`);
}

/* Detection from OpenStreetMap (Overpass): the ways near the track are
   downloaded in chunks, then each track point (every 40 m) is matched
   to the nearest way running in the same direction. Changes that are
   too short (junctions, bridges, slip roads) are smoothed out. The
   result is only a suggestion: the list can be edited afterwards. */
const OVERPASS = 'https://overpass-api.de/api/interpreter';
async function overpassWays(pts, onProgress){
  const ways = new Map(), CH = 220;
  const skip = 'footway|path|cycleway|steps|pedestrian|bridleway|corridor|elevator|platform|proposed|construction|abandoned|raceway|bus_stop';
  for (let i=0; i<pts.length; i += CH - 1){
    const chunk = pts.slice(i, i + CH);
    const q = `[out:json][timeout:120];way(around:35,${chunk.map(p => p[0].toFixed(5)+','+p[1].toFixed(5)).join(',')})[highway][highway!~"^(${skip})$"];out tags geom;`;
    let res, tries = 0;
    for (;;){
      res = await fetch(OVERPASS, { method:'POST', body:'data=' + encodeURIComponent(q),
                                    headers:{ 'Content-Type':'application/x-www-form-urlencoded' } });
      if (res.ok || ++tries > 2 || (res.status !== 429 && res.status < 500)) break;
      await delay(4000*tries);                          // server overloaded: retry
    }
    if (!res.ok) throw new Error(tr('OpenStreetMap unavailable (HTTP ') + res.status + ')');
    const js = await res.json();
    for (const el of js.elements || []) if (el.type === 'way' && el.geometry) ways.set(el.id, el);
    onProgress && onProgress(Math.min(1, (i + CH)/pts.length));
    if (i + CH >= pts.length) break;
  }
  return [...ways.values()];
}
async function detectRoads(){
  if (!track){ toast(tr('Load a GPX track first.'), true); return; }
  const e = activeEntry(), tk = track;
  if (e.roads.length && !confirm(tr`Replace the ${e.roads.length} entered road(s) with OpenStreetMap detection?`)) return;
  const btn = $('#roadDetect'); btn.disabled = true;
  try {
    const q = [];
    for (let d=0; d<=tk.total; d += 150){ const s = stateAt(tk, d); q.push([s.lat, s.lon]); }
    const last = stateAt(tk, tk.total); q.push([last.lat, last.lon]);
    const ways = await overpassWays(q, p => { btn.textContent = `🛣 OSM… ${Math.round(p*100)}%`; });
    if (!ways.length){ toast(tr('No roads found along the track.'), true); return; }

    // spatial index of segments, in meters around the track center
    const lat0 = (tk.bounds[0][1] + tk.bounds[1][1])/2, kx = 111320*Math.cos(lat0*D2R), ky = 110540;
    const P = (lat, lon) => [lon*kx, lat*ky], CELL = 60, grid = new Map();
    for (const w of ways){
      const t = w.tags || {}, ref = (t.ref || '').split(';')[0].trim(), name = (t.name || '').trim();
      if (!ref && !name) { w.key = ''; } else w.key = ref || name;
      w.ref = ref; w.nm = name;
      const g = w.geometry.map(p => P(p.lat, p.lon));
      for (let i=1; i<g.length; i++){
        const [x1,y1] = g[i-1], [x2,y2] = g[i], seg = { x1, y1, x2, y2, w };
        const c0x = Math.floor(Math.min(x1,x2)/CELL), c1x = Math.floor(Math.max(x1,x2)/CELL);
        const c0y = Math.floor(Math.min(y1,y2)/CELL), c1y = Math.floor(Math.max(y1,y2)/CELL);
        if ((c1x-c0x+1)*(c1y-c0y+1) > 400) continue;
        for (let cx=c0x; cx<=c1x; cx++) for (let cy=c0y; cy<=c1y; cy++){
          const k = cx + ',' + cy; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(seg);
        }
      }
    }
    // way for each track point
    const STEP = 40, samples = [];
    for (let d=0; d<=tk.total; d += STEP){
      const s = stateAt(tk, d), [x, y] = P(s.lat, s.lon), h = s.heading*D2R;
      const hx = Math.sin(h), hy = Math.cos(h);
      let best = null, bs = Infinity;
      const cx = Math.floor(x/CELL), cy = Math.floor(y/CELL);
      for (let i=-1; i<=1; i++) for (let j=-1; j<=1; j++){
        for (const sg of grid.get((cx+i)+','+(cy+j)) || []){
          const dx = sg.x2-sg.x1, dy = sg.y2-sg.y1, L2 = dx*dx + dy*dy || 1;
          const u = clamp(((x-sg.x1)*dx + (y-sg.y1)*dy)/L2, 0, 1);
          const dist = Math.hypot(sg.x1 + u*dx - x, sg.y1 + u*dy - y);
          if (dist > 35) continue;
          const cos = Math.abs((dx*hx + dy*hy)/Math.sqrt(L2));      // alignment with the direction of travel
          const score = dist + 30*(1 - cos) + (sg.w.key ? 0 : 8);
          if (score < bs){ bs = score; best = sg.w; }
        }
      }
      samples.push({ d, w:best });
    }
    // group into sections, then remove sections that are too short
    let runs = [];
    for (const sm of samples){
      const key = sm.w ? sm.w.key : '', r = runs[runs.length-1];
      if (r && r.key === key){ r.n++; r.ws.push(sm.w); }
      else runs.push({ key, d0:sm.d, n:1, ws:[sm.w] });
    }
    const MIN = Math.max(400, tk.total*0.004)/STEP;
    for (let changed = true; changed && runs.length > 1; ){
      changed = false;
      let k = -1, m = Infinity;
      runs.forEach((r, i) => { if (r.n < MIN && r.n < m){ m = r.n; k = i; } });
      if (k < 0) break;
      const r = runs[k], into = k === 0 ? runs[1] : k === runs.length-1 ? runs[k-1]
                              : (runs[k-1].n >= runs[k+1].n ? runs[k-1] : runs[k+1]);
      into.n += r.n; into.ws.push(...r.ws); if (into === runs[k+1]) into.d0 = r.d0;
      runs.splice(k, 1); changed = true;
      // two neighboring sections of the same road are merged
      for (let i=1; i<runs.length; i++) if (runs[i].key === runs[i-1].key){
        runs[i-1].n += runs[i].n; runs[i-1].ws.push(...runs[i].ws); runs.splice(i, 1); i--;
      }
    }
    const label = r => {
      if (!r.key) return '';
      const ws = r.ws.filter(w => w && w.key === r.key), cnt = new Map();
      for (const w of ws) if (w.nm) cnt.set(w.nm, (cnt.get(w.nm) || 0) + 1);
      const nm = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
      const ref = ws.find(w => w.ref)?.ref;
      return ref ? ref + (nm ? ' · ' + nm[0] : '') : (nm ? nm[0] : r.key);
    };
    e.roads = runs.map((r, i) => {
      const d = i ? r.d0 : 0, s = stateAt(tk, d);
      return { d, name:label(r), lat:s.lat, lon:s.lon };
    }).filter((r, i, a) => i === 0 || r.name !== a[i-1].name);
    renderRoadList(); if (editing) refreshRoadMarkers(); renderPreview();
    const named = e.roads.filter(r => r.name).length;
    toast(tr`${named} road(s) detected — check and correct the list if needed.`);
  } catch(err){
    console.error(err); toast(tr('Detection failed: ') + (err.message || err), true);
  } finally {
    btn.disabled = false; btn.textContent = tr('🛣 Detect (OSM)');
  }
}

/* ======================================================================== */
/*  WAYPOINTS                                                               */
/* ======================================================================== */
let wpMarkers=[];
/* All the pins of the track become signs; the start and the finish stay. */
function waypointsToPois(){
  const L = waypoints.filter(w => !w.kind); if (!L.length) return;
  for (const w of L){ curPois().push({ lat:w.lat, lon:w.lon, name:w.name, type:'custom', bg:'#1a2130', fg:'#ffffff' }); waypoints.splice(waypoints.indexOf(w), 1); }
  placesMoved(); toast(tr`${L.length} pins turned into signs.`);
}
function refreshMarkers(){
  wpMarkers.forEach(m=>m.remove()); wpMarkers=[];
  if (!editing) return;
  waypoints.forEach(w=>{
    const el=document.createElement('div');
    el.style.cssText=`width:26px;height:26px;border-radius:50%;background:${colorAt(w.d)};border:4px solid #fff;
      box-shadow:0 3px 12px #0009;cursor:grab`;
    if (w.kind) el.style.cursor='default';
    if (w.name){ const n=document.createElement('span'); n.className='wp-name'; n.textContent=w.name; el.appendChild(n); }
    const m=new maplibregl.Marker({element:el, draggable:!w.kind}).setLngLat([w.lon,w.lat]).addTo(map);
    m.on('dragend', () => { const p = m.getLngLat(); movePlace(w, p.lng, p.lat); });
    el.addEventListener('click', ev => { ev.stopPropagation(); if (tab === 'places') focusPlace(w); });
    wpMarkers.push(m);
  });
}
/* Road starts on the interactive map: a small badge in the color of the
   section, draggable along the track. */
let roadMarkers = [];
function refreshRoadMarkers(){
  roadMarkers.forEach(m => m.remove()); roadMarkers = [];
  if (!editing || !track) return;
  curRoads().forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'road-marker';
    el.style.background = r.color || colorAt(r.d);
    el.textContent = parseRoad(r.name).ref || (r.name ? r.name.slice(0, 8) : '▪');
    el.title = (r.name || tr('(nothing shown)')) + tr` — km ${fmt(U.dist(r.d).v, 1)} — drag to move it`;
    const m = new maplibregl.Marker({ element:el, draggable:true, anchor:'bottom' }).setLngLat([r.lon, r.lat]).addTo(map);
    m.on('dragend', () => {
      const p = m.getLngLat(), sn = snapToTrack(p.lng, p.lat);
      r.d = sn.d; r.lon = sn.lon; r.lat = sn.lat;
      curRoads().sort((a, b) => a.d - b.d);
      lastDoneIdx = -1; renderRoadList(); refreshRoadMarkers(); renderPreview();
      toast(tr`“${r.name || tr`road`}” moved to km ${fmt(U.dist(r.d).v, 1)}`);
    });
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      const li = $('#roadList').children[curRoads().indexOf(r)];
      if (li){ { const d = li.closest('details'); if (d) d.open = true; } li.scrollIntoView({ block:'nearest' }); li.querySelector('input[type=text]').focus(); }
    });
    roadMarkers.push(m);
  });
}

/* Interactive map (“Photos & videos” tab): the real map replaces the
   composited preview; you can zoom, pan, place waypoints, roads and photos. */
function setEditing(on){
  if (!track && on){ toast(tr('Load a GPX track first.'), true); return; }
  editing=on;
  $('#viewport').classList.toggle('editing', on);
  ['scrollZoom','dragPan','doubleClickZoom','touchZoomRotate','keyboard'].forEach(h=> map[h] && (on?map[h].enable():map[h].disable()));
  if (!on) setClickMode(null);
  if (on){
    map.setCenterClampedToGround(true);
    map.jumpTo({bearing:0, pitch:0, padding:{top:0,bottom:0,left:0,right:0}});
    fitMap(); mapFar();
    if (map.getSource('done')) map.getSource('done').setData(doneFC(track.total));
    lastDoneIdx=-1;
  } else { renderPreview(); }
  refreshMarkers(); refreshRoadMarkers(); refreshPoiMarkers(); refreshPhotoMarkers(); updateEditBadge();
}

/* What a click on the map does: nothing (navigation), add a
   waypoint, or set a photo's position. */
let clickMode = null;       // null | {type:'road'} | {type:'roadMove',road} | {type:'poi'} | {type:'poiMove',poi} | {type:'photo',photo}
function setClickMode(m){
  clickMode = m;
  const rd = !!(m && m.type === 'road'), po = !!(m && m.type === 'poi');
  $('#roadMap').classList.toggle('on', rd);
  $('#roadMap').textContent = rd ? tr('✓ Finish placing') : tr('🖈 On map');
  $('#poiMap').classList.toggle('on', po);
  $('#poiMap').textContent = po ? tr('✓ Finish placing') : tr('🖈 On map');
  map.getCanvas().style.cursor = m ? 'crosshair' : '';
  $('#viewport').classList.toggle('placing', !!m && ['photo', 'poiMove', 'poiAim', 'roadMove'].includes(m.type));
  $('#viewport').classList.toggle('roads', !!m && /^road/.test(m.type));
  ChooseTab.mapFor(m);
  updateEditBadge(); renderPhotoStrip();
}
function updateEditBadge(){
  const m = clickMode;
  $('#editBadge').textContent =
      !m ? ''
    : m.type === 'road' ? tr('Click the map where a road starts · drag the badges to adjust · Esc to finish')
    : m.type === 'roadMove' ? tr`Click the map where “${m.road.name || tr('this road')}” starts · Esc to cancel`
    : m.type === 'poi' ? tr('Click the map to add a place · drag the places to adjust · Esc to finish')
    : m.type === 'poiAim' ? tr`Click the road that “${m.poi.name || tr('this sign')}” shows · Esc to cancel`
    : m.type === 'poiMove' ? tr`Click the map to move “${m.poi.name || tr('this place')}” · Esc to cancel`
    : tr`Click the map to place “${m.photo.name}” · Esc to cancel`;
}
map.on('click', e=>{
  if (!editing || !track) return;
  if (clickMode && clickMode.type === 'road') addRoadAt(e.lngLat.lng, e.lngLat.lat);
  else if (clickMode && clickMode.type === 'roadMove'){ moveRoadTo(clickMode.road, e.lngLat.lng, e.lngLat.lat); setClickMode(null); }
  else if (clickMode && clickMode.type === 'poi') addPoiAt(e.lngLat.lng, e.lngLat.lat);
  else if (clickMode && clickMode.type === 'poiAim'){ aimAt(clickMode.poi, e.lngLat.lng, e.lngLat.lat); setClickMode(null); }
  else if (clickMode && clickMode.type === 'poiMove'){ movePlace(clickMode.poi, e.lngLat.lng, e.lngLat.lat); setClickMode(null); }
  else if (clickMode && clickMode.type === 'photo'){ const q = nearTrack(e.lngLat.lng, e.lngLat.lat); placePhoto(clickMode.photo, q.lon, q.lat); setClickMode(null); }
});
