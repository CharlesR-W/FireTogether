// Stacked signal lanes for the instrument (scope.js): which lanes to draw, how tall
// each is, and the SVG for them. Built once per result, window or size; playback
// only moves the reveal clip and the playhead (see createScope).
//
// planLanes(o)  -> { lanes, tmin }       no geometry yet
// layoutLanes(lanes, avail) -> { use, height, scroll }   heights in px, optional lanes dropped first
// drawLanes(o)  -> { svg, clip, laneAt(y) }  static layer, revealed layer, verdict layer
//
// Lane kinds and minimum heights: raster row 17, continuous signal 36, population
// units 36 (12 per unit), weight strip 40, the optional summary 26. Named traces
// are never dropped: when they do not fit the lane list scrolls.

import { s } from './dom.js';
import { C, role } from './theme.js';
import { DAY, decimate, maxIn, minIn, niceCeil, ticks, fmtNum, popRate, WCOL, weightColours } from './plotkit.js';

export { WCOL };

const TOK = {
  mint: C.mint || '#84efd0', ink: C.ink || '#eff3f6', sub: C.sub || '#b6c2cc', muted: C.muted || '#91a2b2',
  hair: C.hair || '#2a343e', line: C.line || '#384653', grid: C.grid || '#27323c', fail: C.fail || '#ff9385',
  tint: C.tint || '#1e3b38', scope: C.scope || '#0c1117',
};
const COL = { exc: C.exc, inh: C.inh, mod: C.mod, input: C.input, neutral: C.input };
const MIN = { raster: 17, trace: 36, units: 36, weights: 40, summary: 26, mod: 36 };
/** Height of one unit of a population whose units a check scores. */
export const SCORED_UNIT = 18;
/** A mark that a check judges (not a planned input, not context). */
export const judgedMark = (m) => m.kind !== 'stimulus' && m.status !== 'context' && m.status !== 'extra';
const WEIGHT = { raster: 1, trace: 2, units: 2.4, weights: 1.6, summary: 1.6, mod: 1.2 };
const MOD_NAME = { da: 'Dopamine', ach: 'ACh', ne: 'Noradrenaline', '5ht': 'Serotonin', ado: 'Adenosine', orx: 'Orexin', ha: 'Histamine', opi: 'Opioid' };

/**
 * o: { build, parts, result (or null), ids, labels: Map, marks, mode, window: [lo, hi], test }
 */
export function planLanes(o) {
  const { result: r, build, parts: P, ids, labels, mode, marks = [] } = o;
  const [lo, hi] = o.window;
  const nodeOf = (id) => build.nodes.find((n) => n.id === id) || { id, type: '?' };
  const lanes = [];
  for (const id of ids) {
    const nd = nodeOf(id), rl = role(P, nd.type, nd.opts);
    const data = r?.nodes?.[id];
    const base = { id, key: id, name: labels.get(id) || nd.label || id, role: rl, colour: COL[rl] || TOK.muted, missing: !!r && !data, output: rl !== 'input' };
    if (mode === 'raster' || (mode === 'voltage' && rl === 'input')) lanes.push({ ...base, kind: 'raster', spikes: data?.spikes || [] });
    else if (mode === 'voltage') lanes.push({ ...base, kind: 'trace', v: data?.v, unit: 'mV', vlo: -85, vhi: 35 });
    else {
      const units = data?.units?.length > 1 ? data.units : null;
      const planned = Math.max(0, ...marks.filter((m) => m.nodeId === id && m.unit != null).map((m) => m.unit + 1));
      const n = units ? units.length : Math.max(planned, nd.opts?.units || 0);
      lanes.push(n > 1 ? { ...base, kind: 'units', units, n, unit: 'Hz' } : { ...base, kind: 'trace', v: data?.rate, unit: 'Hz' });
    }
  }
  // each rate lane has its own Hz scale (labelled), which also takes in any bound a mark draws
  if (mode === 'rate') {
    for (const l of lanes) {
      let top = 0;
      if (l.kind === 'trace' && l.v) top = maxIn(r.t, l.v, lo, hi);
      if (l.kind === 'units' && l.units) for (const u of l.units) top = Math.max(top, maxIn(r.t, u, lo, hi));
      for (const m of marks) if (m.kind !== 'stimulus' && m.nodeId === l.id) top = Math.max(top, (m.high ?? m.low ?? 0) * 1.15, m.value ?? 0);
      l.vlo = 0; l.vhi = niceCeil(Math.max(top, 1));
    }
  }
  // a smoothed rate of the shown excitatory cells: a display aid, dropped first
  if (mode === 'raster') {
    const pool = lanes.filter((l) => l.role === 'exc');
    if (pool.length >= 2) {
      const pr = r ? popRate(pool.map((l) => l.spikes), lo, hi, pool.length) : null;
      lanes.push({ key: '_rate', kind: 'summary', name: 'Mean rate', title: 'Smoothed rate of the shown excitatory cells. A display aid; the tests do not score it.', colour: C.exc, optional: true, t: pr?.tt, v: pr?.rr, vlo: 0, vhi: pr?.max || 1, unit: 'Hz' });
    }
  }
  if (mode === 'rate' && r?.mods) {
    for (const [name, a] of Object.entries(r.mods)) {
      if (!a?.length) continue;
      const top = maxIn(r.t, a, lo, hi), bot = minIn(r.t, a, lo, hi);
      if (top - bot > 1e-6 * Math.max(1, Math.abs(top))) lanes.push({ key: `mod:${name}`, kind: 'mod', name: MOD_NAME[name] || name, title: `${MOD_NAME[name] || name} level`, colour: C.mod, optional: true, v: a, vlo: 0, vhi: niceCeil(top), unit: '' });
    }
  }
  // learning synapses: one strip, with the training before the test on its left
  let tmin = 0;
  const plastic = r ? Object.entries(r.edges || {}).filter(([, e]) => e?.w?.length > 1) : [];
  if (r) for (const [, e] of plastic) for (const t of e.wt || []) if (t < tmin) tmin = t;
  if (!r && o.test?.stimulus?.train) tmin = -((o.test.stimulus.train.duration || 0) * (o.test.stimulus.train.repeat || 1));
  const learns = (build.edges || []).some((e) => e.rule && e.rule !== 'none');
  if (plastic.length || (!r && learns)) {
    let wmax = 0;
    for (const [, e] of plastic) for (const w of e.w) wmax = Math.max(wmax, w);
    const cols = weightColours(build);
    const nm = (id) => labels.get(id) || build.nodes.find((n) => n.id === id)?.label || id;
    const edges = plastic.map(([eid, e], q) => {
      const ed = build.edges.find((z) => z.id === eid);
      return { id: eid, e, col: cols.get(eid) || WCOL[q % WCOL.length], from: ed?.from, to: ed?.to, name: ed ? `${nm(ed.from)} → ${nm(ed.to)}` : eid };
    });
    // all onto one cell: each trace is named by where it comes from ("Tone"), else in full
    const one = edges.length && edges.every((x) => x.to && x.to === edges[0].to);
    for (const x of edges) x.short = one ? nm(x.from) : x.name;
    const onto = one ? ` onto ${nm(edges[0].to)}` : '';
    lanes.push({ key: '_weights', kind: 'weights', name: 'Weights', title: `Strength of each learning synapse${onto}: ${edges.map((x) => x.short).join(', ')}`, colour: TOK.sub, edges, vlo: 0, vhi: niceCeil(wmax || 1), unit: '' });
  }
  // lanes a check scores: pinned above the others when the list scrolls, and units get more room
  for (const l of lanes) l.scored = !!l.id && marks.some((m) => m.nodeId === l.id && judgedMark(m));
  for (const l of lanes) {
    l.min = l.kind === 'units' ? (l.n <= 6 ? Math.max(MIN.units, l.n * (l.scored ? SCORED_UNIT : 12) + 2) : MIN.units) : MIN[l.kind];
    if (l.kind === 'weights') l.min = Math.max(MIN.weights, 14 + 12 * l.edges.length);
  }
  return { lanes, tmin };
}

/** Heights in px. Optional lanes go first; then the lanes keep their minimums and scroll. */
export function layoutLanes(lanes, avail) {
  const sum = (a) => a.reduce((n, l) => n + l.min, 0);
  let use = lanes;
  if (sum(use) > avail) use = use.filter((l) => !l.optional);
  const scroll = sum(use) > avail + 0.5;
  if (scroll) for (const l of use) l.h = l.min;
  else {
    let free = use.slice(), rest = avail;
    for (let again = true; again;) {
      again = false;
      const sw = free.reduce((n, l) => n + WEIGHT[l.kind], 0) || 1;
      for (const l of free) if ((rest * WEIGHT[l.kind]) / sw < l.min) { l.h = l.min; rest -= l.min; free = free.filter((z) => z !== l); again = true; break; }
      if (!again) for (const l of free) l.h = (rest * WEIGHT[l.kind]) / sw;
    }
  }
  let y = 0;
  for (const l of use) { l.y0 = y; l.y1 = y + l.h; y = l.y1; }
  return { use, height: y, scroll };
}

/**
 * Like layoutLanes, but when the list must scroll the lanes a check scores are pinned:
 * laid out on their own above the rest, which scroll under them.
 * -> { pin: layout | null, rest: layout }
 */
export function layoutPinned(lanes, avail) {
  const all = layoutLanes(lanes, avail);
  if (!all.scroll) return { pin: null, rest: all };
  const pin = lanes.filter((l) => l.scored), rest = lanes.filter((l) => !l.scored && !l.optional);
  const ph = pin.reduce((n, l) => n + l.min, 0);
  if (!pin.length || !rest.length || ph > avail * 0.7) return { pin: null, rest: layoutLanes(lanes, avail) };
  return { pin: layoutLanes(pin, ph), rest: layoutLanes(rest, avail - ph) };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Rough width of mark text (class mk, monospace) in px. */
const textW = (t, em) => String(t).length * (em - 1) * 0.6;
/** About one tick per 65 px, between 3 and 12. */
const tickCount = (w) => clamp(Math.floor(w / 65), 3, 12);

/**
 * o: { use (laid-out lanes), W, H, T, L, R, E, lo, hi, tmin, result, marks, uid, prompt, em, padL, live }
 * Returns { svg, clip (rect whose width is the reveal), laneAt(y), reveal: [[el, t, shown, before]] }.
 * A reveal entry shows its element once the playhead reaches t (or, with `before`, until then).
 * Target marks carry data-row (the result rows they belong to, joined by |) for highlighting.
 */
export function drawLanes(o) {
  const { use, W, H, T, L, R, E, lo, hi, tmin, result: r, marks = [], uid, em = 13, padL = 12 } = o;
  const x0 = L + E, x1 = W - R;
  const x = (t) => x0 + ((t - lo) / (hi - lo)) * (x1 - x0);
  const xe = (t) => L + 4 + ((t - tmin) / (0 - tmin)) * (E - 14);
  const svg = s('svg', { class: 'sig-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  const defs = s('defs', null,
    s('pattern', { id: `${uid}-hatch`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      s('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: TOK.line, 'stroke-width': 1.4 })),
    s('clipPath', { id: `${uid}-past` }, s('rect', { x: 0, y: 0, width: W, height: H })));
  const clip = defs.lastChild.firstChild;
  const stat = s('g', { class: 'static' });
  const live = s('g', { class: 'actual', 'clip-path': o.live ? `url(#${uid}-past)` : null });
  // the verdict on each target shows once the playhead has passed the end of it
  const verdict = s('g', { class: 'verdict' });
  const reveal = [];
  svg.append(defs, stat, live, verdict);

  for (const l of use) { l.y0 += T; l.y1 += T; }
  // grid at the axis ticks, lane separators
  const unit = r?.tDays || o.days ? DAY : hi - lo > 2000 ? 1000 : 1;
  for (const tv of ticks(lo / unit, hi / unit, tickCount(x1 - x0))) {
    const px = x(tv * unit);
    stat.append(s('line', { x1: px, x2: px, y1: T, y2: H, stroke: TOK.grid, 'stroke-width': 1 }));
  }
  use.forEach((l, k) => { if (k) stat.append(s('line', { x1: padL, x2: x1, y1: l.y0, y2: l.y0, stroke: TOK.hair })); });

  // experience zone: the training before the test, where only the weights were kept
  if (E > 0) {
    stat.append(s('rect', { x: L, y: T, width: E - 8, height: H - T, fill: `url(#${uid}-hatch)`, opacity: 0.55 }));
    const wl = use.find((l) => l.kind === 'weights');
    const ty = wl ? Math.max(T + 12, wl.y0 - 6) : T + (H - T) / 2;
    if (o.zoneText !== false) stat.append(s('text', { x: L + (E - 8) / 2, y: ty, 'text-anchor': 'middle', class: 'zone' }, 'training'));
    stat.append(s('line', { x1: x0 - 4, x2: x0 - 4, y1: T, y2: H, stroke: TOK.line, 'stroke-dasharray': '4 3' }));
  }

  const maxChars = Math.max(4, Math.floor((L - padL - 6) / ((o.labEm || em) * 0.55)));
  const cut = (t) => {
    if (t.length > maxChars) t = t.replace(/\s*\(.*\)\s*$/, '') || t;   // "GPi (output)" -> "GPi"
    return t.length > maxChars ? t.slice(0, maxChars - 1) + '…' : t;
  };
  for (const l of use) {
    const mid = (l.y0 + l.y1) / 2, hgt = l.y1 - l.y0;
    const yv = (v) => l.y1 - 3 - ((clamp(v, l.vlo, l.vhi) - l.vlo) / (l.vhi - l.vlo || 1)) * (hgt - 7);
    l.y = yv;
    // a second line under the name carries the scale for a scored population and for the weights
    const aside = ((l.kind === 'units' && l.scored) || l.kind === 'weights') && hgt >= 2 * em + 6;
    const ly = aside ? mid + em * 0.36 - (em + 1) / 2 : mid + em * 0.36;
    const lab = s('text', { x: padL, y: ly, class: `lab${l.id ? ' pick' : ''}`, fill: l.colour, 'data-id': l.id || null }, cut(l.name));
    lab.append(s('title', null, l.title || l.name));
    stat.append(lab);
    l.hv = s('text', { x: x1 + 8, y: mid + em * 0.33, class: 'hv' });
    stat.append(l.hv);
    if (l.missing) { stat.append(s('text', { x: x0 + 8, y: mid + 4, class: 'msg dim' }, 'Not recorded in this run.')); continue; }

    if (l.kind === 'raster') {
      const half = Math.min(hgt / 2 - 2, 11);
      let d = '';
      for (const t of l.spikes) if (t >= lo && t <= hi) d += `M${x(t).toFixed(1)},${(mid - half).toFixed(1)}V${(mid + half).toFixed(1)}`;
      if (d) live.append(s('path', { d, stroke: l.colour, 'stroke-width': 1.6 }));
    } else if (l.kind === 'units') {
      const n = l.n, sub = (hgt - 2) / n, stacked = n <= 6 && sub >= 9;
      l.sub = (u) => (stacked ? [l.y0 + 1 + u * sub, l.y0 + 1 + (u + 1) * sub] : [l.y0 + 1, l.y1 - 1]);
      l.yu = (u, v) => { const [a, b] = l.sub(u); return b - 1.5 - ((clamp(v, l.vlo, l.vhi) - l.vlo) / (l.vhi - l.vlo || 1)) * (b - a - 3); };
      if (stacked) l.hvu = [];
      for (let u = 0; u < n; u++) {
        const [a] = l.sub(u);
        if (stacked) { const tv = s('text', { x: x1 + 8, y: a + sub / 2 + 3.5, class: 'hv' }); l.hvu.push(tv); stat.append(tv); }
        if (stacked && u) stat.append(s('line', { x1: x0, x2: x1, y1: a, y2: a, stroke: TOK.hair, 'stroke-dasharray': '1 3' }));
        if (stacked && sub >= 11) stat.append(s('text', { x: x0 - 4, y: a + sub / 2 + (l.scored ? 4 : 3.5), class: `unitno${l.scored ? ' scored' : ''}`, 'text-anchor': 'end' }, String(u + 1)));
        if (l.units) live.append(s('polyline', { points: decimate(r.t, l.units[u], lo, hi, x, (v) => l.yu(u, v)), fill: 'none', stroke: l.colour, 'stroke-width': 1.3, 'stroke-opacity': stacked ? 0.95 : 0.45 + 0.5 * ((u + 1) / n) }));
      }
      // a scored population keeps its right margin for the measured means: its scale goes under its name
      if (aside) stat.append(s('text', { x: padL, y: ly + em + 1, class: 'scale aside' }, `0–${fmtNum(l.vhi)} Hz`));
      else stat.append(s('text', { x: x1 + 8, y: l.y0 + 10, class: 'scale' }, `${fmtNum(l.vhi)} Hz`));
    } else if (l.kind === 'weights') {
      if (aside) stat.append(s('text', { x: padL, y: ly + em + 1, class: 'scale aside' }, `scale 0–${fmtNum(l.vhi)}`));
      for (const ed of l.edges) {
        const wt = ed.e.wt || r.t, pre = [], post = [];
        for (let j = 0; j < ed.e.w.length; j++) {
          const t = wt[j];
          if (t <= 0 && E > 0) pre.push(`${xe(t).toFixed(1)},${yv(ed.e.w[j]).toFixed(1)}`);
          if (t >= lo && t <= hi) post.push(`${x(t).toFixed(1)},${yv(ed.e.w[j]).toFixed(1)}`);
        }
        if (post.length === 1) post.push(`${x1.toFixed(1)},${post[0].split(',')[1]}`);
        if (pre.length > 1) stat.append(s('polyline', { points: pre.join(' '), fill: 'none', stroke: ed.col, 'stroke-width': 1.4 }, s('title', null, ed.name)));
        if (post.length) live.append(s('polyline', { points: post.join(' '), fill: 'none', stroke: ed.col, 'stroke-width': 1.6 }, s('title', null, ed.name)));
      }
      // each trace named in its colour in the right margin (by where it ends), its value there on hover
      const ends = l.edges.map((ed) => ({ ed, y: yv(ed.e.w[ed.e.w.length - 1] ?? 0) })).sort((a, b) => a.y - b.y);
      const gap = 11, top = l.y0 + 14, bot = l.y1 - 2;
      for (let j = 0; j < ends.length; j++) ends[j].y = Math.max(ends[j].y, j ? ends[j - 1].y + gap : top);
      for (let j = ends.length - 1; j >= 0; j--) ends[j].y = Math.min(ends[j].y, j < ends.length - 1 ? ends[j + 1].y - gap : bot);
      const room = Math.max(3, Math.floor((R - 10) / ((em - 1) * 0.6)));
      l.hvw = new Map();
      for (const en of ends) {
        const nm = String(en.ed.short || en.ed.name);
        stat.append(s('text', { x: x1 + 8, y: en.y + 3.5, class: 'mk scale wkey', fill: en.ed.col }, nm.length > room ? nm.slice(0, room - 1) + '…' : nm, s('title', null, en.ed.name)));
        const hv = s('text', { x: x1 + 8, y: en.y + 3.5, class: 'hv', style: `fill:${en.ed.col}` });
        stat.append(hv); l.hvw.set(en.ed.id, hv);
      }
    } else {
      // trace, summary, mod
      if (l.kind === 'trace' && l.unit === 'mV') {
        stat.append(s('line', { x1: x0, x2: x1, y1: yv(-70), y2: yv(-70), stroke: TOK.line, 'stroke-dasharray': '2 4' }));
        stat.append(s('text', { x: x1 + 8, y: yv(-70) + 3.5, class: 'scale' }, '−70 mV'));
      } else {
        stat.append(s('line', { x1: x0, x2: x1, y1: yv(l.vhi), y2: yv(l.vhi), stroke: TOK.line, 'stroke-dasharray': '2 4' }));
        stat.append(s('text', { x: x1 + 8, y: yv(l.vhi) + 3.5, class: 'scale' }, l.unit ? `${fmtNum(l.vhi)} ${l.unit}` : fmtNum(l.vhi)));
      }
      const t = l.kind === 'summary' ? l.t : r?.t;
      if (l.v && t) live.append(s('polyline', { points: decimate(t, l.v, lo, hi, x, yv), fill: 'none', stroke: l.colour, 'stroke-width': l.kind === 'summary' ? 1.5 : 1.4, 'stroke-opacity': l.kind === 'summary' ? 0.85 : 1, 'stroke-linejoin': 'round' }));
    }
  }

  // planned stimulus and targets (static), what the run did against them (verdict, revealed)
  const byId = new Map(use.filter((l) => l.id).map((l) => [l.id, l]));
  const top = use[0];
  const named = [];
  // compared windows are named along the top of their lane: a drug band's name goes to the foot
  const bandY = marks.some((m) => m.name && m.kind === 'window') ? H - 5 : T + 12;
  for (const m of marks) {
    const l = m.nodeId != null ? byId.get(m.nodeId) : null;
    const point = m.from === m.to;
    if (point ? m.from < lo || m.from > hi : m.to <= lo || m.from >= hi) continue;
    const xa = x(Math.max(lo, m.from)), xb = x(Math.min(hi, m.to));
    if (m.kind === 'stimulus') {
      if (m.nodeId == null && top) {
        stat.append(s('rect', { x: xa, y: T, width: Math.max(1, xb - xa), height: H - T, fill: C.mod, 'fill-opacity': 0.07 }));
        stat.append(s('line', { x1: xa, x2: xb, y1: T + 1, y2: T + 1, stroke: C.mod, 'stroke-width': 2 }));
        if (o.bandText !== false) stat.append(s('text', { x: xa + 4, y: bandY, class: 'mk', fill: C.mod }, m.label));
      } else if (l && point) {
        // the prescribed input stays in view through a replay, dim until the playhead brings its spike
        const mid = (l.y0 + l.y1) / 2, half = Math.min((l.y1 - l.y0) / 2 - 2, 11);
        stat.append(s('line', { x1: xa, x2: xa, y1: mid - half, y2: mid + half, stroke: l.kind === 'raster' ? l.colour : C.input, 'stroke-width': 1.6, 'stroke-opacity': r ? 0.45 : 1, class: 'plan' }));
      } else if (l && !point) {
        stat.append(s('rect', { x: xa, y: l.y1 - 3, width: Math.max(1, xb - xa), height: 2, fill: C.input, 'fill-opacity': 0.45 }));
      }
      continue;
    }
    if (!l) continue;
    const [ya, yb] = m.unit != null && l.sub ? l.sub(m.unit) : [l.y0 + 2, l.y1 - 2];
    const yval = (v) => (m.unit != null && l.yu ? l.yu(m.unit, v) : l.y ? l.y(v) : (ya + yb) / 2);
    const miss = m.status === 'miss', w = Math.max(1, xb - xa);
    const put = (...els) => { for (const el of els) { verdict.append(el); if (o.live) reveal.push([el, m.to, null]); } };
    const rowAttr = m.rows?.length ? m.rows.join('|') : null;
    // a cross at the right edge would sit under the playhead at the end: it goes in the margin
    const atEdge = xb > x1 - 8;
    const units = m.unit != null && l.sub;
    if (m.status === 'extra') {
      put(cross(xa, l.y0 + 6, 4, TOK.fail));
      continue;
    }
    if (m.kind === 'reply' || m.kind === 'window' || m.kind === 'silent') {
      stat.append(s('rect', { x: xa, y: ya, width: w, height: yb - ya, rx: 1.5, class: 'tgt', 'data-row': rowAttr,
        fill: m.kind === 'reply' ? TOK.tint : m.kind === 'silent' ? `url(#${uid}-hatch)` : 'none', 'fill-opacity': m.kind === 'reply' ? 0.75 : 1,
        stroke: m.kind === 'silent' ? TOK.muted : TOK.mint, 'stroke-opacity': m.kind === 'window' && m.status === 'context' ? 0.45 : 0.8, 'stroke-dasharray': '3 3' }, s('title', null, `${cap(m.label || '')}${m.crit ? ` (${m.crit})` : ''}`)));
      if (m.name && m.kind === 'window') named.push({ m, l, xa, xb, ya, rowAttr });
      if (m.low != null && m.kind === 'window' && l.y) {
        stat.append(s('line', { x1: xa, x2: xb, y1: yval(m.low), y2: yval(m.low), stroke: TOK.mint, 'stroke-dasharray': '2 3', 'stroke-opacity': 0.7 }));
      }
      if (miss) {
        put(s('rect', { x: xa, y: ya, width: w, height: yb - ya, rx: 1.5, fill: TOK.fail, 'fill-opacity': 0.16, stroke: TOK.fail, 'stroke-width': 1.2 }));
        if (!(units && m.value != null)) put(cross(atEdge ? x1 + 7 : xb, (ya + yb) / 2, 3.5, TOK.fail));
      }
      // what the check asks of this stretch, inside the box while there is room
      const ctext = m.crit && m.kind !== 'window' ? m.crit : null;
      const vtext = m.value == null || units || (m.kind === 'window' && m.low != null) ? null : m.unit != null ? `${fmtNum(m.value)} Hz` : `${m.value} spike${m.value === 1 ? '' : 's'}`;
      if (ctext && yb - ya >= 13 && w >= textW(ctext, em) + 6) {
        const ct = s('text', { x: xa + 3, y: ya + Math.min(10, yb - ya - 2) + (yb - ya > 16 ? 1 : 0), class: 'mk crit', fill: m.kind === 'silent' ? TOK.sub : TOK.mint, 'data-row': rowAttr }, ctext);
        stat.append(ct);
        // the result takes the box once it is in, unless both fit
        if (vtext && w < textW(ctext, em) + textW(vtext, em) + 12) { if (o.live) reveal.push([ct, m.to, null, true]); else ct.style.visibility = 'hidden'; }
      }
      // a scored unit's measured mean, in the right margin beside its row
      if (units && m.value != null) {
        const ym = (ya + yb) / 2 + 3.5, col = miss ? TOK.fail : TOK.mint;
        const vt = `${fmtNum(m.value)} Hz`;
        put(s('text', { x: x1 + 8, y: ym, class: 'mk mean', fill: col }, vt));
        if (miss) { const cx = cross(x1 + 8 + textW(vt, em) + 7, ym - 3.5, 3, TOK.fail); cx.setAttribute('class', 'mean'); put(cx); }
      }
      if (m.value != null && m.kind === 'window' && l.y && m.low != null) {
        const yv2 = yval(m.value);
        put(s('line', { x1: xa, x2: xb, y1: yv2, y2: yv2, stroke: miss ? TOK.fail : TOK.mint, 'stroke-width': 1.6 }));
        if (yb - ya >= 22) put(s('text', { x: xa + 4, y: Math.max(ya + 10, yv2 - 3), class: 'mk', fill: miss ? TOK.fail : TOK.mint }, `mean ${fmtNum(m.value)} Hz`));
      } else if (vtext && yb - ya >= (m.unit != null ? 11 : 13)) {
        put(s('text', { x: xb - 3, y: ya + Math.min(10, yb - ya - 2) + (yb - ya > 16 ? 1 : 0), 'text-anchor': 'end', class: 'mk', fill: miss ? TOK.fail : TOK.mint }, vtext));
      }
    } else if (m.kind === 'bound' && l.y) {
      const v = m.high ?? m.low, yb0 = yval(v);
      if (m.high != null) stat.append(s('rect', { x: xa, y: yb0, width: w, height: Math.max(0, l.y1 - 2 - yb0), fill: TOK.tint, 'fill-opacity': 0.35 }));
      stat.append(s('line', { x1: xa, x2: xb, y1: yb0, y2: yb0, stroke: m.status === 'context' ? TOK.muted : TOK.mint, 'stroke-dasharray': '4 3', 'stroke-opacity': 0.8 }));
      const btxt = l.unit === 'mV' ? `${fmtNum(v).replace('-', '−')} mV` : `${fmtNum(v)} ${l.unit || ''}`.trim();
      stat.append(s('text', { x: x1 - 4, y: yb0 - 3, 'text-anchor': 'end', class: 'mk', fill: m.status === 'context' ? TOK.muted : TOK.mint }, m.status === 'context' ? `threshold ${btxt}` : `limit ${btxt}`));
      if (m.at != null && m.value != null && m.at >= lo && m.at <= hi) {
        const px = x(m.at), py = yval(m.value);
        put(s('circle', { cx: px, cy: py, r: 3.2, fill: 'none', stroke: miss ? TOK.fail : TOK.mint, 'stroke-width': 1.6 }));
        put(s('text', { x: px + 6, y: Math.max(l.y0 + 10, py + 4), class: 'mk', fill: miss ? TOK.fail : TOK.mint }, `peak ${fmtNum(m.value)} Hz`));
      }
    }
  }

  // names of compared windows (6-4), on up to three rows along the top of their lane
  if (named.length) {
    const rowsEnd = [];
    named.sort((a, b) => a.xa + a.xb - b.xa - b.xb);
    for (const n of named) {
      const tw = textW(n.m.name, em), cx = (n.xa + n.xb) / 2;
      const a = clamp(cx - tw / 2, x0 + 1, x1 - tw - 1);
      let k = rowsEnd.findIndex((e) => e <= a - 6);
      if (k < 0 && rowsEnd.length < 3) { k = rowsEnd.length; rowsEnd.push(-Infinity); }
      if (k < 0) continue;
      const y = n.ya + 10 + k * 11;
      if (y > n.l.y1 - 3) continue;
      rowsEnd[k] = a + tw;
      stat.append(s('text', { x: a, y, class: 'mk wname', fill: n.m.status === 'context' ? TOK.muted : TOK.mint, 'data-row': n.rowAttr }, n.m.name));
    }
  }

  if (o.prompt) {
    const l = use.find((z) => z.output && z.kind !== 'raster') || use.find((z) => z.output) || use[0];
    if (l) {
      // in the widest stretch of the lane that no target box covers, and above any threshold line
      const spans = marks.filter((m) => m.kind !== 'bound' && m.kind !== 'stimulus' && (m.nodeId === l.id || m.nodeId == null) && m.to > lo && m.from < hi)
        .map((m) => [x(Math.max(lo, m.from)) - 6, x(Math.min(hi, m.to)) + 6]).sort((a, b) => a[0] - b[0]);
      let best = [x0, x1], edge = x0, widest = -1;
      for (const [a, b] of [...spans, [x1, x1]]) { if (a - edge > widest) { widest = a - edge; best = [edge, a]; } edge = Math.max(edge, b); }
      const need = o.prompt.length * em * 0.52;
      const cx = widest >= need ? (best[0] + best[1]) / 2 : (x0 + x1) / 2;
      let y = (l.y0 + l.y1) / 2 + 4.5;
      for (const m of marks) if (m.kind === 'bound' && m.nodeId === l.id && l.y) y = Math.min(y, l.y(m.high ?? m.low) - 17);
      y = Math.max(y, l.y0 + em + 1);
      stat.append(s('text', { x: cx, y, class: 'msg', 'text-anchor': 'middle' }, o.prompt));
    }
  }

  clip.setAttribute('width', W);
  const laneAt = (y) => use.find((l) => y >= l.y0 && y < l.y1) || null;
  return { svg, clip, laneAt, x, xe, x0, x1, reveal };
}

const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

function cross(cx, cy, r, col) {
  return s('path', { d: `M${cx - r},${cy - r}L${cx + r},${cy + r}M${cx + r},${cy - r}L${cx - r},${cy + r}`, stroke: col, 'stroke-width': 1.8, 'stroke-linecap': 'round' });
}

/** The time axis under the lanes: ticks and unit. */
export function drawAxis(o) {
  const { W, H, L, R, E, lo, hi, days, em = 13 } = o;
  const x0 = L + E, x1 = W - R;
  const x = (t) => x0 + ((t - lo) / (hi - lo)) * (x1 - x0);
  const svg = s('svg', { class: 'sig-axis', width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  const unit = days ? 'days' : hi - lo > 2000 ? 's' : 'ms';
  const div = days ? DAY : unit === 's' ? 1000 : 1;
  svg.append(s('line', { x1: x0, x2: x1, y1: 0.5, y2: 0.5, stroke: TOK.line }));
  const tk = ticks(lo / div, hi / div, tickCount(x1 - x0));
  for (const tv of tk) {
    const px = x(tv * div);
    svg.append(s('line', { x1: px, x2: px, y1: 0, y2: 4, stroke: TOK.line }));
    svg.append(s('text', { x: px, y: 4 + em, 'text-anchor': 'middle' }, fmtNum(tv)));
  }
  svg.append(s('text', { x: x1 + Math.max(22, R / 2), y: 4 + em, class: 'unit', 'text-anchor': 'middle' }, unit));
  if (E > 0) svg.append(s('text', { x: L + (E - 8) / 2, y: 4 + em, 'text-anchor': 'middle', class: 'dim' }, 'before'));
  return svg;
}
