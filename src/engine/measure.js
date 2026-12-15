// Measures over spiking results. Pure functions. See docs/INTERFACES.md §4.
//
// `id` arguments are node ids (use `ports.X` in level checks); `ids` may be a
// single id or an array (pooled into one population). Times in ms; windows are
// [t0, t1) and default to the whole run.
//
//   spikesOf(r, id, t0, t1)          spike times in the window
//   count(r, ids, t0, t1)            number of spikes (pooled)
//   rate(r, id, t0, t1)              Hz for one cell
//   meanRate(r, ids, t0, t1)         mean Hz per cell over a population
//   firstSpike(r, id, t0 = 0)        first spike time >= t0, or null
//   latency(r, id, t0)               firstSpike - t0, or null
//   isis(r, id, t0, t1)              inter-spike intervals (ms)
//   cv(r, id, t0, t1)                coefficient of variation of the ISIs (null if < 3 spikes)
//   adaptation(r, id, t0, t1)        last ISI / first ISI (> 1 means the cell slowed down)
//   bursts(r, id, t0, t1, maxIsi=10) [{ start, n }] runs of >= 2 spikes with ISIs <= maxIsi
//   peakV(r, id, t0, t1)             max membrane potential (mV; 20 if it spiked)
//   meanV(r, id, t0, t1)             mean membrane potential (mV)
//   minV(r, id, t0, t1)
//   spectrum(r, ids, t0, t1, {fmin, fmax, df, sigma}) -> { f: [], p: [] } of the pooled spike train
//   dominantHz(r, ids, t0, t1, {fmin=2, fmax=100}) peak frequency of the pooled spike train (null if < 4 spikes)
//   rhythmicity(r, ids, t0, t1, opts) peak power over mean power in [fmin, fmax] (~1-3 for no rhythm, >5 clear rhythm)
//   synchrony(r, ids, t0, t1, win=5) fraction of spikes that have a spike from another cell within ±win ms (0..1)
//   volleys(r, ids, t0, t1, {gap=4, min=2}) [{ t, n, cells }] clusters of pooled spikes (gap ms apart)
//   rhythm(r, ids, t0, t1, {gap=4}) -> { hz, cv, volleys, perSec }: population rhythm from volley
//                                    intervals (hz = 1000 / median interval; cv < ~0.4 regular;
//                                    perSec = volleys per second, low when firing is sparse). Prefer this to
//                                    dominantHz for gamma checks on runs under ~2 s.
//   alternation(r, a, b, t0, t1, bin=50) -> { switches, overlap }: switches = how many times the more active
//                                    side changes between bins; overlap = fraction of active bins where both fire
//   weight(r, edgeId, t)             learned weight (strength units) at time t (end if t omitted)
//   weightChange(r, edgeId)          final weight - initial weight
//   modAt(r, name, t)                broadcast modulator level at time t
//   followRatio(r, outId, inId, t0, t1, win=5) fraction of input spikes followed by an output spike within win ms

const ALL = [0, Infinity];

const listOf = (ids) => (Array.isArray(ids) ? ids : [ids]);

export function spikesOf(r, id, t0 = 0, t1 = Infinity) {
  const n = r.nodes[id];
  if (!n) throw new Error(`no node ${id} in result`);
  return (n.spikes || []).filter((s) => s >= t0 && s < t1);
}

export function count(r, ids, t0 = 0, t1 = Infinity) {
  let c = 0;
  for (const id of listOf(ids)) c += spikesOf(r, id, t0, t1).length;
  return c;
}

const winLen = (r, t0, t1) => (Math.min(t1, r.duration) - t0) / 1000;

export function rate(r, id, t0 = 0, t1 = Infinity) {
  const T = winLen(r, t0, t1);
  return T > 0 ? count(r, id, t0, t1) / T : 0;
}

export function meanRate(r, ids, t0 = 0, t1 = Infinity) {
  const l = listOf(ids);
  const T = winLen(r, t0, t1);
  return T > 0 && l.length ? count(r, l, t0, t1) / l.length / T : 0;
}

export function firstSpike(r, id, t0 = 0) {
  const s = spikesOf(r, id, t0);
  return s.length ? s[0] : null;
}

export function latency(r, id, t0 = 0) {
  const s = firstSpike(r, id, t0);
  return s == null ? null : s - t0;
}

export function isis(r, id, t0 = 0, t1 = Infinity) {
  const s = spikesOf(r, id, t0, t1);
  const out = [];
  for (let k = 1; k < s.length; k++) out.push(s[k] - s[k - 1]);
  return out;
}

export function cv(r, id, t0, t1) {
  const d = isis(r, id, t0, t1);
  if (d.length < 2) return null;
  const m = d.reduce((a, b) => a + b, 0) / d.length;
  const v = d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length;
  return Math.sqrt(v) / m;
}

export function adaptation(r, id, t0, t1) {
  const d = isis(r, id, t0, t1);
  if (d.length < 2) return null;
  return d[d.length - 1] / d[0];
}

export function bursts(r, id, t0 = 0, t1 = Infinity, maxIsi = 10) {
  const s = spikesOf(r, id, t0, t1);
  const out = [];
  let k = 0;
  while (k < s.length) {
    let e = k;
    while (e + 1 < s.length && s[e + 1] - s[e] <= maxIsi) e++;
    if (e > k) out.push({ start: s[k], n: e - k + 1 });
    k = e + 1;
  }
  return out;
}

function vWindow(r, id, t0 = 0, t1 = Infinity) {
  const v = r.nodes[id].v, t = r.t;
  let a = 0;
  while (a < t.length && t[a] < t0) a++;
  let b = a;
  while (b < t.length && t[b] < t1) b++;
  return [v, a, b];
}
export function peakV(r, id, t0, t1) {
  const [v, a, b] = vWindow(r, id, t0, t1);
  let m = -Infinity;
  for (let k = a; k < b; k++) if (v[k] > m) m = v[k];
  return m;
}
export function minV(r, id, t0, t1) {
  const [v, a, b] = vWindow(r, id, t0, t1);
  let m = Infinity;
  for (let k = a; k < b; k++) if (v[k] < m) m = v[k];
  return m;
}
export function meanV(r, id, t0, t1) {
  const [v, a, b] = vWindow(r, id, t0, t1);
  let s = 0;
  for (let k = a; k < b; k++) s += v[k];
  return b > a ? s / (b - a) : NaN;
}

function pooled(r, ids, t0, t1) {
  const all = [];
  for (const id of listOf(ids)) all.push(...spikesOf(r, id, t0, t1));
  return all.sort((a, b) => a - b);
}

// Power spectrum of the pooled spike train, Hann-windowed, each spike smeared by
// a Gaussian of width sigma ms (suppresses harmonics of sharp volleys).
export function spectrum(r, ids, t0 = 0, t1 = Infinity, { fmin = 2, fmax = 100, df = 0.5, sigma = 2 } = {}) {
  t1 = Math.min(t1, r.duration);
  const s = pooled(r, ids, t0, t1);
  const T = t1 - t0;
  const f = [], p = [];
  for (let fr = fmin; fr <= fmax + 1e-9; fr += df) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * fr) / 1000;
    for (const x of s) {
      const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * (x - t0)) / T);
      re += h * Math.cos(w * x);
      im += h * Math.sin(w * x);
    }
    const g = Math.exp(-((w * sigma) ** 2));
    f.push(fr);
    p.push(((re * re + im * im) * g) / Math.max(1, s.length));
  }
  return { f, p, n: s.length };
}

export function dominantHz(r, ids, t0 = 0, t1 = Infinity, opts = {}) {
  const sp = spectrum(r, ids, t0, t1, opts);
  if (sp.n < 4) return null;
  let k = 0;
  for (let i = 1; i < sp.p.length; i++) if (sp.p[i] > sp.p[k]) k = i;
  return sp.f[k];
}

export function rhythmicity(r, ids, t0 = 0, t1 = Infinity, opts = {}) {
  const sp = spectrum(r, ids, t0, t1, opts);
  if (sp.n < 4) return 0;
  const mean = sp.p.reduce((a, b) => a + b, 0) / sp.p.length;
  return mean > 0 ? Math.max(...sp.p) / mean : 0;
}

export function synchrony(r, ids, t0 = 0, t1 = Infinity, win = 5) {
  const l = listOf(ids);
  const ev = [];
  l.forEach((id, c) => spikesOf(r, id, t0, t1).forEach((s) => ev.push([s, c])));
  ev.sort((a, b) => a[0] - b[0]);
  if (!ev.length) return 0;
  let hit = 0;
  for (let k = 0; k < ev.length; k++) {
    let ok = false;
    for (let q = k - 1; q >= 0 && ev[k][0] - ev[q][0] <= win; q--) if (ev[q][1] !== ev[k][1]) { ok = true; break; }
    for (let q = k + 1; !ok && q < ev.length && ev[q][0] - ev[k][0] <= win; q++) if (ev[q][1] !== ev[k][1]) ok = true;
    if (ok) hit++;
  }
  return hit / ev.length;
}

export function volleys(r, ids, t0 = 0, t1 = Infinity, { gap = 4, min = 2 } = {}) {
  const l = listOf(ids);
  const ev = [];
  l.forEach((id) => spikesOf(r, id, t0, t1).forEach((s) => ev.push([s, id])));
  ev.sort((a, b) => a[0] - b[0]);
  const out = [];
  let k = 0;
  while (k < ev.length) {
    let e = k;
    while (e + 1 < ev.length && ev[e + 1][0] - ev[e][0] <= gap) e++;
    const cells = new Set(ev.slice(k, e + 1).map((x) => x[1]));
    if (e - k + 1 >= min) out.push({ t: ev[k][0], n: e - k + 1, cells: cells.size });
    k = e + 1;
  }
  return out;
}

// Population rhythm from the intervals between volleys (clusters of pooled
// spikes, any size). hz = 1000 / median interval; cv = spread of the intervals
// (< ~0.4 regular, > ~0.6 irregular). Robust where spectra of short runs are not.
export function rhythm(r, ids, t0 = 0, t1 = Infinity, { gap = 4 } = {}) {
  const v = volleys(r, ids, t0, t1, { gap, min: 1 });
  const perSec = (v.length * 1000) / (Math.min(t1, r.duration) - t0);
  if (v.length < 4) return { hz: 0, cv: null, volleys: v.length, perSec };
  const iv = [];
  for (let k = 1; k < v.length; k++) iv.push(v[k].t - v[k - 1].t);
  const sorted = iv.slice().sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1];
  const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
  const sd = Math.sqrt(iv.reduce((a, b) => a + (b - mean) ** 2, 0) / iv.length);
  return { hz: 1000 / med, cv: sd / mean, volleys: v.length, perSec };
}

export function alternation(r, a, b, t0 = 0, t1 = Infinity, bin = 50) {
  t1 = Math.min(t1, r.duration);
  let prev = 0, switches = 0, active = 0, both = 0;
  for (let x = t0; x + bin <= t1 + 1e-9; x += bin) {
    const ca = count(r, a, x, x + bin), cb = count(r, b, x, x + bin);
    if (ca + cb === 0) continue;
    active++;
    if (ca > 0 && cb > 0) both++;
    const side = ca > cb ? 1 : cb > ca ? -1 : 0;
    if (side && prev && side !== prev) switches++;
    if (side) prev = side;
  }
  return { switches, overlap: active ? both / active : 0 };
}

export function weight(r, edgeId, t) {
  const e = r.edges[edgeId];
  if (!e) throw new Error(`no edge ${edgeId} in result`);
  if (t == null || !e.w) return e.wEnd ?? (e.w ? e.w[e.w.length - 1] : undefined);
  let k = 0;
  while (k + 1 < e.wt.length && e.wt[k + 1] <= t) k++;
  return e.w[k];
}

export function weightChange(r, edgeId) {
  const e = r.edges[edgeId];
  return weight(r, edgeId) - (e.w0 ?? (e.w ? e.w[0] : 0));
}

export function modAt(r, name, t) {
  const m = r.mods[name];
  if (!m) return 0;
  const k = Math.min(m.length - 1, Math.max(0, Math.round((t / r.duration) * (r.t.length - 1))));
  return m[k];
}

export function followRatio(r, outId, inId, t0 = 0, t1 = Infinity, win = 5) {
  const ins = spikesOf(r, inId, t0, t1), outs = spikesOf(r, outId, t0, t1 + win);
  if (!ins.length) return 0;
  let k = 0, hit = 0;
  for (let n = 0; n < ins.length; n++) {
    const next = n + 1 < ins.length ? Math.min(ins[n + 1], ins[n] + win) : ins[n] + win;
    while (k < outs.length && outs[k] < ins[n]) k++;
    if (k < outs.length && outs[k] < next + 1e-9) { hit++; k++; }
  }
  return hit / ins.length;
}

export { ALL };
