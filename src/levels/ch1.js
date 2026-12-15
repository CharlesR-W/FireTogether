// Chapter 1 levels: one cell. See docs/INTERFACES.md §5 and docs/LEVEL-AUTHORS.md.
//
// 1-1 and 1-2 wire input lines to a fixed bare cell (the interface tutorial, then
// summation). 1-3 to 1-6 are channel levels: one fixed, editable cell on a bench with an
// electrode (and in 1-5 an input line); the player toggles channels from the same
// four-channel palette in every level. The channel cards describe only what each channel
// does to the voltage and when, so each level is a decision, not a word match:
//   1-2 three lines; only all three together may fire  -> each line at strength 1 (default 2 fails)
//   1-3 adapt to a long step, stay quiet when inhibition lifts   -> kca (kv3 tempts: "potassium"; t, h spoil)
//   1-4 starts as the 1-3 cell (kca): follow 200 Hz, never tire -> add kv3 AND remove kca
//   1-5 burst after 200 ms of deep inhibition only; single spikes; steady -> t only (h, kca, kv3 each fail)
//   1-6 beat by itself at a few Hz                               -> h + kca (h alone races)
// A channel sweep over all 16 subsets for each level is in the comment above that level
// (also: node scripts/enumerate.mjs <id>, which tries channel subsets on editable nodes).
// (Under a 0.5 ms pulse the trace is drawn at the spike top for the whole pulse, so spike
// width is read on the long step, not the pulse train.)
// The electrode's current pulses are used in 1-4 rather than an input line because a
// strength-3 AMPA input (2 ms decay) makes a Kv3 cell fire doublets (1-5 uses exactly that).

import { parts } from '../engine/parts/index.js';

const CH = ['kca', 'kv3', 't', 'h'];
const LEAD = 100; // ms of quiet before every stimulus in the channel levels

// ---------------------------------------------------------------------------
// shared pieces

const edge = (id, from, to, receptor, strength, extra = {}) =>
  ({ id, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });

// A bench: the editable cell, an electrode wired into it, optionally an input line.
function bench({ input = false } = {}) {
  const nodes = [
    { id: 'el', type: 'current', x: 150, y: input ? 110 : 180, fixed: true, port: 'I', sealed: true, label: 'electrode' },
    { id: 'cell', type: 'bare', x: 470, y: 180, fixed: true, port: 'cell', sealed: true, label: 'your cell', opts: { editable: true } },
  ];
  const edges = [edge('inj', 'el', 'cell', 'inject', 1, { fixed: true })];
  if (input) {
    nodes.push({ id: 'in', type: 'input', x: 150, y: 260, fixed: true, port: 'in', sealed: true, label: 'input' });
    edges.push(edge('syn', 'in', 'cell', 'ampa', 3, { fixed: true }));
  }
  return { nodes, edges };
}
const withChannels = (b, channels, opts) => {
  const c = structuredClone(b);
  const n = c.nodes.find((x) => x.id === 'cell');
  if (channels) n.channels = channels;
  if (opts) n.opts = { ...n.opts, ...opts };
  return c;
};
const channelsOf = (build, id) => build?.nodes?.find((n) => n.id === id)?.channels || [];

const channelPalette = {
  cells: [], receptors: [], channels: CH,
  stp: false, rules: [], delays: [], drugs: [],
  max: { cells: 0, edges: 0 },
};

const hz = (n, ms) => Math.round((n * 1000) / ms);
const mv = (x) => `${Math.round(x)}`.replace('-', '−') + ' mV';
const vAt = (r, id, t) => r.nodes[id].v[Math.min(r.nodes[id].v.length - 1, Math.round(t / r.dt))];

// Typical (median) spike width in ms from t0 on: the time the trace sits at the drawn spike
// top (+20 mV). A Kv3 spike's 0.3 ms is drawn 0.2-0.5 ms wide depending on where it falls
// between samples, so one spike is a poor sample; the median is 0.3. Null if no spike.
function spikeWidth(r, m, id, t0 = 0) {
  const v = r.nodes[id].v, sdt = r.t[1] - r.t[0], runs = [];
  let n = 0;
  for (let i = Math.round(t0 / sdt); i < v.length; i++) {
    if (Math.abs(v[i] - 20) < 1e-3) n++;
    else if (n) { runs.push(n); n = 0; }
  }
  if (!runs.length) return null;
  runs.sort((a, b) => a - b);
  return Math.round(runs[runs.length >> 1] * sdt * 10) / 10;
}

// T-type channels ready to open (fraction recovered from inactivation), recomputed from the
// voltage trace with the T-type part's own equations (src/engine/spiking.js, slow states).
function tReady(r, id) {
  const T = parts.t.params, v = r.nodes[id].v, t = r.t, out = new Float64Array(v.length);
  let x = 1 / (1 + Math.exp((v[0] - T.hVhalf) / T.hk));
  for (let k = 0; k < v.length; k++) {
    const hinf = 1 / (1 + Math.exp((Math.min(v[k], -40) - T.hVhalf) / T.hk));
    const tau = T.tauIn + (T.tauDe - T.tauIn) * hinf;
    x = hinf + (x - hinf) * Math.exp(-(k ? t[k] - t[k - 1] : 0) / tau);
    out[k] = x;
  }
  return out;
}

// Fails if the cell fired before the stimulus began (it should wait for input).
function restless(r, m, id, t1 = LEAD) {
  if (m.count(r, id, 0, t1) === 0) return null;
  return { id: 'restless', text: 'It fires before anything has arrived. This client wants a cell that waits for input.' };
}

const verdict = (readouts, fail) => ({ pass: !fail, readouts, fail });

// ---------------------------------------------------------------------------
// 1-1 Threshold (interface tutorial)
//
// One input spike through AMPA: strength 1 -> ~-59 mV, 2 (the default) -> ~-54 mV, 3 -> spike.

const threshStart = {
  nodes: [
    { id: 'in', type: 'input', x: 170, y: 180, fixed: true, port: 'in', label: 'input' },
    { id: 'cell', type: 'bare', x: 500, y: 180, fixed: true, port: 'cell', sealed: 'out', label: 'cell' },
  ],
  edges: [],
};

function checkFollow(times) {
  return (r, { m, ports }) => {
    const c = ports.cell;
    const hit = times.filter((t) => m.count(r, c, t, t + 10) > 0).length;
    const n = m.count(r, c);
    const peak = m.peakV(r, c);
    const ok = n === times.length && hit === times.length;
    const readouts = [
      { label: 'resting voltage', value: `${mv(vAt(r, c, times[0] - 5))}` },
      { label: 'highest voltage', value: n ? 'spike (+20 mV)' : `${mv(peak)}` },
      ...(n ? [{ label: 'spike width', value: `${spikeWidth(r, m, c)} ms` }] : []),
      { label: 'spikes out', value: `${n} of ${times.length}`, ok },
    ];
    let fail = null;
    if (!n && peak < -64) fail = { id: 'no-input', text: 'The voltage never moves: nothing reaches the cell yet. Connect the input line to it.' };
    else if (!n) fail = { id: 'too-weak', text: `Each input lifts the voltage from −65 mV to about ${mv(peak)} and it sinks back. Threshold is near −50 mV, and it was never reached.` };
    else if (!ok) fail = { id: 'mismatch', text: 'The cell should answer each input spike with one spike of its own.' };
    return verdict(readouts, fail);
  };
}

const threshTest = (name, times, dur) => ({
  name,
  stimulus: { duration: dur, inputs: { in: { kind: 'spikes', times } } },
  check: checkFollow(times),
  scope: { show: ['in', 'cell'], mode: 'voltage', window: [0, dur] },
});

const threshRef = { nodes: threshStart.nodes, edges: [edge('e1', 'in', 'cell', 'ampa', 3)] };

const threshold = {
  id: '1-1',
  title: 'Threshold',
  engine: 'spiking',
  client: 'Neocortex, layer 4',
  job: 'A line from the thalamus has been laid next to this cell. Make the cell fire one spike for every spike that arrives on the line.',
  palette: { cells: [], receptors: ['ampa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 0, edges: 1 } },
  start: threshStart,
  tests: [threshTest('one spike', [30], 120), threshTest('three spikes', [30, 110, 190], 260)],
  view: null,
  hints: [
    'Drag from the input line to the cell to make a synapse, press Run, and watch the cell\'s voltage on the scope.',
    'A spike is all or none. A bump that stops short of threshold (about −50 mV) fades away; make the synapse stronger.',
  ],
  reveal: {
    title: 'How it works: the action potential',
    text: 'Below threshold an input leaves a bump that fades; at threshold sodium channels open, sodium rushes in and the voltage shoots up, and within a millisecond potassium flowing out brings it back down. So the spike is all or none: a stronger input does not make a bigger spike, only a spike where there was none, or (later) more of them. Hodgkin and Huxley worked this out on the squid giant axon and published it in 1952. The game skips the sodium and potassium and draws each spike as a flat-topped blip, 1 ms long in this bare cell.',
  },
  unlocks: [],
  notebook: [
    { id: '1-1-a',
      text: 'A neuron rests near {0} and fires when it reaches about {1}.',
      blanks: [
        { answer: '−65 mV', options: ['−90 mV', '−65 mV', '−20 mV', '0 mV'] },
        { answer: '−50 mV', options: ['−65 mV', '−50 mV', '0 mV', '+20 mV'] },
      ],
      card: { q: 'Typical resting potential and spike threshold of a neuron?', a: 'About −65 mV at rest, threshold about −50 mV' } },
    { id: '1-1-b',
      text: 'An input too weak to reach threshold gives {0}.',
      blanks: [{ answer: 'no spike, only a fading bump', options: ['a smaller spike', 'no spike, only a fading bump', 'a slower spike'] }],
      card: { q: 'What does "all or none" mean for a spike?', a: 'Past threshold a full-size spike; below it, none (spike size does not carry the input\'s size)' } },
    { id: '1-1-d', told: true,
      text: 'The spike\'s rising phase is {0} flowing in; the fall is {1} flowing out.',
      blanks: [
        { answer: 'sodium', options: ['sodium', 'potassium', 'chloride', 'calcium'] },
        { answer: 'potassium', options: ['sodium', 'potassium', 'chloride', 'calcium'] },
      ],
      card: { q: 'Which ions make the rise and fall of the action potential?', a: 'Sodium in (rise), potassium out (fall)' } },
  ],
  experiment: {
    id: '1-1-x',
    label: 'synapse one step weaker (strength 2)',
    question: 'In the brain\'s version, the synapse is made one step weaker. The cell…',
    options: ['fires a smaller spike', 'fires a later spike', 'does not fire, the bump fades', 'fires twice'], answer: 2,
    build: { nodes: threshStart.nodes, edges: [edge('e1', 'in', 'cell', 'ampa', 2)] },
    test: 0,
    readout(r, { m, ports }) {
      const n = m.count(r, ports.cell);
      return [{ label: 'highest voltage', value: n ? 'spike (+20 mV)' : `${mv(m.peakV(r, ports.cell))}` }];
    },
    after: 'The bump rose most of the way and fell back. There is no half-sized spike: the input either reaches threshold or it does not.',
    card: { q: 'Can a weaker input make a smaller action potential?', a: 'No: it gives a sub-threshold bump or nothing' },
  },
  reference: threshRef,
  wrong: [
    { name: 'no synapse', build: threshStart, failId: 'no-input' },
    { name: 'default strength', build: { nodes: threshStart.nodes, edges: [edge('e1', 'in', 'cell', 'ampa', 2)] }, failId: 'too-weak' },
    { name: 'weakest', build: { nodes: threshStart.nodes, edges: [edge('e1', 'in', 'cell', 'ampa', 1)] }, failId: 'too-weak' },
  ],
};

// ---------------------------------------------------------------------------
// 1-2 Add it up (summation and the membrane time constant)
//
// Three lines, one spike each. Bare cell, peak voltage (S = spike):
//   strength 1: alone -59, any two together -53, all three S for spreads up to 8 ms,
//     -50.1 at 10 ms, -54 at 30 ms.   strength 2: alone -54, two together S.
//   1+1+2: B+C or A+C together S.   Only 1+1+1 passes (the default 2+2+2 fires on pairs).
//   1+1+1 with opts.tauM 5 (experiment): the three within 6 ms peak at -55, no spike.

const LINES = ['A', 'B', 'C'];
const sumStart = {
  nodes: [
    { id: 'A', type: 'input', x: 170, y: 80, fixed: true, port: 'A', label: 'line A' },
    { id: 'B', type: 'input', x: 170, y: 180, fixed: true, port: 'B', label: 'line B' },
    { id: 'C', type: 'input', x: 170, y: 280, fixed: true, port: 'C', label: 'line C' },
    { id: 'cell', type: 'bare', x: 500, y: 180, fixed: true, port: 'cell', sealed: 'out', label: 'cell' },
  ],
  edges: [],
};
const sumBuild = (...ss) => ({
  nodes: sumStart.nodes,
  edges: LINES.map((k, i) => ss[i] && edge(`e${k}`, k, 'cell', 'ampa', ss[i])).filter(Boolean),
});
const linesIn = (build, c) => new Set((build.edges || []).filter((e) => e.to === c && LINES.includes(e.from)).map((e) => e.from));
const spikesInputs = (times) => Object.fromEntries(Object.entries(times).map(([k, ts]) => [k, { kind: 'spikes', times: ts }]));

// all three lines, at the given offsets after 30 ms; the cell should fire once
function allThree(name, offsets) {
  const times = Object.fromEntries(LINES.map((k, i) => [k, [30 + offsets[i]]]));
  const dur = 140;
  return {
    name,
    stimulus: { duration: dur, inputs: spikesInputs(times) },
    check(r, { m, ports, build }) {
      const c = ports.cell;
      const n = m.count(r, c);
      const peak = m.peakV(r, c);
      const k = linesIn(build, c).size;
      const readouts = [
        { label: 'spread of arrivals', value: `${offsets[2] - offsets[0]} ms` },
        { label: 'highest voltage', value: n ? 'spike' : `${mv(peak)}` },
        { label: 'spikes out', value: `${n}`, ok: n === 1 },
      ];
      let fail = null;
      if (n === 0 && k < 3) fail = { id: 'missing-line', text: `Only ${k} of the three lines reach${k === 1 ? 'es' : ''} the cell. The job counts on all three.` };
      else if (n === 0) fail = { id: 'too-weak', text: `The three bumps pile up only to about ${mv(peak)}, short of threshold (−50 mV).` };
      else if (n > 1) fail = { id: 'too-many', text: 'The three together should give one spike, not several.' };
      return verdict(readouts, fail);
    },
    scope: { show: [...LINES, 'cell'], mode: 'voltage', window: [0, dur] },
  };
}

// each line alone, then each pair together: the cell must stay silent throughout
const SOLO = [['A', 30], ['B', 110], ['C', 190]];
const PAIRS = [['A', 'B', 270], ['B', 'C', 350], ['A', 'C', 430]];
const pairsTest = {
  name: 'one or two at a time',
  stimulus: {
    duration: 510,
    inputs: spikesInputs(Object.fromEntries(LINES.map((k) => [k, [
      ...SOLO.filter(([x]) => x === k).map(([, t]) => t),
      ...PAIRS.filter(([a, b]) => a === k || b === k).map(([, , t]) => t),
    ]]))),
  },
  check(r, { m, ports }) {
    const c = ports.cell;
    const seg = (t) => ({ n: m.count(r, c, t, t + 80), peak: m.peakV(r, c, t, t + 80) });
    const solo = SOLO.map(([k, t]) => ({ k, ...seg(t) }));
    const pairs = PAIRS.map(([a, b, t]) => ({ k: `${a} with ${b}`, ...seg(t) }));
    const n = m.count(r, c);
    const show = (xs) => (xs.some((x) => x.n) ? 'spike' : `up to ${mv(Math.max(...xs.map((x) => x.peak)))}`);
    // how fast line A's bump fades: time from its peak to a third (1/e) of its height
    let fade = '—';
    if (!solo[0].n) {
      const v = r.nodes[c].v, dt = r.dt, i0 = Math.round(30 / dt), i1 = Math.round(110 / dt);
      let ip = i0;
      for (let i = i0; i < i1; i++) if (v[i] > v[ip]) ip = i;
      const rest = v[i0 - 1], h = v[ip] - rest;
      if (h > 1) {
        let j = ip;
        while (j < i1 && v[j] - rest > h / Math.E) j++;
        fade = `${Math.round((j - ip) * dt)} ms`;
      }
    }
    const readouts = [
      { label: 'one line alone', value: show(solo) },
      { label: 'two together', value: show(pairs) },
      { label: 'a bump fades to a third in', value: fade },
      { label: 'spikes out', value: `${n}`, ok: n === 0 },
    ];
    let fail = null;
    const lone = solo.find((x) => x.n), pair = pairs.find((x) => x.n);
    if (lone) fail = { id: 'fires-alone', text: `Line ${lone.k} on its own fires the cell. No single line should be enough.` };
    else if (pair) fail = { id: 'fires-two', text: `Two lines together already reach threshold (${pair.k}). All three would get there too, but so do two: each line must carry less, so that only all three together are enough.` };
    return verdict(readouts, fail);
  },
  scope: { show: [...LINES, 'cell'], mode: 'voltage', window: [0, 510] },
};

const spreadTest = {
  name: 'spread over 30 ms',
  stimulus: { duration: 160, inputs: spikesInputs({ A: [30], B: [45], C: [60] }) },
  check(r, { m, ports }) {
    const c = ports.cell;
    const n = m.count(r, c);
    const readouts = [
      { label: 'spread of arrivals', value: '30 ms' },
      { label: 'highest voltage', value: n ? 'spike' : `${mv(m.peakV(r, c))}` },
      { label: 'spikes out', value: `${n}`, ok: n === 0 },
    ];
    return verdict(readouts, n ? { id: 'fires-apart', text: 'The cell fires even though the three inputs straggled in over 30 ms.' } : null);
  },
  scope: { show: [...LINES, 'cell'], mode: 'voltage', window: [0, 160] },
};

const addItUp = {
  id: '1-2',
  title: 'Add it up',
  engine: 'spiking',
  client: 'Neocortex, layer 5',
  job: 'Three lines, A, B and C. Fire one spike when all three arrive within 6 ms of one another. Stay silent when only one or two arrive, or when the three straggle in over 30 ms.',
  palette: { cells: [], receptors: ['ampa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 0, edges: 3 } },
  start: sumStart,
  tests: [
    allThree('all three together', [0, 0, 0]),
    allThree('within 6 ms', [0, 3, 6]),
    pairsTest,
    spreadTest,
  ],
  view: null,
  hints: [
    'Watch the test "one or two at a time": how far does one line lift the cell, and how far do two? Threshold is about 15 mV above rest.',
    'Two bumps add only if the second lands before the first has leaked away. Make each line weak enough that two together stay short of threshold, so it takes all three.',
  ],
  reveal: {
    title: 'How it works: the membrane time constant',
    text: 'Charge from an input is stored on the membrane and leaks back out over the membrane time constant, about 20 ms in a typical cortical cell: the bump you saw fell to a third of its height in about that time. A second input that lands while the first is still there adds to it; one that comes much later finds it gone. How many inputs it takes depends on how much each one carries. Real single synapses are much weaker than these: one input usually moves a cortical cell by well under a millivolt, so dozens must coincide to fire it. Adding inputs from different synapses is spatial summation, and from one synapse firing repeatedly temporal summation; a cell does both, over the same window.',
  },
  unlocks: [],
  notebook: [
    { id: '1-2-a',
      text: 'A cell\'s membrane forgets an input over about {0}, its membrane time constant.',
      blanks: [{ answer: '20 ms', options: ['0.2 ms', '20 ms', '2 s', '20 s'] }],
      card: { q: 'Typical membrane time constant of a cortical neuron?', a: 'About 10–30 ms (~20 ms)' } },
    { id: '1-2-b',
      text: 'Inputs too weak to fire the cell alone add up only if they arrive {0}.',
      blanks: [{ answer: 'before the earlier bumps have leaked away', options: ['in any order, at any time', 'before the earlier bumps have leaked away', 'exactly together, to the microsecond'] }],
      card: { q: 'When do sub-threshold inputs sum to fire a neuron?', a: 'When they arrive close enough together that earlier bumps have not yet leaked away (within the membrane time constant, ~20 ms)' } },
    { id: '1-2-c',
      text: 'The weaker each synapse, the {0} inputs must arrive together to fire the cell.',
      blanks: [{ answer: 'more', options: ['more', 'fewer', 'same number of'] }],
      card: { q: 'How does synapse strength set how many coincident inputs a neuron needs?', a: 'Weaker synapses: more inputs must coincide to reach threshold' } },
  ],
  experiment: {
    id: '1-2-x',
    label: 'a leakier membrane (time constant 5 ms, not 20)',
    question: 'In the brain\'s version, the membrane is made four times leakier: it forgets in 5 ms instead of 20. All three inputs within 6 ms now…',
    options: ['still fire it', 'no longer fire it', 'fire it twice'], answer: 1,
    build: withChannels(sumBuild(1, 1, 1), undefined, { tauM: 5 }),
    test: 1,
    readout(r, { m, ports }) {
      const n = m.count(r, ports.cell);
      return [{ label: 'spikes out', value: `${n}` }, { label: 'highest voltage', value: n ? 'spike' : `${mv(m.peakV(r, ports.cell))}` }];
    },
    after: 'The first bumps drain away before the last arrives. A short time constant makes a cell a strict coincidence detector; cells in the auditory brainstem that compare the timing of the two ears have time constants near a millisecond.',
    card: { q: 'What does a shorter membrane time constant do to summation?', a: 'Narrows the window: inputs must arrive closer together' },
  },
  reference: sumBuild(1, 1, 1),
  wrong: [
    { name: 'default strengths', build: sumBuild(2, 2, 2), failId: 'fires-two' },
    { name: 'all at strength 3', build: sumBuild(3, 3, 3), failId: 'fires-alone' },
    { name: 'one line a step stronger', build: sumBuild(1, 1, 2), failId: 'fires-two' },
    { name: 'only two lines', build: sumBuild(1, 1, 0), failId: 'missing-line' },
  ],
};

// ---------------------------------------------------------------------------
// 1-3 Slow down (adaptation; kca -> pyr)
//
// Step 2 rheobase, 100-900 ms. Opening rate = 1 / first interval; end rate = last 400 ms.
// Then 200 ms of -1.5 and release.
//   none 59 -> 55 Hz (no-adapt)   kca 41 -> 10 Hz, settles ~250 ms (pass)   kv3 79 -> 78 (no-adapt)
//   t (no-adapt; rebound)   kca+kv3 52 -> 10 (pass)   kca+t (rebound: 4-spike burst)
//   anything with h (restless)

function stepRates(r, m, c) {
  const s = m.spikesOf(r, c, LEAD, 900);
  const isi = s.slice(1).map((t, i) => t - s[i]);
  const first = isi.length ? Math.round(1000 / isi[0]) : 0;
  const late = hz(m.count(r, c, 500, 900), 400);
  let settle = null;
  if (isi.length > 2) {
    const fin = isi[isi.length - 1], k = isi.findIndex((x) => x >= isi[0] + 0.9 * (fin - isi[0]));
    if (k >= 0) settle = Math.round((s[k + 1] - LEAD) / 10) * 10;
  }
  return { first, late, settle };
}

const stepAdapt = {
  name: 'long step',
  stimulus: { duration: 900, inputs: { I: { kind: 'current', amp: 2, start: LEAD, end: 900 } } },
  check(r, { m, ports, build }) {
    const c = ports.cell;
    const { first, late, settle } = stepRates(r, m, c);
    const ok = late > 0 && late <= first / 2;
    const readouts = [
      { label: 'first interval', value: `${first} Hz` },
      { label: 'last 400 ms', value: `${late} Hz`, ok },
      { label: 'slowing took', value: settle != null && late <= 0.75 * first ? `about ${settle} ms` : '—' },
    ];
    const ch = channelsOf(build, c);
    const why = ch.includes('kv3')
      ? 'Kv3 acts only during each spike and is gone within a millisecond, so nothing carries over from one spike to the next.'
      : 'Nothing in this cell builds up as it fires, so it does not slow down.';
    const fail = restless(r, m, c)
      ?? (late > first / 2 ? { id: 'no-adapt', text: `It starts at ${first} Hz and is still at ${late} Hz at the end. ${why}` }
        : late === 0 ? { id: 'stops', text: 'It falls silent while the input is still on. It should keep firing, only slower.' } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 900] },
};

const inhRelease = (name, ms, failText) => ({
  name,
  stimulus: { duration: LEAD + ms + 300, inputs: { I: { kind: 'current', amp: -1.5, start: LEAD, end: LEAD + ms } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const n = m.count(r, c, LEAD + ms, LEAD + ms + 300);
    const readouts = [{ label: 'spikes after release', value: `${n}`, ok: n === 0 }];
    return verdict(readouts, restless(r, m, c) ?? (n ? { id: 'rebound', text: failText } : null));
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, LEAD + ms + 300] },
});

const slowDown = {
  id: '1-3',
  title: 'Slow down',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'Our main cell. To a long steady input: start fast, then settle to half that opening rate or less, but do not stop. When an inhibition lifts and nothing else arrives, stay quiet.',
  palette: channelPalette,
  start: bench(),
  tests: [stepAdapt, inhRelease('inhibition lifts', 200, 'When the inhibition ends the cell fires a burst, though nothing has arrived.')],
  view: null,
  hints: [
    'Click the cell to change its channels. It needs a memory of its own recent spikes: a brake that builds up as it fires and wears off over hundreds of milliseconds.',
    'Of the two potassium channels, one is gone within a millisecond of each spike; the other is opened by calcium that piles up spike by spike.',
  ],
  reveal: {
    title: 'How cortex does it: the regular-spiking pyramidal cell',
    text: 'Each spike lets a little calcium into the cell, and calcium opens potassium channels that pull the voltage down. The calcium is cleared over a few hundred milliseconds, so during a long input the brake builds up and the firing slows: spike-frequency adaptation. Most cortical pyramidal cells do this, which means they report the start of a stimulus more loudly than its continuation. Real cells use several adapting currents, with time constants from tens of milliseconds to seconds.',
  },
  unlocks: ['pyr'],
  notebook: [
    { id: '1-3-a', told: true,
      text: 'Potassium channels opened by {0} make a cell slow down during a long input.',
      blanks: [{ answer: 'calcium', options: ['sodium', 'calcium', 'chloride', 'glutamate'] }],
      card: { q: 'What causes spike-frequency adaptation in pyramidal cells?', a: 'Calcium-activated potassium channels, among other currents (calcium enters with each spike)' } },
    { id: '1-3-b',
      text: 'Adaptation builds up over {0}.',
      blanks: [{ answer: 'hundreds of ms', options: ['about 1 ms', 'about 10 ms', 'hundreds of ms', 'minutes'] }],
      card: { q: 'Timescale of spike-frequency adaptation?', a: 'About 100 ms to a second' } },
    { id: '1-3-c',
      text: 'An adapting cell signals the {0} of a steady input most loudly.',
      blanks: [{ answer: 'start', options: ['start', 'middle', 'end'] }],
      card: { q: 'Which part of a steady stimulus does an adapting neuron report most strongly?', a: 'Its onset (the change)' } },
  ],
  experiment: {
    id: '1-3-x',
    label: 'K(Ca) channels removed',
    question: 'In the brain\'s version, the calcium-activated potassium channels are blocked. During the long step the cell…',
    options: ['stops firing', 'barely slows down', 'slows down even more', 'fires in bursts'], answer: 1,
    build: withChannels(bench(), []),
    test: 0,
    readout(r, { m, ports }) {
      const { first, late } = stepRates(r, m, ports.cell);
      return [{ label: 'first interval', value: `${first} Hz` }, { label: 'last 400 ms', value: `${late} Hz` }];
    },
    after: 'In this model K(Ca) is the cell\'s only brake, so without it the cell hardly slows. Real pyramidal cells have other adapting currents as well, so blocking this one reduces adaptation rather than abolishing it.',
    card: { q: 'What happens to a pyramidal cell\'s firing if its calcium-activated K channels are blocked?', a: 'It adapts less, since one brake on its firing is gone' },
  },
  reference: withChannels(bench(), ['kca']),
  wrong: [
    { name: 'no channels', build: withChannels(bench(), []), failId: 'no-adapt' },
    { name: 'Kv3 (the other potassium channel)', build: withChannels(bench(), ['kv3']), failId: 'no-adapt' },
    { name: 'HCN (fires alone)', build: withChannels(bench(), ['h']), failId: 'restless' },
    { name: 'K(Ca) and HCN', build: withChannels(bench(), ['kca', 'h']), failId: 'restless' },
    { name: 'K(Ca) and T-type', build: withChannels(bench(), ['kca', 't']), failId: 'rebound' },
  ],
};

// ---------------------------------------------------------------------------
// 1-4 Keep up (Kv3 -> pv)
//
// The cell starts as the 1-3 cell (K(Ca) fitted): the player must add Kv3 and take K(Ca) out.
// 20 current pulses (0.5 ms, 80 rheobase, ~30 mV each) at 200 Hz; then a step of 3 rheobase.
//   pulses followed: none 15/20, kca 12, t 15, kv3 20, kca+kv3 20, kv3+t 20
//   step opening -> late rate: kv3 120 -> 130 Hz, kca+kv3 60 -> 30 (tires), kca 50 -> 25
//   anything with h: restless.   Spike width (median): 1 ms, 0.3 ms with Kv3.
//   Bare refractoriness: tref 2 ms plus a 10 mV threshold jump decaying over 15 ms; Kv3: 1 ms, 1 mV over 2 ms.

const PULSE_HZ = 200, NPULSE = 20;
const pulseTimes = Array.from({ length: NPULSE }, (_, k) => LEAD + (k * 1000) / PULSE_HZ);
const answered = (r, m, c) => pulseTimes.filter((t) => m.count(r, c, t, t + 3) > 0).length;

const fastTrain = {
  name: '200 Hz pulses',
  stimulus: { duration: 260, inputs: { I: { kind: 'steps', steps: pulseTimes.map((t) => [t, t + 0.5, 80]) } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const hit = answered(r, m, c);
    const n = m.count(r, c, LEAD, 260);
    const readouts = [
      { label: 'pulses answered', value: `${hit} of ${NPULSE}`, ok: hit >= NPULSE - 1 && n <= NPULSE + 1 },
      { label: 'spikes out', value: `${n}` },
    ];
    const fail = restless(r, m, c)
      ?? (hit < NPULSE - 1 ? { id: 'falls-behind', text: `It answers the first few pulses, then misses many (${NPULSE - hit} of ${NPULSE}): after each spike this cell stays hard to fire for over 10 ms while its sodium channels recover (its refractory period), so a pulse 5 ms later often falls short.` }
        : n > NPULSE + 1 ? { id: 'extra', text: 'It fires extra spikes between the pulses.' } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [80, 220] },
};

const strongStep = {
  name: 'long strong step',
  stimulus: { duration: 700, inputs: { I: { kind: 'current', amp: 3, start: LEAD, end: 700 } } },
  check(r, { m, ports, build }) {
    const c = ports.cell;
    const early = hz(m.count(r, c, LEAD, LEAD + 100), 100), late = hz(m.count(r, c, 500, 700), 200);
    const ok = late >= 0.75 * early && early > 0;
    const w = spikeWidth(r, m, c, LEAD);
    const readouts = [
      { label: 'first 100 ms', value: `${early} Hz` },
      { label: 'last 200 ms', value: `${late} Hz`, ok },
      { label: 'spike width', value: w == null ? '—' : `${w} ms` },
    ];
    const brake = channelsOf(build, c).includes('kca')
      ? 'Something in the cell builds up with each spike and holds it back.'
      : 'Something builds up as it fires and holds it back.';
    const fail = restless(r, m, c)
      ?? (!ok ? { id: 'tires', text: `It opens at ${early} Hz but has slowed to ${late} Hz by the end. ${brake}` } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 300] },
};

const keepUp = {
  id: '1-4',
  title: 'Keep up',
  engine: 'spiking',
  client: 'Hippocampus, CA1',
  job: 'We have been sent a copy of the slowing cell from 1-3. We need one that answers brief electrode pulses arriving 200 a second with one spike each (at least 19 of 20), and on a long strong input fires flat out without slowing (its rate at the end at least three quarters of its opening rate). Quiet when nothing arrives.',
  palette: channelPalette,
  start: withChannels(bench(), ['kca']),
  tests: [fastTrain, strongStep],
  view: null,
  hints: [
    'At 200 Hz there are 5 ms between pulses. Zoom in on the scope: how long does each spike last, and how soon after it can the cell fire again?',
    'The spike must end quickly, and the cell must carry no brake that builds up over many spikes. One channel to add, one to take away.',
  ],
  reveal: {
    title: 'How the brain does it: the fast-spiking PV basket cell',
    text: 'Kv3 potassium channels open and close within a fraction of a millisecond, so each spike is narrow (about 0.3 ms at half height in real PV cells, against roughly 1 ms in a pyramidal cell) and the cell is ready again almost at once. PV basket cells use this to follow inputs at 200 Hz or more and, driven hard and steadily, to keep firing at well over 100 Hz with little slowing, and so deliver fast, precisely timed inhibition. Real PV cells also have a short membrane time constant, about 10 ms; the PV cell this level unlocks has one too.',
  },
  unlocks: ['pv'],
  notebook: [
    { id: '1-4-a',
      text: 'With {0} channels each spike ends within a fraction of a millisecond, and the cell can fire again almost at once.',
      blanks: [{ answer: 'Kv3', options: ['Kv3', 'K(Ca)', 'HCN', 'T-type Ca'] }],
      card: { q: 'Which channel lets fast-spiking PV interneurons fire at hundreds of Hz?', a: 'Kv3 (fast potassium) channels: narrow spikes, quick recovery' } },
    { id: '1-4-b',
      text: 'A fast-spiking cell can follow input at {0}.',
      blanks: [{ answer: '200 Hz or more', options: ['about 5 Hz', 'about 20 Hz', '200 Hz or more'] }],
      card: { q: 'How fast an input train can a fast-spiking PV interneuron follow, one spike per input?', a: '200 Hz or more' } },
    { id: '1-4-c',
      text: 'A calcium-driven potassium brake makes a fast cell {0}.',
      blanks: [{ answer: 'slow down during a long input', options: ['slow down during a long input', 'fire faster', 'miss only the first input'] }],
      card: { q: 'What does a calcium-activated potassium brake do to a fast-spiking cell during a long strong input?', a: 'Makes it slow down; fast-spiking PV cells show little such adaptation' } },
  ],
  experiment: {
    id: '1-4-x',
    label: 'Kv3 channels removed',
    question: 'In the brain\'s version, the Kv3 channels are blocked. At 200 Hz the cell…',
    options: ['still answers every pulse', 'misses many pulses', 'fires two spikes per pulse', 'stops at once'], answer: 1,
    build: withChannels(bench(), []),
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'pulses answered', value: `${answered(r, m, ports.cell)} of ${NPULSE}` }];
    },
    after: 'Its spikes widen to 1 ms and, more to the point, after each one it stays hard to fire for over 10 ms while its sodium channels recover, so it skips pulses. Blocking Kv3 in real fast-spiking cells broadens their spikes and cuts their top firing rate in the same way.',
    card: { q: 'What happens to a fast-spiking cell when its Kv3 channels are blocked?', a: 'Spikes widen and it can no longer follow high-frequency input' },
  },
  reference: withChannels(bench(), ['kv3']),
  wrong: [
    { name: 'as sent (K(Ca))', build: withChannels(bench(), ['kca']), failId: 'falls-behind' },
    { name: 'K(Ca) removed only', build: withChannels(bench(), []), failId: 'falls-behind' },
    { name: 'Kv3 added, K(Ca) kept', build: withChannels(bench(), ['kca', 'kv3']), failId: 'tires' },
    { name: 'Kv3 and HCN', build: withChannels(bench(), ['kv3', 'h']), failId: 'restless' },
  ],
};

// ---------------------------------------------------------------------------
// 1-5 Rebound (T-type Ca -> relay)
//
// Inhibition then release (spikes after; lowest V; T-type ready at release, from tReady):
//   -1.5 for 200 ms: t bursts 5 (-88 mV, 84 % ready), kca+t 4, kv3+t 7; nothing without t.
//   -1.5 for 20 ms: -78 mV, 12 % ready, nothing fires.  -0.5 for 200 ms: -71 mV, 18 %, nothing.
// 20 Hz input through a fixed AMPA 3 synapse: every set relays every input, but Kv3 answers
// each with two spikes (ready again ~1 ms later while the 2 ms AMPA current still pushes).
// Steady drive 1.5 rheobase: rate first 100 ms -> last 300 ms: none, t 40 -> 40, kv3+t 50 -> 53,
// anything with kca 20 -> 3 (tires).  Anything with h fires on its own: restless.
// So only t passes; HCN is the tempting wrong answer (its card says it helps a cell rebound).

const relayTest = {
  name: 'awake: relay',
  stimulus: { duration: 600, inputs: { in: { kind: 'regular', hz: 20, start: LEAD, end: 600 } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const f = m.followRatio(r, c, ports.in, LEAD, 600, 5);
    const per = m.count(r, c, LEAD, 600) / Math.max(1, m.count(r, ports.in, LEAD, 600));
    const readouts = [
      { label: 'inputs passed on', value: `${Math.round(f * 100)} %`, ok: f >= 0.9 },
      { label: 'spikes per input', value: `${Math.round(per * 10) / 10}`, ok: per <= 1.1 },
    ];
    const fail = restless(r, m, c)
      ?? (f < 0.9 ? { id: 'no-relay', text: 'It drops inputs that it should pass on.' }
        : per > 1.1 ? { id: 'doublets', text: 'It answers inputs with two spikes each: after a spike it is ready to fire again within about a millisecond, while the input is still pushing.' } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['in', 'cell'], mode: 'voltage', window: [0, 400] },
};

const steadyDrive = {
  name: 'awake: steady drive',
  stimulus: { duration: 900, inputs: { I: { kind: 'current', amp: 1.5, start: LEAD, end: 900 } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const early = hz(m.count(r, c, LEAD, LEAD + 100), 100), late = hz(m.count(r, c, 600, 900), 300);
    const ok = early > 0 && late >= 0.75 * early;
    const readouts = [{ label: 'first 100 ms', value: `${early} Hz` }, { label: 'last 300 ms', value: `${late} Hz`, ok }];
    const fail = restless(r, m, c)
      ?? (!ok ? { id: 'tires', text: `Under a steady drive it opens at ${early} Hz and slows to ${late} Hz. Something builds up as it fires and holds it back.` } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 900] },
};

// An inhibition of the given depth and length, then release. burst: whether the end must be
// answered with a burst of 3 or more (else: no spikes at all).
function inhibition(name, amp, ms, burst) {
  const t0 = LEAD + ms;
  return {
    name,
    stimulus: { duration: t0 + 300, inputs: { I: { kind: 'current', amp, start: LEAD, end: t0 } } },
    check(r, { m, ports, build }) {
      const c = ports.cell;
      const n = m.count(r, c, t0, t0 + 60), after = m.count(r, c, t0, t0 + 300);
      const hasT = channelsOf(build, c).includes('t');
      const ready = hasT ? tReady(r, c)[Math.round(t0 / (r.t[1] - r.t[0]))] : null;
      const readouts = [
        { label: 'lowest voltage', value: mv(m.minV(r, c, LEAD, t0)) },
        { label: 'T-type channels ready at release', value: hasT ? `${Math.round(ready * 100)} %` : 'none fitted' },
      ];
      let fail = restless(r, m, c);
      if (burst) {
        const b = m.bursts(r, c, t0, t0 + 60, 12)[0];
        const ok = !!b && b.n >= 3;
        readouts.push({ label: 'spikes on release', value: `${n}` }, { label: 'burst of 3 or more', value: ok ? 'yes' : 'no', ok });
        if (!fail && !ok) fail = n
          ? { id: 'weak-burst', text: `It fires ${n === 1 ? 'a single spike' : 'a couple of spikes'} when the inhibition ends, not a burst.` }
          : { id: 'no-burst', text: 'When the long inhibition ends the cell just drifts back to rest. It should answer with a burst.' };
      } else {
        readouts.push({ label: 'spikes after release', value: `${after}`, ok: after === 0 });
        if (!fail && after) fail = { id: 'rebound', text: `It fires after ${name}. Only a long, deep inhibition should be answered.` };
      }
      return verdict(readouts, fail);
    },
    scope: { show: ['cell'], mode: 'voltage', window: [0, t0 + 300] },
  };
}

const rebound = {
  id: '1-5',
  title: 'Rebound',
  engine: 'spiking',
  client: 'Visual pathway, between eye and cortex',
  job: 'Awake, answer each input with a single spike, and pass on a steady drive at a steady rate (at the end at least three quarters of the opening rate). After a long, deep inhibition (200 ms), answer its end with a burst of three or more spikes. A brief dip (20 ms), or a long but shallow inhibition, should pass without comment. Never fire on your own.',
  palette: channelPalette,
  start: bench({ input: true }),
  tests: [relayTest, steadyDrive, inhibition('long, deep inhibition', -1.5, 200, true), inhibition('a brief dip', -1.5, 20, false), inhibition('a long, shallow inhibition', -0.5, 200, false)],
  view: null,
  hints: [
    'The burst needs something that a long hyperpolarisation primes and a short one does not, which then gives a strong push once the inhibition ends.',
    'A calcium channel that is inactivated at rest and recovers only during a long hyperpolarisation. A channel that keeps the cell firing on its own spoils every test.',
  ],
  reveal: {
    title: 'How the thalamus does it: the relay cell\'s two modes',
    text: 'Awake and depolarised, a thalamic relay cell answers strong enough inputs with single spikes, passing them on to cortex. After a long hyperpolarisation, as in sleep, its T-type calcium channels recover from inactivation; when the inhibition ends they open, give a broad calcium spike, and a burst of sodium spikes rides on top. A brief dip does not leave them time to recover, and a shallow one does not pull the voltage low enough (they recover below about −75 mV). Jahnsen and Llinás described these two modes in 1984. Relay cells have HCN channels too, which help shape the rebound, but in this game HCN alone would keep the cell firing. The bursts, timed by inhibition from the thalamic reticular nucleus, help make the spindles and slow waves of sleep.',
  },
  unlocks: ['relay'],
  notebook: [
    { id: '1-5-a',
      text: 'A 20 ms dip is not enough: T-type calcium channels need about {0} of deep hyperpolarisation before they can fire a burst.',
      blanks: [{ answer: 'a hundred ms or so', options: ['1 ms', 'a hundred ms or so', '10 s'] }],
      card: { q: 'How long must a thalamic relay cell be hyperpolarised before it can rebound-burst?', a: 'About 100 ms or more (T-type channels de-inactivate)' } },
    { id: '1-5-b',
      text: 'Depolarised, a relay cell answers inputs {0}; released from long inhibition, it fires {1}.',
      blanks: [
        { answer: 'with single spikes', options: ['with single spikes', 'in bursts', 'not at all'] },
        { answer: 'a burst', options: ['a single spike', 'a burst', 'nothing'] },
      ],
      card: { q: 'What are the two firing modes of a thalamic relay cell?', a: 'Tonic (single spikes to strong enough inputs) when depolarised; burst after long hyperpolarisation' } },
    { id: '1-5-c', told: true,
      text: 'Thalamic relay cells fire mostly in bursts during {0}.',
      blanks: [{ answer: 'sleep', options: ['attentive waking', 'sleep', 'exercise'] }],
      card: { q: 'When are thalamic relay cells mostly in burst mode?', a: 'Slow-wave sleep (and drowsiness)' } },
  ],
  experiment: {
    id: '1-5-x',
    label: 'T-type calcium channels removed',
    question: 'In the brain\'s version, the T-type calcium channels are missing. After the long inhibition the cell…',
    options: ['bursts anyway', 'drifts back to rest without firing', 'fires constantly', 'fires a longer burst'], answer: 1,
    build: withChannels(bench({ input: true }), []),
    test: 2,
    readout(r, { m, ports }) { return [{ label: 'lowest voltage', value: mv(m.minV(r, ports.cell, LEAD, LEAD + 200)) }, { label: 'spikes on release', value: `${m.count(r, ports.cell, LEAD + 200, LEAD + 260)}` }]; },
    after: 'Nothing is left to rebound with. Relay cells in mice lacking the main thalamic T-type channel (Cav3.1) cannot fire these bursts, and the mice resist some experimentally induced absence seizures.',
    card: { q: 'What do thalamic relay cells lose without T-type calcium channels?', a: 'Rebound bursts (such mice also resist some experimentally induced absence seizures)' },
  },
  reference: withChannels(bench({ input: true }), ['t']),
  wrong: [
    { name: 'no channels', build: withChannels(bench({ input: true }), []), failId: 'no-burst' },
    { name: 'HCN (helps rebound)', build: withChannels(bench({ input: true }), ['h']), failId: 'restless' },
    { name: 'T-type and HCN', build: withChannels(bench({ input: true }), ['t', 'h']), failId: 'restless' },
    { name: 'K(Ca)', build: withChannels(bench({ input: true }), ['kca']), failId: 'no-burst' },
    { name: 'T-type and K(Ca)', build: withChannels(bench({ input: true }), ['t', 'kca']), failId: 'tires' },
    { name: 'T-type and Kv3', build: withChannels(bench({ input: true }), ['t', 'kv3']), failId: 'doublets' },
    { name: 'T-type, K(Ca) and Kv3', build: withChannels(bench({ input: true }), ['t', 'kca', 'kv3']), failId: 'tires' },
  ],
};

// ---------------------------------------------------------------------------
// 1-6 Clock (HCN + K(Ca) -> pace)
//
// 2.5 s, no input; rate over 500-2500 ms. Then a steady push of 0.4 rheobase.
// The game's HCN stays ~31 % open throughout (Vreset -60 never reaches its -75 mV half-point),
// so it acts as a steady push; K(Ca) decaying after each beat is what makes the creep back up.
// Every h build beats with ISI CV 0 (noise 0.3: CV 0.09-0.16 across the four that pass), so
// steadiness discriminates nothing and is not tested. Spare kv3 or t change nothing honest
// either; the job says spare channels cost (score.channels).
//   h alone 30 Hz (too-fast), h+kv3 48, h+t 31; kca+h 3 Hz -> 6 Hz with the push (pass),
//   kca+h+t 2.5, kca+h+kv3 3, all four 2.5 (pass); no h: silent.

const BEAT = [1, 8];
const clockTest = (name, push) => ({
  name,
  stimulus: { duration: 2500, inputs: push ? { I: { kind: 'current', amp: push, start: 0, end: 2500 } } : {} },
  check(r, { m, ports }) {
    const c = ports.cell;
    const rate = m.rate(r, c, 500, 2500);
    const hi = push ? 15 : BEAT[1];
    const readouts = [
      { label: 'beats per second', value: `${Math.round(rate * 10) / 10}`, ok: rate >= BEAT[0] && rate <= hi },
    ];
    let fail = null;
    if (rate === 0) fail = { id: 'silent', text: 'The cell sits at rest, waiting for input that never comes.' };
    else if (rate > hi) fail = { id: 'too-fast', text: `It fires on its own, but races at ${Math.round(rate)} Hz. A clock that ticks a few times a second needs something to hold it back after each beat.` };
    else if (rate < BEAT[0]) fail = { id: 'too-slow', text: 'It beats, but too rarely.' };
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 2500] },
});

const clock = {
  id: '1-6',
  title: 'Clock',
  engine: 'spiking',
  client: 'Brainstem',
  job: 'No one will drive this cell. Fire by yourself a few times a second (1 to 8). A gentle steady push should speed the beat (up to 15 a second). Every channel you fit counts against your score, so fit only what the clock needs.',
  palette: channelPalette,
  start: bench(),
  tests: [clockTest('on its own', 0), clockTest('gentle push', 0.4)],
  view: null,
  hints: [
    'Two jobs: something must pull the cell back up towards threshold after every spike, and something must hold it down for a while after each one.',
    'The HCN current open at rest is a steady push: on its own it makes the cell race. The brake that sets the pace is the one that made the regular-spiking cell slow down.',
  ],
  reveal: {
    title: 'How the brain (and heart) does it: the pacemaker',
    text: 'In the game the clock has two parts. The HCN channels open at rest let in a steady depolarising current (the h or "funny" current) that pushes the cell towards threshold. After each beat K(Ca) holds it down; as that brake wears off over a few hundred milliseconds the voltage creeps back up to threshold and the cell fires again, so the brake sets the period. Real HCN channels also open further each time the cell repolarises after a beat, which steepens that creep (the pacemaker ramp). HCN helps set the pace in the heart\'s sinoatrial node and in some neurons; other clock cells rely more on sodium or calcium currents, and many brain rhythms come from networks rather than single clock cells. Excitation hurries the next beat and inhibition delays it, so a clock cell can be steered.',
  },
  unlocks: ['pace'],
  notebook: [
    { id: '1-6-a', told: true,
      text: 'HCN channels open when the cell is {0}, and drive it back up.',
      blanks: [{ answer: 'hyperpolarised', options: ['hyperpolarised', 'depolarised', 'firing'] }],
      card: { q: 'When do HCN channels open, and what do they do?', a: 'On hyperpolarisation; they let in a depolarising current that pulls the cell back up' } },
    { id: '1-6-b',
      text: 'In the game\'s clock, HCN gives a steady push towards threshold and a slow {0} current after each spike sets the pace.',
      blanks: [{ answer: 'potassium', options: ['sodium', 'potassium', 'chloride'] }],
      card: { q: 'What two opposing currents make a single-cell pacemaker in this game?', a: 'HCN (h) current pushing up, slow after-spike potassium current holding down' } },
    { id: '1-6-c',
      text: 'A gentle steady excitation makes a pacemaker beat {0}.',
      blanks: [{ answer: 'faster', options: ['faster', 'slower', 'irregularly'] }],
      card: { q: 'What does steady excitation do to a pacemaker cell\'s rhythm?', a: 'Speeds it up (inhibition slows it)' } },
  ],
  experiment: {
    id: '1-6-x',
    label: 'HCN channels removed',
    question: 'In the brain\'s version, the HCN channels are blocked. The cell…',
    options: ['beats faster', 'stops beating', 'is unchanged', 'fires in bursts'], answer: 1,
    build: withChannels(bench(), ['kca']),
    test: 0,
    readout(r, { m, ports }) { return [{ label: 'beats per second', value: `${Math.round(m.rate(r, ports.cell, 500, 2500) * 10) / 10}` }]; },
    after: 'With nothing to pull it back up, the cell rests. The heart drug ivabradine blocks HCN channels in the sinoatrial node; there other currents keep a beat going, so it slows the heart rather than stopping it.',
    card: { q: 'What does blocking HCN channels do to a pacemaker?', a: 'Slows or stops it (ivabradine slows the heart)' },
  },
  reference: withChannels(bench(), ['h', 'kca']),
  wrong: [
    { name: 'HCN alone', build: withChannels(bench(), ['h']), failId: 'too-fast' },
    { name: 'K(Ca) alone', build: withChannels(bench(), ['kca']), failId: 'silent' },
    { name: 'no channels', build: withChannels(bench(), []), failId: 'silent' },
    { name: 'HCN and Kv3', build: withChannels(bench(), ['h', 'kv3']), failId: 'too-fast' },
  ],
};

export default {
  chapter: {
    n: 1,
    title: 'One cell',
    intro: 'A neuron is a leaky bag of salty water with a threshold. Which ion channels it carries decides whether it tires, keeps up, bursts or keeps time by itself.',
    rule: 'Spikes only. A cell\'s only output is all-or-none spikes; it can fire more or less often, never negatively.',
  },
  levels: [threshold, addItUp, slowDown, keepUp, rebound, clock],
};
