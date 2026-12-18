'use strict';
/* Small math / easing / colour helpers shared by every module. */

const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
const smoothstep = (a, b, v) => {
  const t = clamp(invLerp(a, b, v), 0, 1);
  return t * t * (3 - 2 * t);
};

const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outSine: (t) => Math.sin((t * Math.PI) / 2),
  inSine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  outBack: (t, s = 1.35) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outElastic: (t) => {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
  // a subtle settle: overshoot then return
  settle: (t) => 1 - Math.pow(1 - t, 3) * Math.cos(t * 4.2),
};

/* ---------- deterministic RNG (mulberry32) ---------- */
function makeRng(seed = 1) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rrange = (rng, a, b) => a + (b - a) * rng();
const rpick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

/* ---------- value noise (1D, smooth, for flicker / drift) ---------- */
function hash1(n) {
  const s = Math.sin(n * 127.1) * 43758.5453123;
  return s - Math.floor(s);
}
function noise1(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1(i + seed * 57.13), hash1(i + 1 + seed * 57.13), u) * 2 - 1;
}
function fbm1(x, oct = 3, seed = 0) {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += noise1(x * f, seed + i * 11.7) * amp;
    f *= 2.03;
    amp *= 0.5;
  }
  return v;
}

/* ---------- keyframe tracks ----------
 * A track is [{t, v, e?}], v may be a number or array of numbers.
 * e is the easing used to travel INTO that key (default inOutSine).
 */
function sampleTrack(keys, t, defaultEase = ease.inOutSine) {
  if (t <= keys[0].t) return cloneV(keys[0].v);
  const last = keys[keys.length - 1];
  if (t >= last.t) return cloneV(last.v);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.t && t <= b.t) {
      const raw = invLerp(a.t, b.t, t);
      const fn = b.e || defaultEase;
      const u = fn(raw);
      return mixV(a.v, b.v, u);
    }
  }
  return cloneV(last.v);
}
const cloneV = (v) => (Array.isArray(v) ? v.slice() : v);
function mixV(a, b, u) {
  if (Array.isArray(a)) return a.map((x, i) => x + (b[i] - x) * u);
  return a + (b - a) * u;
}

/* Catmull-Rom through keyframe positions, for smooth camera paths. */
function sampleSpline(keys, t) {
  const n = keys.length;
  if (t <= keys[0].t) return cloneV(keys[0].v);
  if (t >= keys[n - 1].t) return cloneV(keys[n - 1].v);
  let i = 0;
  while (i < n - 2 && t > keys[i + 1].t) i++;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(n - 1, i + 2)];
  const u = invLerp(k1.t, k2.t, t);
  const u2 = u * u;
  const u3 = u2 * u;
  const c = (p0, p1, p2, p3) =>
    0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  if (Array.isArray(k1.v)) return k1.v.map((_, j) => c(k0.v[j], k1.v[j], k2.v[j], k3.v[j]));
  return c(k0.v, k1.v, k2.v, k3.v);
}

/* ---------- colour ---------- */
function rgba(r, g, b, a = 1) {
  return `rgba(${Math.round(clamp(r, 0, 255))},${Math.round(clamp(g, 0, 255))},${Math.round(clamp(b, 0, 255))},${a})`;
}
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mixHex(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgba(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t), 1);
}
function warm(g, alpha, r = 255, gg = 190, b = 110) {
  return rgba(r, gg, b, alpha);
}

/* ---------- geometry ---------- */
function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
/* Two-bone IK. Returns the joint position. bend = +1 / -1 picks the side. */
function ik2(root, target, l1, l2, bend = 1, softness = 0.999) {
  let dx = target.x - root.x;
  let dy = target.y - root.y;
  let d = Math.hypot(dx, dy);
  const maxLen = (l1 + l2) * softness;
  const minLen = Math.abs(l1 - l2) * 1.02;
  let tx = target.x;
  let ty = target.y;
  if (d > maxLen) {
    // pull the target in so the limb never detaches
    const k = maxLen / d;
    tx = root.x + dx * k;
    ty = root.y + dy * k;
    dx = tx - root.x;
    dy = ty - root.y;
    d = maxLen;
  } else if (d < minLen && d > 0.0001) {
    const k = minLen / d;
    tx = root.x + dx * k;
    ty = root.y + dy * k;
    dx = tx - root.x;
    dy = ty - root.y;
    d = minLen;
  }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d;
  const uy = dy / d;
  const px = root.x + ux * a;
  const py = root.y + uy * a;
  const joint = { x: px - uy * h * bend, y: py + ux * h * bend };
  return { joint, end: { x: tx, y: ty }, reachable: d <= maxLen };
}

module.exports = {
  TAU,
  clamp,
  lerp,
  invLerp,
  smoothstep,
  ease,
  makeRng,
  rrange,
  rpick,
  hash1,
  noise1,
  fbm1,
  sampleTrack,
  sampleSpline,
  mixV,
  rgba,
  hexToRgb,
  mixHex,
  warm,
  dist,
  ik2,
};
