"use strict";
/* ======================================================================== */
/*  MAP                                                                     */
/* ======================================================================== */
const ESRI_ATTR = '© Esri, Maxar, Earthstar Geographics';
const BASEMAPS = {
  esri: { attr: ESRI_ATTR, layers: [
    {id:'sat', tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], maxzoom:19}
  ]},
  esrilab: { attr: ESRI_ATTR, layers: [
    {id:'sat', tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], maxzoom:19},
    {id:'lab', tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'], maxzoom:19}
  ]},
  topo: { attr: '© OpenTopoMap, © OpenStreetMap contributors', layers: [
    {id:'sat', tiles:['https://a.tile.opentopomap.org/{z}/{x}/{y}.png','https://b.tile.opentopomap.org/{z}/{x}/{y}.png'], maxzoom:17}
  ]}
};

/* ===========================================================================
   TILE STORE
   Every tile goes through the “cache://” protocol, served from an
   in-memory store. Two reasons:
   - preloading fills it ahead of time, and both playback and export then
     find their tiles there instantly;
   - the browser's HTTP cache is not enough: the terrain tiles (AWS)
     have no cache headers at all.
   Identical in-flight requests are merged, network throughput is capped,
   and the oldest tiles are evicted beyond 700 MB. What is downloaded is
   also kept on the disk for the next time (tile-disk.js).
=========================================================================== */
const viaCache = u => u.replace(/^https:\/\//, 'cache://');
const TILE_CACHE_MAX = 700 * 1024 * 1024, TILE_PARALLEL = 14;
const tileStore = new Map();       // https url → ArrayBuffer, oldest to newest
const tileInflight = new Map();    // url → Promise<ArrayBuffer>
const tileMissing = new Set();     // 404/403: no point asking again
const tileQueue = [];
let tileBytes = 0, tileActive = 0;

function storeTile(url, buf){
  tileStore.set(url, buf); tileBytes += buf.byteLength;
  while (tileBytes > TILE_CACHE_MAX && tileStore.size){
    const [k, v] = tileStore.entries().next().value;
    tileStore.delete(k); tileBytes -= v.byteLength;
  }
}
/* One download, tried three times: a tile lost to a hiccup of the network would
   otherwise stay a hole (or, for the terrain, ground at 0 m). */
async function getTile(url){
  for (let k = 1;; k++){
    try {
      const r = await fetch(url, { mode:'cors', signal:AbortSignal.timeout(30000) });
      if (!r.ok){ const e = new Error('HTTP '+r.status); e.status = r.status; throw e; }
      return await r.arrayBuffer();
    } catch(e){
      if (e.status === 404 || e.status === 403 || k >= 3) throw e;
      await delay(400*k*k);
    }
  }
}
function pumpTiles(){
  while (tileActive < TILE_PARALLEL && tileQueue.length){
    const job = tileQueue.shift(); tileActive++;
    getTile(job.url)
      .then(buf => { storeTile(job.url, buf); TileDisk.put(job.url, buf); job.resolve(buf); })
      .catch(err => { if (err.status === 404 || err.status === 403) tileMissing.add(job.url); job.reject(err); })
      .finally(() => { tileActive--; pumpTiles(); });
  }
}
function fetchTile(url){
  url = url.replace(/^cache:\/\//, 'https://');
  const hit = tileStore.get(url);
  if (hit){ tileStore.delete(url); tileStore.set(url, hit); return Promise.resolve(hit); }   // refreshes the order
  if (tileMissing.has(url)) return Promise.reject(new Error('Tile missing'));
  let p = tileInflight.get(url);
  if (!p){
    p = TileDisk.get(url).then(buf => {
      if (buf){ storeTile(url, buf); return buf; }
      return new Promise((resolve, reject) => { tileQueue.push({ url, resolve, reject }); pumpTiles(); });
    });
    tileInflight.set(url, p);
    const done = () => tileInflight.delete(url); p.then(done, done);
  }
  return p;
}
maplibregl.addProtocol('cache', (params, abortController) => new Promise((resolve, reject) => {
  const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
  if (abortController.signal.aborted) return onAbort();
  abortController.signal.addEventListener('abort', onAbort, { once:true });
  // MapLibre may transfer the buffer to a worker (it would then be emptied):
  // give it a copy, the original stays in the store.
  fetchTile(params.url).then(
    buf => { abortController.signal.removeEventListener('abort', onAbort); resolve({ data: buf.slice(0) }); },
    err => { abortController.signal.removeEventListener('abort', onAbort); reject(err); });
}));

/* Terrain detail. From zoom 11 up, these tiles mix two surveys north of 60°N:
   ArcticDEM, whose heights are counted from the ellipsoid, and EU-DEM, counted
   from sea level. In Iceland they are some 65 m apart, so the ground (and the
   camera standing on it) drops or climbs a cliff wherever one patches the
   other. Zoom 10 has no ArcticDEM: softer relief, but no false steps. */
const DEM_TILES = ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'].map(viaCache);
const DEM_FINE = 14, DEM_SOFT = 10, ARCTIC_LAT = 59.5;
var satTile = 256;                     // 128 for a 4K export: tiles one zoom level finer
var demMax = DEM_FINE;                 // var: read by buildStyle for the very first style
function wantedDemMax(){
  const v = $('#relief').value;
  return v === 'fine' ? DEM_FINE : v === 'soft' ? DEM_SOFT : track && track.bounds[1][1] > ARCTIC_LAT ? DEM_SOFT : DEM_FINE;
}
/* Tiles of the current view whose download failed. MapLibre counts them as
   “loaded” and never asks again, so we do. tileGiven: given up on by an export. */
const tileGiven = new Set();
function failedTiles(){
  const out = [];
  for (const sc of Object.values(map.style?.sourceCaches || {})){
    const src = sc.getSource(); if (!src || !src.tiles) continue;
    for (const [id, t] of Object.entries(sc._tiles || {})){
      if (t.state !== 'errored') continue;
      const url = t.tileID.canonical.url(src.tiles, map.getPixelRatio(), src.scheme).replace(/^cache:\/\//, 'https://');
      if (!tileMissing.has(url) && !tileGiven.has(url)) out.push({ sc, id, url });
    }
  }
  return out;
}
const retryTiles = list => list.forEach(({ sc, id }) => sc._reloadTile(id, 'expired'));
/* Does this tile's server answer? Checked with a tile of its that did arrive. */
async function serverUp(url){
  const host = new URL(url).host, known = [...tileStore.keys()].reverse().find(u => new URL(u).host === host);
  if (!known) return false;
  try { return (await fetch(known, { mode:'cors', cache:'no-store', signal:AbortSignal.timeout(8000) })).ok; } catch(e){ return false; }
}
function buildStyle(key){
  const bm = BASEMAPS[key] || BASEMAPS.esri;
  const sources = {
    terrainDEM: {
      type:'raster-dem', encoding:'terrarium', tileSize:256, maxzoom:demMax,
      tiles:DEM_TILES, attribution:'Tilezen / Mapzen'
    }
  };
  const layers = [];
  bm.layers.forEach(l=>{
    sources[l.id] = { type:'raster', tiles:l.tiles.map(viaCache), tileSize:satTile, maxzoom:l.maxzoom, attribution:bm.attr };
    layers.push({ id:l.id, type:'raster', source:l.id, paint:{ 'raster-fade-duration':0, 'raster-resampling':'linear' } });
  });
  return {
    version:8, glyphs:'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources, layers,
    sky:{
      'sky-color':'#5b8fd6','sky-horizon-blend':0.55,
      'horizon-color':'#cfe0f5','horizon-fog-blend':0.6,
      'fog-color':'#dce8f7','fog-ground-blend':0.55,
      'atmosphere-blend':['interpolate',['linear'],['zoom'],0,0.9,11,0.35,14,0]
    }
  };
}

/* Saved settings read BEFORE the map is created: otherwise the selector
   showed the remembered basemap while the map stayed on the default one. */
const SAVED = (()=>{ try { return JSON.parse(localStorage.getItem('gpxcine')||'{}'); } catch(e){ return {}; } })();
const INITIAL_BASEMAP = BASEMAPS[SAVED.basemap] ? SAVED.basemap : 'esri';

const map = new maplibregl.Map({
  container:'map', style:buildStyle(INITIAL_BASEMAP),
  center:[6.86,45.92], zoom:11, pitch:0, bearing:0,
  maxPitch:85, attributionControl:false, canvasContextAttributes:{ preserveDrawingBuffer:true },
  fadeDuration:0, interactive:true, refreshExpiredTiles:false,
  maxTileCacheSize:1200            // terrain weighs ~128 KB/tile: avoid refetching
});
['scrollZoom','boxZoom','dragRotate','dragPan','keyboard','doubleClickZoom','touchZoomRotate']
  .forEach(h => map[h] && map[h].disable());

const EMPTY = {type:'FeatureCollection',features:[]};
function lineFC(coords){
  return coords.length>1
    ? {type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{}}
    : EMPTY;
}
/* Widths of the active track, multiplied by the thickness setting; the
   other tracks stay thin so the followed track stands out. */
function activeWidth(a, b){
  const k = +$('#trackWidth').value || 1.5;
  return ['interpolate',['linear'],['zoom'],10,a*k,16,b*k];
}
const ACTIVE_WIDTHS = { 'route-shadow':[3,7], 'route-bg':[2,4], 'done-glow':[10,26], 'done-line':[3.5,8], 'done-core':[1.2,2.6] };
function applyTrackWidth(){
  for (const [id,[a,b]] of Object.entries(ACTIVE_WIDTHS))
    if (map.getLayer(id)) map.setPaintProperty(id, 'line-width', activeWidth(a,b));
}
function addRouteLayers(){
  if (map.getSource('route')) return;
  map.addSource('others', {type:'geojson', data:EMPTY});
  map.addLayer({id:'others-shadow',type:'line',source:'others',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':'#000','line-opacity':0.25,'line-width':['interpolate',['linear'],['zoom'],10,2.2,16,4.5]}});
  map.addLayer({id:'others-line',type:'line',source:'others',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':'#b4bcc8','line-opacity':0.75,'line-width':['interpolate',['linear'],['zoom'],10,1.2,16,2.6]}});
  map.addSource('route', {type:'geojson', data:EMPTY});
  map.addSource('done',  {type:'geojson', data:EMPTY});
  map.addLayer({id:'route-shadow',type:'line',source:'route',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':'#000','line-opacity':0.35,'line-width':['interpolate',['linear'],['zoom'],10,3,16,7]}});
  map.addLayer({id:'route-bg',type:'line',source:'route',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':['get','color'],'line-opacity':0.75,'line-width':['interpolate',['linear'],['zoom'],10,2,16,4],
           'line-dasharray':[2.5,2]}});
  map.addLayer({id:'done-glow',type:'line',source:'done',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':['get','color'],'line-opacity':0.30,'line-blur':10,
           'line-width':['interpolate',['linear'],['zoom'],10,10,16,26]}});
  map.addLayer({id:'done-line',type:'line',source:'done',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':['get','color'],'line-width':['interpolate',['linear'],['zoom'],10,3.5,16,8]}});
  map.addLayer({id:'done-core',type:'line',source:'done',
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':'#ffffff','line-opacity':0.75,'line-width':['interpolate',['linear'],['zoom'],10,1.2,16,2.6]}});
  applyTrackWidth();
}
const ACCENT = () => $('#accent').value;
/* Colours are carried by the sections (the features' `color` property):
   a color change only requires rebuilding the traveled track. */
function refreshAccent(){ lastDoneIdx = -1; }
function applyTerrain(){
  const on = $('#terrain').checked, z = wantedDemMax();
  try {
    // compared with the map itself: the wanted level may be known before the style is ready
    const src = map.getSource('terrainDEM'); demMax = z;
    if (src && src.serialize().maxzoom !== z){     // another level of detail: the source is declared again
      map.setTerrain(null); map.removeSource('terrainDEM');
      map.addSource('terrainDEM', { type:'raster-dem', encoding:'terrarium', tileSize:256, maxzoom:z, tiles:DEM_TILES, attribution:'Tilezen / Mapzen' });
    }
    map.setTerrain(on ? {source:'terrainDEM', exaggeration:+$('#exag').value} : null);
  } catch(e){ /* DEM unavailable: carry on flat */ }
}
function pushRoute(){
  if (!map.getSource('route')) return;
  // the full track, split into coloured sections (the part still to come is dashed)
  map.getSource('route').setData(track ? doneFC(track.total) : EMPTY);
  lastSegSig = track ? segSig() : '';
  // the other loaded tracks, in gray
  map.getSource('others').setData({ type:'FeatureCollection',
    features: tracks.filter(t => t.id !== activeId).map(t => lineFC(t.track.coords)) });
  if (mini) renderMiniBase();          // the other tracks also appear on the minimap
}

let currentBasemap = INITIAL_BASEMAP;
function setBasemap(key){
  currentBasemap = key;
  map.setStyle(buildStyle(key));
  if (playing) laReset(curT);
  map.once('styledata', ()=>{
    addRouteLayers(); applyTerrain(); pushRoute(); refreshAccent(); lastDoneIdx=-1;
    mini = null; scheduleMinimap();
    renderPreview(); refreshPreviewSoon();
  });
}
/* After a style, terrain or track change, the map renders nothing for a
   brief moment. So we don't composite the preview on top of it; we
   reschedule instead: otherwise the user sees a black frame until the next
   refresh. */
let repaintPending = false;
function refreshPreviewSoon(){
  if (exporting || repaintPending) return;
  repaintPending = true;
  // race against a timeout: the preview must never stay stuck,
  // even if the style never finishes loading (hidden tab, network down)
  Promise.race([ waitIdle(9000).catch(()=>{}), delay(9500) ]).then(()=>{
    repaintPending = false;
    if (exporting || playing || editing || !track || !ensureStyle()) return;
    const f = frameAt(curT);
    applyCam(f.cam); pushDone(f.d); map.redraw();
    updateClock(f); composite(f);
  });
}

let styleReady = false;
function ensureStyle(){
  if (!map.isStyleLoaded()) return false;
  if (!map.getSource('route')){ addRouteLayers(); applyTerrain(); pushRoute(); refreshAccent(); }
  if (!styleReady){ styleReady = true; invalidateOverview(); }
  return true;
}
map.on('load',      oncePageRead(()=>{ ensureStyle(); renderPreview(); }));
map.on('styledata', oncePageRead(()=>{ ensureStyle(); }));
map.on('error', e => { if (e && e.error && /terrain|dem/i.test(e.error.message||'')) return; });
