"use strict";
/* ======================================================================== */
/*  CHOOSE TAB: SORT, CROP AND CUT                                          */
/* ======================================================================== */
/* Everything about the choice of the media in one place: the stops of the
   video as rows of cards to drag, what comes after the film (BestOf), what only goes by in the strip, what is
   left out, and “To sort” (other folders, no position yet), which stays at
   the top while the stops scroll. Beside it, the medium itself: crop frame,
   or cutting bar where the picture and the sound follow the mouse. */

/* Sound of a clip under the mouse: the file is decoded once, then short grains
   are played, since a paused <video> being searched is silent. */
const ClipSound = (() => {
  const RATE = 22050, KEEP = 3, MAX = 700e6, cache = new Map();
  let ac = null, last = 0;
  function load(p, ready){
    if (cache.has(p)) return;
    const o = { pcm:null, peaks:null }; cache.set(p, o);
    while (cache.size > KEEP) cache.delete(cache.keys().next().value);
    if (p.file.size > MAX) return;
    (async () => {
      const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await p.file.arrayBuffer());
      if (cache.get(p) !== o) return;
      const n = a.numberOfChannels, pcm = new Float32Array(a.length);
      for (let c = 0; c < n; c++){ const x = a.getChannelData(c); for (let i = 0; i < x.length; i++) pcm[i] += x[i]/n; }
      const N = 600, k = pcm.length/N, pk = new Float32Array(N); let top = 1e-4;
      for (let i = 0; i < N; i++){ let m = 0; for (let j = Math.floor(i*k); j < (i+1)*k; j += 4) m = Math.max(m, Math.abs(pcm[j] || 0)); pk[i] = m; top = Math.max(top, m); }
      o.pcm = pcm; o.peaks = pk.map(x => x/top);
      ready && ready(p);
    })().catch(() => {});                              // no sound track, or one the browser cannot read
  }
  function grain(p, t){
    const x = cache.get(p)?.pcm, now = performance.now();
    if (!x || now - last < 70) return;
    last = now; ac ??= new AudioContext();
    if (ac.state !== 'running'){ ac.resume(); return; }
    const L = Math.round(.16*RATE), f = .03*RATE; if (x.length < L) return;
    const a = clamp(Math.round(t*RATE), 0, x.length - L), b = ac.createBuffer(1, L, RATE), y = b.getChannelData(0);
    for (let i = 0; i < L; i++) y[i] = x[a+i]*Math.min(1, i/f, (L-i)/f);
    const s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start();
  }
  /* The same, for a part of the clip only (from 0 to 1): finer when the bar is zoomed. */
  function part(p, a, b){
    const o = cache.get(p); if (!o?.pcm || (a <= 0 && b >= 1)) return o?.peaks || null;
    const N = 600, x = o.pcm, i0 = a*x.length, k = (b - a)*x.length/N, st = Math.max(1, Math.floor(k/400)), pk = new Float32Array(N); let top = 1e-4;
    for (let i = 0; i < N; i++){ let m = 0; for (let j = Math.floor(i0 + i*k), e = i0 + (i + 1)*k; j < e; j += st) m = Math.max(m, Math.abs(x[j] || 0)); pk[i] = m; top = Math.max(top, m); }
    return pk.map(v => v/top);
  }
  return { load, grain, peaks:part, clear:() => cache.clear() };
})();

const ChooseTab = (() => {
  let cur = null, k = 0, cropping = false, tuning = false, drag = null, until = null, hover = null, aim = null, armed = true, mode = 'stops', filter = 'sort', mont = null;
  let tagging = false, tagSel = 0, tagNew = false, tagJob = null, tagBoxes = [], tagMouse = null, tagDrag = null, tagAim = TAG.r, tagFrame = null, stageBox = null;   // labels: see “labels that follow an object”
  let view = null, fine = null, fineTimer = 0;               // the part of the clip shown by the bar, when zoomed: { a, b }; its pictures
  const marks = new Set(), hidden = new Set();               // several media chosen at once; authors not listed while sorting
  const mk = (t, o = {}, ...kids) => { const e = Object.assign(document.createElement(t), o); e.append(...kids); return e; };
  const btn = (t, f, title = '', on = false) => mk('button', { textContent:t, title, className:on ? 'on' : '', onclick:ev => { ev.currentTarget.blur(); f(); } });
  const vid = () => $('#chStage video');
  const kmOf = p => {
    const l = photoLink(p); if (!l) return p.proposal ? tr('position suggested from time') : tr('no position');
    const off = l.near ? '' : ` · ${p.include ? tr`detour` : tr('off track,')} ${fmt(U.dist(l.off).v, l.off < 10000 ? 1 : 0)} ${U.dist(l.off).u}`;
    // a hand-set place far from the file's own GPS is worth a look: often a slip
    const gap = p.manual && p.exifGeo ? haversine({ lon:p.lon, lat:p.lat }, { lon:p.exifLon, lat:p.exifLat }) : 0;
    const far = gap > 1000 ? tr` · placed by hand, ${fmt(U.dist(gap).v, gap < 10000 ? 1 : 0)} ${U.dist(gap).u} from its GPS` : '';
    return `${p.est ? '≈ ' : ''}km ${fmt(U.dist(l.d).v, 1)}${off}${far}`;
  };
  const hour = p => p.date ? p.date.toLocaleTimeString(uiLocale(), { hour:'2-digit', minute:'2-digit' }) : p.name;
  const byTime = (a, b) => ((a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity)) || a.name.localeCompare(b.name, 'en', { numeric:true });

  /* ---- where a medium stands ---- */
  function place(p){
    if (p.bad) return 'out';
    if (isBest(p)) return 'best';
    if (photoIncluded(p)) return 'keep';
    if (reelIncluded(p)) return 'strip';
    const l = photoLink(p);
    return (p.include == null && p.reel == null) || (!l && (p.include || p.reel)) ? 'sort' : 'out';
  }
  const inVideo = p => ['keep', 'best'].includes(place(p));
  const inPlace = w => photos.filter(p => place(p) === w).sort(byTime);
  /* “To sort” can list the photos only, or the videos only. */
  const KINDS = [['photo', 'Photos'], ['video', 'Videos']], listed = { photo:true, video:true };
  const kindOf = p => p.kind === 'video' ? 'video' : 'photo', toSort = () => inPlace('sort').filter(p => listed[kindOf(p)]);
  let folded = false; try { folded = !!localStorage.getItem('gpxcine.sortFold'); } catch(e){}
  function sortHead(all, shown){
    const h = head(tr('To sort'), activeEntry()?.extraJob ? tr('reading the other photos of this day…') : !all.length ? tr('no photo waiting. To see those of another folder: ＋ Other photos…')
      : shown.length < all.length ? tr`${shown.length} shown of ${all.length} not in the video yet` : tr`${all.length} not in the video yet`, '');
    h.lastChild.className = 'chKinds';
    h.lastChild.append(...KINDS.map(([k, name]) => {
      const c = mk('input', { type:'checkbox', checked:listed[k] });
      c.dataset.kind = k;
      c.onchange = () => { listed[k] = c.checked; render(); $('#chSort .zz').scrollTop = 0; $(`#chSort [data-kind=${k}]`).focus({ preventScroll:true }); };
      return mk('label', {}, c, `${tr(name)} (${all.filter(p => kindOf(p) === k).length})`);
    }));
    if (all.length && mode !== 'sort') h.lastChild.append(Object.assign(btn(folded ? tr`▼ Unfold` : tr`▲ Fold`, () => { folded = !folded; try { localStorage.setItem('gpxcine.sortFold', folded ? '1' : ''); } catch(e){} render(); }, folded ? tr`Show the photos and videos to sort` : tr`Leave only this line, to see the stops`), { id:'chFold' }));
    return h;
  }

  /* ---- changes ---- */
  function change(list, fn){
    fn(); commit(list);
  }
  function commit(list){ writePhotoMemo(list); reelDirty = true; refreshPhotos(); }
  /* ---- sorting ---- */
  const cards = () => [...$$('#chList .cc')].map(c => c.dataset.key);
  const chosen = p => marks.size > 1 && marks.has(p) ? photos.filter(x => marks.has(x)) : [p];
  function after(L){                                          // the next one to look at, once these are decided
    const C = cards(), i = Math.max(...L.map(p => C.indexOf(p.key))), left = key => photos.find(x => x.key === key && !L.includes(x));
    return C.slice(i + 1).map(left).find(Boolean) || C.slice(0, Math.max(0, i)).reverse().map(left).find(Boolean) || null;
  }
  function decide(p, what, stay){
    if (!p) return;
    const L = chosen(p).filter(x => !x.bad && place(x) !== what), lost = what === 'out' || what === 'best' ? [] : L.filter(x => !photoLink(x)), go = L.filter(x => !lost.includes(x));
    const next = stay ? null : after(chosen(p));
    if (lost.length) toast(lost.length === 1 ? tr`This file has no position: drag it into a stop or onto the map.` : tr`${lost.length} files have no position: they stay to sort. Drag them into a stop or onto the map.`, true);
    if (go.length){
      if (what === 'strip' && !reelOn()){ $('#showReel').checked = true; saveSettings(); toast(tr`The carousel is now on: that is where “Strip only” shows. To turn it off: Look tab.`); }
      change(go, () => go.forEach(x => put(x, what)));
    } else if (lost.length || p.bad) return;
    marks.clear();
    if (next && cur === p) show(next); else render();
  }
  function put(p, what){
    if (what === 'best'){ p.include = p.reel = false; p.best = true; p.ord = null; return; }
    if (p.best){ p.best = p.ord = null; }
    const near = photoLink(p)?.near && !waits(p);
    p.include = what === 'keep';
    p.reel = what === 'out' ? false : what === 'strip' ? (near ? null : true) : p.reel === false ? null : p.reel;
    if (what === 'keep' && waits(p) && p.reel == null) p.reel = true;
    if (what !== 'keep') p.ord = null;
  }
  /* Every photo, or every video, in one go. Those without a position stay where they are, unless left out. */
  function decideAll(kind, what){
    const anywhere = what === 'out' || what === 'best';
    const all = photos.filter(p => !p.bad && (p.kind === 'video') === (kind === 'video')), L = all.filter(p => (anywhere || photoLink(p)) && place(p) !== what);
    const no = anywhere ? 0 : all.filter(p => !photoLink(p)).length;
    if (L.length) change(L, () => L.forEach(p => put(p, what)));
    toast((what === 'keep' ? tr`${L.length} added to the video.` : what === 'strip' ? tr`${L.length} now only in the strip.` : what === 'best' ? tr`${L.length} now in the BestOf.` : tr`${L.length} left out.`) + (no ? ' ' + tr`${no} without a position: not changed.` : '') + ' ' + tr`Undo brings them back.`);
  }
  function keepWaiting(){
    const all = inPlace('sort'), L = all.filter(p => photoLink(p)), no = all.length - L.length;
    if (L.length) change(L, () => L.forEach(p => put(p, 'keep')));
    toast(tr`${L.length} added to the video.` + (no ? ' ' + tr`${no} without a position: not changed.` : ''), !L.length && !!no);
  }
  /* Into a stop, in front of a given card or at the end. A medium taken
     elsewhere is moved to that stop: a stop is a place on the track. */
  function intoStop(p, g, before){
    if (p.bad || p === before) return;
    const rest = g.filter(x => x !== p), at = before ? rest.indexOf(before) : rest.length;
    if (!rest.length) return;
    const ds = rest.map(x => photoLink(x).d), l = photoLink(p);
    const here = g.includes(p) || (l && l.d >= Math.min(...ds) - 150 && l.d <= Math.max(...ds) + 150);
    change([p, ...rest], () => {
      if (!here){
        const d = photoLink(before || rest[rest.length-1]).d, s = stateAt(track, d);
        Object.assign(p, { lat:s.lat, lon:s.lon, manual:true, passD:d, est:null, proposal:null });
      }
      p.include = true; p.best = null; if (p.reel === false || waits(p)) p.reel = waits(p) ? true : null;
      rest.splice(at, 0, p); rest.forEach((x, i) => { x.ord = i; });
    });
    show(p);
  }
  /* Into the BestOf, in front of a given card or at the end; its order is then the one shown. */
  function intoBest(p, before){
    if (p.bad || p === before) return;
    const rest = bestList().filter(x => x !== p); rest.splice(before ? rest.indexOf(before) : rest.length, 0, p);
    change([p, ...rest], () => { if (place(p) !== 'best') put(p, 'best'); rest.forEach((x, i) => { x.ord = i; }); });
    show(p);
  }
  function drop(p, to, before){
    const several = chosen(p); if (several.length > 1 && (Array.isArray(to) || to === 'best' || to.d != null)){ marks.clear(); for (const x of several) drop(x, to, before); return; }
    if (Array.isArray(to)) return intoStop(p, to, before);
    if (to === 'best') return intoBest(p, before);
    if (to.d != null){                                        // a named place without a stop yet
      if (p.bad) return;
      const s = stateAt(track, to.d);
      change([p], () => {
        Object.assign(p, { lat:s.lat, lon:s.lon, manual:true, passD:to.d, est:null, proposal:null, ord:null, include:true, best:null });
        if (p.reel === false || waits(p)) p.reel = waits(p) ? true : null;
      });
      return show(p);
    }
    if (to !== 'sort'){ decide(p, to, true); return show(p); }
    if (photoLink(p)?.near && !waits(p)){ toast(tr('Already on the track: choose a stop, the strip or “Left out”.'), true); return; }
    change(several, () => several.forEach(x => { if (!photoLink(x)?.near || waits(x)) x.include = x.reel = x.ord = x.best = null; }));
  }

  /* ---- cropped picture in a box: whole (contain) or filling it (cover) ---- */
  function fit(el, bw, bh, c, cover){
    const nw = el.naturalWidth || el.videoWidth, nh = el.naturalHeight || el.videoHeight;
    if (!nw || !nh || !bw || !bh) return null;
    const [x, y, w, h] = c || [0, 0, 100, 100], rw = nw*w/100, rh = nh*h/100;
    const s = cover ? Math.max(bw/rw, bh/rh) : Math.min(bw/rw, bh/rh);
    const X = bw/2 - nw*s*(x + w/2)/100, Y = bh/2 - nh*s*(y + h/2)/100;
    Object.assign(el.style, { width:nw*s + 'px', height:nh*s + 'px', left:X + 'px', top:Y + 'px',
                              clipPath:c ? `inset(${y}% ${100-x-w}% ${100-y-h}% ${x}%)` : '' });
    return { x:X, y:Y, w:nw*s, h:nh*s };
  }

  /* ---- list ---- */
  const CW = 116, CH = 87;
  /* A dot on a video with labels, in their colours. */
  function tagDots(p, c = cardFor(p)){
    if (!c) return; c.querySelector('.dots')?.remove(); const L = tagsOf(p); if (!L.length) return;
    c.append(mk('div', { className:'dots' }, ...[...new Set(L.map(g => g.c || TAG.color))].slice(0, 5).map(v => { const i = mk('i'); i.style.background = v; return i; })));
  }
  function card(p, stop){
    const b = mk('div', { className:'cc' + (p === cur ? ' sel' : '') + (marks.has(p) ? ' mark' : '') + (mode === 'sort' ? ' is-' + place(p) : ''), draggable:true, tabIndex:0, title:p.name + (p.extra ? ` · ${p.extra}` : '') + (p.bad ? tr(' · unreadable') : '') });
    b.dataset.key = p.key; b.setAttribute('role', 'button');
    const im = mk('img', { alt:'', draggable:false }); im.onload = () => fit(im, CW, CH, p.crop, true);
    im.style.filter = lookCss(p); if (p.thumb) im.src = p.thumb;
    b.append(im, mk('span', { textContent:(p.kind === 'video' ? '▶ ' : '') + hour(p) + (stop ? ' · ' + fmtS(mediaDur(p)) : p.bad || photoLink(p) ? '' : p.proposal ? tr(' · place?') : tr(' · no place')) })); tagDots(p, b);
    if (tagsOf(p).length) b.title += ' · ' + tr`🏷 Labels` + ` (${tagsOf(p).length})`;
    b.onclick = ev => {
      if (ev.shiftKey && cur){                                // from the current one to this one
        const C = cards(), a = C.indexOf(cur.key), z = C.indexOf(p.key);
        if (a >= 0){ marks.clear(); for (const key of C.slice(Math.min(a, z), Math.max(a, z) + 1)) marks.add(photos.find(x => x.key === key)); render(); return; }
      }
      if (ev.metaKey || ev.ctrlKey){ if (!marks.size && cur) marks.add(cur); marks.has(p) ? marks.delete(p) : marks.add(p); if (marks.has(p)) return show(p, true); render(); return; }
      show(p);
    };
    b.ondragstart = ev => { drag = dragMedia = p; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-gpxcine-choose', p.key); };
    b.ondragend = () => { drag = dragMedia = null; $$('#chList .over,#chList .hot').forEach(x => x.classList.remove('over', 'hot')); };
    return b;
  }
  function zone(list, to){
    const z = mk('div', { className:'zz' }); z.append(...list.map(p => card(p, Array.isArray(to) || to === 'best')));
    z.ondragover = ev => {
      if (!drag) return; ev.preventDefault(); z.classList.add('hot');
      const c = ev.target.closest('.cc'); $$('#chList .over').forEach(x => x !== c && x.classList.remove('over')); if (c && (Array.isArray(to) || to === 'best')) c.classList.add('over');
    };
    z.ondragleave = ev => { if (!z.contains(ev.relatedTarget)) z.classList.remove('hot'); };
    z.ondrop = ev => {
      if (!drag) return; ev.preventDefault();
      const p = drag, c = ev.target.closest('.cc'); drag = null;
      z.classList.remove('hot');
      drop(p, to, c ? photos.find(x => x.key === c.dataset.key) : null);
    };
    return z;
  }
  const head = (b, t, s) => mk('h3', {}, mk('b', { textContent:b }), mk('span', { textContent:t }), mk('i', { textContent:s }));
  /* Named places of the track: its waypoints and its signs (road and direction signs aside),
     at their nearest point of the track. */
  function namedPlaces(){
    if (!track) return [];
    const L = waypoints.map(w => ({ src:w, name:w.name, lon:w.lon, lat:w.lat, d:w.d }));
    for (const s of curPois()) if (s.type !== 'road' && !poiArrow(s)) L.push({ src:s, name:s.name, lon:s.lon, lat:s.lat, d:snapToTrack(s.lon, s.lat).d });
    for (const q of L){ q.name = String(q.name || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim(); q.on = stateAt(track, q.d); q.off = haversine(q, q.on); }
    return L.filter(q => q.name).sort((a, b) => a.d - b.d);
  }
  /* Each place goes to its nearest stop, up to 3 km away as the crow flies
     (the track may pass there twice); a stop that already has a place of its
     own leaves the others to its neighbors. A stop without any place borrows
     the nearest one; the places left are places without a stop. */
  const NEAR = 3000, OWN = 100;
  function withPlaces(groups){
    const P = namedPlaces(), empty = [];
    const stops = groups.filter(g => photoLink(g[0])).map((g, i) => { const d = photoLink(g[0]).d; return { g, n:i+1, d, at:stateAt(track, d), places:[] }; });
    for (const q of P){
      const c = stops.map(x => ({ x, m:haversine(q, x.at) })).filter(s => s.m < NEAR).sort((a, b) => a.m - b.m);
      const own = x => P.some(o => o !== q && haversine(o, x.at) < OWN);
      const s = c[0] && c[0].m >= OWN && c.find(s => !own(s.x)) || c[0];
      if (s) s.x.places.push({ q, m:s.m }); else if (q.off < NEAR) empty.push(q);
    }
    for (const s of stops){
      s.borrows = !s.places.length;
      if (s.borrows) s.places = P.map(q => ({ q, m:haversine(q, s.at) })).filter(x => x.m < NEAR).sort((a, b) => a.m - b.m).slice(0, 1);
      s.places.sort((a, b) => a.m - b.m);
      s.names = [...new Set(s.places.map(x => x.q.name))];
    }
    return { P, stops, empty };
  }
  /* Naming a stop from the list: its own place is renamed, and the stops that
     borrowed it keep the old name with a sign of their own; a stop without a
     place, or sharing one that stands elsewhere, gets a new sign. */
  function nameStop(s, stops, v){
    const q = s.places[0]?.q, e = activeEntry();
    if (!e || v === (q?.name || '')) return;
    if (!v){ toast(tr('To remove a place, delete it in the 📍 Places & roads tab.')); placesChanged(); return; }
    const others = q ? stops.filter(x => x !== s && x.places.some(y => y.q === q)) : [];
    e.pois = e.pois || [];
    const sign = (x, name, like) => { const c = like?.bg ? like : POI_TYPES.viewpoint; e.pois.push({ lon:x.at.lon, lat:x.at.lat, name, type:like?.type || 'viewpoint', bg:c.bg, fg:c.fg }); };
    if (q && !s.borrows && (!others.length || s.places[0].m < OWN)){
      const w = q.src, set = n => { w.name = n; if (w.kind){ endpointInput(w.kind).value = n; rememberTrackFields(); } };
      for (const x of others) sign(x, q.name, w);
      set(v); placesMoved();
      if (others.length) toast(tr`Stop ${others.map(x => x.n).join(', ')} keeps the name “${q.name}”, with its own sign.`);
    } else {
      sign(s, v);
      placesMoved(); toast(tr`“${v}” added to the places: its sign also shows on the map of the video.`);
    }
  }
  function stopHead(s, stops, km){
    const i = mk('input', { type:'text', className:'chName', value:s.names[0] || '', placeholder:tr('Name this stop'), title:tr('Name of this stop: it is also a place of the Places & roads tab'), spellcheck:false });
    i.dataset.key = s.g[0].key; i.setAttribute('aria-label', tr`Name of stop ${s.n}`);
    const size = () => { i.size = Math.max(6, (i.value || i.placeholder).length); }; size(); i.oninput = size;
    i.onchange = () => nameStop(s, stops, i.value.trim());
    i.onkeydown = ev => { if (ev.key === 'Enter') i.blur(); else if (ev.key === 'Escape'){ i.value = s.names[0] || ''; i.blur(); } };
    const more = s.names.slice(1).map(n => ' · ' + n).join('');
    return mk('h3', {}, mk('b', { textContent:tr`Stop ${s.n}` }), i, mk('span', { textContent:more ? `${more}, ${km}` : km }), mk('i', { textContent:fmtS(s.g.reduce((a, p) => a + mediaDur(p), 0)) }));
  }
  /* The BestOf: its title is written here, as the name of a stop. */
  function bestHead(L){
    const e = activeEntry(), i = mk('input', { type:'text', className:'chName', value:e?.bestTitle || '', placeholder:'BestOf', title:tr`Title shown before these photos and videos, after the end of the film`, spellcheck:false });
    i.dataset.key = '*best' + activeId; i.setAttribute('aria-label', tr`Title of the BestOf`);
    const size = () => { i.size = Math.max(8, (i.value || i.placeholder).length); }; size(); i.oninput = size;
    i.onchange = () => { if (!e) return; e.bestTitle = i.value.trim(); refreshPhotos(); };
    i.onkeydown = ev => { if (ev.key === 'Enter') i.blur(); else if (ev.key === 'Escape'){ i.value = e?.bestTitle || ''; i.blur(); } };
    return mk('h3', {}, mk('b', { textContent:'★' }), i, mk('span', { textContent:tr`after the film` }), mk('i', { textContent:L.length ? fmtS(bestLength(L)) : '' }));
  }
  /* The number of the stop in front of its place, in the Places & roads tab. */
  let badgesT = 0;
  function badges(){ clearTimeout(badgesT); badgesT = setTimeout(putBadges, 0); }
  function putBadges(){
    const of = new Map();
    if (track) for (const s of withPlaces(photoGroups().groups).stops) for (const { q } of s.places) of.set(q.src, [...(of.get(q.src) || []), s.n]);
    for (const li of $('#placeList').children){
      const n = li._src && of.get(li._src), go = li.querySelector('.go');      // the number stands in for ▸
      li.querySelector('.stopNo')?.remove();
      if (n) li.prepend(mk('span', { className:'stopNo', textContent:n.join('·'), title:tr`Stop ${n.join(', ')} of the video` + (go ? tr(' · click: center the map on this place') : ''), onclick:() => go?.click() }));
    }
  }
  let placesT = 0, pressed = false;                           // no redraw under a pressed mouse: the click would be lost
  function placesChanged(){ clearTimeout(placesT); placesT = setTimeout(() => { if (drag || pressed) placesChanged(); else if (tab === 'choose') render(); }, 150); }
  function render(){
    if (tab !== 'choose') return;
    if (cur && !photos.includes(cur)){ cur = null; $('#chStage').replaceChildren(); }
    for (const x of marks) if (!photos.includes(x)) marks.delete(x);
    const waitN = inPlace('sort').length; $('#chKeep').hidden = !waitN || !track; $('#chKeep').textContent = tr`✓ Keep all (${waitN} to sort)`;
    $('#photoWait').checked = !!activeEntry()?.wait; renderClocks();
    $('#chooser').classList.toggle('sorting', mode === 'sort');
    for (const b of $$('#chMode button')) b.classList.toggle('on', b.dataset.mode === mode);
    if (mode === 'sort') return renderSort();
    const box = $('#chList'), y = box.scrollTop, zy = box.querySelector('#chSort .zz')?.scrollTop || 0;
    const groups = photoGroups().groups, waiting = inPlace('sort'), sort = toSort(), strip = inPlace('strip'), out = inPlace('out');
    const ty = document.activeElement?.closest?.('.chName'), typed = ty && { key:ty.dataset.key, v:ty.value, a:ty.selectionStart, b:ty.selectionEnd };
    if (ty) ty.onchange = null;
    box.replaceChildren();
    if (track){
      const fold = folded && waiting.length > 0, z = zone(fold ? [] : sort, 'sort'), s = mk('section', { id:'chSort', className:fold ? 'fold' : '' }, sortHead(waiting, sort), z); box.append(s);
      if (fold){ s.ondragover = z.ondragover; s.ondrop = z.ondrop; s.ondragleave = ev => { if (!s.contains(ev.relatedTarget)) z.classList.remove('hot'); }; }      // folded, a card can still be put back there
      box.querySelector('#chSort .zz').scrollTop = zy;
    }
    const props = photos.filter(p => p.proposal);
    if (props.length) box.append(mk('div', { className:'propbar' }, mk('div', { textContent:tr`${props.length} position(s) suggested from time: dashed circles on the map` }),
      mk('div', { className:'row' }, btn(tr('✓ Accept all'), () => acceptProposals(props)), btn(tr('✗ Reject all'), () => rejectProposals(props)))));
    if (!photos.length) box.append(mk('p', { className:'hint', textContent:tr('No photos or videos for this track yet: load its folder with 📁 Folder & positions, above.') }));
    else if (!$('#showPhotos').checked) box.append(mk('p', { className:'hint', textContent:tr('“Photos and videos in the video” is unticked in the 🎨 Look tab: no stop is shown.') }));
    if (track && photos.length && $('#showPhotos').checked){
      const { stops, empty } = withPlaces(groups), km = d => `km ${fmt(U.dist(d).v, 1)}`;
      const rows = stops.map(s => ({ d:s.d, el:() => mk('section', {}, stopHead(s, stops, km(s.d)), zone(s.g, s.g)) }));
      for (const q of empty) rows.push({ d:q.d, el:() => mk('section', { className:'chPlace' }, head('', `${q.name}, ${km(q.d)}`, tr('no stop')), zone([], { d:q.d })) });
      box.append(...rows.sort((a, b) => a.d - b.d).map(x => x.el()));
    }
    const best = bestList();
    if (photos.length) box.append(
      mk('section', { className:'chBest' }, bestHead(best), zone(best, 'best')),
      mk('section', { className:'chStrip' }, head('', reelOn() ? tr('Only in the strip') : tr('Only in the strip (the carousel is off)'), String(strip.length)), zone(strip, 'strip')),
      mk('section', { className:'chOut' }, head('', tr('Left out, never shown'), String(out.length)), zone(out, 'out')));
    if (typed){                                               // a name being typed stays under the fingers
      const i = box.querySelector(`.chName[data-key="${CSS.escape(typed.key)}"]`);
      if (i){ const was = i.value; i.focus({ preventScroll:true }); i.value = typed.v; i.oninput(); i.setSelectionRange(typed.a, typed.b); const f = i.onchange; i.onblur = () => { if (i.value !== was) f(); }; i.onchange = null; }
    }
    box.style.scrollPaddingTop = ($('#chSort')?.offsetHeight || 0) + 8 + 'px';
    box.scrollTop = y;
    const at = shownMedia().reduce((s, e) => s + e.t1 - e.t0, 0);
    $('#chInfo').textContent = track ? tr`Video ${mmss(TL.total)}, ${mmss(at)} of it on photos and videos` : '';
    const wait = extraWaiting(); $('#chAgain').hidden = !wait; $('#chAgain').textContent = wait ? tr`↻ Reload “${wait.name}”` : '';
    if (!cur && photos.length) return show(groups[0]?.[0] || sort[0] || photos[0]);
    controls(); drawStops(groups); markCur(false);
  }

  /* ---- sorting the day: everything in the order of time, one after the other ---- */
  const FILTERS = [['sort', 'To decide'], ['keep', 'Kept'], ['strip', 'Strip only'], ['best', 'BestOf'], ['out', 'Left out'], ['all', 'All']];
  const fits = (p, w) => w === 'all' || (w === 'sort' ? undecided(p) || place(p) === 'sort' : place(p) === w && !undecided(p));
  const who = p => p.extra || '';
  function sortList(w = filter){ return photos.filter(p => !p.bad && listed[kindOf(p)] && !hidden.has(who(p)) && fits(p, w)).sort(byTime); }
  /* One clock per camera, when the day has several. */
  function renderClocks(){
    const box = $('#clocks'), of = new Map(); if (box.contains(document.activeElement)) return;
    for (const p of photos) if (p.wall != null && p.tzMin == null) of.set(camOf(p), (of.get(camOf(p)) || 0) + 1);
    const own = readClocks(), offs = offsets(), h = o => o ? fmtOffset(o.ms).replace(/ h$/, '') : 'auto';
    box.replaceChildren(...(of.size < 2 ? [] : [...of].map(([cam, n]) => {
      const i = mk('input', { type:'text', value:own[cam] || '', placeholder:h(offs(photos.find(p => camOf(p) === cam))) });
      i.onchange = () => { const c = readClocks(); i.value.trim() ? c[cam] = i.value.trim() : delete c[cam]; $('#photoClocks').value = Object.keys(c).length ? JSON.stringify(c) : ''; saveSettings(); refreshPhotos(); };
      return mk('label', { title:tr`Clock of this camera minus UTC, in hours. Empty: worked out by itself.` }, cam === '-' ? tr`Mine` : cam, ` (${n})`, i);
    })));
  }
  function renderSort(){
    const box = $('#chList'), L = sortList(), grid = box.querySelector('#chDay .zz'), y = grid ? grid.scrollTop : 0;
    if (cur && !L.includes(cur) && L.length && !drag && filter !== 'all' && !cardFor(cur)) L.push(cur), L.sort(byTime);
    const tabs = mk('div', { className:'chFilt' }, ...FILTERS.map(([w, name]) => btn(`${tr(name)} (${sortList(w).length})`, () => { filter = w; cur = null; marks.clear(); render(); }, '', w === filter)));
    const names = [...new Set(photos.map(who))].sort(), tick = (on, name, f) => { const c = mk('input', { type:'checkbox', checked:on }); c.onchange = () => { f(c.checked); c.blur(); render(); }; return mk('label', {}, c, name); };
    const by = mk('div', { className:'chKinds' }, ...KINDS.map(([w, name]) => tick(listed[w], tr(name), v => { listed[w] = v; })),
      ...(names.length > 1 ? names.map(n => tick(!hidden.has(n), n || tr`Mine`, v => { v ? hidden.delete(n) : hidden.add(n); })) : []));
    const z = mk('div', { className:'zz' }); z.append(...L.map(p => card(p, false)));
    const job = activeEntry()?.extraJob;
    box.replaceChildren(mk('section', { id:'chDay' }, tabs, by, z, mk('p', { className:'hint', textContent:
      job ? tr`Reading the other photos of this day…` : !photos.length ? tr`No photos or videos for this day yet: “Folder & positions”, above.`
      : L.length ? tr`Shift-click: several at once. ← → to move, G keep, B strip only, F BestOf, E leave out.` : filter === 'sort' ? tr`Everything is sorted for this day ✔` : tr`Nothing here.` })));
    z.scrollTop = y;
    const n = photos.filter(p => !p.bad), done = n.filter(p => !undecided(p)).length;
    $('#chInfo').textContent = track ? tr`${done} of ${n.length} decided` + ` · ` + tr`video ${mmss(TL.total)}` : '';
    const wait = extraWaiting(); $('#chAgain').hidden = !wait; $('#chAgain').textContent = wait ? tr`↻ Reload “${wait.name}”` : '';
    if (!cur && L.length) return show(L[0]);
    if (!cur) $('#chStage').replaceChildren(), $('#chStage').dataset.key = '';
    controls(); drawStops(photoGroups().groups); markCur(false);
  }
  const cardFor = p => $(`#chList .cc[data-key="${CSS.escape(p.key)}"]`);
  function setMode(m){
    if (m === mode) return;
    mode = m; marks.clear(); stopEdit(); if (autoBig || $('#chSide').classList.contains('big')){ autoBig = false; bigMap(false); }
    if (m === 'sort'){ filter = sortList('sort').length ? 'sort' : 'all'; cur = null; }
    render(); requestAnimationFrame(() => { frame(); layout(); const c = cur && cardFor(cur); if (c) c.scrollIntoView({ block:'nearest' }); });
  }

  /* ---- the medium itself ---- */
  function show(p, keepMarks){
    if (!keepMarks && !marks.has(p)) marks.clear();
    stopEdit();
    if (p !== cur){ cropping = false; tagPreset = null; k = 0; view = fine = null; tagSel = 0; tagNew = false; if (tagJob) tagJob.stop = true; }
    hover = null; aim = null; armed = true; until = null;
    const st = $('#chStage'), same = p === cur && st.dataset.key === p.key && st.firstChild;
    cur = p;
    if (!same){
      st.dataset.key = p.key;
      const old = vid(); if (old){ old.pause(); old.removeAttribute('src'); old.load(); }
      if (p.bad) st.replaceChildren(mk('div', { className:'msg', textContent:tr`Unreadable: ${p.badReason || ''}` }));
      else {
        mediaUrl(p);
        if (p.kind === 'video'){
          const v = mk('video', { playsInline:true, preload:'auto' });
          v.onloadedmetadata = () => { v.currentTime = effSegs(p)[0].a; frame(); };
          v.onseeked = () => { if (aim != null){ const t = aim; aim = null; v.currentTime = t; } headline(); };
          v.ontimeupdate = headline; v.onclick = () => { if (!cropping) v.paused ? play() : v.pause(); };
          v.src = p.url; st.replaceChildren(v); follow(v);
          ClipSound.load(p, q => { if (q === cur) wave(); });
        } else {
          const im = mk('img', { alt:p.name, draggable:false }); im.onload = frame;
          im.src = p.url; st.replaceChildren(im);
        }
      }
      const C = [...$$('#chList .cc')].map(c => c.dataset.key), n = photos.find(x => x.key === C[C.indexOf(p.key) + 1]);
      if (n && n.kind !== 'video' && !n.bad)new Image().src = mediaUrl(n);
    }
    render(); if (!same) markCur(true);
    const c = $('#chList .cc.sel'); if (c) c.scrollIntoView({ block:'nearest' });
  }
  /* Crop frame: outside it, the picture is dimmed; without it, the picture
     is shown as it will be framed. */
  function frame(){
    const st = $('#chStage'), m = st.querySelector('img,video'); st.querySelector('#chCrop')?.remove();
    if (!m || !cur) return;
    m.style.filter = lookCss(cur);
    const r = stageBox = fit(m, st.clientWidth, st.clientHeight, cropping ? null : cur.crop, false);
    tagLayer();
    if (!r || !cropping) return;
    const p = cur, box = mk('div', { id:'chCrop' }, mk('i'), mk('i'), mk('i'), mk('i'));
    let q = [...(p.crop || [0, 0, 100, 100])];
    const put = () => Object.assign(box.style, { left:r.x + q[0]*r.w/100 + 'px', top:r.y + q[1]*r.h/100 + 'px', width:q[2]*r.w/100 + 'px', height:q[3]*r.h/100 + 'px' });
    put(); st.append(box);
    box.onpointerdown = ev => {
      if (ev.button) return; ev.preventDefault(); ev.stopPropagation(); box.setPointerCapture(ev.pointerId);
      const s = [...q], x0 = ev.clientX, y0 = ev.clientY, j = [...box.children].indexOf(ev.target), MIN = 8;
      const move = e => {
        const dx = (e.clientX - x0)*100/r.w, dy = (e.clientY - y0)*100/r.h;
        if (j < 0) q = [clamp(s[0]+dx, 0, 100-s[2]), clamp(s[1]+dy, 0, 100-s[3]), s[2], s[3]];
        else {
          const L = j%2 === 0, T = j < 2, R = s[0]+s[2], B = s[1]+s[3];
          const x1 = L ? clamp(s[0]+dx, 0, R-MIN) : s[0], x2 = L ? R : clamp(R+dx, s[0]+MIN, 100);
          const y1 = T ? clamp(s[1]+dy, 0, B-MIN) : s[1], y2 = T ? B : clamp(B+dy, s[1]+MIN, 100);
          q = [x1, y1, x2-x1, y2-y1];
        }
        put();
      };
      const end = e => {
        box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', end); box.removeEventListener('pointercancel', end);
        if (e.type === 'pointercancel'){ q = s; put(); return; }
        if (q.some((v, i) => Math.abs(v - s[i]) > .2)) setCrop(p, q);
      };
      box.addEventListener('pointermove', move); box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    };
  }
  function setCrop(p, q){
    const full = !q || (q[0] < .3 && q[1] < .3 && q[2] > 99.4 && q[3] > 99.4);
    change([p], () => { p.crop = full ? null : q.map(v => Math.round(v*10)/10); cropChanged(p); });
  }
  const crop = on => { cropping = on; tagNew = false; vid()?.pause(); controls(); };

  /* ---- light and colour of a photo ----
     Seen at once on the large picture; kept when the slider is let go. With several
     photos selected, they all get the same settings. Stays open from one photo to the next. */
  function setLook(p, v){
    v = lookValue(v); const L = chosen(p).filter(x => x.kind !== 'video' && !x.bad);
    change(L, () => L.forEach(x => { x.look = v && [...v]; cropChanged(x); }));
  }
  function tuner(p){
    const v = [...(p.look || [0, 0, 0, 0])], box = mk('div', { className:'chLook' }), st = () => $('#chStage img');
    const see = q => { const m = st(); if (m) m.style.filter = lookFilter(q, 'look-live'); };
    LOOK.forEach(([name, tip], i) => {
      const r = mk('input', { type:'range', min:-100, max:100, step:1, value:v[i], title:tr(tip) }), n = mk('b', { textContent:v[i] > 0 ? '+' + v[i] : String(v[i]) });
      let keys = false; r.dataset.look = i; r.onkeydown = () => { keys = true; }; r.onpointerdown = () => { keys = false; };
      r.oninput = () => { v[i] = +r.value; n.textContent = v[i] > 0 ? '+' + v[i] : String(v[i]); see(v); };
      r.onchange = () => { setLook(p, v); if (keys) $(`#chCtl [data-look="${i}"]`)?.focus(); };      // the arrows go on with the same slider
      r.ondblclick = () => { v[i] = 0; setLook(p, v); };
      box.append(mk('label', {}, mk('span', { textContent:tr(name) }), r, n));
    });
    const before = btn(tr`Hold: before`, () => {}, tr`The photo as it was taken, as long as the button is held`);
    before.onpointerdown = ev => { before.setPointerCapture(ev.pointerId); see(null); };
    before.onpointerup = before.onpointercancel = () => see(v);
    box.append(mk('div', { className:'ln' }, Object.assign(before, { disabled:!hasLook(p) }), Object.assign(btn(tr`Back to the original`, () => setLook(p, null)), { disabled:!hasLook(p) })));
    return box;
  }

  /* ---- controls under the medium ---- */
  const tagView = () => tagging && !cropping && cur?.kind === 'video' && !cur.bad && inVideo(cur) && !!cur.duration;
  function controls(){
    const box = $('#chCtl'), p = cur; $('#chSide').classList.toggle('tagging', !!p && tagView());   // the video as large as can be: the objects are small
    frame();
    if (!p){ box.replaceChildren(); return; }
    if (box.contains(document.activeElement)) document.activeElement.blur();
    const w = place(p), row = (...a) => mk('div', { className:'ln' }, ...a), note = t => mk('span', { className:'mu', textContent:t });
    box.replaceChildren();
    if (p.bad){ box.append(row(note(p.name))); return; }
    const key = (b, c) => { b.append(mk('kbd', { textContent:c })); return b; }, many = chosen(p).length;
    const choice = row(key(btn(tr`Keep`, () => decide(p, 'keep'), tr('Key G'), w === 'keep'), 'G'), key(btn(tr`Strip only`, () => decide(p, 'strip'), tr('Key B'), w === 'strip'), 'B'),
                   key(btn(tr`BestOf`, () => decide(p, 'best'), tr`Key F: shown after the end of the film`, w === 'best'), 'F'), key(btn(tr`Leave out`, () => decide(p, 'out'), tr('Key E'), w === 'out'), 'E'), note(many > 1 ? tr`${many} selected: the choice applies to all of them` : `${hour(p)}, ${kmOf(p)}${p.extra ? ` · ${p.extra}` : ''}`));
    choice.classList.add('choice');
    if (tagView()){
      const S = effSegs(p), line = row(btn(tr`✓ Labels done`, () => { if (tagJob) tagJob.stop = true; tagging = tagNew = false; controls(); }, tr('Esc'), true), btn(tr`▶ The extract`, () => { stopEdit(); const s = effSegs(p)[k]; play(s.a, s.b); }), stopper());
      if (S.length > 1) S.forEach((g, i) => line.append(btn(`${i+1} · ${fmtS(g.b - g.a)}`, () => { k = i; stopEdit(); vid()?.pause(); if (view) viewOn(g); seek(g.a); controls(); }, `${fmtT(g.a)} → ${fmtT(g.b)}`, i === k)));
      line.append(btn('−', () => step(-.1), tr('0.1 s back, key ,')), mk('span', { id:'chPos', className:'mu' }), btn('+', () => step(.1), tr('0.1 s forward, key .')));
      box.append(bar(p), line, tagger(p)); wave(); headline(); return;
    }
    box.append(choice);
    const cr = cropping ? [btn(tr('Done'), () => crop(false), tr('Esc'), true), note(tr('Pull the corners of the yellow frame, or move it.'))]
                        : [btn(p.crop ? tr('Change the crop') : tr('Crop'), () => crop(true))];
    if (!cropping && p.kind !== 'video') cr.push(btn(tr`Light & colour` + (hasLook(p) ? ' •' : ''), () => { tuning = !tuning; controls(); }, tr`Brightness, contrast, colour and warmth of this photo`, tuning));
    if (!cropping && w === 'keep') cr.push(btn(tr`Full screen`, () => { const on = !p.full, L = chosen(p).filter(x => !x.bad); change(L, () => L.forEach(x => { x.full = on || null; cropChanged(x); })); },
      tr`At its stop, fills the whole picture, without the map. A landscape photo loses a little at the top and bottom: crop it to choose what stays`, !!p.full));
    if (!cropping && p.kind === 'video' && ['keep', 'best'].includes(w)) cr.push(btn(tr`🏷 Labels` + (tagsOf(p).length ? ` (${tagsOf(p).length})` : ''), () => { tagging = !tagging; tagNew = false; tagPreset = null; if (tagging){ tagEnter(p); vid()?.pause(); autoBig = false; bigMap(false); } controls(); },
      tr`A name that follows someone or something in the video`, tagging));
    const tune = () => { if (tuning && !cropping && p.kind !== 'video') box.append(tuner(p)); };
    if (p.crop) cr.push(btn(tr('Remove the crop'), () => { cropping = false; setCrop(p, null); }));
    if (!cropping) cr.push(...(w === 'best' ? [btn(tr('▸ In the video'), () => { setTab('video'); gotoMedia(p); }, tr('Go to this moment in the Preview tab'))] : position(p)));
    if (w !== 'keep' && w !== 'best'){ box.append(row(...(w === 'strip' ? cr : position(p)))); if (w === 'strip') tune(); return; }
    const cap = mk('input', { type:'text', className:'cap', placeholder:w === 'best' ? tr`Caption (otherwise date and time)` : tr('Caption (otherwise date and km)'), value:p.caption || '' });
    cap.setAttribute('aria-label', tr('Caption'));
    cap.onchange = () => change([p], () => { p.caption = cap.value.trim() || null; });
    if (p.kind !== 'video'){
      const d = mk('input', { type:'number', min:1, max:60, step:.5, value:mediaDur(p) });
      d.onchange = () => { const v = clamp(+d.value || photoSeconds(), 1, 60); change([p], () => { p.dur = v === photoSeconds() ? null : v; }); };
      box.append(row(mk('label', {}, tr('Duration '), d, ' s'), cap), row(...cr)); tune(); return;
    }
    if (p.duration){
      const S = effSegs(p);
      box.append(bar(p), row(btn(tr`Start here`, () => edge('a'), tr('Key I')), btn(tr`End here`, () => edge('b'), tr('Key O')), btn(tr`✂ Split here`, split, tr('Key S')),
        btn(tr`Add an extract`, addSeg, tr('From the picture shown, outside the other extracts')),
        Object.assign(btn(tr`Remove the extract`, delSeg, tr('Key Delete')), { disabled:!isTrimmed(p) }), Object.assign(btn(tr`Whole video`, () => { k = 0; segs(S => { S.length = 0; }); }), { disabled:!isTrimmed(p) }),
        btn('−', () => step(-.1), tr('0.1 s back, key ,')), mk('span', { id:'chPos', className:'mu' }), btn('+', () => step(.1), tr('0.1 s forward, key .'))));
      const line = row(btn(tr`▶ The extract`, () => { stopEdit(); const s = effSegs(p)[k]; play(s.a, s.b); }), Object.assign(btn(tr`▶ The edit`, () => { stopEdit(); playEdit(); }, tr('Extracts and transitions, as in the video (key M)')), { id:'chEdit' }), stopper());
      S.forEach((g, i) => {
        if (i){
          const sel = mk('select', { title:tr`Transition between extracts ${i} and ${i+1}` });
          for (const [t, name] of Object.entries(TRANSITIONS)) sel.add(new Option(TR_ICON[t] + ' ' + tr(name), t, false, t === g.tr));
          sel.onchange = () => { sel.blur(); segs(S => { S[i].tr = sel.value; }); }; line.append(sel);
        }
        if (S.length > 1) line.append(btn(`${i+1} · ${fmtS(g.b - g.a)}`, () => { k = i; stopEdit(); vid()?.pause(); if (view) viewOn(g); seek(g.a); controls(); }, `${fmtT(g.a)} → ${fmtT(g.b)}`, i === k));
      });
      if (S.length > 1){
        const x = mk('input', { type:'number', min:.1, max:3, step:.1, value:Number.isFinite(p.xd) ? p.xd : .8, title:tr`Duration of the transitions of this video` });
        x.onchange = () => change([p], () => { p.xd = clamp(+x.value || .8, .1, 3); }); line.append(mk('label', {}, tr`Transition`, ' ', x, ' s'));
      }
      box.append(line);
    }
    const vo = mk('input', { type:'range', min:0, max:200, step:5, value:Math.round((p.vol ?? 1)*100), title:tr`Volume of the sound recorded with this clip (0: silent)` }), vv = mk('b', { textContent:vo.value + '%' });
    vo.oninput = () => { vv.textContent = vo.value + '%'; };
    vo.onchange = () => change([p], () => { p.vol = +vo.value === 100 ? null : vo.value/100; musicRestart(); });
    box.append(row(mk('label', {}, tr`Sound`, ' ', vo, ' ', vv)));
    box.append(row(cap), row(...cr));
    wave(); headline();
  }

  /* ---- labels that follow an object (tags.js) ----
     A canvas over the player: a click points at the object and the search starts;
     another click, later in the video, corrects it from there on. */
  const tagOn = () => tagView() && !mont;
  /* Where to put a new label: up from the object, away from the labels already there. */
  function tagSpot(L, t, x, y){
    const up = y < 28 ? 1 : -1, z = (cur.crop?.[2] ?? 100)/100, busy = L.filter(g => g.a < t + 1 && g.b > t).map(g => { const q = tagTip(g, t); return [q[0] + g.dx, q[1] + g.dy]; });
    const all = [[x < 12 ? 8 : -6, 20], [9, 20], [-6, 32], [9, 32], [-20, 20], [22, 20], [-20, 32], [22, 32]].map(([a, b]) => [round2(a*z), round2(b*up*z)]);
    return all.find(([a, b]) => x + a > 4 && x + a < 96 && busy.every(q => Math.abs(q[0] - x - a) > 14*z || Math.abs(q[1] - y - b) > 9*z)) || all[0];
  }
  function tagSet(p, L){ if (L.length) p.tags = L; else p.tags = null; change([p], () => {}); tagDots(p); }
  const tagSwap = (p, was, now) => { const L = tagsOf(p); if (!L.includes(was)) return false; tagSet(p, L.map(g => g === was ? now : g)); return true; };
  function tagRemove(n){ const L = tagsOf(cur), g = L[n]; if (!g) return; if (tagJob) tagJob.stop = true; tagSet(cur, L.filter(x => x !== g)); tagSel = -1; tagNew = false; controls(); }
  /* Only the labels of the chosen extract are listed, and those whose extract is gone. */
  const tagHome = (p, n) => { const g = tagsOf(p)[n]; return g ? tagHomes(p, g) : []; };
  function tagPick(p){                                       // the one being worked on is always one of this extract
    const L = tagsOf(p); if (L[tagSel]){ const H = tagHome(p, tagSel); if (!H.length || H.includes(k)) return; }
    tagSel = L.findIndex((g, n) => tagHome(p, n).includes(k));
  }
  let tagPreset = null;                                      // the name of the theme that the next frame takes (while tagNew)
  function tagNames(p){
    const T = tagTheme(), row = mk('div', { className:'ln tagNames' }); if (!T.length) return row;
    row.append(mk('span', { className:'mu', textContent:tr`Already used:` }), ...T.map(({ text, c }) => {
      const b = btn('', () => {
        const o = tagsOf(p)[tagSel]; stopEdit();
        if (o && !tagNew && !o.text) tagSwap(p, o, { ...o, text, c:tagColor(c) }); else { vid()?.pause(); tagNew = true; tagPreset = { text, c:tagColor(c) }; }
        controls();
      }, tr`A label with this name and this colour: then draw the frame on the picture`, tagNew && tagPreset?.text === text), i = mk('i'); i.style.background = c; b.append(i, text); b.disabled = !!tagJob; return b;
    }));
    const o = tagsOf(p)[tagSel], others = o?.text && !tagNew ? tagAll().filter(g => g.text === o.text && g.c !== o.c).length : 0;
    if (others && !tagJob) row.append(btn(tr`Same colour for every “${o.text}”`, () => tagSame(o.text, o.c), tr`In all the videos of the project: ${others} to change`));
    return row;
  }
  function tagSame(text, c){                                 // on every day whose files are there
    const L = []; for (const e of tracks) for (const x of e.media) if (tagsOf(x).some(g => g.text === text && g.c !== c)){ x.tags = x.tags.map(g => g.text === text ? { ...g, c } : g); L.push(x); }
    change(L, () => {}); L.forEach(x => tagDots(x)); controls();
  }
  const tagFree = () => tagNew || !tagsOf(cur)[tagSel];      // the next frame makes a new label
  function tagEnter(p){                                      // the video goes into an extract, if it is not in one
    const S = effSegs(p), t = here(), i = S.findIndex(s => t > s.a - .1 && t < s.b + .1); if (i < 0){ k = clamp(k, 0, S.length - 1); hover = null; seek(S[k].a); } else if (!(t > S[k]?.a - .1 && t < S[k]?.b + .1)) k = i;
    const L = tagsOf(p), C = tagCut(p, L); if (C.length !== L.length) tagSet(p, C); tagSel = -1;
  }
  const tagSpan = (p, g) => { const i = tagHomes(p, g)[0], s = effSegs(p)[i]; return s ? [Math.max(g.a, s.a), Math.min(g.b, s.b)] : [g.a, g.b]; };
  function tagger(p){
    const L = tagsOf(p), box = mk('div', { className:'chTagger' }); tagPick(p); const S = effSegs(p), shown = L.map((g, n) => n).filter(n => { const H = tagHome(p, n); return !H.length || H.includes(k); });
    if (S.length > 1) box.append(mk('div', { className:'mu', textContent:tr`Labels of extract ${k+1}` }));
    const colors = mk('datalist', { id:'tagColors' }); colors.append(...[...new Set([...tagTheme().map(x => x.c), ...TAG_COLORS])].map(c => new Option('', c))); box.append(colors);
    const t = () => clamp(here(), 0, p.duration);
    shown.forEach(n => {
      const g = L[n], [ga, gb] = tagSpan(p, g), pick = () => { if (tagSel === n && !tagNew) return; tagSel = n; tagNew = false; };
      const c = mk('input', { type:'color', value:g.c || TAG.color, title:tr`Colour of the label` }); c.onchange = () => { pick(); tagSwap(p, tagsOf(p)[n], { ...tagsOf(p)[n], c:tagColor(c.value) }); $('.tagNames')?.replaceWith(tagNames(p)); }; c.setAttribute('list', 'tagColors');
      const name = mk('input', { type:'text', className:'cap', value:g.text, placeholder:tr`Text of the label` }); name.dataset.tag = n; name.onfocus = () => { if (tagSel !== n || tagNew){ pick(); $$('.chTagger .tl').forEach(e => e.classList.toggle('on', +e.dataset.n === n)); } };
      name.oninput = () => { tagTyped = { g:tagsOf(p)[n], text:name.value }; }; name.onchange = () => { tagTyped = null; const o = tagsOf(p)[n]; if (!o || o.text === name.value.trim()) return;
        const text = name.value.trim(), known = tagTheme().find(x => x.text === text), now = { ...o, text, c:known ? tagColor(known.c) : o.c }; tagSwap(p, o, now); c.value = now.c || TAG.color; $('.tagNames')?.replaceWith(tagNames(p)); };      // a known name comes with its colour
      name.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === 'Escape'){ ev.stopPropagation(); name.blur(); } };
      const when = btn(`${fmtT(ga)} → ${fmtT(gb)}`, () => { pick(); stopEdit(); vid()?.pause(); seek(ga); controls(); }, tr`Go to the start of this label`);
      const from = btn(tr`Appears here`, () => tagEdge(p, n, 'a', t()), tr`From the picture shown`), to = btn(tr`Disappears here`, () => tagEdge(p, n, 'b', t()), tr`At the picture shown`);
      const line = mk('div', { className:'ln tl' + (n === tagSel && !tagNew ? ' on' : '') }, c, name, when, from, to, btn('✕', () => tagRemove(n), tr`Remove this label`)); line.dataset.n = n;
      if (tagJob) for (const b of line.querySelectorAll('button,input')) b.disabled = b !== name;      // the text can be typed meanwhile
      box.append(line);
      if (!tagHome(p, n).length) box.append(mk('div', { className:'ln warn tagOut', textContent:tr`⚠ This label is outside the extracts: it is not seen in the video. To use it again, click on its text, then draw the frame in the extract.` }));
    });
    box.append(tagNames(p));
    const g = L[tagSel], foot = mk('div', { className:'ln' });
    if (tagJob){ foot.append(mk('b', { id:'chFollow' }), btn(tr`■ Stop`, () => { if (tagJob) tagJob.stop = true; })); box.append(foot); tagJob.show(); return box; }
    if (g && !tagNew && tagRaw(g)) foot.append(btn(tr`▶ Follow the object`, () => { const o = tagsOf(p)[tagSel]; if (o) tagSearch(p, o, o.pts[0][0]); }, tr`Only between its start and its end`, true));
    if (!g) foot.append(btn(tr`＋ Add a label`, () => { vid()?.pause(); const h = $('#tagHint'); if (h){ h.classList.remove('again'); void h.offsetWidth; h.classList.add('again'); } }, tr`Draw a frame around the object, on the picture itself`, true));
    if (g) foot.append(btn(tr`＋ Another label`, () => { tagNew = !tagNew; tagPreset = null; controls(); }, '', tagNew));
    {
      const r = mk('input', { id:'chSize', type:'range', min:Math.log(.3), max:Math.log(25), step:.02, value:Math.log(tagSize()), title:tr`The ring should just surround the object: smaller for something far away` });
      if (tagNew || !g) r.oninput = r.onchange = () => { tagAim = Math.exp(r.value); }; else {
      r.oninput = () => { tagTyped = { g:tagsOf(p)[tagSel], size:Math.exp(r.value) }; };
      r.onchange = () => { tagTyped = null; const o = tagsOf(p)[tagSel]; if (!o) return; const T = clamp(t(), ...tagSpan(p, o)), [x, y] = tagTip(o, T), q = tagPlace(o, T, x, y, Math.exp(r.value)/o.r); if (tagRaw(o)) tagSwap(p, o, { ...o, r:round2(Math.exp(r.value)) }); else if (tagSwap(p, o, q)) tagSearch(p, q, round3(T)); };
      }
      foot.append(mk('label', {}, tr`Size of the object`, ' ', r));
    }
    foot.append(mk('span', { className:'mu', textContent:tagNew || !g ? tr`Stop the video where the object is well seen, then draw a frame around it. A click is enough for something tiny.` : tagRaw(g) ? tr`Go to the moment where the label has to start, then “Appears here”; the same for its end, then “Follow the object”. To place the frame again, draw another one.` : tr`Beside the object? Go to that moment and draw a frame around it again: the label follows it from there. The label itself can be dragged.` }));
    box.append(foot); return box;
  }
  const tagSize = () => { const g = tagsOf(cur)[tagSel]; return tagNew || !g ? tagAim : g.r*tagTip(g, here())[2]; };      // half the width of the object, in % of the picture
  let tagTyped = null;                                       // what is being typed or slid, seen before it is kept
  const tagEnd = (p, t) => { const S = effSegs(p), i = segAt(S, t); return Math.min(p.duration, t + TAG.first, i >= 0 ? S[i].b : Infinity); };
  const tagFrom = (p, t) => { const S = effSegs(p), i = segAt(S, t); return round3(Math.max(i >= 0 ? S[i].a : 0, Math.min(t, tagEnd(p, t) - .5))); };      // at the very end of an extract: half a second of it at least
  /* Placed but not followed yet: its start and its end are chosen first, then “Follow the object”. */
  const tagRaw = g => g.pts.length === 1;
  function tagEdge(p, n, side, t){
    const g = tagsOf(p)[n]; if (!g) return; tagSel = n; tagNew = false;
    const s = effSegs(p)[tagHome(p, n)[0]]; if (!s || t < s.a - .1 || t > s.b + .1){ toast(s ? tr`This moment is not in the extract of this label.` : tr`The extract of this label is gone: draw its frame again in another one.`, true); return; }
    t = clamp(t, s.a, s.b); const [ga, gb] = tagSpan(p, g);
    if (side === 'a' ? t > gb - .3 : t < ga + .3){ toast(side === 'a' ? tr('The start has to come before the end.') : tr('The end has to come after the start.'), true); return; }
    const q = { ...g, a:ga, b:gb, [side]:round3(t) }, P = g.pts, far = side === 'a' ? t < P[0][0] - .1 : t > P[P.length-1][0] + .1;
    if (tagSwap(p, g, q) && far && !tagRaw(g)) tagSearch(p, q, side === 'a' ? P[0][0] : P[P.length-1][0]); else controls();
  }
  async function tagSearch(p, g, t){
    if (tagJob) return;
    const job = tagJob = { stop:false, done:0, total:1, show(){ const b = $('#chFollow'); if (b) b.textContent = tr`Following the object… ${Math.min(99, Math.round(100*job.done/job.total))} %`; } };
    vid()?.pause(); if (cur === p) controls();
    const s = effSegs(p)[tagHomes(p, g)[0]], own = s ? { ...g, a:Math.max(g.a, s.a), b:Math.min(g.b, s.b), pts:g.pts.filter(q => q[0] > s.a - .05 && q[0] < s.b + .05) } : g;      // never out of its extract
    let o = null, bad = false; try { o = await tagFollow(p, own.pts.length ? own : g, t, job); } catch(e){ bad = true; console.warn('labels', e); }
    tagJob = null;
    const el = document.activeElement, typed = el?.dataset?.tag != null ? { n:el.dataset.tag, a:el.selectionStart, b:el.selectionEnd } : null; if (typed) el.blur();
    if (o && photos.includes(p)){                            // the same label, its text perhaps changed since
      const now = tagsOf(p).find(x => x.pts === g.pts); if (now) tagSwap(p, now, { ...o.tag, text:now.text });
    }
    if (tab === 'choose' && cur === p){ controls(); const i = typed && $(`.chTagger [data-tag="${typed.n}"]`); if (i){ i.focus({ preventScroll:true }); i.setSelectionRange(typed.a, typed.b); } }
    if (bad) toast(tr`This video could not be read to follow the object.`, true);
    else if (o && (o.lostB != null || o.lostA != null)){
      const at = o.lostB ?? o.lostA, [ex, ey] = tagTip(o.tag, at), z = 4 + 1.4*g.r*tagTip(o.tag, at)[2], gone = Math.min(ex, 100 - ex) < z || Math.min(ey, 100 - ey) < z*1.5; if (tab === 'choose' && cur === p) seek(at);
      toast(gone && !o.kept ? (o.lostB != null ? tr`The object leaves the picture at ${fmtT(at)}: the label stops there.` : tr`The object comes into the picture at ${fmtT(at)}: the label starts there.`) : o.kept && o.lostB != null ? tr`The object was lost at ${fmtT(at)}: up to the next place, the label goes straight.` : o.lostB != null ? tr`The object was lost at ${fmtT(at)}: the label stops there. To go on, click on it a little later.` : tr`Backwards, the object was lost at ${fmtT(at)}: the label starts there.`, !gone || o.kept);
    }
  }
  /* The canvas over the player, and the mouse on it. */
  function tagLayer(){
    const st = $('#chStage'); let c = $('#chTags'); if (!cur || cur.kind !== 'video' || cur.bad){ c?.remove(); return; }
    if (!c){
      c = mk('canvas', { id:'chTags' }); st.append(c);
      const at = ev => { const b = c.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
      const hit = ([x, y]) => { for (const b of [...tagBoxes].reverse()) if (Math.abs(x - b.cx) < b.w/2 && Math.abs(y - b.cy) < b.h/2) return b; return null; };
      c.onpointermove = ev => {
        const q = tagMouse = at(ev); if (tagFrame){ tagFrame.x1 = q[0]; tagFrame.y1 = q[1]; return; } if (!tagDrag){ c.style.cursor = tagJob ? 'progress' : !tagNew && hit(q) ? 'grab' : 'crosshair'; return; }
        const { g, x, y } = tagDrag; tagDrag.now = { ...g, dx:clamp(round2(g.dx + (q[0] - x)*100/stageBox.w), -100, 100), dy:clamp(round2(g.dy + (q[1] - y)*100/stageBox.h), -100, 100) };
      };
      c.onpointerleave = () => { if (!tagDrag) tagMouse = null; };
      c.onpointerdown = ev => {
        if (ev.button || !tagOn() || tagJob || !stageBox) return; ev.preventDefault(); if (document.activeElement !== document.body) document.activeElement.blur();
        const q = at(ev), b = tagNew ? null : hit(q), p = cur, v = vid(); if (!v || v.seeking) return;
        if (b){ tagSel = b.n; tagDrag = { g:tagsOf(p)[b.n], x:q[0], y:q[1], now:null }; c.setPointerCapture(ev.pointerId); c.style.cursor = 'grabbing'; return; }
        const x = (q[0] - stageBox.x)*100/stageBox.w, y = (q[1] - stageBox.y)*100/stageBox.h; if (x < 0 || y < 0 || x > 100 || y > 100) return;
        v.pause(); hover = null; until = null; tagFrame = { x0:q[0], y0:q[1], x1:q[0], y1:q[1], p, t:v.currentTime }; c.setPointerCapture(ev.pointerId);
      };
      const end = ev => {
        const z = tagFrame; tagFrame = null;
        if (z){                                              // a frame: its middle and its size; a mere click: the size of the ring
          if (ev.type !== 'pointerup' || cur !== z.p) return; const w = Math.abs(z.x1 - z.x0), h = Math.abs(z.y1 - z.y0), box = Math.max(w, h) > 7, X = box ? (z.x0 + z.x1)/2 : z.x0, Y = box ? (z.y0 + z.y1)/2 : z.y0;
          tagClick(z.p, z.t, clamp((X - stageBox.x)*100/stageBox.w, 0, 100), clamp((Y - stageBox.y)*100/stageBox.h, 0, 100), box ? clamp(Math.sqrt(Math.max(w, 4)*Math.max(h, 4))*50/stageBox.w, .3, 25) : null); return;
        }
        const d = tagDrag; tagDrag = null; if (!d) return; if (d.now && ev.type === 'pointerup') tagSwap(cur, d.g, d.now); controls(); };
      c.onpointerup = end; c.onpointercancel = end;
      c.addEventListener('wheel', ev => { if (!tagOn() || tagJob || !tagFree()) return; ev.preventDefault(); tagAim = clamp(tagAim*Math.exp(-clamp(ev.deltaY, -60, 60)*.005), .3, 25); }, { passive:false });
    }
    c.style.pointerEvents = tagOn() ? 'auto' : 'none'; tagShow();
  }
  function tagClick(p, t, x, y, size){
    // the last picture of an extract is just after it: the label goes in the extract, not in what is cut
    for (const s of effSegs(p)) if (t >= s.b - .04 && t < s.b + .1) t = s.b - .04; else if (t < s.a && t > s.a - .1) t = s.a;
    const S = effSegs(p), at = segAt(S, t); if (at < 0){ toast(tr`This moment is not in an extract: go into one first.`, true); return; }
    const L = tagsOf(p), o = L[tagSel], make = g => { tagNew = false; tagSel = L.length; tagAim = g.r; tagSet(p, [...L, { c:null, text:'', ...g, a:tagFrom(p, t), b:round3(Math.min(p.duration, Math.max(tagFrom(p, t) + .5, tagEnd(p, t)))), pts:[[round3(t), round2(x), round2(y), 1, 1]] }]); controls(); };
    if (at !== k){ k = at; if (!tagNew) tagSel = o ? L.findIndex((g, n) => g.text && g.text === o.text && tagHome(p, n).includes(k)) : -1; }      // the video went on into another extract
    if (tagFree()){ const [dx, dy] = tagSpot(L, t, x, y), as = tagNew && tagPreset; tagPreset = null; make({ c:tagNext(), ...as, dx, dy, r:round2(size || tagAim) }); if (!as) $(`.chTagger [data-tag="${tagSel}"]`)?.focus({ preventScroll:true }); return; }
    if (!tagHome(p, tagSel).length){                         // its extract is gone: it starts again in this one
      const g = L[tagSel]; tagSwap(p, g, { ...g, a:tagFrom(p, t), b:round3(Math.max(tagFrom(p, t) + .5, tagEnd(p, t))), r:round2(size || g.r), pts:[[round3(t), round2(x), round2(y), 1, 1]] }); controls(); return;
    }
    // far from where it was seen: the same name, once more
    if (!L[tagSel].pts.some(q => Math.abs(q[0] - t) < TAG.first)){ const g = L[tagSel], [dx, dy] = tagSpot(L, t, x, y); make({ c:g.c, text:g.text, dx, dy, r:round2(size || g.r) }); return; }
    if (tagRaw(L[tagSel])){                                  // not followed yet: the frame is simply drawn again, here
      const g = L[tagSel]; tagSwap(p, g, { ...g, a:Math.min(g.a, round3(t)), b:Math.max(g.b, round3(Math.min(S[at].b, t + .5))), r:round2(size || g.r), pts:[[round3(t), round2(x), round2(y), 1, 1]] }); controls(); return;
    }
    const g = L[tagSel]; let q = tagPlace(g, t, x, y, size && size/g.r); if (t > g.b - .3) q = { ...q, b:round3(Math.max(q.b, tagEnd(p, t))) };   // it had been lost: on again to the end of the extract
    if (tagSwap(p, g, q)) tagSearch(p, q, q.pts.find(z => z[3] && Math.abs(z[0] - t) < .01)[0]);
  }
  function tagShow(){
    const c = $('#chTags'), v = vid(), st = $('#chStage'); if (!c || !v || !cur || !stageBox) return;
    { // what to do is written on the picture itself
      let h = $('#tagHint'); const ask = tagOn() && !tagJob && tagFree(); if (!ask) h?.remove(); else if (!h) st.append(h = mk('div', { id:'tagHint', textContent:tr`Draw a frame around the object, here on the picture` })); if (ask){ h.hidden = !!tagFrame || !v.paused; const s = tagNew && tagPreset ? tr`Draw a frame around ${tagPreset.text}, here on the picture` : tr`Draw a frame around the object, here on the picture`; if (h.textContent !== s) h.textContent = s; }
    }
    const on = tagOn(), show = !cropping && !mont && inVideo(cur) && (on || tagsOf(cur).length); if (!show){ if (c.width) c.width = c.height = 0; tagBoxes = []; return; }
    const d = devicePixelRatio || 1, w = st.clientWidth, h = st.clientHeight, g = c.getContext('2d'); if (c.width !== Math.round(w*d) || c.height !== Math.round(h*d)){ c.width = Math.round(w*d); c.height = Math.round(h*d); }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); if (v.readyState < 2) return;
    const [x, y, cw, ch] = cur.crop || [0, 0, 100, 100], R = stageBox, V = { x:R.x + x*R.w/100, y:R.y + y*R.h/100, w:R.w*cw/100, h:R.h*ch/100 }, k = clamp(V.w/W, .38, 1);
    const L = tagsOf(cur).map(q => tagDrag?.now && tagDrag.g === q ? tagDrag.now : tagTyped?.g === q && tagTyped.text != null ? { ...q, text:tagTyped.text } : q);
    tagBoxes = drawTags(g, { kind:'video', tags:L, segs:cur.segs, duration:cur.duration }, [{ t:v.currentTime, a:1, dx:0 }], R, V, k, on ? tagSel : undefined);
    if (!on) return;
    const s = !tagNew && tagBoxes.find(b => b.n === tagSel), ring = (x, y, r) => { for (const [c, w] of [['#000a', 4], ['#ffd23f', 2]]){ g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); } };
    const typed = tagTyped?.size, rad = Math.max(4, (typed ?? tagSize())*R.w/100), z = tagFrame; if (s) ring(s.x, s.y, rad);
    { const r = $('#chSize'); if (r && typed == null && document.activeElement !== r) r.value = Math.log(tagSize()); }
    if (z && Math.max(Math.abs(z.x1 - z.x0), Math.abs(z.y1 - z.y0)) > 7){ for (const [c, w] of [['#000a', 4], ['#ffd23f', 2]]){ g.strokeStyle = c; g.lineWidth = w; g.strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0); } return; }
    if (tagNew && tagMouse && !tagJob) ring(...tagMouse, rad);
    if (tagMouse && !tagDrag && !tagJob && !tagBoxes.some(b => !tagNew && Math.abs(tagMouse[0] - b.cx) < b.w/2 && Math.abs(tagMouse[1] - b.cy) < b.h/2)){     // a magnifier: the object is often tiny
      const [mx, my] = tagMouse, r = 62, z = 4, nx = clamp(mx + (mx > w - 2*r - 40 ? -r - 26 : r + 26), r + 4, w - r - 4), ny = clamp(my + (my < 2*r + 40 ? r + 26 : -r - 26), r + 4, h - r - 4), f = v.videoWidth/R.w;
      g.save(); g.beginPath(); g.arc(nx, ny, r, 0, 7); g.fillStyle = '#000'; g.fill(); g.clip(); g.imageSmoothingEnabled = false;
      g.drawImage(v, (mx - R.x - r/z)*f, (my - R.y - r/z)*f, 2*r/z*f, 2*r/z*f, nx - r, ny - r, 2*r, 2*r); g.restore(); ring(nx, ny, Math.min(r - 6, rad*z));
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(nx, ny, r, 0, 7); g.stroke();
    }
  }

  /* where it is: on the map, by the other pass, by its GPS, by the time */
  function position(p){
    if (p.proposal) return [btn(tr('✓ Accept this place'), () => acceptProposals([p])), btn(tr('✗ Reject'), () => rejectProposals([p])), mk('span', { className:'mu', textContent:p.proposal.detail || '' })];
    const on = clickMode?.photo === p, info = passInfo(p), L = [];
    L.push(btn(on ? tr('Cancel') : p.lat == null ? tr('📍 Place on the map') : tr('📍 Move on the map'), () => setClickMode(on ? null : { type:'photo', photo:p }), tr('Then click the map. You can also drag its card or its circle.'), on));
    L.push(btn(tr('⏱ Place while watching'), () => { setTab('video'); pickMedia(p); toast(tr`Play the video, then press P when the marker reaches the spot of “${p.name}”.`); }, tr('In the Preview tab: key P places it where the marker is, then moves on to the next one')));
    if (p.est) L.push(btn(tr('✓ Confirm the place'), () => placePhoto(p, p.lon, p.lat), tr`Position estimated ${p.est}`));
    if (info) L.push(btn(tr('⇄ Other pass'), () => swapPass(p), tr`The track passes here several times. Now km ${fmt(U.dist(info.l.d).v, 1)}, other: ${info.others.join(', ')}`));
    if (p.manual && p.exifGeo) L.push(btn(tr('⌖ Back to its GPS'), () => useGps([p])));
    if (photoLink(p)) L.push(btn(tr('▸ In the video'), () => { setTab('video'); gotoMedia(p); }, tr('Go to this moment in the Preview tab')));
    return L;
  }

  /* ---- cutting bar ---- */
  function segs(fn){
    const p = cur, S = effSegs(p), msg = fn(S);
    if (typeof msg === 'string'){ toast(msg, true); return; }
    change([p], () => { p.segs = normSegs(p, S); if (tagsOf(p).length) p.tags = tagCut(p, p.tags); }); k = clamp(k, 0, effSegs(p).length - 1); controls();
  }
  const here = () => hover ? hover.t : vid()?.currentTime || 0;
  function edge(side){
    if (!cur || cur.kind !== 'video' || !inVideo(cur) || !cur.duration) return;
    const t = here(); if (hover) hover.back = t;
    segs(S => {
      const s = S[k], lo = k ? S[k-1].b : 0, hi = S[k+1] ? S[k+1].a : cur.duration;
      if (side === 'a'){ if (t > s.b - CLIP_MIN) return tr('The start has to come before the end.'); s.a = Math.max(lo, t); }
      else { if (t < s.a + CLIP_MIN) return tr('The end has to come after the start.'); s.b = Math.min(hi, t); }
    });
  }
  const addSeg = () => segs(S => {
    const t = here(), D = cur.duration;
    if (segAt(S, t) >= 0) return tr('This picture is already in an extract: shorten it first, or go further in the video.');
    const n = S.find(g => g.a > t), b = Math.min(t + 3, n ? n.a : D);
    if (b - t < CLIP_MIN) return tr('Not enough room here for an extract.');
    S.push({ a:t, b, tr:'fade' }); S.sort((x, y) => x.a - y.a); k = S.findIndex(g => g.a === t);
  });
  const delSeg = () => { if (cur && isTrimmed(cur)) segs(S => { S.splice(k, 1); if (S[k] && S[k].tr === 'cut') S[k].tr = 'fade'; k = Math.max(0, k - (S[k] ? 0 : 1)); }); };
  const split = () => { if (cur && cur.kind === 'video' && inVideo(cur)) segs(S => {
    const t = here(), i = segAt(S, t);
    if (i < 0) return tr`This picture is not inside an extract.`;
    if (t - S[i].a < CLIP_MIN || S[i].b - t < CLIP_MIN) return tr`Too close to the edge of the extract to split it.`;
    S.splice(i, 1, { a:S[i].a, b:t, tr:S[i].tr }, { a:t, b:S[i].b, tr:'cut' }); k = i + 1;
  }); };
  /* The edit as the video will show it: same players, same transitions. */
  async function playEdit(){
    if (mont) return stopEdit();
    const p = cur; if (!p || p.bad || p.kind !== 'video') return;
    vid()?.pause(); cropping = false; if (!p.el) await probeVideo(p);
    if (!p.el || p !== cur) return;
    const cv = mk('canvas', { id:'chMont' }), ctx = cv.getContext('2d'), st = $('#chStage'); cv.onclick = stopEdit; st.append(cv);
    const m = mont = { p, t0:performance.now(), cv };
    hearClip(p, 0); driveClip(p, 0, 'still', []);
    const loop = () => {
      if (mont !== m) return;
      const u = (performance.now() - m.t0)/1000; if (u >= clipLen(p)) return stopEdit();
      hearClip(p, u); driveClip(p, u, 'play', []);
      const f = p.el.readyState >= 2 && clipFrame(p, u);
      if (f){
        const r = p.crop ? cropRect(p, f.w, f.h) : [0, 0, f.w, f.h], s = Math.min(st.clientWidth/r[2], st.clientHeight/r[3]);
        cv.width = st.clientWidth; cv.height = st.clientHeight;
        const at = [(cv.width - r[2]*s)/2, (cv.height - r[3]*s)/2, r[2]*s, r[3]*s]; ctx.drawImage(f.img, ...r, ...at);
        if (tagsOf(p).length) drawClipTags(ctx, p, u, ...at, null, clamp(at[2]/W, .38, 1));      // as large as in the player
      }
      m.raf = requestAnimationFrame(loop);
    };
    m.raf = requestAnimationFrame(loop);
  }
  function stopEdit(){
    if (!mont) return;
    cancelAnimationFrame(mont.raf); pauseClip(mont.p); hearClip(mont.p); mont.cv.remove(); mont = null;
  }
  function bar(p){
    if (p.strip) requestAnimationFrame(() => { const b = $('#chBar'); if (b && cur === p) b.style.backgroundImage = `url(${p.strip})`; });
    else clipStrip(p, () => { const b = $('#chBar'); if (b && cur === p) b.style.backgroundImage = `url(${p.strip})`; });
    const D = p.duration, S = effSegs(p), va = view ? view.a : 0, vd = view ? view.b - view.a : D, wd = d => 100*d/vd + '%', pc = t => wd(t - va); k = clamp(k, 0, S.length - 1);
    const B = mk('div', { id:'chBar', className:view ? 'zoomed' : '', title:tr('Move the mouse to see and hear, click to stay there') }, mk('canvas', { id:'chWave' }));
    const at = ev => { const r = B.getBoundingClientRect(); return va + clamp((ev.clientX - r.left)/r.width, 0, 1)*vd; };
    B.style.setProperty('background-size', 100*D/vd + '% 100%', 'important'); if (view) B.style.backgroundPosition = 100*va/(D - vd) + '% 0';
    if (view && fine && fine.p === p){ Object.assign(fine.c.style, { left:pc(fine.a), width:wd(fine.b - fine.a) }); B.prepend(fine.c); }
    S.forEach((s, i) => {
      const e = mk('div', { className:'ex' + (i === k ? ' on' : '') }, mk('i'), mk('i'));
      const put = () => { e.style.left = pc(s.a); e.style.width = wd(s.b - s.a); }; put();
      [...e.children].forEach((h, side) => h.onpointerdown = ev => {
        if (ev.button) return; ev.stopPropagation(); ev.preventDefault(); h.setPointerCapture(ev.pointerId);
        hover = null; until = null; k = i; vid().pause();
        const move = v => {
          const t = at(v);
          if (side) s.b = clamp(t, s.a + CLIP_MIN, S[i+1] ? S[i+1].a : D); else s.a = clamp(t, i ? S[i-1].b : 0, s.b - CLIP_MIN);
          put(); const x = side ? s.b : s.a; seek(x); ClipSound.grain(p, x); headline();
        };
        const end = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', end); h.removeEventListener('pointercancel', end); segs(T => { T.splice(0, T.length, ...S); }); };
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
      });
      B.append(e);
    });
    if (tagging) tagPick(p);
    tagsOf(p).forEach((g, n) => { const e = mk('div', { className:'tg' + (tagging && n === tagSel ? ' on' : '') }), [a, b] = tagSpan(p, g); Object.assign(e.style, { left:pc(a), width:wd(b - a), background:g.c || TAG.color }); B.append(e); });
    B.append(mk('div', { id:'chKept' }), mk('div', { id:'chHead' }));
    B.onpointermove = ev => {
      if (ev.buttons || !armed) return;
      const v = vid(), t = at(ev); if (!v) return;
      if (!hover) hover = { back:v.currentTime, was:!v.paused, until };
      v.pause(); until = null; hover.t = t; seek(t); ClipSound.grain(p, t); headline();
    };
    B.onpointerleave = ev => {
      armed = true; if (ev.buttons || !hover) return;
      const h = hover; hover = null; seek(h.back, true); if (h.was){ until = h.until; vid()?.play().catch(() => {}); } headline();
    };
    B.onpointerdown = ev => {
      if (ev.button) return;
      const t = at(ev), i = segAt(S, t); hover = null; until = null; armed = true; vid().pause(); seek(t); ClipSound.grain(p, t); headline();
      if (i >= 0 && i !== k){ k = i; controls(); }
    };
    B.addEventListener('wheel', ev => {
      ev.preventDefault(); if (ev.buttons || D < 3) return;
      const r = B.getBoundingClientRect(), u = clamp((ev.clientX - r.left)/r.width, 0, 1), px = ev.deltaMode ? 30 : 1;
      if (!ev.ctrlKey && Math.abs(ev.deltaX) > Math.abs(ev.deltaY)){ if (view){ const d = ev.deltaX*px*vd/r.width; setView(va + d, va + vd + d); } return; }
      const n = clamp(vd*Math.exp(clamp(ev.deltaY*px, -120, 120)*(ev.ctrlKey ? .012 : .004)), 1, D), t = va + u*vd; setView(t - u*n, t - u*n + n);
    }, { passive:false });
    return D < 3 ? B : mk('div', { id:'chBars' }, B, zoomRow(p, S));
  }

  /* ---- zoom of the bar ----
     The whole clip stays below, small: the part shown above is a window to drag. */
  function zoomRow(p, S){
    const D = p.duration, all = mk('div', { id:'chAll', title:tr`The whole video: drag the frame to move along it` }), pc = t => 100*t/D + '%', w = mk('div', { className:'win' }), a = view ? view.a : 0, b = view ? view.b : D;
    S.forEach((s, i) => { const e = mk('div', { className:'ex' + (i === k ? ' on' : '') }); e.style.left = pc(s.a); e.style.width = pc(s.b - s.a); all.append(e); });
    w.style.left = pc(a); w.style.width = pc(b - a); w.hidden = !view; all.append(w, mk('div', { id:'chHere' }));
    all.onpointerdown = ev => {
      if (ev.button || !view) return; ev.preventDefault();
      const r = all.getBoundingClientRect(), at = v => clamp((v.clientX - r.left)/r.width, 0, 1)*D, d = view.b - view.a, t = at(ev), off = t >= view.a && t <= view.b ? t - view.a : d/2;
      const move = v => setView(at(v) - off, at(v) - off + d), end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
      move(ev); addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
    };
    const by = f => () => { const t = clamp(here(), a, b), n = clamp((b - a)*f, 1, D), u = (t - a)/(b - a); setView(t - u*n, t - u*n + n); };
    return mk('div', { className:'ln' }, all, Object.assign(btn('🔍−', by(2), tr`Zoom out (wheel over the bar)`), { disabled:!view }), Object.assign(btn('🔍+', by(.5), tr`Zoom in (wheel over the bar)`), { disabled:b - a <= 1.001 }),
      view ? btn(tr`Show all`, zoomKey, tr`Key Z`, true) : btn(tr`Zoom on the extract`, zoomKey, tr`Key Z`));
  }
  function zoomKey(){ if (cur?.kind !== 'video' || !cur.duration || cur.duration < 3) return; if (view) setView(0, cur.duration); else viewOn(isTrimmed(cur) ? effSegs(cur)[k] : { a:here() - 5, b:here() + 5 }); }
  function viewOn(s){ const m = Math.max(.5, (s.b - s.a)*.2); setView(s.a - m, s.b + m); }
  function setView(a, b){
    const p = cur, D = p.duration, n = clamp(b - a, 1, D); a = clamp(a, 0, D - n); view = n > D*.995 ? null : { a, b:a + n };
    const o = $('#chBars'); if (o){ o.replaceWith(bar(p)); wave(); headline(); }
    clearTimeout(fineTimer); if (view) fineTimer = setTimeout(() => finePictures(p, view), 300); else fine = null;
  }
  /* In a zoomed bar, the 16 pictures of the whole clip are stretched: others are read for the part shown. */
  async function finePictures(p, z){
    const B = $('#chBar'); if (!B || !z || view !== z || cur !== p || fine && fine.z === z) return;
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto';
    try {
      await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; v.src = p.url; setTimeout(j, 10000); });
      const c = mk('canvas', { id:'chFine' }), h = 80, w = Math.round(h*v.videoWidth/v.videoHeight), N = clamp(Math.round(B.clientWidth/(B.clientHeight*w/h)), 3, 24), g = c.getContext('2d'); c.width = N*w; c.height = h;
      for (let i = 0; i < N; i++){ if (view !== z || cur !== p) return; await seekVideo(v, z.a + (i + .5)/N*(z.b - z.a)); g.drawImage(v, i*w, 0, w, h); }
      if (view !== z || cur !== p) return;
      fine?.c.remove(); fine = { p, z, a:z.a, b:z.b, c }; Object.assign(c.style, { left:0, width:'100%' }); $('#chBar')?.prepend(c);
    } catch(e){ /* the stretched ones stay */ } finally { v.onerror = null; v.removeAttribute('src'); v.load(); }
  }
  /* One search at a time: the last place asked for wins. */
  function seek(t, stay){ const v = vid(); aim = t; if (!stay) reveal(t); if (v && !v.seeking){ aim = null; v.currentTime = t; } }
  function reveal(t){ if (!view || t >= view.a - .01 && t <= view.b + .01) return; const d = view.b - view.a; setView(t - d*.1, t + d*.9); }
  function step(d){ const v = vid(); if (!v) return; const t = clamp(here() + d, 0, cur.duration); v.pause(); armed = !hover; hover = null; until = null; seek(t); headline(); }
  function play(a, b){
    const v = vid(); if (!v) return;
    if (hover){ if (a == null) v.currentTime = hover.t; hover = null; armed = false; }
    aim = null; until = null; if (a != null){ v.currentTime = a; until = b; } v.play().catch(() => {});
  }
  /* One button for what plays, the extract or the edit: it can be pressed only then. */
  const stopper = () => Object.assign(btn(tr`■ Stop`, () => { stopEdit(); vid()?.pause(); until = null; }, tr('Key Space')), { id:'chStop', disabled:true });
  function follow(v){
    if (vid() !== v) return;
    { const b = $('#chStop'), on = !!mont || !v.paused; if (b && b.disabled === on) b.disabled = !on; }
    if (until != null && v.currentTime >= until - .02){ v.pause(); until = null; }
    if (!v.paused){ if (!hover) reveal(v.currentTime); headline(); }
    tagShow();
    requestAnimationFrame(() => follow(v));
  }
  function headline(){
    const h = $('#chHead'), v = vid(); if (!h || !v || !cur?.duration) return;
    const t = aim ?? here(), f = $('#chKept');
    const a = view ? view.a : 0, d = view ? view.b - view.a : cur.duration, put = (e, t) => { const u = (t - a)/d; e.hidden = u < -.001 || u > 1.001; e.style.left = 100*u + '%'; };
    put(h, t); if (hover) put(f, hover.back); else f.hidden = true;
    const o = $('#chHere'); if (o) o.style.left = 100*t/cur.duration + '%';
    $('#chPos').textContent = fmt(t, 2) + ' s';
  }
  function wave(){
    const c = $('#chWave'), pk = cur && ClipSound.peaks(cur, view ? view.a/cur.duration : 0, view ? view.b/cur.duration : 1); if (!c || !pk) return;
    c.width = pk.length; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#9fabb1aa';
    pk.forEach((x, i) => { const h = Math.max(1, x*36); g.fillRect(i, 20 - h/2, 1, h); });
  }

  /* ---- the map: numbered stops under their place, pushed apart when they would overlap ---- */
  let stopMarks = [], autoBig = false;
  function drawStops(groups){
    stopMarks.forEach(m => m.remove()); stopMarks = [];
    if (!editing || !track) return;
    for (const s of withPlaces(groups).stops){
      const el = mk('div', { className:'stop-marker' + (s.g.includes(cur) ? ' sel' : ''), textContent:s.n, title:[tr`Stop ${s.n}`, ...s.names, `km ${fmt(U.dist(s.d).v, 1)}`].join(', ') });
      el.addEventListener('click', ev => { ev.stopPropagation(); show(s.g[0]); });
      const m = new maplibregl.Marker({ element:el }).setLngLat([s.at.lon, s.at.lat]).addTo(map); m._at = s.at; stopMarks.push(m);
    }
    spread();
  }
  function spread(){
    if (!stopMarks.length) return;
    const at = stopMarks.map(m => { const q = map.project([m._at.lon, m._at.lat]); return [q.x, q.y]; }), M = at.map(c => [c[0], c[1] + 25]), D = 24;
    for (let n = 0, moved = true; n < 60 && moved; n++){
      moved = false;
      for (let i = 0; i < M.length; i++) for (let j = i + 1; j < M.length; j++){
        let dx = M[j][0] - M[i][0], dy = M[j][1] - M[i][1], l = Math.hypot(dx, dy);
        if (l >= D - .5) continue;
        if (l < .5){ dx = 1; dy = 0; l = 1; }
        const m = (D - Math.min(l, D))/2 + .1; moved = true;
        M[i][0] -= dx/l*m; M[i][1] -= dy/l*m; M[j][0] += dx/l*m; M[j][1] += dy/l*m;
      }
    }
    stopMarks.forEach((m, i) => m.setOffset([M[i][0] - at[i][0], M[i][1] - at[i][1]]));
  }
  function markCur(pan){
    if (!editing) return;
    for (const m of photoMarkers) m.getElement().classList.toggle('cur', m._photo === cur);
    const q = pan && cur && photoPos(cur); if (q && !map.getBounds().contains([q.lon, q.lat])) mapWhole = false, map.easeTo({ center:[q.lon, q.lat], duration:400 });
  }
  function bigMap(on){ $('#chSide').classList.toggle('big', on); $('#chBig').textContent = on ? tr('⤡ Smaller map') : tr('⤢ Larger map'); if (!on) frame(); }
  /* Placing something: the map takes the room of the picture until it is done. */
  function mapFor(m){
    const big = $('#chSide').classList.contains('big');
    if (m && tab !== 'choose') return;
    if (m && !big){ if (vid()) vid().pause(); autoBig = true; bigMap(true); } else if (!m && autoBig){ autoBig = false; bigMap(false); }
  }
  /* A card dropped on the map: placed there, and in the video if it was waiting. */
  function dropOnMap(p, lon, lat){
    drag = null; if (p.bad) return;
    const wait = place(p) === 'sort', q = nearTrack(lon, lat); placePhoto(p, q.lon, q.lat);
    if (wait && place(p) !== 'keep'){ p.include = true; if (waits(p) && p.reel == null) p.reel = true; commit([p]); }
    show(p);
  }

  function leave(){ stopEdit(); if (tagJob) tagJob.stop = true; tagNew = false; marks.clear(); stopMarks.forEach(m => m.remove()); stopMarks = []; const v = vid(); if (v) v.pause(); hover = null; until = null; cropping = false; view = fine = null; $('#chStage').replaceChildren(); $('#chStage').dataset.key = ''; ClipSound.clear(); }
  function enter(){ if (!photos.length && $('#chOpts').hidden) $('#chOptBtn').click(); if (cur && photos.includes(cur)) show(cur); else { cur = null; render(); } }
  function thumb(p){ const im = document.querySelector(`#chList .cc[data-key="${CSS.escape(p.key)}"] img`); if (im && p.thumb) im.src = p.thumb; }

  function init(){
    $('#chBulk').onchange = e => { const [kind, what] = e.target.value.split(' '); e.target.value = ''; e.target.blur(); if (what) decideAll(kind, what); };
    $$('#chMode button').forEach(b => b.onclick = () => { b.blur(); setMode(b.dataset.mode); });
    $('#chKeep').onclick = keepWaiting;
    $('#photoWait').onchange = ev => {
      const e = activeEntry(); if (!e) return;
      const kept = photos.filter(p => p.include === true && p.reel == null && photoLink(p)?.near && !waits(p)); e.wait = ev.target.checked;
      if (e.wait) kept.forEach(p => { p.reel = true; }); commit(kept);
    };
    $('#chOptBtn').onclick = () => { $('#chOpts').hidden = !$('#chOpts').hidden; $('#chOptBtn').classList.toggle('on', !$('#chOpts').hidden); };
    $('#chAdd').onclick = addSource;
    $('#chAgain').onclick = allowSources;
    if (!HAS_FSA) $('#chAdd').hidden = true;
    bigMap(false); $('#chBig').onclick = ev => { ev.currentTarget.blur(); autoBig = false; bigMap(!$('#chSide').classList.contains('big')); };
    $('#chWhole').onclick = ev => { ev.currentTarget.blur(); fitMap(400); };
    map.on('move', spread); map.on('resize', spread);
    $('#placeList').addEventListener('input', () => { placesChanged(); badges(); });
    addEventListener('pointerdown', () => { pressed = true; }, true);
    for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, ev => { if (ev.type !== 'blur' || ev.target === window) pressed = false; }, true);
    const L = $('#chList');
    L.addEventListener('dragover', ev => {                    // up again when nearing the fixed zone
      const s = $('#chSort'); if (!drag || !s || s.contains(ev.target)) return;
      if (ev.clientY - s.getBoundingClientRect().bottom < 45) L.scrollTop -= 14;
    });
    new ResizeObserver(() => { if (tab === 'choose') frame(); }).observe($('#chStage'));
    document.addEventListener('keydown', e => {
      if (tab !== 'choose' || exporting) return;
      const el = document.activeElement, key = e.key.toLowerCase(), stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !(el.type === 'checkbox' && e.code !== 'Space')){ if (key === 's' && (e.metaKey || e.ctrlKey)) el.blur(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape' && cropping){ stop(); crop(false); return; }
      if (e.key === 'Escape' && tagging && !mont && !marks.size && cur?.kind === 'video'){ stop(); if (tagJob) tagJob.stop = true; else if (tagNew && tagsOf(cur)[tagSel]) tagNew = false; else tagging = tagNew = false; controls(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && tagging && cur?.kind === 'video' && inVideo(cur)){ stop(); tagRemove(tagSel); return; }
      if (e.key === 'Escape' && tuning && !mont && !marks.size){ stop(); tuning = false; controls(); return; }
      if (e.code === 'Space'){ stop(); stopEdit(); const v = vid(); if (v && !cropping) v.paused ? play() : v.pause(); return; }
      if (e.key === 'Escape' && (mont || marks.size)){ stop(); mont ? stopEdit() : (marks.clear(), render()); return; }
      if (key === 't'){ stop(); setMode(mode === 'sort' ? 'stops' : 'sort'); return; }
      if (e.key === 'Enter' && el.classList.contains('cc')){ stop(); el.click(); return; }
      if (!cur) return;
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight'){
        stop(); const C = [...$$('#chList .cc')].map(c => c.dataset.key), n = C[C.indexOf(cur.key) + (e.code === 'ArrowRight' ? 1 : -1)], p = photos.find(x => x.key === n); if (p){ if (e.shiftKey){ marks.add(cur); marks.add(p); } show(p, e.shiftKey); }
      }
      else if (e.repeat && 'gbfeiosmtz'.includes(key)) stop();
      else if (key === 'g'){ stop(); decide(cur, 'keep'); }
      else if (key === 'b'){ stop(); decide(cur, 'strip'); }
      else if (key === 'f'){ stop(); decide(cur, 'best'); }
      else if (key === 'e'){ stop(); decide(cur, 'out'); }
      else if (key === 'i'){ stop(); edge('a'); }
      else if (key === 'o'){ stop(); edge('b'); }
      else if (key === 's'){ stop(); split(); }
      else if (key === 'm'){ stop(); playEdit(); }
      else if (key === 'z'){ stop(); zoomKey(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && cur.kind === 'video' && isTrimmed(cur)){ stop(); delSeg(); }
      else if (',;.'.includes(key)){ stop(); step(key === ',' ? -.1 : .1); }
    }, true);
  }
  return { following:() => !!tagJob && !tagJob.stop, stopFollowing:() => { if (tagJob) tagJob.stop = true; }, init, render, enter, leave, thumb, show, dropOnMap, mapFor, is:p => p === cur, placesChanged, badges };
})();
