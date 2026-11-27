/*
 * Monta uma pasta de áudios de teste com nomes "cegos" (teste_01, teste_02...) e um GABARITO.txt,
 * para testar o sistema sem saber a resposta de antemão.
 *   node tests/preparar-audios-teste.js
 * Requer: node tests/gerar-dataset-sintetico.js  e  node tests/make-samples.js
 */
const fs = require('fs');
const path = require('path');

const proj = path.join(__dirname, '..');
const out = path.join(proj, 'audios-teste');
fs.mkdirSync(out, { recursive: true });

const fontes = [];
for (const c of ['C', 'G', 'D', 'Am', 'Em']) {
  for (const i of [10, 12]) {
    fontes.push({ acorde: c, arq: path.join(proj, 'dataset-sintetico/teste-audio', c, `${c}_teste_0${i}.wav`), obs: 'conhecido pelo modelo (inédito)' });
  }
}
for (const c of ['A', 'F', 'Dm']) fontes.push({ acorde: c, arq: path.join(proj, 'samples', `${c}.wav`), obs: 'NÃO está entre as classes do modelo' });

// embaralhamento fixo
let s = 7;
const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
for (let i = fontes.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [fontes[i], fontes[j]] = [fontes[j], fontes[i]]; }

const linhas = ['Gabarito dos arquivos de teste (não abra antes de testar!)', ''];
fontes.forEach((f, k) => {
  const nome = `teste_${String(k + 1).padStart(2, '0')}.wav`;
  fs.copyFileSync(f.arq, path.join(out, nome));
  linhas.push(`${nome}  ->  ${f.acorde.padEnd(3)}  (${f.obs})`);
});
linhas.push('', 'O modelo atual conhece apenas: C, G, D, Am, Em.', 'Áudios sintéticos (gerados por computador), não são gravações reais.');
fs.writeFileSync(path.join(out, 'GABARITO.txt'), '﻿' + linhas.join('\r\n'));
console.log(`${fontes.length} arquivos em ${out}`);
