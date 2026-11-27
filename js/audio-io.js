/*
 * audio-io.js — entrada de áudio (upload e microfone) e desenho de imagens.
 */
(function (root) {
  'use strict';

  let ctx = null;
  function audioContext() {
    if (!ctx) ctx = new (root.AudioContext || root.webkitAudioContext)();
    return ctx;
  }

  /** Decodifica qualquer formato suportado pelo navegador (wav, mp3, ogg, m4a, webm) para mono. */
  async function decodeFile(file) {
    const data = await file.arrayBuffer();
    const buf = await audioContext().decodeAudioData(data);
    return toMono(buf);
  }

  function toMono(buf) {
    const out = new Float32Array(buf.length);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
    }
    return { samples: out, sampleRate: buf.sampleRate, duration: buf.duration };
  }

  /** Microfone com buffer circular dos últimos segundos e gravação de trechos. */
  class Mic {
    constructor({ seconds = 4, onLevel } = {}) {
      this.seconds = seconds;
      this.onLevel = onLevel;
      this.running = false;
    }

    async start() {
      if (this.running) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Este navegador não permite acesso ao microfone (abra via http://localhost).');
      }
      const c = audioContext();
      await c.resume();
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.sampleRate = c.sampleRate;
      this.ring = new Float32Array(Math.round(c.sampleRate * this.seconds));
      this.pos = 0;
      this.filled = 0;
      this.recording = null;
      this.source = c.createMediaStreamSource(this.stream);
      this.proc = c.createScriptProcessor(4096, 1, 1);
      this.proc.onaudioprocess = (e) => this._onAudio(e.inputBuffer.getChannelData(0));
      this.analyser = c.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.75;
      this.source.connect(this.analyser);
      this.source.connect(this.proc);
      this.proc.connect(c.destination); // saída fica em silêncio
      this.running = true;
    }

    _onAudio(input) {
      let sum = 0;
      for (let i = 0; i < input.length; i++) {
        const v = input[i];
        sum += v * v;
        this.ring[this.pos] = v;
        this.pos = (this.pos + 1) % this.ring.length;
      }
      this.filled = Math.min(this.ring.length, this.filled + input.length);
      if (this.recording) {
        const r = this.recording;
        r.chunks.push(new Float32Array(input));
        r.count += input.length;
        if (r.count >= r.target) {
          this.recording = null;
          r.resolve(concat(r.chunks, r.target));
        }
      }
      if (this.onLevel) this.onLevel(Math.sqrt(sum / input.length));
    }

    /** Últimos `seconds` segundos capturados. */
    latest(seconds) {
      const n = Math.min(this.filled, Math.round(seconds * this.sampleRate));
      const out = new Float32Array(n);
      let p = (this.pos - n + this.ring.length) % this.ring.length;
      for (let i = 0; i < n; i++) {
        out[i] = this.ring[p];
        p = (p + 1) % this.ring.length;
      }
      return out;
    }

    /** Grava `seconds` segundos a partir de agora. */
    record(seconds) {
      return new Promise((resolve) => {
        this.recording = { chunks: [], count: 0, target: Math.round(seconds * this.sampleRate), resolve };
      });
    }

    stop() {
      if (!this.running) return;
      this.proc.disconnect();
      this.source.disconnect();
      this.stream.getTracks().forEach((t) => t.stop());
      this.running = false;
    }
  }

  function concat(chunks, length) {
    const out = new Float32Array(length);
    let off = 0;
    for (const c of chunks) {
      const n = Math.min(c.length, length - off);
      out.set(c.subarray(0, n), off);
      off += n;
      if (off >= length) break;
    }
    return out;
  }

  /** Codifica amostras mono em WAV 16 bits (para salvar gravações do microfone). */
  function encodeWav(samples, sampleRate) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const v = new DataView(buf);
    const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ------------------------------------------------- desenho do espectrograma
  // mapa de cores fixo (estilo "magma"); NÃO alterar depois de treinar o modelo
  const STOPS = [[0, 0, 4], [59, 15, 112], [140, 41, 129], [222, 73, 104], [254, 159, 109], [252, 253, 191]];
  const LUT = (() => {
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const t = (i / 255) * (STOPS.length - 1);
      const k = Math.min(STOPS.length - 2, Math.floor(t));
      const f = t - k;
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = STOPS[k][c] * (1 - f) + STOPS[k + 1][c] * f;
    }
    return lut;
  })();

  function drawSpectrogram(canvas, img) {
    canvas.width = img.width;
    canvas.height = img.height;
    const g = canvas.getContext('2d');
    const px = g.createImageData(img.width, img.height);
    for (let i = 0; i < img.data.length; i++) {
      const l = Math.round(img.data[i] * 255) * 3;
      px.data[i * 4] = LUT[l];
      px.data[i * 4 + 1] = LUT[l + 1];
      px.data[i * 4 + 2] = LUT[l + 2];
      px.data[i * 4 + 3] = 255;
    }
    g.putImageData(px, 0, 0);
  }

  /** Gera a imagem de entrada do modelo a partir do áudio (a partir do ataque). */
  function renderModelImage(canvas, samples, sampleRate, start) {
    const F = root.ChordFeatures;
    const s = start != null ? start : F.findOnset(samples, sampleRate);
    const img = F.spectrogramImage(samples, sampleRate, { start: s });
    drawSpectrogram(canvas, img);
    return canvas;
  }

  function addNoise(samples, level) {
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) out[i] = samples[i] + (Math.random() * 2 - 1) * level;
    return out;
  }

  root.AudioIO = { audioContext, decodeFile, toMono, Mic, encodeWav, drawSpectrogram, renderModelImage, addNoise };
})(typeof globalThis !== 'undefined' ? globalThis : this);
