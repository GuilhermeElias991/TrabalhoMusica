/*
 * Gera o dataset usado no 2º treinamento do Teachable Machine, a partir das
 * GRAVAÇÕES REAIS do grupo (AudiosTeste/wav/<classe>_<nome>.wav) + exemplos sintéticos.
 *
 * Para cada classe:
 *   - variações da gravação real ("data augmentation"): pequena desafinação (±25 cents),
 *     janela começando em pontos diferentes do som, volume, ruído, zumbido elétrico,
 *     filtros que imitam microfones diferentes (graves/agudos cortados) e eco curto;
 *   - acordes sintéticos (tests/gerar-dataset-sintetico.js) para dar variedade de
 *     formação/timbre, já que só existe UMA gravação real por acorde.
 *
 * Treino e teste usam sementes diferentes, mas as variações reais de teste vêm da
 * MESMA gravação usada no treino — isso mede robustez a variações, não a um violão
 * ou pessoa diferente (ver limitações no relatório).
 *
 *   node tests/gerar-dataset-real.js
 * Saída: dataset-real/treino/<classe>/*.png, teste/<classe>/*.png e teste-audio/<classe>/*.wav
 */
const fs = require('fs');
const path = require('path');
const F = require('../js/features.js');
const S = require('./gerar-dataset-sintetico.js');

const PROJ = path.join(__dirname, '..');
const SRC = path.join(PROJ, 'AudiosTeste', 'wav');
const OUT = path.join(PROJ, 'dataset-real');
const CLASSES = ['C', 'D', 'Em', 'F', 'G', 'A'];
const N = { realTreino: 60, sintTreino: 40, realTeste: 15, sintTeste: 10 };

function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12, sr = 44100, ch = 1, bits = 16, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), len = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === 'data') { data = b.subarray(o + 8, o + 8 + len); break; }
    o += 8 + len + (len & 1);
  }
  if (bits !== 16) throw new Error(`${file}: só WAV 16 bits`);
  const n = Math.floor(data.length / 2 / ch);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) s += data.readInt16LE((i * ch + c) * 2);
    x[i] = s / ch / 32768;
  }
  return { samples: x, sampleRate: sr };
}

/** Uma variação da gravação real. Devolve o áudio já com 0,4 s antes do ataque. */
function augment(src, sr, onset, r) {
  // desafinação por reamostragem (não muda o acorde)
  const cents = (r() - 0.5) * 50;
  const ratio = Math.pow(2, cents / 1200);
  // a janela da IA começa em um ponto diferente: um pouco antes do ataque até ~0,6 s depois
  const shift = -0.08 + r() * 0.68;
  const pre = 0.4;
  const len = Math.round(3.2 * sr);
  const from = onset + shift * sr - pre * sr; // posição na gravação original
  const y = new Float32Array(len);
  for (let n = 0; n < len; n++) {
    const p = from + n * ratio;
    const i = Math.floor(p), t = p - i;
    if (i >= 0 && i + 1 < src.length) y[n] = src[i] * (1 - t) + src[i + 1] * t;
  }
  // "microfone": corta agudos ou graves às vezes
  if (r() < 0.4) {
    const fc = 1500 + r() * 4500, a = Math.exp((-2 * Math.PI * fc) / sr);
    let z = 0;
    for (let n = 0; n < len; n++) y[n] = z = (1 - a) * y[n] + a * z;
  } else if (r() < 0.35) {
    const fc = 80 + r() * 140, a = Math.exp((-2 * Math.PI * fc) / sr);
    let lp = 0;
    for (let n = 0; n < len; n++) { lp = (1 - a) * y[n] + a * lp; y[n] -= lp; }
  }
  // eco curto (sala)
  if (r() < 0.3) {
    const taps = [[0.023 + r() * 0.02, 0.35], [0.047 + r() * 0.03, 0.22], [0.09 + r() * 0.05, 0.12]];
    const g = 0.5 + r() * 0.8;
    const dry = Float32Array.from(y);
    for (const [d, a] of taps) {
      const k = Math.round(d * sr);
      for (let n = k; n < len; n++) y[n] += g * a * dry[n - k];
    }
  }
  // volume, ruído e zumbido
  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  const gain = (0.25 + r() * 0.7) / (peak || 1);
  const noise = r() < 0.2 ? 0 : 0.0005 + r() * 0.02;
  const hum = r() < 0.25 ? 0.002 + r() * 0.008 : 0;
  const humF = r() < 0.5 ? 60 : 50;
  for (let n = 0; n < len; n++) {
    y[n] = y[n] * gain + (r() - 0.5) * 2 * noise + hum * Math.sin((2 * Math.PI * humF * n) / sr);
  }
  // a janela da imagem começa em (ataque + shift), que neste trecho fica sempre em `pre`
  return { samples: y, sampleRate: sr, start: Math.round(pre * sr) };
}

// ---------------------------------------------------------------------- main
const files = fs.readdirSync(SRC).filter(f => f.endsWith('.wav'));
fs.rmSync(OUT, { recursive: true, force: true });
const t0 = Date.now();
const resumo = [];
CLASSES.forEach((cls, ci) => {
  const arq = files.find(f => f.split('_')[0] === cls);
  if (!arq) throw new Error(`Falta gravação da classe ${cls} em ${SRC}`);
  const { samples, sampleRate } = readWav(path.join(SRC, arq));
  const onset = F.findOnset(samples, sampleRate);

  for (const [set, nReal, nSint, base] of [['treino', N.realTreino, N.sintTreino, 5000], ['teste', N.realTeste, N.sintTeste, 700000]]) {
    const dir = path.join(OUT, set, cls);
    const adir = path.join(OUT, 'teste-audio', cls);
    fs.mkdirSync(dir, { recursive: true });
    if (set === 'teste') fs.mkdirSync(adir, { recursive: true });
    for (let i = 0; i < nReal + nSint; i++) {
      const r = S.rng(base + ci * 10007 + i * 7919);
      let a, nome;
      if (i < nReal) {
        a = augment(samples, sampleRate, onset, r);
        nome = `${cls}_${set}_real_${String(i + 1).padStart(3, '0')}`;
      } else {
        const sy = S.synth(cls, r);
        a = { ...sy, start: F.findOnset(sy.samples, sy.sampleRate) };
        nome = `${cls}_${set}_sint_${String(i - nReal + 1).padStart(3, '0')}`;
      }
      fs.writeFileSync(path.join(dir, nome + '.png'), S.spectroPng(a.samples, a.sampleRate, a.start));
      if (set === 'teste') fs.writeFileSync(path.join(adir, nome + '.wav'), S.wav(a.samples, a.sampleRate));
    }
  }
  resumo.push(`${cls} (${arq}): ${N.realTreino}+${N.sintTreino} treino, ${N.realTeste}+${N.sintTeste} teste`);
});
resumo.forEach(l => console.log(l));
console.log(`Dataset em ${OUT} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
