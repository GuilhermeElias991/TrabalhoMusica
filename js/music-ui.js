/*
 * music-ui.js — desenhos musicais em SVG: teclado de piano e diagrama de acorde no violão.
 */
(function (root) {
  'use strict';

  const NOTE_NAMES = root.ChordFeatures.NOTE_NAMES;

  // ---------------------------------------------------------------- teclado
  const WHITE = [0, 2, 4, 5, 7, 9, 11];
  const BLACK_AFTER = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 }; // pc preto → índice da tecla branca à esquerda

  /** Teclado de 2 oitavas com as notas do acorde destacadas (fundamental em destaque). */
  function pianoSvg(notes) {
    const pcs = notes.map((n) => NOTE_NAMES.indexOf(n));
    const rootPc = pcs[0];
    const active = new Map(); // posição absoluta (0..23) → nome
    pcs.forEach((pc, i) => {
      const pos = rootPc + ((pc - rootPc + 12) % 12);
      active.set(pos, { name: NOTE_NAMES[pc], root: i === 0 });
    });

    const ww = 22, wh = 92, bw = 13, bh = 56, octaves = 2;
    const W = ww * 7 * octaves;
    let whites = '', blacks = '', labels = '';
    for (let o = 0; o < octaves; o++) {
      WHITE.forEach((pc, i) => {
        const x = (o * 7 + i) * ww;
        const a = active.get(o * 12 + pc);
        const fill = a ? (a.root ? 'var(--accent)' : 'var(--accent-2)') : '#fdfbf7';
        whites += `<rect x="${x + 0.5}" y="0.5" width="${ww - 1}" height="${wh}" rx="3" fill="${fill}" stroke="#8a7a66" stroke-width="1"/>`;
        if (a) labels += `<text x="${x + ww / 2}" y="${wh - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="${a.root ? 'var(--on-accent)' : 'var(--on-accent-2)'}">${a.name}</text>`;
      });
      Object.entries(BLACK_AFTER).forEach(([pc, wi]) => {
        const x = (o * 7 + wi + 1) * ww - bw / 2;
        const a = active.get(o * 12 + Number(pc));
        const fill = a ? (a.root ? 'var(--accent)' : 'var(--accent-2)') : '#231c15';
        blacks += `<rect x="${x}" y="0.5" width="${bw}" height="${bh}" rx="2" fill="${fill}" stroke="#231c15" stroke-width="1"/>`;
        if (a) labels += `<text x="${x + bw / 2}" y="${bh - 7}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${a.root ? 'var(--on-accent)' : 'var(--on-accent-2)'}">${a.name}</text>`;
      });
    }
    return `<svg viewBox="0 0 ${W + 1} ${wh + 1}" role="img" aria-label="Teclado com as notas ${notes.join(', ')}">${whites}${blacks}${labels}</svg>`;
  }

  // ---------------------------------------------------------- violão
  // casas por corda, da 6ª (Mi grave) à 1ª (Mi agudo); -1 = não tocar, 0 = solta
  const SHAPES = {
    C: [-1, 3, 2, 0, 1, 0], 'C#': [-1, 4, 6, 6, 6, 4], D: [-1, -1, 0, 2, 3, 2], 'D#': [-1, 6, 8, 8, 8, 6],
    E: [0, 2, 2, 1, 0, 0], F: [1, 3, 3, 2, 1, 1], 'F#': [2, 4, 4, 3, 2, 2], G: [3, 2, 0, 0, 0, 3],
    'G#': [4, 6, 6, 5, 4, 4], A: [-1, 0, 2, 2, 2, 0], 'A#': [-1, 1, 3, 3, 3, 1], B: [-1, 2, 4, 4, 4, 2],
    Cm: [-1, 3, 5, 5, 4, 3], 'C#m': [-1, 4, 6, 6, 5, 4], Dm: [-1, -1, 0, 2, 3, 1], 'D#m': [-1, 6, 8, 8, 7, 6],
    Em: [0, 2, 2, 0, 0, 0], Fm: [1, 3, 3, 1, 1, 1], 'F#m': [2, 4, 4, 2, 2, 2], Gm: [3, 5, 5, 3, 3, 3],
    'G#m': [4, 6, 6, 4, 4, 4], Am: [-1, 0, 2, 2, 1, 0], 'A#m': [-1, 1, 3, 3, 2, 1], Bm: [-1, 2, 4, 4, 3, 2],
    C7: [-1, 3, 2, 3, 1, 0], D7: [-1, -1, 0, 2, 1, 2], E7: [0, 2, 0, 1, 0, 0], F7: [1, 3, 1, 2, 1, 1],
    G7: [3, 2, 0, 0, 0, 1], A7: [-1, 0, 2, 0, 2, 0], B7: [-1, 2, 1, 2, 0, 2],
    Cm7: [-1, 3, 5, 3, 4, 3], Dm7: [-1, -1, 0, 2, 1, 1], Em7: [0, 2, 0, 0, 0, 0], Am7: [-1, 0, 2, 0, 1, 0], Bm7: [-1, 2, 4, 2, 3, 2],
    Cmaj7: [-1, 3, 2, 0, 0, 0], Dmaj7: [-1, -1, 0, 2, 2, 2], Emaj7: [0, 2, 1, 1, 0, 0], Fmaj7: [-1, -1, 3, 2, 1, 0],
    Gmaj7: [3, 2, 0, 0, 0, 2], Amaj7: [-1, 0, 2, 1, 2, 0],
    Dsus2: [-1, -1, 0, 2, 3, 0], Dsus4: [-1, -1, 0, 2, 3, 3], Asus2: [-1, 0, 2, 2, 0, 0], Asus4: [-1, 0, 2, 2, 3, 0],
    Esus4: [0, 2, 2, 2, 0, 0], Gsus4: [3, 3, 0, 0, 1, 3], Csus2: [-1, 3, 0, 0, 1, 3],
    Bdim: [-1, 2, 3, 4, 3, -1], Edim: [0, 1, 2, 0, -1, -1],
  };

  function guitarSvg(symbol) {
    const shape = SHAPES[symbol];
    if (!shape) return null;
    const played = shape.filter((f) => f > 0);
    const maxF = played.length ? Math.max(...played) : 0;
    const minF = played.length ? Math.min(...played) : 0;
    const base = maxF <= 4 ? 1 : minF;
    const x0 = 22, dx = 18, y0 = 26, dy = 24, frets = 5;
    const W = x0 * 2 + dx * 5, H = y0 + dy * frets + 10;
    let s = '';

    // pestana/nut ou número da casa
    if (base === 1) s += `<rect x="${x0 - 1}" y="${y0 - 4}" width="${dx * 5 + 2}" height="5" fill="var(--text)"/>`;
    else s += `<text x="${x0 - 8}" y="${y0 + dy / 2 + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${base}ª</text>`;
    for (let f = 0; f <= frets; f++) s += `<line x1="${x0}" y1="${y0 + f * dy}" x2="${x0 + dx * 5}" y2="${y0 + f * dy}" stroke="var(--muted)" stroke-width="1.2"/>`;
    for (let i = 0; i < 6; i++) s += `<line x1="${x0 + i * dx}" y1="${y0}" x2="${x0 + i * dx}" y2="${y0 + dy * frets}" stroke="var(--muted)" stroke-width="${1 + (5 - i) * 0.25}"/>`;

    // pestana (barra) quando o mesmo dedo prende várias cordas
    const first = shape.findIndex((f) => f >= 0);
    if (minF > 0 && shape[first] === minF && shape[5] === minF) {
      const y = y0 + (minF - base + 0.5) * dy;
      s += `<rect x="${x0 + first * dx - 7}" y="${y - 7}" width="${(5 - first) * dx + 14}" height="14" rx="7" fill="var(--accent)"/>`;
    }

    shape.forEach((f, i) => {
      const x = x0 + i * dx;
      if (f < 0) s += `<text x="${x}" y="${y0 - 10}" text-anchor="middle" font-size="12" fill="var(--muted)">×</text>`;
      else if (f === 0) s += `<circle cx="${x}" cy="${y0 - 14}" r="4.5" fill="none" stroke="var(--muted)" stroke-width="1.5"/>`;
      else s += `<circle cx="${x}" cy="${y0 + (f - base + 0.5) * dy}" r="7" fill="var(--accent)"/>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Diagrama do acorde ${symbol} no violão">${s}</svg>`;
  }

  root.MusicUI = { pianoSvg, guitarSvg, SHAPES };
})(window);
