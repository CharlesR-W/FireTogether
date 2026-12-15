// Pure geometry for the bench (no DOM): the fit from model space to screen,
// hit picking, ordered terminals around a node, and cubic edge paths.
// Builds live in a 760 x 360 model space; everything drawn (glyphs, text, hit
// pads) is sized in screen pixels, so x and y may scale differently.

export const W = 760, H = 360;
/** Where a cell may sit: the drag clamp, and the least the view always shows. */
export const FRAME = { x0: 24, y0: 22, x1: W - 24, y1: H - 28 };

export const clampX = (x) => Math.max(FRAME.x0, Math.min(FRAME.x1, x));
export const clampY = (y) => Math.max(FRAME.y0, Math.min(FRAME.y1, y));

/** The model rectangle to show: the frame, widened to keep every node in view. */
export function modelBounds(nodes) {
  let { x0, y0, x1, y1 } = FRAME;
  for (const n of nodes || []) {
    x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x);
    y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
  }
  return { x0, y0, x1, y1 };
}

/**
 * The model rectangle to fit on screen: the nodes' own extent, plus `keep` of
 * the empty frame around them on each side (so there is room to place and move
 * cells), and never less than `min` of the frame in either direction. A sparse
 * circuit is drawn larger than the whole frame would allow.
 */
export function contentBounds(nodes, keep = 0.3, min = 0.4) {
  if (!nodes?.length) return { ...FRAME };
  const F = modelBounds(nodes);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); }
  const grow = (a, b, lo, hi, least) => {
    a -= (a - lo) * keep; b += (hi - b) * keep;
    const short = least - (b - a);
    if (short > 0) {
      // widen evenly, sliding back inside the frame where one side runs out
      a -= short / 2; b += short / 2;
      if (a < lo) { b = Math.min(hi, b + lo - a); a = lo; }
      if (b > hi) { a = Math.max(lo, a - (b - hi)); b = hi; }
    }
    return [a, b];
  };
  [x0, x1] = grow(x0, x1, F.x0, F.x1, min * (FRAME.x1 - FRAME.x0));
  [y0, y1] = grow(y0, y1, F.y0, F.y1, min * (FRAME.y1 - FRAME.y0));
  return { x0, y0, x1, y1 };
}

/** How many of the polyline's segments pass through box [x0, y0, x1, y1] grown by m px. */
export function polylineHits(pts, b, m = 0) {
  const x0 = b[0] - m, y0 = b[1] - m, x1 = b[2] + m, y1 = b[3] + m;
  let k = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    if (Math.max(p.x, q.x) < x0 || Math.min(p.x, q.x) > x1 || Math.max(p.y, q.y) < y0 || Math.min(p.y, q.y) > y1) continue;
    // clip the segment to the box (Liang-Barsky)
    let t0 = 0, t1 = 1;
    const dx = q.x - p.x, dy = q.y - p.y;
    const ok = [[-dx, p.x - x0], [dx, x1 - p.x], [-dy, p.y - y0], [dy, y1 - p.y]].every(([pp, qq]) => {
      if (Math.abs(pp) < 1e-12) return qq >= 0;
      const r = qq / pp;
      if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    });
    if (ok && t0 <= t1) k++;
  }
  return k;
}

/**
 * Fit `bounds` (model) into a box of w x h screen px leaving `pad` px on each
 * side, with independent x and y scales. Returns { sx, sy, ox, oy }:
 * screen = o + s * model.
 */
export function fitTransform(box, bounds, pad = {}) {
  const l = pad.l ?? 0, r = pad.r ?? 0, t = pad.t ?? 0, b = pad.b ?? 0;
  const bw = Math.max(1, bounds.x1 - bounds.x0), bh = Math.max(1, bounds.y1 - bounds.y0);
  const sx = Math.max(0.05, (box.w - l - r) / bw);
  const sy = Math.max(0.05, (box.h - t - b) / bh);
  return { sx, sy, ox: l - bounds.x0 * sx, oy: t - bounds.y0 * sy };
}
export const toScreen = (f, p) => ({ x: f.ox + f.sx * p.x, y: f.oy + f.sy * p.y });
export const toModel = (f, p) => ({ x: (p.x - f.ox) / f.sx, y: (p.y - f.oy) / f.sy });

/**
 * Which node a screen point means. nodes: [{ id, x, y, body, pad }] in screen px.
 * A direct hit on a body wins; then the nearest centre within pad + extra; ties
 * go to the smaller id. `ok(id)` may restrict the choice (legal targets).
 */
export function pickNode(p, nodes, extra = 0, ok = () => true) {
  let best = null;
  for (const n of nodes) {
    if (!ok(n.id)) continue;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    const body = d <= n.body;
    if (!body && d > n.pad + extra) continue;
    const cand = { id: n.id, d, body };
    if (!best || (cand.body && !best.body) || (cand.body === best.body && (d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && String(n.id) < String(best.id))))) best = cand;
  }
  return best?.id ?? null;
}

/**
 * Lane offsets for parallel synapses: every edge between the same unordered
 * pair gets an offset -k..+k (in steps of 1, centred), ordered from the
 * smaller node id to the larger, then by edge id. Self-loops count lanes up from 0.
 */
export function lanes(edges) {
  const groups = new Map();
  for (const e of edges) {
    const key = e.from === e.to ? `self:${e.from}` : [e.from, e.to].map(String).sort().join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const out = new Map();
  for (const [key, list] of groups) {
    const self = key.startsWith('self:');
    list.sort((a, b) => {
      const fa = String(a.from) < String(a.to) ? 0 : 1, fb = String(b.from) < String(b.to) ? 0 : 1;
      return fa - fb || String(a.id).localeCompare(String(b.id));
    });
    list.forEach((e, i) => out.set(e.id, self ? i : i - (list.length - 1) / 2));
  }
  return out;
}

/** Least-squares placement of ascending `d` with gaps of at least `gap` (pool adjacent violators). */
export function spread(d, gap) {
  const blocks = [];
  d.forEach((v, i) => {
    blocks.push({ s: v - i * gap, n: 1 });
    while (blocks.length > 1) {
      const a = blocks[blocks.length - 2], b = blocks[blocks.length - 1];
      if (a.s / a.n <= b.s / b.n) break;
      a.s += b.s; a.n += b.n; blocks.pop();
    }
  });
  const out = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.s / b.n + out.length * gap);
  return out;
}

const TAU = Math.PI * 2;
const norm = (a) => { a %= TAU; if (a <= -Math.PI) a += TAU; if (a > Math.PI) a -= TAU; return a; };

/**
 * Ordered terminals around one node. ends: [{ key, angle, dir, id }] where
 * angle (radians, screen coordinates) is where the end wants to leave, dir is
 * 0 for outgoing and 1 for incoming. Ends are sorted by angle, then dir, then
 * id, and spread at least `gap` apart while keeping that circular order.
 * Returns Map key -> angle.
 */
export function terminalAngles(ends, gap) {
  const out = new Map();
  const n = ends.length;
  if (!n) return out;
  if (n === 1) { out.set(ends[0].key, norm(ends[0].angle)); return out; }
  gap = Math.min(gap, TAU / n);
  const list = ends.map((e) => ({ ...e, a: norm(e.angle) }))
    .sort((p, q) => p.a - q.a || p.dir - q.dir || String(p.id).localeCompare(String(q.id)));
  // cut the circle at its widest empty arc, so the order is linear from there
  let cut = 0, widest = -1;
  for (let i = 0; i < n; i++) {
    const next = i === n - 1 ? list[0].a + TAU : list[i + 1].a;
    if (next - list[i].a > widest) { widest = next - list[i].a; cut = (i + 1) % n; }
  }
  const seq = [...list.slice(cut), ...list.slice(0, cut)];
  const d = []; let prev = -Infinity;
  for (const e of seq) { let a = e.a; while (a < prev) a += TAU; d.push(a); prev = a; }
  spread(d, gap).forEach((a, i) => out.set(seq[i].key, norm(a)));
  return out;
}

/** Distance from a body's centre to its outline along `angle`: a circle of radius r, or a rounded box of half-sizes hw, hh. */
export function bodyReach(shape, angle) {
  if (!shape.hw) return shape.r;
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  return Math.min(c > 1e-6 ? shape.hw / c : Infinity, s > 1e-6 ? shape.hh / s : Infinity);
}

const dir = (a) => ({ x: Math.cos(a), y: Math.sin(a) });

/**
 * A cubic from node a to node z, leaving a at angle aa and entering z at angle az.
 * ra/rz: distance from each centre to where the stroke starts/ends. lane: offset
 * (signed) pushing the middle of the curve sideways by lane * laneGap px.
 * Returns { p0, c0, c1, p1, d, at(t), tangent(t) }.
 */
export function cubicEdge(a, z, aa, az, ra, rz, lane = 0, laneGap = 12) {
  const u = dir(aa), v = dir(az);
  const p0 = { x: a.x + u.x * ra, y: a.y + u.y * ra };
  const p1 = { x: z.x + v.x * rz, y: z.y + v.y * rz };
  const L = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const k = Math.max(16, Math.min(180, L * 0.4));
  // sideways push for parallel lanes: perpendicular to the canonical direction
  const cx = z.x - a.x, cy = z.y - a.y, cl = Math.hypot(cx, cy) || 1;
  const nx = -cy / cl, ny = cx / cl;
  const off = lane * laneGap * 1.33;
  const c0 = { x: p0.x + u.x * k + nx * off, y: p0.y + u.y * k + ny * off };
  const c1 = { x: p1.x + v.x * k + nx * off, y: p1.y + v.y * k + ny * off };
  return finish(p0, c0, c1, p1);
}

/** A loop leaving a node at angle aOut and coming back at aIn, reaching out `reach` px. */
export function loopEdge(a, aOut, aIn, rOut, rIn, reach) {
  const u = dir(aOut), v = dir(aIn);
  const p0 = { x: a.x + u.x * rOut, y: a.y + u.y * rOut };
  const p1 = { x: a.x + v.x * rIn, y: a.y + v.y * rIn };
  const c0 = { x: p0.x + u.x * reach, y: p0.y + u.y * reach };
  const c1 = { x: p1.x + v.x * reach, y: p1.y + v.y * reach };
  return finish(p0, c0, c1, p1);
}

function finish(p0, c0, c1, p1) {
  const at = (t) => {
    const m = 1 - t;
    return {
      x: m * m * m * p0.x + 3 * m * m * t * c0.x + 3 * m * t * t * c1.x + t * t * t * p1.x,
      y: m * m * m * p0.y + 3 * m * m * t * c0.y + 3 * m * t * t * c1.y + t * t * t * p1.y,
    };
  };
  const tangent = (t) => {
    const m = 1 - t;
    const x = 3 * m * m * (c0.x - p0.x) + 6 * m * t * (c1.x - c0.x) + 3 * t * t * (p1.x - c1.x);
    const y = 3 * m * m * (c0.y - p0.y) + 6 * m * t * (c1.y - c0.y) + 3 * t * t * (p1.y - c1.y);
    const l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  };
  const f = (v) => v.toFixed(1);
  const d = `M${f(p0.x)},${f(p0.y)} C${f(c0.x)},${f(c0.y)} ${f(c1.x)},${f(c1.y)} ${f(p1.x)},${f(p1.y)}`;
  return { p0, c0, c1, p1, d, at, tangent };
}

/** Do two boxes [x0, y0, x1, y1] overlap (with `m` px clearance)? */
export const boxesMeet = (a, b, m = 0) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;

/** Does a box come within `m` px of a circle? */
export function boxMeetsCircle(b, c, r, m = 0) {
  const x = Math.max(b[0], Math.min(c.x, b[2])), y = Math.max(b[1], Math.min(c.y, b[3]));
  return Math.hypot(x - c.x, y - c.y) < r + m;
}

/** Index of the last element of ascending `arr` that is <= t, or -1. */
export function lastAtOrBefore(arr, t) {
  let lo = 0, hi = (arr?.length ?? 0) - 1, k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= t) { k = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return k;
}
