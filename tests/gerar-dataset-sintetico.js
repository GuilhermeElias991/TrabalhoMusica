/*
 * Gera um dataset SINTÉTICO de acordes (C, G, D, Am, Em) para testar o fluxo
 * completo do Teachable Machine (treino → exportação → uso no sistema).
 *
 * Cada exemplo varia: formação do acorde (aberto/pestana), afinação, velocidade
 * da batida, timbre (harmônicos e decaimento), volume de cada corda, ruído,
 * zumbido elétrico e posição do ataque.
 *
 * ATENÇÃO: sons sintéticos são mais "limpos" que gravações reais. Este dataset
 * serve para demonstrar o processo; o trabalho final deve usar gravações reais.
 *
 *   node tests/gerar-dataset-sintetico.js [treinoPorClasse=60] [testePorClasse=15]
 * Saída: dataset-sintetico/treino/<classe>/*.png, teste/<classe>/*.png e teste-audio/<classe>/*.wav
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const F = require('../js/features.js');

const N_TRAIN = Number(process.argv[2]) || 60;
const N_TEST = Number(process.argv[3]) || 15;
const OUT = path.join(__dirname, '..', 'dataset-sintetico');

// formações (MIDI, da corda grave para a aguda)
const VOICINGS = {
  C: [[48, 52, 55, 60, 64], [48, 55, 60, 64, 67], [48, 55, 60, 64, 67, 72]],
  G: [[43, 47, 50, 55, 59, 67], [43, 47, 50, 55, 62, 67], [43, 50, 55, 59, 62, 67], [55, 62, 67, 71, 74]],
  D: [[50, 57, 62, 66], [50, 57, 62, 66, 69], [50, 57, 62, 66, 69, 74]],
  Am: [[45, 52, 57, 60, 64], [45, 52, 57, 60, 64, 69], [57, 64, 69, 72, 76]],
  Em: [[40, 47, 52, 55, 59, 64], [52, 59, 64, 67, 71], [40, 47, 52, 55, 59]],
  // usados pelo dataset com gravações reais (tests/gerar-dataset-real.js)
  F: [[41, 48, 53, 57, 60, 65], [53, 57, 60, 65], [41, 48, 53, 57, 60], [48, 53, 57, 60, 65]],
  A: [[45, 52, 57, 61, 64], [45, 52, 57, 61, 64, 69], [57, 64, 69, 73, 76]],
};
const CLASSES = ['C', 'G', 'D', 'Am', 'Em']; // classes deste dataset sintético

// gerador pseudoaleatório com semente (reprodutível)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function synth(cls, r) {
  const sr = r() < 0.5 ? 44100 : 48000;
  const x = new Float32Array(Math.round(3 * sr));
  const voicings = VOICINGS[cls];
  let notes = voicings[Math.floor(r() * voicings.length)].slice();
  if (notes.length > 4 && r() < 0.25) notes.splice(1 + Math.floor(r() * (notes.length - 2)), 1); // corda que não soou
  if (r() < 0.5) notes = notes.slice().reverse(); // batida para cima
  const onset = 0.1 + r() * 0.5;
  const strum = 0.008 + r() * 0.04;
  const globalCents = (r() - 0.5) * 40;
  const rolloff = 0.7 + r() * 0.8;
  const decayBase = 0.8 + r() * 1.8;
  const nHarm = 6 + Math.floor(r() * 7);
  const fundWeak = 0.3 + r() * 0.7;
  const B = r() * 0.0003;

  notes.forEach((m, i) => {
    const cents = globalCents + (r() - 0.5) * 24;
    const f0 = 440 * Math.pow(2, (m - 69 + cents / 100) / 12);
    const s0 = Math.round((onset + i * strum) * sr);
    const amp = 0.12 * (0.6 + r() * 0.6);
    for (let h = 1; h <= nHarm; h++) {
      const f = f0 * h * Math.sqrt(1 + B * h * h);
      if (f > sr / 2) break;
      const a = (amp / Math.pow(h, rolloff)) * (h === 1 ? fundWeak : 1);
      const decay = decayBase * (0.6 + 0.4 * h);
      const ph = r() * 2 * Math.PI;
      const w = (2 * Math.PI * f) / sr;
      for (let n = s0; n < x.length; n++) {
        const t = (n - s0) / sr;
        x[n] += a * Math.exp(-decay * t) * Math.sin(w * (n - s0) + ph);
      }
    }
  });

  const noise = 0.001 + r() * 0.015;
  const hum = r() < 0.3 ? 0.002 + r() * 0.006 : 0;
  const humF = r() < 0.5 ? 60 : 50;
  for (let n = 0; n < x.length; n++) {
    x[n] += (r() - 0.5) * 2 * noise + hum * Math.sin((2 * Math.PI * humF * n) / sr);
  }
  const gain = 0.3 + r() * 0.6;
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  for (let n = 0; n < x.length; n++) x[n] *= gain / peak;
  return { samples: x, sampleRate: sr };
}

// ----------------------------------------------------------------- PNG / WAV
const STOPS = [[0, 0, 4], [59, 15, 112], [140, 41, 129], [222, 73, 104], [254, 159, 109], [252, 253, 191]];
const LUT = [];
for (let i = 0; i < 256; i++) {
  const t = (i / 255) * (STOPS.length - 1);
  const k = Math.min(STOPS.length - 2, Math.floor(t));
  const f = t - k;
  LUT.push(STOPS[k].map((c, j) => Math.round(c * (1 - f) + STOPS[k + 1][j] * f)));
}
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function spectroPng(samples, sampleRate, start) {
  if (start == null) start = F.findOnset(samples, sampleRate);
  const img = F.spectrogramImage(samples, sampleRate, { start });
  const w = img.width, h = img.height;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = LUT[Math.round(img.data[y * w + x] * 255)];
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function wav(samples, sr) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return b;
}

module.exports = { VOICINGS, rng, synth, spectroPng, wav };

// -------------------------------------------------------------------- main
if (require.main === module) {
fs.rmSync(OUT, { recursive: true, force: true });
const t0 = Date.now();
CLASSES.forEach((cls, ci) => {
  for (const [set, n, base] of [['treino', N_TRAIN, 1000], ['teste', N_TEST, 900000]]) {
    const dir = path.join(OUT, set, cls);
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < n; i++) {
      const r = rng(base + ci * 10007 + i * 7919); // sementes diferentes entre treino e teste
      const { samples, sampleRate } = synth(cls, r);
      const name = `${cls}_${set}_${String(i + 1).padStart(3, '0')}`;
      fs.writeFileSync(path.join(dir, name + '.png'), spectroPng(samples, sampleRate));
      if (set === 'teste') {
        const adir = path.join(OUT, 'teste-audio', cls);
        fs.mkdirSync(adir, { recursive: true });
        fs.writeFileSync(path.join(adir, name + '.wav'), wav(samples, sampleRate));
      }
    }
  }
  console.log(`${cls}: ${N_TRAIN} treino + ${N_TEST} teste`);
});
console.log(`Dataset em ${OUT} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
