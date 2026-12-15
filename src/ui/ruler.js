// The timescale ruler: a log axis from 0.1 ms to 1 week with a tick for every
// part that has a tau. Parts on the canvas are bright; palette parts are dim.
import { h, s, fill } from './dom.js';
import { C, receptorColour, role, roleColour, shortName, tinyName } from './theme.js';

const T0 = 0.1, T1 = 7 * 86400e3;
const DECADES = [[0.1, '0.1 ms'], [1, '1 ms'], [10, '10 ms'], [100, '100 ms'], [1e3, '1 s'], [10e3, '10 s'], [60e3, '1 min'], [600e3, '10 min'], [3600e3, '1 h'], [86400e3, '1 day'], [T1, '1 week']];

/** Part ids in use on the canvas, and the palette's ids. */
export function tauParts(parts, level, build) {
  const used = new Set();
  for (const n of build.nodes) {
    used.add(n.type);
    for (const c of n.channels || parts[n.type]?.params?.channels || []) used.add(c);
  }
  for (const e of build.edges) { used.add(e.receptor); if (e.rule && e.rule !== 'none') used.add(e.rule); }
  for (const d of build.drugs || []) used.add(d);
  const pal = new Set();
  for (const [k, v] of Object.entries(level.palette || {})) if (Array.isArray(v) && k !== 'delays') for (const id of v) if (typeof id === 'string') pal.add(id);
  return { used: [...used].filter((id) => parts[id]?.tau > 0), palette: [...pal].filter((id) => parts[id]?.tau > 0 && !used.has(id)) };
}

function colourOf(parts, id) {
  const p = parts[id];
  if (p.kind === 'receptor') return receptorColour(p);
  if (p.kind === 'cell' || p.kind === 'population' || p.kind === 'modulator') return roleColour(role(parts, id));
  if (p.kind === 'drug') return C.mod;
  return C.soft || '#c9d1dc';
}

export function renderRuler(host, { parts, level, build }) {
  const W = Math.max(300, host.clientWidth - 22), H = 60;
  const L = 8, R = W - 26;
  const x = (t) => L + ((Math.log10(Math.max(T0, Math.min(T1, t))) - Math.log10(T0)) / (Math.log10(T1) - Math.log10(T0))) * (R - L);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H });
  const ya = 43;
  svg.append(s('line', { x1: L, x2: R, y1: ya, y2: ya, stroke: '#4a5363' }));
  for (const [t, lab] of DECADES) {
    svg.append(s('line', { x1: x(t), x2: x(t), y1: ya, y2: ya + 3, stroke: '#4a5363' }));
    svg.append(s('text', { x: x(t), y: ya + 14, 'text-anchor': t === T0 ? 'start' : t === T1 ? 'end' : 'middle' }, lab));
  }
  const { used, palette } = tauParts(parts, level, build);
  const items = [...used.map((id) => ({ id, on: true })), ...palette.map((id) => ({ id, on: false }))]
    .map((q) => ({ ...q, x: x(parts[q.id].tau), text: tinyName(parts[q.id], 14) }))
    .sort((a, b) => (a.on === b.on ? a.x - b.x : a.on ? -1 : 1));
  const ROW_Y = [9, 20, 31];
  const rows = ROW_Y.map(() => []);
  const overlap = (r, a, b) => r.reduce((acc, [p, q]) => acc + Math.max(0, Math.min(b, q) - Math.max(a, p)), 0);
  // Each label tries every row, first centred on its tick, then nudged sideways;
  // a canvas part that still finds no room overlaps least; a palette part is left unlabelled.
  for (const it of items) {
    const w = it.text.length * 6.1 + 8;
    const clampC = (c) => Math.max(L + w / 2, Math.min(R + 20 - w / 2, c));
    const tries = [0, -0.5, 0.5, -1, 1].map((f) => clampC(it.x + f * w));
    let best = null;
    for (const c of tries) for (let k = 0; k < rows.length; k++) {
      const o = overlap(rows[k], c - w / 2, c + w / 2);
      if (!best || o < best.o) best = { o, c, k };
      if (o === 0) break;
    }
    if (best.o > 0 && !it.on) { it.row = -1; continue; }
    rows[best.k].push([best.c - w / 2, best.c + w / 2]); it.row = best.k; it.lx = best.c;
  }
  for (const it of items.sort((a, b) => a.on - b.on)) {
    const col = colourOf(parts, it.id);
    const op = it.on ? 1 : 0.38;
    svg.append(s('line', { x1: it.row >= 0 ? it.lx : it.x, x2: it.x, y1: it.row >= 0 ? ROW_Y[it.row] + 3 : ya - 5, y2: ya, stroke: col, 'stroke-opacity': op * 0.8, 'stroke-width': it.on ? 1.6 : 1 }));
    svg.append(s('circle', { cx: it.x, cy: ya, r: it.on ? 2.6 : 1.8, fill: col, 'fill-opacity': op }));
    if (it.row >= 0) svg.append(s('text', { x: it.lx, y: ROW_Y[it.row], 'text-anchor': 'middle', style: `fill:${col};fill-opacity:${op}` },
      s('title', null, `${parts[it.id].name}: ${parts[it.id].tauLabel || ''}`), it.text));
  }
  fill(host, h('h3', { style: { marginBottom: '0' } }, 'Timescales', h('span', { class: 'sub' }, '· bright: on the canvas, dim: in the parts list')), svg);
}
