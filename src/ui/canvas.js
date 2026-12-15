// The build canvas: an SVG in a 760 x 360 logical space, scaled to fit.
// Draws nodes and edges and turns pointer gestures into callbacks:
//   onNodeClick(id), onEdgeClick(id), onBlank(), onMove(id, x, y), onWire(fromId, toId, clientXY)
import { s, clear, svgPoint } from './dom.js';
import { C, glyph, role, roleColour, receptorColour, tauText, shortName, tinyName } from './theme.js';

export const W = 760, H = 360;
const R_CELL = 15;
const MARKS = { exc: C.exc, inh: C.inh, mod: C.mod, input: C.input };
const markKey = (col) => (col === C.inh ? 'inh' : col === C.mod ? 'mod' : col === C.input ? 'input' : 'exc');

export function createCanvas(host, ctx) {
  const svg = s('svg', { class: 'canvas', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet' });
  const defs = s('defs');
  defs.append(s('pattern', { id: 'grid', width: 20, height: 20, patternUnits: 'userSpaceOnUse' }, s('path', { d: 'M20 0H0V20', fill: 'none', stroke: C.grid, 'stroke-width': 1 })));
  for (const [k, col] of Object.entries(MARKS)) {
    defs.append(s('marker', { id: `arr-${k}`, markerWidth: 10, markerHeight: 10, refX: 7, refY: 5, orient: 'auto', markerUnits: 'userSpaceOnUse' }, s('path', { d: 'M0,0.5 L9,5 L0,9.5 z', fill: col })));
    defs.append(s('marker', { id: `bar-${k}`, markerWidth: 5, markerHeight: 14, refX: 2.5, refY: 7, orient: 'auto', markerUnits: 'userSpaceOnUse' }, s('rect', { x: 0.5, y: 0, width: 3.2, height: 14, rx: 1, fill: col })));
    defs.append(s('marker', { id: `dot-${k}`, markerWidth: 9, markerHeight: 9, refX: 4.5, refY: 4.5, orient: 'auto', markerUnits: 'userSpaceOnUse' }, s('circle', { cx: 4.5, cy: 4.5, r: 3.6, fill: col })));
  }
  svg.append(defs, s('rect', { class: 'bg', width: W, height: H, fill: 'url(#grid)' }));
  const gEdges = s('g'), gLabels = s('g'), gNodes = s('g'), gOver = s('g');
  svg.append(gEdges, gNodes, gLabels, gOver);
  host.append(svg);

  let drag = null;        // { id, start: {x,y}, orig: {x,y}, moved }
  let wire = null;        // { from, line }
  let hoverEdge = null;

  const parts = () => ctx.parts();
  const nodeR = (n) => (parts()[n.type]?.kind === 'population' ? 22 : role(parts(), n.type, n.opts) === 'input' ? 11 : R_CELL + 3);

  function nodeAt(p, except) {
    let best = null, bd = 30;
    for (const n of ctx.build().nodes) {
      if (n.id === except) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  // ---------- drawing ----------

  // Text scale: when the canvas is drawn small, enlarge text so it stays readable.
  let ts = 1;
  new ResizeObserver(() => {
    const k = Math.min(svg.clientWidth / W, svg.clientHeight / H) || 1;
    const next = Math.max(1, Math.min(1.35, 0.9 / k));
    if (Math.abs(next - ts) > 0.02) { ts = next; svg.style.setProperty('--ts', ts.toFixed(3)); render(); }
  }).observe(svg);

  function render() {
    const b = ctx.build(), P = parts();
    const sel = ctx.selection();
    const byId = Object.fromEntries(b.nodes.map((n) => [n.id, n]));
    clear(gEdges); clear(gLabels); clear(gNodes);
    const weights = ctx.finalWeights?.() || {};
    const showAllLabels = b.edges.length <= 10;
    const labelled = new Set();
    for (const e of b.edges) {
      const a = byId[e.from], z = byId[e.to];
      if (!a || !z) continue;
      const rp = P[e.receptor];
      const rl = role(P, a.type, a.opts);
      const col = rp ? receptorColour(rp) : roleColour(rl);
      const key = markKey(col);
      const sign = rp?.sign ?? 1;
      const end = key === 'mod' || sign === 0 ? 'dot' : sign < 0 ? 'bar' : 'arr';
      const wScale = weights[e.id] ?? 1;
      const width = (0.9 + 1.05 * (e.strength ?? 1)) * Math.max(0.35, Math.min(2.6, wScale));
      const geo = edgeGeometry(a, z, nodeR(a), nodeR(z) + (end === 'bar' ? 2 : 5));
      const isSel = sel?.kind === 'edge' && sel.id === e.id;
      const g = s('g', { class: `edge${isSel ? ' sel' : ''}`, 'data-id': e.id });
      g.append(
        s('path', { class: 'hitline', d: geo.d }),
        s('path', { class: 'vis', d: geo.d, fill: 'none', stroke: col, 'stroke-width': width, 'stroke-opacity': 0.85, 'stroke-linecap': 'round', 'marker-end': `url(#${end}-${key})`, 'stroke-dasharray': e.rule && e.rule !== 'none' ? '7 3' : null }),
      );
      g.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); });
      g.addEventListener('click', (ev) => { ev.stopPropagation(); ctx.onEdgeClick(e.id); });
      g.addEventListener('pointerenter', () => { hoverEdge = e.id; if (!showAllLabels) renderLabels(); });
      g.addEventListener('pointerleave', () => { hoverEdge = null; if (!showAllLabels) renderLabels(); });
      gEdges.append(g);
      const sig = `${e.from}|${e.receptor}`;
      g._label = { geo, text: edgeLabel(e, P), col, sel: isSel, first: !labelled.has(sig), id: e.id };
      labelled.add(sig);
    }
    renderLabels();
    for (const n of b.nodes) gNodes.append(drawNode(n, P, sel));
    ctx.afterRender?.();
  }

  function renderLabels() {
    clear(gLabels);
    const many = ctx.build().edges.length > 10;
    const boxes = ctx.build().nodes.map((n) => [n.x - 16, n.y - 16, n.x + 16, n.y + 30]);
    const hits = (b) => boxes.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
    // selected and hovered labels first, so they always win a collision
    const order = [...gEdges.children].filter((g) => g._label).sort((a, b) => rank(b._label) - rank(a._label));
    function rank(L) { return (L.sel ? 2 : 0) + (hoverEdge === L.id ? 2 : 0) + (L.first ? 1 : 0); }
    for (const g of order) {
      const L = g._label;
      const forced = L.sel || hoverEdge === L.id;
      if (many && !(forced || L.first)) continue;
      const w = (L.text.length * 6.4 + 8) * ts;
      const { x, y } = L.geo.mid;
      const box = [x - w / 2, y - 9 * ts, x + w / 2, y + 9 * ts];
      if (!forced && hits(box)) continue;
      boxes.push(box);
      const lg = s('g', { transform: `translate(${x},${y})`, style: 'pointer-events:none' });
      lg.append(s('rect', { x: -w / 2, y: -9 * ts, width: w, height: 17 * ts, rx: 3, fill: C.bg, 'fill-opacity': 0.92, stroke: L.col, 'stroke-opacity': L.sel ? 1 : 0.55 }),
        s('text', { class: 'elab', 'text-anchor': 'middle', y: 3.8 * ts, fill: L.col, style: `fill:${L.col}` }, L.text));
      gLabels.append(lg);
    }
  }

  function drawNode(n, P, sel) {
    const p = P[n.type] || {};
    const rl = role(P, n.type, n.opts);
    const isSel = sel?.kind === 'node' && sel.id === n.id;
    const g = s('g', { class: `node ${rl}${n.fixed ? ' fixed' : ''}${isSel ? ' sel' : ''}`, transform: `translate(${n.x},${n.y})`, 'data-id': n.id });
    const pop = p.kind === 'population';
    const r = nodeR(n);
    g.append(pop ? s('rect', { class: 'halo', x: -r - 4, y: -17, width: 2 * r + 8, height: 34, rx: 9 }) : s('circle', { class: 'halo', r: r + 4 }));
    if (ctx.isScoped?.(n.id)) g.append(pop ? s('rect', { class: 'scoped', x: -r - 7, y: -20, width: 2 * r + 14, height: 40, rx: 11 }) : s('circle', { class: 'scoped', r: r + 7.5 }));
    g.append(s('circle', { class: 'hit', r: r + 6 }));
    g.append(glyph(P, n.type, rl === 'input' ? 10 : pop ? 13 : R_CELL, n.opts));
    if (n.channels?.length && p.kind !== 'population') g.append(s('text', { x: 0, y: -r - 6, 'text-anchor': 'middle', class: 'elab', style: 'fill:#8d98a8' }, n.channels.map((c) => shortName(P[c])).join('+')));
    const label = n.label || tinyName(p, 20);
    g.append(s('text', { class: n.fixed ? 'lbl' : '', x: 0, y: r + (pop ? 8 : 14) * ts, 'text-anchor': 'middle', style: n.fixed ? null : 'fill:#8d98a8' }, label));
    if (n.fixed) g.append(lock(r * 0.72 + 3, -r * 0.72 - 3));
    const handle = s('circle', { class: 'handle', cx: r + 7, cy: 0, r: 4.5 });
    handle.addEventListener('pointerdown', (ev) => startWire(ev, n));
    g.append(handle);
    g.addEventListener('pointerdown', (ev) => startDrag(ev, n));
    return g;
  }

  // ---------- gestures ----------

  function startDrag(ev, n) {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    const p = svgPoint(svg, ev);
    drag = { id: n.id, start: p, orig: { x: n.x, y: n.y }, moved: false, node: n };
    svg.setPointerCapture(ev.pointerId);
  }

  function startWire(ev, n) {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    const line = s('path', { class: 'wire', d: `M${n.x},${n.y}` });
    gOver.append(line);
    wire = { from: n, line, target: null };
    svg.classList.add('wiring');
    svg.setPointerCapture(ev.pointerId);
  }

  svg.addEventListener('pointermove', (ev) => {
    const p = svgPoint(svg, ev);
    if (drag) {
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      drag.node.x = clampX(drag.orig.x + dx); drag.node.y = clampY(drag.orig.y + dy);
      render();
    } else if (wire) {
      const t = nodeAt(p, null);
      wire.target = t;
      const end = t ? { x: t.x, y: t.y } : p;
      wire.line.setAttribute('d', `M${wire.from.x},${wire.from.y} L${end.x},${end.y}`);
      for (const g of gNodes.children) g.classList.toggle('target', !!t && g.dataset.id === t.id);
    }
  });

  svg.addEventListener('pointerup', (ev) => {
    if (drag) {
      const d = drag; drag = null;
      if (d.moved) { const x = d.node.x, y = d.node.y; d.node.x = d.orig.x; d.node.y = d.orig.y; ctx.onMove(d.id, Math.round(x), Math.round(y)); }
      else ctx.onNodeClick(d.id);
    } else if (wire) {
      const w = wire; wire = null;
      svg.classList.remove('wiring');
      w.line.remove();
      for (const g of gNodes.children) g.classList.remove('target');
      if (w.target) ctx.onWire(w.from.id, w.target.id, { x: ev.clientX, y: ev.clientY });
    }
  });

  svg.addEventListener('pointerdown', (ev) => { if (ev.button === 0 && !drag && !wire) ctx.onBlank(); });

  // ---------- palette drop support ----------

  let ghost = null;
  function showGhost(type, client) {
    ghost?.remove(); ghost = null;
    if (!type || !client) return;
    const p = toCanvas(client);
    if (!p) return;
    ghost = s('g', { class: 'ghost', transform: `translate(${p.x},${p.y})` }, glyph(parts(), type, parts()[type]?.kind === 'population' ? 13 : R_CELL));
    gOver.append(ghost);
  }
  /** Client point -> canvas point, or null when outside the drawing area. */
  function toCanvas(client) {
    const r = svg.getBoundingClientRect();
    if (client.x < r.left || client.x > r.right || client.y < r.top || client.y > r.bottom) return null;
    const p = svgPoint(svg, { clientX: client.x, clientY: client.y });
    if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return null;
    return { x: clampX(p.x), y: clampY(p.y) };
  }
  /** Canvas point -> client point (for placing popovers). */
  function toClient(x, y) {
    const pt = svg.createSVGPoint(); pt.x = x; pt.y = y;
    const q = pt.matrixTransform(svg.getScreenCTM());
    return { x: q.x, y: q.y };
  }

  return { svg, render, toCanvas, toClient, showGhost };
}

const clampX = (x) => Math.max(24, Math.min(W - 24, x));
const clampY = (y) => Math.max(22, Math.min(H - 28, y));

function lock(x, y) {
  return s('g', { transform: `translate(${x},${y})`, class: 'lock' },
    s('path', { d: 'M-2.6,-1 v-2 a2.6,2.6 0 0 1 5.2,0 v2', fill: 'none', stroke: C.dim, 'stroke-width': 1.2 }),
    s('rect', { x: -3.6, y: -1, width: 7.2, height: 5.4, rx: 1, fill: C.dim }));
}

function edgeLabel(e, P) {
  const rp = P[e.receptor];
  let t = rp ? `${tinyName(rp, 12)}${rp.tau != null ? ' ' + tauText(rp) : ''}` : e.receptor;
  if (e.stp && e.stp !== 'none') t += ` ${e.stp}`;
  if (e.rule && e.rule !== 'none') t += ` ${tinyName(P[e.rule], 10) || e.rule}`;
  if (e.delay && e.delay > 1) t += ` +${e.delay}ms`;
  return t;
}

/** Quadratic curve from a to z, bowed to the left of travel so reciprocal edges separate. */
export function edgeGeometry(a, z, ra, rz) {
  if (a === z || (a.x === z.x && a.y === z.y)) {
    const x = a.x, y = a.y - ra;
    return { d: `M${x - 6},${y} C${x - 30},${y - 42} ${x + 30},${y - 42} ${x + 6},${y + 1}`, mid: { x, y: y - 32 } };
  }
  const dx = z.x - a.x, dy = z.y - a.y, L = Math.hypot(dx, dy);
  const nx = -dy / L, ny = dx / L;
  const bow = Math.min(46, 0.16 * L + 8);
  const c = { x: (a.x + z.x) / 2 + nx * bow, y: (a.y + z.y) / 2 + ny * bow };
  const u1 = unit(c.x - a.x, c.y - a.y), u2 = unit(c.x - z.x, c.y - z.y);
  const p1 = { x: a.x + u1.x * ra, y: a.y + u1.y * ra }, p2 = { x: z.x + u2.x * rz, y: z.y + u2.y * rz };
  const mid = { x: 0.25 * p1.x + 0.5 * c.x + 0.25 * p2.x, y: 0.25 * p1.y + 0.5 * c.y + 0.25 * p2.y };
  return { d: `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`, mid };
}
const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
