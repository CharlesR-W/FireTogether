// Seeded random numbers. Deterministic in Node and the browser.
//
// makeRng(seed)            -> { next(), normal(), exp(mean) }   (sfc32 generator)
// rngFor(seed, key)        -> an independent stream for (seed, key): use a key
//                             per purpose (e.g. 'noise:n3', 'in:A:1') so adding
//                             a part to a build does not reshuffle other streams.
// poissonTimes(rng, hz, t0, t1) -> sorted spike times (ms) of a Poisson process.

export function hashString(s) {
  // FNV-1a, 32 bit
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function makeRng(seed = 1) {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = (seed >>> 0) ^ 0xdeadbeef;
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  let spare = null;
  return {
    next,
    normal() {
      if (spare !== null) { const s = spare; spare = null; return s; }
      let u = 0, v = 0;
      while (u === 0) u = next();
      v = next();
      const r = Math.sqrt(-2 * Math.log(u));
      spare = r * Math.sin(2 * Math.PI * v);
      return r * Math.cos(2 * Math.PI * v);
    },
    exp(mean) { let u = 0; while (u === 0) u = next(); return -Math.log(u) * mean; },
  };
}

export function rngFor(seed, key) {
  return makeRng((hashString(String(key)) ^ Math.imul((seed | 0) + 1, 0x9e3779b1)) >>> 0);
}

export function poissonTimes(rng, hz, t0, t1) {
  const out = [];
  if (!(hz > 0) || t1 <= t0) return out;
  const mean = 1000 / hz;
  let t = t0 + rng.exp(mean);
  while (t < t1) { out.push(t); t += rng.exp(mean); }
  return out;
}
