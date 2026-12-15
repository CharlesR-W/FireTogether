// The scope: test lights, traces for the viewed test (raster + population rate,
// voltage, or rate), readouts, failure line, legend, crosshair, and a strip of
// plastic weights. Pure drawing from runLevel's output; no state of its own
// except the hover position.
//
// plotResult() draws one result into an <svg>; the debrief's experiment step
// uses it too, so the two scopes there look like the one on the bench.
import { h, s, fill, clear } from './dom.js';
import { C, role, roleColour, shortName, abbrName } from './theme.js';

const DAY = 86400e3;
// one colour per learning synapse in the weights strip (not receptor colours:
// several synapses usually share a receptor)
/** At most nine characters (what fits the right margin), with an ellipsis if cut. */
const clip9 = (x) => (x.length > 9 ? x.slice(0, 8) + '…' : x);
const WCOL = ['#ffd23f', '#4cd07d', '#ff7ab6', '#5ee0e0', '#ff9a3c', '#c9a0ff', '#8fb8ff', '#e3e8ef'];

/** Resolve test.scope.show entries (port, node id, or part type) to node ids. */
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
  if (!out.length) for (const n of build.nodes) if (n.type !== 'input' && n.type !== 'current') add(n.id);
  return out.slice(0, 14);
}

export const modeOf = (lv, tst) => tst?.scope?.mode || (lv.engine === 'rate' ? 'rate' : 'raster');

/**
 * Draw one simulation result.
 * o: { W, H, result, test, level, build, parts, ids, weights = true, L (label width), hi (rate scale) }
 * -> { svg, legend: Set of keys, wlegend: [{ name, col }], mode, L, hi }
 */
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

export function createScope(host, ctx) {
  // ctx: { parts, level, build(), out(), stale(), viewTest(), shown(i), onPickTest(i), view(container, args) }
  const title = h('h3', null, 'Scope');
  const lights = h('div', { class: 'lights' });
  const traces = h('div', { class: 'traces' });
  const readouts = h('div', { class: 'readouts' });
  const viewBox = h('div', { class: 'behaviour' });
  const body = h('div', { class: 'scope-body' }, traces, readouts);
  const legend = h('div', { class: 'legend' });
  fill(host, h('div', { class: 'panel-head' }, title, lights), body, legend);

  const ro = new ResizeObserver(() => drawTraces());
  ro.observe(traces);

  function render() {
    const out = ctx.out(), lv = ctx.level, i = ctx.viewTest();
    const tst = lv.tests[i];
    const res = out?.tests?.[i];
    const mode = modeOf(lv, tst);
    const win = windowOf(tst, res);
    const span = res?.result?.tDays ? `${fmtNum(win[1] / DAY - win[0] / DAY)} days` : fmtSpan(win[1] - win[0]);
    fill(title, 'Scope', h('span', { class: 'sub' }, `· ${MODE_NAME[mode]}, ${span} (${tst?.name ?? '—'})`));
    fill(lights, ...lv.tests.map((t, k) => {
      const r = out?.tests?.[k];
      const el = h('button', { class: `light${r ? (r.pass ? ' pass' : ' fail') : ''}${k === i ? ' on' : ''}`, title: t.name, type: 'button' }, h('i'), h('span', null, t.name));
      el.addEventListener('click', () => ctx.onPickTest(k));
      return el;
    }));
    body.classList.toggle('with-view', !!lv.view);
    if (lv.view && !viewBox.parentNode) body.append(viewBox);
    drawReadouts(out, res);
    drawTraces();
    if (lv.view) { try { ctx.view(viewBox, res); } catch (e) { console.error(e); } }
  }

  function drawReadouts(out, res) {
    clear(readouts);
    if (ctx.running?.()) { readouts.append(h('div', { class: 'ro' }, h('div', { class: 'k' }, 'tests'), h('div', { class: 'runningline' }, 'Running…'))); return; }
    if (!out) { readouts.append(h('div', { class: 'ro' }, h('div', { class: 'k' }, 'tests'), h('div', { class: 'dim', style: { fontFamily: 'var(--sans)', fontSize: '12px' } }, 'Not run yet. Press Run tests (Ctrl+Enter).'))); return; }
    if (out.errors?.length) { readouts.append(h('div', { class: 'failline' }, out.errors[0].text)); return; }
    if (!res) return;
    readouts.append(...readoutEls(res.readouts));
    if (res.fail) readouts.append(h('div', { class: 'failline' }, res.fail.text));
    else if (res.pass) readouts.append(h('div', { class: 'passline' }, 'Test passed.'));
    if (ctx.stale()) readouts.append(h('div', { class: 'staleline' }, 'The build has changed since this run.'));
  }

  function drawTraces() {
    clear(traces);
    traces.classList.toggle('stale', !!ctx.stale());
    const out = ctx.out(), lv = ctx.level, i = ctx.viewTest();
    const res = out?.tests?.[i];
    const W = traces.clientWidth, H = traces.clientHeight;
    if (!res?.result || W < 50 || H < 50) {
      traces.append(h('div', { class: 'empty' }, ctx.running?.() ? 'Running the tests…' : out?.errors?.length ? 'Nothing ran: the build breaks a house rule.' : 'Run the tests to see spikes here.\nClick a light to view another test; click a cell to add it to the scope.'));
      fill(legend);
      return;
    }
    let p;
    try {
      p = plotResult({ W, H, result: res.result, test: lv.tests[i], level: lv, build: ctx.build(), parts: ctx.parts, ids: ctx.shown(i) });
    } catch (e) {
      console.error(e);
      traces.append(h('div', { class: 'empty' }, `The scope could not draw this result (${e.message}).`));
      fill(legend);
      return;
    }
    traces.append(p.svg);
    fill(legend, ...legendEls(p),
      h('span', { class: 'hint', style: { marginLeft: 'auto' } }, 'click a cell on the canvas to add or remove it'));
  }

  return { render, redrawTraces: drawTraces, element: host,
    destroy() { ro.disconnect(); viewBox._stop?.(); } };
}

/** Readout tiles; long values shrink rather than wrap. */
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
  const dur = res?.result?.duration ?? tst?.stimulus?.duration ?? 1000;
  const w = tst?.scope?.window;
  return w && w[1] > w[0] ? [w[0], Math.min(w[1], dur)] : [0, dur];
}

/** Pooled firing rate (Hz per cell), Gaussian-smoothed, on ~300 points. */
function popRate(trains, t0, t1, ncells) {
  const N = 300, dt = (t1 - t0) / N;
  const sigma = Math.max(1.5, (t1 - t0) / 160);
  const bins = new Float64Array(N);
  for (const tr of trains) for (const t of tr) { const k = Math.floor((t - t0) / dt); if (k >= 0 && k < N) bins[k]++; }
  const rad = Math.ceil((3 * sigma) / dt);
  const ker = []; let ks = 0;
  for (let j = -rad; j <= rad; j++) { const v = Math.exp(-0.5 * ((j * dt) / sigma) ** 2); ker.push(v); ks += v; }
  const tt = [], rr = []; let max = 0;
  for (let k = 0; k < N; k++) {
    let acc = 0;
    for (let j = -rad; j <= rad; j++) { const q = k + j; if (q >= 0 && q < N) acc += bins[q] * ker[j + rad]; }
    const hz = ((acc / ks) / dt) * 1000 / Math.max(1, ncells);
    tt.push(t0 + (k + 0.5) * dt); rr.push(hz); max = Math.max(max, hz);
  }
  return { tt, rr, max: niceCeil(Math.max(max, 1)) };
}

/** Min/max per pixel column so long traces stay light and keep their peaks. */
function decimate(t, v, t0, t1, x, y) {
  const pts = [];
  if (!t || !v) return '';
  let col = -1, mn = 0, mx = 0, tmn = 0, tmx = 0;
  const flush = () => { if (col < 0) return; const a = [tmn, mn], b = [tmx, mx]; const [p, q] = tmn < tmx ? [a, b] : [b, a]; pts.push(`${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`); if (q !== p) pts.push(`${x(q[0]).toFixed(1)},${y(q[1]).toFixed(1)}`); };
  for (let k = 0; k < v.length; k++) {
    const tk = t[k];
    if (tk < t0 || tk > t1) continue;
    const c = Math.floor(x(tk));
    if (c !== col) { flush(); col = c; mn = mx = v[k]; tmn = tmx = tk; }
    else { if (v[k] < mn) { mn = v[k]; tmn = tk; } if (v[k] > mx) { mx = v[k]; tmx = tk; } }
  }
  flush();
  return pts.join(' ');
}

function maxIn(t, v, t0, t1) { let m = 0; if (!t || !v) return m; for (let k = 0; k < v.length; k++) if (t[k] >= t0 && t[k] <= t1 && v[k] > m) m = v[k]; return m; }
function sampleAt(t, v, x) {
  if (!t?.length) return 0;
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m; else hi = m; }
  return v[Math.abs(t[hi] - x) < Math.abs(t[lo] - x) ? hi : lo];
}
function niceCeil(x) { if (!(x > 0)) return 1; const p = 10 ** Math.floor(Math.log10(x)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x - 1e-9) return m * p; return 10 * p; }
function ticks(t0, t1, n) {
  const span = t1 - t0, raw = span / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((q) => q >= raw) || 10 * p;
  const out = []; for (let t = Math.ceil(t0 / step) * step; t <= t1 + 1e-9; t += step) out.push(+t.toFixed(6));
  return out;
}
export function fmtNum(x) { const a = Math.abs(x); return a >= 100 ? String(Math.round(x)) : a >= 10 ? x.toFixed(0) : a >= 1 ? (+x.toFixed(1)).toString() : (+x.toFixed(2)).toString(); }
function fmtSpan(ms) { return ms >= 2000 ? `${fmtNum(ms / 1000)} s` : `${Math.round(ms)} ms`; }
