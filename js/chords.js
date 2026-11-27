/*
 * chords.js — identificação de acordes por análise harmônica (referência/baseline).
 *
 * Compara o cromagrama do áudio com "moldes" (templates) de cada acorde.
 * Os moldes já incluem os harmônicos naturais das cordas, o que evita
 * confundir, por exemplo, Lá menor com Lá maior (o 5º harmônico da
 * fundamental soa como uma terça maior).
 *
 * Depende de features.js.
 */
(function (root) {
  'use strict';

  const F = root.ChordFeatures || (typeof require !== 'undefined' ? require('./features.js') : null);
  const NOTE_NAMES = F.NOTE_NAMES;
  const NOTE_NAMES_PT = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];
  const FLAT_ALIASES = { 1: 'Db', 3: 'Eb', 6: 'Gb', 8: 'Ab', 10: 'Bb' };

  // penalty < 1 favorece tríades quando a diferença é pequena
  const QUALITIES = [
    { id: '', name: 'maior', intervals: [0, 4, 7], penalty: 1.0 },
    { id: 'm', name: 'menor', intervals: [0, 3, 7], penalty: 1.0 },
    { id: '7', name: 'com sétima', intervals: [0, 4, 7, 10], penalty: 0.98 },
    { id: 'm7', name: 'menor com sétima', intervals: [0, 3, 7, 10], penalty: 0.98 },
    { id: 'maj7', name: 'com sétima maior', intervals: [0, 4, 7, 11], penalty: 0.975 },
    { id: 'sus2', name: 'suspenso (2ª)', intervals: [0, 2, 7], penalty: 0.97 },
    { id: 'sus4', name: 'suspenso (4ª)', intervals: [0, 5, 7], penalty: 0.97 },
    { id: 'dim', name: 'diminuto', intervals: [0, 3, 6], penalty: 0.97 },
  ];

  const HARMONIC_WEIGHTS = [1, 0.8, 0.65, 0.5, 0.4, 0.3];

  function buildTemplate(root, intervals) {
    const t = new Float64Array(12);
    for (const iv of intervals) {
      HARMONIC_WEIGHTS.forEach((w, i) => {
        const h = i + 1;
        const pc = (root + iv + Math.round(12 * Math.log2(h))) % 12;
        t[pc] += w;
      });
    }
    const norm = Math.hypot(...t);
    return Array.from(t, (v) => v / norm);
  }

  const CANDIDATES = [];
  for (let r = 0; r < 12; r++) {
    for (const q of QUALITIES) {
      CANDIDATES.push({
        root: r,
        quality: q,
        symbol: NOTE_NAMES[r] + q.id,
        template: buildTemplate(r, q.intervals),
        notes: q.intervals.map((iv) => (r + iv) % 12),
      });
    }
  }

  function describe(c) {
    const alias = FLAT_ALIASES[c.root] ? ` / ${FLAT_ALIASES[c.root]}${c.quality.id}` : '';
    return {
      symbol: c.symbol,
      alias: alias.replace(' / ', ''),
      namePt: `${NOTE_NAMES_PT[c.root]} ${c.quality.name}`,
      notes: c.notes.map((n) => NOTE_NAMES[n]),
      notesPt: c.notes.map((n) => NOTE_NAMES_PT[n]),
    };
  }

  /** Ordena todos os acordes candidatos pela semelhança com o cromagrama. */
  function rankChords(chroma, bass) {
    const cn = Math.hypot(...chroma) || 1;
    const scored = CANDIDATES.map((c) => {
      let dot = 0;
      for (let i = 0; i < 12; i++) dot += chroma[i] * c.template[i];
      const cos = dot / cn;
      const bassBonus = bass ? 0.08 * bass[c.root] : 0;
      return { c, score: (cos + bassBonus) * c.quality.penalty };
    }).sort((a, b) => b.score - a.score);

    // "confiança" relativa: softmax dos escores
    const T = 0.025;
    const top = scored[0].score;
    let sum = 0;
    const exps = scored.map((s) => {
      const e = Math.exp((s.score - top) / T);
      sum += e;
      return e;
    });
    return scored.map((s, i) => Object.assign(describe(s.c), {
      score: s.score,
      confidence: exps[i] / sum,
    }));
  }

  /**
   * Análise completa de um trecho de áudio mono.
   * opts.onset: força o início (amostras); opts.maxDuration: segundos analisados.
   */
  function analyze(samples, sampleRate, opts = {}) {
    const peak = F.peakAmplitude(samples);
    if (peak < (opts.silenceThreshold || 0.003)) return { silent: true, peak };
    const onset = opts.onset != null ? opts.onset : F.findOnset(samples, sampleRate);
    const end = Math.min(samples.length, onset + Math.round((opts.maxDuration || 2.5) * sampleRate));
    const { chroma, bass } = F.chromagram(samples, sampleRate, { start: onset, end });
    const ranking = rankChords(chroma, bass);
    return {
      silent: false,
      peak,
      onset,
      chroma,
      bass,
      ranking,
      best: ranking[0],
      activeNotes: chroma
        .map((v, i) => ({ v, n: NOTE_NAMES[i] }))
        .filter((x) => x.v >= 0.5)
        .sort((a, b) => b.v - a.v)
        .map((x) => x.n),
    };
  }

  // ------------------------------------------------ normalização de rótulos
  const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const SOLFEGE = [['do', 0], ['dó', 0], ['re', 2], ['ré', 2], ['mi', 4], ['fa', 5], ['fá', 5], ['sol', 7], ['la', 9], ['lá', 9], ['si', 11]];
  const QUALITY_ALIASES = {
    '': '', maj: '', major: '', maior: '', M: '',
    m: 'm', min: 'm', minor: 'm', menor: 'm', '-': 'm',
    7: '7', dom7: '7', m7: 'm7', min7: 'm7', maj7: 'maj7', M7: 'maj7', '7M': 'maj7',
    sus2: 'sus2', sus4: 'sus4', sus: 'sus4', dim: 'dim', '°': 'dim', o: 'dim',
  };

  /** "Bb", "A#", "lá menor", "Am", "a_minor" → forma canônica ("A#", "Am"...). Retorna null se não reconhecer. */
  function normalizeLabel(label) {
    if (!label) return null;
    let s = String(label).trim().replace(/[_\s]+/g, ' ');
    let pc = null, rest = '';
    const m = s.match(/^([A-Ga-g])([#b♯♭]?)(.*)$/);
    const lower = s.toLowerCase();
    const sol = SOLFEGE.find(([n]) => lower.startsWith(n));
    if (sol && (!m || lower.length > 1 && /^[a-zà-ú]{2}/.test(lower))) {
      pc = sol[1];
      rest = s.slice(sol[0].length);
      const acc = rest.match(/^\s*([#b♯♭]|sustenido|bemol)/i);
      if (acc) {
        pc += /#|♯|sustenido/i.test(acc[1]) ? 1 : -1;
        rest = rest.slice(acc[0].length);
      }
    } else if (m) {
      pc = LETTER[m[1].toUpperCase()];
      if (m[2] === '#' || m[2] === '♯') pc += 1;
      if (m[2] === 'b' || m[2] === '♭') pc -= 1;
      rest = m[3];
    } else {
      return null;
    }
    pc = (pc + 12) % 12;
    rest = rest.trim().replace(/^ /, '');
    const key = rest.replace(/\s+/g, '');
    let q = QUALITY_ALIASES[key];
    if (q === undefined) q = QUALITY_ALIASES[key.toLowerCase()];
    if (q === undefined) return NOTE_NAMES[pc] + key; // desconhecido: mantém
    return NOTE_NAMES[pc] + q;
  }

  function sameChord(a, b) {
    const na = normalizeLabel(a), nb = normalizeLabel(b);
    if (na == null || nb == null) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
    return na === nb;
  }

  const api = { QUALITIES, NOTE_NAMES_PT, rankChords, analyze, normalizeLabel, sameChord };
  root.ChordDSP = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
