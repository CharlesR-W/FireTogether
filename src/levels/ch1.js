// Chapter 1 levels: one cell. See docs/INTERFACES.md §5 and docs/LEVEL-AUTHORS.md.
//
// 1-1 and 1-2 wire input lines to a fixed bare cell (the interface tutorial, then
// summation). 1-3 to 1-6 are channel levels: one fixed, editable bare cell on a bench
// with an electrode (and in 1-5 an input line); the player toggles channels from the
// same four-channel palette in every level, and each job is a discrimination across
// two or three protocols, so one channel that "sounds right" is not enough:
//   1-3 adapt to a long step, stay quiet when inhibition lifts   -> kca (t, h spoil)
//   1-4 follow 200 Hz pulses, do not slow on a long step         -> kv3 (kca, h spoil)
//   1-5 burst after 200 ms of inhibition, not after 20 ms        -> t   (h spoils)
//   1-6 beat by itself at a few Hz                               -> h + kca (h alone races)
// A channel sweep over all 16 subsets for each level is in the comment above that level
// (also: node scripts/enumerate.mjs <id>, which tries channel subsets on editable nodes).
// The electrode's current pulses are used in 1-4 rather than an input line because a
// strength-3 AMPA input (2 ms decay) makes a Kv3 cell fire doublets.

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

const channelPalette = {
  cells: [], receptors: [], channels: CH,
  stp: false, rules: [], delays: [], drugs: [],
  max: { cells: 0, edges: 0 },
};

const hz = (n, ms) => Math.round((n * 1000) / ms);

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
    const readouts = [
      { label: 'spikes in', value: `${times.length}` },
      { label: 'spikes out', value: `${n}`, ok: n === times.length && hit === times.length },
      { label: 'highest voltage', value: n ? 'spike' : `${Math.round(peak)} mV`, ok: n > 0 },
    ];
    let fail = null;
    if (!n && peak < -64) fail = { id: 'no-input', text: 'The voltage never moves: nothing reaches the cell yet. Connect the input line to it.' };
    else if (!n) fail = { id: 'too-weak', text: `Each input lifts the voltage to about ${Math.round(peak)} mV and it sinks back. Threshold is near −50 mV, and it was never reached.` };
    else if (hit < times.length || n > times.length) fail = { id: 'mismatch', text: 'The cell should answer each input spike with one spike of its own.' };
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
    text: 'Below threshold an input leaves a bump that fades; at threshold sodium channels open, sodium rushes in and the voltage shoots up, and within a millisecond potassium flowing out brings it back down. So the spike is all or none: a stronger input does not make a bigger spike, only a spike where there was none, or (later) more of them. Hodgkin and Huxley worked this out on the squid giant axon and published it in 1952. The game skips the sodium and potassium and draws each spike as a fixed 1 ms blip.',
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
    { id: '1-1-c',
      text: 'A spike lasts about {0}.',
      blanks: [{ answer: '1 ms', options: ['0.01 ms', '1 ms', '20 ms', '100 ms'] }],
      card: { q: 'How long does an action potential last?', a: 'About 1 ms' } },
    { id: '1-1-d',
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
      return [{ label: 'highest voltage', value: n ? 'spike (+20 mV)' : `${Math.round(m.peakV(r, ports.cell))} mV` }];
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
// Two lines, one spike each, B a gap after A. Bare cell, spikes out (gaps 0..40 ms):
//   2+2 fires for gaps <= 15 ms (20 ms peaks at -50 mV, 40 ms at -53); either alone peaks -54.
//   2+1 fires for gaps <= 5 ms only; 1+1 never; any 3 fires alone.
//   Reference with opts.tauM 5 (experiment): the pair 10 ms apart no longer fires.

const sumStart = {
  nodes: [
    { id: 'A', type: 'input', x: 170, y: 100, fixed: true, port: 'A', label: 'line A' },
    { id: 'B', type: 'input', x: 170, y: 260, fixed: true, port: 'B', label: 'line B' },
    { id: 'cell', type: 'bare', x: 500, y: 180, fixed: true, port: 'cell', sealed: 'out', label: 'cell' },
  ],
  edges: [],
};
const sumBuild = (sa, sb) => ({
  nodes: sumStart.nodes,
  edges: [sa && edge('ea', 'A', 'cell', 'ampa', sa), sb && edge('eb', 'B', 'cell', 'ampa', sb)].filter(Boolean),
});

function sumTest(name, gap, want) {
  const tA = 30, tB = 30 + gap, dur = 140;
  return {
    name,
    stimulus: { duration: dur, inputs: { A: { kind: 'spikes', times: [tA] }, B: { kind: 'spikes', times: [tB] } } },
    check(r, { m, ports, build }) {
      const c = ports.cell;
      const n = m.count(r, c);
      const peak = m.peakV(r, c);
      const lines = new Set((build.edges || []).filter((e) => e.to === c).map((e) => e.from));
      const readouts = [
        { label: 'gap A to B', value: `${gap} ms` },
        { label: 'spikes out', value: `${n}`, ok: n === want },
        { label: 'highest voltage', value: n ? 'spike' : `${Math.round(peak)} mV` },
      ];
      let fail = null;
      if (want === 0 && n > 0) {
        fail = gap >= 60
          ? { id: 'fires-alone', text: 'One line on its own is enough to fire the cell. The job wants a spike only when both arrive close together.' }
          : { id: 'fires-apart', text: 'The cell fires even though the inputs came far apart.' };
      } else if (want === 1 && n === 0) {
        if (lines.size < 2) fail = { id: 'one-line', text: 'Only one line reaches the cell, so there is nothing to add up.' };
        else fail = { id: 'too-weak', text: `The two bumps pile up, but only to about ${Math.round(peak)} mV, short of threshold. Right idea, too weak.` };
      } else if (want === 1 && n > 1) fail = { id: 'too-many', text: 'The pair should give one spike, not several.' };
      return verdict(readouts, fail);
    },
    scope: { show: ['A', 'B', 'cell'], mode: 'voltage', window: [0, dur] },
  };
}

const addItUp = {
  id: '1-2',
  title: 'Add it up',
  engine: 'spiking',
  client: 'Neocortex, layer 5',
  job: 'Two lines, A and B. Fire one spike when both arrive within 10 ms of each other. Stay silent when only one arrives, or when they come 40 ms apart.',
  palette: { cells: [], receptors: ['ampa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 0, edges: 2 } },
  start: sumStart,
  tests: [
    sumTest('one at a time', 70, 0),
    sumTest('together', 2, 1),
    sumTest('10 ms apart', 10, 1),
    sumTest('40 ms apart', 40, 0),
  ],
  view: null,
  hints: [
    'Neither line should be able to fire the cell on its own. Watch how far each bump goes, and how fast it fades.',
    'Summation: two sub-threshold bumps add if the second lands before the first has leaked away. Wire both lines, each well short of threshold alone.',
  ],
  reveal: {
    title: 'How it works: the membrane time constant',
    text: 'Charge from an input is stored on the membrane and leaks back out over the membrane time constant, about 20 ms in a typical cortical cell. A second input that lands within that window adds to what is left of the first; one that comes later finds it gone. Real single synapses are much weaker than these two: one input usually moves a cortical cell by well under a millivolt, so dozens must coincide to fire it. Adding inputs from different synapses is spatial summation, and from one synapse firing repeatedly temporal summation; a cell does both, over the same window.',
  },
  unlocks: [],
  notebook: [
    { id: '1-2-a',
      text: 'A cell\'s membrane forgets an input over about {0}, its membrane time constant.',
      blanks: [{ answer: '20 ms', options: ['0.2 ms', '20 ms', '2 s', '20 s'] }],
      card: { q: 'Typical membrane time constant of a cortical neuron?', a: 'About 10–30 ms (~20 ms)' } },
    { id: '1-2-b',
      text: 'Two inputs too weak alone can fire the cell if they arrive {0}.',
      blanks: [{ answer: 'within about one time constant', options: ['in any order, at any time', 'within about one time constant', 'exactly together, to the microsecond'] }],
      card: { q: 'When do two sub-threshold inputs sum to fire a neuron?', a: 'When they arrive within about one membrane time constant (~20 ms)' } },
    { id: '1-2-c',
      text: 'A single real excitatory synapse moves a cortical cell by {0}.',
      blanks: [{ answer: 'under a millivolt', options: ['under a millivolt', 'about 15 mV', 'all the way to threshold'] }],
      card: { q: 'Size of one excitatory input (EPSP) onto a cortical neuron?', a: 'Usually under 1 mV, so many must coincide' } },
  ],
  experiment: {
    id: '1-2-x',
    label: 'a leakier membrane (time constant 5 ms, not 20)',
    question: 'In the brain\'s version, the membrane is made four times leakier: it forgets in 5 ms instead of 20. Inputs 10 ms apart now…',
    options: ['still fire it', 'no longer fire it', 'fire it twice'], answer: 1,
    build: withChannels(sumBuild(2, 2), undefined, { tauM: 5 }),
    test: 2,
    readout(r, { m, ports }) {
      const n = m.count(r, ports.cell);
      return [{ label: 'spikes out', value: `${n}` }, { label: 'highest voltage', value: n ? 'spike' : `${Math.round(m.peakV(r, ports.cell))} mV` }];
    },
    after: 'The first bump drains away before the second arrives. A short time constant makes a cell a strict coincidence detector; cells in the auditory brainstem that compare the timing of the two ears have time constants near a millisecond.',
    card: { q: 'What does a shorter membrane time constant do to summation?', a: 'Narrows the window: inputs must arrive closer together' },
  },
  reference: sumBuild(2, 2),
  wrong: [
    { name: 'both at strength 3', build: sumBuild(3, 3), failId: 'fires-alone' },
    { name: 'only line A', build: sumBuild(2, 0), failId: 'one-line' },
    { name: 'both weakest', build: sumBuild(1, 1), failId: 'too-weak' },
    { name: 'one weak, one medium', build: sumBuild(2, 1), failId: 'too-weak' },
  ],
};

// ---------------------------------------------------------------------------
// 1-3 Slow down (adaptation; kca -> pyr)
//
// Step 2 rheobase, 100-900 ms. Opening rate = spikes in the first 100 ms of the step;
// closing rate = last 400 ms. Then 200 ms of -1.5 and release.
//   none 50 -> 55 Hz (no-adapt)   kca 30 -> 10 Hz (pass)   kv3 (no-adapt)   t (no-adapt; rebound)
//   kca+kv3 pass   kca+t (rebound: 4-spike burst)   anything with h (restless)

const stepAdapt = {
  name: 'long step',
  stimulus: { duration: 900, inputs: { I: { kind: 'current', amp: 2, start: LEAD, end: 900 } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const early = hz(m.count(r, c, LEAD, LEAD + 100), 100), late = hz(m.count(r, c, 500, 900), 400);
    const readouts = [
      { label: 'opening rate', value: `${early} Hz` },
      { label: 'rate at the end', value: `${late} Hz`, ok: late > 0 && late <= early / 2 },
    ];
    const fail = restless(r, m, c)
      ?? (late > early / 2 ? { id: 'no-adapt', text: `It fires at ${early} Hz at the start and ${late} Hz at the end. It should start strongly, then settle to a much lower rate.` }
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
  job: 'Our main cell. To a long steady input: fire strongly at first, then settle to a much lower rate, but do not stop. When an inhibition lifts and nothing else arrives, stay quiet.',
  palette: channelPalette,
  start: bench(),
  tests: [stepAdapt, inhRelease('inhibition lifts', 200, 'When the inhibition ends the cell fires a burst, though nothing has arrived.')],
  view: null,
  hints: [
    'Click the cell to change its channels. It needs a memory of its own recent spikes: a brake that builds up as it fires and wears off over hundreds of milliseconds.',
    'Spike-frequency adaptation: a potassium channel opened by the calcium each spike lets in.',
  ],
  reveal: {
    title: 'How cortex does it: the regular-spiking pyramidal cell',
    text: 'Each spike lets a little calcium into the cell, and calcium opens potassium channels that pull the voltage down. The calcium is cleared over a few hundred milliseconds, so during a long input the brake builds up and the firing slows: spike-frequency adaptation. Most cortical pyramidal cells do this, which means they report the start of a stimulus more loudly than its continuation. Real cells use several adapting currents, with time constants from tens of milliseconds to seconds.',
  },
  unlocks: ['pyr'],
  notebook: [
    { id: '1-3-a',
      text: 'Potassium channels opened by {0} make a cell slow down during a long input.',
      blanks: [{ answer: 'calcium', options: ['sodium', 'calcium', 'chloride', 'glutamate'] }],
      card: { q: 'What causes spike-frequency adaptation in pyramidal cells?', a: 'Calcium-activated potassium channels (calcium enters with each spike)' } },
    { id: '1-3-b',
      text: 'Adaptation builds up and wears off over {0}.',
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
    options: ['stops firing', 'keeps its opening rate', 'slows down even more', 'fires in bursts'], answer: 1,
    build: withChannels(bench(), []),
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'opening rate', value: `${hz(m.count(r, ports.cell, LEAD, LEAD + 100), 100)} Hz` },
        { label: 'rate at the end', value: `${hz(m.count(r, ports.cell, 500, 900), 400)} Hz` }];
    },
    after: 'Without the calcium-driven brake the cell fires at its opening rate for as long as the input lasts.',
    card: { q: 'What happens to a pyramidal cell\'s firing if its calcium-activated K channels are blocked?', a: 'It stops adapting: keeps firing at its opening rate' },
  },
  reference: withChannels(bench(), ['kca']),
  wrong: [
    { name: 'no channels', build: withChannels(bench(), []), failId: 'no-adapt' },
    { name: 'HCN (fires alone)', build: withChannels(bench(), ['h']), failId: 'restless' },
    { name: 'K(Ca) and HCN', build: withChannels(bench(), ['kca', 'h']), failId: 'restless' },
    { name: 'K(Ca) and T-type', build: withChannels(bench(), ['kca', 't']), failId: 'rebound' },
    { name: 'Kv3', build: withChannels(bench(), ['kv3']), failId: 'no-adapt' },
  ],
};

// ---------------------------------------------------------------------------
// 1-4 Keep up (Kv3 -> pv)
//
// 20 current pulses (0.5 ms, 80 rheobase, ~30 mV each) at 200 Hz; then a step of 3 rheobase.
//   pulses followed: none 15/20, kca 12, t 15, kv3 20, kca+kv3 20, kv3+t 20
//   step opening -> late rate: kv3 120 -> 130 Hz, kca+kv3 60 -> 30 (tires), kca 50 -> 25
//   anything with h: restless.

const PULSE_HZ = 200, NPULSE = 20;
const pulseTimes = Array.from({ length: NPULSE }, (_, k) => LEAD + (k * 1000) / PULSE_HZ);

const fastTrain = {
  name: '200 Hz input',
  stimulus: { duration: 260, inputs: { I: { kind: 'steps', steps: pulseTimes.map((t) => [t, t + 0.5, 80]) } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const hit = pulseTimes.filter((t) => m.count(r, c, t, t + 3) > 0).length;
    const n = m.count(r, c, LEAD, 260);
    const readouts = [
      { label: 'inputs answered', value: `${hit} of ${NPULSE}`, ok: hit >= NPULSE - 1 },
      { label: 'spikes out', value: `${n}`, ok: n <= NPULSE + 1 },
    ];
    const fail = restless(r, m, c)
      ?? (hit < NPULSE - 1 ? { id: 'falls-behind', text: `It answers the first few inputs, then misses many (${NPULSE - hit} of ${NPULSE}): after each spike it is not ready again within 5 ms.` }
        : n > NPULSE + 1 ? { id: 'extra', text: 'It fires extra spikes between the inputs.' } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [80, 220] },
};

const strongStep = {
  name: 'long strong step',
  stimulus: { duration: 700, inputs: { I: { kind: 'current', amp: 3, start: LEAD, end: 700 } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const early = hz(m.count(r, c, LEAD, LEAD + 100), 100), late = hz(m.count(r, c, 500, 700), 200);
    const ok = late >= 0.75 * early && early > 0;
    const readouts = [
      { label: 'opening rate', value: `${early} Hz` },
      { label: 'rate at the end', value: `${late} Hz`, ok },
    ];
    const fail = restless(r, m, c)
      ?? (!ok ? { id: 'tires', text: `It opens at ${early} Hz but has slowed to ${late} Hz by the end. Something builds up as it fires and holds it back.` } : null);
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 300] },
};

const keepUp = {
  id: '1-4',
  title: 'Keep up',
  engine: 'spiking',
  client: 'Hippocampus, CA1 (interneurons)',
  job: 'We need a cell that answers every input of a 200 Hz train, one spike each, and fires flat out without slowing for as long as it is pushed. Quiet when nothing arrives.',
  palette: channelPalette,
  start: bench(),
  tests: [fastTrain, strongStep],
  view: null,
  hints: [
    'At 200 Hz there are 5 ms between inputs. Zoom in on the scope: after each spike, how long before the cell can fire again?',
    'The spike must end quickly and leave no lasting brake: a fast potassium channel that repolarises within a fraction of a millisecond. Anything that adapts will spoil the long step.',
  ],
  reveal: {
    title: 'How the brain does it: the fast-spiking PV basket cell',
    text: 'Kv3 potassium channels open and close within a fraction of a millisecond, so each spike is narrow (about 0.3 ms at half height, against roughly 1 ms in a pyramidal cell) and the cell is ready again almost at once. PV basket cells use this to fire at 200 Hz or more for as long as they are driven, with little adaptation, and so deliver fast, precisely timed inhibition. Real PV cells also have a short membrane time constant, about 10 ms, which the game\'s PV cell has too.',
  },
  unlocks: ['pv'],
  notebook: [
    { id: '1-4-a',
      text: '{0} channels let a fast-spiking cell end each spike quickly and fire again almost at once.',
      blanks: [{ answer: 'Kv3', options: ['Kv3', 'K(Ca)', 'HCN', 'T-type Ca'] }],
      card: { q: 'Which channel lets fast-spiking PV interneurons fire at hundreds of Hz?', a: 'Kv3 (fast potassium) channels' } },
    { id: '1-4-b',
      text: 'A fast-spiking PV cell can follow input at {0}.',
      blanks: [{ answer: '200 Hz or more', options: ['about 5 Hz', 'about 20 Hz', '200 Hz or more'] }],
      card: { q: 'Top sustained firing rate of a fast-spiking PV interneuron?', a: '200 Hz or more' } },
    { id: '1-4-c',
      text: 'A PV cell\'s spike is {0} a pyramidal cell\'s.',
      blanks: [{ answer: 'narrower than', options: ['narrower than', 'about the same as', 'wider than'] }],
      card: { q: 'Spike width of a PV basket cell versus a pyramidal cell?', a: 'Narrower: ~0.3 ms vs ~1 ms at half height' } },
  ],
  experiment: {
    id: '1-4-x',
    label: 'Kv3 channels removed',
    question: 'In the brain\'s version, the Kv3 channels are blocked. At 200 Hz the cell…',
    options: ['still answers every input', 'misses many inputs', 'fires two spikes per input', 'stops at once'], answer: 1,
    build: withChannels(bench(), []),
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'inputs answered', value: `${pulseTimes.filter((t) => m.count(r, ports.cell, t, t + 3) > 0).length} of ${NPULSE}` }];
    },
    after: 'Its spikes now last longer and leave it unready for several milliseconds, so it skips inputs. Blocking Kv3 in real fast-spiking cells broadens their spikes and cuts their top firing rate in the same way.',
    card: { q: 'What happens to a fast-spiking cell when its Kv3 channels are blocked?', a: 'Spikes widen and it can no longer follow high-frequency input' },
  },
  reference: withChannels(bench(), ['kv3']),
  wrong: [
    { name: 'no channels', build: withChannels(bench(), []), failId: 'falls-behind' },
    { name: 'K(Ca)', build: withChannels(bench(), ['kca']), failId: 'falls-behind' },
    { name: 'Kv3 and K(Ca)', build: withChannels(bench(), ['kv3', 'kca']), failId: 'tires' },
    { name: 'Kv3 and HCN', build: withChannels(bench(), ['kv3', 'h']), failId: 'restless' },
  ],
};

// ---------------------------------------------------------------------------
// 1-5 Rebound (T-type Ca -> relay)
//
// -1.5 rheobase for 200 ms, then release: t bursts 5 spikes (ISIs 5-17 ms), kca+t 4,
// kv3+t 7; nothing without t. -1.5 for 20 ms: no channel set fires. 20 Hz input through
// a fixed AMPA 3 synapse: every set relays 1 for 1 (Kv3 adds doublets; not tested).
// Anything with h fires on its own (3-50 Hz): restless.

const relayTest = {
  name: 'awake: relay',
  stimulus: { duration: 600, inputs: { in: { kind: 'regular', hz: 20, start: LEAD, end: 600 } } },
  check(r, { m, ports }) {
    const c = ports.cell;
    const f = m.followRatio(r, c, ports.in, LEAD, 600, 5);
    const readouts = [{ label: 'inputs passed on', value: `${Math.round(f * 100)} %`, ok: f >= 0.9 }];
    return verdict(readouts, restless(r, m, c) ?? (f < 0.9 ? { id: 'no-relay', text: 'It drops inputs that it should pass on.' } : null));
  },
  scope: { show: ['in', 'cell'], mode: 'voltage', window: [0, 600] },
};

const burstTest = {
  name: 'long inhibition',
  stimulus: { duration: 600, inputs: { I: { kind: 'current', amp: -1.5, start: LEAD, end: LEAD + 200 } } },
  check(r, { m, ports }) {
    const c = ports.cell, t0 = LEAD + 200;
    const n = m.count(r, c, t0, t0 + 60);
    const b = m.bursts(r, c, t0, t0 + 60, 12)[0];
    const ok = !!b && b.n >= 3;
    const readouts = [{ label: 'spikes on release', value: `${n}`, ok }, { label: 'burst', value: ok ? 'yes' : 'no', ok }];
    let fail = restless(r, m, c);
    if (!fail && !ok) fail = n
      ? { id: 'weak-burst', text: `It fires ${n === 1 ? 'a single spike' : 'a couple of spikes'} when the inhibition ends, not a burst.` }
      : { id: 'no-burst', text: 'When the long inhibition ends the cell just drifts back to rest. It should answer with a burst.' };
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 500] },
};

const rebound = {
  id: '1-5',
  title: 'Rebound',
  engine: 'spiking',
  client: 'Thalamus, lateral geniculate nucleus',
  job: 'Awake, pass each input on as it arrives. After a long inhibition (200 ms), answer its end with a burst of spikes. A brief dip (20 ms) should pass without comment. Never fire on your own.',
  palette: channelPalette,
  start: bench({ input: true }),
  tests: [relayTest, burstTest, inhRelease('brief inhibition', 20, 'It fires after even a brief 20 ms dip. Only a long inhibition should be answered.')],
  view: null,
  hints: [
    'The burst needs something that a long hyperpolarisation primes and a short one does not, which then gives a strong push once the inhibition ends.',
    'A low-threshold calcium channel that is inactivated at rest and recovers during long hyperpolarisation: T-type. A channel that makes the cell fire on its own spoils every test.',
  ],
  reveal: {
    title: 'How the thalamus does it: the relay cell\'s two modes',
    text: 'Awake and depolarised, a thalamic relay cell passes each input on to cortex as a single spike. After a long hyperpolarisation, as in sleep, its T-type calcium channels recover from inactivation; when the inhibition ends they open, give a broad calcium spike, and a burst of sodium spikes rides on top. A brief dip does not leave time for them to recover. Jahnsen and Llinás described these two modes in 1984; the bursts, timed by inhibition from the thalamic reticular nucleus, help make the spindles and slow waves of sleep.',
  },
  unlocks: ['relay'],
  notebook: [
    { id: '1-5-a',
      text: 'T-type calcium channels are ready to fire a burst only after about {0} of hyperpolarisation.',
      blanks: [{ answer: '100 ms', options: ['1 ms', '100 ms', '10 s'] }],
      card: { q: 'How long must a thalamic relay cell be hyperpolarised before it can rebound-burst?', a: 'About 50–100 ms or more (T-type channels de-inactivate)' } },
    { id: '1-5-b',
      text: 'Depolarised, a relay cell passes input on {0}; released from long inhibition, it fires {1}.',
      blanks: [
        { answer: 'spike for spike', options: ['spike for spike', 'in bursts', 'not at all'] },
        { answer: 'a burst', options: ['a single spike', 'a burst', 'nothing'] },
      ],
      card: { q: 'What are the two firing modes of a thalamic relay cell?', a: 'Tonic (relay, spike for spike) when depolarised; burst after long hyperpolarisation' } },
    { id: '1-5-c',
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
    test: 1,
    readout(r, { m, ports }) { return [{ label: 'spikes on release', value: `${m.count(r, ports.cell, LEAD + 200, LEAD + 260)}` }]; },
    after: 'Nothing is left to rebound with. Relay cells in mice lacking the main thalamic T-type channel (Cav3.1) cannot fire these bursts, and the mice resist absence seizures, which depend on them.',
    card: { q: 'What do thalamic relay cells lose without T-type calcium channels?', a: 'Rebound bursts (such mice also resist absence seizures)' },
  },
  reference: withChannels(bench({ input: true }), ['t']),
  wrong: [
    { name: 'no channels', build: withChannels(bench({ input: true }), []), failId: 'no-burst' },
    { name: 'HCN (opens when hyperpolarised)', build: withChannels(bench({ input: true }), ['h']), failId: 'restless' },
    { name: 'T-type and HCN', build: withChannels(bench({ input: true }), ['t', 'h']), failId: 'restless' },
    { name: 'K(Ca)', build: withChannels(bench({ input: true }), ['kca']), failId: 'no-burst' },
  ],
};

// ---------------------------------------------------------------------------
// 1-6 Clock (HCN + K(Ca) -> pace)
//
// 2.5 s, no input; rate and ISI CV over 500-2500 ms. Then a steady push of 0.4 rheobase.
//   h alone 30 Hz (too-fast), h+kv3 48, h+t 31; kca+h 3 Hz -> 6 Hz with the push (pass),
//   kca+h+t 2.5, kca+h+kv3 3, all four 2.5 (pass); no h: silent.

const BEAT = [1, 8];
const clockTest = (name, push) => ({
  name,
  stimulus: { duration: 2500, inputs: push ? { I: { kind: 'current', amp: push, start: 0, end: 2500 } } : {} },
  check(r, { m, ports }) {
    const c = ports.cell;
    const rate = m.rate(r, c, 500, 2500), cv = m.cv(r, c, 500, 2500);
    const steady = cv != null && cv <= 0.2;
    const hi = push ? 15 : BEAT[1];
    const readouts = [
      { label: 'beats per second', value: `${Math.round(rate * 10) / 10}`, ok: rate >= BEAT[0] && rate <= hi },
      { label: 'beat', value: cv == null ? 'none' : steady ? 'steady' : 'ragged', ok: steady },
    ];
    let fail = null;
    if (rate === 0) fail = { id: 'silent', text: 'The cell sits at rest, waiting for input that never comes.' };
    else if (rate > hi) fail = { id: 'too-fast', text: `It fires on its own, but races at ${Math.round(rate)} Hz. A clock that ticks a few times a second needs something to hold it back after each beat.` };
    else if (rate < BEAT[0]) fail = { id: 'too-slow', text: 'It beats, but too rarely.' };
    else if (!steady) fail = { id: 'ragged', text: 'It fires on its own, but unevenly.' };
    return verdict(readouts, fail);
  },
  scope: { show: ['cell'], mode: 'voltage', window: [0, 2500] },
});

const clock = {
  id: '1-6',
  title: 'Clock',
  engine: 'spiking',
  client: 'Sinoatrial node, the heart (a referral)',
  job: 'No one will drive this cell. Fire by yourself, steadily, a few times a second (1 to 8). A gentle steady push should speed the beat but keep it steady.',
  palette: channelPalette,
  start: bench(),
  tests: [clockTest('on its own', 0), clockTest('gentle push', 0.4)],
  view: null,
  hints: [
    'Two jobs: something must pull the cell back up towards threshold after every spike, and something must hold it down for a while after each one.',
    'HCN channels open as the cell repolarises and drag it back up. On their own they race; the brake that sets the pace is the one that made the regular-spiking cell slow down.',
  ],
  reveal: {
    title: 'How the brain (and heart) does it: the pacemaker',
    text: 'HCN channels open slowly after each spike, as the cell repolarises, and let in a depolarising current (the h or "funny" current) that creeps the voltage back to threshold; a slow potassium current after each spike holds the cell down for a while and so sets the period. The same pair keeps time in the heart\'s sinoatrial node and in pacemaking neurons of the thalamus and midbrain. Real pacemakers lean on other currents too (persistent sodium, calcium), and many brain rhythms come from networks rather than single clock cells. Excitation hurries the next beat and inhibition delays it, so a clock cell can be steered.',
  },
  unlocks: ['pace'],
  notebook: [
    { id: '1-6-a',
      text: 'HCN channels open when the cell is {0}, and drive it back up.',
      blanks: [{ answer: 'hyperpolarised', options: ['hyperpolarised', 'depolarised', 'firing'] }],
      card: { q: 'When do HCN channels open, and what do they do?', a: 'On hyperpolarisation; they let in a depolarising current that pulls the cell back up' } },
    { id: '1-6-b',
      text: 'In a pacemaker cell, HCN gives the push towards threshold and a slow {0} current after each spike sets the pace.',
      blanks: [{ answer: 'potassium', options: ['sodium', 'potassium', 'chloride'] }],
      card: { q: 'What two opposing currents make a single-cell pacemaker?', a: 'HCN (h) current pushing up, slow after-spike potassium current holding down' } },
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
