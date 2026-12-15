// Small plotting helpers shared by plotResult (scope.js) and the lanes (lanes.js).

export const DAY = 86400e3;

/** Min/max per pixel column so long traces stay light and keep their peaks. Returns "x,y x,y ...". */
export function decimate(t, v, t0, t1, x, y) {
  const pts = [];
  if (!t || !v) return '';
  let col = -1, mn = 0, mx = 0, tmn = 0, tmx = 0;
  const flush = () => { if (col < 0) return; const a = [tmn, mn], b = [tmx, mx]; const [p, q] = tmn < tmx ? [a, b] : [b, a]; pts.push(`${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`); if (q[0] !== p[0] || q[1] !== p[1]) pts.push(`${x(q[0]).toFixed(1)},${y(q[1]).toFixed(1)}`); };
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

export function maxIn(t, v, t0, t1) { let m = 0; if (!t || !v) return m; for (let k = 0; k < v.length; k++) if (t[k] >= t0 && t[k] <= t1 && v[k] > m) m = v[k]; return m; }
export function minIn(t, v, t0, t1) { let m = Infinity; if (!t || !v) return 0; for (let k = 0; k < v.length; k++) if (t[k] >= t0 && t[k] <= t1 && v[k] < m) m = v[k]; return m === Infinity ? 0 : m; }

/** Nearest sample to x. */
export function sampleAt(t, v, x) {
  if (!t?.length) return 0;
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m; else hi = m; }
  return v[Math.abs(t[hi] - x) < Math.abs(t[lo] - x) ? hi : lo];
}
/** Index of the last sample at or before x (0 if none). */
export function indexAtOrBefore(t, x) {
  if (!t?.length) return 0;
  let lo = 0, hi = t.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m + 1; else hi = m; }
  return Math.max(0, lo - 1);
}

export function niceCeil(x) { if (!(x > 0)) return 1; const p = 10 ** Math.floor(Math.log10(x)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x - 1e-9) return m * p; return 10 * p; }

export function ticks(t0, t1, n) {
  const span = t1 - t0, raw = span / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((q) => q >= raw) || 10 * p;
  const out = []; for (let t = Math.ceil(t0 / step - 1e-9) * step; t <= t1 + 1e-9; t += step) out.push(+t.toFixed(6));
  return out;
}

export function fmtNum(x) { const a = Math.abs(x); return a >= 100 ? String(Math.round(x)) : a >= 10 ? x.toFixed(0) : a >= 1 ? (+x.toFixed(1)).toString() : (+x.toFixed(2)).toString(); }
export function fmtSpan(ms) { return ms >= 2000 ? `${fmtNum(ms / 1000)} s` : `${Math.round(ms)} ms`; }

/** Time unit for a window: days for slow-clock runs, s for long ones, else ms. */
export function timeUnit(lo, hi, days) { return days ? 'days' : hi - lo > 2000 ? 's' : 'ms'; }
export function fmtTime(t, unit) {
  if (unit === 'days') return `day ${(t / DAY).toFixed(1)}`;
  if (unit === 's') return `${(t / 1000).toFixed(2)} s`;
  return `${t.toFixed(1)} ms`;
}

/** Pooled firing rate (Hz per cell), Gaussian-smoothed, on ~300 points. */
export function popRate(trains, t0, t1, ncells, N = 300) {
  const dt = (t1 - t0) / N;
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

/** Colours of learning-synapse weight traces. */
export const WCOL = ['#ffd23f', '#4cd07d', '#ff7ab6', '#5ee0e0', '#ff9a3c', '#c9a0ff', '#8fb8ff', '#e3e8ef'];
/**
 * One colour per learning synapse, by its place among the build's learning synapses,
 * so a synapse keeps its colour across tests and runs. edge id -> colour.
 */
export function weightColours(build) {
  const out = new Map();
  (build?.edges || []).filter((e) => e.rule && e.rule !== 'none').forEach((e, k) => out.set(e.id, WCOL[k % WCOL.length]));
  return out;
}
