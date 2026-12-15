// The scope: test lights, traces for the viewed test (raster + population rate,
// voltage, or rate), readouts, failure line, legend, crosshair, and a strip of
// plastic weights. Pure drawing from runLevel's output; no state of its own
// except the hover position.
import { h, s, fill, clear } from './dom.js';
import { C, role, roleColour, receptorColour, shortName } from './theme.js';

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

  let geom = null; // for the crosshair
  const ro = new ResizeObserver(() => drawTraces());
  ro.observe(traces);

  function render() {
    const out = ctx.out(), lv = ctx.level, i = ctx.viewTest();
    const tst = lv.tests[i];
    const res = out?.tests?.[i];
    const mode = tst?.scope?.mode || (lv.engine === 'rate' ? 'rate' : 'raster');
    const win = windowOf(tst, res);
    fill(title, 'Scope', h('span', { class: 'sub' }, `· ${MODE_NAME[mode]}, ${fmtSpan(win[1] - win[0])} (${tst?.name ?? '—'})`));
    fill(lights, ...lv.tests.map((t, k) => {
      const r = out?.tests?.[k];
      const el = h('button', { class: `light${r ? (r.pass ? ' pass' : ' fail') : ''}${k === i ? ' on' : ''}`, title: t.name, type: 'button' }, h('i'), t.name);
      el.addEventListener('click', () => ctx.onPickTest(k));
      return el;
    }));
    body.classList.toggle('with-view', !!lv.view);
    if (lv.view && !viewBox.parentNode) body.append(viewBox);
    drawReadouts(out, res);
    drawTraces();
    if (lv.view) ctx.view(viewBox, res);
  }

  function drawReadouts(out, res) {
    clear(readouts);
    if (!out) { readouts.append(h('div', { class: 'ro' }, h('div', { class: 'k' }, 'tests'), h('div', { class: 'dim', style: { fontFamily: 'var(--sans)', fontSize: '12px' } }, 'Not run yet. Press Run tests (Ctrl+Enter).'))); return; }
    if (out.errors?.length) { readouts.append(h('div', { class: 'failline' }, out.errors[0].text)); return; }
    if (!res) return;
    (res.readouts || []).slice(0, 5).forEach((r, k) => readouts.append(h('div', { class: `ro${k === 0 ? ' first' : ''}` },
      h('div', { class: 'k' }, r.label), h('div', { class: `v${r.ok === true ? ' ok' : r.ok === false ? ' bad' : ''}` }, `${r.value}${r.ok === true ? ' ✓' : r.ok === false ? ' ✗' : ''}`))));
    if (res.fail) readouts.append(h('div', { class: 'failline' }, res.fail.text));
    else if (res.pass) readouts.append(h('div', { class: 'passline' }, 'Test passed.'));
    if (ctx.stale()) readouts.append(h('div', { class: 'staleline' }, 'The build has changed since this run.'));
  }

  function drawTraces() {
    clear(traces); geom = null;
    traces.classList.toggle('stale', !!ctx.stale());
    const out = ctx.out(), lv = ctx.level, i = ctx.viewTest();
    const res = out?.tests?.[i];
    const W = traces.clientWidth, H = traces.clientHeight;
    if (!res?.result || W < 50 || H < 50) {
      traces.append(h('div', { class: 'empty' }, out?.errors?.length ? 'Nothing ran: the build breaks a house rule.' : 'Run the tests to see spikes here.\nClick a light to view another test; click a cell to add it to the scope.'));
      fill(legend);
      return;
    }
    const r = res.result, tst = lv.tests[i], P = ctx.parts;
    const build = ctx.build();
    const mode = tst.scope?.mode || (lv.engine === 'rate' ? 'rate' : 'raster');
    const [t0, t1] = windowOf(tst, res);
    const ids = ctx.shown(i).filter((id) => r.nodes?.[id]);
    const nodeOf0 = (id) => build.nodes.find((n) => n.id === id) || { id, type: '?' };
    // rows that would read the same ("Pyramidal" three times) get numbered
    const names = new Map(), seen = new Map();
    for (const id of ids) { const t = labelText(nodeOf0(id), P); seen.set(t, (seen.get(t) || 0) + 1); }
    const k = new Map();
    for (const id of ids) {
      const t = labelText(nodeOf0(id), P);
      if (seen.get(t) > 1) { k.set(t, (k.get(t) || 0) + 1); names.set(id, `${t.replace(/…$/, '').slice(0, 9)} ${k.get(t)}`); }
    }
    const nodeOf = (id) => { const n = nodeOf0(id); return names.has(id) ? { ...n, label: names.get(id) } : n; };
    const plastic = Object.entries(r.edges || {}).filter(([, e]) => e?.w?.length);
    const mods = mode === 'rate' ? Object.entries(r.mods || {}).filter(([, a]) => a?.length) : [];

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    const longest = Math.max(4, ...ids.map((id) => labelText(nodeOf(id), P).length), ...mods.map(([k]) => Math.min(9, k.length)));
    const L = Math.round(12 + longest * 6.8), Rm = 56, T = 6, B = 30;
    const strip = plastic.length ? 34 : 0;
    const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - Rm);
    const plotBottom = H - B - strip - (strip ? 6 : 0);
    const rows = [];
    const legendItems = new Set();

    if (mode === 'raster') {
      const n = Math.max(1, ids.length);
      const avail = plotBottom - T - 8;
      const rateH = Math.max(50, Math.min(170, avail * 0.36));
      const rowH = Math.max(6, Math.min(56, (avail - rateH) / n));
      ids.forEach((id, k) => {
        const nd = nodeOf(id), rl = role(P, nd.type, nd.opts), col = roleColour(rl);
        legendItems.add(rl);
        const y0 = T + k * rowH, y1 = y0 + rowH;
        svg.append(s('line', { x1: L, x2: W - Rm, y1, y2: y1, stroke: '#262d38' }));
        svg.append(label(L - 6, (y0 + y1) / 2 + 3.5, nd, P, col));
        const sp = r.nodes[id].spikes || [];
        let d = '';
        for (const t of sp) if (t >= t0 && t <= t1) d += `M${x(t).toFixed(1)},${(y0 + 2).toFixed(1)}V${(y1 - 2).toFixed(1)}`;
        if (d) svg.append(s('path', { d, stroke: col, 'stroke-width': 1.6 }));
        rows.push({ id, y0, y1, kind: 'spikes', data: sp });
      });
      // population rate of the shown cells (inputs excluded), smoothed
      const pool = ids.filter((id) => { const nd = nodeOf(id); return role(P, nd.type, nd.opts) !== 'input'; });
      const ry0 = T + n * rowH + 8, ry1 = plotBottom;
      const { tt, rr, max } = popRate(pool.map((id) => r.nodes[id].spikes || []), t0, t1, pool.length);
      const yr = (v) => ry1 - (v / max) * (ry1 - ry0 - 4);
      svg.append(s('text', { x: L - 6, y: (ry0 + ry1) / 2 + 3.5, 'text-anchor': 'end' }, 'rate'));
      svg.append(s('text', { x: W - Rm + 4, y: ry0 + 8 }, `${Math.round(max)} Hz`));
      svg.append(s('line', { x1: L, x2: W - Rm, y1: ry1, y2: ry1, stroke: '#262d38' }));
      const pts = tt.map((t, k) => `${x(t).toFixed(1)},${yr(rr[k]).toFixed(1)}`).join(' ');
      svg.append(s('polyline', { points: pts, fill: 'none', stroke: C.exc, 'stroke-width': 1.5, 'stroke-opacity': 0.9 }));
      rows.push({ id: '_rate', y0: ry0, y1: ry1, kind: 'series', t: tt, v: rr, unit: 'Hz', label: 'rate' });
      legendItems.add('poprate');
    } else {
      const series = ids.map((id) => ({ id, nd: nodeOf(id), v: mode === 'voltage' ? r.nodes[id].v : r.nodes[id].rate }))
        .filter((q) => q.v?.length);
      for (const [name, a] of mods) series.push({ id: `mod:${name}`, nd: null, name, v: a });
      const n = Math.max(1, series.length);
      const rowH = (plotBottom - T) / n;
      const lo = mode === 'voltage' ? -85 : 0;
      let hi = mode === 'voltage' ? 40 : 1;
      if (mode === 'rate') for (const q of series) if (!q.name) hi = Math.max(hi, maxIn(r.t, q.v, t0, t1));
      hi = mode === 'rate' ? niceCeil(hi) : hi;
      series.forEach((q, k) => {
        const y0 = T + k * rowH, y1 = y0 + rowH;
        const rl = q.nd ? role(P, q.nd.type, q.nd.opts) : 'mod';
        const col = roleColour(rl);
        legendItems.add(rl);
        const qhi = q.name ? niceCeil(Math.max(1e-6, maxIn(r.t, q.v, t0, t1))) : hi;
        const yv = (v) => y1 - 3 - ((Math.max(lo, Math.min(qhi, v)) - lo) / (qhi - lo)) * (rowH - 6);
        svg.append(s('line', { x1: L, x2: W - Rm, y1, y2: y1, stroke: '#262d38' }));
        svg.append(q.nd ? label(L - 6, (y0 + y1) / 2 + 3.5, q.nd, P, col) : s('text', { x: L - 6, y: (y0 + y1) / 2 + 3.5, 'text-anchor': 'end', style: `fill:${C.mod}` }, q.name));
        if (mode === 'voltage') {
          svg.append(s('line', { x1: L, x2: W - Rm, y1: yv(-70), y2: yv(-70), stroke: '#2a313c', 'stroke-dasharray': '2 4' }));
          if (k === 0) svg.append(s('text', { x: W - Rm + 4, y: yv(-70) + 3.5 }, '−70 mV'));
        } else if (k === 0 || q.name) svg.append(s('text', { x: W - Rm + 4, y: y0 + 11 }, q.name ? fmtNum(qhi) : `${fmtNum(qhi)} Hz`));
        svg.append(s('polyline', { points: decimate(r.t, q.v, t0, t1, x, yv, W), fill: 'none', stroke: col, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));
        rows.push({ id: q.id, y0, y1, kind: 'series', t: r.t, v: q.v, unit: mode === 'voltage' ? 'mV' : q.name ? '' : 'Hz' });
      });
    }

    // plastic weights strip
    if (strip) {
      const y0 = plotBottom + 6, y1 = y0 + strip;
      let wmax = 0;
      for (const [, e] of plastic) for (const w of e.w) wmax = Math.max(wmax, w);
      wmax = wmax || 1;
      svg.append(s('text', { x: L - 6, y: (y0 + y1) / 2 + 3.5, 'text-anchor': 'end' }, 'weights'));
      svg.append(s('rect', { x: L, y: y0, width: W - L - Rm, height: strip, fill: '#181c24' }));
      for (const [eid, e] of plastic) {
        const ed = build.edges.find((q) => q.id === eid);
        const col = ed ? receptorColour(P[ed.receptor]) : C.dim;
        const wt = e.wt || r.t;
        const yw = (w) => y1 - 2 - (w / wmax) * (strip - 4);
        svg.append(s('polyline', { points: decimate(wt, e.w, t0, t1, x, yw, W), fill: 'none', stroke: col, 'stroke-width': 1.2, 'stroke-opacity': 0.85 }));
      }
      legendItems.add('weights');
    }

    // time axis
    const ya = H - B + 4;
    svg.append(s('line', { x1: L, x2: W - Rm, y1: ya, y2: ya, stroke: '#4a5363' }));
    const inS = t1 - t0 > 2000;
    for (const t of ticks(t0, t1, Math.max(3, Math.floor((W - L - Rm) / 80)))) {
      svg.append(s('line', { x1: x(t), x2: x(t), y1: ya, y2: ya + 4, stroke: '#4a5363' }));
      svg.append(s('text', { x: x(t), y: ya + 15, 'text-anchor': 'middle' }, inS ? fmtNum(t / 1000) : fmtNum(t)));
    }
    svg.append(s('text', { x: W - Rm, y: ya + 26, 'text-anchor': 'end' }, inS ? 'time (s)' : 'time (ms)'));

    // crosshair
    const cross = s('g', { style: 'pointer-events:none', visibility: 'hidden' });
    const vline = s('line', { y1: T, y2: ya, stroke: C.soft || '#c9d1dc', 'stroke-opacity': 0.5, 'stroke-dasharray': '3 3' });
    const tlabel = s('text', { y: ya + 26, 'text-anchor': 'middle', style: 'fill:#e3e8ef' });
    cross.append(vline, tlabel);
    const vals = rows.map((rw) => { const tx = s('text', { x: W - Rm + 4, y: (rw.y0 + rw.y1) / 2 + 3.5, style: 'fill:#e3e8ef' }); cross.append(tx); return tx; });
    svg.append(cross);
    const hit = s('rect', { x: L, y: T, width: W - L - Rm, height: ya - T, fill: 'transparent' });
    hit.addEventListener('pointermove', (ev) => {
      const bb = svg.getBoundingClientRect();
      const px = ev.clientX - bb.left;
      const t = t0 + ((px - L) / (W - L - Rm)) * (t1 - t0);
      cross.setAttribute('visibility', 'visible');
      vline.setAttribute('x1', px); vline.setAttribute('x2', px);
      tlabel.setAttribute('x', px); tlabel.textContent = inS ? `${(t / 1000).toFixed(2)} s` : `${t.toFixed(1)} ms`;
      rows.forEach((rw, k) => {
        if (rw.kind === 'spikes') { const c = rw.data.filter((q) => Math.abs(q - t) <= 5).length; vals[k].textContent = c ? `${c} sp` : ''; }
        else vals[k].textContent = `${fmtNum(sampleAt(rw.t, rw.v, t))}${rw.unit ? ' ' + rw.unit : ''}`;
      });
    });
    hit.addEventListener('pointerleave', () => cross.setAttribute('visibility', 'hidden'));
    svg.append(hit);
    traces.append(svg);
    geom = { L, Rm, t0, t1 };

    const LEG = { exc: ['exc', mode === 'raster' ? 'excitatory spikes' : 'excitatory'], inh: ['inh', mode === 'raster' ? 'inhibitory spikes' : 'inhibitory'], mod: ['mod', 'modulatory'], input: ['input', 'input'], poprate: ['exc', '— population rate of shown cells'], weights: ['', 'weights of learning synapses'] };
    fill(legend, ...[...legendItems].map((k) => h('span', { class: LEG[k][0] }, LEG[k][1])),
      h('span', { class: '', style: { marginLeft: 'auto' } }, 'click a cell on the canvas to add or remove it'));
  }

  return { render, redrawTraces: drawTraces, element: host };
}

const MODE_NAME = { raster: 'spike raster', voltage: 'voltage', rate: 'rates' };

function labelText(nd, P) {
  const t = nd.label || shortName(P[nd.type] || {}) || nd.id;
  return t.length > 11 ? t.slice(0, 10) + '…' : t;
}
function label(x, y, nd, P, col) {
  return s('text', { x, y, 'text-anchor': 'end', style: `fill:${col}` }, labelText(nd, P));
}

function windowOf(tst, res) {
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
function decimate(t, v, t0, t1, x, y, W) {
  const pts = [];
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

function maxIn(t, v, t0, t1) { let m = 0; for (let k = 0; k < v.length; k++) if (t[k] >= t0 && t[k] <= t1 && v[k] > m) m = v[k]; return m; }
function sampleAt(t, v, x) {
  if (!t?.length) return 0;
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m; else hi = m; }
  return v[Math.abs(t[hi] - x) < Math.abs(t[lo] - x) ? hi : lo];
}
function niceCeil(x) { const p = 10 ** Math.floor(Math.log10(x)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p; return 10 * p; }
function ticks(t0, t1, n) {
  const span = t1 - t0, raw = span / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((q) => q >= raw) || 10 * p;
  const out = []; for (let t = Math.ceil(t0 / step) * step; t <= t1 + 1e-9; t += step) out.push(+t.toFixed(6));
  return out;
}
function fmtNum(x) { const a = Math.abs(x); return a >= 100 ? String(Math.round(x)) : a >= 10 ? x.toFixed(0) : a >= 1 ? (+x.toFixed(1)).toString() : (+x.toFixed(2)).toString(); }
function fmtSpan(ms) { return ms >= 2000 ? `${fmtNum(ms / 1000)} s` : `${Math.round(ms)} ms`; }
