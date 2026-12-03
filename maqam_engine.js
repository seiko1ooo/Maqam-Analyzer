/* maqam_engine.js — محرك تحليل المقامات / Arabic maqam analysis engine
   يعمل في المتصفح وفي Node (للاختبار). لا يعتمد على أي مكتبة خارجية.
   Pipeline:  samples(16 kHz mono) → pitch track (YIN | harmonic-salience) → cents → weighted pitch-class histogram (5-cent bins)
              → phrases (pauses / energy valleys) → per-phrase likelihood over (template × tonic) states
              → (a) INDEPENDENT per-phrase reading + confidence (+ "uncertain")
                (b) CONTEXT reading: Viterbi smoothing over phrases → sections, main maqam vs. passing modulation. */
(function (root) {
  "use strict";
  const D = (typeof module !== "undefined" && module.exports) ? require("./maqam_data.js") : root.MAQAM_DATA;
  const SR = 16000, HOP = 320, BIN = 5, NB = 240, FPS = SR / HOP;       // 20 ms frames
  const P = { GAP: 0.45, VALLEY_GAP: 0.2, MIN_PH: 2.5, MAX_PH: 14, MINM: 60, GAM: 0.25, PRIOR: 4,
              CONF_TEMP: 1 / 15,   // heuristic temperature of the posterior (NOT a calibrated probability; see README / validation)
              CONF_MIN: 0.5,
              SPLIT_MIN: 3, SPLIT_GAIN: 28, SM: 0, SMK: 2, COVER_MIN: 0.78, RUN_TONIC: 1, RUN_LAST: 2, RUN_SPLIT: 1, RUN_MIN: 12 };   // in-phrase maqam change: each part >= 3 s, fit gain over a single reading     // below this a phrase is labelled "uncertain"
  const mod = (a, n) => ((a % n) + n) % n;
  const circ = (a, b) => Math.abs(mod(a - b + 600, 1200) - 600);
  const tick = () => new Promise(r => setTimeout(r, 0));

  /* ---------------- templates ---------------- */
  const TPL = [];
  (function () {
    const seen = new Map();
    D.maqamat.forEach(m => {
      const key = m.degrees.join(",");
      if (seen.has(key)) { seen.get(key).aliases.push({ ar: m.ar, en: m.en, tonicQ: m.tonicQ }); return; }
      const t = Object.assign({}, m, { aliases: [{ ar: m.ar, en: m.en, tonicQ: m.tonicQ }] });
      seen.set(key, t); TPL.push(t);
    });
    TPL.forEach((t, i) => {
      t.idx = i;
      const second = mod(t.comps[1].rootQ * 50 - t.tonicQ * 50, 1200);
      const pts = t.degrees.map(d => [d, d === 0 ? 0.7 : d === 700 ? 0.6 : d === second ? 0.55 : 0.5]);
      const p = new Float64Array(NB);
      for (let b = 0; b < NB; b++) { let s = 0; for (const [c, w] of pts) { const z = circ(b * BIN, c) / 18; s += w * Math.exp(-0.5 * z * z); } p[b] = s; }
      let tot = 0; for (let b = 0; b < NB; b++) tot += p[b];
      t.lp = new Float64Array(NB); for (let b = 0; b < NB; b++) t.lp[b] = Math.log(0.98 * p[b] / tot + 0.02 / NB);
      t.color = D.famColor[t.family] || "#9aa";
    });
  })();
  function nameOf(t, bin, lang) {
    const al = t.aliases; if (al.length < 2) return al[0][lang];
    const m = al.filter(a => circ(bin * BIN, a.tonicQ * 50) < 30);
    return (m.length ? m : al).map(a => a[lang]).join(" / ");
  }
  function pcInfo(pcC) {
    let q = Math.round(pcC / 50); const dev = pcC - q * 50; q = mod(q, 24);
    const s = D.scale[q]; let west = s.west;
    if (west.includes(" / ")) { const p = west.split(" / "); west = (q === 12) ? p[0] : p[1]; }
    return { q, ar: west, en: s.en, east: s.east, dev: Math.round(dev) };
  }
  const tonicName = (bin, lang) => { const p = pcInfo(bin * BIN); return lang === "en" ? p.en : p.ar; };

  /* ---------------- FFT ---------------- */
  function makeFFT(N) {
    const lv = Math.log2(N), cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), rev = new Uint32Array(N);
    for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = Math.sin(2 * Math.PI * i / N); }
    for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < lv; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
    return function (re, im, inv) {
      for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= N; size <<= 1) {
        const half = size >> 1, step = N / size;
        for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
          const wr = cosT[k], wi = inv ? sinT[k] : -sinT[k], a = i + j, b = a + half;
          const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
      if (inv) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
    };
  }

  /* ---------------- pitch trackers (frame-based: the same code can later be fed by a microphone ring buffer) ---------------- */
  /* Frame t_i = i*HOP/SR is the CENTER of the analysis window. */
  async function trackYIN(x, fmin, fmax, prog) {
    const W = 1024, NFFT = 2048, fft = makeFFT(NFFT), tauMin = Math.floor(SR / fmax), tauMax = Math.floor(SR / fmin) + 1, L = W + tauMax + 2;
    const n = x.length, nF = Math.floor(n / HOP);
    const f0 = new Float32Array(nF).fill(NaN), conf = new Float32Array(nF), rms = new Float32Array(nF);
    const re = new Float64Array(NFFT), im = new Float64Array(NFFT), pr = new Float64Array(NFFT), pi = new Float64Array(NFFT);
    const cs = new Float64Array(L + 1), d = new Float64Array(tauMax + 2), cm = new Float64Array(tauMax + 2);
    for (let fi = 0; fi < nF; fi++) {
      if (prog && fi % 200 === 0) { prog(fi / nF); await tick(); }
      const s = fi * HOP - (W >> 1); re.fill(0); im.fill(0); let acc = 0;
      for (let j = 0; j < L; j++) { const k = s + j, v = (k >= 0 && k < n) ? x[k] : 0; im[j] = v; if (j < W) { re[j] = v; acc += v * v; } }
      rms[fi] = Math.sqrt(acc / W);
      if (rms[fi] < 1e-5) continue;
      cs[0] = 0; for (let j = 0; j < L; j++) cs[j + 1] = cs[j] + im[j] * im[j];
      fft(re, im, false);
      for (let k = 0; k < NFFT; k++) {
        const nk = (NFFT - k) & (NFFT - 1);
        const Ar = (re[k] + re[nk]) / 2, Ai = (im[k] - im[nk]) / 2, Xr = (im[k] + im[nk]) / 2, Xi = -(re[k] - re[nk]) / 2;
        pr[k] = Ar * Xr + Ai * Xi; pi[k] = Ar * Xi - Ai * Xr;
      }
      fft(pr, pi, true);
      const e1 = cs[W];
      for (let tau = 0; tau <= tauMax; tau++) { const v = e1 + (cs[W + tau] - cs[tau]) - 2 * pr[tau]; d[tau] = v > 0 ? v : 0; }
      cm[0] = 1; let run = 0;
      for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; cm[tau] = d[tau] * tau / (run + 1e-12); }
      let idx = -1;
      for (let tau = tauMin; tau < tauMax; tau++) if (cm[tau] < 0.2) { idx = tau; break; }
      if (idx >= 0) { while (idx + 1 < tauMax && cm[idx + 1] < cm[idx]) idx++; }
      else { let best = 9; for (let tau = tauMin; tau < tauMax; tau++) if (cm[tau] < best) { best = cm[tau]; idx = tau; } }
      const ti = Math.min(Math.max(idx, 1), tauMax - 1), a = cm[ti - 1], b = cm[ti], c = cm[ti + 1], den = a - 2 * b + c;
      let sh = Math.abs(den) > 1e-12 ? 0.5 * (a - c) / den : 0; sh = Math.max(-1, Math.min(1, sh));
      f0[fi] = SR / (ti + sh); conf[fi] = 1 - b;
    }
    return { f0, conf, rms, kind: "yin" };
  }

  /* dominant-melody tracker for polyphonic mixes: harmonic-sum salience over log-spaced candidates */
  async function trackHarmonic(x, fmin, fmax, prog) {
    const N = 4096, df = SR / N, fft = makeFFT(N), n = x.length, nF = Math.floor(n / HOP);
    const NC = Math.floor(1200 * Math.log2(fmax / fmin) / 10), HN = 10, ALPHA = 0.8;
    const cand = new Float64Array(NC); for (let c = 0; c < NC; c++) cand[c] = fmin * Math.pow(2, c * 10 / 1200);
    const idx = new Int32Array(NC * HN).fill(-1);
    for (let c = 0; c < NC; c++) for (let h = 0; h < HN; h++) { const f = cand[c] * (h + 1); if (f < SR / 2 * 0.95) idx[c * HN + h] = Math.round(f / df); }
    const hw = new Float64Array(N); for (let i = 0; i < N; i++) hw[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const re = new Float64Array(N), im = new Float64Array(N), M = new Float64Array(N / 2 + 1), Pk = new Float64Array(N / 2 + 1);
    const f0 = new Float32Array(nF).fill(NaN), sal = new Float32Array(nF), rms = new Float32Array(nF);
    for (let fi = 0; fi < nF; fi++) {
      if (prog && fi % 150 === 0) { prog(fi / nF); await tick(); }
      const s = fi * HOP - (N >> 1); let acc = 0;
      for (let i = 0; i < N; i++) { const k = s + i, v = (k >= 0 && k < n) ? x[k] : 0; re[i] = v * hw[i]; im[i] = 0; acc += v * v; }
      rms[fi] = Math.sqrt(acc / N); if (rms[fi] < 1e-5) continue;
      fft(re, im, false);
      let mx = 0; for (let k = 0; k <= N / 2; k++) { M[k] = Math.hypot(re[k], im[k]); if (M[k] > mx) mx = M[k]; }
      for (let k = 0; k <= N / 2; k++) M[k] = Math.log1p(M[k] / (mx + 1e-12) * 1000);
      Pk.fill(0); for (let k = 1; k < N / 2; k++) if (M[k] > M[k - 1] && M[k] >= M[k + 1]) Pk[k] = M[k];
      let best = 0, bc = 0;
      for (let c = 0; c < NC; c++) {
        let v = 0, wgt = 1;
        for (let h = 0; h < HN; h++, wgt *= ALPHA) { const k = idx[c * HN + h]; if (k < 1) break; v += wgt * Math.max(Pk[k - 1], Pk[k], Pk[k + 1]); }
        if (v > best) { best = v; bc = c; }
      }
      sal[fi] = best;
      let bh = 0, bv = -1, bk = 0;
      for (let h = 0; h < 3; h++) { const k0 = idx[bc * HN + h]; if (k0 < 1) break; for (let k = k0 - 1; k <= k0 + 1; k++) if (Pk[k] > bv) { bv = Pk[k]; bh = h; bk = k; } }
      if (bk < 1) { f0[fi] = cand[bc]; continue; }
      const a = M[bk - 1], b = M[bk], c = M[bk + 1], den = a - 2 * b + c, dd = Math.abs(den) > 1e-12 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
      const fr = (bk + dd) * df / (bh + 1);
      f0[fi] = Math.abs(1200 * Math.log2(fr / cand[bc])) < 40 ? fr : cand[bc];
    }
    const sv = Array.from(sal).filter(v => v > 0).sort((a, b) => a - b);
    const thr = sv.length ? sv[Math.floor(0.25 * sv.length)] : 0, top = sv.length ? sv[Math.floor(0.9 * sv.length)] : 1;
    const conf = new Float32Array(nF); for (let i = 0; i < nF; i++) conf[i] = sal[i] >= thr && sal[i] > 0 ? Math.min(1, 0.5 + 0.5 * sal[i] / top) : 0;
    return { f0, conf, rms, kind: "harmonic" };
  }

  /* cents above C (A4 = 440 Hz), voiced mask, median smoothing, stability weight */
  function cleanPitch(p) {
    const { f0, conf, rms } = p, n = f0.length;
    const sorted = Float32Array.from(rms).sort(); const p95 = n ? sorted[Math.floor(0.95 * (n - 1))] : 0;
    const thr = Math.max(1e-4, 0.04 * p95);
    const c0 = new Float32Array(n).fill(NaN);
    for (let i = 0; i < n; i++) if (conf[i] > 0 && rms[i] > thr && isFinite(f0[i])) c0[i] = 1200 * Math.log2(f0[i] / 440) + 900;
    const cents = new Float32Array(n).fill(NaN);
    let i = 0;
    while (i < n) {
      if (isNaN(c0[i])) { i++; continue; }
      let j = i; while (j < n && !isNaN(c0[j])) j++;
      if (j - i >= 3) for (let k = i; k < j; k++) {
        const a = c0[Math.max(k - 1, i)], b = c0[k], c = c0[Math.min(k + 1, j - 1)];
        cents[k] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
      }
      i = j;
    }
    /* vibrato / jitter removal: mean over ±SM frames inside each voiced run (a window of about one vibrato period), so a wobbling held note is one note, not a smear across its neighbours */
    if (P.SM > 0) {
      const sm = Float32Array.from(cents); let a = 0;
      while (a < n) { if (isNaN(cents[a])) { a++; continue; } let b = a; while (b < n && !isNaN(cents[b])) b++;
        for (let k = a; k < b; k++) { const lo = Math.max(a, k - P.SM), hi = Math.min(b - 1, k + P.SM); let t = 0; for (let m = lo; m <= hi; m++) t += cents[m]; sm[k] = t / (hi - lo + 1); }
        a = b; }
      for (let k = 0; k < n; k++) cents[k] = sm[k];
    }
    const w = new Float32Array(n), K = P.SM > 0 ? P.SMK : 2;
    for (let k = 0; k < n; k++) {
      if (isNaN(cents[k])) continue;
      const lo = k - K, hi = k + K;
      if (lo < 0 || hi >= n || isNaN(cents[lo]) || isNaN(cents[hi])) { w[k] = 0.3 * Math.max(0, Math.min(1, conf[k])); continue; }
      const st = Math.abs(cents[hi] - cents[lo]);
      w[k] = (st < 30 ? 1 : st < 80 ? 0.25 : 0.03) * Math.max(0, Math.min(1, conf[k]));
    }
    return { cents, w, rms, hop: HOP, sr: SR };
  }

  /* Clean solo voice/instrument → YIN. Otherwise (mix) → dominant-melody tracker. */
  async function getTrack(x, fmin, prog) {
    fmin = fmin || 80;
    const raw = await trackYIN(x, fmin, 900, f => prog && prog(0.45 * f, "yin"));
    let v = 0; for (let i = 0; i < raw.f0.length; i++) if (raw.conf[i] > 0.75 && isFinite(raw.f0[i])) v++;
    const frac = v / Math.max(1, raw.f0.length);
    let use = raw, kind = "yin";
    if (frac >= 0.35) { for (let i = 0; i < raw.conf.length; i++) if (raw.conf[i] <= 0.75) raw.conf[i] = 0; }
    else { use = await trackHarmonic(x, fmin, 900, f => prog && prog(0.45 + 0.5 * f, "harmonic")); kind = "harmonic"; }
    const tr = cleanPitch(use); tr.kind = kind; tr.cleanFrac = frac; return tr;
  }

  /* ---------------- histogram / ranking ---------------- */
  function hist(cents, w, a, b) {
    const H = new Float64Array(NB);
    for (let i = a; i <= b; i++) if (!isNaN(cents[i]) && w[i] > 0) H[Math.round(mod(cents[i], 1200) / BIN) % NB] += w[i];
    return H;
  }
  const sum = H => { let s = 0; for (let i = 0; i < H.length; i++) s += H[i]; return s; };
  function smooth(H, sg) {
    const out = new Float64Array(NB), R = Math.ceil(sg * 3);
    for (let b = 0; b < NB; b++) { let s = 0, ws = 0; for (let k = -R; k <= R; k++) { const w = Math.exp(-0.5 * (k / sg) ** 2); s += w * H[mod(b + k, NB)]; ws += w; } out[b] = s / ws; }
    return out;
  }
  function scoresAll(Hn, lp) {
    const out = new Float64Array(NB);
    for (let t = 0; t < NB; t++) { let s = 0; for (let b = 0; b < NB; b++) if (Hn[b]) s += Hn[b] * lp[(b - t + NB) % NB]; out[t] = s; }
    return out;
  }
  function argmaxBin(H) { let am = 0; for (let b = 1; b < NB; b++) if (H[b] > H[am]) am = b; return am; }
  /* last stable pitch class of a span (the cadence / qarar) */
  function qararOf(cents, w, a, b, tailFrames) {
    let last = -1; for (let i = b; i >= a; i--) if (!isNaN(cents[i]) && w[i] > 0.3) { last = i; break; }
    if (last < 0) return null;
    const H = smooth(hist(cents, w, Math.max(a, last - tailFrames), last), 2);
    return sum(H) > 0 ? argmaxBin(H) * BIN : null;
  }
  const canonTonic = (T, tb) => T.aliases.some(a => circ(tb * BIN, a.tonicQ * 50) < 30);
  const sigOf = (ti, bin) => [...new Set(TPL[ti].degrees.map(d => mod(bin * BIN + d, 1200)))].sort((a, b) => a - b).join(",");

  function rankGlobal(H, qpc) {
    const tot = sum(H), Hn = H.map(v => v / tot), rows = [];
    const qb = new Float64Array(NB); if (qpc != null) for (let b = 0; b < NB; b++) qb[b] = 0.08 * Math.exp(-0.5 * (circ(b * BIN, qpc) / 25) ** 2);
    for (const t of TPL) {
      const sc = scoresAll(Hn, t.lp); let best = -1e9, bt = 0;
      for (let b = 0; b < NB; b++) {
        const canon = 0.01 * Math.exp(-0.5 * (circ(b * BIN, t.tonicQ * 50) / 25) ** 2);
        const v = sc[b] + qb[b] + canon - (t.kind === "branch" ? 0.01 : 0);
        if (v > best) { best = v; bt = b; }
      }
      rows.push({ t, ti: t.idx, bin: bt, score: best });
    }
    rows.sort((a, b) => b.score - a.score);
    const mx = rows[0].score; let z = 0; rows.forEach(r => { r.p = Math.exp((r.score - mx) / 0.08); z += r.p; }); rows.forEach(r => r.p /= z);
    const groups = new Map();
    rows.forEach(r => { const k = sigOf(r.ti, r.bin); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const out = [];
    groups.forEach(g => {
      const pref = r => r.score + (circ(r.bin * BIN, r.t.tonicQ * 50) < 30 ? 0.04 : 0) + (r.t.kind === "base" ? 0.03 : 0);
      const rep = g.slice().sort((x, y) => pref(y) - pref(x))[0];
      rep.p = g.reduce((a, r) => a + r.p, 0); rep.same = g.filter(r => r !== rep); out.push(rep);
    });
    out.sort((x, y) => y.p - x.p);
    return out;
  }

  /* ---------------- state space (template × 24 tonic positions on the recording's own tuning grid) ---------------- */
  const stCache = {};
  function getStates(gOff) {
    if (stCache[gOff]) return stCache[gOff];
    const st = []; for (let ti = 0; ti < TPL.length; ti++) for (let k = 0; k < 24; k++) st.push({ ti, tb: (gOff + 10 * k) % NB });
    const n = st.length, R = new Float64Array(n * NB), gmap = new Map(), groups = [];
    st.forEach((s, i) => {
      const lp = TPL[s.ti].lp; for (let b = 0; b < NB; b++) R[i * NB + b] = lp[(b - s.tb + NB) % NB];
      const key = sigOf(s.ti, s.tb); if (!gmap.has(key)) { gmap.set(key, groups.length); groups.push([]); }
      s.g = gmap.get(key); groups[s.g].push(i);
    });
    return (stCache[gOff] = { st, n, R, groups });
  }
  function llStates(SS, H, m) {
    const ll = new Float64Array(SS.n), nz = []; for (let b = 0; b < NB; b++) if (H[b]) nz.push(b);
    for (let s = 0; s < SS.n; s++) { let a = 0; const o = s * NB; for (const b of nz) a += H[b] * SS.R[o + b]; ll[s] = a / m; }
    return ll;
  }
  /* posterior over pitch-SET groups: which notes are in use (names of equal sets are resolved separately) */
  function groupPosterior(SS, ll, m) {
    const gs = SS.groups.map((mem, g) => { let b = -1e9, bi = 0; for (const si of mem) if (ll[si] > b) { b = ll[si]; bi = si; } return { g, score: b, rep: bi }; });
    let mx = -1e9; gs.forEach(x => { if (x.score > mx) mx = x.score; });
    let z = 0; gs.forEach(x => { x.p = Math.exp((x.score - mx) * m * P.CONF_TEMP); z += x.p; }); gs.forEach(x => x.p /= z);
    gs.sort((a, b) => b.p - a.p); return gs;
  }
  /* choose the NAME among members with identical notes (e.g. Nahawand on C ≡ Ajam on E♭): cadence, canonical tonic, context */
  function nameSelect(SS, g, ll, m, qpc, ref, gi) {
    const sc = [];
    for (const si of SS.groups[g]) {
      const st = SS.st[si], T = TPL[st.ti];
      const plausible = T.kind === "base" || canonTonic(T, st.tb);
      let v = P.GAM * m * ll[si];
      if (qpc != null && circ(qpc, st.tb * BIN) < 30 && plausible && (!ref || circ(qpc, ref.tb * BIN + 700) >= 30)) v += 6;
      if (ref && ref.ti === st.ti && ref.tb === st.tb) v += 3;
      if (si === gi) v += 2;
      if (canonTonic(T, st.tb)) v += 1;
      if (T.kind === "branch") v -= plausible ? 1 : 12;
      sc.push([si, v]);
    }
    let best = sc[0]; for (const s of sc) if (s[1] > best[1]) best = s;
    let z = 0; sc.forEach(s => z += Math.exp((s[1] - best[1]) / 2));
    return { si: best[0], nameConf: 1 / z };
  }

  /* ---------------- phrases ---------------- */
  function findPhrases(tr) {
    const { cents, rms } = tr, n = cents.length;
    if (!n) return [];
    const voiced = new Uint8Array(n); for (let i = 0; i < n; i++) voiced[i] = isNaN(cents[i]) ? 0 : 1;
    const k5 = Math.round(0.1 * FPS), env = new Float32Array(n), pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + rms[i];
    for (let i = 0; i < n; i++) env[i] = (pre[Math.min(n, i + k5 + 1)] - pre[Math.max(0, i - k5)]) / (Math.min(n, i + k5 + 1) - Math.max(0, i - k5));
    const pe = new Float64Array(n + 1); for (let i = 0; i < n; i++) pe[i + 1] = pe[i] + env[i];
    const H = Math.round(1.5 * FPS), valley = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - H), b = Math.min(n, i + H + 1), lm = (pe[b] - pe[a]) / (b - a); valley[i] = env[i] < 0.4 * lm ? 1 : 0; }
    const bnd = [];
    const runs = (mask, minLen) => { let i = 0; while (i < n) { if (!mask[i]) { i++; continue; } let j = i; while (j < n && mask[j]) j++; if (j - i >= minLen && i > 0 && j < n) bnd.push((i + j) >> 1); i = j; } };
    runs(voiced.map(v => 1 - v), Math.round(P.GAP * FPS));
    runs(valley, Math.round(P.VALLEY_GAP * FPS));
    bnd.sort((a, b) => a - b);
    let spans = []; let s = 0;
    for (const bd of [...bnd, n]) { spans.push([s, bd - 1]); s = bd; }
    spans = spans.map(([a, b]) => { while (a < b && !voiced[a]) a++; while (b > a && !voiced[b]) b--; return [a, b]; }).filter(([a, b]) => { let c = 0; for (let i = a; i <= b; i++) c += voiced[i]; return c >= 10; });
    let ch = true;
    while (ch && spans.length > 1) {
      ch = false;
      for (let k = 0; k < spans.length; k++) {
        if ((spans[k][1] - spans[k][0]) / FPS < P.MIN_PH) {
          const gl = k > 0 ? spans[k][0] - spans[k - 1][1] : 1e9, gr = k < spans.length - 1 ? spans[k + 1][0] - spans[k][1] : 1e9;
          const j = gl <= gr ? k - 1 : k + 1, a = Math.min(k, j), b = Math.max(k, j);
          spans[a] = [spans[a][0], spans[b][1]]; spans.splice(b, 1); ch = true; break;
        }
      }
    }
    const out = [];
    const split = (a, b) => {
      if ((b - a) / FPS <= P.MAX_PH) { out.push([a, b]); return; }
      const lo = a + Math.round(0.35 * (b - a)), hi = a + Math.round(0.65 * (b - a)); let c = lo, m = 1e9;
      for (let i = lo; i <= hi; i++) if (env[i] < m) { m = env[i]; c = i; }
      split(a, c - 1); split(c, b);
    };
    spans.forEach(([a, b]) => split(a, b));
    return out;
  }

  /* a phrase whose melody moves to another maqam without any pause: find the cut (if any) where two readings fit much better than one */
  function splitPoints(SS, cents, w, a, b, depth) {
    const minF = Math.round(P.SPLIT_MIN * FPS), step = Math.round(0.2 * FPS);
    if (depth > 1 || b - a < 2 * minF) return [];
    const Hw = hist(cents, w, a, b), mW = sum(Hw); if (mW < 2 * P.MINM) return [];
    const best = (H, m) => { const ll = llStates(SS, H, m); let mx = -1e9; for (let i = 0; i < ll.length; i++) if (ll[i] > mx) mx = ll[i]; return { ll, mx }; };
    const W = best(Hw, mW); let bestCut = null;
    for (let c = a + minF; c <= b - minF; c += step) {
      const HL = hist(cents, w, a, c - 1), HR = hist(cents, w, c, b), mL = sum(HL), mR = sum(HR);
      if (mL < P.MINM || mR < P.MINM) continue;
      const L = best(HL, mL), R = best(HR, mR), gain = P.GAM * (mL * L.mx + mR * R.mx - mW * W.mx);
      if (gain < P.SPLIT_GAIN || (bestCut && gain <= bestCut.gain)) continue;
      const pl = groupPosterior(SS, L.ll, mL), pr = groupPosterior(SS, R.ll, mR);
      if (pl[0].g === pr[0].g) continue;
      bestCut = { c, gain };
    }
    if (!bestCut) return [];
    return [...splitPoints(SS, cents, w, a, bestCut.c - 1, depth + 1), bestCut.c, ...splitPoints(SS, cents, w, bestCut.c, b, depth + 1)];
  }
  function readSpan(SS, cents, w, a, b, tail) {
    const H = hist(cents, w, a, b), m = sum(H), q = qararOf(cents, w, a, b, tail), ll = llStates(SS, H, m), post = groupPosterior(SS, ll, m);
    const ns = nameSelect(SS, post[0].g, ll, m, q, null, -1), st = SS.st[ns.si];
    return { a, b, start: a / FPS, end: b / FPS, local: { ti: st.ti, tb: st.tb, conf: post[0].p, nameConf: ns.nameConf, uncertain: post[0].p < P.CONF_MIN } };
  }

  /* ---------------- analysis of one lane ---------------- */
  function summarize(tr, dur, opt) {
    opt = opt || {}; const penalty = opt.penalty == null ? 10 : opt.penalty;
    const { cents, w } = tr, n = cents.length, H = hist(cents, w, 0, n - 1);
    if (sum(H) < 50) return null;
    const qpc = qararOf(cents, w, 0, n - 1, Math.round(3 * FPS));
    const rank = rankGlobal(H, qpc), top = rank[0], gOff = top.bin % 10, SS = getStates(gOff);
    const gi = SS.st.findIndex(s => s.ti === top.ti && s.tb === top.bin);
    const spans = findPhrases(tr), Pn = spans.length, S = SS.n;
    if (!Pn) return null;
    const phrases = [], E = new Float64Array(Pn * S), tail = Math.round(1.2 * FPS);
    for (let p = 0; p < Pn; p++) {
      const [a, b] = spans[p], Hp = hist(cents, w, a, b), m = sum(Hp), q = qararOf(cents, w, a, b, tail);
      const ph = { a, b, start: a / FPS, end: b / FPS, mass: m, qpc: q, unclear: m < P.MINM, H: Hp };
      if (!ph.unclear) {
        const ll = llStates(SS, Hp, m); ph.ll = ll;
        for (let s = 0; s < S; s++) E[p * S + s] = P.GAM * m * ll[s];
        E[p * S + gi] += P.PRIOR;
        const post = groupPosterior(SS, ll, m);
        const alts = post.slice(0, 3).map(x => { const ns = nameSelect(SS, x.g, ll, m, q, null, -1); const st = SS.st[ns.si]; return { ti: st.ti, tb: st.tb, p: x.p, nameConf: ns.nameConf }; });
        const t0 = alts[0];
        ph.local = { ti: t0.ti, tb: t0.tb, conf: t0.p, nameConf: t0.nameConf, alts, uncertain: t0.p < P.CONF_MIN };
        ph.post = post;
      } else ph.local = null;
      if (!ph.unclear) {
        const cuts = splitPoints(SS, cents, w, a, b, 0);
        if (cuts.length) { const edges = [a, ...cuts, b + 1]; ph.parts = []; for (let k = 0; k < edges.length - 1; k++) { const pa = edges[k], pb = edges[k + 1] - 1, r = readSpan(SS, cents, w, pa, pb, tail); if (k > 0) r.start = ph.parts[k - 1].end; ph.parts.push(r); } for (let k = 0; k < ph.parts.length - 1; k++) ph.parts[k].end = ph.parts[k + 1].start; ph.parts[ph.parts.length - 1].end = ph.end; }
      }
      phrases.push(ph);
    }
    /* context reading: Viterbi over phrases with a prior toward the whole-track reading */
    if (Pn) {
      let dp = Float64Array.from(E.subarray(0, S)); const back = new Int32Array(Pn * S);
      for (let p = 1; p < Pn; p++) {
        let bi = 0; for (let s = 1; s < S; s++) if (dp[s] > dp[bi]) bi = s;
        const sw = dp[bi] - penalty, nd = new Float64Array(S);
        for (let s = 0; s < S; s++) { if (dp[s] >= sw) { back[p * S + s] = s; nd[s] = dp[s] + E[p * S + s]; } else { back[p * S + s] = bi; nd[s] = sw + E[p * S + s]; } }
        dp = nd;
      }
      const path = new Int32Array(Pn); let bi = 0; for (let s = 1; s < S; s++) if (dp[s] > dp[bi]) bi = s; path[Pn - 1] = bi;
      for (let p = Pn - 1; p > 0; p--) path[p - 1] = back[p * S + path[p]];
      let prev = null;
      for (let p = 0; p < Pn; p++) {
        const ph = phrases[p], vs = SS.st[path[p]];
        if (ph.unclear) { ph.ctx = prev ? { ti: prev.ti, tb: prev.tb, inherited: true } : { ti: vs.ti, tb: vs.tb, inherited: true }; continue; }
        const ns = nameSelect(SS, vs.g, ph.ll, ph.mass, ph.qpc, prev || SS.st[gi], gi), st = SS.st[ns.si];
        const pg = ph.post && ph.post.find(x => x.g === st.g); ph.ctx = { ti: st.ti, tb: st.tb, nameConf: ns.nameConf, conf: pg ? pg.p : 0 }; prev = st;
      }
      /* run-level tonic resolution: consecutive phrases that share one note-set are one stretch of music; the tonic (name) is chosen from the cadences of the whole stretch, not phrase by phrase (a phrase that happens to end off the tonic would otherwise fall back to a canonical default) */
      if (P.RUN_TONIC) {
        let p0 = 0;
        while (p0 < Pn) {
          const g = SS.st[path[p0]].g; let p1 = p0; while (p1 + 1 < Pn && SS.st[path[p1 + 1]].g === g) p1++;
          const idx = []; for (let p = p0; p <= p1; p++) if (!phrases[p].unclear) idx.push(p);
          /* same note-set but the cadences move to another tonic (Nahawand on C → Lami on D, Kurd on D → Ajam on B♭): cut the stretch there. Each cadence votes for the tonic it lands on; phrases without a cadence on a tonic join the NEXT vote (their cadence comes later); every piece must last >= RUN_MIN s. */
          const segs = [];
          if (P.RUN_SPLIT && idx.length > 1) {
            const votes = []; idx.forEach((p, k) => { const q = phrases[p].qpc; if (q == null) return; const m = SS.groups[g].filter(si => { const st = SS.st[si], T = TPL[st.ti]; return circ(q, st.tb * BIN) < 30 && (T.kind === "base" || canonTonic(T, st.tb)); }); if (m.length) votes.push({ k, tb: SS.st[m[0]].tb }); });
            let cur = [], vi = 0;
            idx.forEach((p, k) => { cur.push(p); const v = votes.find(x => x.k === k); if (v) { const nx = votes[votes.indexOf(v) + 1]; if (nx && circ(nx.tb * BIN, v.tb * BIN) >= 30) { segs.push(cur); cur = []; } } });
            if (cur.length) segs.push(cur);
            for (let i = 0; i < segs.length;) { const dur = x => phrases[x[x.length - 1]].end - phrases[x[0]].start; if (segs.length > 1 && dur(segs[i]) < P.RUN_MIN) { if (i + 1 < segs.length) segs.splice(i, 2, segs[i].concat(segs[i + 1])); else segs.splice(i - 1, 2, segs[i - 1].concat(segs[i])); } else i++; }
          }
          if (!segs.length) segs.push(idx);
          for (const sg of segs) if (sg.length > 1) {
            const idx = sg, sc = [];
            for (const si of SS.groups[g]) {
              const st = SS.st[si], T = TPL[st.ti], plausible = T.kind === "base" || canonTonic(T, st.tb);
              let v = 0; idx.forEach((p, k) => { const q = phrases[p].qpc; if (q != null && circ(q, st.tb * BIN) < 30 && plausible) v += 6 * (k === idx.length - 1 ? P.RUN_LAST : 1); });
              if (si === gi) v += 2; if (canonTonic(T, st.tb)) v += 1; if (T.kind === "branch") v -= plausible ? 1 : 12;
              sc.push([si, v]);
            }
            let best = sc[0]; for (const x of sc) if (x[1] > best[1]) best = x;
            let z = 0; sc.forEach(x => z += Math.exp((x[1] - best[1]) / 2)); const st = SS.st[best[0]];
            idx.forEach(p => { const pg = phrases[p].post && phrases[p].post.find(x => x.g === st.g); phrases[p].ctx = { ti: st.ti, tb: st.tb, nameConf: 1 / z, conf: pg ? pg.p : (phrases[p].ctx ? phrases[p].ctx.conf : 0) }; });
          }
          p0 = p1 + 1;
        }
      }
    }
    /* musical detail of each phrase relative to its context tonic */
    phrases.forEach(ph => { if (!ph.ctx) return; ph.degrees = detectedDegrees(ph.H, ph.ctx.tb * BIN, TPL[ph.ctx.ti]); delete ph.ll; });
    /* sections = runs of identical context state; boundaries on the pause between phrases */
    const dur2 = dur, sections = [];
    phrases.forEach((ph, i) => {
      const a = i === 0 ? 0 : (phrases[i - 1].end + ph.start) / 2, b = i === Pn - 1 ? dur2 : (ph.end + phrases[i + 1].start) / 2;
      const L = sections[sections.length - 1];
      if (L && L.ti === ph.ctx.ti && L.tb === ph.ctx.tb) { L.end = b; L.last = i; } else sections.push({ ti: ph.ctx.ti, tb: ph.ctx.tb, start: a, end: b, first: i, last: i });
    });
    /* time per state → main maqam; others are modulation (long) or passing (short) */
    const tot = new Map(); phrases.forEach(ph => { const k = ph.ctx.ti + ":" + ph.ctx.tb; tot.set(k, (tot.get(k) || 0) + (ph.end - ph.start)); });
    let mainKey = null, mt = -1; tot.forEach((v, k) => { if (v > mt) { mt = v; mainKey = k; } });
    const voicedTot = [...tot.values()].reduce((a, b) => a + b, 0) || 1;
    sections.forEach(sg => {
      const k = sg.ti + ":" + sg.tb, nPh = sg.last - sg.first + 1, secDur = phrases.slice(sg.first, sg.last + 1).reduce((a, p) => a + p.end - p.start, 0);
      sg.nPh = nPh; sg.role = k === mainKey ? "main" : (nPh >= 3 && secDur >= 0.12 * voicedTot) ? "modulation" : "passing";
      let Hs = new Float64Array(NB); for (let i = sg.first; i <= sg.last; i++) { const h = phrases[i].H; for (let b = 0; b < NB; b++) Hs[b] += h[b]; }
      const m = sum(Hs);
      if (m < 30) { sg.conf = 0; sg.uncertain = true; return; }
      const ll = llStates(SS, Hs.map(v => v / m), 1), post = groupPosterior(SS, ll, m), mine = sigOf(sg.ti, sg.tb);
      sg.conf = post.reduce((a, x) => a + (sigOf(SS.st[x.rep].ti, SS.st[x.rep].tb) === mine ? x.p : 0), 0);
      sg.uncertain = sg.conf < P.CONF_MIN;
    });
    /* diffuse-pitch guard: when the pitches smear (heavy glides, vibrato, noise) a dense template such as Saba wins by default. If too little of the pitch mass sits on the notes of the best reading, say so instead of naming a maqam with confidence. */
    const cover = (() => { const T = TPL[top.ti], ton = top.bin * BIN; let m = 0, inn = 0; for (let b = 0; b < NB; b++) { m += H[b]; const c = b * BIN; let d = 1e9; for (const dg of T.degrees) { const x = Math.abs(mod(c - ton - dg + 600, 1200) - 600); if (x < d) d = x; } if (d <= 40) inn += H[b]; } return m ? inn / m : 0; })();
    const diffuse = cover < P.COVER_MIN; if (diffuse) sections.forEach(sg => { sg.uncertain = true; });
    const main = mainKey ? { ti: +mainKey.split(":")[0], tb: +mainKey.split(":")[1], seconds: mt } : null;
    phrases.forEach(ph => { delete ph.post; });
    const transitions = []; for (let i = 1; i < sections.length; i++) transitions.push({ t: sections[i].start, from: sections[i - 1], to: sections[i] });
    return { tr, H, rank, top, qpc, phrases, sections, main, transitions, dur, gOff, cover, diffuse,
             voiced: (() => { let v = 0; for (let i = 0; i < n; i++) if (!isNaN(cents[i])) v++; return v / FPS; })() };
  }

  function detectedDegrees(H, tonicCents, tpl) {
    const Hs = smooth(H, 2), m = sum(Hs); if (m <= 0) return [];
    const ext = new Float64Array(3 * NB); for (let i = 0; i < 3 * NB; i++) ext[i] = Hs[i % NB];
    const mx = Math.max(...Hs), out = [];
    for (let p = NB; p < 2 * NB; p++) {
      let isPk = true; for (let k = -6; k <= 6; k++) if (ext[p + k] > ext[p]) { isPk = false; break; }
      if (!isPk || ext[p] < 0.06 * mx) continue;
      const rel = mod(p * BIN - tonicCents, 1200), ideal = tpl.degrees.concat([1200]).reduce((a, d) => circ(rel, d % 1200) < circ(rel, a % 1200) ? d : a, 0);
      const dev = mod(rel - ideal % 1200 + 600, 1200) - 600;
      out.push({ rel: Math.round(rel), degree: ideal % 1200, dev: Math.round(dev), share: ext[p] / m, quarter: (ideal % 100) === 50, off: Math.abs(dev) > 35 });
    }
    return out.sort((a, b) => b.share - a.share).slice(0, 10);
  }

  /* instrument-only lane: remove frames where the vocal stem is active */
  function maskTrack(tm, tv) {
    const n = Math.min(tm.cents.length, tv.cents.length), act = new Uint8Array(n), dil = Math.round(0.4 * FPS);
    for (let i = 0; i < n; i++) if (!isNaN(tv.cents[i])) for (let k = Math.max(0, i - dil); k <= Math.min(n - 1, i + dil); k++) act[k] = 1;
    const c = Float32Array.from(tm.cents.subarray(0, n)), w = Float32Array.from(tm.w.subarray(0, n));
    for (let i = 0; i < n; i++) if (act[i]) { c[i] = NaN; w[i] = 0; }
    return { cents: c, w, rms: tm.rms.subarray(0, n), hop: HOP, sr: SR, kind: tm.kind };
  }

  /* min/max peaks per 10 ms for the waveform display */
  function wavePeaks(x, perSec) {
    perSec = perSec || 100; const step = SR / perSec, n = Math.ceil(x.length / step), mn = new Float32Array(n), mx = new Float32Array(n);
    for (let i = 0; i < n; i++) { let lo = 0, hi = 0; const a = Math.floor(i * step), b = Math.min(x.length, Math.floor((i + 1) * step)); for (let k = a; k < b; k++) { const v = x[k]; if (v < lo) lo = v; if (v > hi) hi = v; } mn[i] = lo; mx[i] = hi; }
    return { mn, mx, perSec };
  }

  async function analyze(x, opt) {
    opt = opt || {};
    const tr = await getTrack(x, opt.fmin || 80, opt.progress);
    return summarize(tr, x.length / SR, opt);
  }

  const api = { cleanPitch, SR, HOP, BIN, NB, FPS, P, TPL, D, nameOf, pcInfo, tonicName, getTrack, summarize, analyze, maskTrack, wavePeaks, sigOf, mod, circ, findPhrases };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MaqamEngine = api;
})(typeof self !== "undefined" ? self : this);
