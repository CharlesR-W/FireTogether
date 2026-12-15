// The playback clock: one simulated time t shared by the scope, the circuit and
// any behaviour view while the player replays a finished run. Pure logic: it
// never runs a simulation, records an attempt or touches the save. Times are
// simulator ms (slow-clock runs too: their t is ms of simulated days).
//
//   const clock = createPlayback({ now, raf, caf, doc, reducedMotion })   // all optional
//   clock.load({ result, window: [lo, hi], ids, events, autoplay, t, playing })
//   clock.seek(t)  clock.step(±1)  clock.play()  clock.pause()  clock.toggle()
//   clock.setSpeed(f)   f in SPEEDS
//   const off = clock.subscribe((frame) => ...)   // frame = { t, lo, hi, playing, speed, sampleIndex }
//   clock.frame()   clock.destroy()
//
// One sweep of the window takes sweepSeconds(hi - lo) wall seconds at 1x. Play at
// the end starts over; the sweep ends paused at the right edge. A hidden tab
// pauses. With reduced motion, autoplay starts paused at the end instead.
// Stepping visits the sorted unique spike times of `ids` (or the given `events`),
// falling back to the samples of result.t.

export const SPEEDS = [0.25, 1, 2, 4];
export const sweepSeconds = (span) => Math.min(8, Math.max(3.6, span / 50));

const EPS = 1e-6;

/** Window [lo, hi] of a result: `want` intersected with the run, else the whole run. */
export function clampWindow(result, want) {
  const dur = result?.duration ?? (result?.t?.length ? result.t[result.t.length - 1] : 0);
  const full = [0, dur > 0 ? dur : 1];
  if (!want || !(want[1] > want[0])) return full;
  const lo = Math.max(full[0], want[0]), hi = Math.min(full[1], want[1]);
  return hi > lo ? [lo, hi] : full;
}

/** Sorted unique spike times of the given nodes inside [lo, hi]. */
export function spikeEvents(result, ids, lo = -Infinity, hi = Infinity) {
  const all = [];
  for (const id of ids || Object.keys(result?.nodes || {})) {
    for (const t of result?.nodes?.[id]?.spikes || []) if (t >= lo && t <= hi) all.push(t);
  }
  all.sort((a, b) => a - b);
  const out = [];
  for (const t of all) if (!out.length || t - out[out.length - 1] > EPS) out.push(t);
  return out;
}

/** Index of the last element of sorted `a` that is <= x (-1 if none). */
export function lastAtOrBefore(a, x) {
  let lo = 0, hi = a ? a.length : 0;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x + EPS) lo = m + 1; else hi = m; }
  return lo - 1;
}

export function createPlayback(opts = {}) {
  const g = globalThis;
  const now = opts.now || (() => (g.performance ? g.performance.now() : Date.now()));
  const raf = opts.raf || ((fn) => g.requestAnimationFrame(fn));
  const caf = opts.caf || ((id) => g.cancelAnimationFrame(id));
  const doc = opts.doc === undefined ? g.document : opts.doc;
  const reduced = opts.reducedMotion || (() => !!g.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  let result = null, lo = 0, hi = 1, t = 1, playing = false, speed = 1;
  let events = [], samples = null, pending = null, last = 0, dead = false;
  const subs = new Set();

  const sampleIndex = () => (samples ? Math.max(0, lastAtOrBefore(samples, t)) : 0);
  const frame = () => ({ t, lo, hi, playing, speed, sampleIndex: sampleIndex() });
  const emit = () => { const f = frame(); for (const fn of [...subs]) fn(f); };
  const clamp = (x) => Math.min(hi, Math.max(lo, +x || 0));
  const stopLoop = () => { if (pending != null) { caf(pending); pending = null; } };
  const schedule = () => { if (pending == null && !dead) pending = raf(tick); };

  function tick() {
    pending = null;
    if (!playing || dead) return;
    if (doc?.hidden) { pause(); return; }
    const n = now();
    const dt = Math.max(0, Math.min(250, n - last)) / 1000;   // a long stall does not jump the sweep
    last = n;
    t += dt * speed * ((hi - lo) / sweepSeconds(hi - lo));
    if (t >= hi - EPS) { t = hi; playing = false; }
    emit();
    if (playing) schedule();
  }

  function onVisibility() { if (doc?.hidden && playing) pause(); }
  doc?.addEventListener?.('visibilitychange', onVisibility);

  function load(o = {}) {
    result = o.result || null;
    [lo, hi] = clampWindow(result, o.window);
    samples = result?.t || null;
    events = o.events ? [...o.events].sort((a, b) => a - b) : result ? spikeEvents(result, o.ids, lo, hi) : [];
    stopLoop();
    if (o.t != null) { t = clamp(o.t); playing = !!o.playing && !!result; }
    else if (o.autoplay && result && !reduced()) { t = lo; playing = true; }
    else { t = hi; playing = false; }
    if (playing) { if (t >= hi - EPS) t = lo; last = now(); schedule(); }
    emit();
  }
  function seek(x) { stopLoop(); playing = false; t = clamp(x); emit(); }
  function pause() { stopLoop(); if (playing) { playing = false; } emit(); }
  function play() {
    if (!result || dead) return;
    if (t >= hi - EPS) t = lo;
    playing = true; last = now(); stopLoop(); schedule(); emit();
  }
  function step(dir) {
    const d = dir < 0 ? -1 : 1;
    let target = null;
    const pick = (a) => {
      if (!a?.length) return null;
      if (d > 0) { const i = lastAtOrBefore(a, t) + 1; for (let k = i; k < a.length; k++) if (a[k] > t + EPS && a[k] >= lo - EPS && a[k] <= hi + EPS) return a[k]; return null; }
      let i = lastAtOrBefore(a, t);
      while (i >= 0 && a[i] >= t - EPS) i--;
      return i >= 0 && a[i] >= lo - EPS ? a[i] : null;
    };
    target = events.length ? pick(events) : pick(samples);
    if (target == null) target = d > 0 ? hi : lo;
    seek(target);
  }
  return {
    load, seek, step, play, pause,
    toggle() { if (playing) pause(); else play(); },
    setSpeed(f) { speed = SPEEDS.includes(+f) ? +f : 1; last = now(); emit(); },
    subscribe(fn) { subs.add(fn); if (result) fn(frame()); return () => subs.delete(fn); },
    frame,
    events: () => events.slice(),
    destroy() { dead = true; stopLoop(); subs.clear(); doc?.removeEventListener?.('visibilitychange', onVisibility); },
  };
}
