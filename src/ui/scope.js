// The instrument: test tabs, a transport, and stacked signal lanes for the viewed test,
// revealed up to a playhead on one clock (playback.js). The lanes are built once per
// result, window or size (lanes.js); playback only moves the reveal clip and the needle.
// Targets and reply windows come from targets.js. Nothing here runs the simulation.
//
// plotResult() draws one finished result into an <svg> with no playback; the debrief's
// experiment step uses it.
import { h, s, fill, clear } from './dom.js';
import { C, role, roleColour, shortName, abbrName, nodeLabels } from './theme.js';
import { DAY, popRate, decimate, maxIn, sampleAt, indexAtOrBefore, niceCeil, ticks, fmtNum, fmtSpan, timeUnit, fmtTime } from './plotkit.js';
import { createPlayback, clampWindow, defaultWindow } from './playback.js';
import { planLanes, layoutPinned, drawLanes, drawAxis, judgedMark, WCOL } from './lanes.js';
import { describeTargets } from './targets.js';

export { fmtNum };

/** At most nine characters (what fits the right margin), with an ellipsis if cut. */
const clip9 = (x) => (x.length > 9 ? x.slice(0, 8) + '…' : x);

/**
 * Resolve test.scope.show entries (port, node id, or part type) to node ids. Named
 * entries are all kept (the lanes scroll); only the fallback of every cell is capped.
 */
export function resolveShow(build, show) {
  const out = [];
  const add = (id) => { if (!out.includes(id)) out.push(id); };
  for (const key of show || []) {
    const byPort = build.nodes.find((n) => n.port === key);
    if (byPort) { add(byPort.id); continue; }
    const byId = build.nodes.find((n) => n.id === key);
    if (byId) { add(byId.id); continue; }
    for (const n of build.nodes) if (n.type === key) add(n.id);
  }
  if (out.length) return out;
  for (const n of build.nodes) if (n.type !== 'input' && n.type !== 'current') add(n.id);
  return out.slice(0, 14);
}

export const modeOf = (lv, tst) => tst?.scope?.mode || (lv.engine === 'rate' ? 'rate' : 'raster');

export function plotResult(o) {
  const { W, H, result: r, test: tst, level: lv, build, parts: P } = o;
  const mode = modeOf(lv, tst);
  const [t0, t1] = windowOf(tst, { result: r });
  const ids = (o.ids || resolveShow(build, tst?.scope?.show)).filter((id) => r.nodes?.[id]);
  const nodeOf0 = (id) => build.nodes.find((n) => n.id === id) || { id, type: '?' };
  // rows that would read the same ("Pyramidal" three times) get numbered
  const names = new Map(), seen = new Map(), k = new Map();
  for (const id of ids) { const t = labelText(nodeOf0(id), P); seen.set(t, (seen.get(t) || 0) + 1); }
  for (const id of ids) {
    const t = labelText(nodeOf0(id), P);
    if (seen.get(t) > 1) { k.set(t, (k.get(t) || 0) + 1); names.set(id, `${t.replace(/…$/, '').slice(0, 9)} ${k.get(t)}`); }
  }
  const nodeOf = (id) => { const n = nodeOf0(id); return names.has(id) ? { ...n, label: names.get(id) } : n; };
  const plastic = o.weights === false ? [] : Object.entries(r.edges || {}).filter(([, e]) => e?.w?.length);
  const mods = mode === 'rate' ? Object.entries(r.mods || {}).filter(([, a]) => a?.length) : [];
  const days = !!r.tDays;

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'plot' });
  const longest = Math.max(4, ...ids.map((id) => labelText(nodeOf(id), P).length), ...mods.map(([q]) => Math.min(9, q.length)), plastic.length ? 7 : 0);
  const L = o.L ?? Math.round(12 + longest * 6.6), Rm = 60, T = 8, B = 30;

  // learning before the test (stimulus.train): weights sampled at t <= 0.
  // The plot gets an "experience" zone on the left, then the test.
  let tmin = 0;
  for (const [, e] of plastic) for (const t of e.wt || []) if (t < tmin) tmin = t;
  const exp = plastic.length && tmin < 0;
  const E = exp ? Math.round(Math.min(150, Math.max(70, (W - L - Rm) * 0.17))) : 0;
  const xL = L + E;
  const x = (t) => xL + ((t - t0) / (t1 - t0)) * (W - xL - Rm);
  const xe = (t) => L + 4 + ((t - tmin) / (0 - tmin)) * (E - 16);
  const strip = plastic.length ? Math.round(Math.max(40, Math.min(90, H * 0.24))) : 0;
  const plotBottom = H - B - strip - (strip ? 10 : 0);
  const rows = [];
  const legend = new Set();
  let outHi = null;
  const scale = (y, text) => s('text', { x: W - Rm + 4, y: y + 3.5, class: 'scale' }, text);
  const topLine = (y) => s('line', { x1: xL, x2: W - Rm, y1: y, y2: y, stroke: '#2a313c', 'stroke-dasharray': '2 4' });

  if (mode === 'raster') {
    const n = Math.max(1, ids.length);
    const avail = plotBottom - T - 8;
    const rateH = Math.max(40, Math.min(170, avail * 0.36));
    const rowH = Math.max(6, Math.min(56, (avail - rateH) / n));
    // thin rows: name every k-th row only (hover the scope for the rest)
    const stride = Math.max(1, Math.ceil(11 / rowH));
    ids.forEach((id, q) => {
      const nd = nodeOf(id), rl = role(P, nd.type, nd.opts), col = roleColour(rl);
      legend.add(rl);
      const y0 = T + q * rowH, y1 = y0 + rowH;
      svg.append(s('line', { x1: xL, x2: W - Rm, y1, y2: y1, stroke: '#262d38' }));
      if (q % stride === 0) svg.append(label(L - 6, (y0 + y1) / 2 + 3.5, nd, P, col));
      const sp = r.nodes[id].spikes || [];
      let d = '';
      for (const t of sp) if (t >= t0 && t <= t1) d += `M${x(t).toFixed(1)},${(y0 + 2).toFixed(1)}V${(y1 - 2).toFixed(1)}`;
      if (d) svg.append(s('path', { d, stroke: col, 'stroke-width': 1.6 }));
      rows.push({ id, y0, y1, kind: 'spikes', data: sp, name: stride > 1 ? labelText(nd, P) : null });
    });
    // population rate of the shown cells (inputs excluded), smoothed
    const pool = ids.filter((id) => { const nd = nodeOf(id); return role(P, nd.type, nd.opts) !== 'input'; });
    const ry0 = T + n * rowH + 8, ry1 = plotBottom;
    const pr = popRate(pool.map((id) => r.nodes[id].spikes || []), t0, t1, pool.length);
    const { tt, rr } = pr, max = o.hi ?? pr.max;
    outHi = pr.max;
    const yr = (v) => ry1 - (v / max) * (ry1 - ry0 - 4);
    svg.append(s('text', { x: L - 6, y: (ry0 + ry1) / 2 + 3.5, 'text-anchor': 'end' }, 'rate'));
    svg.append(topLine(yr(max)), scale(yr(max), `${Math.round(max)} Hz`));
    svg.append(s('line', { x1: xL, x2: W - Rm, y1: ry1, y2: ry1, stroke: '#262d38' }));
    const pts = tt.map((t, q) => `${x(t).toFixed(1)},${yr(rr[q]).toFixed(1)}`).join(' ');
    svg.append(s('polyline', { points: pts, fill: 'none', stroke: C.exc, 'stroke-width': 1.5, 'stroke-opacity': 0.9 }));
    rows.push({ id: '_rate', y0: ry0, y1: ry1, kind: 'series', t: tt, v: rr, unit: 'Hz', label: 'rate' });
    legend.add('poprate');
  } else {
    const series = ids.map((id) => ({ id, nd: nodeOf(id), v: mode === 'voltage' ? r.nodes[id].v : r.nodes[id].rate, units: mode === 'rate' && r.nodes[id].units?.length > 1 ? r.nodes[id].units : null }))
      .filter((q) => q.v?.length);
    for (const [name, a] of mods) series.push({ id: `mod:${name}`, nd: null, name, v: a });
    // rows with several units get more room
    const weight = (q) => (q.units ? Math.min(2.2, 1 + q.units.length * 0.2) : 1);
    const totalW = series.reduce((a, q) => a + weight(q), 0) || 1;
    const unitH = (plotBottom - T) / totalW;
    const lo = mode === 'voltage' ? -85 : 0;
    let hi = mode === 'voltage' ? 40 : 1;
    if (mode === 'rate') for (const q of series) if (!q.name) hi = Math.max(hi, maxIn(r.t, q.v, t0, t1), ...(q.units || []).map((u) => maxIn(r.t, u, t0, t1)));
    hi = mode === 'rate' ? niceCeil(hi) : hi;
    outHi = hi;
    if (mode === 'rate' && o.hi) hi = o.hi;
    let y = T;
    series.forEach((q, qi) => {
      const rowH = unitH * weight(q);
      const y0 = y, y1 = y0 + rowH; y = y1;
      const rl = q.nd ? role(P, q.nd.type, q.nd.opts) : 'mod';
      const col = roleColour(rl);
      legend.add(rl);
      const qhi = q.name ? niceCeil(Math.max(1e-6, maxIn(r.t, q.v, t0, t1))) : hi;
      const yIn = (a, b) => (v) => b - 2 - ((Math.max(lo, Math.min(qhi, v)) - lo) / (qhi - lo)) * (b - a - 5);
      const yv = yIn(y0, y1);
      svg.append(s('line', { x1: xL, x2: W - Rm, y1, y2: y1, stroke: '#262d38' }));
      svg.append(q.nd ? label(L - 6, (y0 + y1) / 2 + 3.5, q.nd, P, col) : s('text', { x: L - 6, y: (y0 + y1) / 2 + 3.5, 'text-anchor': 'end', style: `fill:${C.mod}` }, q.name));
      if (mode === 'voltage') {
        svg.append(topLine(yv(-70)));
        if (qi === 0) svg.append(scale(yv(-70), '−70 mV'));
      } else if (rowH >= 22 || qi === 0 || q.name) {
        svg.append(topLine(yv(qhi)), scale(yv(qhi), q.name ? fmtNum(qhi) : `${fmtNum(qhi)} Hz`));
      }
      if (q.units) drawUnits(svg, q.units, r.t, t0, t1, x, y0, y1, qhi, col, W);
      else svg.append(s('polyline', { points: decimate(r.t, q.v, t0, t1, x, yv, W), fill: 'none', stroke: col, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));
      if (q.units) legend.add('units');
      rows.push({ id: q.id, y0, y1, kind: 'series', t: r.t, v: q.v, unit: mode === 'voltage' ? 'mV' : q.name ? '' : 'Hz' });
    });
  }

  // experience zone: nothing was recorded there but the weights
  if (exp) {
    svg.append(s('rect', { x: L, y: T, width: E - 8, height: plotBottom - T, fill: 'url(#hatch)', stroke: '#2a313c' }));
    svg.append(s('text', { x: L + (E - 8) / 2, y: T + (plotBottom - T) / 2 - 4, 'text-anchor': 'middle', class: 'zone' }, 'experience'));
    svg.append(s('text', { x: L + (E - 8) / 2, y: T + (plotBottom - T) / 2 + 10, 'text-anchor': 'middle', class: 'zone dimmer' }, fmtSpan(-tmin)));
    svg.append(s('line', { x1: xL - 4, x2: xL - 4, y1: T, y2: H - B + 4, stroke: C.accent, 'stroke-opacity': 0.55, 'stroke-dasharray': '4 3' }));
    svg.append(s('text', { x: xL + 2, y: T + 9, class: 'zone' }, 'test →'));
  }

  // plastic weights strip, one coloured line per learning synapse
  const wlegend = [];
  if (strip) {
    const y0 = plotBottom + 10, y1 = y0 + strip;
    let wmax = 0;
    for (const [, e] of plastic) for (const w of e.w) wmax = Math.max(wmax, w);
    wmax = niceCeil(wmax || 1);
    const yw = (w) => y1 - 3 - (w / wmax) * (strip - 8);
    svg.append(s('text', { x: L - 6, y: y0 + 12, 'text-anchor': 'end' }, 'weights'));
    if (L >= 80) svg.append(s('text', { x: L - 6, y: y0 + 24, 'text-anchor': 'end', class: 'dimmer' }, 'of learning'));
    svg.append(s('rect', { x: L, y: y0, width: W - L - Rm, height: strip, fill: '#151920' }));
    svg.append(scale(yw(wmax), fmtNum(wmax)), topLine(yw(wmax)));
    const ends = [];
    plastic.forEach(([eid, e], q) => {
      const ed = build.edges.find((z) => z.id === eid);
      const col = WCOL[q % WCOL.length];
      const name = ed ? `${labelText(nodeOf(ed.from), P)} → ${labelText(nodeOf(ed.to), P)}` : eid;
      wlegend.push({ name, col });
      const wt = e.wt || r.t;
      const pts = [];
      let last = null;
      for (let j = 0; j < e.w.length; j++) {
        const t = wt[j];
        const px = t <= 0 && exp ? xe(t) : t >= t0 && t <= t1 ? x(t) : null;
        if (px == null) continue;
        pts.push(`${px.toFixed(1)},${yw(e.w[j]).toFixed(1)}`); last = e.w[j];
      }
      if (pts.length === 1) pts.push(pts[0].replace(/^[\d.]+/, (W - Rm).toFixed(1)));
      svg.append(s('polyline', { points: pts.join(' '), fill: 'none', stroke: col, 'stroke-width': 1.6, 'stroke-opacity': 0.95, 'stroke-linejoin': 'round' }));
      if (last != null) ends.push({ y: yw(last), name: wlegend.at(-1).name, col });
    });
    // end-of-line names, nudged apart
    ends.sort((a, b) => a.y - b.y);
    for (let j = 1; j < ends.length; j++) ends[j].y = Math.max(ends[j].y, ends[j - 1].y + 10);
    if (ends.length && ends.at(-1).y > y1) {
      ends.at(-1).y = y1;
      for (let j = ends.length - 2; j >= 0; j--) ends[j].y = Math.min(ends[j].y, ends[j + 1].y - 10);
    }
    const roomy = ends.length <= 4 && (!ends.length || ends[0].y >= y0 - 2);
    if (roomy) for (const en of ends) svg.append(s('text', { x: W - Rm + 4, y: en.y + 3.5, class: 'scale', style: `fill:${en.col}` }, clip9(en.name.split(' → ')[0])));
    legend.add('weights');
  }

  // time axis
  const ya = H - B + 4;
  svg.append(s('line', { x1: xL, x2: W - Rm, y1: ya, y2: ya, stroke: '#4a5363' }));
  const unit = days ? 'days' : t1 - t0 > 2000 ? 's' : 'ms';
  const div = days ? DAY : unit === 's' ? 1000 : 1;
  for (const tv of ticks(t0 / div, t1 / div, Math.max(3, Math.floor((W - xL - Rm) / 80)))) {
    const t = tv * div;
    svg.append(s('line', { x1: x(t), x2: x(t), y1: ya, y2: ya + 4, stroke: '#4a5363' }));
    svg.append(s('text', { x: x(t), y: ya + 15, 'text-anchor': 'middle' }, fmtNum(tv)));
  }
  svg.append(s('text', { x: W - Rm, y: ya + 26, 'text-anchor': 'end' }, `time (${unit})`));
  if (exp) svg.append(s('text', { x: L + (E - 8) / 2, y: ya + 15, 'text-anchor': 'middle', class: 'dimmer' }, 'before'));

  // hatch pattern for the experience zone
  svg.prepend(s('defs', null, s('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    s('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: '#1f252f', 'stroke-width': 2 }))));

  // crosshair
  const cross = s('g', { style: 'pointer-events:none', visibility: 'hidden' });
  const vline = s('line', { y1: T, y2: ya, stroke: '#c9d1dc', 'stroke-opacity': 0.5, 'stroke-dasharray': '3 3' });
  const tlabel = s('text', { y: ya + 26, 'text-anchor': 'middle', style: 'fill:#e3e8ef' });
  cross.append(vline, tlabel);
  const vals = rows.map((rw) => { const tx = s('text', { x: W - Rm + 4, y: (rw.y0 + rw.y1) / 2 + 3.5, style: 'fill:#e3e8ef' }); cross.append(tx); return tx; });
  svg.append(cross);
  const hit = s('rect', { x: xL, y: T, width: Math.max(1, W - xL - Rm), height: ya - T, fill: 'transparent' });
  hit.addEventListener('pointermove', (ev) => {
    const bb = svg.getBoundingClientRect();
    const px = (ev.clientX - bb.left) * (W / (bb.width || W));
    const py = (ev.clientY - bb.top) * (H / (bb.height || H));
    const t = t0 + ((px - xL) / (W - xL - Rm)) * (t1 - t0);
    cross.setAttribute('visibility', 'visible'); svg.classList.add('hovering');
    vline.setAttribute('x1', px); vline.setAttribute('x2', px);
    tlabel.setAttribute('x', px);
    tlabel.textContent = days ? `day ${(t / DAY).toFixed(1)}` : unit === 's' ? `${(t / 1000).toFixed(2)} s` : `${t.toFixed(1)} ms`;
    rows.forEach((rw, q) => {
      if (rw.kind === 'spikes' && rw.name) { const c = rw.data.filter((z) => Math.abs(z - t) <= 5).length; vals[q].textContent = py >= rw.y0 && py < rw.y1 ? `${rw.name}${c ? ' ' + c + ' sp' : ''}` : ''; }
      else if (rw.kind === 'spikes') { const c = rw.data.filter((z) => Math.abs(z - t) <= 5).length; vals[q].textContent = c ? `${c} sp` : ''; }
      else vals[q].textContent = `${fmtNum(sampleAt(rw.t, rw.v, t))}${rw.unit ? ' ' + rw.unit : ''}`;
    });
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); svg.classList.remove('hovering'); });
  svg.append(hit);
  return { svg, legend, wlegend, mode, L, hi: outHi };
}

/** Several units of one population: stacked small traces, or a heat strip when there are many. */
function drawUnits(svg, units, t, t0, t1, x, y0, y1, hi, col, W) {
  const n = units.length, sub = (y1 - y0 - 2) / n;
  if (n <= 6 && sub >= 9) {
    units.forEach((u, j) => {
      const a = y0 + 1 + j * sub, b = a + sub;
      const yv = (v) => b - 1 - (Math.max(0, Math.min(hi, v)) / hi) * (sub - 3);
      if (j) svg.append(s('line', { x1: x(t0), x2: x(t1), y1: a, y2: a, stroke: '#1d232c' }));
      svg.append(s('polyline', { points: decimate(t, u, t0, t1, x, yv, W), fill: 'none', stroke: col, 'stroke-width': 1.2, 'stroke-opacity': 0.55 + 0.45 * ((j + 1) / n) }));
      if (sub >= 12) svg.append(s('text', { x: x(t0) + 3, y: a + Math.min(10, sub - 1), class: 'unitno' }, String(j + 1)));
    });
    return;
  }
  // heat strip: one band per unit, brightness = rate
  const cols = Math.min(240, Math.max(20, Math.floor(x(t1) - x(t0))));
  const g = s('g', null);
  for (let j = 0; j < n; j++) {
    const a = y0 + 1 + j * sub, u = units[j];
    let k = 0;
    for (let c = 0; c < cols; c++) {
      const ta = t0 + (c / cols) * (t1 - t0), tb = t0 + ((c + 1) / cols) * (t1 - t0);
      let sum = 0, m = 0;
      while (k < t.length && t[k] < ta) k++;
      for (let q = k; q < t.length && t[q] < tb; q++) { sum += u[q]; m++; }
      const v = m ? sum / m : sampleAt(t, u, (ta + tb) / 2);
      const op = Math.max(0, Math.min(1, v / hi));
      if (op > 0.03) g.append(s('rect', { x: x(ta).toFixed(1), y: a.toFixed(1), width: (x(tb) - x(ta) + 0.6).toFixed(1), height: Math.max(1, sub - 0.6).toFixed(1), fill: col, 'fill-opacity': op.toFixed(2) }));
    }
  }
  svg.append(g);
}

// ---- the instrument: test tabs, transport, stacked lanes on one clock ----------
//
// createScope(host, ctx) -> { render, play, destroy, redrawTraces, element, clock }
// ctx: { parts, level, build(), out(), stale(), viewTest(), shown(i), onPickTest(i),
//        running(), view(container, res), clock, labels(), onExpand(bool), onPickRow(id) }
// ctx.clock: a playback controller shared with the circuit. Undefined: the scope makes a
// private one (and destroys it). null: no playback, the finished plot only.

let SEQ = 0;
const SPEED_TEXT = { 0.25: '¼×', 1: '1×', 2: '2×', 4: '4×' };
const NEXT_SPEED = { 1: 2, 2: 4, 4: 0.25, 0.25: 1 };
const PATH = {
  rewind: 'M5 5v14M19 5 9 12l10 7Z', prev: 'M6 5v14M19 5 10 12 19 19Z', next: 'M18 5v14M5 5 14 12 5 19Z',
  pause: 'M8 5v14M16 5v14', play: 'M6 4L20 12L6 20Z',
  expand: 'M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5', collapse: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
};
function ico(name) {
  const svg = s('svg', { class: 'ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.append(s('path', { d: PATH[name], style: name === 'pause' ? 'stroke-width:4' : name === 'play' ? 'fill:currentColor' : null }));
  return svg;
}
const ids = new WeakMap();
let idn = 0;
const idOf = (o) => (o && typeof o === 'object' ? (ids.get(o) ?? (ids.set(o, ++idn), idn)) : 0);
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

export function createScope(host, ctx) {
  const uid = `sig${++SEQ}`;
  const isStatic = ctx.clock === null || ctx.static === true;
  const own = !isStatic && ctx.clock === undefined;
  const clock = isStatic ? null : ctx.clock || createPlayback();

  const tabs = h('div', { class: 'sig-tabs', role: 'tablist', 'aria-label': 'Tests' });
  const key = h('span', { class: 'sig-key' });
  const tb = (act, title, icon) => h('button', { class: 'tbtn square', type: 'button', 'data-act': act, title, 'aria-label': title }, ico(icon));
  const bRew = tb('rewind', 'Back to start', 'rewind'), bPrev = tb('prev', 'Previous event', 'prev');
  const bToggle = tb('toggle', 'Play', 'play'), bNext = tb('next', 'Next event', 'next');
  const bSpeed = h('button', { class: 'tbtn sig-speed', type: 'button', 'data-act': 'speed', title: 'Playback speed' }, '1×');
  const timeOut = h('output', { class: 'sig-time' });
  const bExpand = ctx.onExpand ? tb('expand', 'Expand signals', 'expand') : null;
  const transport = h('div', { class: 'sig-transport' }, bRew, bPrev, bToggle, bNext, bSpeed, timeOut, bExpand);
  // an authored excerpt of a longer run: the player can always see all of it
  const zb = (v, text) => h('button', { class: 'tbtn', type: 'button', 'data-zoom': v, 'aria-pressed': 'false' }, text);
  const bExcerpt = zb('excerpt', 'Excerpt'), bFull = zb('full', 'Full run');
  const zoom = h('div', { class: 'sig-zoom', role: 'group', 'aria-label': 'Time span', hidden: true }, bExcerpt, bFull);
  const strip = h('div', { class: 'sig-strip' }, tabs, key, h('span', { class: 'spacer' }), zoom, isStatic ? null : transport);
  const lanesEl = h('div', { class: 'sig-lanes' });
  const axisEl = h('div', { class: 'sig-axisbox' });
  const needle = h('i', { class: 'sig-needle', hidden: true });
  const guide = h('i', { class: 'sig-guide', hidden: true });
  const guideT = h('span', { class: 'sig-guidet', hidden: true });
  const area = h('div', { class: 'sig-area', tabindex: isStatic ? null : 0, role: isStatic ? null : 'slider', 'aria-label': 'Playback time' }, needle, guide, guideT);
  // the training before the test (learning levels): inspect its recorded weight samples
  const train = h('div', { class: 'sig-train', tabindex: 0, role: 'slider', 'aria-label': 'Training: recorded weights', hidden: true });
  const msg = h('div', { class: 'sig-msg', hidden: true });
  // more lanes than fit: a fade at the cut edge and a button that scrolls one lane on
  const more = h('button', { class: 'sig-more', type: 'button', hidden: true, title: 'Show the next lanes' }, 'More lanes ↓');
  const main = h('div', { class: 'sig-main' }, lanesEl, axisEl, area, train, msg, more);
  const viewBox = h('div', { class: 'sig-view behaviour' });
  const body = h('div', { class: 'sig-body' }, main);
  const root = h('div', { class: `sig${isStatic ? ' static' : ''}` }, strip, body);
  fill(host, root);

  let geo = null, built = '', frame = clock?.frame?.() || null;
  let lastOut = ctx.out?.(), lastRes = null, lastI = -1, autoplay = false;
  let viewFor = null, viewHandle = null, expanded = false, scrubbing = false, dead = false;
  let zoomPick = null, zoomFor = -1, trainK = -1, trainPinned = false;

  const off = clock?.subscribe(paint);
  const ro = new ResizeObserver(() => { if (!dead) { fitTabs(); rebuild(); } });
  ro.observe(main);

  // -- transport ------------------------------------------------------------------
  bRew.addEventListener('click', () => { if (!geo?.r) return; const was = frame?.playing; clock.seek(geo.lo); if (was) clock.play(); });
  bPrev.addEventListener('click', () => geo?.r && clock.step(-1));
  bNext.addEventListener('click', () => geo?.r && clock.step(1));
  bToggle.addEventListener('click', () => geo?.r && clock.toggle());
  bSpeed.addEventListener('click', () => clock?.setSpeed(NEXT_SPEED[frame?.speed ?? 1] ?? 1));
  bExpand?.addEventListener('click', () => {
    expanded = !expanded;
    fill(bExpand, ico(expanded ? 'collapse' : 'expand'));
    bExpand.title = expanded ? 'Shrink signals' : 'Expand signals';
    bExpand.setAttribute('aria-pressed', String(expanded));
    ctx.onExpand?.(expanded);
  });

  for (const b of [bExcerpt, bFull]) b.addEventListener('click', () => { zoomPick = b.dataset.zoom; built = ''; rebuild(); });

  // -- scrub, hover, keys -----------------------------------------------------------
  const tAt = (e) => {
    const b = area.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - b.left) / (b.width || 1)));
    return geo.lo + f * (geo.hi - geo.lo);
  };
  area.addEventListener('pointerdown', (e) => {
    if (trainPinned) { trainPinned = false; untrain(); }
    if (!geo?.r || !clock || e.button > 0) return;
    scrubbing = true;
    area.setPointerCapture?.(e.pointerId);
    area.focus({ preventScroll: true });
    clock.seek(tAt(e));
    e.preventDefault();
  });
  area.addEventListener('pointermove', (e) => {
    if (!geo) return;
    if (scrubbing) clock.seek(tAt(e));
    hover(e);
  });
  const endScrub = (e) => { scrubbing = false; if (area.hasPointerCapture?.(e.pointerId)) area.releasePointerCapture(e.pointerId); };
  area.addEventListener('pointerup', endScrub);
  area.addEventListener('pointercancel', endScrub);
  area.addEventListener('pointerleave', () => { if (!scrubbing) unhover(); });
  function edges() {
    const top = lanesEl.scrollTop, room = lanesEl.scrollHeight - lanesEl.clientHeight;
    const below = room > 1 && top < room - 1;
    lanesEl.classList.toggle('more-above', room > 1 && top > 1);
    lanesEl.classList.toggle('more-below', below);
    more.hidden = !below;
  }
  lanesEl.addEventListener('scroll', edges, { passive: true });
  more.addEventListener('click', () => {
    const off = geo?.pinH || 0;
    const next = geo?.rest?.find((l) => off + l.y1 > lanesEl.scrollTop + lanesEl.clientHeight + 1);
    lanesEl.scrollTo({ top: next ? off + next.y1 - lanesEl.clientHeight + 2 : lanesEl.scrollHeight, behavior: 'smooth' });
  });
  area.addEventListener('wheel', (e) => {
    if (lanesEl.scrollHeight > lanesEl.clientHeight + 1) { lanesEl.scrollTop += e.deltaY; e.preventDefault(); }
  }, { passive: false });
  area.addEventListener('keydown', (e) => {
    if (!geo?.r || !clock) return;
    const act = { ' ': () => clock.toggle(), ArrowRight: () => clock.step(1), ArrowLeft: () => clock.step(-1), Home: () => clock.seek(geo.lo), End: () => clock.seek(geo.hi) }[e.key];
    if (!act) return;
    e.preventDefault(); e.stopPropagation();
    act();
  });
  // a click on a lane name picks that cell
  lanesEl.addEventListener('click', (e) => {
    const id = e.target.closest?.('[data-id]')?.getAttribute('data-id');
    if (id) ctx.onPickRow?.(id);
  });

  function hover(e) {
    if (!geo?.r) return;
    const t = tAt(e), b = area.getBoundingClientRect();
    const px = Math.max(0, Math.min(b.width, e.clientX - b.left));
    guide.hidden = false; guideT.hidden = false;
    guide.style.left = `${px}px`; guideT.style.left = `${px}px`;
    guideT.textContent = fmtTime(t, geo.unit);
    root.classList.add('hovering');
    const tol = ((geo.hi - geo.lo) / Math.max(1, b.width)) * 3;
    for (const l of geo.lanes) {
      if (l.hvu && l.units) { const k = indexAtOrBefore(geo.r.t, t); l.hvu.forEach((el, u) => { el.textContent = `${fmtNum(l.units[u][k])} Hz`; }); }
      else if (l.hvw) for (const ed of l.edges) { const el = l.hvw.get(ed.id); if (el) el.textContent = weightAt(ed, t, geo.r); }
      else l.hv.textContent = valueAt(l, t, tol, geo.r);
    }
  }

  // -- the training strip: step through the weights recorded before the test --------
  const trainTimes = () => {
    const wl = geo?.lanes?.find((l) => l.kind === 'weights');
    const set = new Set();
    for (const ed of wl?.edges || []) for (const t of ed.e.wt || []) if (t <= 0) set.add(t);
    return { wl, times: [...set].sort((a, b) => a - b) };
  };
  function showTrain(k) {
    const { wl, times } = trainTimes();
    if (!wl || !times.length) return;
    trainK = Math.max(0, Math.min(times.length - 1, k));
    const t = times[trainK];
    const px = geo.d.xe(t) - (geo.L + geo.E);
    guide.hidden = false; guideT.hidden = false;
    guide.style.left = `${px}px`; guideT.style.left = `${px}px`;
    guideT.textContent = `training ${trainK + 1}/${times.length}`;
    root.classList.add('hovering');
    for (const l of geo.lanes) {
      if (l.hvw) for (const ed of l.edges) { const el = l.hvw.get(ed.id); if (el) el.textContent = weightAt(ed, t, geo.r); }
      else if (l.hvu) l.hvu.forEach((el) => { el.textContent = ''; });
      else if (l.hv) l.hv.textContent = '';
    }
    train.setAttribute('aria-valuenow', String(trainK + 1));
    train.setAttribute('aria-valuetext', `Training sample ${trainK + 1} of ${times.length}: ${wl.edges.map((ed) => `${ed.short || ed.name} ${weightAt(ed, t, geo.r)}`).join(', ')}`);
  }
  function untrain() { if (!trainPinned) { trainK = -1; unhover(); } }
  const trainAt = (e) => {
    const { times } = trainTimes();
    const b = train.getBoundingClientRect();
    const px = e.clientX - b.left + 0;            // train starts at L
    let best = 0, dist = Infinity;
    times.forEach((t, k) => { const d = Math.abs(geo.d.xe(t) - geo.L - px); if (d < dist) { dist = d; best = k; } });
    return best;
  };
  train.addEventListener('pointermove', (e) => { if (geo?.r && !trainPinned) showTrain(trainAt(e)); });
  train.addEventListener('pointerdown', (e) => {
    if (!geo?.r || e.button > 0) return;
    const k = trainAt(e);
    trainPinned = !(trainPinned && k === trainK);
    showTrain(k);
    train.focus({ preventScroll: true });
    e.preventDefault();
  });
  train.addEventListener('pointerleave', untrain);
  train.addEventListener('blur', () => { trainPinned = false; untrain(); });
  train.addEventListener('keydown', (e) => {
    if (!geo?.r) return;
    const n = trainTimes().times.length;
    const k = { ArrowRight: trainK + 1, ArrowLeft: trainK < 0 ? n - 1 : trainK - 1, Home: 0, End: n - 1 }[e.key];
    if (e.key === 'Escape') { trainPinned = false; untrain(); return; }
    if (k == null) return;
    e.preventDefault(); e.stopPropagation();
    trainPinned = true; showTrain(k);
  });
  function unhover() {
    guide.hidden = true; guideT.hidden = true;
    root.classList.remove('hovering');
  }

  // -- drawing ------------------------------------------------------------------------
  function paint(f) {
    frame = f;
    if (!geo?.r || !clock || dead) return;
    const t = Math.max(geo.lo, Math.min(geo.hi, f.t));
    for (const c of geo.d.clips) c.setAttribute('width', geo.d.x(t).toFixed(1));
    for (const rv of geo.d.reveal) {
      const on = (t >= rv[1] - 1e-6) !== !!rv[3];
      if (rv[2] !== on) { rv[2] = on; rv[0].style.visibility = on ? '' : 'hidden'; }
    }
    needle.style.left = `${((t - geo.lo) / (geo.hi - geo.lo || 1)) * 100}%`;
    timeOut.textContent = fmtTime(t, geo.unit);
    area.setAttribute('aria-valuenow', t.toFixed(1));
    area.setAttribute('aria-valuetext', timeOut.textContent);
    if (bToggle.dataset.playing !== String(f.playing)) {
      bToggle.dataset.playing = String(f.playing);
      fill(bToggle, ico(f.playing ? 'pause' : 'play'));
      bToggle.title = f.playing ? 'Pause' : 'Play';
      bToggle.setAttribute('aria-label', bToggle.title);
      bToggle.classList.toggle('chosen', f.playing);
    }
    bSpeed.textContent = SPEED_TEXT[f.speed] || `${f.speed}×`;
    try { viewHandle?.paintAt?.(t); } catch (e) { console.error(e); }
  }

  function render() {
    if (dead) return;
    const out = ctx.out(), lv = ctx.level, i = ctx.viewTest();
    const stale = !!ctx.stale?.(), running = !!ctx.running?.();
    const errors = !!out?.errors?.length;
    const res = errors ? null : out?.tests?.[i];
    if (out !== lastOut) { lastOut = out; if (own && out && !errors && !stale) autoplay = true; }
    drawTabs(out, i, stale);
    root.classList.toggle('stale', stale && !!res?.result);
    const text = running ? 'Running…' : errors ? 'Nothing ran: the build breaks a house rule.' : stale && res?.result ? 'Circuit changed. Run again.' : '';
    msg.textContent = text; msg.hidden = !text;
    if (stale && clock && frame?.playing) clock.pause();
    // behaviour view (3-5 swim): drawn once per result, then painted at the shared time
    if (lv.view && ctx.view) {
      if (!viewBox.parentNode) body.append(viewBox);
      if (!viewFor || viewFor.res !== res || viewFor.stale !== stale) {
        const mine = { res, stale };
        viewFor = mine;
        try { viewBox._stop?.(); viewHandle?.stop?.(); } catch (e) { console.error(e); }
        viewHandle = null;
        Promise.resolve().then(() => ctx.view(viewBox, res)).then((hd) => {
          if (viewFor !== mine || dead) return;
          viewHandle = hd && typeof hd === 'object' ? hd : null;
          if (frame && clock && geo?.r) viewHandle?.paintAt?.(Math.max(geo.lo, Math.min(geo.hi, frame.t)));
        }).catch((e) => console.error(e));
      }
    }
    rebuild();
  }

  function rebuild() {
    if (dead) return;
    const lv = ctx.level, i = ctx.viewTest(), tst = lv.tests[i], out = ctx.out();
    const errors = !!out?.errors?.length;
    const res = errors ? null : out?.tests?.[i];
    const r = res?.result || null;
    const build = ctx.build();
    const W = lanesEl.clientWidth, Hv = lanesEl.clientHeight;
    if (W < 60 || Hv < 16) return;           // not laid out yet; the resize observer comes back
    let tg = { rows: [], marks: [], focus: null };
    try { tg = describeTargets(lv, i, build, res || undefined); } catch (e) { console.error(e); }
    const labels = ctx.labels?.() || nodeLabels(build, ctx.parts);
    let show = (ctx.shown?.(i) || resolveShow(build, tst?.scope?.show)).slice();
    for (const id of tg.show || []) if (!show.includes(id)) show.push(id);
    show = show.filter((id) => build.nodes.some((n) => n.id === id) || r?.nodes?.[id]);
    // the window: the authored excerpt unless it hides what the check measures (or the player chose)
    if (zoomFor !== i) { zoomFor = i; zoomPick = null; }
    const full = r ? clampWindow(r, null) : windowOf({ stimulus: tst?.stimulus }, null);
    const events = [], spans = [], touch = [];
    for (const m of tg.marks) {
      const pt = m.from === m.to;
      if (m.kind === 'stimulus') { if (pt) events.push(m.from); else touch.push([m.from, m.to]); }
      else if (!(m.kind === 'bound' && m.status === 'context')) { if (pt) events.push(m.from); else spans.push([m.from, m.to]); }
    }
    if (r) for (const id of show) {
      const nd = build.nodes.find((n) => n.id === id);
      if (nd && role(ctx.parts, nd.type, nd.opts) === 'input') continue;
      for (const t of r.nodes?.[id]?.spikes || []) events.push(t);
    }
    const win = defaultWindow({ full, want: tst?.scope?.window, events, spans, touch, pick: zoomPick });
    const [lo, hi] = win.window;
    const running = !!ctx.running?.();
    const k = [idOf(r), idOf(build), i, lo, hi, W, Hv, show.join(','), [...labels.values()].join(','), running, errors].join('|');
    if (k === built) return;
    built = k;
    drawZoom(win, full, !!(r?.tDays || tst?.stimulus?.days));

    const em = parseFloat(getComputedStyle(lanesEl).fontSize) || 13;
    const compact = innerWidth < 1150 || innerHeight < 620;
    const labEm = compact ? 12 : parseFloat(getComputedStyle(root).getPropertyValue('--sm')) || em;
    let L = compact ? 106 : Math.round(8.6 * em);
    const R = compact ? 58 : Math.round(5.3 * em);
    const T = compact ? 7 : Math.round(0.9 * em);
    const padL = compact ? 17 : parseFloat(getComputedStyle(root).getPropertyValue('--g')) || 24;
    const mode = modeOf(lv, tst);
    const days = !!(r?.tDays || tst?.stimulus?.days);
    const plan = planLanes({ result: r, build, parts: ctx.parts, ids: show, labels, mode, marks: tg.marks, window: [lo, hi], test: tst });
    // widen the name column for long names, up to about half as much again
    const longest = Math.max(0, ...plan.lanes.map((l) => String(l.name).replace(/\s*\(.*\)\s*$/, '').length));
    L = Math.round(Math.max(L, Math.min(L * 1.45, padL + 8 + longest * labEm * 0.55)));
    const E = plan.tmin < 0 ? Math.round(Math.max(56, Math.min(130, (W - L - R) * 0.15))) : 0;
    // lanes that do not fit scroll; the lanes a check scores stay pinned above them
    const lay = layoutPinned(plan.lanes, Hv - T);
    const pinH = lay.pin ? Math.ceil(T + lay.pin.height) : 0;
    const restLay = lay.rest;
    const H = lay.pin ? (restLay.scroll ? Math.ceil(restLay.height + 2) : Hv - pinH) : restLay.scroll ? Math.ceil(T + restLay.height + 2) : Hv;
    const allUse = [...(lay.pin?.use || []), ...restLay.use];
    const prompt = !r && !running && !errors ? promptFor(mode, allUse) : null;
    const liveOn = !!clock && !!r;
    const base = { W, L, R, E, lo, hi, tmin: plan.tmin, result: r, marks: tg.marks, em, padL, live: liveOn, days, labEm };
    let d, dp = null;
    try {
      if (lay.pin) dp = drawLanes({ ...base, use: lay.pin.use, H: pinH, T, uid, prompt, zoneText: false });
      d = drawLanes({ ...base, use: restLay.use, H, T: lay.pin ? 0 : T, uid: lay.pin ? `${uid}b` : uid, prompt: lay.pin ? null : prompt, bandText: !lay.pin });
    } catch (e) {
      console.error(e);
      fill(lanesEl, h('div', { class: 'sig-empty' }, `The scope could not draw this result (${e.message}).`));
      geo = null; return;
    }
    if (dp) fill(lanesEl, h('div', { class: 'sig-pin', style: { height: `${pinH}px` } }, dp.svg), d.svg);
    else fill(lanesEl, d.svg);
    lanesEl.classList.toggle('scroll', restLay.scroll);
    lanesEl.classList.toggle('pinned', !!dp);
    lanesEl.style.setProperty('--pin', `${pinH}px`);
    fill(axisEl, drawAxis({ W, H: axisEl.clientHeight || 24, L, R, E, lo, hi, days, em }));
    lanesEl.scrollTop = Math.min(lanesEl.scrollTop, Math.max(0, lanesEl.scrollHeight - lanesEl.clientHeight));
    edges();
    area.style.left = `${L + E}px`;
    area.style.right = `${main.clientWidth - W + R}px`;
    area.setAttribute('aria-valuemin', String(lo)); area.setAttribute('aria-valuemax', String(hi));
    drawKey(tg.marks, r);
    geo = { r, lo, hi, L, E, pinH, rest: restLay.use, lanes: allUse, unit: timeUnit(lo, hi, days), i,
      d: { x: d.x, xe: d.xe, clips: [dp?.clip, d.clip].filter(Boolean), reveal: [...(dp?.reveal || []), ...d.reveal] } };
    unhover();
    trainPinned = false; trainK = -1;
    train.hidden = !(r && E > 0 && allUse.some((l) => l.kind === 'weights' && l.edges.length));
    train.style.left = `${L}px`; train.style.width = `${Math.max(0, E - 8)}px`;
    syncRows();

    const live = !!clock && !!r;
    needle.hidden = !live;
    root.classList.toggle('idle', !live);
    fitTabs();
    for (const b of [bRew, bPrev, bToggle, bNext]) b.disabled = !live;
    if (!live) {
      timeOut.textContent = '';
      if (!r) { lastRes = null; lastI = i; }
      return;
    }
    const f = clock.frame();
    if (autoplay) { autoplay = false; clock.load({ result: r, window: [lo, hi], ids: show, autoplay: true }); }
    else if (r !== lastRes || i !== lastI) {
      // a new test starts over if playback was running, else shows the whole of it
      const was = !!lastRes && f.playing;
      clock.load({ result: r, window: [lo, hi], ids: show, t: was ? lo : hi, playing: was });
    } else clock.load({ result: r, window: [lo, hi], ids: show, t: f.t, playing: f.playing });
    lastRes = r; lastI = i;
  }

  function drawTabs(out, i, stale) {
    const lv = ctx.level;
    fill(tabs, ...lv.tests.map((t, k) => {
      const r = stale || out?.errors?.length ? null : out?.tests?.[k];
      const b = h('button', {
        class: `light tab${r ? (r.pass ? ' pass' : ' fail') : ''}${k === i ? ' on' : ''}`, type: 'button', role: 'tab',
        'aria-selected': String(k === i), 'data-n': String(k + 1), title: `${cap(t.name)}${r ? (r.pass ? ': passed' : ': failed') : ''}`,
      }, h('i', { 'aria-hidden': 'true' }, r ? (r.pass ? '✓' : '×') : ''), h('span', null, cap(t.name)));
      b.addEventListener('click', () => ctx.onPickTest?.(k));
      return b;
    }));
    fitTabs();
  }

  // too many tests for the strip: first shorten the other tabs to numbers, then drop the key
  function fitTabs() {
    const over = () => tabs.scrollWidth > tabs.clientWidth + 1 || key.scrollWidth > key.clientWidth + 1;
    tabs.classList.remove('numbered'); key.hidden = false;
    if (over()) tabs.classList.add('numbered');
    if (over()) key.hidden = true;
  }

  /** The key states what each kind of mark asks for: the check's own criterion where there is one. */
  function drawKey(marks, r) {
    const items = [], seen = new Set();
    const add = (cls, text) => { if (!seen.has(text)) { seen.add(text); items.push(h('span', null, h('i', { class: `swatch ${cls}` }), text)); } };
    for (const m of marks) {
      if (!judgedMark(m) || (m.kind === 'bound' && !m.crit)) continue;
      const cls = m.kind === 'silent' ? 'silent' : m.kind === 'reply' ? 'reply' : 'window';
      if (m.kind === 'window' && m.name) continue;  // named windows (6-4): their rows in the brief give the targets
      add(cls, m.crit || (m.kind === 'reply' ? 'Should fire' : m.kind === 'silent' ? 'Should stay quiet' : cap(m.label || 'Measured')));
    }
    if (marks.some((m) => m.kind === 'window' && m.name && judgedMark(m))) add('window', 'Judged windows');
    if (r && marks.some((m) => m.status === 'miss' || m.status === 'extra')) add('miss', 'Missed');
    fill(key, ...items.slice(0, 4));
  }

  function drawZoom(win, full, days) {
    zoom.hidden = !win.excerpt;
    if (!win.excerpt) return;
    const span = ([a, b]) => { const u = timeUnit(a, b, days); return `${fmtTime(a, u)} to ${fmtTime(b, u)}`; };
    bExcerpt.setAttribute('aria-pressed', String(win.view === 'excerpt'));
    bFull.setAttribute('aria-pressed', String(win.view === 'full'));
    bExcerpt.classList.toggle('chosen', win.view === 'excerpt');
    bFull.classList.toggle('chosen', win.view === 'full');
    bExcerpt.title = `The part of the run chosen for this test: ${span(win.excerpt)}${win.hidden ? '. It leaves out some of what was recorded.' : ''}`;
    bFull.title = `The whole run: ${span(full)}`;
  }

  // -- the brief's result rows: hovering, focusing or opening one lights its windows ----
  let hlHover = null, hlFocus = null;
  const rowOf = (e) => e.target?.closest?.('.rd[data-label]')?.dataset.label || null;
  const onOver = (e) => { const v = rowOf(e); if (v !== hlHover) { hlHover = v; syncRows(); } };
  const onFocusIn = (e) => { hlFocus = rowOf(e); syncRows(); };
  const onFocusOut = () => { hlFocus = null; syncRows(); };
  const onClick = () => requestAnimationFrame(() => { if (!dead) syncRows(); });
  document.addEventListener('pointerover', onOver);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('click', onClick);
  function syncRows() {
    const on = new Set([hlHover, hlFocus].filter(Boolean));
    for (const el of document.querySelectorAll('.results .rd.open[data-label]')) on.add(el.dataset.label);
    let any = false;
    for (const el of lanesEl.querySelectorAll('[data-row]')) {
      const hit = on.size > 0 && el.getAttribute('data-row').split('|').some((x) => on.has(x));
      el.classList.toggle('hl', hit);
      any ||= hit;
    }
    root.classList.toggle('row-lit', any);
  }

  function play() {
    if (dead || !clock) return;
    autoplay = true; built = '';
    render();
  }

  function destroy() {
    dead = true;
    off?.(); ro.disconnect();
    document.removeEventListener('pointerover', onOver);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('click', onClick);
    try { viewBox._stop?.(); viewHandle?.stop?.(); } catch (e) { console.error(e); }
    if (own) clock.destroy();
  }

  return { render, play, destroy, redrawTraces: () => { built = ''; rebuild(); }, element: host, clock };
}

function promptFor(mode, lanes) {
  const outs = lanes.filter((l) => l.output && l.id);
  if (mode === 'voltage') {
    if (outs.length === 1 && /^[a-z]+$/i.test(outs[0].name)) return `Run the tests to see the ${outs[0].name.toLowerCase()}'s voltage.`;
    return 'Run the tests to see the voltages.';
  }
  return mode === 'rate' ? 'Run the tests to see the rates.' : 'Run the tests to see the spikes.';
}

/** A learning synapse's weight at time t (the last sample at or before it). */
function weightAt(ed, t, r) {
  const wt = ed.e.wt || r.t, w = ed.e.w;
  if (!w?.length || !wt?.length) return '';
  const k = indexAtOrBefore(wt, t);
  return fmtNum(w[Math.max(0, Math.min(w.length - 1, k))]);
}

/** What a lane reads at time t, for the hover guide. */
function valueAt(l, t, tol, r) {
  if (l.missing) return '';
  if (l.kind === 'raster') return l.spikes.some((z) => Math.abs(z - t) <= tol) ? 'spike' : '';
  if (l.kind === 'weights') return '';
  if (l.kind === 'units') return l.units ? l.units.map((u) => fmtNum(u[indexAtOrBefore(r.t, t)])).join(' / ') : '';
  const tt = l.kind === 'summary' ? l.t : r.t;
  if (!l.v || !tt) return '';
  const v = l.v[indexAtOrBefore(tt, t)];
  return `${fmtNum(v).replace('-', '−')}${l.unit ? ` ${l.unit}` : ''}`;
}

export function readoutEls(list, max = Infinity) {
  return (list || []).slice(0, max).map((r, k) => {
    const text = `${r.value}${r.ok === true ? ' ✓' : r.ok === false ? ' ✗' : ''}`;
    const len = text.length;
    const size = len > 16 ? ' xs' : len > 11 ? ' s' : '';
    return h('div', { class: `ro${k === 0 ? ' first' : ''}` },
      h('div', { class: 'k', title: r.label }, r.label),
      h('div', { class: `v${size}${r.ok === true ? ' ok' : r.ok === false ? ' bad' : ''}`, title: text }, text));
  });
}

export function legendEls(p) {
  const raster = p.mode === 'raster';
  const LEG = { exc: ['exc', raster ? 'excitatory spikes' : 'excitatory'], inh: ['inh', raster ? 'inhibitory spikes' : 'inhibitory'], mod: ['mod', 'modulatory'], input: ['input', 'input'],
    poprate: ['exc', '— population rate of shown cells'], units: ['', 'stacked rows = the units of one population'], weights: ['', 'weights of learning synapses:'] };
  const out = [...p.legend].filter((k) => LEG[k] && k !== 'weights').map((k) => h('span', { class: LEG[k][0] }, LEG[k][1]));
  if (p.wlegend.length) {
    // all onto one cell: say so once ("weights onto lookout: far left, left, …")
    const to = p.wlegend.map((w) => w.name.split(' → ')[1]);
    const one = p.wlegend.length > 1 && to[0] && to.every((x) => x === to[0]);
    out.push(h('span', { class: 'plain' }, one ? `weights of learning synapses onto ${to[0]}:` : LEG.weights[1]),
      ...p.wlegend.map((w) => h('span', { class: 'wsyn', style: { color: w.col } }, one ? w.name.split(' → ')[0] : w.name)));
  }
  return out;
}

const MODE_NAME = { raster: 'spike raster', voltage: 'voltage', rate: 'rates' };

function labelText(nd, P) {
  let t = nd.label || shortName(P[nd.type] || {}) || nd.id;
  if (t.length > 11) t = t.replace(/\s*\(.*\)\s*$/, '') || t;   // "GPi (output)" -> "GPi"
  if (t.length > 13 && !nd.label) t = abbrName(P[nd.type]);      // "Inferior olive" -> "Inf. olive"
  return t.length > 13 ? t.slice(0, 12) + '…' : t;
}
function label(x, y, nd, P, col) {
  return s('text', { x, y, 'text-anchor': 'end', style: `fill:${col}` }, labelText(nd, P));
}

export function windowOf(tst, res) {
  const st = tst?.stimulus;
  const dur = res?.result?.duration ?? (st?.days ? st.days * DAY : st?.duration) ?? 1000;
  const w = tst?.scope?.window;
  return w && w[1] > w[0] ? [w[0], Math.min(w[1], dur)] : [0, dur];
}
