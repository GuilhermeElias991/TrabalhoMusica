/*
 * dataset.js — gera o dataset de imagens (espectrogramas) para o Teachable Machine.
 */
(function () {
  'use strict';

  const F = window.ChordFeatures;
  const IO = window.AudioIO;
  const $ = (s) => document.querySelector(s);
  const JSZIP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';

  // items: { cls, name, images: [Blob], wav: Blob|null }
  const items = [];
  let mic = null;

  function setStatus(msg, err) {
    $('#status').textContent = msg;
    $('#status').classList.toggle('err', !!err);
  }

  function safe(s) {
    return String(s).trim().replace(/[\\/:*?"<>|]+/g, '_') || 'sem_nome';
  }

  // -------------------------------------------------------- geração
  async function imagesFor(samples, sampleRate) {
    const n = Math.max(1, Math.min(10, parseInt($('#variants').value, 10) || 1));
    const canvas = $('#work');
    const onset = F.findOnset(samples, sampleRate);
    const peak = F.peakAmplitude(samples);
    const blobs = [];
    for (let v = 0; v < n; v++) {
      // v=0 original; demais: desloca o início e adiciona ruído leve
      const shift = Math.round((v === 0 ? 0 : (v % 2 ? 1 : -1) * Math.ceil(v / 2) * 0.06) * sampleRate);
      const src = v === 0 ? samples : IO.addNoise(samples, peak * 0.004 * v);
      IO.renderModelImage(canvas, src, sampleRate, Math.max(0, onset + shift));
      blobs.push(await new Promise((r) => canvas.toBlob(r, 'image/png')));
      await new Promise((r) => setTimeout(r)); // deixa a tela respirar
    }
    return blobs;
  }

  async function addAudio(cls, name, samples, sampleRate, wav) {
    if (F.peakAmplitude(samples) < 0.003) {
      setStatus(`"${name}" ignorado: silencioso.`, true);
      return;
    }
    const images = await imagesFor(samples, sampleRate);
    items.push({ cls: safe(cls), name: safe(name.replace(/\.[^.]+$/, '')), images, wav });
    addThumb(images[0], `${cls} · ${name}`);
    renderTable();
  }

  async function addFiles(fileList, classOf) {
    const files = [...fileList].filter((f) => /^audio\//.test(f.type) || /\.(wav|mp3|ogg|m4a|flac|webm|aac)$/i.test(f.name));
    if (!files.length) { setStatus('Nenhum arquivo de áudio encontrado.', true); return; }
    let i = 0;
    for (const f of files) {
      i++;
      const cls = classOf(f);
      if (!cls) { setStatus(`"${f.name}" sem classe — ignorado.`, true); continue; }
      setStatus(`Processando ${i}/${files.length}: ${f.name}`);
      try {
        const a = await IO.decodeFile(f);
        await addAudio(cls, f.name, a.samples, a.sampleRate, null);
      } catch (err) {
        console.error(err);
        setStatus(`Erro em "${f.name}": ${err.message}`, true);
      }
    }
    setStatus(`${files.length} arquivo(s) processado(s).`);
  }

  $('#folder').addEventListener('change', (e) => {
    addFiles(e.target.files, (f) => {
      const parts = (f.webkitRelativePath || '').split('/');
      return parts.length >= 3 ? parts[parts.length - 2] : null;
    });
    e.target.value = '';
  });

  $('#files').addEventListener('change', (e) => {
    const cls = $('#cls').value.trim();
    if (!cls) { setStatus('Informe a classe antes de escolher os arquivos.', true); e.target.value = ''; return; }
    addFiles(e.target.files, () => cls);
    e.target.value = '';
  });

  $('#mic-rec').addEventListener('click', async () => {
    const cls = $('#mic-cls').value.trim();
    if (!cls) { setStatus('Informe a classe da gravação.', true); $('#mic-cls').focus(); return; }
    const btn = $('#mic-rec');
    try {
      if (!mic) mic = new IO.Mic({ seconds: 4, onLevel: (r) => { $('#level').style.width = Math.min(100, r * 400) + '%'; } });
      await mic.start();
      btn.disabled = true;
      btn.classList.add('recording');
      btn.textContent = 'Gravando… toque agora';
      const samples = await mic.record(3);
      const count = items.filter((it) => it.cls === safe(cls)).length + 1;
      const name = `${cls}_mic_${String(count).padStart(3, '0')}`;
      await addAudio(cls, name, samples, mic.sampleRate, IO.encodeWav(samples, mic.sampleRate));
      setStatus(`Gravação "${name}" adicionada.`);
    } catch (err) {
      console.error(err);
      setStatus('Erro no microfone: ' + err.message, true);
    } finally {
      btn.disabled = false;
      btn.classList.remove('recording');
      btn.textContent = '⏺ Gravar 3 s';
    }
  });

  $('#variants').addEventListener('change', renderTable);
  $('#test-pct').addEventListener('change', renderTable);

  // ------------------------------------------------------ divisão treino/teste
  function split() {
    const pct = Math.max(0, Math.min(50, parseInt($('#test-pct').value, 10) || 0)) / 100;
    const byClass = {};
    items.forEach((it) => (byClass[it.cls] = byClass[it.cls] || []).push(it));
    const result = {};
    for (const [cls, list] of Object.entries(byClass)) {
      // ordem determinística (intercalada) para não depender de sorte
      const nTest = pct > 0 && list.length >= 2 ? Math.max(1, Math.round(list.length * pct)) : 0;
      const step = nTest ? list.length / nTest : 0;
      const testIdx = new Set();
      for (let k = 0; k < nTest; k++) testIdx.add(Math.floor(k * step + step / 2));
      result[cls] = { train: list.filter((_, i) => !testIdx.has(i)), test: list.filter((_, i) => testIdx.has(i)) };
    }
    return result;
  }

  function renderTable() {
    const s = split();
    const classes = Object.keys(s).sort();
    const tbody = $('#classes');
    if (!classes.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty">Nenhum áudio adicionado.</td></tr>';
      $('#zip').disabled = true;
      $('#stats').innerHTML = '';
      return;
    }
    let totalTrain = 0, totalTest = 0;
    tbody.innerHTML = classes.map((cls) => {
      const { train, test } = s[cls];
      const nImg = train.reduce((a, it) => a + it.images.length, 0);
      totalTrain += nImg;
      totalTest += test.length;
      const okTrain = nImg >= 50, okTest = test.length >= 15;
      const msg = okTrain && okTest ? '✓ ok'
        : [!okTrain && `faltam ${50 - nImg} imgs de treino`, !okTest && `faltam ${15 - test.length} de teste`].filter(Boolean).join(', ');
      return `<tr><td><b>${cls}</b></td><td>${train.length + test.length}</td><td>${nImg}</td><td>${test.length}</td>
        <td class="${okTrain && okTest ? 'ok' : ''}">${msg}</td></tr>`;
    }).join('');
    $('#stats').innerHTML = `
      <div class="stat"><div class="v">${classes.length}</div><div class="l">classes ${classes.length >= 3 ? '✓' : '(mínimo 3)'}</div></div>
      <div class="stat"><div class="v">${totalTrain}</div><div class="l">imagens de treino</div></div>
      <div class="stat"><div class="v">${totalTest}</div><div class="l">exemplos de teste</div></div>`;
    $('#zip').disabled = false;
  }

  function addThumb(blob, caption) {
    const fig = document.createElement('figure');
    const img = document.createElement('img');
    img.src = URL.createObjectURL(blob);
    img.alt = caption;
    const cap = document.createElement('figcaption');
    cap.textContent = caption;
    fig.append(img, cap);
    const thumbs = $('#thumbs');
    thumbs.prepend(fig);
    while (thumbs.children.length > 48) thumbs.lastChild.remove();
  }

  // ------------------------------------------------------------------ ZIP
  function loadJsZip() {
    if (window.JSZip) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = JSZIP_URL;
      s.onload = resolve;
      s.onerror = () => reject(new Error('não foi possível baixar o JSZip (sem internet?)'));
      document.head.appendChild(s);
    });
  }

  $('#zip').addEventListener('click', async () => {
    try {
      setStatus('Montando ZIP…');
      await loadJsZip();
      const zip = new window.JSZip();
      const s = split();
      const lines = ['classe;arquivo;conjunto;imagens'];
      for (const [cls, { train, test }] of Object.entries(s)) {
        train.forEach((it) => {
          it.images.forEach((b, v) => zip.file(`treino/${cls}/${it.name}_v${v}.png`, b));
          lines.push(`${cls};${it.name};treino;${it.images.length}`);
          if (it.wav) zip.file(`audios/${cls}/${it.name}.wav`, it.wav);
        });
        test.forEach((it) => {
          zip.file(`teste/${cls}/${it.name}.png`, it.images[0]);
          lines.push(`${cls};${it.name};teste;1`);
          if (it.wav) zip.file(`audios_teste/${cls}/${it.name}.wav`, it.wav);
        });
      }
      zip.file('dataset.csv', '﻿' + lines.join('\r\n'));
      zip.file('LEIA-ME.txt', [
        'Dataset de acordes - espectrogramas 224x224 (2 s a partir do ataque, C2 a C7).',
        '',
        'treino/<classe>/  -> importar no Teachable Machine (Projeto de imagem > Upload) em cada classe',
        'teste/<classe>/   -> NAO usar no treinamento; usar para medir a acuracia (Etapa 4)',
        'audios*/          -> gravacoes originais feitas pelo microfone',
        '',
        `Gerado em ${new Date().toLocaleString('pt-BR')} - ${$('#variants').value} imagem(ns) por audio.`,
      ].join('\r\n'));
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'dataset-acordes.zip';
      a.click();
      setStatus('ZIP gerado.');
    } catch (err) {
      console.error(err);
      setStatus('Erro ao gerar ZIP: ' + err.message, true);
    }
  });

  $('#reset').addEventListener('click', () => {
    if (items.length && !confirm('Remover todos os áudios adicionados?')) return;
    items.length = 0;
    $('#thumbs').innerHTML = '';
    renderTable();
    setStatus('');
  });
})();
