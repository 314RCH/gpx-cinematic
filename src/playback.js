"use strict";
/* ======================================================================== */
/*  PLAYBACK / PREVIEW                                                      */
/* ======================================================================== */
let playing=false, curT=0, rafId=null, lastTs=0, exporting=false, editing=false, docked=false;

/* Tiles arrive asynchronously: we recomposite as soon as the map
   has finished loading, otherwise the preview would stay frozen on an incomplete frame. */
map.on('idle', oncePageRead(()=>{
  if (!track || playing || exporting || editing || !styleReady) return;
  if (!map.areTilesLoaded()) return;
  composite(frameAt(curT));
}));

function renderPreview(){
  if (!track){
    if (ensureStyle()){ ctx.fillStyle='#0c0f14'; ctx.fillRect(0,0,W,H); drawHUD({}); }
    return;
  }
  // in the Photos & videos tab the map belongs to the user: placing a photo or a
  // road must not pull the view back to the animation's camera. The composited
  // preview is hidden there anyway; it is redrawn when leaving the tab. The
  // drawn track is still refreshed, so section colors follow the roads at once.
  if (editing){
    if (map.getSource('done')){
      const sig = segSig();
      if (sig !== lastSegSig){ lastSegSig = sig; if (map.getSource('route')) map.getSource('route').setData(doneFC(track.total)); }
      map.getSource('done').setData(doneFC(track.total));
      lastDoneIdx = -1;
    }
    updateClock(frameAt(curT)); drawHere();
    return;
  }
  if (bestLen && curT > TL.film){                        // after the film: the map is no longer seen
    const f = frameAt(curT);
    if (bestCovers(f)){ syncVideos(f, false); updateClock(f); photosAround(curT); composite(f); return; }
  }
  if (!ensureStyle()){ refreshPreviewSoon(); return; }   // style still loading
  const f = frameAt(curT);
  applyCam(f.cam); pushDone(f.d);
  map.redraw();                       // synchronous render: no frame lag
  syncVideos(f, false);
  updateClock(f);
  if (!playing){
    // incomplete tiles: show the frame anyway (immediate feedback while
    // dragging the slider) but render again once they have arrived
    if (!map.areTilesLoaded() || mapIsBlank()) refreshPreviewSoon();
    if (mapIsBlank()) return;         // never overwrite the preview with a blank frame
  }
  reelPrefetch(curT); photosAround(curT);
  composite(f);
}
function updateClock(f){
  if (track) updatePanelCounts();
  if (laneDirty && !laneDrag && tab !== 'choose' && !exporting) renderMediaLane();
  $('#clock').textContent = `${mmss(curT)} / ${mmss(TL.total)}`;
  if (tab === 'music') drawMusicTimeline();
  $('#phase').textContent = !track ? '—' : {intro:tr('Intro'), travel:tr('Route'), outro:tr('Outro'), best:tr`BestOf`}[!f ? 'intro' : f.best != null ? 'best' : f.phase];
  if (document.activeElement !== $('#scrub')) $('#scrub').value = Math.round(clamp(curT/TL.total,0,1)*1000);
}
function setPlaying(v){
  if (!track || editing || exporting) v=false;
  playing=v; $('#play').textContent = v ? '❚❚' : '▶';
  if (v){
    if (curT >= TL.total-0.01) curT = 0;
    laReset(curT);
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
    musicStart();
  } else {
    if (rafId){ cancelAnimationFrame(rafId); rafId=null; }
    musicStop();
    pauseAllVideos(); setBuffering(false);
    if (track && !exporting) renderPreview();   // the map may have been left on a lookahead view
  }
}

/* ---------------------------------------------------------------------------
   Preloading during playback.
   As for export, we walk the camera path (4 views per second of
   animation), but in the background, a few seconds ahead of the
   playhead: between two displayed frames, the map is briefly moved
   to a future view (invisible: the screen shows the composited canvas),
   MapLibre works out the tiles it needs and we download them into the store.
   If the network can't keep up, playback waits, like a video player
   buffering, rather than showing a blurry or empty map.
--------------------------------------------------------------------------- */
const LA = { K:4, base:0, i:0, frames:[], seen:new Set(), last:0, stalled:false, since:0 };
function laReset(t){
  LA.base = LA.i = Math.max(0, Math.floor((t || 0)*LA.K));
  LA.frames = []; LA.seen = new Set(); LA.stalled = false;
}
/* time up to which all expected tiles have arrived */
function laHorizon(){
  for (let k=0; k<LA.frames.length; k++) if (LA.frames[k].pending > 0) return (LA.base + k)/LA.K;
  return LA.i/LA.K;
}
function laStep(){
  const t = LA.i/LA.K;
  if (t > TL.total + 1/LA.K) return false;
  const f = frameAt(Math.min(TL.total, t)), hidden = bestCovers(f);
  if (!hidden){ applyCam(f.cam); map.redraw(); }
  const fr = { pending:0 }, done = () => { fr.pending--; };
  LA.frames.push(fr);
  for (const u of hidden ? [] : wantedTileUrls()){
    const key = u.replace(/^cache:\/\//, 'https://');
    if (LA.seen.has(key)) continue;
    LA.seen.add(key);
    if (tileStore.has(key)) continue;
    fr.pending++;
    fetchTile(key).then(done, done);
  }
  // upcoming photos and videos are decoded ahead of time too
  for (const e of shownMedia()){
    const te = TL.intro + e.t0 - 1;
    if (te >= t && te < t + 1/LA.K) mediaSource(e.photo);
  }
  reelPrefetch(t);                     // and the carousel thumbnails of that moment
  LA.i++;
  // forget views already passed
  while (LA.frames.length > 1 && LA.frames[0].pending <= 0 && (LA.base + 1)/LA.K < curT - 1){ LA.frames.shift(); LA.base++; }
  return true;
}
function setBuffering(on){
  const b = $('#buffering'); if (b) b.style.display = on ? 'block' : 'none';
}
/* Lookahead for one frame: returns true if playback must wait. */
function lookahead(ts){
  if (!styleReady || !track) return false;
  const ahead = LA.i/LA.K - curT;
  // far behind (setting changed, jump): restart from the playhead
  if (ahead < -0.5) { laReset(curT); }
  if (LA.stalled){
    for (let n=0; n<3 && tileQueue.length < 250 && laStep(); n++);
  } else if (tileQueue.length < 200 && (ahead < 6 || (ahead < 20 && ts - LA.last > 120))){
    if (laStep()) LA.last = ts;
  }
  const hz = laHorizon(), end = TL.total;
  if (!LA.stalled && hz < Math.min(end, curT + 0.3)){
    LA.stalled = true; LA.since = ts; pauseAllVideos(); setBuffering(true); musicHold(true);
  } else if (LA.stalled && (hz >= Math.min(end, curT + 2.5) || ts - LA.since > 10000)){
    LA.stalled = false; setBuffering(false); musicHold(false);
    if (ts - LA.since > 10000) laReset(curT + 2.5);  // network stuck: don't wait forever
  }
  return LA.stalled;
}
function tick(ts){
  if (!playing) return;
  if (!lookahead(ts)){
    // with a soundtrack, the audio clock leads: picture and sound stay in sync
    const mc = musicClock();
    curT = Math.min(TL.total, mc != null ? mc : curT + Math.min(0.1, (ts-lastTs)/1000));
    renderPreview();
    if (curT >= TL.total) { setPlaying(false); return; }
  }
  lastTs = ts;
  rafId = requestAnimationFrame(tick);
}
