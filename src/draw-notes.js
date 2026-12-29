"use strict";
/* ------------------------------------------------- notes: travel journal */
/* Text the user writes, drawn like a travel journal: handwritten ink on
   cream paper with torn edges and bits of tape. A caption strip sits above
   the figures while the marker keeps moving; a story card takes the center
   of the screen, on ruled notebook paper, while the marker is stopped. */
const HAND = (w, s) => `${w} ${s}px Caveat, "Bradley Hand", "Segoe Print", cursive`;
const PAPER = '#f5eddb', INK = '#2c2823';
function wrapLines(text, maxW){
  const out = [];
  for (const para of String(text).split('\n')){
    const words = para.split(/\s+/).filter(Boolean); let line = '';
    if (!words.length){ out.push(''); continue; }
    for (const w of words){
      const t = line ? line + ' ' + w : w;
      if (line && ctx.measureText(t).width > maxW){ out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  while (out.length && !out[out.length-1]) out.pop();
  return out;
}
const seeded = seed => { let x = (seed >>> 0) || 1; return () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296; };
function paperPath(x, y, w, h, seed, jag){                    // torn top and bottom edges
  const r = seeded(seed);
  ctx.beginPath(); ctx.moveTo(x, y);
  for (let px = x + 12; px < x + w; px += 12) ctx.lineTo(px, y + (r() - 0.5)*jag);
  ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h);
  for (let px = x + w - 12; px > x; px -= 12) ctx.lineTo(px, y + h + (r() - 0.5)*jag);
  ctx.lineTo(x, y + h); ctx.closePath();
}
function paper(x, y, w, h, seed, jag){
  shadow(26, 0.5, 8); ctx.fillStyle = PAPER; paperPath(x, y, w, h, seed, jag); ctx.fill(); noShadow();
  const g = ctx.createLinearGradient(x, y, x + w*0.3, y + h);                 // a little age on the paper
  g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(160,125,70,0.14)');
  ctx.fillStyle = g; paperPath(x, y, w, h, seed, jag); ctx.fill();
}
function drawTape(cx, cy, w, h, rot){
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.fillStyle = 'rgba(232,219,181,0.82)'; ctx.fillRect(-w/2, -h/2, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(-w/2, -h/2, w, h*0.35);
  ctx.restore();
}
function drawCaptionStrips(f){
  if (!bandPlan.length || f.phase === 'intro') return;
  const tt = f.t - TL.intro, fo = 1 - f.endA;
  bandPlan.forEach((e, i) => {
    if (tt < e.t0 || tt > e.t1) return;
    const k = easeInOut(clamp((tt - e.t0)/0.5, 0, 1) * clamp((e.t1 - tt)/0.5, 0, 1));
    const a = k * fo * (1 - f.photoF);
    if (a < 0.01) return;
    const title = (e.note.title || '').trim(), text = (e.note.text || '').trim();
    ctx.font = HAND(500, 44); const lines = text ? wrapLines(text, 1100).slice(0, 3) : [];
    const lw = Math.max(0, ...lines.map(l => ctx.measureText(l).width));
    ctx.font = HAND(700, 54); const tw = title ? ctx.measureText(title).width : 0;
    const w = Math.max(tw, lw) + 96, h = (title ? 60 : 0) + lines.length*48 + 36;
    const cx = W/2, by = H - 235, x = cx - w/2, y = by - h;
    ctx.save(); ctx.globalAlpha = a;
    ctx.translate(cx - (1 - k)*50, by - h/2); ctx.rotate(i % 2 ? 0.01 : -0.014); ctx.translate(-cx, -(by - h/2));
    paper(x, y, w, h, 101 + i*17, 7);
    drawTape(x + 22, y + 8, 96, 30, -0.55); drawTape(x + w - 22, y + h - 8, 96, 30, -0.55);
    ctx.fillStyle = INK; ctx.textAlign = 'left';
    let ty = y + 18;
    if (title){ ctx.font = HAND(700, 54); ctx.fillText(title, x + 48, ty + 46); ty += 60; }
    ctx.font = HAND(500, 44);
    for (const l of lines){ ctx.fillText(l, x + 48, ty + 40); ty += 48; }
    ctx.restore();
  });
}
function drawStoryCards(f){
  if (!notePlan.length || f.phase === 'intro') return;
  const tt = f.t - TL.intro, F = CARD_FADE, fo = 1 - f.endA;
  notePlan.forEach((e, i) => {
    if (tt < e.t0 - F || tt > e.t1 + F) return;
    const k = Math.min(easeInOut(clamp((tt - (e.t0 - F))/(2*F), 0, 1)), easeInOut(clamp(((e.t1 + F) - tt)/(2*F), 0, 1)));
    const a = k * fo;
    if (a < 0.01) return;
    const title = (e.note.title || '').trim(), text = (e.note.text || '').trim();
    const w = 1200, pad = 100, LH = 60;
    ctx.font = HAND(500, 50); const lines = wrapLines(text, w - pad - 80).slice(0, 10);
    const head = title ? 100 : 30, h = 50 + head + Math.max(2, lines.length)*LH + 80;
    const x = -w/2, y = -h/2, top = y + 50 + head;
    ctx.save(); ctx.globalAlpha = a;
    const s = 0.94 + 0.06*k;
    ctx.translate(W/2, H/2 - 20 + (1 - k)*36); ctx.rotate(-0.012 + (1 - k)*0.03); ctx.scale(s, s);
    paper(x, y, w, h, 7 + i*13, 6);
    ctx.save(); paperPath(x, y, w, h, 7 + i*13, 6); ctx.clip();       // ruled notebook paper
    ctx.strokeStyle = 'rgba(110,145,200,0.32)'; ctx.lineWidth = 2;
    for (let ly = top + LH - 8; ly < y + h - 40; ly += LH){ ctx.beginPath(); ctx.moveTo(x, ly); ctx.lineTo(x + w, ly); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(214,105,95,0.5)'; ctx.beginPath(); ctx.moveTo(x + pad - 28, y); ctx.lineTo(x + pad - 28, y + h); ctx.stroke();
    ctx.restore();
    drawTape(x + 80, y + 6, 140, 40, -0.32); drawTape(x + w - 80, y + 6, 140, 40, 0.32);
    ctx.fillStyle = INK; ctx.textAlign = 'left';
    if (title){ ctx.font = HAND(700, 80); ctx.fillText(title, x + pad, y + 50 + 70); }
    ctx.font = HAND(500, 50);
    lines.forEach((l, j) => ctx.fillText(l, x + pad, top + LH*(j + 1) - 16));
    const dd = U.dist(e.d);
    ctx.font = HAND(500, 36); ctx.fillStyle = 'rgba(44,40,35,0.55)'; ctx.textAlign = 'right';
    ctx.fillText(`km ${vfmt(dd.v, 1)}`, x + w - 56, y + h - 30);
    ctx.restore();
  });
  ctx.textAlign = 'left'; ctx.globalAlpha = 1;
}

/* ------------------------------------------ waypoint arrival banner */
function drawBanner(f, acc){
  if (f.phase==='intro' || f.endA > 0.6) return;
  let best=null;
  for (const w of wpTimes()) if (w.tReach<=f.t && (!best || w.tReach>best.tReach)) best=w;
  if (!best) return;
  const age=f.t-best.tReach, DUR=3.4;
  if (age>DUR) return;
  const a = clamp(age/0.45,0,1) * clamp((DUR-age)/0.6,0,1) * (1-f.endA/0.6);
  if (a<=0.01) return;

  ctx.globalAlpha=a; ctx.textAlign='center';
  const P = statPanel(f), y = P.y + P.h + 78 + (1-clamp(age/0.45,0,1))*-24;       // under the figures
  ctx.font=FONT(700,46); const tw=ctx.measureText(best.name).width;
  const dd=U.dist(best.d), sub=`km ${vfmt(dd.v,1)}`;
  ctx.font=FONT(500,22); const sw=ctx.measureText(sub).width;
  const bw=Math.max(tw,sw)+96;
  // beside a half-screen photo: in the left half, shrunk if the name is long
  const x0 = P.x;
  const room = W/2 - 24 - x0, cx = lerp(W/2, x0 + room/2, f.split), bx=cx-bw/2;
  const k = lerp(1, Math.min(1, room/bw), f.split);
  ctx.save(); ctx.translate(cx, y); ctx.scale(k, k); ctx.translate(-cx, -y);

  shadow(30,0.5,6);
  ctx.fillStyle='rgba(12,15,20,0.72)'; rrect(bx, y-52, bw, 108, 16); ctx.fill();
  noShadow();
  ctx.fillStyle=colorAt(best.d); rrect(bx, y-52, 6, 108, 3); ctx.fill();
  ctx.fillStyle='#fff'; ctx.font=FONT(700,46); ctx.fillText(best.name, cx, y+2);
  ctx.fillStyle='rgba(255,255,255,0.7)'; ctx.font=FONT(500,22); ctx.fillText(sub, cx, y+36);
  ctx.restore();
  ctx.textAlign='left'; ctx.globalAlpha=1;
}

/* ------------------------------------------------------- end card */
function drawEndCard(f, acc){
  const a=f.endA;
  ctx.globalAlpha=a*0.55; ctx.fillStyle='#05070a'; ctx.fillRect(0,0,W,H);
  ctx.globalAlpha=a; ctx.textAlign='center';
  const y = H/2 + 120 + (1-a)*26;
  // the stats are shown just below: don't repeat the intro subtitle,
  // show the entered end subtitle instead (no line if it is empty)
  const title=$('#title').value.trim(), sub=$('#endSubtitle').value.trim();
  if (title){ shadow(24,0.7,3); ctx.fillStyle='#fff'; ctx.font=FONT(700,64); ctx.fillText(title, W/2, y - (sub ? 96 : 76)); noShadow(); }
  if (sub){ shadow(14,0.7,2); ctx.fillStyle='rgba(255,255,255,0.85)'; ctx.font=FONT(500,28); ctx.fillText(sub, W/2, y-52); noShadow(); }

  const d=U.dist(track.total), e=U.elev(track.gain), mx=U.elev(track.maxEle);
  const items=[{v:vfmt(d.v,1),u:d.u,l:V('DISTANCE')}];
  if (track.hasEle) items.push({v:vfmt(mx.v,0),u:mx.u,l:V('MAX ALT.')});
  if (track.hasEle && $('#showGain').checked) items.push({v:vfmt(e.v,0),u:e.u,l:V('GAIN')});
  if (track.timed){
    const mn=Math.round((track.t1-track.t0)/60000);          // 3:09 h (rounded to the minute)
    items.push({v:`${Math.floor(mn/60)}:${String(mn%60).padStart(2,'0')}`,u:'h',l:V('DURATION')});
  }

  const colW=300, totalW=colW*items.length, x0=W/2-totalW/2;
  items.forEach((it,i)=>{
    const cx=x0+colW*i+colW/2;
    ctx.fillStyle= i===0 ? acc : '#fff'; ctx.font=FONT(700,62);
    const vw=ctx.measureText(it.v).width;
    ctx.textAlign='left';
    ctx.fillText(it.v, cx-vw/2, y+14);
    if (it.u){ ctx.fillStyle='rgba(255,255,255,0.7)'; ctx.font=FONT(500,26); ctx.fillText(' '+it.u, cx+vw/2, y+14); }
    ctx.textAlign='center';
    ctx.fillStyle='rgba(255,255,255,0.65)'; ctx.font=FONT(600,15);
    const lw=trackedWidth(it.l,2.4); tracked(it.l, cx-lw/2, y+48, 2.4);
    if (i<items.length-1){ ctx.fillStyle='rgba(255,255,255,0.2)'; ctx.fillRect(x0+colW*(i+1)-1, y-40, 1.5, 60); }
  });
  ctx.textAlign='left'; ctx.globalAlpha=1;
}
