/*
 * Gera as figuras de espectrograma do relatório (relatorio/img/espectro-*.png)
 * a partir dos WAVs de samples/, com os mesmos parâmetros usados pelo sistema.
 *   node relatorio/gerar-figuras.js
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const F = require('../js/features.js');

const STOPS = [[0, 0, 4], [59, 15, 112], [140, 41, 129], [222, 73, 104], [254, 159, 109], [252, 253, 191]];
function color(v) {
  const t = v * (STOPS.length - 1);
  const k = Math.min(STOPS.length - 2, Math.floor(t));
  const f = t - k;
  return STOPS[k].map((c, i) => Math.round(c * (1 - f) + STOPS[k + 1][i] * f));
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function readWav(file) {
  const b = fs.readFileSync(file);
  const n = (b.length - 44) / 2;
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = b.readInt16LE(44 + 2 * i) / 32768;
  return { samples: s, sampleRate: b.readUInt32LE(24) };
}

const root = path.join(__dirname, '..');
for (const name of ['C', 'G', 'Am', 'Em', 'D', 'G7']) {
  const { samples, sampleRate } = readWav(path.join(root, 'samples', `${name}.wav`));
  const img = F.spectrogramImage(samples, sampleRate, { start: F.findOnset(samples, sampleRate) });
  const rgb = Buffer.alloc(img.width * img.height * 3);
  img.data.forEach((v, i) => { const c = color(Math.round(v * 255) / 255); rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2]; });
  fs.writeFileSync(path.join(__dirname, 'img', `espectro-${name}.png`), png(img.width, img.height, rgb));
}
console.log('figuras geradas em relatorio/img');
