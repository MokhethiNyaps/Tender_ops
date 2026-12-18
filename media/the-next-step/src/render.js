'use strict';
/* Frame renderer.
 *
 *   node src/render.js --stills 0,3,6.5,10      -> out/still_<t>.png
 *   node src/render.js --video out/video.mp4    -> full 25 s H.264 render
 */
const { createCanvas } = require('@napi-rs/canvas');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { W, H } = require('./camera');
const U = require('./util');
const T = require('./textures');
const Hall = require('./hall');
const Ch = require('./character');
const TL = require('./timeline');

const FPS = 30;
const DURATION = TL.DURATION;
const TOTAL = Math.round(FPS * DURATION);
const OUT_DIR = path.join(__dirname, '..', 'out');

/* ---------------------------------------------------------------- */
/* Layers (built once)                                               */
/* ---------------------------------------------------------------- */
let layers = null;
function getLayers() {
  if (layers) return layers;
  layers = {
    far: Hall.makeLayer(-3200, -3600, 3000, 1100, 0.5, Hall.paintFar),
    win: Hall.makeLayer(-2200, -2600, 1400, 700, 0.62, Hall.paintWindow),
    mid: Hall.makeLayer(-2400, -3200, 2600, 1000, 0.55, Hall.paintMid),
  };
  return layers;
}

function withCamera(ctx, cam, p, fn) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  if (cam.rot) ctx.rotate(cam.rot);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x * p, -cam.y * p);
  fn();
  ctx.restore();
}

/* ---------------------------------------------------------------- */
/* Dust motes                                                       */
/* ---------------------------------------------------------------- */
function makeMotes(n, seed) {
  const rng = U.makeRng(seed);
  const arr = [];
  for (let i = 0; i < n; i++) {
    arr.push({
      x: U.rrange(rng, -900, 1200),
      y: U.rrange(rng, -1500, 200),
      r: U.rrange(rng, 1.1, 3.4),
      sp: U.rrange(rng, 4, 16),
      ph: rng() * U.TAU,
      dr: U.rrange(rng, -14, 14),
    });
  }
  return arr;
}
const MOTES = makeMotes(90, 4004);

function drawMotes(ctx, t, cam, light) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const m of MOTES) {
    const y = m.y - ((t * m.sp) % 1700);
    const x = m.x + Math.sin(t * 0.6 + m.ph) * 18;
    const d = Math.hypot(x - light.x, y - light.y);
    const near = clamp01(1 - d / 620);
    const moon = clamp01(1 - Math.hypot(x + 210, y + 1000) / 900) * 0.5;
    const a = (near * 0.5 + moon * 0.25) * (0.5 + 0.5 * Math.sin(t * 2.2 + m.ph));
    if (a <= 0.01) continue;
    ctx.fillStyle = `rgba(${near > moon ? '255,214,150' : '200,222,255'},${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* ---------------------------------------------------------------- */
/* Foreground framing, grade, grain, title                          */
/* ---------------------------------------------------------------- */
function drawForeground(ctx, t, cam) {
  // near stone parapet: soft, dark, out of focus, tipped by a sliver of rim light
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(cam.rot);
  const top = H * 0.835;
  const g = ctx.createLinearGradient(0, top - 40, 0, H);
  g.addColorStop(0, 'rgba(6,8,12,0)');
  g.addColorStop(0.35, 'rgba(7,9,14,0.55)');
  g.addColorStop(0.7, 'rgba(6,8,12,0.82)');
  g.addColorStop(1, 'rgba(3,4,7,0.95)');
  ctx.fillStyle = g;
  ctx.fillRect(-W, top - 40, W * 2, H - top + 80);
  // soft edge line
  const rim = ctx.createLinearGradient(0, top - 12, 0, top + 26);
  rim.addColorStop(0, 'rgba(150,180,225,0)');
  rim.addColorStop(0.45, 'rgba(150,180,225,0.09)');
  rim.addColorStop(1, 'rgba(150,180,225,0)');
  ctx.fillStyle = rim;
  ctx.fillRect(-W, top - 12, W * 2, 38);
  ctx.restore();

  // a few leaves drifting through the near plane
  const rng = U.makeRng(77);
  for (let i = 0; i < 4; i++) {
    const sp = 22 + i * 8;
    const px = ((i * 337 + t * sp) % (W + 420)) - 210;
    const py = H * 0.815 + Math.sin(t * 0.7 + i * 2.1) * 40 + i * 30;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(t * 0.7 + i * 1.7);
    ctx.globalAlpha = 0.5;
    T.leafPath(ctx, 18 + i * 6, rng);
    ctx.fillStyle = 'rgba(104,20,26,0.92)';
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

let bloomA = null;
let bloomB = null;
function drawBloom(ctx, canvas, amount = 0.17) {
  if (!bloomA) {
    bloomA = createCanvas(W / 4, H / 4);
    bloomB = createCanvas(W / 4, H / 4);
  }
  const a = bloomA.getContext('2d');
  const b = bloomB.getContext('2d');
  a.clearRect(0, 0, W / 4, H / 4);
  a.drawImage(canvas, 0, 0, W / 4, H / 4);
  b.clearRect(0, 0, W / 4, H / 4);
  b.filter = 'blur(4px)';
  b.drawImage(bloomA, 0, 0);
  b.filter = 'none';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = amount;
  ctx.drawImage(bloomB, 0, 0, W, H);
  ctx.restore();
}

function drawVignette(ctx) {
  const g = ctx.createRadialGradient(W * 0.5, H * 0.46, H * 0.18, W * 0.5, H * 0.5, H * 0.78);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0.56)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawGrade(ctx, t) {
  // cool shadows / warm highlights, then a slow fade in from black
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(30,70,130,0.30)');
  g.addColorStop(0.5, 'rgba(20,40,70,0.10)');
  g.addColorStop(1, 'rgba(90,50,20,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  const fade = Math.min(1, t / 0.85) * Math.min(1, (DURATION - t) / 0.32);
  if (fade < 1) {
    ctx.fillStyle = `rgba(0,0,0,${(1 - fade).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
}

let grainPattern = null;
function drawGrain(ctx, frame) {
  if (!grainPattern) grainPattern = ctx.createPattern(T.grain(), 'repeat');
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.globalCompositeOperation = 'overlay';
  const ox = (frame * 37) % 256;
  const oy = (frame * 53) % 256;
  ctx.translate(-ox, -oy);
  ctx.fillStyle = grainPattern;
  ctx.fillRect(0, 0, W + 256, H + 256);
  ctx.restore();
}

function drawTitle(ctx, alpha) {
  if (alpha <= 0.002) return;
  const text = 'One step. Then another.';
  ctx.save();
  ctx.globalAlpha = alpha;
  // soft scrim so the line reads over stone
  const g = ctx.createLinearGradient(0, H * 0.66, 0, H * 0.95);
  g.addColorStop(0, 'rgba(3,5,9,0)');
  g.addColorStop(0.45, 'rgba(3,5,9,0.42)');
  g.addColorStop(1, 'rgba(3,5,9,0.66)');
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.66, W, H * 0.3);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '57px "DejaVu Serif"';
  ctx.letterSpacing = '5px';
  const y = H * 0.795;
  const rise = (1 - U.smoothstep(0, 1, alpha)) * 16;
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 26;
  ctx.fillStyle = 'rgba(255,241,222,0.97)';
  ctx.fillText(text, W / 2, y + rise);
  ctx.shadowBlur = 0;
  // warm glow behind the line
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createLinearGradient(0, y - 70, 0, y + 70);
  glow.addColorStop(0, 'rgba(255,180,110,0)');
  glow.addColorStop(0.5, `rgba(255,170,100,${0.10 * alpha})`);
  glow.addColorStop(1, 'rgba(255,180,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, y - 70, W, 140);
  ctx.restore();
}

/* ---------------------------------------------------------------- */
/* One frame                                                        */
/* ---------------------------------------------------------------- */
function renderFrame(ctx, canvas, t, sim, frameIndex) {
  const cam = TL.cameraAt(t);
  const pose = TL.poseAt(t);
  const light = TL.lanternLightAt(t, sim);
  const L = getLayers();

  ctx.save();
  ctx.fillStyle = '#04060a';
  ctx.fillRect(0, 0, W, H);

  // deep background
  withCamera(ctx, cam, 0.88, () => Hall.drawLayer(ctx, L.far));
  withCamera(ctx, cam, 0.92, () => Hall.drawLayer(ctx, L.win));
  withCamera(ctx, cam, 0.95, () => Hall.drawLayer(ctx, L.mid));

  // the set
  withCamera(ctx, cam, 1, () => {
    Hall.drawStairs(ctx, { t });
    // pooled light: the moving lantern, plus the first-step pool
    Hall.drawLanternLight(ctx, light);
    const pool = TL.stepPool(t);
    if (pool.alpha > 0.003) Hall.drawStepPool(ctx, pool.x + 26, pool.y + 4, 150, 34, pool.alpha);
    drawMotes(ctx, t, cam, light);
  });

  // character
  withCamera(ctx, cam, 1, () => {
    Ch.draw(ctx, { pose, light: { x: light.x, y: light.y, r: 420 } }, sim);
  });

  // foreground
  drawForeground(ctx, t, cam);

  // grade / bloom / grain / title
  drawBloom(ctx, canvas);
  drawVignette(ctx);
  drawGrade(ctx, t);
  drawTitle(ctx, TL.textAlpha(t));
  drawGrain(ctx, frameIndex);
  ctx.restore();
}

/* ---------------------------------------------------------------- */
/* Drivers                                                          */
/* ---------------------------------------------------------------- */
function makeSim() {
  return new Ch.CharacterSim();
}

function stepSim(sim, t, dt) {
  const pose = TL.poseAt(t);
  const chest = { x: pose.hip.x, y: pose.hip.y - 90 };
  sim.step(dt, {
    hip: pose.hip,
    chest,
    facing: 1,
    wind: 30 + 70 * U.smoothstep(9, 15, t),
    handNear: pose.handNear,
  });
}

async function renderStills(times) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  // simulate from 0 so secondary motion is settled at each requested time
  let sim = makeSim();
  let ct = 0;
  const dt = 1 / FPS;
  for (const target of times) {
    while (ct < target - 1e-6) {
      stepSim(sim, ct, dt);
      ct += dt;
    }
    renderFrame(ctx, canvas, target, sim, Math.round(target * FPS));
    const file = path.join(OUT_DIR, `still_${target.toFixed(2)}.png`);
    fs.writeFileSync(file, canvas.toBuffer('image/png'));
    console.log('wrote', file);
  }
}

async function renderVideo(outFile, from = 0, to = TOTAL) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (!fs.existsSync(path.dirname(outFile))) fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
  const ff = spawn(ffmpegPath, [
    '-y',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgba',
    '-s', `${W}x${H}`,
    '-r', String(FPS),
    '-i', '-',
    '-an',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '17',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outFile,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  ff.stderr.on('data', (d) => { err += d.toString(); if (err.length > 8000) err = err.slice(-8000); });

  const sim = makeSim();
  const dt = 1 / FPS;
  const start = Date.now();
  for (let i = from; i < to; i++) {
    const t = i / FPS;
    stepSim(sim, t, dt);
    renderFrame(ctx, canvas, t, sim, i);
    const buf = canvas.data();
    const ok = ff.stdin.write(Buffer.from(buf));
    if (!ok) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 75 === 0) {
      const el = (Date.now() - start) / 1000;
      console.log(`frame ${i}/${to}  ${(el / Math.max(1, i - from + 1) * 1000).toFixed(0)} ms/frame`);
    }
  }
  ff.stdin.end();
  await new Promise((resolve, reject) => {
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error('ffmpeg failed: ' + code + '\n' + err));
    });
  });
  console.log('wrote', outFile);
}

const args = process.argv.slice(2);
if (args[0] === '--stills') {
  renderStills(args[1].split(',').map(Number)).catch((e) => { console.error(e); process.exit(1); });
} else if (args[0] === '--video') {
  renderVideo(args[1]).catch((e) => { console.error(e); process.exit(1); });
} else {
  console.log('usage: node src/render.js --stills 0,5,10 | --video out/video.mp4');
}
