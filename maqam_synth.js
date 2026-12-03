/* maqam_synth.js — مولّد صوت تركيبي بحقيقة معروفة (ground truth). لا يحتوي أي تسجيل حقيقي، فلا مشكلة حقوق.
   Seeded synthetic "singer" with vibrato, portamento, intonation error, plus optional drone / instrument / percussion / reverb / noise.
   Used by the in-app demo and by test_validation.js. SYNTHETIC audio only: results on it are a pipeline check, NOT proof of accuracy on real music. */
(function (root) {
  "use strict";
  const D = (typeof module !== "undefined" && module.exports) ? require("./maqam_data.js") : root.MAQAM_DATA;
  const SR = 16000;
  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const byId = id => D.maqamat.find(m => m.id === id);

  /* one phrase: random walk over the maqam's own degrees, ending on the tonic (qarar). returns notes [{c: cents above tonic, d: seconds}] */
  function makePhrase(R, degrees, nNotes, orn) {
    const pool = [];
    degrees.forEach(d => { if (d - 1200 >= -500) pool.push(d - 1200); });
    degrees.forEach(d => pool.push(d)); pool.push(1200);
    pool.sort((a, b) => a - b);
    let i = pool.indexOf(R() < 0.5 ? 0 : degrees[Math.min(degrees.length - 1, 2 + Math.floor(R() * 3))]); if (i < 0) i = pool.indexOf(0);
    const notes = [];
    for (let k = 0; k < nNotes; k++) {
      notes.push({ c: pool[i], d: 0.22 + R() * 0.5 });
      if (orn && R() < orn) notes.push({ c: pool[i] + [-100, -50, 50, 100, 150][Math.floor(R() * 5)], d: 0.08 + R() * 0.07 });   // out-of-scale grace note
      const r = R(), step = r < 0.6 ? 1 : r < 0.9 ? 2 : 3, dir = (R() < 0.5 ? -1 : 1);
      let j = i + dir * step; const toward = pool.indexOf(0);
      if (k > nNotes - 4) j = i + Math.sign(toward - i) * (R() < 0.6 ? 1 : 2);   // drift toward tonic near the end
      i = Math.max(0, Math.min(pool.length - 1, j));
    }
    notes.push({ c: 0, d: 0.9 + R() * 0.5 });   // qarar
    return notes;
  }

  /* spec: { seed, sections:[{id, tonicQ, phrases}], tuning (cents), timbre:'voice'|'drone'|'band'|'noisy', intonation (cents sd), restSec } */
  function synth(spec) {
    const R = rng(spec.seed || 1), tuning = spec.tuning || 0, intr = spec.intonation == null ? 8 : spec.intonation;
    const events = [], truth = []; let t = 0.5;
    spec.sections.forEach(sec => {
      const m = byId(sec.id), tonicC = (sec.tonicQ != null ? sec.tonicQ : m.tonicQ) * 50 + tuning;
      const sStart = t; if (sec.joined && events.length) t = events[events.length - 1].t1;   // melody continues with no pause
      for (let p = 0; p < sec.phrases; p++) {
        const notes = makePhrase(R, m.degrees, 7 + Math.floor(R() * 6), spec.ornament), pStart = t;
        notes.forEach(n => { const dev = (R() + R() + R() - 1.5) * 2 * intr * 0.8; events.push({ t0: t, t1: t + n.d, c: tonicC + n.c + dev }); t += n.d; });
        truth.push({ start: pStart, end: t, id: sec.id, tonicQ: sec.tonicQ != null ? sec.tonicQ : m.tonicQ, tonicCents: tonicC });
        t += (spec.restSec || 0.8) + R() * 0.5;
      }
      truth[truth.length - 1].sectionEnd = true;
    });
    const dur = t + 0.5, N = Math.ceil(dur * SR), x = new Float32Array(N);
    /* contour (cents above C4) and amplitude, smoothed → portamento */
    const cArr = new Float32Array(N), aArr = new Float32Array(N);
    let ev = 0, last = events[0].c;
    for (let i = 0; i < N; i++) {
      const ts = i / SR; while (ev < events.length - 1 && ts >= events[ev].t1) ev++;
      const e = events[ev], on = ts >= e.t0 && ts < e.t1; if (on) last = e.c; cArr[i] = last; aArr[i] = on ? 1 : 0;
    }
    const k1 = 1 - Math.exp(-1 / (0.03 * SR)), k2 = 1 - Math.exp(-1 / (0.012 * SR)); let sc = cArr[0], sa = 0;
    for (let i = 0; i < N; i++) { sc += k1 * (cArr[i] - sc); sa += k2 * (aArr[i] - sa); cArr[i] = sc; aArr[i] = sa; }
    /* octave-normalise so the voice sits ~ 120–330 Hz: tonic of each section placed by its own pitch class */
    const f4 = 261.6256, oct = c => { let f = f4 * Math.pow(2, c / 1200); while (f > 380) f /= 2; while (f < 120) f *= 2; return f; };
    const timb = spec.timbre || "voice", H = 14; let ph = 0, vph = 0;
    const formant = f => 0.35 + 1.0 * Math.exp(-0.5 * ((f - 700) / 450) ** 2) + 0.6 * Math.exp(-0.5 * ((f - 1800) / 600) ** 2);
    // keep each note in a fixed octave relative to the previous one: use continuous cents, then fold ONCE using the first note's octave
    const base = oct(events[0].c) / (f4 * Math.pow(2, events[0].c / 1200));
    for (let i = 0; i < N; i++) {
      const ts = i / SR, vib = Math.sin(2 * Math.PI * 5.4 * ts) * 14 * Math.min(1, Math.max(0, aArr[i] - 0.2)), f = base * f4 * Math.pow(2, (cArr[i] + vib) / 1200);
      ph += 2 * Math.PI * f / SR; let v = 0;
      for (let h = 1; h <= H; h++) { const fh = f * h; if (fh > 7000) break; v += Math.sin(h * ph + 0.3 * h) * formant(fh) / Math.pow(h, 1.1); }
      x[i] = v * aArr[i] * 0.25;
    }
    const tonicF = oct(events[0].c);
    if (timb === "drone" || timb === "band") {   // tanpura-like drone on the first tonic and its fifth
      const f0 = oct((spec.sections[0].tonicQ != null ? spec.sections[0].tonicQ : byId(spec.sections[0].id).tonicQ) * 50 + tuning) / 2;
      for (let i = 0; i < N; i++) { const ts = i / SR; x[i] += 0.07 * (Math.sin(2 * Math.PI * f0 * ts) + 0.6 * Math.sin(2 * Math.PI * f0 * 1.5 * ts) + 0.4 * Math.sin(2 * Math.PI * f0 * 2 * ts)); }
    }
    if (timb === "band") {   // instrument doubling the melody (default: octave above, 80 ms late, plucked decay) + percussion
      const I = Object.assign({ gain: 0.12, oct: 2, tempered: false, delay: 0.08, perc: true }, spec.inst || {});
      let ip = 0;
      for (let i = 0; i < N; i++) {
        const ts = i / SR - I.delay; if (ts < 0) continue;
        const j = Math.floor(ts * SR); let c = cArr[j]; if (I.tempered) c = Math.round(c / 100) * 100;   // 12-tone-tempered keyboard: no quarter-tones
        const f = I.oct * base * f4 * Math.pow(2, c / 1200); ip += 2 * Math.PI * f / SR;
        const ev2 = events.find(e => ts >= e.t0 && ts < e.t1); let env = 0;
        if (ev2) env = Math.exp(-(ts - ev2.t0) * 4) * 0.8 + 0.2;
        let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(h * ip) / (h * h * 0.6);
        x[i] += I.gain * v * env;
      }
      if (I.perc) for (let b = 0; b * 0.5 < dur; b++) { const s0 = Math.floor(b * 0.5 * SR); for (let k = 0; k < 400 && s0 + k < N; k++) x[s0 + k] += (R() * 2 - 1) * 0.18 * Math.exp(-k / 90) * (b % 2 ? 0.6 : 1); }
    }
    if (timb === "noisy" || timb === "band") {
      const lvl = timb === "noisy" ? 0.03 : 0.012; let lp = 0;
      for (let i = 0; i < N; i++) { lp += 0.2 * ((R() * 2 - 1) - lp); x[i] += lvl * (R() * 2 - 1) + lvl * 2 * lp; }
    }
    if (spec.reverb) {   // cheap multi-tap reverb
      const taps = [[0.037, 0.35], [0.083, 0.28], [0.131, 0.22], [0.197, 0.16], [0.283, 0.1]], y = Float32Array.from(x);
      for (const [d, g] of taps) { const o = Math.floor(d * SR); for (let i = o; i < N; i++) y[i] += g * x[i - o]; }
      x.set(y);
    }
    let mx = 0; for (let i = 0; i < N; i++) mx = Math.max(mx, Math.abs(x[i])); const g = 0.8 / (mx || 1); for (let i = 0; i < N; i++) x[i] *= g;
    return { x, dur, truth, spec, events };
  }

  /* presets */
  const presets = {
    modulation: seed => ({ seed, sections: [{ id: "رست", phrases: 4 }, { id: "بيات", phrases: 4 }, { id: "حجاز", phrases: 3 }, { id: "رست", phrases: 2 }], timbre: "voice", tuning: 0 }),
    modulationBand: seed => ({ seed, sections: [{ id: "نهاوند", phrases: 4 }, { id: "سيكاه", phrases: 3 }, { id: "صبا", phrases: 3 }, { id: "نهاوند", phrases: 3 }], timbre: "band", reverb: true, tuning: 14 })
  };

  function toWav(x) {   // 16-bit mono WAV bytes
    const n = x.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
    return buf;
  }
  const api = { synth, presets, toWav, rng, byId, SR };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MaqamSynth = api;
})(typeof self !== "undefined" ? self : this);
