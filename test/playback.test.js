// The playback clock in Node, with a fake time source and frame scheduler.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayback, sweepSeconds, clampWindow, spikeEvents, SPEEDS, defaultWindow } from '../src/ui/playback.js';

function rig({ reduced = false } = {}) {
  let ms = 0, queue = [], id = 0;
  const listeners = {};
  const doc = { hidden: false, addEventListener: (k, fn) => { listeners[k] = fn; }, removeEventListener: (k) => { delete listeners[k]; } };
  const clock = createPlayback({
    now: () => ms,
    raf: (fn) => { queue.push({ id: ++id, fn }); return id; },
    caf: (k) => { queue = queue.filter((q) => q.id !== k); },
    doc, reducedMotion: () => reduced,
  });
  const frames = [];
  clock.subscribe((f) => frames.push(f));
  return {
    clock, frames, doc, listeners,
    pending: () => queue.length,
    /** advance wall time by `step` ms per animation frame, `n` frames */
    run(n, step = 16) { for (let k = 0; k < n && queue.length; k++) { ms += step; const q = queue; queue = []; q.forEach((x) => x.fn(ms)); } },
    last: () => frames[frames.length - 1],
  };
}

const result = {
  duration: 400,
  t: Float32Array.from({ length: 401 }, (_, k) => k),
  nodes: { a: { spikes: [50, 120, 120, 300] }, b: { spikes: [120, 250] }, c: { spikes: [10] } },
};

test('sweep time is clamp(3.6, span/50, 8) seconds', () => {
  assert.equal(sweepSeconds(120), 3.6);
  assert.equal(sweepSeconds(260), 5.2);
  assert.equal(sweepSeconds(400), 8);
  assert.equal(sweepSeconds(30 * 86400e3), 8);
  assert.deepEqual(SPEEDS, [0.25, 1, 2, 4]);
});

test('window: intersect with the run, fall back to the whole run', () => {
  assert.deepEqual(clampWindow(result, [100, 300]), [100, 300]);
  assert.deepEqual(clampWindow(result, [200, 900]), [200, 400]);
  assert.deepEqual(clampWindow(result, [300, 100]), [0, 400]);
  assert.deepEqual(clampWindow(result, [500, 600]), [0, 400]);
  assert.deepEqual(clampWindow(result, null), [0, 400]);
});

test('events are sorted unique spike times of the shown cells', () => {
  assert.deepEqual(spikeEvents(result, ['a', 'b']), [50, 120, 250, 300]);
  assert.deepEqual(spikeEvents(result, ['a', 'b'], 100, 260), [120, 250]);
});

test('autoplay sweeps the window in sweepSeconds and ends paused at the right edge', () => {
  const r = rig();
  r.clock.load({ result, window: [0, 400], ids: ['a', 'b'], autoplay: true });
  assert.equal(r.last().t, 0);
  assert.equal(r.last().playing, true);
  assert.equal(r.pending(), 1, 'one animation frame pending');
  r.run(250, 16);                       // 4 s
  const mid = r.last();
  assert.ok(Math.abs(mid.t - 200) < 1, `half-way after 4 s, got ${mid.t}`);
  assert.equal(r.pending(), 1, 'never more than one frame pending');
  r.run(400, 16);
  assert.equal(r.last().t, 400);
  assert.equal(r.last().playing, false);
  assert.equal(r.pending(), 0);
});

test('speed scales the sweep', () => {
  const r = rig();
  r.clock.load({ result, window: [0, 400], autoplay: true });
  r.clock.setSpeed(4);
  r.run(125, 16);                       // 2 s at 4x = a whole 8 s sweep
  assert.equal(r.last().t, 400);
  r.clock.setSpeed(3);                  // not offered: back to 1x
  assert.equal(r.last().speed, 1);
});

test('play at the end starts over; seek pauses and clamps', () => {
  const r = rig();
  r.clock.load({ result, window: [100, 300] });
  assert.equal(r.last().t, 300, 'without autoplay the full plot shows');
  assert.equal(r.last().playing, false);
  r.clock.play();
  assert.equal(r.last().t, 100);
  assert.equal(r.last().playing, true);
  r.run(10);
  r.clock.seek(50);
  assert.equal(r.last().t, 100);
  assert.equal(r.last().playing, false);
  assert.equal(r.pending(), 0);
  r.clock.seek(150.5);
  assert.equal(r.last().t, 150.5);
  assert.equal(r.last().sampleIndex, 150);
});

test('step visits unique spike times, grouping equal timestamps', () => {
  const r = rig();
  r.clock.load({ result, window: [0, 400], ids: ['a', 'b'] });
  r.clock.seek(0);
  const seen = [];
  for (let k = 0; k < 5; k++) { r.clock.step(1); seen.push(r.last().t); }
  assert.deepEqual(seen, [50, 120, 250, 300, 400]);
  r.clock.step(-1); assert.equal(r.last().t, 300);
  r.clock.step(-1); assert.equal(r.last().t, 250);
  r.clock.seek(10); r.clock.step(-1); assert.equal(r.last().t, 0);
  assert.equal(r.last().playing, false);
});

test('step falls back to samples when there are no spikes', () => {
  const r = rig();
  const rate = { duration: 10, t: Float32Array.from([0, 2, 4, 6, 8, 10]), nodes: { x: { rate: new Float32Array(6) } } };
  r.clock.load({ result: rate, window: [0, 10] });
  r.clock.seek(3);
  r.clock.step(1); assert.equal(r.last().t, 4);
  r.clock.step(-1); assert.equal(r.last().t, 2);
  r.clock.step(-1); assert.equal(r.last().t, 0);
});

test('a hidden tab pauses', () => {
  const r = rig();
  r.clock.load({ result, window: [0, 400], autoplay: true });
  r.run(5);
  r.doc.hidden = true;
  r.listeners.visibilitychange();
  assert.equal(r.last().playing, false);
  assert.equal(r.pending(), 0);
});

test('reduced motion: autoplay starts paused at the end', () => {
  const r = rig({ reduced: true });
  r.clock.load({ result, window: [0, 400], autoplay: true });
  assert.equal(r.last().t, 400);
  assert.equal(r.last().playing, false);
  assert.equal(r.pending(), 0);
});

test('load can keep a position and play state (resize, row change)', () => {
  const r = rig();
  r.clock.load({ result, window: [0, 400], t: 123, playing: true });
  assert.equal(r.last().t, 123);
  assert.equal(r.last().playing, true);
  r.clock.load({ result, window: [0, 400], t: 9999, playing: false });
  assert.equal(r.last().t, 400);
});

test('destroy stops the loop and the listeners', () => {
  const r = rig();
  r.clock.load({ result, window: [0, 400], autoplay: true });
  r.clock.destroy();
  assert.equal(r.pending(), 0);
  assert.equal(r.listeners.visibilitychange, undefined);
  r.clock.play();
  assert.equal(r.pending(), 0);
});

test('defaultWindow: the authored excerpt only while it hides nothing that matters', () => {
  const full = [0, 1100];
  // no excerpt authored, or the excerpt is the whole run: full, no control
  assert.deepEqual(defaultWindow({ full, want: null }), { window: full, excerpt: null, hidden: 0, view: 'full' });
  assert.equal(defaultWindow({ full, want: [0, 2000] }).excerpt, null);
  // an excerpt that hides nothing opens as the excerpt; the whole run is one click away
  const quiet = defaultWindow({ full, want: [0, 400], events: [50, 390], spans: [[100, 300]], touch: [[0, 1100]] });
  assert.deepEqual([quiet.window, quiet.excerpt, quiet.hidden, quiet.view], [[0, 400], [0, 400], 0, 'excerpt']);
  assert.deepEqual(defaultWindow({ full, want: [0, 400], pick: 'full' }).window, full);
  // a spike after the excerpt (2-3's steady cell at 1052 ms) opens the whole run
  const late = defaultWindow({ full, want: [0, 400], events: [50, 1051.9] });
  assert.deepEqual([late.window, late.hidden, late.view], [full, 1, 'full']);
  assert.deepEqual(defaultWindow({ full, want: [0, 400], events: [1051.9], pick: 'excerpt' }).window, [0, 400]);
  // a scored stretch cut by the excerpt (3-4 scores 200–1000 ms) opens the whole run
  assert.equal(defaultWindow({ full: [0, 1000], want: [200, 600], spans: [[200, 1000]] }).view, 'full');
  // an input that is on only outside the excerpt counts; one that overlaps it does not
  assert.equal(defaultWindow({ full, want: [0, 400], touch: [[600, 800]] }).view, 'full');
  assert.equal(defaultWindow({ full, want: [0, 400], touch: [[300, 800]] }).view, 'excerpt');
  // events outside the recorded run are ignored
  assert.equal(defaultWindow({ full, want: [0, 400], events: [1500] }).view, 'excerpt');
});
