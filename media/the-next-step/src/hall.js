'use strict';
/* The stone hall: parallax background, the staircase, and the warm doorway.
 * Painted procedurally so it stays sharp at every camera zoom.
 *
 * Value hierarchy (dark -> bright): far wall < stair mass < risers < treads <
 * character < doorway/lantern. Everything is authored around that so the
 * silhouette always reads. */
const { createCanvas } = require('@napi-rs/canvas');
const U = require('./util');
const T = require('./textures');
const { clamp, lerp, smoothstep, makeRng, rrange, rgba, noise1 } = U;

/* ------------------------------------------------------------------ */
/* Set geometry (world units, y grows downward, floor at y = 0)         */
/* ------------------------------------------------------------------ */
const GEO = {
  run: 62,
  rise: 40,
  steps: 12,
  groundX: 0,
  landingX0: 12 * 62,
  landingX1: 1290,
  landingY: -12 * 40,
  doorX: 972,
  doorW: 300,
  doorH: 470,
  stoneLanternX: -336,
};

const stepTopY = (k) => -(k + 1) * GEO.rise;
const stepX0 = (k) => k * GEO.run;
const stepX1 = (k) => (k + 1) * GEO.run;

/* ------------------------------------------------------------------ */
/* Layers                                                              */
/* ------------------------------------------------------------------ */
function makeLayer(x0, y0, x1, y1, scale, paint) {
  const canvas = createCanvas(Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale));
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-x0, -y0);
  paint(ctx, x0, y0, x1, y1);
  ctx.restore();
  return { canvas, x0, y0, x1, y1, scale };
}

function drawLayer(ctx, layer) {
  ctx.drawImage(layer.canvas, layer.x0, layer.y0, layer.x1 - layer.x0, layer.y1 - layer.y0);
}

/* ---------------- far wall: dark, low contrast, architectural ------ */
function paintFar(ctx, x0, y0, x1, y1) {
  const rng = makeRng(77123);
  const w = x1 - x0;
  const h = y1 - y0;

  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#060a10');
  g.addColorStop(0.35, '#0c131d');
  g.addColorStop(0.62, '#101822');
  g.addColorStop(0.85, '#080d14');
  g.addColorStop(1, '#040609');
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, w, h);

  // very quiet coursing, only just legible
  ctx.save();
  ctx.globalAlpha = 0.10;
  T.masonry(ctx, x0, y0, w, h, 4411, { base: [34, 41, 52], jitter: 2, courseH: 96, blockW: 230, alpha: 1 });
  ctx.restore();

  // tall niches along the wall
  const niches = [-1720, -1010, 1560, 2260];
  for (const nx of niches) {
    const aw = 430;
    const ah = 1500;
    const baseY = -60;
    ctx.save();
    T.archPath(ctx, nx, baseY, aw, ah, 0.8);
    const ng = ctx.createLinearGradient(0, baseY - ah, 0, baseY);
    ng.addColorStop(0, 'rgba(2,4,8,0.92)');
    ng.addColorStop(0.55, 'rgba(5,9,15,0.80)');
    ng.addColorStop(1, 'rgba(10,16,25,0.45)');
    ctx.fillStyle = ng;
    ctx.fill();
    // cold rim on the moon side, warm fleck on the other
    ctx.strokeStyle = 'rgba(120,155,205,0.16)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  // pilasters between the niches
  for (const px of [-1360, -290, 1210, 2000]) {
    const pw = 96;
    const cap = -40;
    const grad = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
    grad.addColorStop(0, 'rgba(6,9,14,0.55)');
    grad.addColorStop(0.4, 'rgba(32,40,52,0.55)');
    grad.addColorStop(0.78, 'rgba(18,24,33,0.55)');
    grad.addColorStop(1, 'rgba(5,8,12,0.6)');
    ctx.fillStyle = grad;
    ctx.fillRect(px - pw / 2, -2600, pw, 2600);
    ctx.fillStyle = 'rgba(120,150,195,0.10)';
    ctx.fillRect(px - pw / 2 + 10, -2600, 3, 2600);
    // capital
    ctx.fillStyle = 'rgba(46,56,70,0.5)';
    ctx.fillRect(px - pw / 2 - 16, -1420, pw + 32, 34);
    ctx.fillRect(px - pw / 2 - 16, cap - 40, pw + 32, 30);
  }

  // string courses
  for (const cy of [-1560, -760]) {
    ctx.fillStyle = 'rgba(70,82,98,0.22)';
    ctx.fillRect(x0, cy, w, 16);
    ctx.fillStyle = 'rgba(150,180,220,0.05)';
    ctx.fillRect(x0, cy, w, 2);
  }

  // deep haze to separate it from everything in front
  const haze = ctx.createLinearGradient(0, -2400, 0, 400);
  haze.addColorStop(0, 'rgba(40,68,110,0.30)');
  haze.addColorStop(0.45, 'rgba(34,56,92,0.16)');
  haze.addColorStop(1, 'rgba(10,16,26,0.05)');
  ctx.fillStyle = haze;
  ctx.fillRect(x0, y0, w, h);

  // warmth drifting from the top of the flight
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, 1000, -1000, 1700, [
    [0, 'rgba(255,168,92,0.17)'],
    [0.4, 'rgba(220,126,66,0.06)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  ctx.restore();
}

/* ---------------- the moonlit window ------------------------------- */
function paintWindow(ctx, x0, y0, x1, y1) {
  const rng = makeRng(2024);
  drawMoonWindow(ctx, -210, -1290, 700, 1060, rng);
}

function drawMoonWindow(ctx, cx, cy, w, h, rng) {
  const baseY = cy + h * 0.5;
  const topY = baseY - h;
  const half = w / 2;

  // outer stone surround
  ctx.save();
  T.archPath(ctx, cx, baseY, w + 150, h + 110, 0.78);
  const og = ctx.createLinearGradient(cx - half - 80, 0, cx + half + 80, 0);
  og.addColorStop(0, 'rgba(40,48,60,0.9)');
  og.addColorStop(0.5, 'rgba(54,62,74,0.92)');
  og.addColorStop(1, 'rgba(26,32,41,0.92)');
  ctx.fillStyle = og;
  ctx.fill();
  ctx.restore();

  // night inside
  ctx.save();
  T.archPath(ctx, cx, baseY, w, h, 0.78);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, topY, 0, baseY);
  sky.addColorStop(0, '#12233f');
  sky.addColorStop(0.3, '#22415f');
  sky.addColorStop(0.55, '#31577b');
  sky.addColorStop(0.78, '#2b4a6d');
  sky.addColorStop(1, '#14202f');
  ctx.fillStyle = sky;
  ctx.fillRect(cx - half, topY, w, h);

  for (let i = 0; i < 140; i++) {
    const sx = cx - half + rng() * w;
    const sy = topY + rng() * h * 0.72;
    ctx.fillStyle = `rgba(215,232,255,${0.12 + rng() * 0.5})`;
    ctx.beginPath();
    ctx.arc(sx, sy, rng() * 1.6 + 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // moon
  const mx = cx - w * 0.06;
  const my = topY + h * 0.285;
  const mr = w * 0.128;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, mx, my, mr * 6, [
    [0, 'rgba(175,205,255,0.34)'],
    [0.2, 'rgba(140,180,240,0.14)'],
    [1, 'rgba(70,110,180,0)'],
  ]);
  ctx.restore();
  const mg = ctx.createRadialGradient(mx - mr * 0.3, my - mr * 0.35, mr * 0.15, mx, my, mr);
  mg.addColorStop(0, '#ffffff');
  mg.addColorStop(0.55, '#eff5ff');
  mg.addColorStop(1, '#c9d9f2');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = `rgba(148,170,205,${0.08 + rng() * 0.09})`;
    ctx.beginPath();
    ctx.ellipse(mx + rrange(rng, -0.75, 0.75) * mr, my + rrange(rng, -0.75, 0.75) * mr, mr * rrange(rng, 0.1, 0.28), mr * rrange(rng, 0.08, 0.24), rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // cloud wisps over the moon
  for (let i = 0; i < 4; i++) {
    const cyy = my + rrange(rng, -mr * 0.4, mr * 2.2);
    const cg = ctx.createLinearGradient(cx - half, cyy, cx + half, cyy);
    cg.addColorStop(0, 'rgba(150,175,215,0)');
    cg.addColorStop(0.5, `rgba(176,200,235,${0.10 + rng() * 0.07})`);
    cg.addColorStop(1, 'rgba(150,175,215,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(mx + rrange(rng, -w * 0.45, w * 0.45), cyy, rrange(rng, w * 0.2, w * 0.5), rrange(rng, 9, 22), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // mountain ridges
  for (let layer = 2; layer >= 0; layer--) {
    const base = baseY + 10;
    const amp = 170 - layer * 45;
    const yTop = topY + h * (0.58 + layer * 0.055);
    ctx.fillStyle = `rgba(${20 + layer * 8},${34 + layer * 11},${54 + layer * 13},0.96)`;
    ctx.beginPath();
    ctx.moveTo(cx - half, base);
    ctx.lineTo(cx - half, yTop);
    let x = cx - half;
    let i = 0;
    while (x < cx + half) {
      const nx = x + w / 7;
      const yv = yTop - Math.abs(Math.sin(i * 1.9 + layer * 2.1)) * amp * 0.55 - rng() * amp * 0.18;
      ctx.quadraticCurveTo((x + nx) / 2, yv, nx, yTop + rrange(rng, -14, 14));
      x = nx;
      i++;
    }
    ctx.lineTo(cx + half, base);
    ctx.closePath();
    ctx.fill();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const hz = ctx.createLinearGradient(0, baseY - h * 0.4, 0, baseY);
  hz.addColorStop(0, 'rgba(120,160,220,0.15)');
  hz.addColorStop(1, 'rgba(60,90,150,0)');
  ctx.fillStyle = hz;
  ctx.fillRect(cx - half, baseY - h * 0.4, w, h * 0.4);
  ctx.restore();

  // branches with red leaves
  drawBranch(ctx, cx - half - 10, topY + 150, 300, -0.42, rng);
  drawBranch(ctx, cx + half + 10, topY + 320, 230, Math.PI + 0.42, rng);

  ctx.restore();

  // tracery
  ctx.save();
  T.archPath(ctx, cx, baseY, w, h, 0.78);
  ctx.clip();
  ctx.strokeStyle = 'rgba(24,30,40,0.92)';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(cx, topY + 130);
  ctx.lineTo(cx, baseY);
  ctx.stroke();
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(cx - half, topY + h * 0.56);
  ctx.lineTo(cx + half, topY + h * 0.56);
  ctx.stroke();
  ctx.restore();

  // frame
  ctx.save();
  T.archPath(ctx, cx, baseY, w, h, 0.78);
  ctx.lineWidth = 26;
  ctx.strokeStyle = 'rgba(62,70,82,0.95)';
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(175,198,230,0.22)';
  ctx.stroke();
  ctx.restore();

  // sill and the light leaving the window
  ctx.fillStyle = '#242b36';
  ctx.fillRect(cx - half - 70, baseY - 4, w + 140, 40);
  ctx.fillStyle = 'rgba(205,222,248,0.13)';
  ctx.fillRect(cx - half - 70, baseY - 4, w + 140, 4);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(cx - half - 70, baseY + 36, w + 140, 26);

  ctx.save();
  ctx.filter = 'blur(26px)';
  T.shaft(ctx, cx - 30, baseY, cx + 470, baseY + 1500, 470, 'rgba(150,190,255,0.075)', 3);
  T.shaft(ctx, cx + 170, baseY + 30, cx + 760, baseY + 1650, 280, 'rgba(140,180,250,0.045)', 5);
  ctx.filter = 'none';
  ctx.restore();
}

function drawBranch(ctx, x, y, len, ang, rng) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.strokeStyle = '#161a22';
  ctx.lineCap = 'round';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.42, -20, len, 6);
  ctx.stroke();
  ctx.lineWidth = 6.5;
  const tips = [];
  for (let i = 0; i < 8; i++) {
    const p = 0.16 + i * 0.105;
    const bx = len * p;
    const by = -20 * p * (1 - p) * 4 + 3 * p;
    const a = (i % 2 ? -1 : 1) * (0.55 + rng() * 0.55);
    const L = len * (0.14 + rng() * 0.13);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + Math.cos(a) * L * 0.5, by + Math.sin(a) * L * 0.6, bx + Math.cos(a) * L, by + Math.sin(a) * L * 0.9);
    ctx.stroke();
    tips.push({ x: bx + Math.cos(a) * L, y: by + Math.sin(a) * L * 0.9 });
  }
  for (const tp of tips) {
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(tp.x + rrange(rng, -14, 14), tp.y + rrange(rng, -14, 14));
      ctx.rotate(rng() * Math.PI * 2);
      const r = rrange(rng, 15, 27);
      T.leafPath(ctx, r, rng);
      const lg = ctx.createLinearGradient(-r, -r, r, r);
      lg.addColorStop(0, `rgba(${146 + rng() * 46},${32 + rng() * 22},${36 + rng() * 10},0.95)`);
      lg.addColorStop(1, 'rgba(88,16,24,0.95)');
      ctx.fillStyle = lg;
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

/* ---------------- mid layer: piers + banners ----------------------- */
function paintMid(ctx, x0, y0, x1, y1) {
  const rng = makeRng(5521);
  // one heavy pier far to the left, framing the window bay
  pier(ctx, -1560, 190, -3000, 900);
  // banners hanging deep in the hall
  for (let i = 0; i < 2; i++) {
    drawBanner(ctx, -1180 + i * 250, -2350, 118, 430, rng, 0.22);
  }
  // dressing on the wall behind the foot of the stairs
  const scallop = (x, y, w, h, seed) => {
    const r = makeRng(seed);
    ctx.save();
    T.archPath(ctx, x, y, w, h, 0.84);
    const g = ctx.createLinearGradient(0, y - h, 0, y);
    g.addColorStop(0, 'rgba(4,7,11,0.88)');
    g.addColorStop(1, 'rgba(22,29,39,0.35)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,175,215,0.11)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  };
  scallop(-620, -40, 300, 900, 91);
  drawBanner(ctx, -500, -980, 128, 470, makeRng(93), 0.5);
  // a bracket torch on the wall, warm and low
  ctx.save();
  ctx.fillStyle = '#1c1613';
  ctx.fillRect(-262, -566, 10, 96);
  ctx.beginPath();
  ctx.moveTo(-262, -566);
  ctx.lineTo(-206, -566);
  ctx.lineTo(-262, -520);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, -206, -556, 300, [
    [0, 'rgba(255,196,116,0.42)'],
    [0.35, 'rgba(255,148,58,0.12)'],
    [1, 'rgba(255,120,30,0)'],
  ]);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255,238,196,0.9)';
  ctx.beginPath();
  ctx.ellipse(-206, -556, 8, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function pier(ctx, px, pw, top, bottom) {
  const g = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
  g.addColorStop(0, 'rgba(10,14,20,0.55)');
  g.addColorStop(0.22, 'rgba(46,54,66,0.72)');
  g.addColorStop(0.55, 'rgba(30,37,47,0.72)');
  g.addColorStop(0.85, 'rgba(16,21,29,0.75)');
  g.addColorStop(1, 'rgba(6,9,13,0.8)');
  ctx.fillStyle = g;
  ctx.fillRect(px - pw / 2, top, pw, bottom - top);
  // cold rim light along the left edge (moon side)
  ctx.fillStyle = 'rgba(150,185,235,0.13)';
  ctx.fillRect(px - pw / 2 + 6, top, 4, bottom - top);
  // shaft rings
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = 'rgba(120,140,170,0.05)';
    ctx.fillRect(px - pw / 2 - 8, top + 500 + i * 460, pw + 16, 10);
  }
  // base moulding
  ctx.fillStyle = 'rgba(52,60,72,0.7)';
  ctx.fillRect(px - pw / 2 - 26, bottom - 170, pw + 52, 40);
}

function drawBanner(ctx, x, y, w, h, rng, alpha = 0.8) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#5e1119');
  g.addColorStop(0.45, '#8e1e26');
  g.addColorStop(1, '#45101a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w * 0.5, y + h - 26);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 3;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x + (w * i) / 4, y + 6);
    ctx.lineTo(x + (w * i) / 4, y + h - 10);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(222,172,88,0.78)';
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h * 0.26, w * 0.155, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(222,172,88,0.5)';
  ctx.fillRect(x + w * 0.35, y + h * 0.38, w * 0.3, h * 0.2);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Staircase + floor (live, so the lantern light can travel)           */
/* ------------------------------------------------------------------ */
function drawStairs(ctx, core) {
  drawFloor(ctx, core);
  drawStairMass(ctx, core);
  for (let k = 0; k < GEO.steps; k++) drawStepRiser(ctx, k, core);
  for (let k = 0; k < GEO.steps; k++) drawStepTread(ctx, k, core);
  drawFlightWash(ctx, core);
  drawLanding(ctx, core);
  drawLandingWall(ctx, core);
  drawStoneLantern(ctx, core);
  drawGroundDetail(ctx, core);
}

function drawFloor(ctx, core) {
  const x0 = -1900;
  const x1 = GEO.groundX + 6;
  const g = ctx.createLinearGradient(0, -10, 0, 460);
  g.addColorStop(0, '#232a35');
  g.addColorStop(0.18, '#1a2029');
  g.addColorStop(1, '#080b10');
  ctx.fillStyle = g;
  ctx.fillRect(x0, 0, x1 - x0, 620);

  const rng = makeRng(9931);
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    const d0 = Math.pow(r / rows, 1.85);
    const d1 = Math.pow((r + 1) / rows, 1.85);
    const ry = d0 * 560;
    const rh = (d1 - d0) * 560;
    const bw = lerp(390, 130, r / (rows - 1));
    ctx.globalAlpha = clamp(1 - d0 * 1.1, 0.15, 1);
    let x = x0 - ((r % 2) * bw) / 2;
    while (x < x1) {
      const jw = bw * rrange(rng, 0.82, 1.0);
      T.stoneBlock(ctx, x, ry, jw, rh, rng, { base: [38, 44, 54], jitter: 7, alpha: 0.9 });
      x += jw;
    }
  }
  ctx.globalAlpha = 1;

  // moonlight pooling across the flagstones
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const moon = ctx.createLinearGradient(-900, 0, 260, 0);
  moon.addColorStop(0, 'rgba(140,180,245,0.13)');
  moon.addColorStop(0.45, 'rgba(120,165,235,0.07)');
  moon.addColorStop(1, 'rgba(110,150,220,0)');
  ctx.fillStyle = moon;
  ctx.fillRect(-1900, 0, 2200, 420);
  ctx.restore();

  // joint lines get a little relief
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const wear = ctx.createLinearGradient(0, 0, 0, 300);
  wear.addColorStop(0, 'rgba(255,255,255,0.9)');
  wear.addColorStop(1, 'rgba(120,130,150,1)');
  ctx.fillStyle = wear;
  ctx.fillRect(-1900, 0, 2000, 300);
  ctx.restore();

  // ambient occlusion where the floor meets the stair mass
  const bg = ctx.createLinearGradient(0, -6, 0, 120);
  bg.addColorStop(0, 'rgba(0,0,0,0.72)');
  bg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(x0, 0, x1 - x0, 120);
}

function stairOutline(ctx) {
  ctx.beginPath();
  ctx.moveTo(GEO.groundX, 0);
  for (let k = 0; k < GEO.steps; k++) {
    ctx.lineTo(stepX0(k), stepTopY(k));
    ctx.lineTo(stepX1(k), stepTopY(k));
  }
  ctx.lineTo(GEO.landingX1, GEO.landingY);
  ctx.lineTo(GEO.landingX1 + 300, GEO.landingY);
  ctx.lineTo(GEO.landingX1 + 300, 700);
  ctx.lineTo(GEO.groundX - 180, 700);
  ctx.closePath();
}

function drawStairMass(ctx, core) {
  ctx.save();
  stairOutline(ctx);
  const g = ctx.createLinearGradient(0, -900, 0, 760);
  g.addColorStop(0, '#565c66');
  g.addColorStop(0.28, '#3b4049');
  g.addColorStop(0.62, '#20252c');
  g.addColorStop(1, '#080a0e');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // vaulted voids under the flight, so the mass reads as architecture
  for (let i = 0; i < 4; i++) {
    const ax = -60 + i * 260;
    const aw = 168;
    const ah = 520;
    ctx.save();
    T.archPath(ctx, ax + aw / 2, 40, aw, ah, 0.86);
    const ag = ctx.createLinearGradient(0, 40 - ah, 0, 40);
    ag.addColorStop(0, 'rgba(3,5,8,0.96)');
    ag.addColorStop(1, 'rgba(14,19,27,0.55)');
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.strokeStyle = 'rgba(170,190,225,0.14)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,190,130,0.06)';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 0.07;
  T.masonry(ctx, -400, -950, 1900, 1750, 3312, { base: [64, 68, 76], jitter: 5, courseH: 60, blockW: 150 });
  ctx.restore();

  // cold moonlight skimming the exposed left flank of the mass
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const rim = ctx.createLinearGradient(-180, -400, 120, 200);
  rim.addColorStop(0, 'rgba(140,175,235,0.10)');
  rim.addColorStop(0.5, 'rgba(110,145,205,0.03)');
  rim.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rim;
  stairOutline(ctx);
  ctx.fill();
  ctx.restore();

  // a thin lit edge on the exposed silhouette of the mass
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(GEO.groundX - 180, 700);
  ctx.lineTo(GEO.groundX - 180, 0);
  ctx.lineTo(GEO.groundX, 0);
  for (let k = 0; k < GEO.steps; k++) {
    ctx.lineTo(stepX0(k), stepTopY(k));
    ctx.lineTo(stepX1(k), stepTopY(k));
  }
  ctx.lineTo(GEO.landingX1, GEO.landingY);
  ctx.strokeStyle = 'rgba(190,205,230,0.13)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();

  // cornice following the underside of the flight
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(GEO.groundX - 180, 0);
  for (let k = 0; k < GEO.steps; k++) {
    ctx.lineTo(stepX0(k) + 26, stepTopY(k) + 34);
    ctx.lineTo(stepX1(k) + 26, stepTopY(k) + 34);
  }
  ctx.lineTo(GEO.landingX1 + 250, GEO.landingY + 34);
  ctx.strokeStyle = 'rgba(150,172,210,0.10)';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.stroke();
  ctx.restore();

  // weathered stringer highlight under the nosings
  ctx.save();
  ctx.beginPath();
  for (let k = 0; k < GEO.steps; k++) {
    ctx.moveTo(stepX0(k) + 6, stepTopY(k) + GEO.rise - 8);
    ctx.lineTo(stepX1(k) - 6, stepTopY(k) + GEO.rise - 8);
  }
  ctx.strokeStyle = 'rgba(150,170,205,0.06)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
}

/* Steps are shaded *modulatively* on top of the solid mass, so the flight reads
 * as one carved piece of stone instead of a stack of boxes. */
function drawStepRiser(ctx, k, core) {
  const x0 = stepX0(k);
  const top = stepTopY(k);
  const bottom = top + GEO.rise;

  // the tread above overhangs this face: shadow deepens toward the top
  const occl = ctx.createLinearGradient(0, top, 0, bottom);
  occl.addColorStop(0, 'rgba(0,0,0,0.50)');
  occl.addColorStop(0.5, 'rgba(0,0,0,0.14)');
  occl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = occl;
  ctx.fillRect(x0, top, GEO.run, GEO.rise);

  // warm bounce climbing back up the face from the tread below
  const bounce = ctx.createLinearGradient(0, bottom, 0, bottom - 22);
  bounce.addColorStop(0, 'rgba(255,205,150,0.07)');
  bounce.addColorStop(1, 'rgba(255,205,150,0)');
  ctx.fillStyle = bounce;
  ctx.fillRect(x0, bottom - 22, GEO.run, 22);

  // crisp underside line of the nosing
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x0, top + 1, GEO.run, 2.2);

  // vertical corner where this face meets the next tread
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.fillRect(x0 + GEO.run - 1.4, top, 1.4, GEO.rise);
  ctx.fillStyle = 'rgba(220,235,255,0.06)';
  ctx.fillRect(x0, top, 1.2, GEO.rise);
}

function drawStepTread(ctx, k, core) {
  const x0 = stepX0(k);
  const x1 = stepX1(k);
  const top = stepTopY(k);
  const dx = -16;
  const dy = -9;

  // the top face, seen almost edge on
  ctx.beginPath();
  ctx.moveTo(x0, top);
  ctx.lineTo(x1, top);
  ctx.lineTo(x1 + dx, top + dy);
  ctx.lineTo(x0 + dx, top + dy);
  ctx.closePath();
  const tg = ctx.createLinearGradient(x0, top + dy, x1, top);
  tg.addColorStop(0, 'rgba(44,50,60,0.92)');
  tg.addColorStop(0.55, 'rgba(58,65,76,0.92)');
  tg.addColorStop(1, 'rgba(76,84,95,0.92)');
  ctx.fillStyle = tg;
  ctx.fill();

  // worn nosing: the thin bright lip that draws the staircase
  const ng = ctx.createLinearGradient(0, top - 3, 0, top + 7);
  ng.addColorStop(0, 'rgba(232,242,255,0.55)');
  ng.addColorStop(0.42, 'rgba(255,248,230,0.78)');
  ng.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ng;
  ctx.fillRect(x0, top - 3, GEO.run, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(x0, top + 7, GEO.run, 2.6);

  // a couple of stone joints on the tread face, at random
  const rng = makeRng(1400 + k * 7);
  if (k % 2 === 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    const jx = x0 + GEO.run * rrange(rng, 0.3, 0.7);
    ctx.fillRect(jx, top + dy, 1.2, -dy);
  }
}

/* Big soft light pass over the flight: warm spill from the doorway above,
 * cool moonlight from the window, and a dark falloff to the floor. */
function drawFlightWash(ctx, core) {
  const topY = GEO.landingY;
  const topX = GEO.landingX0;
  ctx.save();
  stairOutline(ctx);
  ctx.clip();

  // warm from the doorway landing
  ctx.globalCompositeOperation = 'lighter';
  const warmG = ctx.createRadialGradient(GEO.doorX - 60, topY - 60, 40, GEO.doorX - 60, topY - 60, 900);
  warmG.addColorStop(0, 'rgba(255,196,124,0.17)');
  warmG.addColorStop(0.35, 'rgba(240,158,88,0.075)');
  warmG.addColorStop(1, 'rgba(200,110,50,0)');
  ctx.fillStyle = warmG;
  ctx.fillRect(-4000, -5000, 10000, 10000);

  // cool from the moon window
  const coolG = ctx.createRadialGradient(-210, -900, 60, -210, -900, 1300);
  coolG.addColorStop(0, 'rgba(150,190,255,0.10)');
  coolG.addColorStop(0.5, 'rgba(120,160,230,0.04)');
  coolG.addColorStop(1, 'rgba(80,120,190,0)');
  ctx.fillStyle = coolG;
  ctx.fillRect(-4000, -5000, 10000, 10000);

  // darken toward the floor, so the bottom of the flight sits in shadow
  ctx.globalCompositeOperation = 'source-over';
  const dark = ctx.createLinearGradient(0, topY, 0, 120);
  dark.addColorStop(0, 'rgba(4,7,12,0)');
  dark.addColorStop(0.65, 'rgba(4,7,12,0.28)');
  dark.addColorStop(1, 'rgba(4,7,12,0.62)');
  ctx.fillStyle = dark;
  ctx.fillRect(-4000, -5000, 10000, 10000);
  ctx.restore();
}

function drawLanding(ctx, core) {
  const y = GEO.landingY;
  const x0 = GEO.landingX0;
  const x1 = GEO.landingX1;
  // top surface (seen almost edge on)
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.lineTo(x1 - 22, y - 14);
  ctx.lineTo(x0 - 22, y - 14);
  ctx.closePath();
  const g = ctx.createLinearGradient(x0, y - 14, x1, y);
  g.addColorStop(0, '#5a6270');
  g.addColorStop(0.6, '#6a7280');
  g.addColorStop(1, '#767d88');
  ctx.fillStyle = g;
  ctx.fill();

  // front face: warmer near the doorway, dark at the far end
  const fg = ctx.createLinearGradient(x0, y, x1, y + 84);
  fg.addColorStop(0, '#2b313b');
  fg.addColorStop(0.55, '#343a44');
  fg.addColorStop(1, '#22272f');
  ctx.fillStyle = fg;
  ctx.fillRect(x0, y, x1 - x0, 84);
  // a course of stonework across the riser
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y, x1 - x0, 84);
  ctx.clip();
  ctx.globalAlpha = 0.22;
  T.masonry(ctx, x0, y, x1 - x0, 84, 5512, { base: [58, 64, 74], jitter: 4, courseH: 42, blockW: 116 });
  ctx.restore();

  // nosing line and shadow under it
  ctx.fillStyle = 'rgba(255,243,220,0.34)';
  ctx.fillRect(x0, y - 3, x1 - x0, 5);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x0, y + 84, x1 - x0, 8);
  ctx.fillStyle = 'rgba(255,200,150,0.10)';
  ctx.fillRect(x0, y + 2, x1 - x0, 4);
}

/* Wall at the top of the flight, with the doorway. */
function drawLandingWall(ctx, core) {
  const y = GEO.landingY;
  const left = GEO.landingX0 - 30;
  const right = 2100;
  const topY = -3200;
  const g = ctx.createLinearGradient(left, 0, right, 0);
  g.addColorStop(0, '#141a24');
  g.addColorStop(0.42, '#1e2530');
  g.addColorStop(0.75, '#191f29');
  g.addColorStop(1, '#0d1118');
  ctx.fillStyle = g;
  ctx.fillRect(left, topY, right - left, y - topY);

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, topY, right - left, y - topY);
  ctx.clip();
  ctx.globalAlpha = 0.18;
  T.masonry(ctx, left, topY, right - left, y - topY, 8821, { base: [44, 50, 60], jitter: 2, courseH: 80, blockW: 188 });
  ctx.restore();

  const dx = GEO.doorX;
  const dw = GEO.doorW;
  const dh = GEO.doorH;

  // grand arched surround
  ctx.save();
  T.archPath(ctx, dx, y, dw + 210, dh + 150, 0.82);
  ctx.fillStyle = '#242b36';
  ctx.fill();
  T.archPath(ctx, dx, y, dw + 130, dh + 96, 0.81);
  ctx.fillStyle = '#313945';
  ctx.fill();
  T.archPath(ctx, dx, y, dw + 62, dh + 44, 0.8);
  ctx.fillStyle = '#3d4551';
  ctx.fill();
  // engraved line work on the moulding
  T.archPath(ctx, dx, y, dw + 62, dh + 44, 0.8);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  // the dark interior of the arch
  ctx.save();
  T.archPath(ctx, dx, y, dw, dh, 0.8);
  ctx.fillStyle = '#120d0a';
  ctx.fill();
  ctx.restore();

  // warm interior light
  ctx.save();
  T.archPath(ctx, dx, y, dw, dh, 0.8);
  ctx.clip();
  const wg = ctx.createRadialGradient(dx, y - dh * 0.3, 6, dx, y - dh * 0.3, dh * 0.92);
  wg.addColorStop(0, 'rgba(255,246,220,1)');
  wg.addColorStop(0.17, 'rgba(255,216,156,0.95)');
  wg.addColorStop(0.44, 'rgba(228,156,84,0.66)');
  wg.addColorStop(0.72, 'rgba(150,84,38,0.40)');
  wg.addColorStop(1, 'rgba(66,34,16,0.16)');
  ctx.fillStyle = wg;
  ctx.fillRect(dx - dw / 2, y - dh, dw, dh);
  // corridor silhouette inside
  ctx.fillStyle = 'rgba(96,49,22,0.42)';
  ctx.beginPath();
  ctx.moveTo(dx - dw * 0.19, y);
  ctx.lineTo(dx - dw * 0.19, y - dh * 0.54);
  ctx.quadraticCurveTo(dx, y - dh * 0.70, dx + dw * 0.19, y - dh * 0.54);
  ctx.lineTo(dx + dw * 0.19, y);
  ctx.closePath();
  ctx.fill();
  // hanging lamp in the distance
  ctx.fillStyle = 'rgba(255,246,220,0.95)';
  ctx.beginPath();
  ctx.ellipse(dx, y - dh * 0.46, 15, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // warm rim on the arch stone
  ctx.save();
  T.archPath(ctx, dx, y, dw + 4, dh + 2, 0.8);
  ctx.strokeStyle = 'rgba(255,214,160,0.40)';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.restore();

  // corner pier where the stairwell wall turns
  {
    const px = GEO.landingX0 + 6;
    const pw = 116;
    const pg = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
    pg.addColorStop(0, 'rgba(18,23,31,0.96)');
    pg.addColorStop(0.28, 'rgba(46,54,66,0.98)');
    pg.addColorStop(0.62, 'rgba(32,39,49,0.98)');
    pg.addColorStop(1, 'rgba(14,18,25,0.98)');
    ctx.fillStyle = pg;
    ctx.fillRect(px - pw / 2, topY, pw, y - topY);
    ctx.fillStyle = 'rgba(190,210,240,0.10)';
    ctx.fillRect(px - pw / 2 + 8, topY, 3, y - topY);
    // capital and base
    ctx.fillStyle = '#333b47';
    ctx.fillRect(px - pw / 2 - 18, y - 470, pw + 36, 26);
    ctx.fillRect(px - pw / 2 - 16, y - 40, pw + 32, 30);
    ctx.fillStyle = 'rgba(255,196,140,0.10)';
    ctx.fillRect(px + pw / 2 - 10, y - 470, 8, 430);
  }

  // banners and sconces
  drawBanner(ctx, dx - dw / 2 - 206, y - 610, 126, 452, makeRng(31), 0.92);
  drawBanner(ctx, dx + dw / 2 + 80, y - 610, 126, 452, makeRng(32), 0.92);
  drawSconce(ctx, dx - dw / 2 - 286, y - 400, core);
  drawSconce(ctx, dx + dw / 2 + 316, y - 400, core);


  // deep dark niche to the right of the door, keeps the wall from going flat
  ctx.save();
  T.archPath(ctx, dx + dw / 2 + 430, y - 60, 300, 760, 0.84);
  const ng2 = ctx.createLinearGradient(0, y - 820, 0, y);
  ng2.addColorStop(0, 'rgba(3,5,9,0.9)');
  ng2.addColorStop(1, 'rgba(12,17,25,0.5)');
  ctx.fillStyle = ng2;
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,175,215,0.10)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  // ambient bounce of the doorway onto the landing floor
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, dx, y + 40, 640, [
    [0, 'rgba(255,186,110,0.20)'],
    [0.4, 'rgba(230,140,70,0.07)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  ctx.restore();
}

function drawSconce(ctx, x, y, core) {
  const flick = 0.88 + 0.12 * noise1((core ? core.t : 0) * 6.5 + x * 0.01, 2);
  ctx.save();
  ctx.fillStyle = '#1d1512';
  ctx.fillRect(x - 6, y - 52, 12, 58);
  ctx.fillRect(x - 20, y - 2, 40, 8);
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, x, y - 64, 210 * flick, [
    [0, 'rgba(255,198,120,0.55)'],
    [0.32, 'rgba(255,148,58,0.16)'],
    [1, 'rgba(255,120,30,0)'],
  ]);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255,240,200,0.95)';
  ctx.beginPath();
  ctx.ellipse(x, y - 64, 5.2 * flick, 11 * flick, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* Carved stone lantern on the floor near the start (from the reference). */
function drawStoneLantern(ctx, core) {
  const x = GEO.stoneLanternX;
  ctx.save();
  // plinth
  ctx.fillStyle = '#252b34';
  ctx.beginPath();
  ctx.moveTo(x - 96, 16);
  ctx.lineTo(x + 96, 16);
  ctx.lineTo(x + 74, -48);
  ctx.lineTo(x - 74, -48);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(210,225,250,0.07)';
  ctx.fillRect(x - 96, 8, 192, 7);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x - 96, 16, 192, 12);
  // shaft
  const sg = ctx.createLinearGradient(x - 26, 0, x + 26, 0);
  sg.addColorStop(0, '#39414d');
  sg.addColorStop(0.6, '#2b323c');
  sg.addColorStop(1, '#171c23');
  ctx.fillStyle = sg;
  ctx.fillRect(x - 24, -258, 48, 212);
  // housing
  ctx.fillStyle = '#333a45';
  ctx.fillRect(x - 74, -312, 148, 56);
  ctx.fillStyle = '#20262e';
  ctx.fillRect(x - 58, -378, 116, 70);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, x, -342, 170, [
    [0, 'rgba(255,214,150,0.55)'],
    [0.38, 'rgba(255,158,66,0.16)'],
    [1, 'rgba(255,120,40,0)'],
  ]);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,226,170,0.55)';
  ctx.fillRect(x - 40, -366, 80, 46);
  // roof
  ctx.fillStyle = '#404854';
  ctx.beginPath();
  ctx.moveTo(x - 112, -378);
  ctx.lineTo(x + 112, -378);
  ctx.lineTo(x + 64, -428);
  ctx.lineTo(x - 64, -428);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#525a66';
  ctx.beginPath();
  ctx.ellipse(x, -430, 26, 15, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  // cold rim from the window
  ctx.fillStyle = 'rgba(160,195,245,0.10)';
  ctx.fillRect(x - 60, -375, 4, 66);
  ctx.restore();
}

function drawGroundDetail(ctx, core) {
  const rng = makeRng(6123);
  // moss along the stair base
  ctx.save();
  ctx.globalAlpha = 0.4;
  for (let i = 0; i < 18; i++) {
    const x = rrange(rng, -900, 200);
    const y = rrange(rng, -90, 40);
    ctx.fillStyle = `rgba(${34 + rng() * 18},${50 + rng() * 24},${34 + rng() * 16},0.5)`;
    ctx.beginPath();
    ctx.ellipse(x, y, rrange(rng, 10, 40), rrange(rng, 3, 9), rng(), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // fallen leaves on the floor
  for (let i = 0; i < 8; i++) {
    const x = rrange(rng, -780, -60);
    const y = rrange(rng, 30, 210);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rng() * Math.PI);
    ctx.scale(1, 0.55);
    const r = rrange(rng, 12, 24);
    T.leafPath(ctx, r, rng);
    ctx.fillStyle = `rgba(${120 + rng() * 50},${26 + rng() * 16},${30},0.75)`;
    ctx.fill();
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ */
/* Dynamic lantern light                                              */
/* ------------------------------------------------------------------ */
function drawLanternLight(ctx, L) {
  const I = L.intensity * L.flicker;
  if (I <= 0.001) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  T.radialGlow(ctx, L.x, L.y + 40, 560 * I, [
    [0, `rgba(255,198,124,${0.30 * I})`],
    [0.26, `rgba(255,162,84,${0.15 * I})`],
    [0.6, `rgba(226,116,52,${0.055 * I})`],
    [1, 'rgba(0,0,0,0)'],
  ]);
  T.radialGlow(ctx, L.x, L.y, 170 * I, [
    [0, `rgba(255,228,176,${0.42 * I})`],
    [0.5, `rgba(255,184,112,${0.12 * I})`],
    [1, 'rgba(255,150,80,0)'],
  ]);
  ctx.restore();
}

function drawStepPool(ctx, x, y, rx, ry, alpha) {
  if (alpha <= 0.003) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  T.lightPool(ctx, x, y, rx, ry, -0.04, `rgba(255,190,120,${0.26 * alpha})`, 'rgba(255,120,40,0)', 7);
  ctx.restore();
}

module.exports = {
  GEO,
  stepTopY,
  stepX0,
  stepX1,
  makeLayer,
  drawLayer,
  paintFar,
  paintWindow,
  paintMid,
  drawStairs,
  drawLandingWall,
  drawLanternLight,
  drawStepPool,
  drawBanner,
  drawFloor,
};
