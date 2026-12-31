"use strict";
/* ---- loading the music folder of a track ---- */
async function audioFilesFromHandle(dir){
  const out = [];
  for await (const [name, h] of dir.entries()){
    if (name.startsWith('.')) continue;
    if (h.kind === 'file'){ if (AUDIO_RE.test(name)) out.push(await h.getFile()); }
    else out.push(...await audioFilesFromHandle(h));
  }
  return out;
}
function audioDuration(file){
  return new Promise(res => {
    const a = new Audio(), url = URL.createObjectURL(file);
    let done = false;
    const fin = d => { if (done) return; done = true; URL.revokeObjectURL(url); a.removeAttribute('src'); res(Number.isFinite(d) ? d : 0); };
    a.preload = 'metadata'; a.onloadedmetadata = () => fin(a.duration); a.onerror = () => fin(0);
    setTimeout(() => fin(0), 8000);
    a.src = url;
  });
}
/* Keeps the saved order and settings (by file name); new files go last, by name. */
async function loadMusic(e, files, dir, rel, keep){
  files = [...files].filter(f => AUDIO_RE.test(f.name));
  const m = e.music || (e.music = musicFromSaved());
  releaseMusic(m);
  const saved = m.items.length ? musicForSave(e).items : m.saved, byName = new Map(saved.map((s, i) => [s.name, { s, i }]));
  files.sort((a, b) => {
    const x = byName.get(a.name), y = byName.get(b.name);
    if (x && y) return x.i - y.i;
    if (x || y) return x ? -1 : 1;
    return a.name.localeCompare(b.name, 'en', { numeric:true });
  });
  m.items = await Promise.all(files.map(async f => {
    const s = byName.get(f.name)?.s || {};
    return { name:f.name, file:f, dur:await audioDuration(f), on:s.on ?? true, vol:s.vol ?? 1, fin:s.fin ?? 0, fout:s.fout ?? 0 };
  }));
  // songs of the project whose file is missing keep their settings and their
  // place, unless this is another playlist altogether
  const there = new Set(m.items.map(i => i.name));
  m.saved = !keep && !saved.some(x => there.has(x.name)) ? []
          : saved.map((x, i) => ({ name:x.name, on:x.on, vol:x.vol, fin:x.fin, fout:x.fout, after:i ? saved[i-1].name : null })).filter(x => !there.has(x.name));
  m.dir = dir || null;
  if (rel != null) m.folder = rel;
  if (e === activeEntry()){ renderMusicPanel(); musicRestart(); }
  renderTrackList();
  return m.items.length;
}
async function pickMusicFolder(){
  const e = activeEntry();
  if (!e){ toast(tr('Load a GPX track first.'), true); return; }
  if (!HAS_FSA){ $('#musicDirInput').click(); return; }
  let dir;
  try { dir = await showDirectoryPicker({ id:'gpxcine-music', mode:'read', startIn: projectDir || 'music' }); }
  catch(err){ if (err.name !== 'AbortError') toast(tr('Folder not accessible: ') + err.message, true); return; }
  const files = await audioFilesFromHandle(dir);
  if (!files.length){ toast(tr`No audio files (mp3, m4a, wav, ogg…) in “${dir.name}”.`, true); return; }
  const rel = projectDir ? await projectDir.resolve(dir) : null;
  const n = await loadMusic(e, files, dir, rel ? rel.join('/') : dir.name);
  toast(tr`${n} song(s) for “${e.title || e.gpxName}”` + (projectDir && !rel ? tr` — tip: put “${dir.name}” inside the project folder so it reloads automatically` : ''));
}
/* Folders: music under music/ (or musique, songs, soundtrack…), voice
   comments under audio/ (or voice, voix, comments, narration…). */
const VOICE_DIR_RE = /(^|\/)(audio|audios|voice|voices|voix|comments?|commentaires?|narration|vo)(\/|$)/i;
const MUSIC_DIR_RE = /(^|\/)(music|musics|musique|musiques|songs?|soundtrack|playlist)(\/|$)/i;
/* On opening a project: the folder noted in the project, otherwise a folder
   bearing the track's name or date that contains audio files — never one
   under audio/ (those are voice comments), and one under music/ wins. */
async function autoLoadMusic(dirs){
  let n = 0;
  dirs = dirs.filter(d => !VOICE_DIR_RE.test(d.path.join('/')));
  const musicy = d => MUSIC_DIR_RE.test(d.path.join('/')) ? 1 : 0;
  for (const t of tracks){
    const m = t.music || (t.music = musicFromSaved());
    if (m.items.length) continue;
    const cands = [];
    m.read = false;
    if (m.folder){ try { cands.push({ h:await dirAtPath(projectDir, m.folder), path:m.folder.split('/') }); m.read = true; } catch(err){ m.read = err.name === 'NotFoundError' && m.folder.includes('/'); } }
    cands.push(...dirs.filter(d => trackMatchesName(t, d.h.name)).sort((a, b) => musicy(b) - musicy(a)));
    for (const c of cands){
      const fs = await audioFilesFromHandle(c.h);
      if (fs.length){ await loadMusic(t, fs, c.h, c.path.join('/'), true); n++; break; }
    }
  }
  return n;
}

async function loadVoice(e, files, dir, rel, keep){
  files = [...files].filter(f => AUDIO_RE.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric:true }));
  const v = e.voice || (e.voice = voiceFromSaved());
  for (const it of v.items){ it.buf = null; it.peaks = null; it.decoding = null; it.an = it.ext = it.extJob = null; }
  const saved = new Map([...v.saved, ...v.items].map(x => [x.name, x])), names = new Set(files.map(f => f.name));
  // the MP3s of the ✍ Text & voice tab stay, whatever the folder
  const spoken = v.items.filter(i => !names.has(i.name) && e.script && e.script.items.some(p => p.file === i.name));
  v.items = await Promise.all(files.map(async f => {
    const x = saved.get(f.name) || {};
    return { name:f.name, file:f, dur:await audioDuration(f), on:x.on ?? true, vol:x.vol ?? 1,
             d:Number.isFinite(x.d) ? x.d : null, off:Number.isFinite(x.off) ? x.off : 0, lat:x.lat ?? null, lon:x.lon ?? null };
  }));
  v.items.push(...spoken);
  v.saved = !keep && ![...saved.keys()].some(n => names.has(n)) ? []       // see loadMusic
          : [...saved.values()].filter(x => !v.items.some(i => i.name === x.name)).map(({ name, on, vol, d, off, lat, lon }) => ({ name, on, vol, d, off, lat, lon }));
  if (rel != null) v.folder = rel;
  voiceVer++;
  if (e === activeEntry()){ renderMusicPanel(); musicRestart(); }
  renderTrackList();
  return v.items.length;
}
async function pickVoiceFolder(){
  const e = activeEntry();
  if (!e){ toast(tr('Load a GPX track first.'), true); return; }
  if (!HAS_FSA){ $('#voiceDirInput').click(); return; }
  let dir;
  try { dir = await showDirectoryPicker({ id:'gpxcine-voice', mode:'read', startIn: projectDir || 'music' }); }
  catch(err){ if (err.name !== 'AbortError') toast(tr('Folder not accessible: ') + err.message, true); return; }
  const files = await audioFilesFromHandle(dir);
  if (!files.length){ toast(tr`No audio files (mp3, m4a, wav…) in “${dir.name}”.`, true); return; }
  const rel = projectDir ? await projectDir.resolve(dir) : null;
  const n = await loadVoice(e, files, dir, rel ? rel.join('/') : dir.name);
  toast(tr`${n} voice comment(s) for “${e.title || e.gpxName}” — put the playhead where you want each one, then click “⤓ Here”.`);
}
async function autoLoadVoice(dirs){
  let n = 0;
  for (const t of tracks){
    const v = t.voice || (t.voice = voiceFromSaved());
    if (v.items.length) continue;
    const cands = [];
    v.read = false;
    if (v.folder){ try { cands.push({ h:await dirAtPath(projectDir, v.folder), path:v.folder.split('/') }); v.read = true; } catch(err){ v.read = err.name === 'NotFoundError' && v.folder.includes('/'); } }
    cands.push(...dirs.filter(d => trackMatchesName(t, d.h.name) && VOICE_DIR_RE.test(d.path.join('/'))));
    for (const c of cands){
      const fs = await audioFilesFromHandle(c.h);
      if (fs.length){ await loadVoice(t, fs, c.h, c.path.join('/'), true); n++; break; }
    }
  }
  return n;
}
function renderVoiceList(){
  const box = $('#vList'), v = curVoice(); if (!box) return;
  $('#vVol').value = Math.round((v ? v.vol : 1)*100); $('#vVolV').textContent = $('#vVol').value + '%';
  $('#vDuck').value = Math.round((v ? v.duck : VOICE_DEFAULTS.duck)*100); $('#vDuckV').textContent = $('#vDuck').value + '%';
  $('#vFade').value = fmt(v ? v.duckFade : VOICE_DEFAULTS.duckFade, 1);
  const own = new Set(((activeEntry() || {}).script || { items:[] }).items.map(p => p.file).filter(Boolean)), rec = v ? v.items.filter(i => !own.has(i.name)) : [];
  const off = v ? v.items.filter(i => i.on && i.d == null).length : 0;
  $('#voiceMix').textContent = !v || !v.items.length ? tr`No voice for this day.` : tr`${v.items.length} voice file(s)` + (off ? ' · ' + tr`⚠ ${off} not placed in the video` : '');
  $('#cVol').value = Math.round((v ? v.clips : VOICE_DEFAULTS.clips)*100); $('#cVolV').textContent = $('#cVol').value + '%';
  $('#voiceInfo').textContent = !v || !rec.length
    ? (goneSounds(v) ? tr`⚠ ${v.saved.length} comment(s) without their file` : v && v.saved.length ? tr`⚠ ${v.saved.length} comment(s) in the project: choose the folder${v.folder ? ' “' + v.folder + '”' : ''} again` : tr('No voice comments yet.'))
    : tr`${rec.length} comment(s) · ${rec.filter(i => i.d != null).length} placed` + (v.folder ? tr` · folder “${v.folder}”` : '');
  box.innerHTML = '';
  (v ? v.items : []).forEach((it, i) => {
    if (own.has(it.name)) return;                        // spoken from a passage: it has its row above
    const row = document.createElement('div');
    row.className = 'mrow vrow' + (i === voiceSel ? ' sel' : '') + (it.on ? '' : tr(' off'));
    const placed = it.d != null, t = placed ? anchorTime(it) : 0;
    row.innerHTML = trh`      <input type="checkbox" title="Use this comment" ${it.on ? 'checked' : ''}>
      <span class="nm"></span>
      <span class="du">${it.bad ? tr`unreadable` : fmtS(it.dur)}</span>
      <span class="at">${placed ? `▶ ${mmss(t)} · km ${fmt(U.dist(it.d).v, 1)}` + (it.on && t + it.dur > TL.total + 0.05 ? trh` <b style="color:var(--err)" title="The film ends before this comment: place it earlier, or lengthen the outro">${tr`⚠ cut ${fmtS(t + it.dur - TL.total)} before its end`}</b>` : '') : tr('not placed')}</span>
      <button class="here" title="Place at the playhead">⤓ Here</button>
      <label title="Comment volume">Vol <input type="range" class="v" min="0" max="200" value="${Math.round((it.vol ?? 1)*100)}"><b>${Math.round((it.vol ?? 1)*100)}%</b></label>
      <button class="go" title="Go to this comment" ${placed ? '' : 'disabled'}>▸</button>
      <button class="un" title="Take it off the timeline" ${placed ? '' : 'disabled'}>✕</button>`;
    row.querySelector('.nm').textContent = it.name.replace(/\.[^.]+$/, ''); row.querySelector('.nm').title = it.name;
    const upd = () => { voiceVer++; renderMusicPanel(); musicRestart(); };
    row.querySelector('input[type=checkbox]').onchange = ev => { it.on = ev.target.checked; upd(); };
    row.querySelector('.here').onclick = () => { Object.assign(it, anchorAt(curT)); voiceSel = i; upd(); };
    row.querySelector('.go').onclick = () => { setPlaying(false); curT = clamp(anchorTime(it), 0, TL.total); voiceSel = i; renderPreview(); renderMusicPanel(); };
    row.querySelector('.un').onclick = () => { it.d = null; upd(); };
    const vr = row.querySelector('.v');
    vr.oninput = () => { it.vol = vr.value/100; vr.nextElementSibling.textContent = vr.value + '%'; };
    vr.onchange = () => upd();
    row.onclick = ev => { if (ev.target.closest('input,button,label')) return; voiceSel = i; renderMusicPanel(); };
    box.appendChild(row);
  });
  missingSounds(box, v);
}

/* Sounds of the project whose file is not in the folder any more. The folder was
   read (`read`: it is empty, or it is gone from the project folder), so there is
   nothing to choose again. */
const goneSounds = s => !!(s && s.saved.length && (s.items.length || s.read));
function missingSounds(box, s){
  if (!goneSounds(s)) return;
  if (s.saved.length > 1){
    const row = document.createElement('div'), b = document.createElement('button'), n = s.saved.length;
    row.className = 'mnote'; row.textContent = tr`⚠ ${n} files are no longer in the folder. If you deleted them on purpose: `;
    b.className = 'forgetAll'; b.textContent = tr`Remove all ${n} from the project`;
    b.onclick = () => { if (!confirm(tr`Remove these ${n} sounds from the project, with their place and settings?` + '\n' + s.saved.map(x => x.name).join('\n'))) return; s.saved = []; renderMusicPanel(); toast(tr`${n} sounds removed from the project: remember to save.`); };
    row.append(b); box.append(row);
  }
  for (const x of s.saved){
    const row = document.createElement('div'), b = document.createElement('button');
    row.className = 'mnote'; row.textContent = tr`⚠ “${x.name}” is missing: put the file back in the folder, its settings are kept. `;
    b.textContent = tr('Forget it'); b.onclick = () => { s.saved = s.saved.filter(y => y !== x); renderMusicPanel(); };
    row.append(b); box.append(row);
  }
}

/* Same loudness for every song: energy of its louder half, brought to the quietest one's. */
async function evenOut(){
  const m = curMusic(), L = m ? m.items.filter(i => i.on && !i.bad) : [];
  if (L.length < 2){ toast(tr('Two songs at least are needed.'), true); return; }
  $('#mEven').disabled = true;
  try {
    await Promise.all(L.map(decodeItem));
    const lv = L.filter(i => i.buf).map(it => {
      const x = it.buf.getChannelData(0), B = 19200, e = [];
      for (let i = 0; i + B <= x.length; i += B){ let s = 0; for (let j = i; j < i + B; j += 4) s += x[j]*x[j]; e.push(s*4/B); }
      e.sort((a, b) => b - a); const h = e.slice(0, Math.max(1, e.length >> 1));
      return { it, l:Math.sqrt(h.reduce((a, b) => a + b, 0)/h.length) || 1e-3 };
    });
    const low = Math.min(...lv.map(x => x.l));
    for (const { it, l } of lv) it.vol = Math.max(0.1, Math.round(low/l*100)/100);
    renderMusicPanel(); musicRestart(); toast(tr('Song volumes evened out. Raise the overall volume if needed.'));
  } finally { $('#mEven').disabled = false; }
}

/* ---- the 🎵 Soundtrack tab ---- */
const MUSIC_COLORS = ['#5b9df0', '#e0823d', '#58c08a', '#c878e0', '#e0c24a', '#e0607a', '#4ac6d0'];
let musicSel = -1, voiceSel = -1, mtl = null;   // selected song / comment, timeline cache
function renderMusicPanel(){
  const m = curMusic(), box = $('#mList');
  if (!box) return;
  $('#mVol').value = Math.round((m ? m.vol : MUSIC_DEFAULTS.vol)*100);
  $('#mVolV').textContent = $('#mVol').value + '%';
  $('#mXfade').value = fmt(m ? m.xfade : MUSIC_DEFAULTS.xfade, 1);
  $('#mEnd').value = fmt(m ? m.endFade : MUSIC_DEFAULTS.endFade, 1);
  $('#mShort').value = m && m.loop ? 'loop' : !m || m.extend ? 'extend' : 'stop';
  $('#musicInfo').textContent = !m || !m.items.length
    ? (goneSounds(m) ? tr`⚠ ${m.saved.length} song(s) without their file` : m && m.saved.length ? tr`⚠ ${m.saved.length} song(s) in the project: choose the folder${m.folder ? ' “' + m.folder + '”' : ''} again` : tr('No music for this track yet.'))
    : tr`${m.items.length} song(s)` + (m.folder ? tr` · folder “${m.folder}”` : '');
  box.innerHTML = '';
  const plan = musicPlan(m), T = TL.total;
  (m ? m.items : []).forEach((it, i) => {
    const row = document.createElement('div');
    row.className = 'mrow' + (i === musicSel ? ' sel' : '') + (it.on ? '' : tr(' off'));
    row.draggable = true; row.dataset.i = i;
    const ps = plan.filter(s => s.it === it && s.start < T);
    const when = !it.on ? tr`off` : ps.length ? ps.map(s => mmss(s.start)).join(', ') : tr('not reached');
    row.innerHTML = trh`<span class="grip" title="Drag to reorder">≡</span>
      <span class="sw" style="background:${MUSIC_COLORS[i % MUSIC_COLORS.length]}"></span>
      <input type="checkbox" title="Use this song" ${it.on ? 'checked' : ''}>
      <span class="nm"></span>
      <span class="du">${it.bad ? tr`unreadable` : mmss(it.dur)}</span>
      <span class="at" title="Starts at (video time)">▶ ${when}</span>
      <label title="Song volume">Vol <input type="range" class="v" min="0" max="150" value="${Math.round((it.vol ?? 1)*100)}"><b>${Math.round((it.vol ?? 1)*100)}%</b></label>
      <label title="Fade in (s)">Fade in <input type="text" class="fi" value="${fmt(it.fin || 0, 1)}"></label>
      <label title="Fade out (s)">out <input type="text" class="fo" value="${fmt(it.fout || 0, 1)}"></label>
      <button class="up" title="Move up">▲</button><button class="dn" title="Move down">▼</button>`;
    row.querySelector('.nm').textContent = it.name.replace(/\.[^.]+$/, '');
    row.querySelector('.nm').title = it.name;
    const upd = () => { renderMusicPanel(); musicRestart(); };
    row.querySelector('input[type=checkbox]').onchange = ev => { it.on = ev.target.checked; upd(); };
    const v = row.querySelector('.v');
    v.oninput = () => { it.vol = v.value/100; v.nextElementSibling.textContent = v.value + '%'; drawMusicTimeline(true); };
    v.onchange = () => musicRestart();
    const num = (sel, key) => { const inp = row.querySelector(sel); inp.onchange = () => {
      const x = parseFloat(inp.value.replace(',', '.'));
      it[key] = Number.isFinite(x) ? clamp(x, 0, 30) : 0; upd(); }; };
    num('.fi', 'fin'); num('.fo', 'fout');
    const move = d => { const j = i + d; if (j < 0 || j >= m.items.length) return; [m.items[i], m.items[j]] = [m.items[j], m.items[i]]; musicSel = j; upd(); };
    row.querySelector('.up').onclick = () => move(-1);
    row.querySelector('.dn').onclick = () => move(1);
    row.onclick = ev => { if (ev.target.closest('input,button,label')) return; musicSel = i; renderMusicPanel(); };
    // drag & drop reordering
    row.ondragstart = ev => { ev.dataTransfer.setData('text/plain', String(i)); ev.dataTransfer.effectAllowed = 'move'; row.classList.add('drag'); };
    row.ondragend = () => row.classList.remove('drag');
    row.ondragover = ev => { ev.preventDefault(); row.classList.add('over'); };
    row.ondragleave = () => row.classList.remove('over');
    row.ondrop = ev => {
      ev.preventDefault(); row.classList.remove('over');
      const from = +ev.dataTransfer.getData('text/plain'); if (!Number.isFinite(from) || from === i) return;
      const [x] = m.items.splice(from, 1); m.items.splice(i, 0, x); musicSel = i; upd();
    };
    box.appendChild(row);
  });
  missingSounds(box, m);
  if (m && m.items.length){
    const used = plan.filter(s => s.start < T), end = used.length ? Math.min(T, used[used.length-1].end) : 0;
    const note = document.createElement('div'); note.className = 'mnote';
    note.textContent = !used.length ? tr('No song enabled.')
      : plan.need ? tr`The music is ${mmss(plan.need.miss)} too short: extending “${plan.need.it.name.replace(/\.[^.]+$/, '')}”…`
      : plan.ext ? tr`The music covers the whole video (${mmss(T)}): “${plan.extIt.name.replace(/\.[^.]+$/, '')}” was ${mmss(plan.miss)} too short and is extended, joined at ${plan.ext.joins.map(j => mmss(j + plan.find(s => s.src === plan.ext).start)).join(', ')} (red marks${plan.ext.d > 0.78 ? tr('; one join is not perfect, listen to it') : ''}).`
      : plan.again ? tr`The music covers the whole video (${mmss(T)}): no good join was found in the song, so it starts again with a crossfade.`
      : end < T - 0.5 ? tr`The music stops at ${mmss(end)}, before the end of the video (${mmss(T)}): add songs or choose “Extend to the end”.`
      : tr`The music covers the whole video (${mmss(T)}), with a ${fmt(m.endFade, 1)} s fade-out at the end.`;
    box.appendChild(note);
  }
  renderVoiceList();
  drawMusicTimeline(true);
  const wait = plan.need;
  ensureMusicDecoded(m).then(() => { if (tab === 'music' && curMusic() === m) wait || musicPlan(m).ext !== plan.ext ? (musicPlan(m).need || renderMusicPanel()) : drawMusicTimeline(true); });
  const v = curVoice();
  if (v) Promise.all(v.items.map(decodeItem)).then(() => { if (tab === 'music' && curVoice() === v) drawMusicTimeline(true); });
}
/* Timeline: ruler, the video (intro / route / outro, photo and clip stops,
   waypoints), then the songs on two alternating lanes so that crossfades
   show as overlaps, with their waveform and volume envelope. */
/* The video changed length: extends the music again once it settles. */
let extTimer = 0;
function queueExtend(){
  clearTimeout(extTimer);
  extTimer = setTimeout(() => { if (tab === 'music' && musicPlan().need) renderMusicPanel(); }, 400);
}
function drawMusicTimeline(rebuild){
  const cv = $('#mTL'); if (!cv || tab !== 'music') return;
  const dpr = devicePixelRatio || 1;
  const Wc = Math.max(200, cv.parentElement.clientWidth), Hc = 30 + 50 + 8 + 2*50 + 52;
  if (cv.width !== Math.round(Wc*dpr) || cv.height !== Math.round(Hc*dpr)){
    cv.width = Math.round(Wc*dpr); cv.height = Math.round(Hc*dpr); rebuild = true;
  }
  const T = TL.total, m = curMusic();
  const sig = [T, TL.intro, TL.outro, photoPlan.length, bestPlan.map(e => e.photo.key + e.t0).join(), notePlan.map(e => e.t0).join(), bandPlan.map(e => e.t0 + ':' + e.t1).join(), Wc, m && m.vol, m && m.xfade, m && m.endFade, m && m.loop, m && m.extend,
               m && m.items.map(i => [i.name, i.on, i.vol, i.fin, i.fout, !!i.peaks, i.dur, i.ext && i.ext.key]).join(), musicSel,
               voiceVer, voiceSel, curVoice() && curVoice().items.map(i => !!i.peaks).join(), warp && warp.extra,
               document.documentElement.dataset.theme].join('|');
  if (rebuild || !mtl || mtl.sig !== sig){
    const base = document.createElement('canvas');
    base.width = cv.width; base.height = cv.height;
    const g = base.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const txt = css.getPropertyValue('--txt').trim(), muted = css.getPropertyValue('--muted').trim(), line = css.getPropertyValue('--line').trim();
    const X = t => 8 + (Wc - 16) * clamp(t / T, 0, 1), Tt = x => (x - 8) / (Wc - 16) * T;
    // ruler
    g.font = '13px system-ui'; g.fillStyle = muted; g.textAlign = 'left';
    const step = [5, 10, 15, 30, 60, 120, 300].find(s => (Wc - 16) / (T / s) > 60) || 600;
    for (let t = 0; t <= T + 1e-6; t += step){ g.fillRect(X(t), 18, 1, 8); g.fillText(mmss(t), X(t) + 3, 14); }
    // video lane
    const vy = 30, vh = 50;
    const phase = (a, b, c) => { g.fillStyle = c; g.fillRect(X(a), vy, X(b) - X(a), vh); };
    phase(0, TL.intro, '#5a6a8655'); phase(TL.intro, TL.intro + TL.travel, ACCENT() + '44'); phase(TL.intro + TL.travel, TL.film, '#5a6a8655'); phase(TL.film, T, '#e0a03a55');
    g.fillStyle = txt; g.font = '600 13px system-ui'; g.fillText(tr('VIDEO'), X(0) + 4, vy + 12);
    if (bestLen) g.fillText(tr`BestOf`, X(TL.film) + 4, vy + 12);
    for (const w of wpTimes()){
      if (!Number.isFinite(w.tReach)) continue;
      g.fillStyle = colorAt(w.d); g.fillRect(X(w.tReach) - 1, vy, 2, vh);
      g.fillStyle = muted; g.font = '13px system-ui'; g.fillText(w.name, X(w.tReach) + 3, vy + vh - 4);
    }
    for (const e of shownMedia()){
      const a = X(TL.intro + e.t0), b = X(TL.intro + e.t1), p = e.photo;
      g.fillStyle = p.kind === 'video' ? '#c878e0aa' : '#7fd3ffaa'; g.fillRect(a, vy + 16, Math.max(2, b - a), vh - 30);
      if (p.thumb && b - a > 16){
        const im = p._ti || (p._ti = Object.assign(new Image(), { src:p.thumb }));
        if (!im.complete) im.onload = () => drawMusicTimeline(true);
        else if (im.naturalWidth){
          const h = vh - 32, w = Math.min(b - a - 2, h * im.naturalWidth / im.naturalHeight);
          g.filter = lookCss(p) || 'none'; g.drawImage(im, a + 1, vy + 17, w, h); g.filter = 'none';
        }
      }
    }
    for (const [a0, b0] of contentGaps()){          // stretches with nothing on screen: hatched
      const a = X(TL.intro + a0), b = X(TL.intro + b0);
      g.save(); g.beginPath(); g.rect(a, vy + 16, b - a, vh - 30); g.clip();
      g.strokeStyle = muted + '66'; g.lineWidth = 1;
      for (let xx = a - 20; xx < b; xx += 7){ g.beginPath(); g.moveTo(xx, vy + vh - 14); g.lineTo(xx + 14, vy + 16); g.stroke(); }
      g.restore();
    }
    for (const e of notePlan){                      // story cards
      const a = X(TL.intro + e.t0 - CARD_FADE), b = X(TL.intro + e.t1 + CARD_FADE);
      g.fillStyle = '#e9dcb4'; g.fillRect(a, vy + 16, Math.max(3, b - a), vh - 30);
      g.fillStyle = '#2c2823'; g.font = '600 13px system-ui'; if (b - a > 14) g.fillText('✎', a + 3, vy + 30);
    }
    for (const e of bandPlan){                      // caption strips
      const a = X(TL.intro + e.t0), b = X(TL.intro + e.t1);
      g.fillStyle = '#f5eddb'; g.fillRect(a, vy + vh - 12, Math.max(3, b - a), 7);
    }
    // song lanes
    const plan = musicPlan(m); if (plan.need) queueExtend();
    const ly = [vy + vh + 8, vy + vh + 8 + 50], lh = 44;
    for (const y of ly){ g.fillStyle = line; g.fillRect(8, y + lh/2, Wc - 16, 1); }
    if (!plan.length){
      g.fillStyle = muted; g.font = '13px system-ui';
      g.fillText(m && m.items.length ? tr('No song enabled.') : tr('No music: choose this track’s music folder (📁 Music folder).'), 16, ly[0] + 26);
    }
    const vp = voicePlan(), cp = clipSounds();
    plan.forEach((s, i) => {
      if (s.start >= T) return;
      const y = ly[i % 2], a = X(s.start), b = X(Math.min(s.end, T)), idx = m.items.indexOf(s.it);
      const col = MUSIC_COLORS[idx % MUSIC_COLORS.length];
      g.fillStyle = col + '30'; g.strokeStyle = idx === musicSel ? txt : col; g.lineWidth = idx === musicSel ? 2 : 1;
      g.beginPath(); if (g.roundRect) g.roundRect(a, y, b - a, lh, 6); else g.rect(a, y, b - a, lh); g.fill(); g.stroke();
      g.save(); g.beginPath(); g.rect(a, y, b - a, lh); g.clip();
      if (s.src.peaks){                    // waveform, scaled by the envelope: what you actually hear
        const pk = s.src.peaks, n = pk.length; g.fillStyle = col + 'cc';
        for (let x = Math.floor(a); x < b; x++){
          const tt = Tt(x), j = Math.floor((tt - s.start) / s.dur * n);
          if (j < 0 || j >= n) continue;
          const amp = pk[j] * Math.min(1.5, segGain(m, s, tt, vp, cp)) / 1.5 * (lh/2 - 3);
          g.fillRect(x, y + lh/2 - amp, 1, Math.max(1, 2*amp));
        }
      } else { g.fillStyle = muted; g.font = '13px system-ui'; g.fillText(s.it.bad ? tr`unreadable` : tr('decoding…'), a + 6, y + lh - 6); }
      g.strokeStyle = txt; g.lineWidth = 1.2; g.beginPath();          // volume envelope
      for (let x = Math.floor(a); x <= b; x += 2){
        const v = Math.min(1.5, segGain(m, s, Tt(x), vp, cp)) / 1.5, yy = y + lh - 2 - v*(lh - 4);
        x === Math.floor(a) ? g.moveTo(x, yy) : g.lineTo(x, yy);
      }
      g.stroke();
      g.fillStyle = '#ff5a5a'; for (const j of s.src.joins || []) g.fillRect(X(s.start + j) - 1, y, 2, lh);     // where the song is joined to itself
      g.fillStyle = txt; g.font = '600 13px system-ui'; g.fillText(`${idx + 1} · ${s.it.name.replace(/\.[^.]+$/, '')}`, a + 6, y + 12);
      g.restore();
    });
    // voice lane
    const vly = ly[1] + 52, vc = '#f06292', vo = curVoice();
    g.fillStyle = line; g.fillRect(8, vly + lh/2, Wc - 16, 1);
    g.fillStyle = muted; g.font = '600 13px system-ui'; g.textAlign = 'left'; g.fillText(tr('VOICE'), 10, vly + 12);
    if (!vp.length){
      g.font = '13px system-ui';
      g.fillText(vo && vo.items.length ? tr('No comment placed yet: open ✍ Text & voice and click “⤓ Here” on each one.') : tr('No voice yet: ✍ Text & voice.'), 60, vly + 27);
    }
    for (const p of vp){
      const a = X(p.start), b = X(Math.min(p.end, T)), sel = vo.items.indexOf(p.it) === voiceSel;
      g.fillStyle = vc + '38'; g.strokeStyle = sel ? txt : vc; g.lineWidth = sel ? 2 : 1;
      g.beginPath(); if (g.roundRect) g.roundRect(a, vly, Math.max(4, b - a), lh, 6); else g.rect(a, vly, Math.max(4, b - a), lh); g.fill(); g.stroke();
      g.save(); g.beginPath(); g.rect(a, vly, b - a, lh); g.clip();
      if (p.it.peaks){
        const pk = p.it.peaks, n = pk.length; g.fillStyle = vc + 'dd';
        for (let x = Math.floor(a); x < b; x++){
          const j = Math.floor((Tt(x) - p.start) / p.it.dur * n); if (j < 0 || j >= n) continue;
          const amp = Math.min(1, pk[j] * (vo.vol * (p.it.vol ?? 1))) * (lh/2 - 3);
          g.fillRect(x, vly + lh/2 - amp, 1, Math.max(1, 2*amp));
        }
      }
      g.fillStyle = txt; g.font = '600 13px system-ui'; g.fillText('🎙 ' + p.it.name.replace(/\.[^.]+$/, ''), a + 5, vly + 12);
      g.restore();
    }
    mtl = { sig, base, X, Tt, plan, ly, lh, Wc, Hc, vly, vp };
  }
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.drawImage(mtl.base, 0, 0);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const x = mtl.X(curT);
  c.fillStyle = '#ff5a5a'; c.fillRect(x - 1, 0, 2, Hc);
  c.beginPath(); c.moveTo(x - 5, 0); c.lineTo(x + 5, 0); c.lineTo(x, 7); c.closePath(); c.fill();
}
function initMusicTab(){
  const cv = $('#mTL');
  let drag = false;
  const tAt = ev => { const r = cv.getBoundingClientRect(); return clamp((ev.clientX - r.left - 8) / (r.width - 16), 0, 1) * TL.total; };
  const seek = t => {
    curT = t;
    if (playing){ laReset(curT); musicRestart(); } else renderPreview();
    drawMusicTimeline();
  };
  let vdrag = null;
  cv.addEventListener('pointerdown', ev => {
    if (!track) return;
    const t = tAt(ev);
    if (mtl){                               // a voice comment: drag it along the timeline
      const y = ev.clientY - cv.getBoundingClientRect().top;
      const p = y >= mtl.vly && y <= mtl.vly + mtl.lh && mtl.vp.find(p => t >= p.start && t <= p.end);
      if (p){
        vdrag = { it:p.it, grab:t - p.start, moved:false }; voiceSel = curVoice().items.indexOf(p.it);
        cv.setPointerCapture(ev.pointerId); drawMusicTimeline(true); return;
      }
    }
    if (mtl){                               // click on a song block: select it too
      const y = ev.clientY - cv.getBoundingClientRect().top;
      const hit = mtl.plan.findIndex((s, i) => t >= s.start && t <= s.end && y >= mtl.ly[i % 2] && y <= mtl.ly[i % 2] + mtl.lh);
      if (hit >= 0){ musicSel = curMusic().items.indexOf(mtl.plan[hit].it); renderMusicPanel(); }
    }
    drag = true; cv.setPointerCapture(ev.pointerId); seek(t);
  });
  cv.addEventListener('pointermove', ev => {
    if (vdrag){
      Object.assign(vdrag.it, anchorAt(clamp(tAt(ev) - vdrag.grab, 0, TL.total - 0.1)));
      vdrag.moved = true; voiceVer++; drawMusicTimeline(true); return;
    }
    if (drag) seek(tAt(ev));
  });
  cv.addEventListener('pointerup', () => {
    if (vdrag){ const m = vdrag.moved; vdrag = null; renderMusicPanel(); if (m) musicRestart(); return; }
    drag = false;
  });
  const setting = (id, key, parse) => $('#'+id).addEventListener('change', () => {
    const m = curMusic(); if (!m) return;
    m[key] = parse($('#'+id)); renderMusicPanel(); musicRestart();
  });
  const num = (lo, hi) => el => { const x = parseFloat(el.value.replace(',', '.')); return Number.isFinite(x) ? clamp(x, lo, hi) : 0; };
  setting('mXfade', 'xfade', num(0, 30));
  setting('mEnd', 'endFade', num(0, 60));
  $('#mShort').addEventListener('change', () => {
    const m = curMusic(); if (!m) return;
    m.loop = $('#mShort').value === 'loop'; m.extend = $('#mShort').value !== 'stop';
    renderMusicPanel(); musicRestart();
  });
  $('#mVol').addEventListener('input', () => {
    const m = curMusic(); if (!m) return;
    m.vol = $('#mVol').value/100; $('#mVolV').textContent = $('#mVol').value + '%'; drawMusicTimeline(true);
  });
  $('#mVol').addEventListener('change', musicRestart);
  $('#musicFolder').onclick = pickMusicFolder;
  $('#voiceFolder').onclick = pickVoiceFolder;
  $('#voiceTab').onclick = () => setTab('text');
  const vset = (id, fn) => $('#'+id).addEventListener('input', () => { const v = curVoice(); if (!v) return; fn(v); voiceVer++; drawMusicTimeline(true); });
  vset('vVol', v => { v.vol = $('#vVol').value/100; $('#vVolV').textContent = $('#vVol').value + '%'; });
  vset('vDuck', v => { v.duck = $('#vDuck').value/100; $('#vDuckV').textContent = $('#vDuck').value + '%'; });
  vset('cVol', v => { v.clips = $('#cVol').value/100; $('#cVolV').textContent = $('#cVol').value + '%'; });
  $('#cVol').addEventListener('change', musicRestart); $('#mEven').onclick = evenOut;
  $('#vVol').addEventListener('change', musicRestart); $('#vDuck').addEventListener('change', musicRestart);
  $('#vFade').addEventListener('change', () => {
    const v = curVoice(); if (!v) return;
    const x = parseFloat($('#vFade').value.replace(',', '.')); v.duckFade = Number.isFinite(x) ? clamp(x, 0.05, 5) : VOICE_DEFAULTS.duckFade;
    voiceVer++; renderMusicPanel(); musicRestart();
  });
  $('#voiceDirInput').onchange = async ev => {
    const e = activeEntry(); if (!e) return;
    const files = [...ev.target.files]; ev.target.value = '';
    const rel = files[0] && files[0].webkitRelativePath ? files[0].webkitRelativePath.split('/')[0] : '';
    toast(tr`${await loadVoice(e, files, null, rel)} voice comment(s) for “${e.title || e.gpxName}”`);
  };
  $('#musicDirInput').onchange = async ev => {
    const e = activeEntry(); if (!e) return;
    const files = [...ev.target.files]; ev.target.value = '';
    const rel = files[0] && files[0].webkitRelativePath ? files[0].webkitRelativePath.split('/')[0] : '';
    const n = await loadMusic(e, files, null, rel);
    toast(tr`${n} song(s) for “${e.title || e.gpxName}”`);
  };
  $('#mute').onclick = () => setMuted(!Music.muted);
  new ResizeObserver(() => drawMusicTimeline(true)).observe(cv.parentElement);
}
