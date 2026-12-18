'use strict';
/* Camera rig: a keyframed, damped camera with a whisper of handheld drift. */
const U = require('./util');
const { sampleSpline, smoothstep, noise1, lerp } = U;

const W = 1080;
const H = 1920;

/* Camera keyframes: [time, x, y, zoom]. Sampled with a Catmull-Rom spline so
 * moves ease through their keys instead of cornering. */
function cameraTrack(keys) {
  return function at(t) {
    const p = sampleSpline(keys, t);
    // handheld: tiny, low-frequency float so nothing feels locked-off
    const hx = noise1(t * 0.45, 1) * 3.2 + noise1(t * 1.7, 3) * 1.1;
    const hy = noise1(t * 0.38, 2) * 3.6 + noise1(t * 1.5, 4) * 1.2;
    return { x: p[0] + hx, y: p[1] + hy, zoom: p[2], rot: p[3] || 0 };
  };
}

/* Apply camera transform for a given parallax factor. */
function applyCamera(ctx, cam, p = 1, roll = 1) {
  ctx.translate(W / 2, H / 2);
  if (cam.rot && roll) ctx.rotate(cam.rot * roll);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x * p, -cam.y * p);
}

function worldToScreen(cam, x, y, p = 1) {
  const sx = (x * p - cam.x * p) * cam.zoom + W / 2;
  const sy = (y * p - cam.y * p) * cam.zoom + H / 2;
  return { x: sx, y: sy };
}

module.exports = { W, H, cameraTrack, applyCamera, worldToScreen };
