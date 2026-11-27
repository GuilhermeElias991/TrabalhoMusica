/*
 * Gera alguns acordes sintéticos em WAV (pasta samples/) para testar o sistema
 * sem instrumento. NÃO servem como dataset do trabalho — use gravações reais.
 *
 *   node tests/make-samples.js
 */
const fs = require('fs');
const path = require('path');

const SR = 44100;
const out = path.join(__dirname, '..', 'samples');
fs.mkdirSync(out, { recursive: true });

// voicings abertos de violão (MIDI), das cordas graves para as agudas
const CHORDS = {
  C: [48, 52, 55, 60, 64],
  G: [43, 47, 50, 55, 59, 67],
  D: [50, 57, 62, 66],
  A: [45, 52, 57, 61, 64],
  E: [40, 47, 52, 56, 59, 64],
  Am: [45, 52, 57, 60, 64],
  Em: [40, 47, 52, 55, 59, 64],
  Dm: [50, 57, 62, 65],
  F: [41, 48, 53, 57, 60, 65],
  G7: [43, 47, 50, 55, 59, 65],
};

function synth(notes) {
  const x = new Float32Array(Math.round(3 * SR));
  notes.forEach((m, idx) => {
    const f0 = 440 * Math.pow(2, (m - 69) / 12);
    const s0 = Math.round((0.4 + idx * 0.02) * SR);
    for (let h = 1; h <= 10; h++) {
      const f = f0 * h * Math.sqrt(1 + 0.0001 * h * h);
      if (f > SR / 2) break;
      const a = (0.18 / h) * (h === 1 ? 0.6 : 1);
      const ph = Math.random() * 2 * Math.PI;
      for (let i = s0; i < x.length; i++) {
        const t = (i - s0) / SR;
        x[i] += a * Math.exp(-(1.2 + 0.6 * h) * t) * Math.sin(2 * Math.PI * f * t + ph);
      }
    }
  });
  for (let i = 0; i < x.length; i++) x[i] += (Math.random() - 0.5) * 0.003;
  return x;
}

function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return b;
}

for (const [name, notes] of Object.entries(CHORDS)) {
  fs.writeFileSync(path.join(out, `${name}.wav`), wav(synth(notes)));
}
console.log(`${Object.keys(CHORDS).length} acordes gerados em ${out}`);
