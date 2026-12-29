"use strict";
/* ---- LANGUAGES ----
   Two separate choices, both in the Configuration tab.
   Interface (uiLang): kept in this browser, never in the project. The code is in
   English; lib/fr.js gives the French of each text. tr`…${x}…` or tr('…') for a
   text, trh`<b title="…">…</b>` for a piece of HTML; what stands in the page
   itself is found by Ui. A text without a translation is shown in English.
   Video (#videoLang): saved in the project; V, vfmt, vDate… below. */
const LANGS = { en:'en-GB', fr:'fr-FR' }, UI_LANG = 'gpxcine.lang';
let uiLang = (() => { let l = null; try { l = localStorage.getItem(UI_LANG); } catch(e){} return LANGS[l] ? l : /^fr/i.test(navigator.language || '') ? 'fr' : 'en'; })();
function word(key){
  const D = I18N[uiLang]; if (!D || key == null) return key;
  if (D[key] != null) return D[key];
  const k = key.trim(), t = D[k]; return t == null ? key : key.replace(k, () => t);
}
function tr(s, ...v){
  const t = word(typeof s === 'string' ? s : s.reduce((a, x, i) => a + `{${i-1}}` + x));
  return v.length ? t.replace(/\{(\d)\}/g, (m, i) => v[i] ?? '') : t;
}
function trh(s, ...v){
  const E = x => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const one = x => x.replace(/((?:title|placeholder)=")([^"]*)"|>([^<>]+)(?=<|$)/g, (m, a, w, txt) => a ? a + E(word(w)) + '"' : '>' + (/[A-Za-z]{2}/.test(txt) ? E(word(txt)) : txt));
  return s.reduce((a, x, i) => a + (i ? v[i-1] : '') + one(x), '');
}
const uiLocale = () => LANGS[uiLang];
const nf = (loc, d) => nf[loc + d] || (nf[loc + d] = new Intl.NumberFormat(loc, { minimumFractionDigits:d, maximumFractionDigits:d }));
const fmt = (n, d = 0) => nf(uiLocale(), d).format(n);
/* The texts that stand in the page: read once at the start, in English, then
   written in the language chosen, unless the code has changed them since. */
const Ui = (() => {
  const L = [], INLINE = /^(B|I|EM|CODE|BR|KBD|STRONG)$/, tidy = s => s.replace(/\s+/g, ' ');
  const get = x => x.k === 'text' ? x.n.data : x.k === 'html' ? x.n.innerHTML : x.n.getAttribute(x.k);
  const add = (n, k) => { const x = { n, k }; x.now = get(x); x.en = tidy(x.now); if (/[A-Za-z]{2}/.test(x.en)) L.push(x); };
  function read(el){
    for (const a of ['title', 'placeholder', 'aria-label']) if (el.getAttribute(a)) add(el, a);
    if (/^(SCRIPT|STYLE|CANVAS)$/.test(el.tagName)) return;
    if (el.children.length && el.textContent.trim() && [...el.querySelectorAll('*')].every(c => INLINE.test(c.tagName) && !c.id)) return add(el, 'html');
    for (const c of el.childNodes) if (c.nodeType === 3) add(c, 'text'); else if (c.nodeType === 1) read(c);
  }
  function apply(){
    document.documentElement.lang = uiLang;
    for (const [v, s] of [['--dropHere', tr`Drag a photo or a video here`], ['--dropStop', tr`Drag a photo or a video here to stop at this place`]]) document.documentElement.style.setProperty(v, JSON.stringify(s));
    for (const x of L){
      if (get(x) !== x.now) continue;
      const t = word(x.en);
      if (x.k === 'text') x.n.data = t; else if (x.k === 'html') x.n.innerHTML = t; else x.n.setAttribute(x.k, t);
      x.now = get(x);
    }
  }
  read(document.body); apply();
  return { apply, missing:l => L.map(x => x.en.trim()).filter(k => I18N[l][k] == null) };      // for the tests
})();
/* ---- what the video says ---- */
const VIDEO = {
  en:{ start:'Start', finish:'Finish', gain:'gain' },
  fr:{ start:'Départ', finish:'Arrivée', gain:'D+', ALTITUDE:'ALTITUDE', 'MAX ALT.':'ALT. MAX', GAIN:'DÉNIVELÉ +', SPEED:'VITESSE', DURATION:'DURÉE' }
};
const vLang = () => { const s = document.querySelector('#videoLang'); return s && LANGS[s.value] ? s.value : 'en'; };
const V = (k, l = vLang()) => VIDEO[l][k] ?? k;
const vfmt = (n, d = 0) => nf(LANGS[vLang()], d).format(n);
const vDate = (d, o, l = vLang()) => { const s = d.toLocaleDateString(LANGS[l], o); return l === 'fr' ? s.replace(/(^|\s)1(?=\s[a-zéû])/, '$11er') : s; };
const vTime = d => d.toLocaleTimeString(LANGS[vLang()], { hour:'2-digit', minute:'2-digit' });
const vWind = w => vLang() === 'fr' ? w.replace(/W/g, 'O') : w;
function mmss(s){ s=Math.max(0,s); const m=Math.floor(s/60); return m+':'+String(Math.floor(s%60)).padStart(2,'0'); }
/* h:mm:ss beyond an hour (3:09:00), m:ss below */
function hms(s){ s=Math.max(0,Math.round(s)); const h=Math.floor(s/3600); return h ? h+':'+mmss(s-h*3600).padStart(5,'0') : mmss(s); }
function toast(msg, isErr){
  const t=$('#toast'); t.textContent=msg; t.classList.toggle('show', !isErr); clearTimeout(toast._t);
  if (!isErr){ toast._t=setTimeout(()=>t.classList.remove('show'), 3200 + 25*msg.length); return; }
  // something went wrong: stays until clicked (three at most)
  const box = $('#errs'); for (const x of [...box.children]) if (x.firstChild.textContent === msg) x.remove();
  const e = document.createElement('button'), s = document.createElement('span'), x = document.createElement('b'); s.textContent = msg; x.textContent = '✕'; e.append(s, x); e.title = tr`Click to close`; e.onclick = () => e.remove();
  box.append(e); while (box.children.length > 3) box.firstChild.remove();
}
