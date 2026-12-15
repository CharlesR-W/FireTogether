// The timescale ruler (opened in the rail): a log axis from 0.1 ms to 1 week with a tick for every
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

/** A vertical log axis (fast at the top, slow at the bottom) that fits the narrow
 *  rail. Each timed part gets a dot on the axis and a label to its right; labels
 *  that would collide are pushed apart along the axis and joined to their dot by
 *  a leader line. Bright: on the bench. Dim: only in the parts list. */
export function renderRuler(host, { parts, level, build }) {
  const { used, palette } = tauParts(parts, level, build);
  const tick = (id, on, slow) => {
    const p = parts[id], tau = slow ? slowTau(p) : p.tau;
    if (!(tau > 0)) return null;
    const when = slow ? p.tauSlowLabel || `~${fmtTau(tau)}` : p.tauLabel || fmtTau(tau);
    return { id, on, slow, tau, text: abbrName(p, 18) + (slow ? ' adapts' : ''), when,
      title: slow ? `${p.name}: adapts over ${when}` : `${p.name}: ${when}` };
  };
  const items = [...used.map((id) => [id, true]), ...palette.map((id) => [id, false])]
    .flatMap(([id, on]) => [tick(id, on, false), tick(id, on, true)]).filter(Boolean);
  const fs = parseFloat(getComputedStyle(host).getPropertyValue('--tiny')) || 12;   // the rail's small type
  const LINE = Math.round(fs * 1.3);                 // label pitch
  const W = Math.max(220, (host.clientWidth || 260) - 4);
  const room = (host.closest('.rail-body')?.clientHeight || 0) - 70;
  const H = Math.max(320, room, items.length * LINE + 40);
  const T = 12, B = H - 12, AX = Math.round(fs * 4.9), LX = AX + Math.round(fs * 2.6);   // axis x; labels start at LX
  const y = (t) => T + ((Math.log10(Math.max(T0, Math.min(T1, t))) - Math.log10(T0)) / (Math.log10(T1) - Math.log10(T0))) * (B - T);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ruler-v' });
  svg.append(s('line', { x1: AX, x2: AX, y1: T, y2: B, stroke: C.line || '#4a5363' }));
  for (const [t, lab] of DECADES) {
    svg.append(s('line', { x1: AX - 4, x2: AX, y1: y(t), y2: y(t), stroke: C.line || '#4a5363' }));
    svg.append(s('text', { x: AX - 8, y: y(t) + fs * 0.3, 'text-anchor': 'end', class: 'dec' }, lab));
  }
  // one-dimensional de-overlap: in axis order, push each label below the last,
  // then, if the stack runs off the bottom, pull the tail back up
  items.sort((a, b) => y(a.tau) - y(b.tau) || (b.on - a.on));
  let last = -Infinity;
  for (const it of items) { it.ly = Math.max(y(it.tau), last + LINE); last = it.ly; }
  let floor = B;
  for (let i = items.length - 1; i >= 0; i--) { if (items[i].ly > floor) items[i].ly = floor; floor = items[i].ly - LINE; }
  for (const it of [...items].sort((a, b) => a.on - b.on)) {
    const col = colourOf(parts, it.id), op = it.on ? 1 : 0.42, ya = y(it.tau);
    svg.append(s('polyline', { points: `${AX},${ya} ${AX + 14},${ya} ${LX - 6},${it.ly} ${LX - 2},${it.ly}`, fill: 'none', stroke: col,
      'stroke-opacity': op * 0.8, 'stroke-width': it.on ? 1.4 : 1, 'stroke-dasharray': it.slow ? '2 2' : null }));
    svg.append(s('circle', { cx: AX, cy: ya, r: it.on ? 3 : 2, fill: it.slow ? 'none' : col, stroke: it.slow ? col : null, 'fill-opacity': op, 'stroke-opacity': op }, s('title', null, it.title)));
    svg.append(s('text', { x: LX, y: it.ly + fs * 0.3, style: `fill:${col};fill-opacity:${op}`, class: it.on ? 'on' : '' }, s('title', null, it.title), it.text,
      s('tspan', { class: 'when', dx: 6 }, it.slow ? '' : it.when)));
  }
  fill(host, h('p', { class: 'note' }, 'How long each part remembers. Bright: on the bench. Dim: in the parts list only. Dashed: a slow second clock.'),
    items.length ? svg : h('p', { class: 'note' }, 'No timed parts on this level.'));
}
