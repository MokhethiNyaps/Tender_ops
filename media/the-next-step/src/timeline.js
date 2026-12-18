'use strict';
/* Choreography: 25 seconds, one continuous take.
 *
 * 0.0-5.0   bottom of the flight; looks up at the doorway, shoulders drop
 * 5.0-9.0   looks down; the lantern finds the first step; posture gathers
 * 9.0-14.0  first step up, weight transfer, a small smile, a held beat
 * 14.0-21.0 climbs the flight, camera tracking, growing confidence
 * 21.0-25.0 the landing; looks back at the distance, smiles, turns to the door
 */
const U = require('./util');
const Hall = require('./hall');
const Ch = require('./character');
const { clamp, lerp, smoothstep, ease, sampleTrack, noise1, TAU } = U;
const { GEO } = Hall;

const DURATION = 25;
const STEP = { run: GEO.run, rise: GEO.rise, n: GEO.steps };
const STAND_HIP = 141; // hip height above the support foot, standing
const CLIMB_HIP = 116; // crouched for the climb
const FLOOR = 0;

/* ------------------------------------------------------------------ */
/* Footfall schedule. Each entry plants one foot on one tread.          */
/* step = -1 -> the floor; step = 12 -> the landing                     */
/* ------------------------------------------------------------------ */
const treadY = (step) => (step < 0 ? FLOOR : -(step + 1) * STEP.rise);
const nearX = (step) => (step < 0 ? -26 : STEP.run * step + 44);
const farX = (step) => (step < 0 ? -80 : STEP.run * step + 12);

const PLANTS = [
  { t: 10.35, foot: 'near', step: 0, x: 46 },
  { t: 12.20, foot: 'far', step: 0, x: 8 },
  { t: 15.00, foot: 'far', step: 1, x: 70 },
  { t: 15.75, foot: 'near', step: 2, x: 168 },
  { t: 16.45, foot: 'far', step: 3, x: 232 },
  { t: 17.10, foot: 'near', step: 4, x: 298 },
  { t: 17.75, foot: 'far', step: 5, x: 362 },
  { t: 18.35, foot: 'near', step: 6, x: 428 },
  { t: 18.95, foot: 'far', step: 7, x: 492 },
  { t: 19.50, foot: 'near', step: 8, x: 558 },
  { t: 20.05, foot: 'far', step: 9, x: 622 },
  { t: 20.55, foot: 'near', step: 10, x: 660 },
  { t: 21.00, foot: 'far', step: 11, x: 716 },
  { t: 21.45, foot: 'near', step: 12, x: 802 },
  // a small final step to settle on the landing
  { t: 22.05, foot: 'far', step: 12, x: 846 },
];

const SWING = 0.44; // seconds of airtime per step

/* Build per-foot stance lists */
function buildFeet() {
  const feet = { near: [], far: [] };
  feet.near.push({ t0: -4, t1: 8.85, x: nearX(-1), y: FLOOR, step: -1 });
  feet.far.push({ t0: -4, t1: 10.55, x: farX(-1), y: FLOOR, step: -1 });
  for (const p of PLANTS) {
    const prev = feet[p.foot][feet[p.foot].length - 1];
    prev.t1 = p.t - SWING; // the foot leaves the ground one swing before it lands again
    feet[p.foot].push({ t0: p.t, t1: Infinity, x: p.x, y: treadY(p.step), step: p.step });
  }
  // last stance runs to the end
  for (const k of ['near', 'far']) {
    const arr = feet[k];
    arr[arr.length - 1].t1 = 99;
  }
  return feet;
}

const FEET = buildFeet();

/* Foot position at time t, including the swing arc. */
function footAt(footName, t) {
  const arr = FEET[footName];
  let i = 0;
  while (i < arr.length - 1 && t > arr[i].t1) i++;
  const cur = arr[i];

  if (i === 0 || t >= cur.t0) {
    // planted on this stance
    return { x: cur.x, y: cur.y, lift: 0, angle: 0, planted: true, step: cur.step };
  }
  // in the air, travelling from the previous stance into this one
  const from = arr[i - 1];
  const u = clamp(U.invLerp(from.t1, cur.t0, t), 0, 1);
  const eu = ease.inOutSine(u);
  const x = lerp(from.x, cur.x, eu);
  const baseY = lerp(from.y, cur.y, ease.inOutQuad(clamp((u - 0.12) / 0.88, 0, 1)));
  const arc = Math.sin(Math.PI * Math.pow(u, 0.82)) * (44 + Math.abs(cur.y - from.y) * 0.30);
  const y = baseY - arc;
  // toe drops on lift-off, heel leads on plant
  const angle = Math.sin(Math.PI * u) * (cur.y < from.y ? -0.30 : 0.22) * (u < 0.5 ? 1 : -0.6);
  return { x, y, lift: arc, angle, planted: false, step: cur.step };
}

/* Support weight per foot, used to derive the hip. Weights ramp in after a plant
 * and out before a lift, so weight transfers smoothly and the hip never snaps.
 * Pure function of t (no hidden state). */
function supportWeights(t) {
  const parts = [];
  for (const name of ['near', 'far']) {
    const arr = FEET[name];
    let i = 0;
    while (i < arr.length - 1 && t > arr[i].t1) i++;
    const st = arr[i];
    if (!(t >= st.t0 && t <= st.t1)) {
      parts.push({ name, w: 0, x: st.x, y: st.y });
      continue;
    }
    const up = U.smoothstep(0, 0.42, t - st.t0);
    const down = 1 - U.smoothstep(st.t1 - 0.18, st.t1, t);
    parts.push({ name, w: Math.max(0, up * down), x: st.x, y: st.y });
  }
  const sum = parts[0].w + parts[1].w;
  if (sum < 1e-4) {
    return { wn: 0.5, wf: 0.5, x: (parts[0].x + parts[1].x) / 2, y: (parts[0].y + parts[1].y) / 2 };
  }
  return {
    wn: parts[0].w / sum,
    wf: parts[1].w / sum,
    x: (parts[0].x * parts[0].w + parts[1].x * parts[1].w) / sum,
    y: (parts[0].y * parts[0].w + parts[1].y * parts[1].w) / sum,
  };
}

/* ------------------------------------------------------------------ */
/* Camera                                                             */
/* ------------------------------------------------------------------ */
const CAM_KEYS = [
  { t: 0.0, v: [300, -552, 0.66, 0.0] },
  { t: 2.6, v: [318, -562, 0.71, 0.004] },
  { t: 4.8, v: [176, -470, 1.06, 0.008] },
  { t: 6.6, v: [40, -372, 1.34, 0.006] },
  { t: 8.6, v: [26, -336, 1.42, 0.002] },
  { t: 21.2, v: [720, -690, 1.24, 0.0] },
  { t: 22.4, v: [772, -742, 1.18, 0.0] },
  { t: 23.6, v: [742, -700, 1.08, 0.0] },
  { t: 24.6, v: [596, -618, 0.94, 0.0] },
  { t: 25.0, v: [566, -604, 0.92, 0.0] },
];

function cameraAt(t) {
  const p = U.sampleSpline(
    CAM_KEYS.map((k) => ({ t: k.t, v: [k.v[0], k.v[1], k.v[2]] })),
    t
  );
  let x = p[0];
  let y = p[1];
  let zoom = p[2];

  // during the climb the camera rides alongside the character
  const followW = smoothstep(8.4, 10.8, t) * (1 - smoothstep(20.6, 22.6, t));
  if (followW > 0.001) {
    const hip = poseAt(t).hip;
    const climbZoom = lerp(1.44, 1.16, smoothstep(12.0, 17.0, t));
    x = lerp(x, hip.x + 116, followW);
    y = lerp(y, hip.y - 86, followW);
    zoom = lerp(zoom, climbZoom, followW);
  }

  // handheld float
  const hx = noise1(t * 0.42, 1) * 3.0 + noise1(t * 1.6, 3) * 1.0;
  const hy = noise1(t * 0.36, 2) * 3.4 + noise1(t * 1.4, 4) * 1.1;
  return { x: x + hx, y: y + hy, zoom, rot: 0 };
}

/* ------------------------------------------------------------------ */
/* Hip trajectory                                                      */
/* The raw support-follow target has small discontinuities at each plant,   */
/* so it is run through a critically damped spring once, offline, and then  */
/* sampled. Keeps poseAt() a pure function of time for stills.             */
/* ------------------------------------------------------------------ */
const HIP_TABLE = { dt: 1 / 240, x: [], y: [], h: [] };

function rawHip(t) {
  const sup = supportWeights(t);
  const climbing = smoothstep(9.2, 12.0, t) * (1 - smoothstep(21.0, 23.0, t));
  const slump = expr(EXPR.slump, t);
  const chestOpen = expr(EXPR.chestOpen, t);
  const hipH = lerp(STAND_HIP, CLIMB_HIP, climbing * 0.85) - slump * 7;
  return {
    x: sup.x - 22 - slump * 3 + chestOpen * 4,
    y: sup.y - hipH,
  };
}

function buildHipTable() {
  const dt = HIP_TABLE.dt;
  const n = Math.ceil((DURATION + 0.5) / dt);
  let x = null;
  let y = null;
  let vx = 0;
  let vy = 0;
  const k = 150; // stiffness  -> ~0.33 s settle
  const c = 2 * Math.sqrt(k) * 0.92; // slightly under-damped for life
  for (let i = 0; i <= n; i++) {
    const t = i * dt;
    const target = rawHip(t);
    if (x === null) {
      x = target.x;
      y = target.y;
    }
    vx += ((target.x - x) * k - vx * c) * dt;
    vy += ((target.y - y) * k - vy * c) * dt;
    x += vx * dt;
    y += vy * dt;
    HIP_TABLE.x.push(x);
    HIP_TABLE.y.push(y);
  }
  HIP_TABLE.built = true;
}

function hipAt(t) {
  if (!HIP_TABLE.built) buildHipTable();
  const dt = HIP_TABLE.dt;
  const f = U.clamp(t / dt, 0, HIP_TABLE.x.length - 1.001);
  const i = Math.floor(f);
  const u = f - i;
  return {
    x: lerp(HIP_TABLE.x[i], HIP_TABLE.x[i + 1], u),
    y: lerp(HIP_TABLE.y[i], HIP_TABLE.y[i + 1], u),
  };
}

/* ------------------------------------------------------------------ */
/* Emotional keyframes                                                */
/* ------------------------------------------------------------------ */
const EXPR = {
  lean: [
    { t: 0.0, v: 0.02 },
    { t: 2.6, v: 0.035 },
    { t: 4.2, v: 0.10 },
    { t: 5.2, v: 0.12 },
    { t: 7.6, v: 0.03 },
    { t: 8.9, v: 0.05 },
    { t: 9.9, v: 0.11 },
    { t: 11.4, v: 0.02 },
    { t: 12.6, v: 0.0 },
    { t: 14.2, v: 0.04 },
    { t: 20.5, v: 0.05 },
    { t: 21.6, v: 0.0 },
    { t: 22.6, v: 0.03 },
    { t: 23.8, v: -0.01 },
    { t: 25.0, v: 0.03 },
  ],
  headTilt: [
    { t: 0.0, v: -0.20 },
    { t: 2.2, v: -0.24 },
    { t: 3.4, v: -0.08 },
    { t: 4.4, v: 0.10 },
    { t: 5.4, v: 0.06 },
    { t: 6.6, v: 0.30 },
    { t: 7.6, v: 0.24 },
    { t: 8.9, v: 0.06 },
    { t: 10.6, v: 0.10 },
    { t: 12.0, v: -0.02 },
    { t: 13.4, v: -0.10 },
    { t: 14.4, v: -0.04 },
    { t: 20.6, v: -0.02 },
    { t: 21.8, v: 0.06 },
    { t: 22.8, v: 0.20 },
    { t: 23.6, v: 0.12 },
    { t: 24.5, v: -0.16 },
    { t: 25.0, v: -0.22 },
  ],
  eyeLookX: [
    { t: 0.0, v: 0.32 },
    { t: 2.4, v: 0.34 },
    { t: 4.6, v: 0.30 },
    { t: 5.6, v: 0.18 },
    { t: 6.6, v: 0.34 },
    { t: 7.8, v: 0.30 },
    { t: 8.9, v: 0.36 },
    { t: 12.2, v: 0.26 },
    { t: 13.6, v: 0.30 },
    { t: 20.6, v: 0.30 },
    { t: 21.8, v: 0.10 },
    { t: 22.6, v: -0.62 },
    { t: 23.4, v: -0.58 },
    { t: 24.3, v: 0.30 },
    { t: 25.0, v: 0.40 },
  ],
  eyeLookY: [
    { t: 0.0, v: -0.62 },
    { t: 2.4, v: -0.66 },
    { t: 4.2, v: -0.40 },
    { t: 5.0, v: 0.30 },
    { t: 5.9, v: 0.52 },
    { t: 6.8, v: 0.46 },
    { t: 7.8, v: 0.30 },
    { t: 8.9, v: 0.34 },
    { t: 10.2, v: 0.22 },
    { t: 12.2, v: -0.10 },
    { t: 13.8, v: -0.26 },
    { t: 20.6, v: -0.18 },
    { t: 21.8, v: 0.10 },
    { t: 22.6, v: 0.56 },
    { t: 23.4, v: 0.50 },
    { t: 24.3, v: -0.42 },
    { t: 25.0, v: -0.56 },
  ],
  browAngle: [
    { t: 0.0, v: 0.02 },
    { t: 2.6, v: 0.16 },
    { t: 3.4, v: 0.34 },
    { t: 4.6, v: 0.46 },
    { t: 6.0, v: 0.40 },
    { t: 7.4, v: 0.14 },
    { t: 8.9, v: 0.06 },
    { t: 10.4, v: 0.18 },
    { t: 12.4, v: 0.02 },
    { t: 14.6, v: 0.0 },
    { t: 20.4, v: 0.04 },
    { t: 21.8, v: 0.10 },
    { t: 23.0, v: -0.02 },
    { t: 24.3, v: -0.10 },
    { t: 25.0, v: -0.06 },
  ],
  browLift: [
    { t: 0.0, v: 0.30 },
    { t: 2.6, v: 0.55 },
    { t: 4.4, v: 0.62 },
    { t: 6.4, v: 0.10 },
    { t: 8.9, v: 0.05 },
    { t: 12.4, v: 0.02 },
    { t: 22.4, v: 0.10 },
    { t: 23.8, v: 0.18 },
    { t: 24.6, v: 0.30 },
    { t: 25.0, v: 0.34 },
  ],
  mouth: [
    { t: 0.0, v: 0.02 },
    { t: 2.6, v: -0.10 },
    { t: 4.2, v: -0.34 },
    { t: 5.4, v: -0.24 },
    { t: 7.0, v: -0.10 },
    { t: 8.8, v: 0.04 },
    { t: 10.8, v: 0.12 },
    { t: 12.4, v: 0.40 },
    { t: 13.6, v: 0.52 },
    { t: 14.8, v: 0.40 },
    { t: 20.4, v: 0.42 },
    { t: 21.8, v: 0.26 },
    { t: 22.8, v: 0.30 },
    { t: 23.8, v: 0.68 },
    { t: 24.8, v: 0.74 },
    { t: 25.0, v: 0.72 },
  ],
  eyeOpen: [
    { t: 0.0, v: 1.0 },
    { t: 3.2, v: 1.12 },
    { t: 4.6, v: 0.94 },
    { t: 6.8, v: 0.86 },
    { t: 8.8, v: 1.0 },
    { t: 12.6, v: 0.9 },
    { t: 14.4, v: 1.0 },
    { t: 23.6, v: 0.82 },
    { t: 25.0, v: 0.94 },
  ],
  faceTurn: [
    { t: 0.0, v: 0.30 },
    { t: 2.4, v: 0.26 },
    { t: 6.4, v: 0.34 },
    { t: 9.4, v: 0.20 },
    { t: 14.0, v: 0.16 },
    { t: 21.0, v: 0.18 },
    { t: 22.4, v: -0.30 },
    { t: 23.2, v: -0.52 },
    { t: 24.2, v: 0.10 },
    { t: 25.0, v: 0.34 },
  ],
  // shoulder / upper-body drop during the overwhelmed beat
  slump: [
    { t: 0.0, v: 0.0 },
    { t: 2.8, v: 0.15 },
    { t: 4.4, v: 0.62 },
    { t: 5.2, v: 0.66 },
    { t: 7.2, v: 0.18 },
    { t: 8.8, v: 0.0 },
    { t: 21.4, v: 0.0 },
    { t: 22.4, v: 0.12 },
    { t: 23.4, v: 0.0 },
    { t: 25.0, v: 0.0 },
  ],
  chestOpen: [
    { t: 0.0, v: 0.0 },
    { t: 7.0, v: 0.1 },
    { t: 12.6, v: 0.55 },
    { t: 14.4, v: 0.35 },
    { t: 21.4, v: 0.3 },
    { t: 23.8, v: 0.75 },
    { t: 25.0, v: 0.65 },
  ],
};

const expr = (track, t) => sampleTrack(track, t);

/* Breathing overlay */
function breath(t, amt = 1) {
  return Math.sin((t / 25) * TAU * 4.2) * amt;
}

/* ------------------------------------------------------------------ */
/* Pose assembly                                                      */
/* ------------------------------------------------------------------ */
function poseAt(t) {
  const pNear = footAt('near', t);
  const pFar = footAt('far', t);
  const slump = expr(EXPR.slump, t);
  const lean = expr(EXPR.lean, t) + breath(t, 0.006);
  const chestOpen = expr(EXPR.chestOpen, t);

  // smoothed support trajectory drives the hip
  const climbing = smoothstep(9.2, 12.0, t) * (1 - smoothstep(21.0, 23.0, t));
  const smoothed = hipAt(t);
  const hipY = smoothed.y + Math.sin(t * 2.1) * 0.4;
  const hipX = smoothed.x;

  // head / face
  const headTilt = expr(EXPR.headTilt, t);
  const faceTurn = expr(EXPR.faceTurn, t);

  // arms: near arm carries the lantern
  const gaitPhase = t * 3.1;
  const swing = Math.sin(gaitPhase) * 6 * climbing;
  const handNear = {
    x: hipX + 46 + swing * 0.6 + slump * -6,
    y: hipY - 18 + Math.cos(gaitPhase * 0.9) * 3 + slump * 6,
  };
  const handFar = {
    x: hipX - 46 - swing * 1.4 + slump * -4,
    y: hipY - 22 + Math.sin(gaitPhase + 1.4) * 4,
  };

  // scarf sway keyed to the climb
  const scarfSway = Math.sin(t * 2.2) * 0.25 * climbing + 0.35 * climbing;

  return {
    hip: { x: hipX, y: hipY },
    lean,
    chestPush: (chestOpen - 0.3) * 8 - slump * 9,
    neckPush: -slump * 5,
    headTilt,
    headShiftX: -slump * 5 + faceTurn * 2,
    headShiftY: slump * 5,
    facing: 1,
    footNear: { x: pNear.x, y: pNear.y, angle: pNear.angle },
    footFar: { x: pFar.x, y: pFar.y, angle: pFar.angle },
    handNear,
    handFar,
    faceTurn,
    faceY: 0,
    eyeOpen: expr(EXPR.eyeOpen, t),
    eyeLookX: expr(EXPR.eyeLookX, t),
    eyeLookY: expr(EXPR.eyeLookY, t),
    browAngle: expr(EXPR.browAngle, t),
    browLift: expr(EXPR.browLift, t),
    mouth: expr(EXPR.mouth, t),
    mouthOpen: 0,
    mouthW: 1,
    squash: 1 + Math.sin(t * 2.1) * 0.006,
    groundY: Math.max(pNear.y, pFar.y),
    scarfSway,
    scarfWind: smoothstep(9.0, 16.0, t) * (1 - smoothstep(21.0, 23.5, t)) * 0.85,
    t,
    lanternScale: 1,
    lanternFlicker: 0.94 + 0.06 * noise1(t * 8.3, 7),
    slump,
  };
}

/* Lantern light centre, in world space (matches drawLantern maths). */
function lanternLightAt(t, sim) {
  const pose = poseAt(t);
  const swing = sim ? sim.lantern.angle : 0;
  return {
    x: pose.handNear.x + Math.sin(swing) * 40 + 2,
    y: pose.handNear.y + 42 + Math.cos(swing) * 6 + 4,
    intensity: 1.02 + 0.22 * smoothstep(4.0, 7.0, t) + 0.16 * smoothstep(12, 21, t) * (1 - smoothstep(23, 25, t)),
    flicker: 0.94 + 0.06 * noise1(t * 7.7, 11),
  };
}

/* The pool of light on the first step during the "look down" beat. */
function stepPool(t) {
  const a = smoothstep(5.4, 7.4, t) * (1 - smoothstep(12.5, 15.0, t));
  return { alpha: a * 0.95, x: 30, y: -40 };
}

/* Final card */
function textAlpha(t) {
  return smoothstep(22.4, 23.7, t);
}

module.exports = {
  DURATION,
  STEP,
  poseAt,
  cameraAt,
  lanternLightAt,
  stepPool,
  textAlpha,
  expr,
  PLANTS,
  footAt,
  treadY,
};
