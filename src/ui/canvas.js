// The bench: the circuit drawing and its gestures.
// Builds live in a 760 x 360 model space, fitted into whatever box the host
// gives with separate x and y scales; glyphs, text and hit pads are drawn in
// screen pixels so circles stay round and labels readable.
//
// ctx: parts(), build(), selection(), isScoped?(id), finalWeights?(),
//      level? (object or function), canWire?(from, to) -> null | reason,
//      onNodeClick(id) (inspect), onEdgeClick(id), onBlank(), onMove(id, x, y),
//      onWire(fromId, toId, clientXY), onRefuse?(text), onTool?(tool), afterRender?(),
//      onGesture?() (a press or tool change begins), steadySources?() -> Set of ids lit steadily in playback
// Returns { svg, render, toCanvas, toClient, showGhost, cancel, setTool, getTool, paintAt, destroy }.
import { s, clear } from './dom.js';
import { C, glyph, role, roleColour, receptorColour, receptorRole, tinyName, shortName, nodeLabels } from './theme.js';
import { state } from './store.js';
import {
  W, H, clampX, clampY, modelBounds, contentBounds, polylineHits, fitTransform, toScreen, toModel, pickNode, lanes,
  terminalAngles, bodyReach, cubicEdge, loopEdge, boxesMeet, boxMeetsCircle, lastAtOrBefore,
} from './benchgeo.js';

export { W, H };

const LARGE = '(min-width: 1150px) and (min-height: 620px)';
const COLOURS = { exc: C.exc, inh: C.inh, mod: C.mod, input: C.input, mint: C.mint };
const CLICK_SLOP = 5;       // px of motion below which a press is a click
const SNAP = 12;            // px beyond a node's pad that still snaps a wire to it
const MIN_PAD = 24;         // px: hit pads are at least 48 px across
const rateScale = new WeakMap();

export function createCanvas(host, ctx) {
  const svg = s('svg', { class: 'canvas', role: 'group', 'aria-label': 'Circuit' });
  const defs = s('defs');
  const gEdges = s('g', { class: 'edges' }), gNodes = s('g', { class: 'nodes' });
  const gLabels = s('g', { class: 'labels' }), gOver = s('g', { class: 'over' });
  svg.append(defs, gEdges, gNodes, gLabels, gOver);
  host.append(svg);

  let tool = null;          // null until chosen: follows the level's default
  let view = null;          // the last layout (screen geometry, elements)
  let press = null;         // the pointer gesture in progress
  let armed = null;         // { from } after a click on a source
  let lastPointer = null;   // screen point of the last pointer move
  let hoverId = null, hoverEdge = null;
  let frozenFit = null;     // the transform held still during a drag
  let painted = { result: null, frame: null };
  let pending = 0, dead = false, markerKey = '';

  const parts = () => ctx.parts();
  // screen-space hit list for the current layout
  const hitNodes = () => [...(view?.nodes.values() || [])].map((N) => ({ id: N.n.id, x: N.x, y: N.y, body: N.body, pad: N.pad }));
  const level = () => (typeof ctx.level === 'function' ? ctx.level() : ctx.level) ?? state?.level ?? null;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function wiringLevel() {
    const lv = level();
    if (!lv) return true;
    const pal = lv.palette || {};
    return (pal.receptors || []).length > 0 && pal.max?.edges !== 0;
  }
  const getTool = () => tool ?? (wiringLevel() ? 'wire' : 'move');
  function setTool(t) {
    if (t !== 'wire' && t !== 'move') return;
    cancel();
    const changed = t !== getTool();
    tool = t;
    svg.classList.toggle('tool-move', t === 'move');
    svg.classList.toggle('tool-wire', t === 'wire');
    if (changed) { ctx.onGesture?.(); scheduleRender(); }   // the cue line follows the tool
  }
  svg.classList.add(`tool-${getTool()}`);

  // ---------- sizes ----------

  function metrics() {
    const cs = getComputedStyle(svg);
    const large = matchMedia(LARGE).matches;
    const num = (k, d) => parseFloat(cs.getPropertyValue(k)) || d;
    const circle = num('--circle', large ? 50 : 40);
    return { large, circle, name: Math.max(12, large ? num('--body', 16) : 13), tiny: Math.max(12, num('--tiny', 12)) };
  }

  let measurer = null;
  function textWidth(text, cls, size) {
    if (!measurer || !measurer.isConnected) { measurer = s('text', { class: 'measure', x: -9999, y: -9999 }); gOver.append(measurer); }
    measurer.setAttribute('class', `measure ${cls}`);
    measurer.textContent = text;
    let w = 0;
    try { w = measurer.getComputedTextLength(); } catch { w = 0; }
    return w || text.length * size * (cls.includes('tag') || cls.includes('tonic') ? 0.62 : 0.56);
  }

  // ---------- layout ----------

  /** Height of the key that sits over the foot of the drawing (Timescales, counts), when it shows. */
  function benchKeyHeight() {
    const key = host.closest?.('.drawing')?.querySelector('.bench-key');
    if (!key || getComputedStyle(key).display === 'none') return 0;
    return key.getBoundingClientRect().height + 6;
  }

  function layout(extra = null) {
    const b = ctx.build(), P = parts(), m = metrics();
    const box = { w: svg.clientWidth || host.clientWidth || 700, h: svg.clientHeight || host.clientHeight || 300 };
    const bounds = contentBounds(b.nodes);
    let R = m.circle / 2;
    // room around the circuit for names (below), tonic notes (above), the widest
    // name at either end, and the key along the foot of the bench where it shows
    const names0 = nodeLabels(b, P);
    const lh = m.name * 1.2, th = m.tiny * 1.25, keyH = benchKeyHeight();
    const span = Math.max(1, bounds.x1 - bounds.x0), xs = b.nodes.map((n) => n.x);
    const xMin = Math.min(...xs), xMax = Math.max(...xs);
    let halfL = 0, halfR = 0;
    for (const n of b.nodes) {
      const w = textWidth(names0.get(n.id) || n.id, 'name', m.name) / 2;
      if (n.x - xMin < span * 0.08) halfL = Math.max(halfL, w);
      if (xMax - n.x < span * 0.08) halfR = Math.max(halfR, w);
    }
    const pads = (r) => ({ l: Math.max(r + 18, halfL + 8), r: Math.max(r + 18, halfR + 8), t: r + 10 + th + (extra?.t || 0), b: r + 8 + lh + keyH + (extra?.b || 0) });
    let f = frozenFit || fitTransform(box, bounds, pads(R));
    // where cells sit close together on this screen, draw them a little smaller
    if (!frozenFit) {
      let dmin = Infinity;
      const pts = b.nodes.map((n) => toScreen(f, n));
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) dmin = Math.min(dmin, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
      const r2 = Math.max(13, Math.min(R, dmin * 0.4));
      if (r2 < R) { R = r2; f = fitTransform(box, bounds, pads(R)); }
    } else R = view?.R ?? R;
    const names = nodeLabels(b, P);
    const nodes = new Map();
    for (const n of b.nodes) {
      const p = P[n.type] || {};
      const pop = p.kind === 'population';
      const rl = role(P, n.type, n.opts);
      const at = toScreen(f, n);
      const shape = pop ? { hw: R * 1.06, hh: R * 0.66, r: R } : { r: R };
      const reach = pop ? Math.hypot(shape.hw, shape.hh) * 0.82 : R;
      nodes.set(n.id, { n, p, pop, rl, x: at.x, y: at.y, shape, body: pop ? shape.hw * 0.9 : R, pad: Math.max(MIN_PAD, reach + 6), name: names.get(n.id) || n.id });
    }
    return { b, P, m, box, f, R, nodes, names };
  }

  function edgeLayout(L) {
    const { b, P, R } = L;
    const ln = lanes(b.edges.filter((e) => L.nodes.has(e.from) && L.nodes.has(e.to)));
    const ends = new Map(); // node id -> [{ key, angle, dir, id }]
    const push = (id, end) => { if (!ends.has(id)) ends.set(id, []); ends.get(id).push(end); };
    const specs = [];
    for (const e of b.edges) {
      const A = L.nodes.get(e.from), Z = L.nodes.get(e.to);
      if (!A || !Z) continue;
      const lane = ln.get(e.id) ?? 0;
      const spec = { e, A, Z, lane, self: e.from === e.to };
      if (spec.self) {
        const spreadA = 0.5 + 0.12 * lane;
        push(A.n.id, { key: `${e.id}:o`, angle: -Math.PI / 2 + spreadA, dir: 0, id: e.id });
        push(A.n.id, { key: `${e.id}:i`, angle: -Math.PI / 2 - spreadA, dir: 1, id: e.id });
      } else {
        const dx = Z.x - A.x, dy = Z.y - A.y, l = Math.hypot(dx, dy) || 1;
        const u = { x: dx / l, y: dy / l };
        const c = String(e.from) < String(e.to) ? u : { x: -u.x, y: -u.y };
        const nrm = { x: -c.y, y: c.x }, k = 0.35 * lane;
        push(A.n.id, { key: `${e.id}:o`, angle: Math.atan2(u.y + nrm.y * k, u.x + nrm.x * k), dir: 0, id: e.id });
        push(Z.n.id, { key: `${e.id}:i`, angle: Math.atan2(-u.y + nrm.y * k, -u.x + nrm.x * k), dir: 1, id: e.id });
      }
      specs.push(spec);
    }
    // terminals far enough apart that neighbouring arrowheads do not touch
    const gap = Math.max(0.3, Math.min(0.56, 20 / (R + 4)));
    const angles = new Map();
    for (const list of ends.values()) for (const [k, a] of terminalAngles(list, gap)) angles.set(k, a);
    const weights = ctx.finalWeights?.() || {};
    const base = L.m.large ? 2.3 : 1.8;
    return specs.map((sp) => {
      const { e, A, Z, lane } = sp;
      const rp = P[e.receptor];
      const rr = rp ? receptorRole(rp) : A.rl === 'inh' ? 'inh' : A.rl === 'mod' ? 'mod' : 'exc';
      const col = rp ? receptorColour(rp) : roleColour(A.rl);
      const key = col === C.inh ? 'inh' : col === C.mod ? 'mod' : col === C.input ? 'input' : 'exc';
      const end = rr === 'mod' ? 'dia' : rr === 'inh' ? 'bar' : rr === 'exc' ? 'arr' : 'dot';
      const aa = angles.get(`${e.id}:o`), az = angles.get(`${e.id}:i`);
      const ra = bodyReach(A.shape, aa) + 2;
      const rz = bodyReach(Z.shape, az) + (end === 'bar' ? 4 : 2.5);
      const geo = sp.self ? loopEdge(A, aa, az, ra, rz, 28 + 18 * lane + R * 1.8) : cubicEdge(A, Z, aa, az, ra, rz, lane, 12);
      const wScale = Math.max(0.35, Math.min(2.6, weights[e.id] ?? 1));
      const width = base * (0.75 + 0.2 * (e.strength ?? 1)) * wScale;
      const samples = [];
      for (let i = 0; i <= 40; i++) samples.push(geo.at(i / 40));
      return { e, A, Z, rp, col, key, end, geo, width, samples, tag: edgeTag(e, P) };
    });
  }

  // ---------- drawing ----------

  function ensureMarkers(R) {
    const k = Math.max(1, Math.min(1.5, R / 20));
    const mk = k.toFixed(2);
    if (mk === markerKey) return;
    markerKey = mk;
    clear(defs);
    for (const [name, col] of Object.entries(COLOURS)) {
      const at = (id, w, hgt, vb, refX, refY, ...kids) => defs.append(s('marker', { id: `${id}-${name}`, markerWidth: w * k, markerHeight: hgt * k, viewBox: vb, refX, refY, orient: 'auto', markerUnits: 'userSpaceOnUse' }, ...kids));
      at('arr', 10, 10, '0 0 10 10', 9.5, 5, s('path', { d: 'M0,1 L10,5 L0,9 z', fill: col }));
      at('bar', 4, 14, '0 0 4 14', 2, 7, s('rect', { x: 0.4, y: 0, width: 3.2, height: 14, rx: 1, fill: col }));
      at('dia', 12, 10, '0 0 12 10', 11.5, 5, s('path', { d: 'M0,5 L6,0.5 L12,5 L6,9.5 z', fill: col }));
      at('dot', 8, 8, '0 0 8 8', 7.5, 4, s('circle', { cx: 4, cy: 4, r: 3.5, fill: col }));
    }
  }

  function render() {
    if (dead) return;
    pending = 0;
    const focusId = svg.contains(document.activeElement) ? document.activeElement.closest?.('g.node')?.dataset.id : null;
    clear(gEdges); clear(gNodes); clear(gLabels); clear(gOver); measurer = null;
    let L = layout();
    let edges = edgeLayout(L);
    // wires that bow out past the top or bottom (a short, wide box): fit again with room for them
    if (!frozenFit && edges.length) {
      let y0 = Infinity, y1 = -Infinity;
      for (const E of edges) for (const q of E.samples) { if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
      const over = { t: Math.max(0, 6 - y0), b: Math.max(0, y1 - (L.box.h - 6 - benchKeyHeight())) };
      if (over.t > 1 || over.b > 1) { L = layout(over); edges = edgeLayout(L); }
    }
    ensureMarkers(L.R);
    const sel = ctx.selection?.();
    const lights = new Map();
    for (const E of edges) {
      const isSel = sel?.kind === 'edge' && sel.id === E.e.id;
      const learns = E.e.rule && E.e.rule !== 'none';
      const g = s('g', { class: `edge ${E.key}${isSel ? ' sel' : ''}`, 'data-id': E.e.id });
      const glow = s('path', { class: 'glow', d: E.geo.d, stroke: E.col, 'stroke-width': E.width + 5, opacity: 0 });
      const vis = s('path', { class: 'vis', d: E.geo.d, stroke: E.col, 'stroke-width': E.width.toFixed(2), 'marker-end': `url(#${E.end}-${E.key})`, 'stroke-dasharray': learns ? '7 4' : null });
      g.append(s('path', { class: 'hitline', d: E.geo.d }), glow, vis);
      g.addEventListener('pointerenter', () => { hoverEdge = E.e.id; drawFocusTag(); });
      g.addEventListener('pointerleave', () => { if (hoverEdge === E.e.id) { hoverEdge = null; drawFocusTag(); } });
      E.el = g; E.glow = glow; E.vis = vis;
      gEdges.append(g);
      if (!lights.has(E.e.from)) lights.set(E.e.from, { outs: [] });
      lights.get(E.e.from).outs.push(E);
    }
    for (const N of L.nodes.values()) {
      const el = drawNode(N, L, sel);
      gNodes.append(el);
      const li = lights.get(N.n.id) || { outs: [] };
      lights.set(N.n.id, Object.assign(li, { N, el, halo: el.querySelector('.light'), pulse: el.querySelector('.pulse'), minis: N.minis || null }));
    }
    view = { ...L, edges, lights, names: [], tags: [], hitNodes };
    placeLabels(view, sel);
    drawCue(view);
    if (armed && !L.nodes.has(armed.from)) armed = null;
    markTargets();
    if (hoverId) gNodes.querySelector(`g.node[data-id="${cssEsc(hoverId)}"]`)?.classList.add('hover');
    if (armed && lastPointer) drawLead(armed.from, lastPointer);
    drawFocusTag();
    applyPaint(true);
    if (focusId) gNodes.querySelector(`g.node[data-id="${cssEsc(focusId)}"]`)?.focus({ preventScroll: true });
    ctx.afterRender?.();
  }
  const scheduleRender = () => { if (!pending) pending = requestAnimationFrame(render); };

  function drawNode(N, L, sel) {
    const { n, p, pop, rl, shape } = N;
    const R = L.R;
    const isSel = sel?.kind === 'node' && sel.id === n.id;
    const col = roleColour(rl);
    const g = s('g', {
      class: `node ${rl}${n.fixed ? ' fixed' : ''}${isSel ? ' sel' : ''}${ctx.isScoped?.(n.id) ? ' scoped' : ''}`,
      transform: `translate(${N.x.toFixed(1)},${N.y.toFixed(1)})`, 'data-id': n.id,
      tabindex: 0, role: 'button', 'aria-label': `${N.name}${n.fixed ? ', supplied' : ''}`,
    });
    const box = (pad, cls, extra = {}) => s('rect', { class: cls, x: -shape.hw - pad, y: -shape.hh - pad, width: 2 * (shape.hw + pad), height: 2 * (shape.hh + pad), rx: 9 + pad, ...extra });
    g.append(pop ? box(R * 0.32, 'light', { fill: col, opacity: 0 }) : s('circle', { class: 'light', r: R * 1.45, fill: col, opacity: 0 }));
    g.append(pop ? box(4, 'pulse', { stroke: col, opacity: 0 }) : s('circle', { class: 'pulse', r: R + 4, stroke: col, opacity: 0 }));
    g.append(pop ? box(4, 'ring') : s('circle', { class: 'ring', r: R + 4 }));
    if (pop) {
      const gl = glyph(parts(), n.type, R * 0.62, n.opts);
      gl.firstChild?.setAttribute('class', 'body');
      N.minis = [...gl.children].slice(1);
      g.append(gl);
    } else {
      g.append(s('circle', { class: 'body', r: R, stroke: col }), s('circle', { class: 'tint', r: R, fill: col }));
      g.append(glyph(parts(), n.type, R * (rl === 'input' ? 0.66 : 0.55), n.opts));
    }
    g.append(s('circle', { class: 'hit', r: N.pad }));
    return g;
  }

  // Name labels first (with any tonic rate or channel note above), then edge tags.
  function placeLabels(V, sel) {
    const { box, m } = V;
    const lh = m.name * 1.2, th = m.tiny * 1.25;
    const placed = [];
    const nodeList = [...V.nodes.values()];
    const keyH = benchKeyHeight();
    const inBox = (b) => b[0] >= 4 && b[1] >= 6 && b[2] <= box.w - 4 && b[3] <= box.h - 4 - keyH;
    const hitsNode = (b, except) => nodeList.some((N) => (N.pop
      ? boxesMeet(b, [N.x - N.shape.hw, N.y - N.shape.hh, N.x + N.shape.hw, N.y + N.shape.hh], 4)
      : boxMeetsCircle(b, N, N.shape.r, except === N.n.id ? 3 : 4)));
    const edgeHits = (b, skip) => {
      let k = 0;
      for (const E of V.edges) if (E !== skip) k += polylineHits(E.samples, b, 3);
      return k;
    };
    function best(cands, skip) {
      let top = null;
      cands.forEach((c, i) => {
        const hard = (inBox(c.box) ? 0 : 1000) + (hitsNode(c.box, c.own) ? 500 : 0) + (placed.some((q) => boxesMeet(c.box, q, 3)) ? 300 : 0);
        // crossing a wire costs more than falling back a few places in the list
        const cost = hard + 25 * edgeHits(c.box, skip) + i * (c.step ?? 1);
        if (!top || cost < top.cost) top = { ...c, cost };
      });
      return top;
    }
    for (const N of nodeList) {
      const { n, p } = N;
      const tonicHz = N.pop ? n.opts?.base ?? p.params?.base : null;
      const extra = tonicHz > 0 ? `tonic ${fmtHz(tonicHz)} Hz` : !N.pop && n.channels?.length ? `+ ${n.channels.map((c) => shortName(V.P[c])).join(', ')}` : null;
      const wName = textWidth(N.name, 'name', m.name), wExtra = extra ? textWidth(extra, 'tonic', m.tiny) : 0;
      const w = Math.max(wName, wExtra), hgt = lh + (extra ? th : 0);
      const rx = N.pop ? N.shape.hw : N.shape.r, ry = N.pop ? N.shape.hh : N.shape.r;
      const at = (x0, y0) => ({ box: [x0, y0, x0 + w, y0 + hgt], own: n.id });
      const cands = [
        at(N.x - w / 2, N.y + ry + 4),                    // below
        at(N.x - w / 2, N.y - ry - 4 - hgt),              // above
        at(N.x - rx * 0.55 - w, N.y - ry - hgt),          // above left
        at(N.x + rx * 0.55, N.y - ry - hgt),              // above right
        at(N.x - rx - 8 - w, N.y - hgt / 2 + (extra ? th / 2 : 0) - 1), // left
        at(N.x + rx + 8, N.y - hgt / 2 + (extra ? th / 2 : 0) - 1),     // right
        at(N.x - rx - 6 - w, N.y - hgt - 4),              // on the incoming straight, left
        at(N.x + rx + 6, N.y - hgt - 4),                  // on the outgoing straight, right
        at(N.x - rx - 6 - w, N.y + 4),                    // under the straight, left
        at(N.x + rx + 6, N.y + 4),                        // under the straight, right
        at(N.x - rx * 0.55 - w, N.y + ry),                // below left
        at(N.x + rx * 0.55, N.y + ry),                    // below right
      ];
      const c = best(cands);
      placed.push(c.box);
      const [x0, y0] = c.box;
      const cx = x0 + w / 2;
      if (extra) gLabels.append(s('text', { class: 'tonic', x: cx, y: y0 + th * 0.8, 'text-anchor': 'middle' }, tonicHz > 0 ? s('title', null, `Fires at ${fmtHz(tonicHz)} Hz on its own, with no input`) : null, extra));
      gLabels.append(s('text', { class: `name${n.fixed ? ' fixed' : ''}`, 'data-id': n.id, x: cx, y: y0 + (extra ? th : 0) + lh * 0.8, 'text-anchor': 'middle' }, N.name));
      V.names.push({ id: n.id, box: [x0 - 3, y0 + (extra ? th : 0) - 2, x0 + w + 3, y0 + hgt + 2] });
    }
    // edge tags: on small screens only for a lone synapse or the selected one;
    // on larger ones also one clear example per receptor/strength group
    const lone = V.edges.length === 1;
    const groups = new Set();
    const order = [...V.edges].sort((a, b) => (isSelEdge(b, sel) ? 1 : 0) - (isSelEdge(a, sel) ? 1 : 0));
    for (const E of order) {
      const forced = isSelEdge(E, sel) || lone;
      const group = `${E.e.receptor}|${E.e.strength}|${E.tag}`;
      if (!forced && (!m.large || groups.has(group))) continue;
      const c = tagSpot(E, m, best);
      if (!c || (!forced && c.cost >= 300)) continue;
      if (!forced && c.cost > 40) continue;
      groups.add(group);
      placed.push(c.box);
      gLabels.append(tagEl(E, c));
      V.tags.push({ id: E.e.id, box: c.box });
    }
  }
  const isSelEdge = (E, sel) => sel?.kind === 'edge' && sel.id === E.e.id;

  function tagSpot(E, m, best) {
    const w = textWidth(E.tag, 'tag', m.tiny) + 6, hgt = m.tiny * 1.3;
    const cands = [];
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
      const q = E.geo.at(t), tg = E.geo.tangent(t);
      for (const side of [-1, 1]) {
        const off = (Math.abs(tg.x) * hgt / 2 + Math.abs(tg.y) * w / 2) + 4;
        const cx = q.x - tg.y * off * side, cy = q.y + tg.x * off * side;
        cands.push({ box: [cx - w / 2, cy - hgt / 2, cx + w / 2, cy + hgt / 2], step: 2 });
      }
    }
    return best(cands, E);
  }
  function tagEl(E, c) {
    const [x0, y0, x1, y1] = c.box;
    return s('text', { class: 'tag', x: (x0 + x1) / 2, y: (y0 + y1) / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', style: { fill: E.col } }, E.tag);
  }

  // the hovered edge's tag, drawn over everything without re-placing the rest
  function drawFocusTag() {
    gOver.querySelector('.focus-tag')?.remove();
    for (const el of gEdges.querySelectorAll('.edge.hover')) el.classList.remove('hover');
    if (!view || !hoverEdge || press) return;
    const E = view.edges.find((x) => x.e.id === hoverEdge);
    if (!E) return;
    E.el.classList.add('hover');
    if (view.tags.some((t) => t.id === hoverEdge)) return;
    const blocked = [...view.names.map((q) => q.box), ...view.tags.map((q) => q.box)];
    const c = tagSpot(E, view.m, (cands) => {
      let top = null;
      cands.forEach((k, i) => { const cost = (blocked.some((q) => boxesMeet(k.box, q, 2)) ? 100 : 0) + i; if (!top || cost < top.cost) top = { ...k, cost }; });
      return top;
    });
    const el = tagEl(E, c); el.classList.add('focus-tag');
    gOver.append(el);
  }

  /** The cue line for the tool in hand and the cells on the bench, shortest last; [] for none. */
  function cueTexts(V) {
    if (getTool() === 'move') return ['Drag a cell to move it. Click one to see its settings.', 'Drag a cell to move it.'];
    const all = [...V.nodes.values()];
    const targets = all.filter((N) => N.rl !== 'input');
    // nothing to wire yet: two cells are needed, and one of them must be able to receive
    if (all.length < 2 || !targets.length) {
      const pal = level()?.palette || {};
      const canAdd = (pal.cells || []).length > 0 && pal.max?.cells !== 0;
      return canAdd ? ['Add a cell with the + button, then connect the two.', 'Add a cell, then connect them.'] : [];
    }
    const inputs = all.filter((N) => N.rl === 'input');
    if (all.length === 2 && inputs.length === 1 && targets.length === 1) {
      const a = inputs[0].name, b = targets[0].name;
      return [`Connect ${a} to ${b}: click ${a}, then ${b}. You can also drag.`, `Connect ${a} to ${b}: click ${a}, then ${b}.`];
    }
    return ['Click a cell, then another, to connect them. You can also drag.', 'Click a cell, then another, to connect them.'];
  }

  // one line in the free space until the first synapse is made
  function drawCue(V) {
    if (!wiringLevel()) return;
    const lv = level();
    const startIds = new Set((lv?.start?.edges || []).map((e) => e.id));
    if (V.b.edges.some((e) => !startIds.has(e.id))) return;
    const size = V.m.large ? V.m.name : 13;
    const texts = cueTexts(V);
    const text = texts.find((x) => textWidth(x, 'cue', size) <= V.box.w - 16);
    if (!text) return;
    const w = textWidth(text, 'cue', size);
    const busy = [...[...V.nodes.values()].map((N) => [N.y - N.pad, N.y + N.pad]), ...V.names.map((q) => [q.box[1], q.box[3]])].sort((a, b) => a[0] - b[0]);
    // widest empty horizontal band
    let bestY = null, bestH = 0, y = 0;
    for (const [a, b] of [...busy, [V.box.h, V.box.h]]) { if (a - y > bestH) { bestH = a - y; bestY = (a + y) / 2; } y = Math.max(y, b); }
    if (bestY == null || bestH < size * 1.6 || w > V.box.w - 16) return;
    gOver.append(s('text', { class: 'cue', x: V.box.w / 2, y: bestY, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, text));
  }

  // ---------- wiring state ----------

  function markTargets() {
    for (const el of gNodes.children) el.classList.remove('source', 'legal', 'illegal', 'snap');
    if (!armed && !(press?.mode === 'wire' && press.moved)) return;
    const from = armed?.from ?? press.id;
    for (const el of gNodes.children) {
      const id = el.dataset.id;
      if (id === from) { el.classList.add('source'); continue; }
      el.classList.add(ctx.canWire?.(from, id) ? 'illegal' : 'legal');
    }
  }

  function snapTarget(p, from, allowSelf) {
    const list = view.hitNodes();
    const legal = (id) => (id !== from || allowSelf) && !ctx.canWire?.(from, id);
    return pickNode(p, list, SNAP, legal) ?? pickNode(p, list, 0, (id) => id !== from || allowSelf);
  }

  function drawLead(from, p) {
    let lead = gOver.querySelector('.lead');
    const A = view?.nodes.get(from);
    if (!A) { lead?.remove(); return; }
    if (!lead) { lead = s('path', { class: 'lead', 'marker-end': 'url(#arr-mint)' }); gOver.append(lead); }
    const t = snapTarget(p, from, press?.left);
    for (const el of gNodes.children) el.classList.toggle('snap', el.dataset.id === t && t !== from);
    let end = p;
    if (t && t !== from) {
      const Z = view.nodes.get(t);
      const a = Math.atan2(A.y - Z.y, A.x - Z.x);
      const r = bodyReach(Z.shape, a) + 4;
      end = { x: Z.x + Math.cos(a) * r, y: Z.y + Math.sin(a) * r };
    }
    const a0 = Math.atan2(end.y - A.y, end.x - A.x);
    const r0 = bodyReach(A.shape, a0) + 3;
    const start = { x: A.x + Math.cos(a0) * r0, y: A.y + Math.sin(a0) * r0 };
    if (Math.hypot(end.x - A.x, end.y - A.y) <= r0 + 2) { lead.setAttribute('d', ''); return; }
    lead.setAttribute('d', `M${start.x.toFixed(1)},${start.y.toFixed(1)} L${end.x.toFixed(1)},${end.y.toFixed(1)}`);
  }
  function clearLead() {
    gOver.querySelector('.lead')?.remove();
    for (const el of gNodes.children) el.classList.remove('snap');
  }

  function arm(id) { armed = { from: id }; markTargets(); if (lastPointer) drawLead(id, lastPointer); }
  function disarm() { armed = null; clearLead(); markTargets(); }

  function complete(from, to) {
    disarm();
    const why = ctx.canWire?.(from, to);
    if (why) { ctx.onRefuse?.(why); return; }
    const N = view.nodes.get(to);
    const r = svg.getBoundingClientRect();
    ctx.onWire(from, to, { x: r.left + N.x, y: r.top + N.y });
  }
  function clickWire(id) {
    if (!armed) arm(id);
    else if (armed.from === id) disarm();
    else complete(armed.from, id);
  }

  // ---------- pointer ----------

  const local = (ev) => { const r = svg.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  const inside = (p, b) => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3];

  function hitAt(p) {
    if (!view) return null;
    const list = view.hitNodes();
    const body = pickNode(p, list.map((q) => ({ ...q, pad: 0 })));
    if (body) return { kind: 'node', id: body };
    const nm = view.names.find((q) => inside(p, q.box));
    if (nm) return { kind: 'name', id: nm.id };
    const pad = pickNode(p, list);
    return pad ? { kind: 'node', id: pad } : null;
  }

  svg.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !view || press) return;
    ctx.onGesture?.();          // a new gesture clears an old refusal
    const p = local(ev);
    const hit = hitAt(p);
    const edgeEl = !hit ? ev.target.closest?.('g.edge') : null;
    press = { pointerId: ev.pointerId, start: p, moved: false, left: false, kind: hit?.kind ?? (edgeEl ? 'edge' : 'blank'), id: hit?.id ?? edgeEl?.dataset.id ?? null };
    if (press.kind === 'node') press.mode = getTool() === 'move' || ev.shiftKey ? 'move' : 'wire';
    if (press.kind === 'name') press.mode = 'move';
    if (press.mode === 'move') {
      const n = ctx.build().nodes.find((q) => q.id === press.id);
      const N = view.nodes.get(press.id);
      press.node = n; press.orig = { x: n.x, y: n.y }; press.screen = { x: N.x, y: N.y };
    }
    try { svg.setPointerCapture(ev.pointerId); } catch { /* already released */ }
  });

  svg.addEventListener('pointermove', (ev) => {
    const p = local(ev);
    lastPointer = p;
    if (press && press.pointerId === ev.pointerId) {
      if (!press.moved && Math.hypot(p.x - press.start.x, p.y - press.start.y) < CLICK_SLOP) return;
      if (!press.moved) { press.moved = true; hoverEdge = null; drawFocusTag(); }
      if (press.mode === 'move') {
        frozenFit = view.f;
        svg.classList.add('dragging');
        const q = toModel(frozenFit, { x: press.screen.x + p.x - press.start.x, y: press.screen.y + p.y - press.start.y });
        press.node.x = clampX(q.x); press.node.y = clampY(q.y);
        scheduleRender();
      } else if (press.mode === 'wire') {
        const A = view.nodes.get(press.id);
        if (A && Math.hypot(p.x - A.x, p.y - A.y) > A.pad) press.left = true;
        if (!armed || armed.from !== press.id) { armed = null; markTargets(); }
        markTargets();
        drawLead(press.id, p);
      }
      return;
    }
    if (armed) drawLead(armed.from, p);
    const hit = hitAt(p);
    const id = hit?.id ?? null;
    if (id !== hoverId) {
      gNodes.querySelector('g.node.hover')?.classList.remove('hover');
      hoverId = id;
      if (id) gNodes.querySelector(`g.node[data-id="${cssEsc(id)}"]`)?.classList.add('hover');
    }
    svg.style.cursor = hit?.kind === 'name' ? 'move' : hit ? (getTool() === 'move' ? 'move' : 'pointer') : armed ? 'crosshair' : '';
  });

  svg.addEventListener('pointerleave', () => {
    if (press) return;
    gNodes.querySelector('g.node.hover')?.classList.remove('hover');
    hoverId = null;
  });

  svg.addEventListener('pointerup', (ev) => {
    const pr = press;
    if (!pr || pr.pointerId !== ev.pointerId) return;
    press = null;
    svg.classList.remove('dragging');
    const p = local(ev);
    if (pr.mode === 'move' && pr.moved) {
      const x = Math.round(pr.node.x), y = Math.round(pr.node.y);
      pr.node.x = pr.orig.x; pr.node.y = pr.orig.y;
      frozenFit = null;
      if (x !== pr.orig.x || y !== pr.orig.y) ctx.onMove(pr.id, x, y); else render();
      return;
    }
    if (pr.kind === 'name' || (pr.kind === 'node' && pr.mode === 'move')) {
      if (armed && armed.from !== pr.id && pr.kind === 'name') { complete(armed.from, pr.id); return; }
      disarm();
      ctx.onNodeClick(pr.id);
      return;
    }
    if (pr.kind === 'node') {
      if (!pr.moved) { clickWire(pr.id); return; }
      const t = snapTarget(p, pr.id, pr.left);
      if (t && (t !== pr.id || pr.left)) complete(pr.id, t); else disarm();
      return;
    }
    if (pr.moved) return;
    // with a wire armed, a click lands where the lead showed it would: the same snap a drag release uses
    if (armed) {
      const t = snapTarget(p, armed.from, false);
      if (t && t !== armed.from) { complete(armed.from, t); return; }
    }
    if (pr.kind === 'edge') { disarm(); ctx.onEdgeClick(pr.id); return; }
    if (armed) { disarm(); return; }
    ctx.onBlank?.();
  });

  // an interrupted gesture leaves nothing behind: a dragged cell goes back, a lead disappears
  function cancel() {
    const pr = press;
    press = null;
    svg.classList.remove('dragging');
    frozenFit = null;
    if (pr?.mode === 'move' && pr.moved) { pr.node.x = pr.orig.x; pr.node.y = pr.orig.y; scheduleRender(); }
    disarm();
  }
  svg.addEventListener('pointercancel', cancel);
  svg.addEventListener('lostpointercapture', () => { if (press) cancel(); });

  // ---------- keyboard ----------

  function onKey(e) {
    if (dead) return;
    if (!svg.isConnected) return;
    if (document.querySelector('.modal-back')) return;
    if (e.key === 'Escape') {
      if (press || armed) { cancel(); e.stopPropagation(); e.preventDefault(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const ae = document.activeElement;
    if (ae && (/^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable)) return;
    const focused = svg.contains(ae) ? ae.closest?.('g.node')?.dataset.id ?? null : null;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if ((k === 'w' || k === 'm') && !e.shiftKey) {
      const t = k === 'w' ? 'wire' : 'move';
      e.preventDefault();
      if (getTool() !== t) { setTool(t); ctx.onTool?.(t); }
      return;
    }
    if (k === 'i' && !e.shiftKey) {
      const id = focused ?? hoverId ?? armed?.from;
      if (id) { e.preventDefault(); disarm(); ctx.onNodeClick(id); }
      return;
    }
    if (!focused) return;
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      ctx.onGesture?.();
      if (getTool() === 'wire') clickWire(focused); else ctx.onNodeClick(focused);
      return;
    }
    if (k.startsWith('Arrow') && getTool() === 'move') {
      const n = ctx.build().nodes.find((q) => q.id === focused);
      if (!n) return;
      e.preventDefault();
      const step = e.shiftKey ? 40 : 10;
      const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
      ctx.onMove(focused, Math.round(clampX(n.x + dx)), Math.round(clampY(n.y + dy)));
    }
  }
  window.addEventListener('keydown', onKey, true);

  // ---------- resize ----------

  const ro = new ResizeObserver(() => { if (!press) scheduleRender(); });
  ro.observe(svg);
  document.fonts?.ready?.then(() => { if (!dead) scheduleRender(); });

  // ---------- playback lighting ----------

  /**
   * Light the circuit for playback time frame.t: a fading ring and a brighter
   * outgoing path after each spike (recomputed from the last spike at or before
   * t, so scrubbing backwards works), or a steady fill tied to the rate for the
   * rate engine. frame null clears. Only attributes change: cheap per frame.
   */
  function paintAt(result, frame) {
    painted = { result: result || null, frame: frame || null };
    applyPaint(false);
  }

  function applyPaint(fresh) {
    if (!view) return;
    const { result, frame } = painted;
    const on = !!(result && frame && Number.isFinite(frame.t));
    svg.classList.toggle('playing', on);
    const t = on ? frame.t : 0;
    const span = on ? Math.max(1, (frame.hi ?? result.duration ?? 400) - (frame.lo ?? 0)) : 400;
    const wall = Math.max(3.6, Math.min(8, span / 50));
    const tail = Math.max(1, (0.12 * span) / wall);
    const rateMode = on && result.engine === 'rate';
    const scale = rateMode ? maxRate(result) : 1;
    let idx = -1;
    if (rateMode && result.t) {
      const si = frame.sampleIndex;
      idx = Number.isInteger(si) && result.t[si] <= t && (si + 1 >= result.t.length || result.t[si + 1] > t) ? si : lastAtOrBefore(result.t, t);
    }
    const still = reduced();
    // independent drive: each wire carries its own train, which the result does not keep
    // apart, so the source and its wires glow steadily instead of flashing together
    const steady = on && !rateMode ? ctx.steadySources?.() : null;
    for (const [id, li] of view.lights) {
      if (!li.el) continue;
      if (steady?.has(id)) {
        setAttr(li.halo, 'opacity', 0.16, fresh);
        if (li.pulse) { setAttr(li.pulse, 'opacity', 0, fresh); if (li.pulse.tagName === 'circle') setAttr(li.pulse, 'r', view.R + 4, fresh); }
        for (const E of li.outs) { setAttr(E.glow, 'opacity', 0.14, fresh); setAttr(E.vis, 'stroke-opacity', 0.8, fresh); }
        continue;
      }
      let hot = 0, unitLevels = null;
      if (on) {
        const r = result.nodes?.[id];
        if (rateMode) {
          if (r?.rate && idx >= 0) hot = Math.max(0, Math.min(1, r.rate[idx] / scale));
          if (r?.units && li.minis?.length && idx >= 0) {
            const k = li.minis.length, n = r.units.length;
            unitLevels = li.minis.map((_, j) => {
              const lo = Math.floor((j * n) / k), hi = Math.max(lo + 1, Math.floor(((j + 1) * n) / k));
              let sum = 0; for (let u = lo; u < hi; u++) sum += r.units[u][idx] || 0;
              return Math.max(0, Math.min(1, sum / (hi - lo) / scale));
            });
          }
        } else if (r?.spikes?.length) {
          const k = lastAtOrBefore(r.spikes, t);
          if (k >= 0) hot = Math.max(0, 1 - (t - r.spikes[k]) / tail);
        }
      }
      setAttr(li.halo, 'opacity', on ? (rateMode ? 0.42 * hot : 0.3 * hot) : 0, fresh);
      if (li.pulse) {
        setAttr(li.pulse, 'opacity', on && !rateMode ? hot : 0, fresh);
        if (!still && li.pulse.tagName === 'circle') setAttr(li.pulse, 'r', view.R + 3 + 6 * (1 - hot), fresh);
      }
      if (li.minis) li.minis.forEach((el, j) => setAttr(el, 'fill-opacity', unitLevels ? 0.35 + 0.65 * unitLevels[j] : 1, fresh));
      for (const E of li.outs) {
        setAttr(E.glow, 'opacity', on ? (rateMode ? 0.28 : 0.4) * hot : 0, fresh);
        setAttr(E.vis, 'stroke-opacity', on ? 0.62 + 0.38 * hot : 0.88, fresh);
      }
    }
  }
  const lastVal = new WeakMap();
  function setAttr(el, k, v, fresh) {
    if (!el) return;
    const str = typeof v === 'number' ? v.toFixed(3) : String(v);
    let m = lastVal.get(el);
    if (!m) { m = {}; lastVal.set(el, m); }
    if (!fresh && m[k] === str) return;
    m[k] = str;
    el.setAttribute(k, str);
  }

  // ---------- palette drop support ----------

  let ghost = null;
  function showGhost(type, client) {
    ghost?.remove(); ghost = null;
    if (!type || !client) return;
    const p = toCanvas(client);
    if (!p || !view) return;
    const q = toScreen(view.f, p);
    const pop = parts()[type]?.kind === 'population';
    ghost = s('g', { class: 'ghost', transform: `translate(${q.x},${q.y})` }, glyph(parts(), type, view.R * (pop ? 0.62 : 0.55)));
    gOver.append(ghost);
  }
  /** Client point -> model point, or null when outside the drawing area. */
  function toCanvas(client) {
    const r = svg.getBoundingClientRect();
    if (client.x < r.left || client.x > r.right || client.y < r.top || client.y > r.bottom) return null;
    if (!view) render();
    const p = toModel(view.f, { x: client.x - r.left, y: client.y - r.top });
    if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return null;
    return { x: clampX(p.x), y: clampY(p.y) };
  }
  /** Model point -> client point. */
  function toClient(x, y) {
    if (!view) render();
    const r = svg.getBoundingClientRect();
    const q = toScreen(view.f, { x, y });
    return { x: r.left + q.x, y: r.top + q.y };
  }

  function destroy() {
    dead = true;
    cancelAnimationFrame(pending);
    window.removeEventListener('keydown', onKey, true);
    ro.disconnect();
  }

  render();
  return { svg, render, toCanvas, toClient, showGhost, cancel, setTool, getTool, paintAt, destroy };
}

const fmtHz = (v) => (v >= 10 ? Math.round(v) : +(+v).toFixed(1));
const cssEsc = (v) => (window.CSS?.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'));

function maxRate(result) {
  let m = rateScale.get(result);
  if (m != null) return m;
  m = 0;
  for (const r of Object.values(result.nodes || {})) if (r?.rate) for (let i = 0; i < r.rate.length; i++) if (r.rate[i] > m) m = r.rate[i];
  m = Math.max(10, m);
  rateScale.set(result, m);
  return m;
}

/** "Spike timing (STDP)" -> "STDP", "Hebbian + scaling" -> "Hebbian+scaling". */
function ruleTag(p) {
  if (!p) return '';
  const acr = /\(([A-Z0-9-]{2,8})\)/.exec(p.name || '');
  return acr ? acr[1] : tinyName({ ...p, name: (p.name || '').replace(/ \+ /g, '+') }, 16);
}

/** "AMPA · 3", plus short-term, learning and delay where set. */
function edgeTag(e, P) {
  const rp = P[e.receptor];
  const bits = [rp ? tinyName(rp, 10) : e.receptor, String(e.strength ?? 1)];
  if (e.stp && e.stp !== 'none') bits.push(e.stp);
  if (e.rule && e.rule !== 'none') bits.push(ruleTag(P[e.rule]) || e.rule);
  if (e.delay && e.delay > 1) bits.push(`+${e.delay} ms`);
  return bits.join(' · ');
}

/** Quadratic curve from a to z in model space (kept for older callers). */
export function edgeGeometry(a, z, ra, rz, lane = 0) {
  if (a === z || (a.x === z.x && a.y === z.y)) {
    const x = a.x, y = a.y - ra, k = 14 * lane, wd = 30 + 8 * lane;
    const mid = { x, y: y - 32 - k };
    return { d: `M${x - 6},${y} C${x - wd},${y - 42 - 1.35 * k} ${x + wd},${y - 42 - 1.35 * k} ${x + 6},${y + 1}`, mid, at: () => mid };
  }
  const dx = z.x - a.x, dy = z.y - a.y, L = Math.hypot(dx, dy);
  const nx = -dy / L, ny = dx / L;
  const bow = Math.min(46, 0.16 * L + 8) + 28 * lane;
  const c = { x: (a.x + z.x) / 2 + nx * bow, y: (a.y + z.y) / 2 + ny * bow };
  const u1 = unit(c.x - a.x, c.y - a.y), u2 = unit(c.x - z.x, c.y - z.y);
  const p1 = { x: a.x + u1.x * ra, y: a.y + u1.y * ra }, p2 = { x: z.x + u2.x * rz, y: z.y + u2.y * rz };
  const mid = { x: 0.25 * p1.x + 0.5 * c.x + 0.25 * p2.x, y: 0.25 * p1.y + 0.5 * c.y + 0.25 * p2.y };
  const at = (t) => ({ x: (1 - t) ** 2 * p1.x + 2 * t * (1 - t) * c.x + t * t * p2.x, y: (1 - t) ** 2 * p1.y + 2 * t * (1 - t) * c.y + t * t * p2.y });
  return { d: `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`, mid, at };
}
const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
