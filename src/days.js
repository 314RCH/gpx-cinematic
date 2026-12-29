"use strict";
/* ---- the board of the days ---- */
const dayDate = e => { if (e.track.timed) return new Date(e.track.t0); const k = dateKey(e.gpxName) || dateKey(e.title); return k ? new Date(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6)) : null; };
const dayName = e => { const d = dayDate(e), t = e.title || e.gpxName.replace(/\.gpx$/i, ''); return d && !dateKey(t) ? `${d.toLocaleDateString(uiLocale(), { day:'numeric', month:'short' })} · ${t}` : d ? d.toLocaleDateString(uiLocale(), { weekday:'short', day:'numeric', month:'long' }) : t; };
const undecided = p => !p.bad && p.include == null && p.reel == null;
/* Length and choices of a day: as last seen, otherwise worked out from its files. */
function dayInfo(e){
  if (e.info) return { ...e.info, sure:true };
  const own = e.own || {}, num = id => +(id in own ? own[id] : common[id] ?? valueOf(id)) || 0;
  const kept = e.media.filter(p => !p.bad && (p.include ?? !(p.extra || e.wait))), best = e.media.filter(isBest), stop = (own.photoSlow ?? common.photoSlow) !== false;
  return { total:num('intro') + num('outro') + (+e.dur || 0) + (stop ? kept.reduce((s, p) => s + mediaDur(p) + 1, 0) : 0) + bestLength(best), kept:kept.length + best.length, left:e.media.filter(p => undecided(p) && (p.extra || e.wait)).length, sure:false };
}
function rememberDayInfo(){
  const e = activeEntry(); if (!e || !track) return;
  e.info = { total:Math.round(TL.total*10)/10, kept:photoPlan.length + bestPlan.length, left:photos.filter(p => undecided(p) && waits(p)).length };
}
const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
/* What a day's video is made of: tells whether it changed since it was exported. */
function daySigs(data = buildProjectData()){
  const set = data.settings, look = id => PER_DAY().includes(id) || ['units', 'videoLang'].includes(id);
  return new Map(tracks.map((e, i) => {
    const { gpx, media, mediaFolder, info, exported, own, wait, voice, script, ...t } = data.tracks[i];
    const m = media.map(choiceSig).filter(Boolean).sort();
    const s = {}; for (const id of Object.keys(set).filter(look)) s[id] = own && id in own ? own[id] : set[id];
    return [e, fnv(JSON.stringify([gpx.content.length, t, m, s, voice, (e.voice && e.voice.items.length)]))];
  }));
}
function renderTrackList(){
  updatePanelCounts(); rememberDayInfo();
  const ul = $('#trackList'); ul.innerHTML = '';
  const el = (cls, txt, title, tag = 'span') => Object.assign(document.createElement(tag), { className:cls, textContent:txt || '', title:title || '' });
  document.body.classList.toggle('empty', !tracks.length);
  if (tracks.length){
    const h = document.createElement('li'); h.className = 'head';
    h.append(el(), ...[tr`Day`, tr`Title`, tr`Distance`, tr`Photos and videos`, tr`Music`, tr`Voice`, tr`Video`, tr`Exported`].map(t => el('', t)), el()); ul.append(h);
  }
  const sigs = tab === 'track' && tracks.some(t => t.exported) ? daySigs() : null; let toSort = 0, done = 0;
  for (const t of tracks){
    const li = document.createElement('li'), inf = dayInfo(t), d = dayDate(t);
    if (t.id === activeId) li.className = 'on';
    const go = (cls, txt, title, where) => { const b = el(cls + ' lk', txt, title, 'button'); b.onclick = ev => { ev.stopPropagation(); if (exporting) return; if (t.id !== activeId) activate(t.id); setTab(where); }; return b; };
    const nm = el('nm', t.title || t.gpxName, t.gpxName);
    const dd = U.dist(t.track.total);
    const lost = t.expectedMedia && !t.media.length;
    const mc = go('mc' + (lost ? ' bad' : inf.left ? ' todo' : ''), lost ? tr`⚠ ${t.expectedMedia} missing` : !t.media.length ? '—' : inf.left ? tr`${inf.kept} kept · ${inf.left} to sort` : tr`${inf.kept} kept`,
      lost ? tr`${t.expectedMedia} media file(s) of the project were not found: reload the folder ${t.mediaFolder ? '“' + t.mediaFolder + '”' : ''}` : tr`Go to the photos and videos of this day`, 'choose');
    toSort += inf.left || 0; if (t.exported) done++;
    const na = t.music ? t.music.items.filter(i => i.on !== false).length : 0, nv = t.voice ? t.voice.items.filter(i => i.on !== false && i.d != null).length : 0;
    const nt = t.script ? t.script.items.filter(p => p.text.trim() && !t.voice?.items.some(i => i.name === p.file)).length : 0;
    const old = t.exported && sigs && t.exported.sig && sigs.get(t) !== t.exported.sig, when = t.exported && new Date(t.exported.at);
    const del = el('del', '×', tr`Remove this day from the project`, 'button');
    del.onclick = ev => { ev.stopPropagation(); removeTrack(t.id); };
    li.onclick = () => { if (t.id !== activeId) activate(t.id); };
    li.append(el('dot'), el('dt', d ? d.toLocaleDateString(uiLocale(), { weekday:'short', day:'numeric', month:'short' }) : '—'), nm, el('ds', `${fmt(dd.v,1)} ${dd.u}`), mc,
      go('mu' + (na ? '' : tr(' none')), na ? `🎵 ${na}` : '—', tr`Go to the soundtrack of this day`, 'music'),
      go('vo' + (nv || nt ? '' : tr(' none')), [nv ? `🎙 ${nv}` : '', nt ? tr`${nt} without sound` : ''].filter(Boolean).join(' · ') || '—', tr`Go to the texts and the voice of this day`, 'text'),
      el('du', (inf.sure ? '' : '≈ ') + mmss(inf.total), inf.sure ? '' : tr`Estimated: open this day for the exact length`),
      go('ex' + (!t.exported ? tr(' none') : old ? ' todo' : ' ok'), !t.exported ? '—' : old ? tr`changed since` : `✓ ${when.toLocaleDateString(uiLocale(), { day:'numeric', month:'short' })}`,
        !t.exported ? tr`Not exported yet` : (old ? tr`This day was changed after its export of ${when.toLocaleString(uiLocale())}` : tr`Exported on ${when.toLocaleString(uiLocale())}`), 'export'), del);
    ul.appendChild(li);
  }
  $('#boardSum').textContent = tracks.length ? [tr`${tracks.length} day(s)`, tr`${done} exported`, toSort ? tr`${toSort} photo(s) or video(s) to sort` : ''].filter(Boolean).join(' · ') : '';
  $('#trackHint').style.display = tracks.length > 1 ? '' : 'none';
  $('#dayNav').hidden = !tracks.length;
  const sel = $('#trackSel');
  sel.replaceChildren(...tracks.map(t => new Option(dayName(t), t.id, false, t.id === activeId)));
  const i = tracks.findIndex(t => t.id === activeId); $('#dayPrev').disabled = i <= 0; $('#dayNext').disabled = i < 0 || i >= tracks.length - 1;
  renderQueue();
}
function stepDay(n){ const i = tracks.findIndex(t => t.id === activeId) + n; if (tracks[i] && !exporting && !queue) activate(tracks[i].id); }

/* ---- several days exported one after the other ---- */
let queue = null;                                      // { days, now, said:Map } while it runs
const ticked = new Set();                              // days chosen for the export
function renderQueue(){
  const box = $('#expDays'); if (!box) return;
  for (const e of ticked) if (!tracks.includes(e)) ticked.delete(e);
  $('#expMany').hidden = tracks.length < 2;
  const y = box.scrollTop;
  box.replaceChildren(...tracks.map(e => {
    const li = document.createElement('label'), c = Object.assign(document.createElement('input'), { type:'checkbox', checked:ticked.has(e), disabled:!!queue }), inf = dayInfo(e);
    c.onchange = () => { c.checked ? ticked.add(e) : ticked.delete(e); renderQueue(); };
    const said = queue && queue.said.get(e) || (e.exported ? tr`exported on ${new Date(e.exported.at).toLocaleDateString(uiLocale(), { day:'numeric', month:'short' })}` : '');
    const n = document.createElement('span'), s = document.createElement('i'); n.textContent = dayName(e); s.textContent = [said, mmss(inf.total)].filter(Boolean).join(' · ');
    li.append(c, n, s); if (queue && queue.now === e) li.className = 'now'; return li;
  }));
  box.scrollTop = y;
  const total = [...ticked].reduce((s, e) => s + dayInfo(e).total, 0);
  $('#expRun').disabled = !ticked.size || !!queue || exporting; $('#expRun').textContent = ticked.size ? tr`Export ${ticked.size} day(s) · ${mmss(total)} of video` : tr`Export the ticked days`;
}
const videoName = e => { const d = dayDate(e), t = slugify(e.title || e.gpxName.replace(/\.gpx$/i, '')), k = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''; return `${[k, dateKey(t) ? '' : t].filter(Boolean).join('-')}-${W}x${H}.mp4`; };
/* exportVideo() tells how it ended; the day then keeps the date of its video. */
async function exportDay(file){
  const e = activeEntry(), part = file ? null : exportPart(); if (!e) return exportVideo();
  const r = await exportVideo(file ? { file } : { part }) || (cancelFlag ? 'canceled' : 'done');
  if (r === 'done' && !part){ rememberDayInfo(); e.exported = { at:new Date().toISOString(), sig:daySigs().get(e) || '' }; renderTrackList(); }
  return r;
}
async function exportDays(){
  const days = tracks.filter(e => ticked.has(e)); if (!days.length || queue || exporting) return;
  let dir = null; const names = new Map();
  for (const e of days){ let n = videoName(e); for (let i = 2; [...names.values()].includes(n); i++) n = videoName(e).replace('.mp4', `-${i}.mp4`); names.set(e, n); }
  if (HAS_FSA){
    try { dir = await showDirectoryPicker({ id:'gpxcine-export', mode:'readwrite', ...(projectDir ? { startIn:projectDir } : {}) }); }
    catch(err){ if (err.name !== 'AbortError') toast(tr`Folder not accessible: ${err.message}`, true); return; }
    const there = []; for (const n of names.values()) if (await dir.getFileHandle(n).then(() => true, () => false)) there.push(n);
    if (there.length && !confirm(tr`${there.length} video(s) of the same name are already in “${dir.name}”. Replace them?` + '\n' + there.join('\n'))) return;
  }
  const back = activeId; let n = 0, stopped = false; const wrong = [];
  queue = { days, now:null, said:new Map(days.map(e => [e, tr`waiting`])) };
  try {
    for (const e of days){
      if (!tracks.includes(e)) continue;
      queue.now = e; queue.said.set(e, tr`in progress…`);
      activate(e.id); setTab('export'); renderQueue();
      await loadExtras(e); await e.extraJob;                  // the photos of others chosen for this day
      let r = 'failed';
      try { r = await exportDay(dir && await dir.getFileHandle(names.get(e), { create:true })); } catch(err){ console.error('export', err); }
      queue.said.set(e, r === 'done' ? '✓' : r === 'canceled' ? tr`canceled` : tr`failed`);
      if (r === 'canceled'){ stopped = true; break; }
      if (r === 'done'){ n++; ticked.delete(e); } else wrong.push(dayName(e));
    }
  } finally {
    queue = null; if (tracks.some(t => t.id === back)) activate(back); renderTrackList();
  }
  toast((stopped ? tr`Export stopped: ${n} of ${days.length} video(s) finished.` : tr`${n} of ${days.length} video(s) exported${dir ? ` → ${dir.name}` : ''}.`) + (wrong.length ? ' ' + tr`Failed: ${wrong.join(', ')}` : ''), !!wrong.length);
}
