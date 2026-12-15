// Colours, part glyphs and number formatting shared by every screen.
import { s } from './dom.js';

export const C = {
  bg: '#14181f', panel: '#1b2029', item: '#222833', line: '#2b3341', grid: '#20262f',
  text: '#e3e8ef', dim: '#8d98a8', faint: '#5d6775',
  exc: '#ff9a3c', inh: '#5aa9ff', mod: '#b58cff', input: '#aab4c2',
  pass: '#4cd07d', fail: '#ff5c5c', accent: '#ffd23f',
};

// Broadcast (modulatory) transmitters are drawn purple; glutamate, GABA and
// acetylcholine at fast synapses are drawn by their sign.
export const MOD_TX = new Set(['da', 'ne', '5ht', 'ado', 'orx', 'orexin', 'ha', 'opi', 'opioid', 'mod']);

/** 'exc' | 'inh' | 'mod' | 'input' | 'neutral' for a node (or a part id + opts). */
export function role(parts, type, opts = {}) {
  const p = parts[type] || {};
  if (type === 'input' || type === 'current' || p.params?.special || p.role === 'input') return 'input';
  const tx = opts?.transmitter || p.transmitter;
  if (p.kind === 'modulator' || MOD_TX.has(tx)) return 'mod';
  // a population with no sign but a transmitter (e.g. basal forebrain, ACh) is modulatory
  if (p.kind === 'population' && p.sign === 0 && tx) return 'mod';
  if ((p.sign ?? 1) < 0) return 'inh';
  if (p.sign === 0) return 'neutral';
  return 'exc';
}
export const roleColour = (r) => ({ exc: C.exc, inh: C.inh, mod: C.mod, input: C.input, neutral: C.input }[r] || C.dim);

/** Colour of a receptor/edge by the sign of its effect. */
export function receptorColour(p) {
  if (!p) return C.dim;
  if (p.params?.mod || MOD_TX.has(p.transmitter)) return C.mod;
  if (p.sign < 0) return C.inh;
  if (p.sign > 0) return C.exc;
  return C.input;
}

/** Transmitter a node releases (Dale), honouring an input's override. */
export function transmitterOf(parts, node) {
  return node.opts?.transmitter || parts[node.type]?.transmitter;
}

/**
 * SVG glyph for a part, centred on (0,0), about 2r across.
 * Cells: excitatory triangle, inhibitory circle, modulatory diamond; part.glyph
 * 'ring' or 'dot' gives a variant. Populations: rounded tile. Inputs: grey arrow.
 */
export function glyph(parts, type, r = 12, opts = {}) {
  const p = parts[type] || {};
  const rl = role(parts, type, opts);
  const col = roleColour(rl);
  const variant = p.glyph || 'filled';
  const filled = variant === 'filled';
  const st = { fill: filled ? col : 'none', stroke: col, 'stroke-width': filled ? 0 : 2.2 };
  const g = s('g', { class: `glyph ${rl}` });
  if (p.kind === 'population') {
    const w = r * 3.4, hh = r * 2.1;
    g.append(s('rect', { x: -w / 2, y: -hh / 2, width: w, height: hh, rx: 7, fill: col, 'fill-opacity': 0.16, stroke: col, 'stroke-width': 1.8 }));
    const mini = r * 0.42;
    for (let i = -1; i <= 1; i++) g.append(shape(rl, i * mini * 2.4, 0, mini, { fill: col }));
    return g;
  }
  if (rl === 'input') {
    if (type === 'current' || p.params?.special === 'current') {
      g.append(s('path', { d: `M${-r * 0.9},0 h${r * 0.4} l${r * 0.25},${-r * 0.5} l${r * 0.5},${r} l${r * 0.25},${-r * 0.5} h${r * 0.4}`, fill: 'none', stroke: col, 'stroke-width': 2 }));
      return g;
    }
    g.append(s('path', { d: `M${-r * 0.8},${-r * 0.55} L${r * 0.55},0 L${-r * 0.8},${r * 0.55} L${-r * 0.4},0 z`, fill: col }));
    return g;
  }
  g.append(shape(rl, 0, 0, r, st));
  if (variant === 'dot') g.append(shape(rl, 0, rl === 'exc' ? r * 0.2 : 0, r * 0.33, { fill: col }));
  return g;
}

function shape(rl, x, y, r, attrs) {
  if (rl === 'neutral') return s('rect', { x: x - r * 0.85, y: y - r * 0.85, width: r * 1.7, height: r * 1.7, rx: 3, ...attrs });
  if (rl === 'exc') {
    const hgt = r * 1.9, half = r * 1.05;
    return s('polygon', { points: `${x},${y - hgt * 0.58} ${x - half},${y + hgt * 0.42} ${x + half},${y + hgt * 0.42}`, ...attrs, 'stroke-linejoin': 'round' });
  }
  if (rl === 'mod') return s('polygon', { points: `${x},${y - r * 1.1} ${x + r},${y} ${x},${y + r * 1.1} ${x - r},${y}`, ...attrs, 'stroke-linejoin': 'round' });
  return s('circle', { cx: x, cy: y, r, ...attrs });
}

/** Small standalone SVG of a part's glyph, for lists. */
export function glyphIcon(parts, type, size = 26, opts) {
  const pop = parts[type]?.kind === 'population';
  const w = pop ? size * 1.5 : size;
  const svg = s('svg', { width: w, height: size, viewBox: `${-w / 2} ${-size / 2} ${w} ${size}`, class: 'icon' });
  svg.append(glyph(parts, type, pop ? size * 0.26 : size * 0.38, opts));
  return svg;
}

/** '0.8 ms', '20 ms', '1.5 s', '3 min', '2 h', '1 day' */
export function fmtTau(ms) {
  if (ms == null || !isFinite(ms)) return '';
  const r = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
  if (ms < 1000) return `${r(ms)} ms`;
  if (ms < 60e3) return `${r(ms / 1000)} s`;
  if (ms < 3600e3) return `${r(ms / 60e3)} min`;
  if (ms < 86400e3) return `${r(ms / 3600e3)} h`;
  if (ms < 7 * 86400e3) { const d = r(ms / 86400e3); return `${d} day${d === 1 ? '' : 's'}`; }
  const w = r(ms / (7 * 86400e3)); return `${w} week${w === 1 ? '' : 's'}`;
}
export const tauText = (p) => (p ? p.tauLabel || fmtTau(p.tau) : '');

/** Short display name for part ids, e.g. in edge labels. */
export function shortName(p) {
  if (!p) return '?';
  if (p.short) return p.short;
  const n = p.name || p.id || '?';
  // "PV basket cell" -> "PV basket", "Kv3 channel" -> "Kv3"; keep one-word names whole
  const cut = n.replace(/ (cell|cells|channel|receptor|synapse|rule)$/i, '');
  return cut.length >= 2 ? cut : n;
}

/** Shortest name, for labels in tight places: no bracketed aside, at most `max` characters. */
export function tinyName(p, max = 16) {
  const n = shortName(p).replace(/\s+\(.*?\)/g, '').trim() || shortName(p);
  return n.length > max ? n.slice(0, max - 1).trimEnd() + '…' : n;
}

// Standard abbreviations for the long population names, for the tightest labels
// (the timescale ruler). Interface-only: the part's own name is used everywhere else.
const ABBR = {
  ctxE: 'Ctx pyr', ctxI: 'Ctx inh', thal: 'Thal', trn: 'TRN', d1msn: 'Str D1', d2msn: 'Str D2', gpe: 'GPe', gpi: 'GPi/SNr',
  stn: 'STN', nac: 'NAc', granule: 'Granule', mli: 'Basket/st.', purkinje: 'Purkinje', dcn: 'DCN', io: 'Inf. olive', ec: 'EC',
  dg: 'DG', ca3: 'CA3', ca1: 'CA1', vta: 'VTA', snc: 'SNc', vtagaba: 'VTA GABA', lc: 'LC', raphe: 'Raphe', bf: 'Basal fb',
  tmn: 'TMN', orexin: 'Orexin', vlpo: 'VLPO', adenosine: 'Adenosine',
};
/** A very short label: the standard abbreviation if there is one, else tinyName. */
export const abbrName = (p, max = 12) => (p && ABBR[p.id]) || tinyName(p, max);
