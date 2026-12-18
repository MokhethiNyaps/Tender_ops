'use strict';
/* The lantern-bearer.
 *
 * A simple, readable stick figure with a big expressive head, solved with 2-bone
 * IK so feet plant on real step treads and hands keep a believable grip.
 * Secondary motion (scarf, lantern pendulum, breathing) is simulated forward in
 * time, so the animation must be stepped sequentially.
 */
const U = require('./util');
const T = require('./textures');
const { clamp, lerp, ik2, makeRng, rrange, rgba, noise1 } = U;

const RIG = {
  headR: 53,
  neckY: -84,
  torsoW: 60,
  torsoH: 96,
  hipHalf: 7,
  thigh: 78,
  shin: 76,
  upperArm: 50,
  foreArm: 46,
  footW: 44,
  footH: 20,
  handR: 13,
  standHip: 144,
};

const INK = '#101318';
const SCARF = { lit: '#d8323a', mid: '#b61f27', dark: '#7c1219' };

/* ------------------------------------------------------------------ */
class CharacterSim {
  constructor() {
    this.t = 0;
    // scarf: verlet chain pinned at the neck
    this.scarf = [];
    this.scarfPrev = [];
    for (let i = 0; i < 9; i++) this.scarf.push({ x: 0, y: 0 });
    this.scarfInit = false;
    this.lantern = { angle: 0, vel: 0, prevHand: null };
    this.blink = 0;
    this.nextBlink = 3.1;
    this.prevFeet = null;
  }

  step(dt, drive) {
    this.t += dt;
    const { hip, chest, facing = 1, wind = 0, handNear } = drive;

    // ---- scarf chain ----
    const anchorX = chest.x + facing * 4;
    const anchorY = chest.y + 10;
    if (!this.scarfInit) {
      for (let i = 0; i < this.scarf.length; i++) {
        this.scarf[i].x = anchorX - facing * i * 10;
        this.scarf[i].y = anchorY + i * 9;
        this.scarfPrev[i] = { x: this.scarf[i].x, y: this.scarf[i].y };
      }
      this.scarfInit = true;
    }
    const seg = 13;
    // verlet
    for (let i = 0; i < this.scarf.length; i++) {
      const p = this.scarf[i];
      if (i === 0) {
        p.x = anchorX;
        p.y = anchorY;
        this.scarfPrev[i].x = anchorX;
        this.scarfPrev[i].y = anchorY;
        continue;
      }
      const vx = (p.x - this.scarfPrev[i].x) * 0.9;
      const vy = (p.y - this.scarfPrev[i].y) * 0.9;
      this.scarfPrev[i].x = p.x;
      this.scarfPrev[i].y = p.y;
      // gravity + wind + drag from body motion
      const flutter = noise1(this.t * 2.4 + i * 0.7, 3) * 26 * (0.25 + i / 9);
      p.x += vx + (-facing * wind * 0.30 + flutter * 0.30) * dt * dt * 30;
      p.y += vy + (62 + Math.abs(flutter) * 0.10) * dt * dt * 30;
    }
    // constraints
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 1; i < this.scarf.length; i++) {
        const a = this.scarf[i - 1];
        const b = this.scarf[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const diff = (d - seg) / d;
        if (i === 1) {
          b.x -= dx * diff;
          b.y -= dy * diff;
        } else {
          a.x += dx * diff * 0.5;
          a.y += dy * diff * 0.5;
          b.x -= dx * diff * 0.5;
          b.y -= dy * diff * 0.5;
        }
      }
    }

    // ---- lantern pendulum (driven by hand acceleration) ----
    const L = this.lantern;
    if (L.px === undefined) {
      L.px = handNear.x;
      L.vx = 0;
      L.angle = 0;
      L.vel = 0;
    }
    const hvx = (handNear.x - L.px) / Math.max(dt, 1e-4);
    L.vx = lerp(L.vx, hvx, 0.2);
    L.px = handNear.x;
    // spring toward hanging straight down, kicked by horizontal hand motion
    const accel = -34 * L.angle - 3.1 * L.vel - L.vx * 0.05;
    L.vel += accel * dt;
    L.angle += L.vel * dt;
    L.angle = clamp(L.angle, -0.5, 0.5);

    // ---- blink ----
    if (this.t > this.nextBlink) {
      this.blink = 1;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Drawing helpers                                                     */
/* ------------------------------------------------------------------ */
function limb(ctx, a, b, w, color = INK) {
  ctx.lineCap = 'round';
  // cool rim so the black limbs stay legible against dark stone
  ctx.strokeStyle = 'rgba(150,178,222,0.20)';
  ctx.lineWidth = w + 2.6;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function whiteFill(ctx, light, alpha = 1) {
  // warm near the lantern, cool where the moon reaches
  const g = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.r);
  g.addColorStop(0, rgba(255, 246, 226, alpha));
  g.addColorStop(0.45, rgba(246, 243, 238, alpha));
  g.addColorStop(1, rgba(206, 217, 235, alpha));
  return g;
}

/* ------------------------------------------------------------------ */
/* Pose: turn driver values into joint positions                       */
/* ------------------------------------------------------------------ */
function solve(pose) {
  const { hip, lean, facing = 1 } = pose;
  const up = { x: Math.sin(lean) * facing, y: -Math.cos(lean) };
  const fx = Math.cos(lean) * facing;
  const fy = Math.sin(lean);
  const chest = {
    x: hip.x + up.x * RIG.torsoH + fx * pose.chestPush,
    y: hip.y + up.y * RIG.torsoH + fy * pose.chestPush,
  };
  const neck = {
    x: chest.x + up.x * 12 + fx * pose.neckPush,
    y: chest.y + up.y * 12 + fy * pose.neckPush,
  };
  const headAngle = lean + pose.headTilt;
  const head = {
    x: neck.x + Math.sin(headAngle) * facing * 46 + pose.headShiftX,
    y: neck.y - Math.cos(headAngle) * 46 + pose.headShiftY,
  };

  const legs = [];
  for (let s = 0; s < 2; s++) {
    const near = s === 0;
    const hx = hip.x + (near ? RIG.hipHalf : -RIG.hipHalf * 0.6) * 1;
    const hy = hip.y;
    const target = near ? pose.footNear : pose.footFar;
    const bend = facing;
    const sol = ik2({ x: hx, y: hy }, target, RIG.thigh, RIG.shin, bend, 0.995);
    legs.push({ near, hip: { x: hx, y: hy }, knee: sol.joint, ankle: sol.end, foot: target });
  }

  const arms = [];
  for (let s = 0; s < 2; s++) {
    const near = s === 0;
    const shoulder = {
      x: chest.x + up.x * 6 + (near ? 9 : -6) + fx * 2,
      y: chest.y + up.y * 6 + 10,
    };
    const target = near ? pose.handNear : pose.handFar;
    const sol = ik2(shoulder, target, RIG.upperArm, RIG.foreArm, facing * -1, 0.99);
    arms.push({ near, shoulder, elbow: sol.joint, hand: sol.end, target });
  }

  return { hip, chest, neck, head, headAngle, legs, arms, up, fx, fy, lean, facing };
}

/* ------------------------------------------------------------------ */
/* Draw                                                                */
/* ------------------------------------------------------------------ */
function draw(ctx, st, sim) {
  const { pose, light } = st;
  const J = solve(pose);
  const facing = pose.facing;

  const nearLeg = J.legs[0];
  const farLeg = J.legs[1];
  const nearArm = J.arms[0];
  const farArm = J.arms[1];

  /* ---- contact shadow on the surface under each foot ---- */
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (const f of [pose.footFar, pose.footNear]) {
    const groundY = pose.groundY ?? f.y;
    const lift = clamp(1 - (groundY - f.y) / 60, 0.25, 1);
    const g = ctx.createRadialGradient(f.x + 4, f.y + 6, 0, f.x + 4, f.y + 6, 46 * lift);
    g.addColorStop(0, `rgba(0,0,0,${0.55 * lift})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(f.x + 4, f.y + 6, 46 * lift, 14 * lift, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  /* ---- far leg ---- */
  drawLeg(ctx, farLeg, light, 0.78, facing, pose);
  /* ---- far arm ---- */
  drawArm(ctx, farArm, light, 0.8, facing, pose);

  /* ---- torso ---- */
  drawTorso(ctx, J, pose, light);

  /* ---- near leg ---- */
  drawLeg(ctx, nearLeg, light, 1, facing, pose);
  /* ---- near arm ---- */
  drawArm(ctx, nearArm, light, 1, facing, pose);

  /* ---- scarf around the neck (behind head, in front of torso) ---- */
  drawScarfBase(ctx, J, pose, light);

  /* ---- head ---- */
  drawHead(ctx, J, pose, light, sim);

  /* ---- scarf tail (trailing) ---- */
  drawScarfTail(ctx, J, pose, light);

  /* ---- lantern ---- */
  drawLantern(ctx, st, sim);
}

function drawLeg(ctx, leg, light, shade, facing, pose) {
  const w = 12 * (0.85 + shade * 0.15);
  const ink = shade < 0.9 ? '#1b2029' : INK;
  limb(ctx, leg.hip, leg.knee, w, ink);
  limb(ctx, leg.knee, leg.ankle, w * 0.92, ink);
  // knee cap hint
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(leg.knee.x, leg.knee.y, w * 0.5, 0, Math.PI * 2);
  ctx.fill();

  // foot
  ctx.save();
  ctx.translate(leg.ankle.x, leg.ankle.y);
  ctx.rotate(leg.foot.angle || 0);
  const fw = RIG.footW;
  const fh = RIG.footH;
  // sole
  ctx.beginPath();
  ctx.ellipse(facing * 6, fh * 0.42, fw * 0.56, fh * 0.52, 0, 0, Math.PI * 2);
  ctx.fillStyle = shade < 0.9 ? rgba(150, 160, 180, 1) : whiteFill(ctx, light);
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // top of the shoe
  ctx.beginPath();
  ctx.moveTo(-fw * 0.42, fh * 0.2);
  ctx.quadraticCurveTo(-fw * 0.1, -fh * 0.75, facing * fw * 0.62, fh * 0.06);
  ctx.quadraticCurveTo(facing * fw * 0.4, fh * 0.55, -fw * 0.42, fh * 0.56);
  ctx.closePath();
  ctx.fillStyle = shade < 0.9 ? rgba(178, 186, 200, 1) : whiteFill(ctx, light);
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // warm rim from the lantern
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(255,200,130,${0.20 * shade})`;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(facing * 6, fh * 0.42, fw * 0.56, fh * 0.52, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

function drawArm(ctx, arm, light, shade, facing, pose) {
  const w = 11 * (0.86 + shade * 0.14);
  const ink = shade < 0.9 ? '#1b2029' : INK;
  limb(ctx, arm.shoulder, arm.elbow, w, ink);
  limb(ctx, arm.elbow, arm.hand, w * 0.9, ink);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(arm.elbow.x, arm.elbow.y, w * 0.5, 0, Math.PI * 2);
  ctx.fill();

  // hand: white mitten
  ctx.save();
  ctx.translate(arm.hand.x, arm.hand.y);
  ctx.rotate(pose.handRotNear && arm.near ? pose.handRotNear : 0);
  const hr = RIG.handR;
  ctx.beginPath();
  ctx.ellipse(0, 0, hr * 1.02, hr * 0.92, 0.2, 0, Math.PI * 2);
  ctx.fillStyle = shade < 0.9 ? rgba(176, 184, 198, 1) : whiteFill(ctx, light);
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.restore();
}

function drawTorso(ctx, J, pose, light) {
  const { chest, hip, lean } = J;
  const angle = Math.atan2(chest.y - hip.y, chest.x - hip.x) + Math.PI / 2;
  const squash = pose.squash || 1;
  ctx.save();
  ctx.translate(hip.x, hip.y);
  ctx.rotate(angle);
  const w = RIG.torsoW * (pose.torsoW || 1) / squash;
  const h = RIG.torsoH * 1.18 * squash;
  // body axis: local +y points down from the hip toward the feet... keep it simple
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.42, w * 0.5, h * 0.52, 0, 0, Math.PI * 2);
  ctx.fillStyle = whiteFill(ctx, light);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = INK;
  ctx.stroke();

  // soft inner shading away from the lantern
  const g = ctx.createLinearGradient(-w * 0.5, 0, w * 0.5, 0);
  g.addColorStop(0, 'rgba(120,140,175,0.16)');
  g.addColorStop(0.55, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,210,150,0.10)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.42, w * 0.5, h * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawHead(ctx, J, pose, light, sim) {
  const { head, headAngle } = J;
  const r = RIG.headR * (pose.headScale || 1);
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(headAngle * 0.55);

  // head
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(light.x - head.x, light.y - head.y, r * 0.1, 0, 0, r * 1.25);
  g.addColorStop(0, '#fffefb');
  g.addColorStop(0.55, '#fbf9f4');
  g.addColorStop(1, '#e6ecf6');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = INK;
  ctx.stroke();

  // cool rim on the moonlit side
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.5, 0, Math.PI * 2);
  ctx.clip();
  const rim = ctx.createLinearGradient(-r, -r * 0.4, -r * 0.2, 0);
  rim.addColorStop(0, 'rgba(190,215,255,0.55)');
  rim.addColorStop(1, 'rgba(190,215,255,0)');
  ctx.fillStyle = rim;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  // face
  const turn = pose.faceTurn || 0; // +1 toward camera
  const eyeY = -r * 0.10 + pose.faceY;
  const eyeDX = r * 0.345 + turn * r * 0.05;
  const eyeRX = r * 0.185;
  const eyeRY = r * 0.285 * (pose.eyeOpen ?? 1);
  const blink = sim ? smoothBlink(sim.blink) : 0;
  const open = clamp((pose.eyeOpen ?? 1) * (1 - blink), 0.06, 1.4);

  for (const side of [-1, 1]) {
    const ex = side * eyeDX + turn * r * 0.10 + (pose.eyeLookX || 0) * r * 0.13;
    const ey = eyeY + (side === -1 ? 0 : 0.5) + (pose.eyeLookY || 0) * r * 0.16;
    const sc = side === 1 ? 1 : 0.94;
    ctx.beginPath();
    ctx.ellipse(ex, ey, eyeRX * sc, Math.max(1.6, eyeRY * open), 0, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    // catchlight
    if (open > 0.35) {
      ctx.beginPath();
      ctx.arc(ex - eyeRX * 0.32, ey - eyeRY * 0.38, eyeRX * 0.30, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
    }
  }

  // eyebrows: short, weighted strokes that tilt with emotion
  const browY = eyeY - eyeRY - r * 0.13 - (pose.browLift || 0) * r * 0.11;
  for (const side of [-1, 1]) {
    const bx = side * eyeDX + turn * r * 0.10 + (pose.eyeLookX || 0) * r * 0.07;
    const ang = (pose.browAngle || 0) * side + (pose.browAngleAsym || 0) * (side === 1 ? 1 : 0.3);
    ctx.save();
    ctx.translate(bx, browY + (side === 1 ? -r * 0.02 : 0));
    ctx.rotate(ang);
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.088;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, r * 0.035);
    ctx.quadraticCurveTo(-r * 0.02, -r * 0.045, r * 0.14, r * 0.005);
    ctx.stroke();
    ctx.restore();
  }

  // mouth
  const mx = turn * r * 0.10 + (pose.eyeLookX || 0) * r * 0.04;
  const my = r * 0.42 + (pose.mouthY || 0) * r * 0.06;
  const mw = r * 0.185 * (pose.mouthW || 1);
  const curve = (pose.mouth ?? 0) * r * 0.16;
  ctx.strokeStyle = INK;
  ctx.lineWidth = r * 0.075;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mx - mw, my - curve * 0.1);
  ctx.quadraticCurveTo(mx, my + curve, mx + mw, my - curve * 0.1);
  ctx.stroke();
  if (pose.mouthOpen > 0.02) {
    ctx.beginPath();
    ctx.moveTo(mx - mw * 0.8, my);
    ctx.quadraticCurveTo(mx, my + curve + r * 0.16 * pose.mouthOpen, mx + mw * 0.8, my);
    ctx.quadraticCurveTo(mx, my + curve * 0.4, mx - mw * 0.8, my);
    ctx.fillStyle = 'rgba(30,20,20,0.75)';
    ctx.fill();
  }
  ctx.restore();
}

function smoothBlink(b) {
  // b: 0..1 progress of a blink; returns lid closure 0..1
  const t = b;
  return Math.sin(Math.min(1, t) * Math.PI) * (t > 1 ? 0 : 1);
}

function drawScarfBase(ctx, J, pose, light) {
  const { neck } = J;
  const lean = J.lean * J.facing;

  // neck wrap, sitting just under the head
  ctx.save();
  ctx.translate(neck.x, neck.y + 10);
  ctx.rotate(lean * 0.55);
  const rw = 70;
  const rh = 34;
  const g = ctx.createLinearGradient(-rw / 2, -rh / 2, rw / 2, rh / 2);
  g.addColorStop(0, '#7c1119');
  g.addColorStop(0.3, '#c7242d');
  g.addColorStop(0.62, '#a81b24');
  g.addColorStop(1, '#6d0e16');
  ctx.fillStyle = g;
  T.roundRect(ctx, -rw / 2, -rh * 0.46, rw, rh, 15);
  ctx.fill();
  ctx.strokeStyle = 'rgba(28,5,9,0.92)';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  // folds
  ctx.strokeStyle = 'rgba(56,6,12,0.5)';
  ctx.lineWidth = 3;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 15 - 6, -rh * 0.34);
    ctx.quadraticCurveTo(i * 15 - 8, 0, i * 15 - 7, rh * 0.36);
    ctx.stroke();
  }
  // lit edge along the top of the wool
  ctx.strokeStyle = 'rgba(255,150,140,0.28)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-rw * 0.40, -rh * 0.30);
  ctx.quadraticCurveTo(0, -rh * 0.50, rw * 0.40, -rh * 0.26);
  ctx.stroke();
  ctx.restore();

  // short tail hanging down the chest
  ctx.save();
  const bx = neck.x + 20;
  const by = neck.y + 18;
  const sway = (pose.scarfSway || 0) * 14;
  ctx.beginPath();
  ctx.moveTo(bx - 12, by);
  ctx.bezierCurveTo(bx - 16 + sway * 0.4, by + 26, bx - 16 + sway, by + 54, bx - 13 + sway, by + 84);
  ctx.lineTo(bx + 9 + sway, by + 80);
  ctx.bezierCurveTo(bx + 8 + sway * 0.6, by + 50, bx + 10, by + 24, bx + 12, by);
  ctx.closePath();
  const g2 = ctx.createLinearGradient(bx, by, bx, by + 84);
  g2.addColorStop(0, '#b81f27');
  g2.addColorStop(0.6, '#a31a22');
  g2.addColorStop(1, '#7d1119');
  ctx.fillStyle = g2;
  ctx.fill();
  ctx.strokeStyle = 'rgba(24,5,8,0.88)';
  ctx.lineWidth = 4;
  ctx.stroke();
  // fringe
  ctx.strokeStyle = '#5f0c13';
  ctx.lineWidth = 3.6;
  for (let i = 0; i < 5; i++) {
    const fx2 = bx - 10 + i * 5 + sway;
    ctx.beginPath();
    ctx.moveTo(fx2, by + 80);
    ctx.lineTo(fx2 + 1, by + 92);
    ctx.stroke();
  }
  ctx.restore();
}

/* The trailing scarf: a procedural ribbon, so it always drapes gracefully and
 * still reacts to speed (pose.scarfWind) and the walk cycle. */
function drawScarfTail(ctx, J, pose, light) {
  const neck = J.neck;
  const facing = pose.facing;
  const wind = pose.scarfWind || 0; // 0..1, rises while climbing
  const t = pose.t || 0;
  const start = { x: neck.x - facing * 16, y: neck.y + 10 };
  const L = 118;

  const N = 10;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const flutter = Math.sin(t * 3.1 - u * 3.4) * (2.2 + 7 * u) * (0.35 + wind * 0.9);
    const lift = wind * 26 * Math.pow(u, 1.6);
    const x = start.x - facing * (16 * u + 16 * u * u) + flutter - facing * lift;
    const y = start.y + L * u - lift * 0.55 + Math.cos(t * 2.7 - u * 2.2) * 2.4 * u;
    pts.push({ x, y });
  }

  // tapered ribbon
  const width = (u) => lerp(15, 7.5, u);
  const left = [];
  const right = [];
  for (let i = 0; i <= N; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(N, i + 1)];
    const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
    const nx = Math.cos(ang + Math.PI / 2);
    const ny = Math.sin(ang + Math.PI / 2);
    const w = width(i / N);
    left.push({ x: p.x + nx * w, y: p.y + ny * w });
    right.push({ x: p.x - nx * w, y: p.y - ny * w });
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i <= N; i++) ctx.lineTo(left[i].x, left[i].y);
  // closed, slightly rounded end
  const endP = pts[N];
  const prevP = pts[N - 1];
  const ea = Math.atan2(endP.y - prevP.y, endP.x - prevP.x);
  ctx.quadraticCurveTo(endP.x + Math.cos(ea) * 6, endP.y + Math.sin(ea) * 6, right[N].x, right[N].y);
  for (let i = N; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  const g = ctx.createLinearGradient(start.x, start.y, endP.x, endP.y);
  g.addColorStop(0, '#c3232c');
  g.addColorStop(0.5, '#a81b24');
  g.addColorStop(1, '#74101a');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(26,5,9,0.85)';
  ctx.lineWidth = 3.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // lit upper edge
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i <= N; i++) ctx.lineTo(left[i].x, left[i].y);
  ctx.strokeStyle = 'rgba(255,150,140,0.20)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // fringe at the tip
  const tip = pts[N];
  const tipAng = Math.atan2(tip.y - pts[N - 1].y, tip.x - pts[N - 1].x);
  ctx.strokeStyle = '#5b0b12';
  ctx.lineWidth = 3;
  for (let i = -2; i <= 2; i++) {
    const ox = Math.cos(tipAng + Math.PI / 2) * i * 3.4;
    const oy = Math.sin(tipAng + Math.PI / 2) * i * 3.4;
    ctx.beginPath();
    ctx.moveTo(tip.x + ox, tip.y + oy);
    ctx.lineTo(tip.x + ox + Math.cos(tipAng) * 10, tip.y + oy + Math.sin(tipAng) * 10);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLantern(ctx, st, sim) {
  const { pose, light } = st;
  const hand = pose.handNear;
  const L = sim ? sim.lantern : { angle: 0 };
  const swing = L.angle || 0;
  const bx = hand.x + Math.sin(swing) * 34 + 4;
  const by = hand.y + 40 + Math.cos(swing) * 5;
  const scale = (pose.lanternScale || 1) * 0.82;

  ctx.save();
  // bail / handle
  ctx.strokeStyle = '#1b1512';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.quadraticCurveTo(hand.x + Math.sin(swing) * 22, hand.y + 22, bx, by - 26 * scale);
  ctx.stroke();

  ctx.translate(bx, by);
  ctx.rotate(swing * 0.55);
  ctx.scale(scale, scale);

  // glow behind the lantern
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const flick = pose.lanternFlicker ?? 1;
  T.radialGlow(ctx, 0, 0, 210 * flick, [
    [0, 'rgba(255,206,140,0.50)'],
    [0.3, 'rgba(255,160,70,0.20)'],
    [1, 'rgba(255,120,30,0)'],
  ]);
  ctx.restore();

  // body cage
  const w = 40;
  const h = 52;
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2, -h / 2);
  ctx.lineTo(w / 2 * 0.86, h / 2);
  ctx.lineTo(-w / 2 * 0.86, h / 2);
  ctx.closePath();
  const gg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  gg.addColorStop(0, '#ffe3a8');
  gg.addColorStop(0.45, '#ffc978');
  gg.addColorStop(1, '#f2a350');
  ctx.fillStyle = gg;
  ctx.fill();

  // inner flame
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const fh = 16 * flick;
  ctx.fillStyle = 'rgba(255,248,220,0.95)';
  ctx.beginPath();
  ctx.ellipse(0, h * 0.06, 5.5, fh, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // frame bars
  ctx.strokeStyle = '#241a14';
  ctx.lineWidth = 4.4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2, -h / 2);
  ctx.lineTo(w / 2 * 0.86, h / 2);
  ctx.lineTo(-w / 2 * 0.86, h / 2);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -h / 2);
  ctx.lineTo(0, h / 2);
  ctx.moveTo(-w / 2 * 0.5, -h / 2);
  ctx.lineTo(-w / 2 * 0.42, h / 2);
  ctx.moveTo(w / 2 * 0.5, -h / 2);
  ctx.lineTo(w / 2 * 0.42, h / 2);
  ctx.stroke();

  // roof + base
  ctx.fillStyle = '#241a14';
  ctx.beginPath();
  ctx.moveTo(-w * 0.72, -h / 2);
  ctx.lineTo(w * 0.72, -h / 2);
  ctx.lineTo(w * 0.42, -h / 2 - 13);
  ctx.lineTo(-w * 0.42, -h / 2 - 13);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  T.roundRect(ctx, -w * 0.6, h / 2 - 2, w * 1.2, 9, 3);
  ctx.fill();
  // handle ring
  ctx.strokeStyle = '#241a14';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, -h / 2 - 13, 10, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

module.exports = { RIG, CharacterSim, draw, solve, INK };
