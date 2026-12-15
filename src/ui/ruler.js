// The timescale ruler: a log axis from 0.1 ms to 1 week with a tick for every
// part that has a tau. Parts on the canvas are bright; palette parts are dim.
// A part with a slow clock as well (tauSlow, e.g. a modulatory receptor that
// adapts over days) gets a second, dashed tick.
import { h, s, fill } from './dom.js';
import { C, receptorColour, role, roleColour, abbrName, fmtTau } from './theme.js';
import { givenDrugs } from './drugs.js';

const T0 = 0.1, T1 = 7 * 86400e3;
const DECADES = [[0.1, '0.1 ms'], [1, '1 ms'], [10, '10 ms'], [100, '100 ms'], [1e3, '1 s'], [10e3, '10 s'], [60e3, '1 min'], [600e3, '10 min'], [3600e3, '1 h'], [86400e3, '1 day'], [T1, '1 week']];

/** Part ids in use on the canvas, and the palette's ids. */
export function tauParts(parts, level, build) {
  const used = new Set();
  const list = (x) => (Array.isArray(x) ? x : []);
  for (const n of list(build.nodes)) {
    used.add(n.type);
    for (const c of list(n.channels ?? parts[n.type]?.params?.channels)) used.add(c);
  }
  for (const e of list(build.edges)) { used.add(e.receptor); if (e.rule && e.rule !== 'none') used.add(e.rule); }
  for (const d of givenDrugs(build)) used.add(d.id);
  const pal = new Set();
  for (const [k, v] of Object.entries(level.palette || {})) if (Array.isArray(v) && k !== 'delays') for (const id of v) if (typeof id === 'string') pal.add(id);
  const timed = (id) => typeof id === 'string' && (parts[id]?.tau > 0 || slowTau(parts[id]) > 0);
  return { used: [...used].filter(timed), palette: [...pal].filter((id) => timed(id) && !used.has(id)) };
}

const DAY = 86400e3;
/** The slow time constant in ms, or 0. `tauSlow` is in ms like `tau` (a value below
 *  `tau` can only mean days, so it is read as days); without it, `params.tauSlow`
 *  (days: the rate engine's adaptation) counts when the part adapts at all. */
export function slowTau(p) {
  if (!p) return 0;
  if (p.tauSlow > 0) return p.tauSlow < (p.tau || 0) ? p.tauSlow * DAY : p.tauSlow;
  const q = p.params || {};
  return q.tauSlow > 0 && (q.adapt > 0 || q.adaptAuto > 0) ? q.tauSlow * DAY : 0;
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
  const tick = (id, on, slow) => {
    const p = parts[id], tau = slow ? slowTau(p) : p.tau;
    if (!(tau > 0)) return null;
    const when = slow ? p.tauSlowLabel || `~${fmtTau(tau)}` : p.tauLabel || '';
    return { id, on, slow, x: x(tau), text: abbrName(p) + (slow ? ' adapts' : ''),
      title: slow ? `${p.name}: adapts over ${when}` : `${p.name}: ${when}` };
  };
  const items = [...used.map((id) => [id, true]), ...palette.map((id) => [id, false])]
    .flatMap(([id, on]) => [tick(id, on, false), tick(id, on, true)]).filter(Boolean)
    .sort((a, b) => (a.on === b.on ? a.x - b.x : a.on ? -1 : 1));
  const ROW_Y = [9, 20, 31];
  const rows = ROW_Y.map(() => []);
  const GAP = 7;   // clear space between neighbouring labels
  const overlap = (r, a, b) => r.reduce((acc, [p, q]) => acc + Math.max(0, Math.min(b, q) - Math.max(a, p)), 0);
  // Leader lines must not cross each other or run through another label
  // (labels crowd where several parts adapt over about a week).
  const segs = [], boxes = [];
  const xAt = (g, y) => (g.y2 === g.y1 ? g.x1 : g.x1 + ((g.x2 - g.x1) * (y - g.y1)) / (g.y2 - g.y1));
  const hitsBox = (g, b) => {
    const yt = Math.max(b.yt, g.y1), yb = Math.min(b.yb, g.y2);
    if (yt > yb) return false;
    const xa = xAt(g, yt), xb = xAt(g, yb);
    return Math.max(xa, xb) > b.a && Math.min(xa, xb) < b.b;
  };
  const cross = (g, q) => {
    const d = (q.y2 - q.y1) * (g.x2 - g.x1) - (q.x2 - q.x1) * (g.y2 - g.y1);
    if (!d) return false;
    const u = ((q.x2 - q.x1) * (g.y1 - q.y1) - (q.y2 - q.y1) * (g.x1 - q.x1)) / d;
    const v = ((g.x2 - g.x1) * (g.y1 - q.y1) - (g.y2 - g.y1) * (g.x1 - q.x1)) / d;
    return u > 0 && u < 1 && v > 0 && v < 1 && g.y1 + u * (g.y2 - g.y1) < ya - 2;   // meeting at the axis is fine
  };
  const tangles = (g, b) => segs.filter((q) => cross(g, q) || hitsBox(q, b)).length + boxes.filter((q) => hitsBox(g, q)).length;
  // Each label tries every row, first centred on its tick, then nudged sideways
  // further each time (the leader line shows whose it is). Overlap with other
  // labels costs most; among places that overlap equally, fewest tangles wins. A canvas part that finds no
  // clean place takes the cheapest; a palette part is left unlabelled.
  for (const it of items) {
    const w = it.text.length * 6.1 + GAP;
    const clampC = (c) => Math.max(L + w / 2, Math.min(R + 20 - w / 2, c));
    const tries = [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2.2, 2.2, -3, 3].map((f) => clampC(it.x + f * w));
    let best = null;
    for (const c of tries) for (let k = 0; k < rows.length; k++) {
      const g = { x1: c, y1: ROW_Y[k] + 3, x2: it.x, y2: ya };
      const b = { a: c - w / 2 + GAP / 2, b: c + w / 2 - GAP / 2, yt: ROW_Y[k] - 8, yb: ROW_Y[k] + 2 };
      const ov = overlap(rows[k], c - w / 2, c + w / 2), o = ov * 1000 + tangles(g, b);   // overlap first, then tangles
      if (!best || o < best.o) best = { o, ov, c, k, g, b };
      if (o === 0) break;
    }
    if (best.ov > 0 && !it.on) { it.row = -1; continue; }
    rows[best.k].push([best.c - w / 2, best.c + w / 2]); it.row = best.k; it.lx = best.c;
    segs.push(best.g); boxes.push(best.b);
  }
  for (const it of items.sort((a, b) => a.on - b.on)) {
    const col = colourOf(parts, it.id);
    const op = it.on ? 1 : 0.38;
    svg.append(s('line', { x1: it.row >= 0 ? it.lx : it.x, x2: it.x, y1: it.row >= 0 ? ROW_Y[it.row] + 3 : ya - 5, y2: ya, stroke: col, 'stroke-opacity': op * 0.8, 'stroke-width': it.on ? 1.6 : 1,
      'stroke-dasharray': it.slow ? '2 2' : null }));
    svg.append(s('circle', { cx: it.x, cy: ya, r: it.on ? 2.6 : 1.8, fill: it.slow ? 'none' : col, stroke: it.slow ? col : null, 'fill-opacity': op, 'stroke-opacity': op }, s('title', null, it.title)));
    if (it.row >= 0) svg.append(s('text', { x: it.lx, y: ROW_Y[it.row], 'text-anchor': 'middle', style: `fill:${col};fill-opacity:${op}` },
      s('title', null, it.title), it.text));
  }
  fill(host, h('h3', { style: { marginBottom: '0' } }, 'Timescales', h('span', { class: 'sub' }, '· bright: on the canvas, dim: in the parts list')), svg);
}
