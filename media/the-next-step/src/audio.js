'use strict';
/* Soundtrack: a small software synth producing the score, footsteps and cloth.
 * Written to out/score.wav (48 kHz, stereo, 16-bit), then muxed by ffmpeg.
 *
 * Note: everything here is instrumental. No vocals anywhere in the mix. */
const fs = require('fs');
const path = require('path');
const TL = require('./timeline');

const SR = 48000;
const DUR = TL.DURATION;
const N = Math.ceil(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const note = (f) => f; // Hz
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function addSample(buf, i, v) {
  if (i >= 0 && i < N) buf[i] += v;
}
function panGains(pan) {
  const p = (pan + 1) / 2;
  return [Math.cos(p * Math.PI * 0.5), Math.sin(p * Math.PI * 0.5)];
}

/* ---------------- instruments ---------------- */

/* Felt piano: decaying harmonics with a soft hammer transient. */
function piano(t0, midi, dur, amp, pan = 0) {
  const f = mtof(midi);
  const n = Math.floor(SR * dur);
  const start = Math.floor(t0 * SR);
  const [gl, gr] = panGains(pan);
  const harm = [1, 2, 3, 4, 5, 6];
  const hAmp = [1, 0.42, 0.2, 0.11, 0.06, 0.03];
  const decay = 1.9 + 2.6 * Math.exp(-(midi - 55) / 22);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / 0.006);
    let v = 0;
    for (let h = 0; h < harm.length; h++) {
      const fh = f * harm[h] * (1 + 0.0006 * h * h);
      if (fh > SR * 0.45) continue;
      const d = Math.exp(-t * (decay * (0.7 + h * 0.55)));
      v += Math.sin(2 * Math.PI * fh * t + h * 0.7) * hAmp[h] * d;
    }
    // gentle hammer noise
    if (t < 0.02) v += (Math.random() * 2 - 1) * 0.05 * (1 - t / 0.02);
    const s = v * atk * amp * (t > dur - 0.05 ? Math.max(0, (dur - t) / 0.05) : 1);
    addSample(L, start + i, s * gl);
    addSample(R, start + i, s * gr);
  }
}

/* Warm pad: detuned additive saw-ish stack through a one-pole lowpass. */
function pad(t0, dur, midis, amp, cutoff = 900) {
  const n = Math.floor(SR * dur);
  const start = Math.floor(t0 * SR);
  const voices = [];
  midis.forEach((m, idx) => {
    for (let d = -1; d <= 1; d++) voices.push({ f: mtof(m) * (1 + d * 0.0035), pan: (idx % 2 ? -1 : 1) * 0.45 + d * 0.2 });
  });
  const lp = voices.map(() => 0);
  const lpC = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / Math.min(2.4, dur * 0.5));
    const rel = Math.min(1, (dur - t) / Math.min(1.6, dur * 0.5));
    const env = atk * Math.max(0, rel);
    let l = 0;
    let r = 0;
    for (let v = 0; v < voices.length; v++) {
      const ph = 2 * Math.PI * voices[v].f * t;
      const saw = Math.sin(ph) * 0.6 + Math.sin(ph * 2 + 0.4) * 0.22 + Math.sin(ph * 3 + 1.1) * 0.12;
      lp[v] += (saw - lp[v]) * lpC;
      const s = lp[v] * env * amp;
      const [gl, gr] = panGains(voices[v].pan);
      l += s * gl;
      r += s * gr;
    }
    addSample(L, start + i, l / voices.length);
    addSample(R, start + i, r / voices.length);
  }
}

/* Bowed string swell: slow attack, vibrato, soft high harmonics. */
function strings(t0, dur, midi, amp, pan = 0) {
  const n = Math.floor(SR * dur);
  const start = Math.floor(t0 * SR);
  const f = mtof(midi);
  const [gl, gr] = panGains(pan);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = Math.min(1, t / Math.min(2.2, dur * 0.6));
    const rel = Math.min(1, (dur - t) / Math.min(1.4, dur * 0.4));
    const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 4.6 * t + 0.5);
    const a = 2 * Math.PI * f * vib * t;
    const s =
      (Math.sin(a) * 0.5 + Math.sin(a * 2 + 0.3) * 0.22 + Math.sin(a * 3 + 0.9) * 0.11 + Math.sin(a * 4.02) * 0.05) *
      atk *
      Math.max(0, rel) *
      amp;
    addSample(L, start + i, s * gl);
    addSample(R, start + i, s * gr);
  }
}

/* Soft bass: sine with a touch of body. */
function bass(t0, dur, midi, amp) {
  const n = Math.floor(SR * dur);
  const start = Math.floor(t0 * SR);
  const f = mtof(midi);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.05) * Math.exp(-t * 1.4) * Math.min(1, (dur - t) / 0.2);
    const a = 2 * Math.PI * f * t;
    const s = (Math.sin(a) + Math.sin(a * 2) * 0.18) * env * amp;
    addSample(L, start + i, s * 0.5);
    addSample(R, start + i, s * 0.5);
  }
}

/* Footstep on stone: low thud + a short filtered scuff. */
function footstep(t0, weight = 1, pan = 0) {
  const n = Math.floor(SR * 0.34);
  const start = Math.floor(t0 * SR);
  const [gl, gr] = panGains(pan);
  let bp = 0;
  let bp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const thud = Math.sin(2 * Math.PI * (86 - 26 * Math.min(1, t * 6)) * t) * Math.exp(-t * 24) * 0.85;
    const noise = Math.random() * 2 - 1;
    bp += (noise - bp) * 0.28; // low mid
    bp2 += (bp - bp2) * 0.06; // banded
    const scuff = (bp - bp2) * Math.exp(-t * 34) * 0.5;
    const s = (thud + scuff) * weight * 0.5;
    addSample(L, start + i, s * gl);
    addSample(R, start + i, s * gr);
  }
}

/* Cloth: filtered noise swell. */
function cloth(t0, dur, amp, pan = 0) {
  const n = Math.floor(SR * dur);
  const start = Math.floor(t0 * SR);
  const [gl, gr] = panGains(pan);
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.sin((Math.PI * t) / dur) ** 2;
    const noise = Math.random() * 2 - 1;
    a += (noise - a) * 0.5;
    b += (a - b) * 0.12;
    const s = (a - b) * env * amp;
    addSample(L, start + i, s * gl);
    addSample(R, start + i, s * gr);
  }
}

/* Airy shimmer for the room. */
function shimmer(t0, dur, midis, amp) {
  midis.forEach((m, k) => {
    const f = mtof(m);
    const n = Math.floor(SR * dur);
    const start = Math.floor(t0 * SR);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const env = Math.min(1, t / 1.6) * Math.min(1, (dur - t) / 1.6);
      const trem = 0.6 + 0.4 * Math.sin(2 * Math.PI * (0.18 + k * 0.05) * t + k);
      const s = Math.sin(2 * Math.PI * f * t + k) * env * trem * amp;
      addSample(L, start + i, s * (0.5 + 0.4 * Math.sin(k)));
      addSample(R, start + i, s * (0.5 - 0.4 * Math.sin(k)));
    }
  });
}

/* ---------------- score ---------------- */
const CH = {
  Dmaj7: [38, 50, 54, 57, 61], // D2 D3 F#3 A3 C#4
  Dmaj9: [38, 50, 57, 61, 64],
  Bm7: [35, 47, 54, 57, 62],
  Gmaj7: [31, 43, 50, 54, 59],
  Dmaj: [38, 50, 54, 57, 62],
  Asus: [33, 45, 52, 57, 62],
};

function buildScore() {
  // --- pads: one long bed per phrase, quietly growing ---
  pad(0.0, 6.6, CH.Dmaj7.slice(0, 4), 0.16, 620);
  pad(6.2, 6.5, CH.Bm7.slice(0, 4), 0.17, 700);
  pad(12.4, 6.6, CH.Gmaj7.slice(0, 4), 0.19, 820);
  pad(18.6, 6.4, CH.Dmaj9.slice(0, 4), 0.22, 950);

  // --- sparse opening piano ---
  piano(0.35, 62, 5.0, 0.20, -0.15); // D4
  piano(2.10, 69, 4.4, 0.16, 0.12); // A4
  piano(4.05, 66, 4.0, 0.14, -0.08); // F#4
  piano(5.35, 64, 3.0, 0.10, 0.2); // E4

  // --- focus: a single clear note as the lantern finds the step ---
  piano(6.35, 62, 4.6, 0.22, 0.0); // D4
  piano(7.55, 69, 4.2, 0.17, 0.1); // A4
  piano(8.65, 74, 3.4, 0.13, -0.1); // D5

  // --- arpeggio begins with the first step ---
  const arpNotes = [62, 66, 69, 74, 69, 66]; // D4 F#4 A4 D5 ...
  const arpStart = 9.15;
  const step = 0.44;
  for (let i = 0; i < 26; i++) {
    const t = arpStart + i * step;
    if (t > 22.4) break;
    const m = arpNotes[i % arpNotes.length] + (i > 12 && i % 6 === 5 ? 2 : 0);
    const swell = 0.055 + 0.055 * Math.min(1, Math.max(0, (t - 9) / 8));
    piano(t, m, 2.2, swell, i % 2 ? 0.22 : -0.22);
  }

  // --- low pulse, from the climb ---
  const bassLine = [38, 38, 35, 35, 43, 43, 38, 40];
  for (let i = 0; i < 16; i++) {
    const t = 14.0 + i * 0.55;
    if (t > 22.6) break;
    bass(t, 0.85, bassLine[i % bassLine.length], 0.10);
  }

  // --- string swells under the climb ---
  strings(13.8, 3.4, 57, 0.045, -0.3); // A3
  strings(14.2, 3.2, 62, 0.04, 0.3); // D4
  strings(17.2, 3.6, 59, 0.05, -0.2); // B3
  strings(17.6, 3.2, 66, 0.04, 0.25); // F#4
  strings(21.0, 4.0, 62, 0.055, 0.0);
  strings(21.3, 3.8, 69, 0.045, 0.15);

  // --- melody: the "next step" motif, entering with confidence ---
  const mel = [
    [14.15, 78, 2.2, 0.16], // F#5
    [15.35, 81, 2.0, 0.15], // A5
    [16.55, 83, 2.0, 0.15], // B5
    [17.75, 86, 2.2, 0.16], // D6
    [19.15, 81, 1.8, 0.13],
    [20.35, 78, 1.8, 0.12],
    [21.45, 76, 2.0, 0.11], // E5
  ];
  for (const [t, m, d, a] of mel) piano(t, m, d, a, 0.05);

  // --- resolution at the landing ---
  piano(22.35, 74, 2.6, 0.14, -0.1); // D5
  piano(23.05, 78, 2.4, 0.12, 0.12); // F#5
  piano(23.85, 81, 2.6, 0.11, -0.05); // A5
  shimmer(21.8, 3.2, [86, 90, 93], 0.012);

  // --- footsteps, from the choreography ---
  const pans = { near: 0.28, far: -0.28 };
  for (const p of TL.PLANTS) {
    const w = p.step >= 11 ? 0.9 : 1;
    footstep(p.t, w, pans[p.foot]);
    cloth(p.t - 0.16, 0.34, 0.05, pans[p.foot]);
  }
  // weight shifts while standing
  cloth(2.9, 0.9, 0.045, 0);
  cloth(4.4, 0.8, 0.04, 0.1);
  cloth(7.2, 0.7, 0.035, -0.1);
  cloth(8.6, 0.6, 0.05, 0);
  cloth(21.9, 0.7, 0.04, 0.1);
  cloth(23.4, 0.6, 0.035, -0.05);

  // breath-like air at the top of the piece
  shimmer(6.4, 3.0, [74, 81], 0.008);
}

/* ---------------- reverb + master ---------------- */
function reverb(bufL, bufR, mix = 0.26) {
  const combs = [0.0297, 0.0371, 0.0411, 0.0437];
  const aps = [0.005, 0.0017];
  const outL = new Float32Array(N);
  const outR = new Float32Array(N);
  for (let c = 0; c < combs.length; c++) {
    const d = Math.floor(combs[c] * SR * (c % 2 ? 1.07 : 1));
    const fb = 0.76;
    const buf = new Float32Array(d);
    let idx = 0;
    const src = c % 2 ? bufR : bufL;
    const dst = c % 2 ? outR : outL;
    for (let i = 0; i < N; i++) {
      const y = buf[idx];
      buf[idx] = src[i] + y * fb;
      dst[i] += y * 0.25;
      idx = (idx + 1) % d;
    }
  }
  for (let a = 0; a < aps.length; a++) {
    const d = Math.floor(aps[a] * SR) | 0;
    for (const [dst, src] of [[outL, outL], [outR, outR]]) {
      const buf = new Float32Array(d);
      let idx = 0;
      for (let i = 0; i < N; i++) {
        const bufout = buf[idx];
        const y = -src[i] + bufout;
        buf[idx] = src[i] + bufout * 0.5;
        dst[i] = y;
        idx = (idx + 1) % d;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    bufL[i] = bufL[i] * (1 - mix) + outL[i] * mix * 2.2;
    bufR[i] = bufR[i] * (1 - mix) + outR[i] * mix * 2.2;
  }
}

function master() {
  // gentle bus compression + fade in/out + soft clip
  let peak = 0;
  for (let i = 0; i < N; i++) {
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  }
  const g = peak > 0 ? 0.82 / peak : 1;
  const fadeIn = 0.9;
  const fadeOut = 1.25;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const f = Math.min(1, t / fadeIn) * Math.min(1, (DUR - t) / fadeOut);
    L[i] = Math.tanh(L[i] * g * f * 1.05) * 0.92;
    R[i] = Math.tanh(R[i] * g * f * 1.05) * 0.92;
  }
}

function writeWav(file) {
  const bytes = 2 * 2 * N + 44;
  const buf = Buffer.alloc(bytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(bytes - 8, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(2 * 2 * N, 40);
  let o = 44;
  for (let i = 0; i < N; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), o);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), o + 2);
    o += 4;
  }
  fs.writeFileSync(file, buf);
}

buildScore();
reverb(L, R, 0.3);
master();
const out = path.join(__dirname, '..', 'out', 'score.wav');
fs.mkdirSync(path.dirname(out), { recursive: true });
writeWav(out);
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1) + ' MB');
