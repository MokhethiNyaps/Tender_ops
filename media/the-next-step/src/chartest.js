'use strict';
const { createCanvas } = require('@napi-rs/canvas');
const fs = require('fs');
const Ch = require('./character');

const W = 1080, H = 1920;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
// mid-tone stone backdrop
const bg = ctx.createLinearGradient(0, 0, 0, H);
bg.addColorStop(0, '#3a4351');
bg.addColorStop(1, '#1d232c');
ctx.fillStyle = bg;
ctx.fillRect(0, 0, W, H);

const base = {
  hip: { x: 0, y: -150 }, lean: 0.05, chestPush: 0, neckPush: 0,
  headTilt: -0.02, headShiftX: 0, headShiftY: 0, facing: 1,
  footNear: { x: 30, y: 0, angle: 0 }, footFar: { x: -36, y: 0, angle: 0 },
  handNear: { x: 54, y: -24 }, handFar: { x: -40, y: -30 },
  faceTurn: 0.15, faceY: 0, eyeOpen: 1, eyeLookX: 0.15, eyeLookY: 0.1,
  browAngle: 0.05, browLift: 0, mouth: 0.15, mouthOpen: 0, mouthW: 1,
  squash: 1, groundY: 0, scarfSway: 0, lanternScale: 1, lanternFlicker: 1,
};

function drawAt(cx, cy, zoom, patch, lightOffset = { x: 90, y: -30 }) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(zoom, zoom);
  const pose = { ...base, ...patch };
  Ch.draw(ctx, { pose, light: { x: lightOffset.x, y: lightOffset.y, r: 480 } }, null);
  ctx.restore();
}

drawAt(540, 560, 1.15, {});
drawAt(330, 1300, 1.15, { lean: -0.12, headTilt: 0.26, mouth: -0.55, browAngle: 0.34, eyeLookY: -0.5, eyeOpen: 1.05, handNear: { x: 48, y: -12 }, handFar: { x: -44, y: -22 } });
drawAt(760, 1300, 1.15, { lean: 0.2, headTilt: -0.2, mouth: 0.8, browAngle: -0.18, eyeOpen: 0.8, handNear: { x: 50, y: -34 } });

fs.writeFileSync('/tmp/chartest.png', canvas.toBuffer('image/png'));
console.log('ok');
