"use strict";
/* ======================================================================== */
/*  UNDO AND REDO                                                           */
/* ======================================================================== */
/* One history for the whole application. Nothing has to announce its changes:
   after each action of the user, the project is compared with its last known
   state, part by part (texts, places, roads, media…), and what differs becomes
   one step. Files are never part of a step: loading photos, music or a
   generated voice is not undone, and a restored track finds its files again.
   A text being typed is left to the undo of its own field. */
const Undo = (() => {
  const MAX = 200, media = ['manual', 'proposal', ...Object.keys(MEDIA_CHOICES).map(k => MEDIA_CHOICES[k].prop || k)];
  const pick = (o, keys) => { const r = {}; for (const k of keys) r[k] = o[k] ?? null; return r; };
  /* The lists of a track: where they are, what is kept of an item. `files`: new
     items come from a loaded file, not from a decision. */
  const LISTS = {
    waypoints:{ name:'places', get:e => e.waypoints, of:w => pick(w, ['name','d','lat','lon','kind','color']) },
    roads:{ name:'roads', get:e => e.roads || (e.roads = []), of:r => pick(r, ['name','d','lat','lon','color']) },
    pois:{ name:'places', get:e => e.pois || (e.pois = []), of:q => pick(q, ['name','lat','lon','type','bg','fg','aim']) },
    notes:{ name:'notes', get:e => e.notes || (e.notes = []), of:n => pick(n, ['d','lat','lon','style','title','text','dur']) },
    media:{ name:'photos and videos', files:true, get:e => e.media, of:p => ({ ...pick(p, media), lat:p.est ? null : p.lat, lon:p.est ? null : p.lon }) },
    music:{ name:'music', files:true, get:e => e.music ? e.music.items : [], of:i => pick(i, ['on','vol','fin','fout']) },
    voice:{ name:'voice', files:true, get:e => e.voice ? e.voice.items : [], of:i => pick(i, ['on','vol','d','off','lat','lon']) },
    script:{ name:'passages', files:true, get:e => e.script ? e.script.items : [], of:p => pick(p, ['text','d','off','lat','lon','on','vol','after']) },
  };
  const VALUES = {
    texts:{ name:'titles and duration', of:e => pick(e, [...TRACK_FIELDS, ...TRACK_OPTIONS]), put:(e, v) => Object.assign(e, v) },   // `own`: the settings kept for this day alone
    mix:{ name:'sound settings', of:e => ({ m:e.music ? pick(e.music, ['vol','xfade','endFade','loop','extend']) : null, v:e.voice ? pick(e.voice, ['vol','duck','duckFade','clips']) : null }),
          put:(e, v) => { if (v.m && e.music) Object.assign(e.music, v.m); if (v.v && e.voice) Object.assign(e.voice, v.v); } },
  };
  const ids = new WeakMap(); let nextId = 1;
  const idOf = o => ids.get(o) || (ids.set(o, nextId++), nextId - 1);
  const settings = () => { const o = collectSettings(); for (const k of ['title', 'subtitle', 'dur']) delete o[k]; return o; };

  let base = null, past = [], future = [], pressed = false, working = false;
  function read(){
    const s = { settings:JSON.stringify(settings()), tracks:[...tracks], project:{ projectBase, projectDir, projectFileHandle, projectFilePath }, of:new Map() };
    for (const e of tracks){
      const o = {};
      for (const k in LISTS){ const L = LISTS[k].get(e); o[k] = { refs:[...L], json:L.map(x => JSON.stringify(LISTS[k].of(x))) }; o[k].sig = o[k].refs.map((r, i) => idOf(r) + o[k].json[i]).join('\n'); }
      for (const k in VALUES) o[k] = { sig:JSON.stringify(VALUES[k].of(e)) };
      s.of.set(e, o);
    }
    return s;
  }
  function reset(){ base = read(); past = []; future = []; buttons(); }
  const busy = () => exporting || working || pressed || typing();
  const typing = () => { const el = document.activeElement; return !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || el.tagName === 'INPUT' && /^(text|number|search|password|url|email)$/.test(el.type)); };

  function check(){
    if (!base || exporting || working || ChooseTab.following()) return;                      // a label and the search for its object: one step
    const now = read(), old = base, step = [];
    base = now;
    const kept = old.tracks.filter(e => now.of.has(e));
    if (now.tracks.length && !kept.length){ past = []; future = []; buttons(); return; }       // another project
    if (now.settings !== old.settings) step.push({ part:'settings', a:old.settings, b:now.settings });
    if (kept.length < old.tracks.length || (kept.length === now.tracks.length && kept.some((e, i) => now.tracks[i] !== e)))
      step.push({ part:'tracks', a:old.tracks, b:now.tracks, pa:old.project, pb:now.project });
    for (const e of kept){
      const a = old.of.get(e), b = now.of.get(e);
      for (const k in a) if (a[k].sig !== b[k].sig){
        const L = LISTS[k];
        if (L && L.files){
          const had = new Set(a[k].refs), has = new Set(b[k].refs), more = b[k].refs.some(r => !had.has(r)), less = a[k].refs.some(r => !has.has(r));
          if (k !== 'script' && (more || (less && k !== 'voice'))){ if (less) forget(e, k); continue; }           // files loaded or put aside
        }
        step.push({ part:k, e, a:a[k], b:b[k] });
      }
    }
    if (!step.length) return;
    step.at = activeId; step.time = Date.now();
    const last = past[past.length-1];
    if (last && !future.length && same(last, step) && step.time - last.time < 1500){           // one slider, several stops: one step
      last.forEach((x, i) => { x.b = step[i].b; }); last.time = step.time;
    } else { past.push(step); if (past.length > MAX) past.shift(); }
    future = []; buttons();
  }
  const same = (x, y) => x.length === 1 && y.length === 1 && x[0].part === y[0].part && x[0].e === y[0].e && ['settings', 'texts', 'mix'].includes(x[0].part) && keyOf(x[0]) === keyOf(y[0]);
  const keyOf = s => { const a = JSON.parse(s.part === 'settings' ? s.a : s.a.sig), b = JSON.parse(s.part === 'settings' ? s.b : s.b.sig); return Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(); };
  function forget(e, k){
    for (const H of [past, future]) for (let i = H.length - 1; i >= 0; i--){
      const at = H[i].at, left = H[i].filter(s => !(s.e === e && s.part === k));
      if (left.length < H[i].length){ if (left.length) H[i] = Object.assign(left, { at, time:0 }); else H.splice(i, 1); }
    }
  }

  /* From state `from` to state `to`; what neither of them knows stays. */
  function apply(s, to, from){
    if (s.part === 'settings'){
      const v = JSON.parse(to), w = JSON.parse(from), o = {}; for (const k in v) if (v[k] !== w[k]) o[k] = v[k];
      putSettings(o); return;
    }
    if (s.part === 'tracks'){
      const add = tracks.filter(e => !to.includes(e) && !from.includes(e)), empty = !tracks.length;
      tracks = [...to, ...add];
      if (empty){ const p = to === s.a ? s.pa : s.pb; ({ projectBase, projectDir, projectFileHandle, projectFilePath } = p); }
      return;
    }
    const { e, part:k } = s; if (!tracks.includes(e)) return;
    if (VALUES[k]){
      const v = JSON.parse(to.sig), w = JSON.parse(from.sig), o = {};
      for (const x in v) if (JSON.stringify(v[x]) !== JSON.stringify(w[x])) o[x] = v[x];
      VALUES[k].put(e, o); return;
    }
    const L = LISTS[k].get(e), was = new Map(from.refs.map((r, i) => [r, from.json[i]])), want = new Set(to.refs), cur = new Set(L);
    const fixed = k === 'media' || k === 'music', touched = [];
    to.refs.forEach((r, i) => {
      if (was.get(r) === to.json[i] || (fixed && !cur.has(r))) return;
      const v = JSON.parse(to.json[i]), crop = k === 'media' && JSON.stringify([r.crop ?? null, r.look ?? null, r.full ?? null]) !== JSON.stringify([v.crop, v.look, v.full]);
      Object.assign(r, v);
      if (k === 'media'){ r.est = null; if (crop) cropChanged(r); touched.push(r); }
    });
    if (k !== 'media') L.splice(0, L.length, ...to.refs.filter(r => !fixed || cur.has(r)), ...L.filter(r => !want.has(r) && !was.has(r)));
    if (touched.length) writePhotoMemo(touched);
    return touched;
  }
  function names(step){
    const L = [...new Set(step.map(s => s.part === 'settings' ? 'settings' : s.part === 'tracks' ? tr('days of the project') : (LISTS[s.part] || VALUES[s.part]).name))];
    return L.map(x => tr(x)).join(', ');
  }
  function go(back){
    if (exporting) return;
    ChooseTab.stopFollowing();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    if (back) check();
    const from = back ? past : future, step = from.pop();
    if (!step){ toast(back ? tr`Nothing to undo.` : tr`Nothing to redo.`); return; }
    if (clickMode) setClickMode(null);
    working = true;
    try {
      let shown = null;
      for (const s of step){ const t = apply(s, back ? s.a : s.b, back ? s.b : s.a); if (t && t.length) shown = t; }
      (back ? future : past).push(step);
      const e = step.map(s => s.e).find(e => e && tracks.includes(e));
      redraw(step, e, shown);
      toast((back ? tr`Undone: ${names(step)}` : tr`Redone: ${names(step)}`) + (e && tracks.length > 1 ? ` · ${e.title || e.gpxName}` : ''));
    } finally { working = false; base = read(); buttons(); }
  }
  function redraw(step, e, shown){
    const days = step.some(s => s.part === 'tracks'), t = curT;
    voiceVer++; wpTimesDirty = true; lastDoneIdx = -1; reelDirty = true;
    if (!tracks.length){ clearActive(); updateProjectInfo(); return; }
    const back = days && step.flatMap(s => s.part === 'tracks' ? tracks.filter(x => !(s.a.includes(x) && s.b.includes(x))) : [])[0];
    const id = back ? back.id : e ? e.id : tracks.some(x => x.id === step.at) ? step.at : activeId;
    if (id !== activeId || days || !track){ activate(tracks.some(x => x.id === id) ? id : tracks[0].id); updateProjectInfo(); }
    else {
      fillTrackFields(activeEntry()); fillSettings(activeEntry()); syncLabels(); applyTrackWidth(); saveSettings(); if (step.some(s => s.part === 'settings')) invalidateOverview();
      pushRoute(); renderWpList(); renderRoadList(); renderNoteList(); showTrackInfo(); renderTrackList();
      refreshPhotos(); curT = Math.min(t, TL.total);
      if (editing){ refreshMarkers(); refreshPoiMarkers(); refreshRoadMarkers(); }
      if (tab === 'music') renderMusicPanel();
      if (tab === 'text') renderTextPanel();
      renderPreview();
    }
    if (shown && shown.length === 1) flashPhoto(shown[0]);
    musicRestart();
  }
  function buttons(){
    const u = past[past.length-1], r = future[future.length-1];
    $('#undoBtn').disabled = !u; $('#undoBtn').title = u ? tr`Undo: ${names(u)} (⌘Z)` : tr`Undo (⌘Z)`;
    $('#redoBtn').disabled = !r; $('#redoBtn').title = r ? tr`Redo: ${names(r)} (⇧⌘Z)` : tr`Redo (⇧⌘Z)`;
  }
  let edited = null;                                   // the field being typed in: ⌘Z is its own as long as it has changed something
  function init(){
    addEventListener('input', e => { edited = e.target; }, true); addEventListener('focusin', () => { edited = null; }, true);
    let t = 0; const soon = () => { clearTimeout(t); t = setTimeout(() => { if (!busy()) check(); }, 60); };
    addEventListener('pointerdown', () => { pressed = true; }, true);
    for (const n of ['pointerup', 'pointercancel', 'dragend', 'blur']) addEventListener(n, ev => { if (ev.type === 'blur' && ev.target !== window) return; pressed = false; soon(); }, true);
    for (const n of ['click', 'keyup', 'drop', 'focusout']) addEventListener(n, soon, true);
    addEventListener('change', () => setTimeout(() => { if (!pressed) check(); }, 60), true);       // a field just filled in, even if the next one is open
    setInterval(() => { if (!busy() && !document.hidden) check(); }, 1500);          // what ends later: road detection, a folder being read
    $('#undoBtn').onclick = () => go(true); $('#redoBtn').onclick = () => go(false);
    document.addEventListener('keydown', e => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || (typing() && edited === document.activeElement)) return;
      const k = e.key.toLowerCase(), redo = k === 'y' && !e.metaKey || k === 'z' && e.shiftKey;
      if (k !== 'z' && !redo) return;
      e.preventDefault(); e.stopImmediatePropagation(); go(!redo);
    }, true);
    reset();
  }
  return { init, check, reset, undo:() => go(true), redo:() => go(false), get size(){ return [past.length, future.length]; }, get steps(){ return past; }, relabel:buttons };
})();
