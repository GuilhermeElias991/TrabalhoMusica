/*
 * Teste da análise harmônica com acordes sintéticos (cordas pinçadas simuladas).
 * Rodar:  node tests/test-dsp.js
 */
const F = require('../js/features.js');
const D = require('../js/chords.js');

const SR = 44100;
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function pluck(out, midi, startSec, amp) {
  const f0 = 440 * Math.pow(2, (midi - 69) / 12);
  const s0 = Math.round(startSec * SR);
  const B = 0.0001; // inarmonicidade leve
  for (let h = 1; h <= 10; h++) {
    const f = f0 * h * Math.sqrt(1 + B * h * h);
    if (f > SR / 2) break;
    const a = (amp / h) * (h === 1 ? 0.6 : 1); // fundamental mais fraca, como no violão
    const ph = rand() * 2 * Math.PI;
    const decay = 1.2 + 0.6 * h;
    for (let i = s0; i < out.length; i++) {
      const t = (i - s0) / SR;
      out[i] += a * Math.exp(-decay * t) * Math.sin(2 * Math.PI * f * t + ph);
    }
  }
}

// voicing estilo violão: fundamental grave, quinta, oitava, terça (+ sétima)
function synthChord(rootPc, intervals) {
  const out = new Float32Array(Math.round(2.5 * SR));
  const base = 40 + ((rootPc - 4 + 12) % 12); // entre E2 e D#3
  const notes = [base, base + 7, base + 12, base + 12 + intervals[1]];
  if (intervals[2] !== 7) notes[1] = base + intervals[2];
  if (intervals.length > 3) notes.push(base + 12 + intervals[3]);
  notes.push(base + 19);
  notes.forEach((m, i) => pluck(out, m, 0.3 + i * 0.015, 0.25));
  for (let i = 0; i < out.length; i++) out[i] += (rand() - 0.5) * 0.004; // ruído
  return out;
}

const cases = [];
for (let r = 0; r < 12; r++) {
  cases.push([r, [0, 4, 7], F.NOTE_NAMES[r]]);
  cases.push([r, [0, 3, 7], F.NOTE_NAMES[r] + 'm']);
}
[0, 2, 7, 9].forEach((r) => {
  cases.push([r, [0, 4, 7, 10], F.NOTE_NAMES[r] + '7']);
  cases.push([r, [0, 3, 7, 10], F.NOTE_NAMES[r] + 'm7']);
});

let ok = 0;
const fails = [];
for (const [r, iv, expected] of cases) {
  const res = D.analyze(synthChord(r, iv), SR);
  if (res.best.symbol === expected) ok++;
  else fails.push(`${expected} → ${res.best.symbol} (2º: ${res.ranking[1].symbol})`);
}
console.log(`Acordes sintéticos: ${ok}/${cases.length} corretos`);
fails.forEach((f) => console.log('  erro:', f));

// onset
const silentThenChord = synthChord(0, [0, 4, 7]);
const onset = F.findOnset(silentThenChord, SR);
console.log(`Onset detectado em ${(onset / SR).toFixed(3)} s (esperado ~0.27-0.30 s)`);

// silêncio
console.log('Silêncio detectado:', D.analyze(new Float32Array(SR), SR).silent === true);

// imagem
const t0 = Date.now();
const img = F.spectrogramImage(silentThenChord, SR, { start: onset });
console.log(`Espectrograma ${img.width}x${img.height} em ${Date.now() - t0} ms, valores 0..1:`,
  img.data.every((v) => v >= 0 && v <= 1));

// rótulos
const pairs = [['Bb', 'A#'], ['lá menor', 'Am'], ['Am', 'A m'], ['C', 'Dó maior'], ['G7', 'Sol7'], ['Em', 'E']];
pairs.forEach(([a, b]) => console.log(`  "${a}" == "${b}":`, D.sameChord(a, b)));

if (ok / cases.length < 0.9) process.exit(1);
