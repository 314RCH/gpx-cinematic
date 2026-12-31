"use strict";
/* ======================================================================== */
/*  LIGHT AND COLOUR OF A PHOTO                                             */
/* ======================================================================== */
/* p.look = [brightness, contrast, colour, warmth], each from -100 to 100, or
   null: chosen in 📷 Photos & videos, saved in the project, the file is never
   touched. One recipe for both uses, so that what is seen while adjusting is
   what the video shows: colours mixed by a matrix (warmth, then saturation),
   then a curve through CURVE + 1 points, black staying black and white white.
   It is an SVG filter, on the page and, once, on the photo decoded for the
   video (pixel by pixel where the browser cannot): nothing to pay at each frame. */
const LOOK = [['Brightness', 'Dark parts are lifted, or bright ones brought down, without losing black and white'], ['Contrast', 'Light and dark further apart, or closer'],
              ['Colour', 'More or less vivid; all the way down: black and white'], ['Warmth', 'Bluer, or more golden']];
const CURVE = 32, LUMA = [0.2126, 0.7152, 0.0722];
const hasLook = p => p.kind !== 'video' && Array.isArray(p.look) && p.look.some(v => v);
const lookValue = v => { const q = v && LOOK.map((_, i) => clamp(Math.round(+v[i] || 0), -100, 100)); return q && q.some(x => x) ? q : null; };
function lookRecipe(look){
  const [b, c, s, w] = look.map(v => v/100), gain = [1 + .18*w, 1 + .02*w, 1 - .18*w], sat = 1 + s;
  const m = [0, 1, 2].map(i => [0, 1, 2].map(j => (LUMA[j]*(1 - sat) + (i === j ? sat : 0))*gain[j]));
  const curve = Array.from({ length:CURVE + 1 }, (_, i) => {
    const y = Math.pow(i/CURVE, Math.pow(2, -1.2*b)), soft = y*y*(3 - 2*y);
    return clamp(c > 0 ? y + c*(soft - y) : .5 + (y - .5)*(1 + .6*c), 0, 1);
  });
  return { m, curve };
}
/* The filter of the page, as a CSS value: '' when there is nothing to change. */
function lookFilter(look, id){
  if (!look || !look.some(v => v)) return '';
  id = id || 'look_' + look.join('_');
  let box = $('#looks'), f = document.getElementById(id);
  if (!box){ document.body.insertAdjacentHTML('beforeend', '<svg id="looks" width="0" height="0" style="position:absolute" aria-hidden="true"></svg>'); box = $('#looks'); }
  if (!f || f.dataset.v !== look.join()){
    const { m, curve } = lookRecipe(look), t = curve.map(v => v.toFixed(4)).join(' '), fn = c => `<feFunc${c} type="table" tableValues="${t}"/>`;
    if (f) f.remove();
    box.insertAdjacentHTML('beforeend', `<filter id="${id}" data-v="${look.join()}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${m.map(r => r.map(v => v.toFixed(5)).join(' ') + ' 0 0').join(' ')} 0 0 0 1 0"/><feComponentTransfer>${fn('R') + fn('G') + fn('B')}</feComponentTransfer></filter>`);
  }
  return `url("#${id}")`;
}
const lookCss = p => hasLook(p) ? lookFilter(p.look) : '';
/* The same on pixels (RGBA, 8 bits). */
function lookPixels(d, look){
  const { m, curve } = lookRecipe(look), [[a, b, c], [e, f, g], [h, i, j]] = m, lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++){ const x = v/255*CURVE, k = Math.min(CURVE - 1, Math.floor(x)); lut[v] = 255*(curve[k] + (curve[k+1] - curve[k])*(x - k)); }
  const at = v => lut[v <= 0 ? 0 : v >= 255 ? 255 : (v + .5) | 0];
  for (let n = 0; n < d.length; n += 4){
    const R = d[n], G = d[n+1], B = d[n+2];
    d[n] = at(a*R + b*G + c*B); d[n+1] = at(e*R + f*G + g*B); d[n+2] = at(h*R + i*G + j*B);
  }
}
/* Can this browser draw through the filter of the page? Then the graphics card
   does the work, and playback does not hitch when a photo is opened ahead of time. */
let _byFilter = null;
function drawsLook(){
  if (_byFilter != null) return _byFilter;
  const a = document.createElement('canvas'), b = document.createElement('canvas'); a.width = a.height = b.width = b.height = 4;
  const g = a.getContext('2d'), h = b.getContext('2d'); g.fillStyle = '#c03020'; g.fillRect(0, 0, 4, 4);
  h.filter = lookFilter([0, 0, -100, 0]); h.drawImage(a, 0, 0);
  const d = h.getImageData(1, 1, 1, 1).data; return _byFilter = d[3] === 255 && Math.abs(d[0] - d[2]) < 4;      // red has become grey
}
/* A decoded picture with its light and colour; the one given is closed. */
async function lookBitmap(bmp, look){
  if (!look || !look.some(v => v)) return bmp;
  const c = document.createElement('canvas'), quick = drawsLook(); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently:!quick });
  if (quick) g.filter = lookFilter(look);
  g.drawImage(bmp, 0, 0);
  if (!quick){ const px = g.getImageData(0, 0, c.width, c.height); lookPixels(px.data, look); g.putImageData(px, 0, 0); }
  const out = await createImageBitmap(c); c.width = c.height = 0;
  bmp.close(); return out;                              // not before: the strip may still be drawing it
}
