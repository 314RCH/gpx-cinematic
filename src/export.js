"use strict";
/* ======================================================================== */
/*  VIDEO EXPORT                                                            */
/* ======================================================================== */
let cancelFlag=false;
/* A library: the copy delivered with the app, else the same one from the internet. */
const loadLib = (file, npm, sum) => loadScript('lib/' + file).catch(() => loadScript('https://cdn.jsdelivr.net/npm/' + npm, sum));
function loadScript(src, sum){
  return new Promise((res,rej)=>{
    const s=document.createElement('script'); if (sum){ s.integrity=sum; s.crossOrigin='anonymous'; } s.src=src; s.onload=res; s.onerror=()=>rej(new Error(tr('Failed to load: ')+src));
    document.head.appendChild(s);
  });
}
function setExportUI(on, pct, label){
  if (on){ const d = document.querySelector('.pan[data-pan="export"]'); if (d && !d.open) d.open = true; }   // progress must stay visible
  $('#export').disabled=on; $('#cancelExport').style.display=on?'':'none';
  $('#expBar').style.width=(pct||0)+'%';
  $('#expHint').textContent = label || tr('Frame-by-frame rendering: each tile is awaited before capture. Export continues if you switch windows.');
  $$('#panel input:not(#expDays input),#panel select,#notesPanel input,#notesPanel select,#chOpts input,#trackSel').forEach(el=>el.disabled=on);
  $('#cancelExport').disabled=false;
  $('#play').disabled=on; $('#scrub').disabled=on; $('#rewind').disabled=on; $('#prefetch').disabled=on;
}
/* While an export or a preload runs, keys do nothing to the project (shortcuts
   with ⌘ or Ctrl stay, and Tab, Enter and Space on a button). */
window.addEventListener('keydown', e => {
  if (!exporting || e.metaKey && !/^z$/i.test(e.key) || e.ctrlKey && !/^z$/i.test(e.key)) return;
  e.stopImmediatePropagation();
}, true);
function download(blob, name){
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name;
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 20000);
}
/* The project is named after the original GPX file, so the two can be matched
   up; failing that, after the title. */
const projectSlug = () => {
  const e = activeEntry();
  const base = (projectBase || (tracks.length === 1 && e ? e.gpxName.replace(/\.gpx$/i,'') : '') || '').trim();
  return base ? slugify(base) : slug();
};
const slugify = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase() || 'track';
const slug = () => ($('#title').value.trim()||'track').normalize('NFD').replace(/[̀-ͯ]/g,'')
  .replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase() || 'track';

/* Where the film goes. With a file chosen by the user it is written to the disk
   as it is made; otherwise it is built in memory and downloaded at the end. */
async function filmSink(file, name){
  if (!file){
    const target = new Mp4Muxer.ArrayBufferTarget();
    return { target, fastStart:'in-memory', flush(){}, abort(){}, async close(){ download(new Blob([target.buffer], { type:'video/mp4' }), name); } };
  }
  const out = await file.createWritable();
  let chain = Promise.resolve(), waiting = 0, err = null;
  const check = () => { if (err) throw new Error(err.name === 'QuotaExceededError' ? tr('the disk is full.') : tr`the file could not be written (${err.message || err.name}).`); };
  const target = new Mp4Muxer.StreamTarget({ chunked:true, chunkSize:4*2**20, onData:(data, position) => {
    waiting += data.byteLength;
    chain = chain.then(() => err ? null : out.write({ type:'write', position, data })).catch(e => { err = err || e; }).then(() => { waiting -= data.byteLength; });
  } });
  return {
    target, fastStart:false,
    async flush(){ if (waiting > 48*2**20) await chain; check(); },
    async close(){ await chain; check(); await out.close(); },
    async abort(){                                       // what was there before is left untouched
      await chain; await out.abort().catch(() => {});
    }
  };
}
/* File for the film: null = in memory (browser without a file picker, connector),
   false = the user gave up. */
async function askFilmFile(name){
  if (!window.showSaveFilePicker || window.__gcBuild !== undefined) return null;
  try { return await showSaveFilePicker({ id:'gpxcine-film', startIn:'videos', suggestedName:name, types:[{ description:'MP4', accept:{ 'video/mp4':['.mp4'] } }] }); }
  catch(e){ return e.name === 'AbortError' ? false : null; }
}
/* Picture size of the export. The map is always drawn at two pixels for one, so
   the film no longer depends on the screen the window is on. */
async function exportSize(k){
  Exp.k = k; photoPx = k > 1 ? 2560 : 1600;
  view.width = W*k; view.height = H*k; ctx.setTransform(k, 0, 0, k, 0, 0);
  map.setPixelRatio(Exp.ratio); Exp.sized = true;
  const tile = k > 1 ? 128 : 256;
  if (tile !== satTile){
    satTile = tile; map.setStyle(buildStyle(currentBasemap), { diff:false });
    for (let i = 0; i < 100 && !(map.isStyleLoaded() && map.getSource('route')); i++){ map.redraw(); await delay(100); }
    lastDoneIdx = -1;
  }
}
/* ---- exporting only a part of the film ----
   Kept with the track while the page is open, not in the project: a forgotten
   choice must not cut a later film short. b null: to the end. */
const parseMoment = v => {                              // 83, 1:23, 1:23.5, 1:02:03; null: empty, NaN: not a time
  v = v.trim().replace(',', '.'); if (!v) return null;
  return /^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(v) ? v.split(':').reduce((t, x) => t*60 + +x, 0) : NaN;
};
const PART_MIN = 0.2, fmtMoment = t => fmtT(t).replace(/[.,]0$/, '');
function exportPart(){
  const p = activeEntry()?.part; if (!p || !track) return null;
  const a = clamp(p.a, 0, TL.total), b = Math.min(p.b ?? TL.total, TL.total);
  return b - a < PART_MIN || (a === 0 && b === TL.total) ? null : { a, b };
}
/* side: 'a' or 'b'; t null: that end of the film. The other side gives way. */
function setPart(side, t){
  const e = activeEntry(); if (!e || exporting) return;
  const p = { a:0, b:null, ...e.part };
  if (side === 'a'){ p.a = clamp(t ?? 0, 0, TL.total - PART_MIN); if (p.b !== null && p.b - p.a < PART_MIN) p.b = null; }
  else { p.b = t === null || t >= TL.total ? null : Math.max(t, PART_MIN); if (p.b !== null && p.b - p.a < PART_MIN) p.a = 0; }
  e.part = p.a === 0 && p.b === null ? null : p;
  updatePart();
}
function updatePart(){
  const p = exportPart(), show = (id, v) => { const el = $(id); if (document.activeElement !== el && el.value !== v) el.value = v; };
  show('#partA', p && p.a > 0 ? fmtMoment(p.a) : ''); show('#partB', p && p.b < TL.total ? fmtMoment(p.b) : '');
  $('#partAll').hidden = $('#partBar').hidden = !p;
  $('#partInfo').textContent = p ? tr`Only ${fmtMoment(p.a)} → ${fmtMoment(p.b)} is exported (${fmtS(p.b - p.a)}).` : tr('The whole film is exported.');
  $('#export').textContent = p ? tr('Export this part') : tr('Export MP4');
  if (p) Object.assign($('#partBar i').style, { left:p.a/TL.total*100 + '%', width:(p.b - p.a)/TL.total*100 + '%' });
}
for (const [side, id] of [['a', '#partA'], ['b', '#partB']]){
  $(id).addEventListener('change', e => {
    const t = parseMoment(e.target.value); e.target.blur();
    if (Number.isNaN(t)){ toast(tr('Write a moment of the film like 1:30.'), true); updatePart(); }
    else setPart(side, t);
  });
  $(id + 'Here').onclick = () => setPart(side, curT);
}
$('#partAll').onclick = () => { const e = activeEntry(); if (e && !exporting){ e.part = null; updatePart(); } };

/* Exports the active track. file: handle of the MP4 to write (asked for when
   missing); part: { a, b } in seconds of the film, or null for all of it.
   Returns 'done', 'canceled' or 'failed'. */
async function exportVideo({ file, part = null } = {}){
  if (!track) { toast(tr('Load a GPX track.'), true); return 'failed'; }
  if (exporting) return 'failed';
  setTab('export');                                    // its progress and its Cancel button
  setPlaying(false);
  cancelFlag=false; exporting=true;
  const fps=+$('#fps').value, k = +$('#outSize').value === 2 ? 2 : 1, bitrate=(+$('#bitrate').value)*1e6*(k > 1 ? 2.5 : 1);
  // a part starts on a frame of the whole film: the pictures are the same ones
  const first = part ? Math.round(part.a*fps) : 0, from = first/fps, to = part ? part.b : TL.total;
  const frames=Math.max(1, Math.round(to*fps) - first);
  const at = t => fmtMoment(t).replace(':', 'm').replace(/[.,]/, '_') + 's', name = `${slug()}-${part ? `${at(part.a)}-${at(part.b)}-` : ''}${W*k}x${H*k}.mp4`;
  let letGo = () => {}, sink = null, encoder = null, aenc = null, done = false;
  const canceled = () => { toast(tr('Export canceled.')); return 'canceled'; };

  try {
    if (!('VideoEncoder' in window)) { await exportRealtime(fps, bitrate, from, to, name); return cancelFlag ? 'canceled' : 'done'; }
    const candidates = k > 1 ? ['avc1.640034','avc1.640033','avc1.4d0033'] : fps>30
      ? ['avc1.64002A','avc1.640028','avc1.4d002A','avc1.42002A']
      : ['avc1.640028','avc1.4d0028','avc1.420028'];
    let codec=null;
    for (const c of candidates){
      const cfg={codec:c, width:W*k, height:H*k, bitrate, framerate:fps, latencyMode:'quality', avc:{format:'avc'}};
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported){ codec=c; break; } } catch(e){}
    }
    if (!codec && k > 1) throw new Error(tr('this browser cannot make 4K videos. Choose 1080p.'));
    if (!codec) { toast(tr('H.264 not supported here — falling back to WebM capture.'), true); await exportRealtime(fps, bitrate, from, to, name); return cancelFlag ? 'canceled' : 'done'; }
    if (file === undefined) file = await askFilmFile(name);       // right after the click: the browser requires it
    if (file === false) return canceled();
    letGo = await Exp.hold();
    if (!window.Mp4Muxer) await loadLib('mp4-muxer.js', 'mp4-muxer@5.2.1/build/mp4-muxer.js', 'sha384-wr0AQH9RBAKio/g7bHM5245MBCU5B/b0Y9u42cTxRYQQJXKEijZvWEJKL9JG26hs');
    closePhotos(photos); still.ok = false; still.sig = '';
    await exportSize(k);
    if (track.camHJob){ setExportUI(true, 0, tr('Reading the terrain…')); await Promise.race([track.camHJob, delay(60000)]); }

    if ($('#prefetchExport').checked){
      await prefetchTiles((p, total, got) => setExportUI(true, (0.3*p + 0.7*(total ? got/total : 0))*100,
        tr`Preloading tiles · ${fmt(got,0)} / ${fmt(total,0)}`), from, to);
      if (cancelFlag) return canceled();
    }
    if ($('#showMinimap').checked && !mini){
      setExportUI(true, 0, tr('Preparing the minimap…'));
      await buildMinimap();
    }
    const clips = [...new Set(shownMedia().filter(e => TL.intro + e.t1 > from - 1 && TL.intro + e.t0 < to + 1).map(e => e.photo).filter(p => p.kind === 'video'))];
    for (let i=0; i<clips.length && !cancelFlag; i++){
      setExportUI(true, i/clips.length*100, tr`Preparing videos · ${i+1} / ${clips.length}`);
      await photoBitmap(clips[i]);
    }
    if (cancelFlag) return canceled();
    if (reel()){
      // the strip's layout comes from the photos' aspect ratios: settle them
      // all now, so it cannot shift between two frames
      await reelMeasure((i, n) => {
        setExportUI(true, i/n*100, tr`Measuring the carousel photos · ${i+1} / ${n}`);
        return !cancelFlag;
      });
      if (cancelFlag) return canceled();
    }
    // soundtrack: mixed first, encoded along with the frames (AAC, or Opus)
    let sound = null, acodec = null;
    if (hasSound()){
      setExportUI(true, 0, tr('Mixing the soundtrack…'));
      acodec = await audioCodecFor(48000);
      if (!acodec) toast(tr('This browser cannot encode audio: the MP4 will be silent.'), true);
      else sound = await renderSoundtrack(48000, from, from + frames/fps);
      if (cancelFlag) return canceled();
    }
    setExportUI(true, 0, tr('Preparing the render…'));
    if (document.fonts) await Promise.all(['500 40px Caveat', '700 40px Caveat'].map(ff => document.fonts.load(ff))).catch(() => {});
    sink = await filmSink(file, name);
    const muxer = new Mp4Muxer.Muxer({
      target: sink.target,
      video: {codec:'avc', width:W*k, height:H*k, frameRate:fps},
      ...(sound ? { audio: { codec:acodec.box, numberOfChannels:2, sampleRate:48000 } } : {}),
      fastStart: sink.fastStart
    });
    let encError=null;
    encoder = new VideoEncoder({
      output:(chunk, meta)=>muxer.addVideoChunk(chunk, meta),
      error: e => { encError = e; }
    });
    encoder.configure({codec, width:W*k, height:H*k, bitrate, framerate:fps, latencyMode:'quality', avc:{format:'avc'}});
    let feedSound = null;
    if (sound){
      aenc = new AudioEncoder({ output:(chunk, meta) => muxer.addAudioChunk(chunk, meta), error:e => { encError = e; } });
      aenc.configure(acodec.cfg);
      feedSound = soundFeeder(sound, aenc);
    }

    const t0 = performance.now();
    for (let i=0;i<frames;i++){
      if (cancelFlag || encError) break;
      if (Exp.lost) throw new Error(tr('the graphics card was reset. Start the export again.'));
      curT = (first + i)/fps;
      if (feedSound) feedSound(i/fps + 1);
      await renderFrame(curT, true);
      const frame = new VideoFrame(view, {timestamp: Math.round(i*1e6/fps), duration: Math.round(1e6/fps)});
      encoder.encode(frame, {keyFrame: i % (fps*2) === 0});
      frame.close();
      if (encoder.encodeQueueSize > 8){
        await new Promise(res=>{
          const stop = timer(5000, done);
          function done(){ stop(); encoder.ondequeue = null; res(); }
          encoder.ondequeue = ()=>{ if (encoder.encodeQueueSize <= 4) done(); };
        });
      }
      await sink.flush();
      const pct=Exp.pct=(i+1)/frames*100, el=(performance.now()-t0)/1000;
      const eta = el/(i+1)*(frames-i-1);
      setExportUI(true, pct, tr`Frame ${i+1}/${frames} · ${pct.toFixed(0)}% · ~${mmss(eta)} left`);
      await uiYield();
    }
    if (encError) throw encError;
    pauseAllVideos();
    if (cancelFlag) return canceled();

    setExportUI(true, 100, tr('Finalizing the MP4 file…'));
    await encoder.flush();
    if (feedSound){ feedSound(Infinity); await aenc.flush(); }
    if (encError) throw encError;
    muxer.finalize();
    await sink.close(); done = true;
    const holes = Exp.report(); toast(holes ? tr`MP4 exported, but ${holes}` : tr('MP4 exported ✔'), !!holes);
    return 'done';
  } catch(err){
    console.error(err); toast(tr('Export interrupted: ')+(err.message||err), true);
    return 'failed';
  } finally {
    for (const e of [encoder, aenc]) try { if (e && e.state !== 'closed') e.close(); } catch(x){}
    if (sink && !done) await sink.abort();
    if (file && !done) try { if ((await file.getFile()).size === 0) await file.remove(); } catch(x){}     // the empty file made by the file picker
    letGo(); still.ok = false; closePhotos(photos);
    if (Exp.sized){ await exportSize(1).catch(() => {}); map.setPixelRatio(undefined); Exp.sized = false; }
    exporting=false; setExportUI(false, 0); curT=from; renderPreview();
  }
}

/* ---------------------------------------------------------------------------
   Preloading: we walk the camera path at 4 keyframes per second of
   animation. For each view, MapLibre itself computes the tiles it needs
   (pitch, terrain, zoom levels by distance): we collect those tiles and
   download them in parallel into the store. Playback and export then
   find them there without waiting for the network.
--------------------------------------------------------------------------- */
function wantedTileUrls(){
  const urls = [];
  for (const sc of Object.values(map.style.sourceCaches || {})){
    const src = sc.getSource();
    if (!src || !src.tiles || !sc.used) continue;
    for (const t of Object.values(sc._tiles || {}))
      urls.push(t.tileID.canonical.url(src.tiles, map.getPixelRatio(), src.scheme));
  }
  return urls;
}
async function prefetchTiles(onProgress, from = 0, to = TL.total){
  if (!track) return { tiles:0, failed:0 };
  to = Math.max(from, Math.min(to, TL.film));          // no map in the BestOf
  const K = 4, n = Math.ceil((to - from)*K);
  const seen = new Set();
  let settled = 0, failed = 0;
  let got = 0;                                         // beyond the size of the cache, the first tiles would be thrown away
  for (let i=0; i<=n && !cancelFlag && got < TILE_CACHE_MAX*0.85; i++){
    const f = frameAt(Math.min(to, from + i/K));
    applyCam(f.cam); map.redraw();
    for (const u of wantedTileUrls()){
      const key = u.replace(/^cache:\/\//, 'https://');
      if (seen.has(key)) continue;
      seen.add(key);
      fetchTile(key).then(b => { settled++; got += b.byteLength; }, () => { settled++; failed++; });
    }
    onProgress && onProgress(i/(n || 1), seen.size, settled);
    // don't let the queue swell: the camera waits for the network if needed
    if (tileQueue.length > 250) while (tileQueue.length > 120 && !cancelFlag) await delay(40);
    else await nextTask();
  }
  while (settled < seen.size && !cancelFlag){
    onProgress && onProgress(1, seen.size, settled);
    await delay(120);
  }
  return { tiles:seen.size, failed };
}
async function runPrefetch(){
  if (!track || exporting) return;
  setTab('export');
  setPlaying(false);
  cancelFlag = false; exporting = true;                 // locks the preview during the pass
  const t0 = performance.now(), part = exportPart();
  try {
    const r = await prefetchTiles((p, total, got) =>
      setExportUI(true, (0.3*p + 0.7*(total ? got/total : 0))*100, tr`Preloading · ${fmt(got,0)} / ${fmt(total,0)} tiles`), part?.a, part?.b);
    if ($('#showMinimap').checked && !mini) await buildMinimap();
    toast(cancelFlag ? tr('Preloading interrupted.')
                     : tr`${fmt(r.tiles,0)} tiles ready in ${Math.round((performance.now()-t0)/1000)} s`);
  } finally {
    exporting = false; setExportUI(false, 0); updateCacheInfo(); renderPreview(); refreshPreviewSoon();
  }
}
async function clearTiles(){
  if (exporting) return;
  try { await TileDisk.clear(); } catch(e){ toast(tr('The map could not be cleared from the disk.'), true); return; }
  tileStore.clear(); tileBytes = 0; tileMissing.clear(); updateCacheInfo();
  toast(tr('Map cleared: it will be downloaded again when needed.'));
}
function updateCacheInfo(){
  const el = $('#cacheInfo'); if (!el) return;
  const d = TileDisk.state(), disk = d.off ? '' : tr` · on the disk: ${fmt(d.bytes/1048576,0)} MB of ${fmt(d.max/1048576,0)} at most`;
  $('#tilesClear').disabled = exporting || (!d.tiles && !tileStore.size);
  el.textContent = (tileStore.size
    ? tr`Tile cache: ${fmt(tileStore.size,0)} tiles · ${fmt(tileBytes/1048576,0)} MB` +
      (tileActive || tileQueue.length ? tr` · ${tileActive + tileQueue.length} in progress` : '')
    : tr('Tile cache: empty')) + disk;
}

/* Real-time fallback (browsers without WebCodecs) */
async function exportRealtime(fps, bitrate, from, to, name){
  const mimes=['video/mp4;codecs=avc1.640028','video/mp4','video/webm;codecs=vp9','video/webm'];
  const mime = mimes.find(m=>window.MediaRecorder && MediaRecorder.isTypeSupported(m));
  if (!mime){ toast(tr('No video encoder available in this browser.'), true); return; }
  if (reel()){
    // nothing can be awaited once a live capture is running: settle the
    // strip's layout and warm its first thumbnails beforehand
    await reelMeasure((i, n) => { setExportUI(true, i/n*100, tr`Measuring the carousel photos · ${i+1} / ${n}`); return !cancelFlag; });
    if (cancelFlag){ toast(tr('Export canceled.')); return; }
    const w = reelPrefetch(from); if (w) await w;
  }
  setExportUI(true, 0, tr('Real-time capture (don’t switch tabs)…'));
  const stream = view.captureStream(fps);
  // soundtrack: played live into the recording
  let actx = null, adest = null;
  if (hasSound()){
    await ensureMusicDecoded();
    actx = musicCtx(); await actx.resume().catch(() => {});
    adest = actx.createMediaStreamDestination();
    stream.addTrack(adest.stream.getAudioTracks()[0]);
  }
  const chunks=[];
  const rec = new MediaRecorder(stream, {mimeType:mime, videoBitsPerSecond:bitrate});
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise(r => rec.onstop = r);
  rec.start(500);
  const anodes = actx ? scheduleMusic(actx, adest, curMusic(), from, actx.currentTime) : [];
  const t0=performance.now();
  await new Promise(res=>{
    const loop=()=>{
      const el=(performance.now()-t0)/1000;
      curT = Math.min(to, from + el);
      renderPreview();
      reelPrefetch(Math.min(TL.total, curT + 2.5));     // keep the strip a couple of seconds ahead
      setExportUI(true, (curT - from)/(to - from)*100, tr`Capturing ${mmss(curT - from)} / ${mmss(to - from)}`);
      if (cancelFlag || curT>=to) return res();
      requestAnimationFrame(loop);
    };
    loop();
  });
  for (const nd of anodes) try { nd.stop(); } catch(e){}
  rec.stop(); await done;
  if (cancelFlag){ toast(tr('Export canceled.')); return; }
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  download(new Blob(chunks,{type:mime}), name.replace(/-\d+x\d+\.mp4$/, `-${W}x${H}.${ext}`));
  toast(ext==='mp4' ? tr('MP4 exported ✔') : tr('WebM exported (MP4 unavailable in this browser).'));
}
