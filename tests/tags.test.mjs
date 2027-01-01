/* Labels that follow an object of a video. */
export default ({ test, equal, ok }) => {
  /* A clip of 4 s: a spotted ball moves over a textured ground, and leaves at the right when asked to. */
  const CLIP = `T.at = t => [60 + 40 * t, 90 + 25 * Math.sin(t * 2)];
    T.ball = async () => { await loadLib('mp4-muxer.js'); const c = new OffscreenCanvas(320, 180), x = c.getContext('2d'), m = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'vp9', width: 320, height: 180 }, fastStart: 'in-memory' });
      const e = new VideoEncoder({ output: (k, t) => m.addVideoChunk(k, t), error: x => T.errors.push(x.message) }); e.configure({ codec: 'vp09.00.10.08', width: 320, height: 180, bitrate: 3e6 });
      for (let i = 0; i < 100; i++) { const t = i / 25, [bx, by] = T.at(t); let s = 7; for (let a = 0; a < 18; a++) for (let b = 0; b < 32; b++) { s = (s * 1103515245 + 12345) % 2147483648; x.fillStyle = 'hsl(90 20% ' + (25 + s % 20) + '%)'; x.fillRect(b * 10, a * 10, 10, 10); }
        x.fillStyle = '#e33'; x.beginPath(); x.arc(bx, by, 9, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillRect(bx - 5, by - 5, 5, 5); x.fillStyle = '#115'; x.fillRect(bx, by, 5, 5);
        const f = new VideoFrame(c, { timestamp: i * 4e4, duration: 4e4 }); e.encode(f, { keyFrame: i % 25 === 0 }); f.close(); }
      await e.flush(); m.finalize(); return new Blob([m.target.buffer], { type: 'video/mp4' }); };
    T.withClip = async () => { await T.trip(); await T.open(); await T.settled(); T.day('galibier'); await loadFiles([new File([await T.ball()], '20260813_090000.mp4', { type: 'video/mp4' })]); await T.until(() => photos.some(p => p.kind === 'video' && p.duration));
      const p = photos.find(p => p.kind === 'video'); if (p.lat == null) Object.assign(p, { lat: 45.06, lon: 6.4, manual: true }); p.include = true; refreshPhotos(); return p; };
    T.far = g => Math.max(...g.pts.map(([t, x, y]) => Math.hypot(x * 3.2 - T.at(t)[0], y * 1.8 - T.at(t)[1])));`;

  test('labels: the object is followed, forwards, backwards and up to a place set by hand', async page => {
    const r = await page.run(`(async () => { ${CLIP} const p = await T.withClip(), job = () => ({ show() {} }), q = t => [t, T.at(t)[0] / 3.2, T.at(t)[1] / 1.8, 1];
      const g = { text: 'A', a: 0, b: 3.8, c: null, dx: 0, dy: -20, r: 4, pts: [q(2)] }, o = await tagFollow(p, g, 2, job());
      const h = tagPlace(o.tag, 3, T.at(3)[0] / 3.2 + 2, T.at(3)[1] / 1.8), two = await tagFollow(p, { ...g, pts: [q(1), q(3)] }, 1, job());
      return { far: T.far(o.tag), ends: [o.tag.pts[0][0], o.tag.pts.at(-1)[0]], lost: [o.lostA, o.lostB], n: g.pts.length, moved: tagTip(h, 3)[0] - tagTip(o.tag, 3)[0], same: tagTip(h, 2)[0] - tagTip(o.tag, 2)[0], two: T.far(two.tag), hand: two.tag.pts.filter(z => z[3]).length, err: T.errors }; })()`);
    ok(r.far < 3 && r.two < 3, 'the tip stays on the object: ' + r.far + ' ' + r.two); equal([r.ends, r.lost, r.n, r.hand, r.err], [[0, 3.8], [null, null], 1, 2, []]); ok(Math.abs(r.moved - 2) < .8 && Math.abs(r.same) < .01, 'a place set by hand moves its surroundings only');
  });

  test('labels: placed by a click, followed on request only, undone in two steps, kept in the project', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(); setTab('choose'); ChooseTab.show(p); await T.until(() => document.querySelector('#chStage video')?.readyState > 1); Undo.reset();
      const button = t => [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.includes(t)); button('Labels').click(); const v = document.querySelector('#chStage video'); v.currentTime = 1; await T.until(() => !v.seeking && v.readyState > 1); await delay(100);
      const b = v.getBoundingClientRect(), at = { bubbles: true, button: 0, pointerId: 1, clientX: b.left + T.at(1)[0] / 320 * b.width, clientY: b.top + T.at(1)[1] / 180 * b.height }, c = document.querySelector('#chTags');
      c.dispatchEvent(new PointerEvent('pointerdown', at)); c.dispatchEvent(new PointerEvent('pointerup', at)); const i = document.querySelector('.chTagger [data-tag]'); i.value = 'Bob'; i.dispatchEvent(new Event('change')); await delay(200); const still = !ChooseTab.following() && p.tags[0].pts.length === 1; [...document.querySelectorAll('.chTagger button')].find(b => b.textContent.includes('Follow the object')).click(); await T.until(() => !ChooseTab.following()); await delay(100); Undo.check();
      const g = p.tags[0], out = [p.tags.length, g.text, Math.round(g.a), still && g.pts.length > 20, Undo.size[0]]; await saveProjectFlow(); const f = JSON.stringify(await T.file()); out.push(f.includes('"Bob"'));
      Undo.undo(); out.push(tagsOf(p).length); Undo.redo(); out.push(tagsOf(p).length, p.tags[0].text); out.push(T.errors.length); return out; })()`), [1, 'Bob', 1, true, 2, true, 1, 1, 'Bob', 0]);
  });

  test('labels: drawn between their two moments only, inside the picture, damaged ones left out', async page => {
    equal(await page.run(async () => {
      const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const g = c.getContext('2d'), R = { x: 0, y: 0, w: 1920, h: 1080 };
      const p = { kind: 'video', tags: [{ text: 'Hello', a: 1, b: 3, c: null, dx: -6, dy: -20, r: 1, pts: [[1, 2, 5, 1], [3, 98, 5]] }] }, at = t => drawTags(g, p, [{ t, a: 1, dx: 0 }], R, R, 1).length;
      const b = drawTags(g, p, [{ t: 1.5, a: 1, dx: 0 }], R, R, 1)[0];
      return [at(.5), at(2), at(3.5), b.cx - b.w / 2 >= 0 && b.cy - b.h / 2 >= 0, readTags([null, {}, { a: 1, b: 2, pts: [] }, { a: 1, b: 2, pts: [[1, 2, 3], ['x']] }]).map(q => [q.text, q.pts.length]), tagsOf({ kind: 'photo', tags: [1] }).length];
    }), [0, 1, 0, true, [['', 1]], 0]);
  });
  test('the bar of a clip zooms on an extract, follows the wheel, and its ends are set there', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(); p.segs = [{ a: 1, b: 1.6, tr: 'cut' }, { a: 3, b: 3.5, tr: 'fade' }]; setTab('choose'); ChooseTab.show(p); await T.until(() => document.querySelector('#chStage video')?.readyState > 1); await delay(200);
      const key = async k => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await delay(80); }, B = () => document.querySelector('#chBar'), w = () => parseFloat(B().querySelectorAll('.ex')[0].style.width), x = u => B().getBoundingClientRect().left + u * B().getBoundingClientRect().width, out = [];
      out.push(w() < 16, document.querySelector('#chAll .win').hidden); await key('z'); out.push(w() > 35, document.querySelector('#chAll .win').hidden); await T.until(() => document.querySelector('#chFine')); 
      const h = B().querySelector('.ex i:last-child'), e = u => ({ bubbles: true, button: 0, pointerId: 1, clientX: x(u) }); h.setPointerCapture = () => {}; const u0 = (parseFloat(B().querySelector('.ex').style.left) + w()) / 100; h.dispatchEvent(new PointerEvent('pointerdown', e(u0))); h.dispatchEvent(new PointerEvent('pointermove', e(u0 + .1))); h.dispatchEvent(new PointerEvent('pointerup', e(u0 + .1))); await delay(80);
      out.push(p.segs[0].b > 1.65 && p.segs[0].b < 1.85, w() > 35);
      [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.startsWith('2 ·')).click(); await delay(80); const l = parseFloat(B().querySelectorAll('.ex')[1].style.left); out.push(l > 0 && l < 60);
      const a = w(); B().dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: x(.5), bubbles: true, cancelable: true })); await delay(50); out.push(w() < a); await key('z'); out.push(document.querySelector('#chAll .win').hidden, w() < 25, T.errors.length); return out; })()`), [true, true, true, false, true, true, true, true, true, true, 0]);
  });
  test('labels: an object that grows a lot is followed, and its size with it', async page => {
    const r = await page.run(`(async () => { ${CLIP.replace("x.arc(bx, by, 9, 0, 7)", "x.arc(bx, by, 9 * T.big(t), 0, 7)").replace("x.fillRect(bx - 5, by - 5, 5, 5)", "x.fillRect(bx - 5 * T.big(t), by - 5 * T.big(t), 5 * T.big(t), 5 * T.big(t))").replace("x.fillRect(bx, by, 5, 5)", "x.fillRect(bx, by, 5 * T.big(t), 5 * T.big(t))")}
      T.big = t => 1.6 ** Math.min(t, 3); const p = await T.withClip(), g = { text: 'A', a: 0, b: 3.5, c: null, dx: 0, dy: -20, r: 3, pts: [[0, T.at(0)[0] / 3.2, T.at(0)[1] / 1.8, 1, 1]] }, o = await tagFollow(p, g, 0, { show() {} });
      const rd = await tagReader(p); await rd.team.tries(Follow.start(await rd.at(0), 50, 50, 9), [await rd.at(.04), await rd.at(.08)], async () => {}); T.cores = !rd.team.dead; const A = await rd.many([.5, .2, 1]); T.fast = A.length === 3; rd.close();
      return { cores: T.cores && T.fast, far: T.far(o.tag), size: tagTip(o.tag, 3)[2], lost: o.lostB, err: T.errors }; })()`);
    ok(r.far < 6 && r.size > 3 && r.size < 5.2, 'place ' + r.far + ', size ' + r.size); equal([r.lost, r.err, r.cores], [null, [], true]);
  });
  test('labels: in another extract the same name starts again, with progress and a quick stop', async page => {
    equal(await page.run(`(async () => { ${CLIP}
      const p = await T.withClip(), g = { text: 'A', a: 0, b: 3, c: null, dx: 0, dy: -20, r: 3, pts: [[0, T.at(0)[0] / 3.2, T.at(0)[1] / 1.8, 1, 1]] }, seen = [], job = { show() { seen.push(job.done / job.total); } };
      await tagFollow(p, g, 0, job); const up = seen.every((v, i) => !i || v >= seen[i - 1]) && seen.at(-1) > .9 && seen.at(-1) <= 1.05;
      const j2 = { n: 0, show() { if (++this.n === 2) { this.stop = true; this.t = performance.now(); } } }, o = await tagFollow(p, g, 0, j2);
      const wide = { ...g, a: 0, b: 50, pts: [[0, 1, 1, 1, 1], [1, 2, 2, 0, 1], [45, 3, 3, 1, 1]] }, one = tagPart(wide, 0, 2);
      return [up, performance.now() - j2.t < 600, !!o && o.tag.b < 3, one.a, one.b, one.pts.length, tagPart(wide, 10, 20), T.errors.length]; })()`), [true, true, true, 0, 2, 2, null, 0]);
  });
  test('labels: seen while the edit plays, and one outside the extracts is pointed out', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(); p.segs = [{ a: .5, b: 2, tr: 'cut' }]; setTab('choose'); ChooseTab.show(p); await T.until(() => document.querySelector('#chStage video')?.readyState > 1);
      const label = (a, b) => [{ text: 'A', a, b, c: null, dx: 0, dy: -20, r: 3, pts: [[a, 50, 60, 1, 1]] }], real = drawTags; let n = 0; drawTags = (...x) => { const o = real(...x); n = Math.max(n, o.length); return o; };
      const edit = async L => { p.tags = L; n = 0; document.querySelector('#chEdit').click(); await delay(900); const b = document.querySelector('#chStop'); if (b.disabled) T.errors.push('stop'); b.click(); await delay(100); if (!b.disabled || document.querySelector('#chMont')) T.errors.push('still on'); return n; }, out = [await edit(label(.5, 2)), await edit(label(2, 3))];
      drawTags = real; [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.includes('Labels')).click(); out.push(document.querySelectorAll('.tagOut').length);
      const v = document.querySelector('#chStage video'); p.tags = null; ChooseTab.show(p); v.currentTime = 2; await T.until(() => !v.seeking && v.readyState > 1); await delay(150);
      if (!document.querySelector('#tagHint') || ![...document.querySelectorAll('.chTagger button')].some(b => b.textContent.includes('Add a label'))) T.errors.push('hint'); const b = v.getBoundingClientRect(), at = { bubbles: true, button: 0, pointerId: 1, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }, c = document.querySelector('#chTags'); c.dispatchEvent(new PointerEvent('pointerdown', at)); c.dispatchEvent(new PointerEvent('pointerup', at)); await delay(100);
      out.push(p.tags[0].a < 2, document.querySelectorAll('.tagOut').length, T.errors.length); return out; })()`), [1, 0, 1, true, 0, 0]);
  });
  test('labels: each belongs to one extract, cut with it, kept when it is removed', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(), pts = [0, .5, 1, 1.5, 2, 2.5, 3].map(t => [t, 50, 60, t ? 0 : 1, 1]), g = (text, a, b) => ({ text, a, b, c: null, dx: 0, dy: -20, r: 3, pts: pts.filter(q => q[0] >= a && q[0] <= b) });
      p.tags = [g('A', 0, 3)]; const out = [tagHomes(p, p.tags[0]).join()]; p.segs = [{ a: 0, b: 1.2, tr: 'cut' }, { a: 1.2, b: 3, tr: 'cut' }]; out.push(tagHomes(p, p.tags[0]).join()); p.tags = tagCut(p, p.tags); out.push(p.tags.map(x => x.a + '-' + x.b).join());
      out.push(tagSeen(p, p.tags[0], 1), tagSeen(p, p.tags[0], 2)); p.tags.push({ ...g('B', 1.5, 2), b: 99 }); p.segs.push({ a: 3.2, b: 3.8, tr: 'cut' }); out.push(tagSeen(p, p.tags[2], 3.5)); p.tags[2].b = 2;
      setTab('choose'); ChooseTab.show(p); await T.until(() => document.querySelector('#chStage video')?.readyState > 1); const button = t => [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.includes(t)); button('Labels').click();
      const list = () => [...document.querySelectorAll('.chTagger .cap')].map(i => i.value).join() + (document.querySelector('#tagHint') ? '!' : ''), go = async n => { button(n + ' · ').click(); await delay(150); return list(); };
      out.push(await go(1), await go(2), await go(3)); button('Labels done').click(); await go(2); button('Remove the extract').click(); out.push(p.tags.length, tagHomes(p, p.tags[1]).length); Undo.check(); out.push(T.errors.length); return out; })()`), ['0', '0,1', '0-1.2,1.2-3', true, false, false, 'A', 'A,B', '!', 3, 0, 0]);
  });
  test('labels: a dot of their colours on the video in the list, gone with the last label', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(), g = c => ({ text: 'A', a: 0, b: 1, c, dx: 0, dy: -20, r: 3, pts: [[0, 50, 60, 1, 1]] }); p.tags = [g(null), g('#ff0000'), g(null)];
      setTab('choose'); ChooseTab.show(p); await T.until(() => document.querySelector('#chStage video')?.readyState > 1); const n = () => document.querySelectorAll('#chList .dots i').length, out = [n(), document.querySelectorAll('#chList .dots').length];
      [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.includes('Labels')).click(); const del = () => [...document.querySelectorAll('.chTagger .tl button')].find(b => b.textContent === '✕').click();
      del(); del(); out.push(n()); Undo.check(); del(); out.push(n()); Undo.check(); document.activeElement.blur(); await Undo.undo(); await delay(400); out.push(n(), T.errors.length); return out; })()`), [2, 1, 1, 0, 1, 0]);
  });
  test('labels: the names already used come back with their colour, evened out on demand', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(), g = (text, c, a) => ({ text, a, b: a + 1, c, dx: 0, dy: -20, r: 3, pts: [[a, 50, 60, 1, 1]] }); p.tags = [g('A', '#ff0000', 0), g('A', '#ff0000', 1), g('A', null, 2)];
      const out = [JSON.stringify(tagTheme()), tagNext() === '#e0a500']; setTab('choose'); ChooseTab.show(p); await T.until(() => document.querySelector('#chStage video')?.readyState > 1); const button = t => [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.includes(t)); button('Labels').click();
      button('Same colour').click(); out.push(p.tags.map(x => x.c).join(), !!button('Same colour')); [...document.querySelectorAll('.tagNames button')].find(b => b.textContent === 'A').click(); await delay(60); out.push(document.querySelector('#tagHint').textContent);
      const v = document.querySelector('#chStage video'), b = v.getBoundingClientRect(), at = { bubbles: true, button: 0, pointerId: 1, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }, c = document.querySelector('#chTags'); await T.until(() => !v.seeking); c.dispatchEvent(new PointerEvent('pointerdown', at)); c.dispatchEvent(new PointerEvent('pointerup', at)); await delay(60);
      out.push(p.tags.length, p.tags[3].text + p.tags[3].c); const i = [...document.querySelectorAll('.chTagger .cap')].at(-1); i.value = 'B'; i.onchange(); out.push(p.tags[3].c); i.value = 'A'; i.onchange(); out.push(p.tags[3].c, T.errors.length); return out; })()`),
      ['[{"text":"A","c":"#ff0000","n":2}]', true, '#ff0000,#ff0000,#ff0000', false, 'Draw a frame around A, here on the picture', 4, 'A#ff0000', '#ff0000', '#ff0000', 0]);
  });
  test('the zone “To sort” folds to its title, and stays so', async page => {
    equal(await page.run(`(async () => { ${CLIP} const p = await T.withClip(); p.include = null; p.reel = null; refreshPhotos(); setTab('choose'); await delay(200); const n = () => [document.querySelectorAll('#chSort .cc').length, document.querySelector('#chSort').offsetHeight < 60].join(), out = [n()];
      document.querySelector('#chFold').click(); out.push(n(), localStorage.getItem('gpxcine.sortFold')); document.querySelector('#chFold').click(); out.push(n(), T.errors.length); return out; })()`), ['4,false', '0,true', '1', '4,false', 0]);
  });
};
