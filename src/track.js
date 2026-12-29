"use strict";
/* ----------------------------------------------------------------- units */
const U = {
  get imperial(){ return $('#units').value === 'i'; },
  dist(m){ return this.imperial ? {v:m/1609.344, u:'mi', d:m<16093?2:1} : {v:m/1000, u:'km', d:m<10000?2:1}; },
  elev(m){ return this.imperial ? {v:m*3.28084, u:'ft'} : {v:m, u:'m'}; },
  speed(ms){ return this.imperial ? {v:ms*2.23694, u:'mph'} : {v:ms*3.6, u:'km/h'}; }
};

/* ----------------------------------------------------------- parsing GPX */
function parseGPX(text){
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error(tr('Unreadable XML file.'));
  const num = v => { const f = parseFloat(v); return Number.isFinite(f) ? f : null; };

  const readPt = el => {
    const lat = num(el.getAttribute('lat')), lon = num(el.getAttribute('lon'));
    if (lat===null || lon===null) return null;
    const eleEl = el.getElementsByTagName('ele')[0];
    const timeEl = el.getElementsByTagName('time')[0];
    const t = timeEl ? Date.parse(timeEl.textContent.trim()) : NaN;
    return { lat, lon, ele: eleEl ? num(eleEl.textContent) : null, t: Number.isFinite(t) ? t : null };
  };

  let pts = [...doc.getElementsByTagName('trkpt')].map(readPt).filter(Boolean);
  if (!pts.length) pts = [...doc.getElementsByTagName('rtept')].map(readPt).filter(Boolean);
  if (pts.length < 2) throw new Error(tr('No usable track (trkpt/rtept) in this GPX.'));

  const wpts = [...doc.getElementsByTagName('wpt')].map(el=>{
    const p = readPt(el); if(!p) return null;
    const n = el.getElementsByTagName('name')[0];
    return { lat:p.lat, lon:p.lon, name: n ? n.textContent.trim() : 'Point' };
  }).filter(Boolean);

  const nameEl = doc.querySelector('trk > name') || doc.querySelector('metadata > name') || doc.querySelector('rte > name');
  return { name: nameEl ? nameEl.textContent.trim() : '', points: pts, waypoints: wpts };
}

/* ------------------------------------------------------ track construction */
function buildTrack(raw){
  // 1. cleanup: duplicates and aberrant jumps
  const pts = [raw[0]];
  for (let i=1;i<raw.length;i++){
    const d = haversine(pts[pts.length-1], raw[i]);
    if (d < 0.4) continue;                 // near-identical point
    if (d > 50000) continue;               // absurd GPS jump
    pts.push(raw[i]);
  }
  if (pts.length < 2) throw new Error(tr('Track too short.'));

  // 2. cumulative distances
  let total = 0;
  pts[0].d = 0;
  for (let i=1;i<pts.length;i++){ total += haversine(pts[i-1], pts[i]); pts[i].d = total; }

  // 3. altitudes: gap interpolation + smoothing
  const hasEle = pts.some(p => p.ele !== null);
  if (hasEle){
    let last = null;
    for (const p of pts) if (p.ele===null) p.ele = last; else last = p.ele;
    for (let i=pts.length-1;i>=0;i--) if (pts[i].ele===null) pts[i].ele = pts[i+1] ? pts[i+1].ele : 0;
    const sm = pts.map((p,i)=>{
      let s=0,n=0;
      for(let k=Math.max(0,i-3);k<=Math.min(pts.length-1,i+3);k++){ s+=pts[k].ele; n++; }
      return s/n;
    });
    pts.forEach((p,i)=>p.ele = sm[i]);
  } else pts.forEach(p=>p.ele = 0);

  // 4. constant-step resampling (basis of the animation)
  const nSeg  = clamp(Math.round(total/6), 400, 8000);      // 50 m a point for 400 km: bends are not cut
  const step  = total/nSeg;
  const cut = n => {
    const S = new Array(n+1); let j = 0;
    for (let i=0;i<=n;i++){
      const d = Math.min(i*(total/n), total);
      while (j < pts.length-2 && pts[j+1].d < d) j++;
      const a=pts[j], b=pts[j+1]||pts[j];
      const f = b.d>a.d ? (d-a.d)/(b.d-a.d) : 0;
      S[i] = { lon: lerp(a.lon,b.lon,f), lat: lerp(a.lat,b.lat,f), ele: lerp(a.ele,b.ele,f), d };
    }
    return S;
  };
  const S = cut(nSeg);
  // photos and places hold on to these points, always the same ones: a finer
  // track must not change the order of photos taken almost at the same spot
  const hooks = nSeg > 4000 ? cut(4000) : S;

  // 5. cumulative elevation gain (2 m threshold to filter GPS noise)
  const gainAt = new Float64Array(S.length);
  let gain=0, ref=S[0].ele;
  for (let i=0;i<S.length;i++){
    const e=S[i].ele;
    if (e > ref+2){ gain += e-ref; ref = e; } else if (e < ref) ref = e;
    gainAt[i]=gain;
  }
  // max altitude reached up to each point
  const maxAt = new Float64Array(S.length);
  for (let i=0, m=-Infinity; i<S.length; i++){ m = Math.max(m, S[i].ele); maxAt[i] = m; }

  // 6. bounds + min/max altitude
  let minLon=180,maxLon=-180,minLat=90,maxLat=-90,minEle=1e9,maxEle=-1e9;
  for (const s of S){
    minLon=Math.min(minLon,s.lon); maxLon=Math.max(maxLon,s.lon);
    minLat=Math.min(minLat,s.lat); maxLat=Math.max(maxLat,s.lat);
    minEle=Math.min(minEle,s.ele); maxEle=Math.max(maxEle,s.ele);
  }

  // 7. GPX time
  const times = pts.filter(p=>p.t!==null);
  const timed = times.length > pts.length*0.8 && times.length>2 &&
                times[times.length-1].t > times[0].t;

  const tk = {
    pts, samples:S, hooks, step, total, gain, gainAt, maxAt, hasEle,
    timedPts: timed ? times : null,
    minEle, maxEle, timed,
    t0: timed ? times[0].t : null,
    t1: timed ? times[times.length-1].t : null,
    bounds: [[minLon,minLat],[maxLon,maxLat]],
    coords: S.map(s=>[s.lon,s.lat])
  };
  computeHeadings(tk);
  return tk;
}

/* smoothed heading: look-ahead aim + sliding vector average */
function computeHeadings(tk){
  const S = tk.samples, n = S.length, step = tk.step;
  const ahead  = Math.max(1, Math.round((+$('#ahead').value)/step));
  const window = Math.max(1, Math.round((+$('#smooth').value)/step));
  const hx = new Float64Array(n), hy = new Float64Array(n);
  for (let i=0;i<n;i++){
    const a = S[i], b = S[Math.min(n-1, i+ahead)];
    const c = (a===b) ? S[Math.max(0,i-ahead)] : null;
    const br = c ? bearingDeg(c, a) : bearingDeg(a, b);
    hx[i]=Math.cos(br*D2R); hy[i]=Math.sin(br*D2R);
  }
  // sliding average via prefix sums
  const px=new Float64Array(n+1), py=new Float64Array(n+1);
  for (let i=0;i<n;i++){ px[i+1]=px[i]+hx[i]; py[i+1]=py[i]+hy[i]; }
  for (let i=0;i<n;i++){
    const a=Math.max(0,i-window), b=Math.min(n,i+window+1), k=b-a;
    S[i].hx=(px[b]-px[a])/k; S[i].hy=(py[b]-py[a])/k;
    const m=Math.hypot(S[i].hx,S[i].hy)||1;
    S[i].hx/=m; S[i].hy/=m;
    S[i].heading = (Math.atan2(S[i].hy,S[i].hx)*R2D+360)%360;
  }
}

/* interpolated state at a given distance */
function stateAt(tk, d){
  d = clamp(d, 0, tk.total);
  const S=tk.samples, i=clamp(Math.floor(d/tk.step), 0, S.length-2);
  const f=(d - S[i].d)/tk.step, a=S[i], b=S[i+1];
  const hx=lerp(a.hx,b.hx,f), hy=lerp(a.hy,b.hy,f);
  return {
    lon: lerp(a.lon,b.lon,f), lat: lerp(a.lat,b.lat,f), ele: lerp(a.ele,b.ele,f),
    heading: (Math.atan2(hy,hx)*R2D+360)%360, d, i
  };
}
/* instantaneous speed (m/s) from GPX times */
function speedAt(tk, d){
  if (!tk.timed) return null;
  const w = 60; // 60 m window
  const t1 = timeAtDist(tk, Math.min(tk.total, d+w)), t0 = timeAtDist(tk, Math.max(0, d-w));
  const dt = (t1-t0)/1000, dd = Math.min(tk.total,d+w) - Math.max(0,d-w);
  return dt>0 ? dd/dt : 0;
}
function timeAtDist(tk, d){
  const P=tk.pts; let lo=0, hi=P.length-1;
  while (lo<hi-1){ const m=(lo+hi)>>1; if (P[m].d<=d) lo=m; else hi=m; }
  const a=P[lo], b=P[hi];
  if (a.t===null||b.t===null) return tk.t0;
  const f = b.d>a.d ? (d-a.d)/(b.d-a.d) : 0;
  return lerp(a.t,b.t,f);
}
function distAtTime(tk, t){
  const P=tk.timedPts || tk.pts; let lo=0, hi=P.length-1;
  if (t<=P[0].t) return P[0].d; if (t>=P[hi].t) return P[hi].d;
  while (lo<hi-1){ const m=(lo+hi)>>1; if (P[m].t<=t) lo=m; else hi=m; }
  const a=P[lo], b=P[hi], f=b.t>a.t?(t-a.t)/(b.t-a.t):0;
  return lerp(a.d,b.d,f);
}
