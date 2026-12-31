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
  return { load, grain, peaks:p => cache.get(p)?.peaks || null, clear:() => cache.clear() };
})();

const ChooseTab = (() => {
  let cur = null, k = 0, cropping = false, tuning = false, drag = null, until = null, hover = null, aim = null, armed = true, mode = 'stops', filter = 'sort', mont = null;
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
  function card(p, stop){
    const b = mk('div', { className:'cc' + (p === cur ? ' sel' : '') + (marks.has(p) ? ' mark' : '') + (mode === 'sort' ? ' is-' + place(p) : ''), draggable:true, tabIndex:0, title:p.name + (p.extra ? ` · ${p.extra}` : '') + (p.bad ? tr(' · unreadable') : '') });
    b.dataset.key = p.key; b.setAttribute('role', 'button');
    const im = mk('img', { alt:'', draggable:false }); im.onload = () => fit(im, CW, CH, p.crop, true);
    im.style.filter = lookCss(p); if (p.thumb) im.src = p.thumb;
    b.append(im, mk('span', { textContent:(p.kind === 'video' ? '▶ ' : '') + hour(p) + (stop ? ' · ' + fmtS(mediaDur(p)) : p.bad || photoLink(p) ? '' : p.proposal ? tr(' · place?') : tr(' · no place')) }));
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
      box.append(mk('section', { id:'chSort' }, sortHead(waiting, sort), zone(sort, 'sort')));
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
    if (p !== cur){ cropping = false; k = 0; }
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
    const r = fit(m, st.clientWidth, st.clientHeight, cropping ? null : cur.crop, false);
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
  const crop = on => { cropping = on; vid()?.pause(); controls(); };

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
  function controls(){
    frame();
    const box = $('#chCtl'), p = cur;
    if (!p){ box.replaceChildren(); return; }
    if (box.contains(document.activeElement)) document.activeElement.blur();
    const w = place(p), row = (...a) => mk('div', { className:'ln' }, ...a), note = t => mk('span', { className:'mu', textContent:t });
    box.replaceChildren();
    if (p.bad){ box.append(row(note(p.name))); return; }
    const key = (b, c) => { b.append(mk('kbd', { textContent:c })); return b; }, many = chosen(p).length;
    const choice = row(key(btn(tr`Keep`, () => decide(p, 'keep'), tr('Key G'), w === 'keep'), 'G'), key(btn(tr`Strip only`, () => decide(p, 'strip'), tr('Key B'), w === 'strip'), 'B'),
                   key(btn(tr`BestOf`, () => decide(p, 'best'), tr`Key F: shown after the end of the film`, w === 'best'), 'F'), key(btn(tr`Leave out`, () => decide(p, 'out'), tr('Key E'), w === 'out'), 'E'), note(many > 1 ? tr`${many} selected: the choice applies to all of them` : `${hour(p)}, ${kmOf(p)}${p.extra ? ` · ${p.extra}` : ''}`));
    choice.classList.add('choice'); box.append(choice);
    const cr = cropping ? [btn(tr('Done'), () => crop(false), tr('Esc'), true), note(tr('Pull the corners of the yellow frame, or move it.'))]
                        : [btn(p.crop ? tr('Change the crop') : tr('Crop'), () => crop(true))];
    if (!cropping && p.kind !== 'video') cr.push(btn(tr`Light & colour` + (hasLook(p) ? ' •' : ''), () => { tuning = !tuning; controls(); }, tr`Brightness, contrast, colour and warmth of this photo`, tuning));
    if (!cropping && w === 'keep') cr.push(btn(tr`Full screen`, () => { const on = !p.full, L = chosen(p).filter(x => !x.bad); change(L, () => L.forEach(x => { x.full = on || null; cropChanged(x); })); },
      tr`At its stop, fills the whole picture, without the map. A landscape photo loses a little at the top and bottom: crop it to choose what stays`, !!p.full));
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
      const line = row(btn(tr`▶ The extract`, () => { const s = effSegs(p)[k]; play(s.a, s.b); }), Object.assign(btn(mont ? tr`■ Stop` : tr`▶ The edit`, playEdit, tr('Extracts and transitions, as in the video (key M)')), { id:'chEdit' }));
      S.forEach((g, i) => {
        if (i){
          const sel = mk('select', { title:tr`Transition between extracts ${i} and ${i+1}` });
          for (const [t, name] of Object.entries(TRANSITIONS)) sel.add(new Option(TR_ICON[t] + ' ' + tr(name), t, false, t === g.tr));
          sel.onchange = () => { sel.blur(); segs(S => { S[i].tr = sel.value; }); }; line.append(sel);
        }
        if (S.length > 1) line.append(btn(`${i+1} · ${fmtS(g.b - g.a)}`, () => { k = i; stopEdit(); vid()?.pause(); seek(g.a); controls(); }, `${fmtT(g.a)} → ${fmtT(g.b)}`, i === k));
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
    change([p], () => { p.segs = normSegs(p, S); }); k = clamp(k, 0, effSegs(p).length - 1); controls();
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
    driveClip(p, 0, 'still', []); if ($('#chEdit')) $('#chEdit').textContent = tr`■ Stop`;
    const loop = () => {
      if (mont !== m) return;
      const u = (performance.now() - m.t0)/1000; if (u >= clipLen(p)) return stopEdit();
      driveClip(p, u, 'play', []);
      const f = p.el.readyState >= 2 && clipFrame(p, u);
      if (f){
        const r = p.crop ? cropRect(p, f.w, f.h) : [0, 0, f.w, f.h], s = Math.min(st.clientWidth/r[2], st.clientHeight/r[3]);
        cv.width = st.clientWidth; cv.height = st.clientHeight;
        ctx.drawImage(f.img, ...r, (cv.width - r[2]*s)/2, (cv.height - r[3]*s)/2, r[2]*s, r[3]*s);
      }
      m.raf = requestAnimationFrame(loop);
    };
    m.raf = requestAnimationFrame(loop);
  }
  function stopEdit(){
    if (!mont) return;
    cancelAnimationFrame(mont.raf); pauseClip(mont.p); mont.cv.remove(); mont = null;
    if ($('#chEdit')) $('#chEdit').textContent = tr`▶ The edit`;
  }
  function bar(p){
    if (p.strip) requestAnimationFrame(() => { const b = $('#chBar'); if (b && cur === p) b.style.backgroundImage = `url(${p.strip})`; });
    else clipStrip(p, () => { const b = $('#chBar'); if (b && cur === p) b.style.backgroundImage = `url(${p.strip})`; });
    const D = p.duration, S = effSegs(p), pc = t => 100*t/D + '%'; k = clamp(k, 0, S.length - 1);
    const B = mk('div', { id:'chBar', title:tr('Move the mouse to see and hear, click to stay there') }, mk('canvas', { id:'chWave' }));
    const at = ev => { const r = B.getBoundingClientRect(); return clamp((ev.clientX - r.left)/r.width, 0, 1)*D; };
    S.forEach((s, i) => {
      const e = mk('div', { className:'ex' + (i === k ? ' on' : '') }, mk('i'), mk('i'));
      const put = () => { e.style.left = pc(s.a); e.style.width = pc(s.b - s.a); }; put();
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
    B.append(mk('div', { id:'chKept' }), mk('div', { id:'chHead' }));
    B.onpointermove = ev => {
      if (ev.buttons || !armed) return;
      const v = vid(), t = at(ev); if (!v) return;
      if (!hover) hover = { back:v.currentTime, was:!v.paused, until };
      v.pause(); until = null; hover.t = t; seek(t); ClipSound.grain(p, t); headline();
    };
    B.onpointerleave = ev => {
      armed = true; if (ev.buttons || !hover) return;
      const h = hover; hover = null; seek(h.back); if (h.was){ until = h.until; vid()?.play().catch(() => {}); } headline();
    };
    B.onpointerdown = ev => {
      if (ev.button) return;
      const t = at(ev), i = segAt(S, t); hover = null; until = null; armed = true; vid().pause(); seek(t); ClipSound.grain(p, t); headline();
      if (i >= 0 && i !== k){ k = i; controls(); }
    };
    return B;
  }
  /* One search at a time: the last place asked for wins. */
  function seek(t){ const v = vid(); aim = t; if (v && !v.seeking){ aim = null; v.currentTime = t; } }
  function step(d){ const v = vid(); if (!v) return; const t = clamp(here() + d, 0, cur.duration); v.pause(); armed = !hover; hover = null; until = null; seek(t); headline(); }
  function play(a, b){
    const v = vid(); if (!v) return;
    if (hover){ if (a == null) v.currentTime = hover.t; hover = null; armed = false; }
    aim = null; until = null; if (a != null){ v.currentTime = a; until = b; } v.play().catch(() => {});
  }
  function follow(v){
    if (vid() !== v) return;
    if (until != null && v.currentTime >= until - .02){ v.pause(); until = null; }
    if (!v.paused) headline();
    requestAnimationFrame(() => follow(v));
  }
  function headline(){
    const h = $('#chHead'), v = vid(); if (!h || !v || !cur?.duration) return;
    const t = aim ?? here(), f = $('#chKept');
    h.style.left = 100*t/cur.duration + '%'; f.hidden = !hover; if (hover) f.style.left = 100*hover.back/cur.duration + '%';
    $('#chPos').textContent = fmt(t, 2) + ' s';
  }
  function wave(){
    const c = $('#chWave'), pk = cur && ClipSound.peaks(cur); if (!c || !pk) return;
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

  function leave(){ stopEdit(); marks.clear(); stopMarks.forEach(m => m.remove()); stopMarks = []; const v = vid(); if (v) v.pause(); hover = null; until = null; cropping = false; $('#chStage').replaceChildren(); $('#chStage').dataset.key = ''; ClipSound.clear(); }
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
      if (e.key === 'Escape' && tuning && !mont && !marks.size){ stop(); tuning = false; controls(); return; }
      if (e.code === 'Space'){ stop(); stopEdit(); const v = vid(); if (v && !cropping) v.paused ? play() : v.pause(); return; }
      if (e.key === 'Escape' && (mont || marks.size)){ stop(); mont ? stopEdit() : (marks.clear(), render()); return; }
      if (key === 't'){ stop(); setMode(mode === 'sort' ? 'stops' : 'sort'); return; }
      if (e.key === 'Enter' && el.classList.contains('cc')){ stop(); el.click(); return; }
      if (!cur) return;
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight'){
        stop(); const C = [...$$('#chList .cc')].map(c => c.dataset.key), n = C[C.indexOf(cur.key) + (e.code === 'ArrowRight' ? 1 : -1)], p = photos.find(x => x.key === n); if (p){ if (e.shiftKey){ marks.add(cur); marks.add(p); } show(p, e.shiftKey); }
      }
      else if (e.repeat && 'gbfeiosmt'.includes(key)) stop();
      else if (key === 'g'){ stop(); decide(cur, 'keep'); }
      else if (key === 'b'){ stop(); decide(cur, 'strip'); }
      else if (key === 'f'){ stop(); decide(cur, 'best'); }
      else if (key === 'e'){ stop(); decide(cur, 'out'); }
      else if (key === 'i'){ stop(); edge('a'); }
      else if (key === 'o'){ stop(); edge('b'); }
      else if (key === 's'){ stop(); split(); }
      else if (key === 'm'){ stop(); playEdit(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && cur.kind === 'video' && isTrimmed(cur)){ stop(); delSeg(); }
      else if (',;.'.includes(key)){ stop(); step(key === ',' ? -.1 : .1); }
    }, true);
  }
  return { init, render, enter, leave, thumb, show, dropOnMap, mapFor, is:p => p === cur, placesChanged, badges };
})();
