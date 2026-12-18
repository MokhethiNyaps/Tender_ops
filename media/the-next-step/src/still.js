'use strict';
/* Still renderer for blocking out the set: node src/still.js <x> <y> <zoom> <out.png> */
const { createCanvas } = require('@napi-rs/canvas');
const fs = require('fs');
const { W, H } = require('./camera');
const Hall = require('./hall');

const args = process.argv.slice(2);
const cam = { x: parseFloat(args[0] || '300'), y: parseFloat(args[1] || '-620'), zoom: parseFloat(args[2] || '0.68'), rot: 0 };
const out = args[3] || '/tmp/still.png';

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

const far = Hall.makeLayer(-3000, -4000, 3200, 1400, 0.5, Hall.paintFar);
const win = Hall.makeLayer(-3000, -4000, 3200, 1400, 0.6, Hall.paintWindow);
const mid = Hall.makeLayer(-2400, -3600, 2800, 1200, 0.6, Hall.paintMid);

function drawAt(p, fn) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x * p, -cam.y * p);
  fn();
  ctx.restore();
}

ctx.fillStyle = '#03050a';
ctx.fillRect(0, 0, W, H);
drawAt(0.88, () => Hall.drawLayer(ctx, far));
drawAt(0.92, () => Hall.drawLayer(ctx, win));
drawAt(0.95, () => Hall.drawLayer(ctx, mid));
drawAt(1, () => {
  Hall.drawStairs(ctx, { t: 0 });
});
drawAt(1, () => {
  Hall.drawLanternLight(ctx, { x: Hall.GEO.stoneLanternX, y: -342, intensity: 0.8, flicker: 1 });
});

fs.writeFileSync(out, canvas.toBuffer('image/png'));
console.log('wrote', out);
