"use strict";
/* ======================================================================== */
/*  CLIPS: EXTRACTS                                                         */
/* ======================================================================== */
/* Of each clip we keep the whole, or one or more extracts joined by a
   transition of choice (cut, fades…). They are cut in the Photos & videos tab. */
const CLIP_MIN = 0.3;
const TR_ICON = { cut:'│', fade:'◐', slide:'⇆', black:'●', white:'○', blur:'≈' };
const fmtS = t => fmt(t, 1).replace(/\.0$|,0$/, '') + ' s';
const fmtT = t => { const m = Math.floor(t/60), x = t - m*60; return m + ':' + (x < 10 ? '0' : '') + fmt(x, 1); };
function escapeHtml(t){ return String(t).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c])); }
/* Filmstrip along the cutting bar, computed once per clip. */
async function clipStrip(p, ready){
  if (p.strip || p.stripBusy || !p.duration || p.bad) return;
  p.stripBusy = true;
  try {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = p.url;
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; });
    const N = 16, fh = 60, fw = Math.round(fh * (v.videoWidth || 16) / (v.videoHeight || 9));
    const c = document.createElement('canvas'); c.width = N*fw; c.height = fh;
    const g = c.getContext('2d');
    for (let i=0; i<N; i++){
      await new Promise(r => { const to = setTimeout(r, 3000); v.onseeked = () => { clearTimeout(to); r(); }; v.currentTime = (i + 0.5)/N * p.duration; });
      g.drawImage(v, i*fw, 0, fw, fh);
    }
    p.strip = await new Promise(r => c.toBlob(b => r(b ? URL.createObjectURL(b) : null), 'image/jpeg', 0.7));
    v.removeAttribute('src'); v.load();
    if (p.strip) ready(p);
  } catch(e){ /* no filmstrip: the bar stays plain */ }
  p.stripBusy = false;
}
const effSegs = p => isTrimmed(p) ? p.segs.map(g => ({ a:g.a, b:Math.min(g.b, p.duration), tr:g.tr || 'fade' }))
                                  : [{ a:0, b:p.duration || 0, tr:'cut' }];
const segAt = (S, t) => S.findIndex(g => t >= g.a - 1e-3 && t < g.b - 1e-3);
function normSegs(p, S){
  const D = p.duration || 0;
  S = S.filter(g => g.b - g.a >= CLIP_MIN - 1e-6).sort((x, y) => x.a - y.a);
  const full = !S.length || (S.length === 1 && S[0].a < 0.02 && S[0].b > D - 0.02);
  return full ? null : S.map((g, k) => ({ a:Math.round(g.a*1000)/1000, b:Math.round(g.b*1000)/1000, tr: k ? (g.tr || 'fade') : 'cut' }));
}
