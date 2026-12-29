"use strict";
/* ==========================================================================
   GPX Cinematic — animation engine
   Rendering: MapLibre GL (1920x1080) composited into a 2D canvas with the HUD.
   The composite canvas serves both as the preview and the video export source.
   ========================================================================== */

const W = 1920, H = 1080;
const $  = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (v,a,b) => v<a?a:v>b?b:v;
const lerp  = (a,b,t) => a + (b-a)*t;
const easeInOut = t => t<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
const easeOutCubic = t => 1-Math.pow(1-t,3);
const R_EARTH = 6371008.8;
const D2R = Math.PI/180, R2D = 180/Math.PI;

/* The app comes in several files: what the map calls may stand in one not there yet. */
let pageRead = false;
document.addEventListener('DOMContentLoaded', () => { pageRead = true; });
const oncePageRead = f => (...a) => pageRead ? f(...a) : document.addEventListener('DOMContentLoaded', () => f(...a), { once:true });

function haversine(a, b){
  const dLat=(b.lat-a.lat)*D2R, dLon=(b.lon-a.lon)*D2R;
  const la1=a.lat*D2R, la2=b.lat*D2R;
  const x = Math.sin(dLat/2)**2 + Math.cos(la1)*Math.cos(la2)*Math.sin(dLon/2)**2;
  return 2*R_EARTH*Math.asin(Math.min(1,Math.sqrt(x)));
}
function bearingDeg(a, b){
  const la1=a.lat*D2R, la2=b.lat*D2R, dLon=(b.lon-a.lon)*D2R;
  const y = Math.sin(dLon)*Math.cos(la2);
  const x = Math.cos(la1)*Math.sin(la2) - Math.sin(la1)*Math.cos(la2)*Math.cos(dLon);
  return (Math.atan2(y,x)*R2D + 360) % 360;
}
function lerpAngle(a, b, t){
  let d = ((b-a+540)%360)-180;
  return (a + d*t + 360)%360;
}
