// Measures over rate-engine results. Pure functions. See docs/INTERFACES.md §4.
//
// Merged with measure.js into the `m` that level checks receive, so every name
// here is distinct from the spiking measures (no `rate`, `meanRate`, ...).
// `id` is a node id (use ports.X in checks); windows are [t0, t1) in ms and
// default to the whole run. Slow-clock results (stimulus.days) also carry
// r.tDays; use the *Days helpers there.
//
//   hz(r, id, t0, t1)               mean rate (Hz) over the window
//   unitHz(r, id, t0, t1)           [Hz per unit] (one entry for a 1-unit node)
//   peakHz(r, id, t0, t1)           highest rate in the window (over units)
//   level(r, id, t0, t1)            mean transmitter level of a releasing node (1 = normal)
//   modMean(r, tx, t0, t1)          mean level of a broadcast transmitter ('da', '5ht', ...), 1 = normal
//   hzDays(r, id, d0, d1)           mean rate over days [d0, d1) of a slow-clock run
//   levelDays(r, id, d0, d1)        mean transmitter level over days [d0, d1)
//   cosine(a, b)                    overlap of two activity vectors, 0..1
//   activeUnits(rates, thr = 5)     indices of units above thr Hz
//   flips(r, a, b, t0, t1, opts)    how often the lead between two nodes changes
//                                   (opts.bin = 100 ms averages, opts.margin = 2 Hz hysteresis)
//   released(r, ids, t0, t1, thr = 5) indices into ids whose rate is above thr Hz
//                                   (ids may be [id, unit] pairs to pick a unit)
//   finalWeights(r, edgeId)         learned weights at the end, as { 'pre>post': w } by unit index
//   runaway(r)  silent(r)           the engine's flags

const win = (r, t0 = -Infinity, t1 = Infinity) => {
  const t = r.t;
  let a = 0, b = t.length;
  while (a < t.length && t[a] < t0) a++;
  while (b > a && t[b - 1] >= t1) b--;
  return [a, b];
};
const avg = (arr, a, b) => {
  let s = 0;
  for (let k = a; k < b; k++) s += arr[k];
  return b > a ? s / (b - a) : 0;
};
const node = (r, id) => {
  const n = r.nodes[id];
  if (!n) throw new Error(`no node ${id} in result`);
  return n;
};
const DAY = 86400000;

export function hz(r, id, t0, t1) {
  const [a, b] = win(r, t0, t1);
  return avg(node(r, id).rate, a, b);
}

export function unitHz(r, id, t0, t1) {
  const n = node(r, id), [a, b] = win(r, t0, t1);
  return (n.units || [n.rate]).map((u) => avg(u, a, b));
}

export function peakHz(r, id, t0, t1) {
  const n = node(r, id), [a, b] = win(r, t0, t1);
  let m = 0;
  for (const u of n.units || [n.rate]) for (let k = a; k < b; k++) m = Math.max(m, u[k]);
  return m;
}

export function level(r, id, t0, t1) {
  const n = node(r, id);
  if (!n.level) return 0;
  const [a, b] = win(r, t0, t1);
  return avg(n.level, a, b);
}

export function modMean(r, tx, t0, t1) {
  const m = r.mods?.[tx];
  if (!m) return 0;
  const [a, b] = win(r, t0, t1);
  return avg(m, a, b);
}

export const hzDays = (r, id, d0 = 0, d1 = Infinity) => hz(r, id, d0 * DAY, d1 * DAY);
export const levelDays = (r, id, d0 = 0, d1 = Infinity) => level(r, id, d0 * DAY, d1 * DAY);

export function cosine(a, b) {
  let s = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? s / Math.sqrt(x * y) : 0;
}

export const activeUnits = (rates, thr = 5) => rates.flatMap((v, i) => (v > thr ? [i] : []));

export function flips(r, a, b, t0, t1, { bin = 100, margin = 2 } = {}) {
  const [i0, i1] = win(r, t0, t1);
  const ra = node(r, a).rate, rb = node(r, b).rate, t = r.t;
  let lead = 0, n = 0, k = i0;
  while (k < i1) {
    let j = k;
    while (j < i1 && t[j] < t[k] + bin) j++;
    const d = avg(ra, k, j) - avg(rb, k, j);
    const now = d > margin ? 1 : d < -margin ? -1 : lead;
    if (lead && now !== lead) n++;
    lead = now;
    k = j;
  }
  return n;
}

export function released(r, ids, t0, t1, thr = 5) {
  return ids.flatMap((x, i) => {
    const v = Array.isArray(x) ? unitHz(r, x[0], t0, t1)[x[1]] : hz(r, x, t0, t1);
    return v > thr ? [i] : [];
  });
}

export function finalWeights(r, edgeId) {
  const e = r.edges[edgeId];
  if (!e) throw new Error(`no edge ${edgeId} in result`);
  const out = {};
  e.pairs.forEach(([post, pre], q) => { out[`${pre}>${post}`] = e.final[q]; });
  return out;
}

export const runaway = (r) => !!r.flags?.runaway;
export const silent = (r) => !!r.flags?.silent;
