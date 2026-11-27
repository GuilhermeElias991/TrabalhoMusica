/*
 * features.js — extração de características de áudio (sem dependências).
 *
 * - FFT radix-2
 * - detecção do ataque (onset) da nota/acorde
 * - cromagrama (energia por classe de altura: C, C#, D, ... B)
 * - espectrograma em escala logarítmica de frequência, usado como
 *   IMAGEM de entrada para o modelo do Teachable Machine.
 *
 * Funciona no navegador (window.ChordFeatures) e no Node (require).
 */
(function (root) {
  'use strict';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  // ---------------------------------------------------------------- FFT
  const hannCache = new Map();
  function hann(n) {
    let w = hannCache.get(n);
    if (!w) {
      w = new Float64Array(n);
      for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
      hannCache.set(n, w);
    }
    return w;
  }

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      const half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const xr = re[b] * cr - im[b] * ci;
          const xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = t;
        }
      }
    }
  }

  /** Espectro de magnitude de um quadro de `n` amostras a partir de `start`. */
  function magnitudeSpectrum(samples, start, n, out) {
    const w = hann(n);
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const idx = start + i;
      re[i] = idx >= 0 && idx < samples.length ? samples[idx] * w[i] : 0;
    }
    fft(re, im);
    const half = n >> 1;
    out = out || new Float32Array(half);
    for (let k = 0; k < half; k++) out[k] = Math.hypot(re[k], im[k]);
    return out;
  }

  // ------------------------------------------------------- envelope/onset
  function rmsEnvelope(samples, frame = 1024, hop = 512) {
    const count = Math.max(1, Math.floor((samples.length - frame) / hop) + 1);
    const env = new Float32Array(count);
    for (let f = 0; f < count; f++) {
      let s = 0;
      const base = f * hop;
      for (let i = 0; i < frame && base + i < samples.length; i++) s += samples[base + i] ** 2;
      env[f] = Math.sqrt(s / frame);
    }
    return env;
  }

  function peakAmplitude(samples) {
    let m = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > m) m = a;
    }
    return m;
  }

  /** Índice (em amostras) onde o acorde começa: primeiro quadro com 25% da energia máxima. */
  function findOnset(samples, sampleRate) {
    const hop = 512;
    const env = rmsEnvelope(samples, 1024, hop);
    let max = 0;
    for (const v of env) if (v > max) max = v;
    if (max < 1e-5) return 0;
    const thr = 0.25 * max;
    let i = 0;
    while (i < env.length && env[i] < thr) i++;
    return Math.max(0, Math.round(i * hop - 0.03 * sampleRate));
  }

  // ---------------------------------------------------------- cromagrama
  /**
   * Soma a energia dos picos espectrais por classe de altura.
   * Retorna { chroma[12], bass[12] } normalizados (máximo = 1).
   * `bass` considera só frequências baixas — ajuda a achar a fundamental do acorde.
   */
  function chromagram(samples, sampleRate, opts = {}) {
    const n = opts.fftSize || 8192;
    const hop = opts.hop || n / 4;
    const start = opts.start || 0;
    const end = Math.min(samples.length, opts.end == null ? samples.length : opts.end);
    const fmin = opts.fmin || 55;
    const fmax = opts.fmax || 2100;
    const bassMax = opts.bassMax || 260;

    const binHz = sampleRate / n;
    const kmin = Math.max(2, Math.ceil(fmin / binHz));
    const kmax = Math.min(n / 2 - 2, Math.floor(fmax / binHz));

    const chroma = new Float64Array(12);
    const bass = new Float64Array(12);
    const mags = new Float32Array(n / 2);
    let frames = 0;

    for (let s = start; s === start || s + n / 2 <= end; s += hop) {
      magnitudeSpectrum(samples, s, n, mags);
      // zera o que estiver além do fim do segmento já é feito pelo padding
      let frameMax = 0;
      for (let k = kmin; k <= kmax; k++) if (mags[k] > frameMax) frameMax = mags[k];
      if (frameMax <= 0) continue;
      const floor = frameMax * 0.01; // -40 dB
      for (let k = kmin; k <= kmax; k++) {
        const b = mags[k];
        if (b < floor || b < mags[k - 1] || b < mags[k + 1]) continue; // só picos
        const a = mags[k - 1], c = mags[k + 1];
        const den = a - 2 * b + c;
        const p = den !== 0 ? (0.5 * (a - c)) / den : 0;
        const f = (k + p) * binHz;
        const midi = 69 + 12 * Math.log2(f / 440);
        const r = Math.round(midi);
        const dev = midi - r;
        const w = Math.cos((Math.PI * dev) / 2) ** 2;
        const pc = ((r % 12) + 12) % 12;
        const val = Math.sqrt(b) * w;
        chroma[pc] += val;
        if (f <= bassMax) bass[pc] += val;
      }
      frames++;
      if (s + hop >= end && s !== start) break;
    }

    normalize(chroma);
    normalize(bass);
    return { chroma: Array.from(chroma), bass: Array.from(bass), frames };
  }

  function normalize(arr) {
    let m = 0;
    for (const v of arr) if (v > m) m = v;
    if (m > 0) for (let i = 0; i < arr.length; i++) arr[i] /= m;
    return arr;
  }

  // ------------------------------------------- espectrograma (imagem p/ IA)
  /**
   * Espectrograma com eixo de frequência logarítmico (C2 → C7), valores 0..1.
   * Linha 0 = frequência mais alta (como uma imagem normal).
   * Este é o mesmo "desenho" usado para gerar o dataset e para classificar,
   * por isso os parâmetros NÃO devem mudar depois que o modelo for treinado.
   */
  const SPECTRO_DEFAULTS = Object.freeze({
    duration: 2.0, // segundos a partir do ataque
    width: 224,
    height: 224,
    fmin: 65.406, // C2
    octaves: 5, // até C7
    fftSize: 8192,
    rangeDb: 70,
  });

  function spectrogramImage(samples, sampleRate, opts = {}) {
    const o = Object.assign({}, SPECTRO_DEFAULTS, opts);
    const start = o.start || 0;
    const n = o.fftSize;
    const span = Math.round(o.duration * sampleRate);
    const W = o.width, H = o.height;
    const hop = Math.max(1, (span - n) / (W - 1));
    const binHz = sampleRate / n;

    // frequência de cada linha (de baixo para cima) → índice fracionário do bin
    const rowBin = new Float64Array(H);
    for (let y = 0; y < H; y++) {
      const f = o.fmin * Math.pow(2, (y * o.octaves) / (H - 1));
      rowBin[y] = f / binHz;
    }

    const db = new Float32Array(W * H);
    const mags = new Float32Array(n / 2);
    let max = -Infinity;
    for (let x = 0; x < W; x++) {
      const s = Math.round(start + x * hop);
      magnitudeSpectrum(samples, s, n, mags);
      for (let y = 0; y < H; y++) {
        const kb = rowBin[y];
        const k0 = Math.floor(kb);
        const t = kb - k0;
        const m = mags[k0] * (1 - t) + mags[k0 + 1] * t;
        const v = 20 * Math.log10(m + 1e-9);
        db[(H - 1 - y) * W + x] = v;
        if (v > max) max = v;
      }
    }
    const lo = max - o.rangeDb;
    for (let i = 0; i < db.length; i++) {
      const v = (db[i] - lo) / o.rangeDb;
      db[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
    return { data: db, width: W, height: H };
  }

  const api = {
    NOTE_NAMES,
    SPECTRO_DEFAULTS,
    fft,
    magnitudeSpectrum,
    rmsEnvelope,
    peakAmplitude,
    findOnset,
    chromagram,
    spectrogramImage,
  };
  root.ChordFeatures = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
