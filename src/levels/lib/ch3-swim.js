// Measures for the swimming half-centre (level 3-5). Pure functions of a spiking result.
//   smooth(r, id, t0, t1, tau, dt): exponentially smoothed spike train sampled every dt ms
//   opposition(r, a, b, t0, t1): Pearson correlation of the smoothed activity of a and b
//     (-1: they take turns; 0: independent; +1: they fire together)
//   switches(r, a, b, t0, t1): full left-right cycles per second, counted as changes of
//     the dominant side (with hysteresis, so jitter does not count)

export function smooth(r, id, t0, t1, tau = 40, dt = 2) {
  const s = r.nodes[id].spikes, out = [], d = Math.exp(-dt / tau);
  let a = 0, k = 0;
  for (let t = 0; t < t1; t += dt) {
    a *= d;
    while (k < s.length && s[k] <= t) { a += 1; k++; }
    if (t >= t0) out.push(a);
  }
  return out;
}

export function opposition(r, a, b, t0, t1) {
  const x = smooth(r, a, t0, t1), y = smooth(r, b, t0, t1), n = x.length;
  const mx = x.reduce((p, q) => p + q, 0) / n, my = y.reduce((p, q) => p + q, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

export function switches(r, a, b, t0, t1) {
  const x = smooth(r, a, t0, t1), y = smooth(r, b, t0, t1);
  let side = 0, sw = 0;
  for (let i = 0; i < x.length; i++) {
    const d = x[i] - y[i], s = d > 0.5 ? 1 : d < -0.5 ? -1 : 0;
    if (s && side && s !== side) sw++;
    if (s) side = s;
  }
  return sw / 2 / ((t1 - t0) / 1000);
}
