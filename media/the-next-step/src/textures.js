'use strict';
/* Procedural texture tiles + reusable drawing primitives (stone, glow, leaves). */
const { createCanvas } = require('@napi-rs/canvas');
const { makeRng, rrange, rgba, clamp } = require('./util');

let grainTile = null;
let fibreTile = null;

/* Fine monochrome grain, tiled with 'overlay'/'soft-light' to give surfaces tooth. */
function grain() {
  if (grainTile) return grainTile;
  const s = 256;
  const c = createCanvas(s, s);
  const x = c.getContext('2d');
  const img = x.createImageData(s, s);
  const rng = makeRng(9182);
  for (let i = 0; i < s * s; i++) {
    const v = rng();
    // mostly transparent, occasional dark and light specks
    const a = Math.pow(rng(), 3.1) * 150;
    const tone = v < 0.5 ? 0 : 255;
    img.data[i * 4] = tone;
    img.data[i * 4 + 1] = tone;
    img.data[i * 4 + 2] = tone;
    img.data[i * 4 + 3] = a;
  }
  x.putImageData(img, 0, 0);
  grainTile = c;
  return c;
}

/* Soft fibrous tile for cloth / scarf. */
function fibre() {
  if (fibreTile) return fibreTile;
  const s = 128;
  const c = createCanvas(s, s);
  const x = c.getContext('2d');
  const rng = makeRng(4411);
  x.clearRect(0, 0, s, s);
  for (let i = 0; i < 320; i++) {
    const px = rng() * s;
    const py = rng() * s;
    const len = rrange(rng, 4, 16);
    const ang = rng() * Math.PI * 2;
    x.strokeStyle = rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
    x.lineWidth = rrange(rng, 0.6, 1.6);
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(
      px + Math.cos(ang) * len * 0.5 + rrange(rng, -2, 2),
      py + Math.sin(ang) * len * 0.5 + rrange(rng, -2, 2),
      px + Math.cos(ang) * len,
      py + Math.sin(ang) * len
    );
    x.stroke();
  }
  fibreTile = c;
  return c;
}

/* Radial glow. Mode 'screen'/'lighter' chosen by caller. */
function radialGlow(ctx, x, y, r, stops) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/* Soft elliptical pool of light with an irregular, painterly edge. */
function lightPool(ctx, x, y, rx, ry, rotation, colorA, colorB = 'rgba(0,0,0,0)', seed = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation || 0);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, colorA);
  g.addColorStop(0.45, colorA.replace(/rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)/, (m, r, gg, b, a) => `rgba(${r},${gg},${b},${parseFloat(a) * 0.55})`));
  g.addColorStop(1, colorB);
  ctx.fillStyle = g;
  ctx.beginPath();
  const rng = makeRng(seed);
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wobble = 1 + 0.045 * Math.sin(a * 3 + seed) + 0.03 * Math.sin(a * 7 + seed * 2.3) + rrange(rng, -0.01, 0.01);
    const px = Math.cos(a) * rx * wobble;
    const py = Math.sin(a) * rx * wobble;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/* Vertical shaft of moonlight through an arch: soft edged, additive. */
function shaft(ctx, x0, y0, x1, y1, width, color, seed = 1) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * width * 0.5;
  const ny = (dx / len) * width * 0.5;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, color);
  g.addColorStop(0.55, color.replace(/rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)/, (m, r, gg, b, a) => `rgba(${r},${gg},${b},${parseFloat(a) * 0.45})`));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x0 + nx, y0 + ny);
  ctx.lineTo(x1 + nx * 2.4, y1 + ny * 2.4);
  ctx.lineTo(x1 - nx * 2.4, y1 - ny * 2.4);
  ctx.lineTo(x0 - nx, y0 - ny);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/* Irregular stone block. Returns nothing; draws fill + edge shading. */
function stoneBlock(ctx, x, y, w, h, rng, opt = {}) {
  const base = opt.base || [58, 66, 78];
  const jitter = opt.jitter ?? 8;
  const r = base[0] + rrange(rng, -jitter, jitter);
  const g = base[1] + rrange(rng, -jitter, jitter);
  const b = base[2] + rrange(rng, -jitter, jitter);
  const lip = rrange(rng, 0.4, 1.6);
  const grad = ctx.createLinearGradient(x, y, x + w * 0.2, y + h);
  grad.addColorStop(0, rgba(r + 8, g + 8, b + 10, opt.alpha ?? 1));
  grad.addColorStop(0.6, rgba(r, g, b, opt.alpha ?? 1));
  grad.addColorStop(1, rgba(r - 10, g - 10, b - 10, opt.alpha ?? 1));
  ctx.fillStyle = grad;
  const pad = 1.1;
  const rr = Math.min(4, h * 0.18);
  roundRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, rr);
  ctx.fill();
  // top lip catches ambient light, bottom sits in shadow
  ctx.strokeStyle = rgba(255, 255, 255, 0.055);
  ctx.lineWidth = lip;
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 1.6);
  ctx.lineTo(x + w - 2, y + 1.6);
  ctx.stroke();
  ctx.strokeStyle = rgba(0, 0, 0, 0.22);
  ctx.beginPath();
  ctx.moveTo(x + 2, y + h - 1.2);
  ctx.lineTo(x + w - 2, y + h - 1.2);
  ctx.stroke();
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/* Masonry field: staggered courses with occasional missing joints. */
function masonry(ctx, x, y, w, h, seed, opt = {}) {
  const rng = makeRng(seed);
  const courseH = opt.courseH || 64;
  const rows = Math.max(1, Math.round(h / courseH));
  const ch = h / rows;
  ctx.save();
  for (let row = 0; row < rows; row++) {
    const offset = (row % 2) * 0.5;
    const cols = Math.max(1, Math.round(w / (opt.blockW || 150)));
    const bw = w / cols;
    for (let col = -1; col <= cols; col++) {
      const bx = x + (col + offset) * bw;
      const by = y + row * ch;
      const jw = bw * rrange(rng, 0.86, 1.0);
      stoneBlock(ctx, bx, by, jw, ch, rng, opt);
      // chipped corners on some blocks
      if (rng() > 0.86) {
        ctx.fillStyle = rgba(0, 0, 0, 0.18);
        ctx.beginPath();
        ctx.moveTo(bx + jw, by + ch * 0.62);
        ctx.lineTo(bx + jw, by + ch);
        ctx.lineTo(bx + jw - ch * 0.4, by + ch);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/* Gothic pointed arch outline path (equilateral arch). */
function archPath(ctx, cx, baseY, w, h, pointiness = 0.72) {
  const half = w / 2;
  const springY = baseY - h * pointiness;
  ctx.beginPath();
  ctx.moveTo(cx - half, baseY);
  ctx.lineTo(cx - half, springY);
  ctx.quadraticCurveTo(cx - half, baseY - h * 1.02, cx, baseY - h);
  ctx.quadraticCurveTo(cx + half, baseY - h * 1.02, cx + half, springY);
  ctx.lineTo(cx + half, baseY);
  ctx.closePath();
}

/* A maple-ish leaf, drawn in local space with unit radius ~1. */
function leafPath(ctx, r, rng) {
  const lobes = 5;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.95);
  for (let i = 0; i < lobes; i++) {
    const a = -Math.PI / 2 + (i - (lobes - 1) / 2) * 0.52;
    const len = r * (1 + (i === Math.floor(lobes / 2) ? 0.06 : 0)) * rrange(rng, 0.86, 1.02);
    const tx = Math.cos(a) * len;
    const ty = Math.sin(a) * len + r * 0.28;
    ctx.quadraticCurveTo(tx * 0.42 + rng() * 3, ty * 0.5 + r * 0.36, tx, ty);
    const a2 = a + 0.26;
    ctx.quadraticCurveTo(tx * 0.72 - 3, ty * 0.72 + r * 0.4, Math.cos(a2) * len * 0.42, Math.sin(a2) * len * 0.42 + r * 0.5);
  }
  ctx.closePath();
}

module.exports = {
  grain,
  fibre,
  radialGlow,
  lightPool,
  shaft,
  stoneBlock,
  masonry,
  roundRect,
  archPath,
  leafPath,
};
