/*
 * tm-model.js — carrega e usa o modelo de imagem exportado do Teachable Machine.
 *
 * Aceita:
 *   - a pasta local ./model/ (com model.json, metadata.json e weights.bin)
 *   - o link compartilhável: https://teachablemachine.withgoogle.com/models/XXXX/
 */
(function (root) {
  'use strict';

  // versões usadas pelo código de exportação do Teachable Machine (imagem)
  const LIBS = [
    'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@1.3.1/dist/tf.min.js',
    'https://cdn.jsdelivr.net/npm/@teachablemachine/image@0.8.5/dist/teachablemachine-image.min.js',
  ];

  let model = null;
  let source = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Falha ao baixar ' + src + ' (sem internet?)'));
      document.head.appendChild(s);
    });
  }

  async function ensureLibs() {
    if (root.tmImage) return;
    for (const src of LIBS) await loadScript(src);
  }

  async function load(url) {
    let base = (url || './model/').trim();
    if (!base.endsWith('/')) base += '/';
    await ensureLibs();
    model = await root.tmImage.load(base + 'model.json', base + 'metadata.json');
    source = base;
    return { labels: model.getClassLabels(), source };
  }

  async function localModelExists() {
    try {
      const r = await fetch('./model/metadata.json', { cache: 'no-store' });
      return r.ok;
    } catch (_) {
      return false;
    }
  }

  /** Retorna [{className, probability}] ordenado do mais provável ao menos provável. */
  async function predict(canvas) {
    if (!model) return null;
    const res = await model.predict(canvas);
    return res.sort((a, b) => b.probability - a.probability);
  }

  root.TMModel = {
    load,
    predict,
    localModelExists,
    get loaded() { return !!model; },
    get labels() { return model ? model.getClassLabels() : []; },
    get source() { return source; },
  };
})(window);
