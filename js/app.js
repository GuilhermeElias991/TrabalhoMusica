/*
 * app.js — tela principal: entrada (microfone/arquivo), resultado e avaliação.
 */
(function () {
  'use strict';

  const F = window.ChordFeatures;
  const D = window.ChordDSP;
  const IO = window.AudioIO;
  const TM = window.TMModel;
  const UI = window.MusicUI;
  const $ = (s) => document.querySelector(s);

  const REC_SECONDS = 3;
  const state = { last: null, mic: null, live: null, busy: false, recording: false };

  // ----------------------------------------------------------- passos 1-2-3
  function setStep(n) {
    [1, 2, 3].forEach((i) => {
      const li = $('#step-' + i);
      li.classList.toggle('active', i === n);
      li.classList.toggle('done', i < n);
    });
  }

  function setStatus(msg, isError) {
    const el = $('#status');
    el.textContent = msg || '';
    el.classList.toggle('err', !!isError);
  }

  // ---------------------------------------------------- microfone × arquivo
  function chooseMode(mode) {
    $('#mode-mic').setAttribute('aria-pressed', String(mode === 'mic'));
    $('#mode-upload').setAttribute('aria-pressed', String(mode === 'upload'));
    $('#panel-mic').hidden = mode !== 'mic';
    $('#panel-upload').hidden = mode !== 'upload';
    if (mode === 'upload') stopLive();
    setStep(Math.max(2, currentStep()));
  }
  function currentStep() {
    return $('#step-3').classList.contains('active') ? 3 : $('#step-2').classList.contains('active') ? 2 : 1;
  }
  $('#mode-mic').addEventListener('click', () => chooseMode('mic'));
  $('#mode-upload').addEventListener('click', () => chooseMode('upload'));

  // ------------------------------------------------------------------ upload
  const drop = $('#drop');
  $('#file').addEventListener('change', (e) => e.target.files[0] && handleFile(e.target.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && handleFile(e.dataTransfer.files[0]));

  async function handleFile(file) {
    try {
      setStatus(`Ouvindo "${file.name}"…`);
      const player = $('#player');
      player.src = URL.createObjectURL(file);
      player.hidden = false;
      const audio = await IO.decodeFile(file);
      await analyzeAndShow(audio.samples, audio.sampleRate, file.name);
      setStatus(`Pronto! "${file.name}" analisado.`);
    } catch (err) {
      console.error(err);
      setStatus('Não consegui ler esse arquivo. Tente um .wav ou .mp3.', true);
    }
  }

  // exemplos sintéticos (se a pasta samples/ existir)
  (async () => {
    const names = ['C', 'G', 'D', 'A', 'E', 'Am', 'Em', 'Dm', 'F', 'G7'];
    try {
      const r = await fetch('samples/C.wav', { method: 'HEAD', cache: 'no-store' });
      if (!r.ok) return;
    } catch (_) { return; }
    $('#example-chips').innerHTML = names.map((n) => `<button class="chip" data-ex="${n}">${n}</button>`).join('');
    $('#examples').hidden = false;
    // ?demo=G carrega um exemplo automaticamente (útil para apresentação); &detalhes abre os detalhes técnicos
    const params = new URLSearchParams(location.search);
    const demo = params.get('demo');
    if (demo && names.includes(demo)) {
      chooseMode('upload');
      if (params.has('detalhes')) $('#result details').open = true;
      const blob = await (await fetch(`samples/${demo}.wav`)).blob();
      await handleFile(new File([blob], `exemplo-${demo}.wav`, { type: 'audio/wav' }));
    }
    $('#example-chips').addEventListener('click', async (e) => {
      const n = e.target.dataset && e.target.dataset.ex;
      if (!n) return;
      const blob = await (await fetch(`samples/${n}.wav`)).blob();
      handleFile(new File([blob], `exemplo-${n}.wav`, { type: 'audio/wav' }));
    });
  })();

  // --------------------------------------------------------------- microfone
  async function ensureMic() {
    if (state.mic && state.mic.running) return state.mic;
    state.mic = state.mic || new IO.Mic({ seconds: 4 });
    await state.mic.start();
    drawViz();
    return state.mic;
  }

  function releaseMic() {
    if (state.mic && state.mic.running && !state.live && !state.recording) state.mic.stop();
  }

  $('#rec').addEventListener('click', async () => {
    if (state.recording) return;
    stopLive();
    let mic;
    try {
      mic = await ensureMic();
    } catch (err) {
      console.error(err);
      setStatus('Não consegui acessar o microfone. Verifique a permissão do navegador.', true);
      return;
    }
    const btn = $('#rec');
    const label = $('#rec-label');
    state.recording = true;
    btn.classList.add('recording');
    btn.setAttribute('aria-label', 'Gravando');
    setStep(2);
    let left = REC_SECONDS;
    label.innerHTML = `<span class="count">${left}</span>`;
    $('#rec-hint').innerHTML = '<b>Toque agora!</b> Deixe as cordas soarem.';
    const timer = setInterval(() => { left--; if (left > 0) label.innerHTML = `<span class="count">${left}</span>`; }, 1000);

    const samples = await mic.record(REC_SECONDS);
    clearInterval(timer);
    state.recording = false;
    btn.classList.remove('recording');
    btn.setAttribute('aria-label', `Gravar ${REC_SECONDS} segundos`);
    label.textContent = 'Gravar';
    $('#rec-hint').innerHTML = 'Quer tentar de novo? Aperte <b>Gravar</b> outra vez.';

    const player = $('#mic-player');
    player.src = URL.createObjectURL(IO.encodeWav(samples, mic.sampleRate));
    player.hidden = false;
    await analyzeAndShow(samples, mic.sampleRate, 'microfone ' + new Date().toLocaleTimeString('pt-BR'));
    releaseMic();
  });

  $('#live').addEventListener('change', (e) => (e.target.checked ? startLive() : stopLive()));

  async function startLive() {
    try {
      await ensureMic();
    } catch (err) {
      $('#live').checked = false;
      setStatus('Não consegui acessar o microfone. Verifique a permissão do navegador.', true);
      return;
    }
    setStep(2);
    $('#rec-hint').innerHTML = 'Ouvindo… toque e o acorde aparece ao lado.';
    const history = [];
    let tick = 0;
    state.live = setInterval(async () => {
      if (state.busy || state.recording || !state.mic || !state.mic.running) return;
      const sr = state.mic.sampleRate;
      const recent = state.mic.latest(1.2);
      if (F.peakAmplitude(recent) < 0.01) { setStatus('Ouvindo… pode tocar.'); return; }
      tick++;
      const useModel = TM.loaded && tick % 3 === 0; // a IA roda a cada ~1,2 s
      const samples = useModel ? state.mic.latest(2.2) : recent;
      await analyzeAndShow(samples, sr, 'microfone (ao vivo)', { onset: useModel ? undefined : 0, live: true, useModel, history });
      setStatus('Ouvindo ao vivo.');
    }, 400);
  }

  function stopLive() {
    $('#live').checked = false;
    if (!state.live) return;
    clearInterval(state.live);
    state.live = null;
    $('#rec-hint').innerHTML = `Aperte <b>Gravar</b> e toque o acorde logo em seguida, deixando as cordas soarem por ${REC_SECONDS} segundos.`;
    setStatus('');
    releaseMic();
  }

  // visualizador estilo equalizador
  function drawViz() {
    const canvas = $('#viz');
    const g = canvas.getContext('2d');
    const bins = new Uint8Array(512);
    const N = 36;
    const frame = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const running = state.mic && state.mic.running;
      if (running) state.mic.analyser.getByteFrequencyData(bins);
      const cs = getComputedStyle(document.documentElement);
      const gap = 3, bw = (w - gap * (N - 1)) / N;
      for (let i = 0; i < N; i++) {
        // faixas em escala logarítmica (mais detalhe nos graves)
        const a = Math.floor(Math.pow(i / N, 2) * 180) + 1;
        const b = Math.floor(Math.pow((i + 1) / N, 2) * 180) + 2;
        let v = 0;
        for (let k = a; k < b; k++) v = Math.max(v, bins[k]);
        const bh = running ? Math.max(3, (v / 255) * h) : 3;
        g.fillStyle = cs.getPropertyValue(i % 2 ? '--accent' : '--accent-2').trim();
        g.globalAlpha = running ? 0.85 : 0.3;
        g.beginPath();
        g.roundRect ? g.roundRect(i * (bw + gap), h - bh, bw, bh, 2) : g.rect(i * (bw + gap), h - bh, bw, bh);
        g.fill();
      }
      g.globalAlpha = 1;
      if (running) requestAnimationFrame(frame);
    };
    frame();
  }
  drawViz();

  // ------------------------------------------------------------------ modelo
  $('#model-load').addEventListener('click', () => loadModel($('#model-url').value || './model/'));

  async function loadModel(url) {
    const st = $('#model-state');
    const badge = $('#model-badge');
    st.textContent = 'Carregando modelo…';
    badge.textContent = 'carregando…';
    try {
      const { labels, source } = await TM.load(url);
      st.innerHTML = `Modelo carregado de <code>${escapeHtml(source)}</code>. Acordes que ele conhece: <b>${labels.map(escapeHtml).join(', ')}</b>.`;
      badge.textContent = `ativo · ${labels.length} acordes`;
      fillExpectedList(labels);
      if (state.last && state.last.samples) await analyzeAndShow(state.last.samples, state.last.sampleRate, state.last.source);
    } catch (err) {
      console.error(err);
      st.textContent = 'Não foi possível carregar o modelo: ' + err.message;
      badge.textContent = 'erro';
    }
  }

  function fillExpectedList(labels) {
    const common = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Am', 'Dm', 'Em', 'Bm', 'G7', 'D7', 'A7', 'E7'];
    const all = [...new Set([...(labels || []), ...common])];
    $('#expected-list').innerHTML = all.map((l) => `<option value="${escapeHtml(l)}">`).join('');
  }
  fillExpectedList([]);

  (async () => {
    if (await TM.localModelExists()) {
      $('#model-url').value = './model/';
      loadModel('./model/');
    }
  })();

  // ----------------------------------------------------------------- análise
  async function analyzeAndShow(samples, sampleRate, sourceName, opts = {}) {
    state.busy = true;
    try {
      const dsp = D.analyze(samples, sampleRate, { onset: opts.onset });
      if (dsp.silent) {
        if (!opts.live) setStatus('Não ouvi nenhum som. Toque mais perto do microfone ou aumente o volume.', true);
        return;
      }

      let tm = null;
      const canvas = $('#spectro');
      if (!opts.live || opts.useModel) {
        IO.renderModelImage(canvas, samples, sampleRate, opts.live ? undefined : dsp.onset);
        if (TM.loaded) tm = await TM.predict(canvas);
      } else if (state.last && state.last.tm) {
        tm = state.last.tm;
      }

      // ao vivo: usa o acorde mais frequente das últimas leituras (evita "piscar")
      let best = dsp.best;
      if (opts.history) {
        opts.history.push(best.symbol);
        if (opts.history.length > 4) opts.history.shift();
        const counts = {};
        opts.history.forEach((s) => (counts[s] = (counts[s] || 0) + 1));
        const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
        best = dsp.ranking.find((r) => r.symbol === top) || best;
      }

      const changed = !state.last || !state.last.shown || state.last.shown !== (tm && tm.length ? tm[0].className : best.symbol);
      state.last = { source: sourceName, dsp, dspBest: best, tm, samples, sampleRate };
      render(dsp, best, tm, changed);
      $('#register').disabled = false;
      setStep(3);
    } finally {
      state.busy = false;
    }
  }

  function render(dsp, best, tm, animate) {
    $('#result-empty').hidden = true;
    $('#result').hidden = false;

    let main = best;
    let confidence = best.confidence;
    let by = 'análise harmônica';
    if (tm && tm.length) {
      const label = tm[0].className;
      const match = dsp.ranking.find((r) => r.symbol === D.normalizeLabel(label));
      main = match ? Object.assign({}, match, { symbol: label }) : { symbol: label, namePt: '', notes: [], notesPt: [] };
      confidence = tm[0].probability;
      by = 'IA (Teachable Machine)';
    }
    state.last.shown = main.symbol;

    const sym = $('#chord-symbol');
    sym.textContent = main.symbol;
    if (animate) { sym.style.animation = 'none'; void sym.offsetWidth; sym.style.animation = ''; }
    $('#chord-name').textContent = main.namePt || '';
    $('#chord-notes').textContent = main.notesPt && main.notesPt.length ? main.notesPt.join(' · ') : '';

    const level = confidence >= 0.75 ? 3 : confidence >= 0.45 ? 2 : 1;
    const words = ['', 'baixa', 'média', 'alta'];
    $('#certainty').innerHTML = `Certeza <span class="dots">${[1, 2, 3].map((i) => `<i class="${i <= level ? 'on' : ''}"></i>`).join('')}</span>
      <b>${words[level]}</b> <span class="badge">${by}</span>`;

    $('#piano').innerHTML = main.notes && main.notes.length ? UI.pianoSvg(main.notes) : '<p class="hint">—</p>';
    const norm = D.normalizeLabel(main.symbol) || main.symbol;
    $('#diagram').innerHTML = UI.guitarSvg(norm) || '<p class="hint">Diagrama não disponível para este acorde.</p>';

    const others = (tm && tm.length > 1)
      ? tm.slice(1, 3).filter((p) => p.probability >= 0.05).map((p) => p.className)
      : dsp.ranking.slice(1, 3).filter((r) => r.confidence >= 0.05).map((r) => r.symbol);
    $('#alts').innerHTML = others.length ? `Também parecido com: <b>${others.map(escapeHtml).join('</b>, <b>')}</b>` : '';

    $('#dsp-bars').innerHTML = dsp.ranking.slice(0, 5).map((r) => bar(r.symbol, r.confidence)).join('');
    $('#tm-bars').innerHTML = tm
      ? tm.slice(0, 5).map((p) => bar(escapeHtml(p.className), p.probability)).join('')
      : '<li class="empty" style="display:block">Nenhum modelo carregado.</li>';

    const det = $('#result details');
    if (det.open) drawChroma($('#chroma'), dsp.chroma, main.notes);
    state.last.chordNotes = main.notes;
  }

  // o cromagrama só é desenhado quando os detalhes estão abertos (precisa de largura)
  $('#result details').addEventListener('toggle', (e) => {
    if (e.target.open && state.last) drawChroma($('#chroma'), state.last.dsp.chroma, state.last.chordNotes);
  });

  function bar(label, p) {
    const pct = (p * 100).toFixed(p >= 0.995 || p < 0.1 ? 0 : 1);
    return `<li><span>${label}</span><span class="track"><span class="fill" style="width:${(p * 100).toFixed(1)}%"></span></span><span class="pct">${pct}%</span></li>`;
  }

  function drawChroma(canvas, chroma, chordNotes) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const g = canvas.getContext('2d');
    g.scale(dpr, dpr);
    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue('--accent').trim();
    const muted = cs.getPropertyValue('--muted').trim();
    const track = cs.getPropertyValue('--surface-2').trim();
    const gap = 6, bw = (w - gap * 11) / 12, labelH = 18;
    g.font = '12px Inter, system-ui, sans-serif';
    g.textAlign = 'center';
    F.NOTE_NAMES.forEach((n, i) => {
      const x = i * (bw + gap);
      const inChord = chordNotes && chordNotes.includes(n);
      const bh = (h - labelH - 4) * chroma[i];
      g.fillStyle = track;
      g.fillRect(x, 0, bw, h - labelH - 4);
      g.fillStyle = inChord ? accent : muted;
      g.globalAlpha = inChord ? 1 : 0.5;
      g.fillRect(x, h - labelH - 4 - bh, bw, bh);
      g.globalAlpha = 1;
      g.fillStyle = muted;
      g.fillText(n, x + bw / 2, h - 4);
    });
  }

  $('#spectro-download').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = $('#spectro').toDataURL('image/png');
    a.download = 'espectrograma.png';
    a.click();
  });

  // --------------------------------------------------------------- avaliação
  const LOG_KEY = 'acordes.testes.v1';
  function readLog() {
    try { return JSON.parse(localStorage.getItem(LOG_KEY)) || []; } catch (_) { return []; }
  }
  function writeLog(log) {
    try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch (_) { /* ignora */ }
  }

  $('#register').addEventListener('click', () => {
    const expected = $('#expected').value.trim();
    if (!expected) { $('#expected').focus(); return; }
    if (!state.last) return;
    const l = state.last;
    const log = readLog();
    log.push({
      when: new Date().toISOString(),
      source: l.source,
      expected,
      dsp: l.dspBest.symbol,
      tm: l.tm ? l.tm[0].className : null,
      tmProb: l.tm ? l.tm[0].probability : null,
    });
    writeLog(log);
    renderLog();
  });

  $('#clear').addEventListener('click', () => {
    if (!readLog().length || confirm('Apagar todos os testes registrados?')) { writeLog([]); renderLog(); }
  });

  $('#export').addEventListener('click', () => {
    const log = readLog();
    const rows = [['n', 'data', 'audio', 'esperado', 'teachable_machine', 'probabilidade_tm', 'acerto_tm', 'analise_harmonica', 'acerto_harmonica']];
    log.forEach((e, i) => rows.push([
      i + 1, e.when, e.source, e.expected,
      e.tm ?? '', e.tmProb != null ? e.tmProb.toFixed(4) : '', e.tm ? (D.sameChord(e.expected, e.tm) ? 1 : 0) : '',
      e.dsp, D.sameChord(e.expected, e.dsp) ? 1 : 0,
    ]));
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'testes-acordes.csv';
    a.click();
  });

  function renderLog() {
    const log = readLog();
    $('#log').innerHTML = log.length ? log.map((e, i) => {
      const tmOk = e.tm ? D.sameChord(e.expected, e.tm) : null;
      const dspOk = D.sameChord(e.expected, e.dsp);
      return `<tr><td>${i + 1}</td><td>${escapeHtml(e.source)}</td><td><b>${escapeHtml(e.expected)}</b></td>
        <td class="${tmOk == null ? '' : tmOk ? 'ok' : 'err'}">${e.tm ? `${tmOk ? '✓' : '✗'} ${escapeHtml(e.tm)} (${(e.tmProb * 100).toFixed(0)}%)` : '—'}</td>
        <td class="${dspOk ? 'ok' : 'err'}">${dspOk ? '✓' : '✗'} ${escapeHtml(e.dsp)}</td></tr>`;
    }).reverse().join('') : '<tr><td colspan="5" class="empty">Nenhum teste registrado ainda.</td></tr>';

    const withTm = log.filter((e) => e.tm);
    const accTm = withTm.length ? withTm.filter((e) => D.sameChord(e.expected, e.tm)).length / withTm.length : null;
    const accDsp = log.length ? log.filter((e) => D.sameChord(e.expected, e.dsp)).length / log.length : null;
    const fmt = (a) => (a == null ? '—' : (a * 100).toFixed(1) + '%');
    $('#stats').innerHTML = `
      <div class="stat"><div class="v">${log.length}</div><div class="l">testes registrados</div></div>
      <div class="stat"><div class="v">${fmt(accTm)}</div><div class="l">acurácia da IA (${withTm.length} testes)</div></div>
      <div class="stat"><div class="v">${fmt(accDsp)}</div><div class="l">acurácia da análise harmônica</div></div>`;

    const classes = {};
    log.forEach((e) => {
      const k = D.normalizeLabel(e.expected) || e.expected;
      const c = (classes[k] = classes[k] || { n: 0, tm: 0, tmN: 0, dsp: 0 });
      c.n++;
      if (D.sameChord(e.expected, e.dsp)) c.dsp++;
      if (e.tm) { c.tmN++; if (D.sameChord(e.expected, e.tm)) c.tm++; }
    });
    const keys = Object.keys(classes).sort();
    $('#per-class').innerHTML = keys.length ? `<h3>Acurácia por acorde</h3><div class="table-wrap"><table>
      <thead><tr><th>Acorde</th><th>Testes</th><th>IA</th><th>Análise harmônica</th></tr></thead><tbody>
      ${keys.map((k) => { const c = classes[k]; return `<tr><td><b>${escapeHtml(k)}</b></td><td>${c.n}</td>
        <td>${c.tmN ? `${c.tm}/${c.tmN} (${((c.tm / c.tmN) * 100).toFixed(0)}%)` : '—'}</td>
        <td>${c.dsp}/${c.n} (${((c.dsp / c.n) * 100).toFixed(0)}%)</td></tr>`; }).join('')}
      </tbody></table></div>` : '';
  }
  renderLog();

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
