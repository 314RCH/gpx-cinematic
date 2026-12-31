/* Light and colour of a photo, and photos shown full screen. */
export default ({ test, equal, ok }) => {
  const opened = async page => { await page.run(async () => { await T.trip(); await T.open(); await T.settled(); T.day('galibier'); await T.until(() => photos.length === 3); setTab('choose'); document.querySelector('#chKeep').click(); await T.until(() => photoPlan.length === 3); }); };

  test('look: the filter of the page and the pixels of the video agree', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const src = document.createElement('canvas'); src.width = src.height = 64; const g = src.getContext('2d'), px = g.createImageData(64, 64);
      for (let i = 0; i < 4096; i++) px.data.set([(i * 7) % 256, (i * 31) % 256, (i * 101) % 256, 255], i * 4); g.putImageData(px, 0, 0);
      const out = [];
      for (const look of [[60, 0, 0, 0], [-80, 0, 0, 0], [0, 100, 0, 0], [0, -100, 0, 0], [0, 0, 100, 0], [0, 0, -100, 0], [0, 0, 0, 100], [35, -40, 50, -70]]) {
        const a = document.createElement('canvas'); a.width = a.height = 64; const h = a.getContext('2d'); h.filter = lookFilter(look); h.drawImage(src, 0, 0);
        const b = new Uint8ClampedArray(px.data), x = h.getImageData(0, 0, 64, 64).data; lookPixels(b, look); let max = 0, moved = 0;
        for (let i = 0; i < b.length; i++) { max = Math.max(max, Math.abs(b[i] - x[i])); moved += b[i] !== px.data[i]; } out.push(max <= 3 && moved > 1000);
      }
      const ends = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]); lookPixels(ends, [70, 50, 0, 0]); return [...out, [...ends].join()];
    }), [true, true, true, true, true, true, true, true, '0,0,0,255,255,255,255,255']);
  });

  test('look: a slider changes the photo everywhere, undo and the file bring it back', async page => {
    await opened(page);
    equal(await page.run(async () => {
      Undo.reset(); const p = photos[0], sig = daySigs().get(activeEntry()), mean = async () => { const b = await photoBitmap(p), c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d'); g.drawImage(b, 0, 0, 8, 8); return g.getImageData(0, 0, 8, 8).data.reduce((s, v, i) => s + (i % 4 < 3 ? v : 0), 0) / 192; };
      const was = await mean(); ChooseTab.show(p); [...document.querySelectorAll('#chCtl button')].find(b => b.textContent.startsWith('Light & colour')).click();
      const r = document.querySelector('#chCtl [data-look="0"]'); r.value = 70; r.dispatchEvent(new Event('input')); const live = document.querySelector('#chStage img').style.filter.includes('look-live'), kept = p.look ?? null; r.dispatchEvent(new Event('change')); Undo.check();
      const more = await mean(), card = document.querySelector('#chList .cc.sel img').style.filter.includes('look_70'); const strip = await reelRequest(p); const changed = daySigs().get(activeEntry()) !== sig;
      Undo.undo(); const back = await mean(); Undo.redo(); await saveProjectFlow(); localStorage.removeItem('gpxcine.photos'); await T.open(); T.day('galibier'); await T.until(() => photos.length === 3);
      return [live, kept, p.look, more > was + 10, card, !!strip, changed, Math.abs(back - was) < 1, photos[0].look, photos[1].look ?? null, Keep.dirty()];
    }), [true, null, [70, 0, 0, 0], true, true, true, true, true, [70, 0, 0, 0], null, false]);
  });

  test('full screen: covers the frame at its stop, the others keep their half', async page => {
    await opened(page);
    equal(await page.run(async () => {
      const [a, b, c] = photoPlan.map(e => e.photo), was = TL.total; document.querySelector('#photoStyle').value = 'split';
      ChooseTab.show(b); [...document.querySelectorAll('#chCtl button')].find(b => b.textContent === 'Full screen').click();
      const e = photoPlan.find(e => e.photo === b), o = photoPlan.find(e => e.photo === a), mid = e => TL.intro + (e.t0 + e.t1) / 2, alone = !photoPlan.some(x => x !== e && (chained(x, e) || chained(e, x)));
      const spy = async t => { for (const p of [a, b, c]) await photoBitmap(p); const L = [], d = ctx.drawImage; ctx.drawImage = function (img, ...r) { if ([a, b, c].some(p => p.bmp === img)) L.push(r); return d.call(this, img, ...r); }; composite(frameAt(t)); delete ctx.drawImage; return L.map(r => r[2] >= W - 1 || r[3] >= H - 1); };
      return [b.full, TL.total === was, alone ? frameAt(mid(e)).split === 0 : true, frameAt(mid(o)).split, await spy(mid(e)), (await spy(mid(o))).length];
    }), [true, true, true, 1, [true], 1]);
  });
};
