// Chapter 3 levels: motifs. See docs/INTERFACES.md §5 and docs/LEVEL-AUTHORS.md.
//
// Each level is one small recurring circuit that solves a problem excitation alone
// cannot. All use the spiking engine and the 'inputs-excite' rule. Tuning notes (probe
// numbers, which builds pass and which fail how) sit above each level.
//
//   3-1 Only together   feedforward inhibition: a coincidence window of a few ms
//   3-2 Turn it down    feedback inhibition: gain control instead of runaway
//   3-3 Loudest wins    lateral inhibition: winner-take-all
//   3-4 Keep time       PING gamma (the engine's proof level)
//   3-5 Swim            half-centre oscillator (view 'swim', parts ein and cin)
//   3-6 Open the gate   disinhibition: VIP -| SOM -| pyramidal
//   3-7 Hold that thought  persistent activity through recurrent NMDA, cleared by inhibition

import { opposition, switches } from './lib/ch3-swim.js';

const edge = (id, from, to, receptor, strength, extra = {}) =>
  ({ id, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });
const fixedEdge = (id, from, to, receptor, strength, extra = {}) => edge(id, from, to, receptor, strength, { fixed: true, ...extra });

const INHIBITORY = new Set(['pv', 'som', 'vip', 'cin']);
const inhibitoryIds = (build) => build.nodes.filter((n) => !n.fixed && INHIBITORY.has(n.type)).map((n) => n.id);
const typeOf = (build, id) => build.nodes.find((n) => n.id === id)?.type;
const withNodes = (b, nodes, edges) => ({ nodes: [...b.nodes, ...nodes], edges: [...b.edges, ...edges] });
const hz = (n, ms) => Math.round((n * 1000) / ms);

const motifPalette = (cells, extra = {}) => ({
  cells, receptors: ['ampa', 'nmda', 'gabaa', 'gabab'], channels: [],
  stp: false, rules: [], delays: [], drugs: [], max: { cells: 8, edges: 24 }, ...extra,
});

// ---------------------------------------------------------------------------
// 3-1 Only together (feedforward inhibition)
//
// Two lines each reach a fixed pyramidal "reader" at strength 2: one alone is not enough,
// both together are. Alone, the reader sums inputs up to ~15 ms apart (pairs 5 fired of 5
// up to 6 ms, 4 at 8, 3 at 12, 2 at 16, 0 at 20). A PV cell excited by both lines at
// strength 3 fires ~0.4 ms after the first arrival; with a 2-3 ms delay on either leg its
// inhibition lands just after a coincident pair has fired the reader and vetoes the second
// input of any pair further apart (window ~2 ms). With the default 1 ms delay it vetoes
// everything ('vetoed'); with input strength 2 a single line does not fire the PV, so the
// window stays wide ('too-weak'); SOM with a 3 ms delay also passes (a valid variant), while
// GABA-B lets the first pair through and then lingers over the next ones ('vetoed'), which is
// why the 'together' pairs come 200 ms apart and the other tests' trials 600 ms apart (the
// reader's K(Ca) would otherwise carry over and blur the window). The enumerator does not
// vary delays, so it finds no solution here (0 of 3611 simulated): that is expected.

const ffStart = {
  nodes: [
    { id: 'a', type: 'input', x: 90, y: 90, fixed: true, port: 'a', label: 'line A' },
    { id: 'b', type: 'input', x: 90, y: 270, fixed: true, port: 'b', label: 'line B' },
    { id: 'out', type: 'pyr', x: 640, y: 180, fixed: true, port: 'out', sealed: 'out', label: 'reader' },
  ],
  edges: [fixedEdge('ao', 'a', 'out', 'ampa', 2), fixedEdge('bo', 'b', 'out', 'ampa', 2)],
};

// One basket cell `i` fed by both lines; `d` is the delay of its synapse onto the reader.
function ffBuild({ type = 'pv', sIn = 3, sOut = 3, d = 3, back = 'gabaa', dIn = 1 } = {}) {
  return withNodes(ffStart, [{ id: 'i', type, x: 360, y: 180 }], [
    edge('ai', 'a', 'i', 'ampa', sIn, { delay: dIn }), edge('bi', 'b', 'i', 'ampa', sIn, { delay: dIn }),
    edge('io', 'i', 'out', back, sOut, { delay: d }),
  ]);
}

// Pairs in the 'together' test come in quick succession, as touches do (GAP_QUICK); in the other
// tests the trials are far apart (GAP_SLOW), so the reader's adaptation (K(Ca), 300 ms) does not
// carry over from one trial to the next and blur the window being measured.
const GAP_QUICK = 200, GAP_SLOW = 600;
// Each trial: a lag in ms (A first if positive, B first if negative), or 'a' / 'b' alone.
function trialStimulus(trials, gap) {
  const A = [], B = [];
  trials.forEach((lag, k) => {
    const t = 100 + gap * k;
    if (lag === 'a') A.push(t);
    else if (lag === 'b') B.push(t);
    else if (lag >= 0) { A.push(t); B.push(t + lag); }
    else { B.push(t); A.push(t - lag); }
  });
  return { duration: 100 + gap * trials.length, inputs: { a: { kind: 'spikes', times: A }, b: { kind: 'spikes', times: B } } };
}
const firedEach = (r, m, out, n, gap) => Array.from({ length: n }, (_, k) => m.count(r, out, 100 + gap * k, 130 + gap * k) > 0);
const firedTrials = (r, m, out, n, gap) => firedEach(r, m, out, n, gap).filter(Boolean).length;

const TOGETHER = [0, 0.5, -0.5, 1, -1, 0];
const APART = [4, -4, 6, -6, 8, -8, 12, -12];
const ALONE = ['a', 'b', 'a', 'b'];

function inhibitionTooWeak(r, m, build, trials, gap) {
  // An inhibitory cell is present but misses most single arrivals (it needs both lines).
  const inh = inhibitoryIds(build);
  if (!inh.length) return false;
  const first = trials.map((_, k) => 100 + gap * k);
  const answered = first.filter((t) => m.count(r, inh, t, t + 4) > 0).length;
  return answered < trials.length / 2;
}

const ffTests = [
  {
    name: 'together',
    stimulus: trialStimulus(TOGETHER, GAP_QUICK),
    check(r, { m, ports, build }) {
      const each = firedEach(r, m, ports.out, TOGETHER.length, GAP_QUICK);
      const n = each.filter(Boolean).length;
      const pass = n >= TOGETHER.length - 1;
      const readouts = [{ label: 'pairs that fired the reader', value: `${n} of ${TOGETHER.length}`, ok: pass }];
      let fail = null;
      if (!pass) {
        if (!inhibitoryIds(build).length) fail = { id: 'no-sum', text: 'The reader does not fire when both lines arrive together.' };
        else if (each[0]) fail = { id: 'vetoed', text: 'The first pair gets through, but then the inhibition lingers and blocks the pairs that follow. Feedforward inhibition has to be brief as well as quick.' };
        else fail = { id: 'vetoed', text: 'Nothing gets through, even when the two arrive together. The inhibition lands before the two inputs can add up: it needs to come a little later.' };
      }
      return { pass, readouts, fail };
    },
    scope: { show: ['a', 'b', 'out'], mode: 'voltage', window: [80, 100 + GAP_QUICK * 2] },
  },
  {
    name: 'a few ms apart',
    stimulus: trialStimulus(APART, GAP_SLOW),
    check(r, { m, ports, build }) {
      const n = firedTrials(r, m, ports.out, APART.length, GAP_SLOW);
      const pass = n <= 1;
      const readouts = [{ label: 'pairs that fired the reader', value: `${n} of ${APART.length}`, ok: pass }];
      let fail = null;
      if (!pass) {
        fail = inhibitionTooWeak(r, m, build, APART, GAP_SLOW)
          ? { id: 'too-weak', text: 'Your inhibitory cell stays quiet when only the first line has arrived, so nothing stops the second from adding on. Right idea, too weak: it should fire on a single line.' }
          : { id: 'too-wide', text: 'The reader still adds up inputs that arrive several ms apart. A membrane holds charge for tens of ms, so on its own a cell cannot be this strict.' };
      }
      return { pass, readouts, fail };
    },
    scope: { show: ['a', 'b', 'out'], mode: 'voltage', window: [80, 100 + GAP_SLOW * 2] },
  },
  {
    name: 'one line alone',
    stimulus: trialStimulus(ALONE, GAP_SLOW),
    check(r, { m, ports }) {
      const n = firedTrials(r, m, ports.out, ALONE.length, GAP_SLOW);
      const pass = n === 0;
      return {
        pass,
        readouts: [{ label: 'single inputs that fired the reader', value: `${n} of ${ALONE.length}`, ok: pass }],
        fail: pass ? null : { id: 'alone', text: 'A single line fires the reader on its own. It should need both.' },
      };
    },
    scope: { show: ['a', 'b', 'out'], mode: 'voltage', window: [80, 100 + GAP_SLOW * 2] },
  },
];

const onlyTogether = {
  id: '3-1',
  title: 'Only together',
  engine: 'spiking',
  client: 'Barrel cortex, layer 4',
  job: 'Lines A and B each bring a whisker signal. The reader should fire only when they arrive within about a millisecond of each other, never when they are a few ms apart, and never for one alone.',
  palette: motifPalette(['pyr', 'pv', 'som'], { delays: [1, 2, 3] }),
  rules: ['inputs-excite'],
  start: ffStart,
  tests: ffTests,
  view: null,
  hints: [
    'On its own the reader adds up anything that arrives within about 15 ms. Something has to cut it off soon after the first input arrives.',
    'Let both lines also excite a fast inhibitory cell that inhibits the reader. A single line should be enough to fire it.',
    'If nothing gets through at all, the inhibition arrives too soon. Give its synapse a delay of 2 or 3 ms.',
  ],
  reveal: {
    title: 'Feedforward inhibition',
    text: 'The input that excites a cell also excites a basket cell beside it, which inhibits the same cell a millisecond or two later. Only inputs that arrive close enough together to beat the inhibition can add up. Thalamic input to the whisker cortex works like this: it excites the basket cells of layer 4 even more strongly than the excitatory cells, and the window for adding up inputs shrinks to a few ms (Gabernet and colleagues, 2005). In the hippocampus, Pouille and Scanziani (2001) showed that feedforward inhibition turns CA1 pyramidal cells into precise coincidence detectors.',
  },
  unlocks: [],
  notebook: [
    { id: '3-1-a',
      text: 'In feedforward inhibition, the input excites both the target cell and an {0} that inhibits it a moment later.',
      blanks: [{ answer: 'interneuron', options: ['interneuron', 'input line', 'muscle'] }],
      card: { q: 'What is feedforward inhibition?', a: 'The input excites the target and also a local interneuron, which inhibits the target a millisecond or two later' } },
    { id: '3-1-b',
      text: 'Feedforward inhibition makes a cell respond only to inputs that arrive {0}.',
      blanks: [{ answer: 'within a few ms of each other', options: ['within a few ms of each other', 'one at a time', 'slowly'] }],
      card: { q: 'What does feedforward inhibition do to the window over which a cell adds up its inputs?', a: 'Shrinks it from tens of ms to a few ms' } },
    { id: '3-1-c',
      text: 'Thalamic input to cortex, and input to the hippocampus, also strongly excite fast-spiking {0} cells.',
      blanks: [{ answer: 'PV', options: ['PV', 'SOM', 'VIP'] }],
      card: { q: 'Which interneurons provide feedforward inhibition in the thalamocortical and hippocampal pathways?', a: 'PV (fast-spiking basket) cells' } },
  ],
  experiment: {
    id: '3-1-x',
    question: 'In the brain\'s version, the basket cell is silenced. Inputs that arrive how far apart can now add up to fire the reader?',
    options: ['still only about 1 ms', 'up to about 15 ms', 'none: it never fires', 'any distance at all'], answer: 1,
    build: ffStart,
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'pairs (4 to 12 ms apart) that fired', value: `${firedTrials(r, m, ports.out, APART.length, GAP_SLOW)} of ${APART.length}` }];
    },
    after: 'Without the basket cell the reader adds up inputs that arrive up to about 15 ms apart, because its membrane holds charge that long. The interneuron shrinks the window to a millisecond or two.',
    card: { q: 'Without feedforward inhibition, how far apart can two inputs arrive and still add up in a cortical cell?', a: 'About 10-20 ms (the membrane time constant)' },
  },
  reference: ffBuild(),
  wrong: [
    { name: 'no interneuron', build: ffStart, failId: 'too-wide' },
    { name: 'no delay', build: ffBuild({ d: 1 }), failId: 'vetoed' },
    { name: 'interneuron too weakly driven', build: ffBuild({ sIn: 2 }), failId: 'too-weak' },
    { name: 'GABA-B instead of GABA-A', build: ffBuild({ back: 'gabab' }), failId: 'vetoed' },
  ],
};

// ---------------------------------------------------------------------------
// 3-2 Turn it down (feedback inhibition)
//
// Three pyramidal cells excite each other strongly (fixed AMPA 3, all to all) and share a
// drive whose rate steps weak / medium / strong / off (100 / 300 / 900 Hz; a second test
// uses 150 / 450 / 1200 Hz and seed 2). A weak input right after a strong one gets almost no
// answer (the cells are still adapted), so both tests rise.
//   no inhibition          176 / 187 / 207 Hz, and 172 Hz after the input stops -> 'runaway'
//   feedback PV 1/2..3/3   ~8-17 / 20-41 / 37-80 Hz, silent after                -> pass
//   feedback PV x/1        runaway
//   input -> PV -> cells   21 / 5 / 0 (rate falls as input rises) or runaway    -> 'flat'
//   feedback SOM 2/2, 3/3  5 / 19 / 29 and 4 / 8 / 16                           -> pass
//   feedback GABA-B 2/2    0 / 1 / 12: deaf to the weak input                   -> 'deaf'
//   feedforward SOM, GABA-B 27 / 0 / 65: passed until 'flat' required weak <= medium <= strong
// enumerate.mjs cannot group p1-p3 (their start wiring names each other), so a symmetric
// search was run instead (one added cell; p->x, x->p, optional in->x, all receptors and
// strengths): 39 of 864 pass, every one with feedback (16 PV, 23 SOM; one PV NMDA 1 / GABA-B 3).

const P3 = ['p1', 'p2', 'p3'];
const fbStart = {
  nodes: [
    { id: 'in', type: 'input', x: 80, y: 180, fixed: true, port: 'in', label: 'input' },
    { id: 'p1', type: 'pyr', x: 300, y: 80, fixed: true, port: 'p1' },
    { id: 'p2', type: 'pyr', x: 420, y: 180, fixed: true, port: 'p2' },
    { id: 'p3', type: 'pyr', x: 300, y: 280, fixed: true, port: 'p3' },
  ],
  edges: [
    ...P3.map((p) => fixedEdge(`d${p}`, 'in', p, 'ampa', 1)),
    ...P3.flatMap((p) => P3.filter((q) => q !== p).map((q) => fixedEdge(`${p}${q}`, p, q, 'ampa', 3))),
  ],
};

function fbBuild({ type = 'pv', s1 = 2, s2 = 2, back = 'gabaa', feedforward = false } = {}) {
  const ins = feedforward ? [edge('ix', 'in', 'x', 'ampa', s1)] : P3.map((p) => edge(`${p}x`, p, 'x', 'ampa', s1));
  return withNodes(fbStart, [{ id: 'x', type, x: 620, y: 180 }], [...ins, ...P3.map((p) => edge(`x${p}`, 'x', p, back, s2))]);
}

function stepTest(name, STEPS, seed) {
  const order = ['weak', 'medium', 'strong'];
  const blocks = order.map((k, i) => ({ k, start: 100 + 400 * i, end: 400 + 400 * i }));
  return {
    name, seed,
    stimulus: { duration: 1500, inputs: { in: blocks.map((b) => ({ kind: 'drive', hz: STEPS[b.k], start: b.start, end: b.end })) } },
    check(r, { m, ports, build }) {
      const ids = P3.map((p) => ports[p]);
      const rate = {};
      for (const b of blocks) rate[b.k] = m.meanRate(r, ids, b.start + 50, b.end);
      const after = m.meanRate(r, ids, 1250, 1500);
      const runaway = r.flags.runaway || rate.strong > 100;
      const deaf = rate.weak < 3, flat = rate.strong < 2 * rate.weak || rate.medium < rate.weak || rate.strong < rate.medium, lingers = after > 2;
      const readouts = [
        { label: 'weak / medium / strong input', value: `${Math.round(rate.weak)} / ${Math.round(rate.medium)} / ${Math.round(rate.strong)} Hz per cell`, ok: !runaway && !deaf && !flat },
        { label: 'after the input stops', value: `${Math.round(after)} Hz`, ok: !lingers },
      ];
      let fail = null;
      const inh = inhibitoryIds(build).length > 0;
      if (runaway) fail = { id: 'runaway', text: inh
        ? 'The cells still run away, firing flat out whatever the input. Your inhibition is there but cannot keep up with them.'
        : 'The cells excite each other into firing flat out, whatever the input, and keep going after it stops.' };
      else if (lingers) fail = { id: 'lingers', text: 'The cells keep firing after the input has stopped: they are keeping each other going.' };
      else if (deaf) fail = { id: 'deaf', text: 'A weak input gets almost no answer. The cells are held down so hard, or for so long, that only a strong input gets through.' };
      else if (flat) fail = { id: 'flat', text: 'The firing does not climb with the input: a stronger input gets about as much as a weaker one, or less. The brake should grow with the cells\' own firing, not with the input.' };
      return { pass: !fail, readouts, fail };
    },
    scope: { show: ['p1', 'p2', 'p3'], mode: 'raster', window: [0, 1500] },
  };
}

const turnItDown = {
  id: '3-2',
  title: 'Turn it down',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'These three pyramidal cells excite each other strongly. Keep their firing in proportion to the input: a little for a weak input, much more for a strong one, silence when it stops. No runaway.',
  palette: motifPalette(['pyr', 'pv', 'som']),
  rules: ['inputs-excite'],
  start: fbStart,
  tests: [stepTest('rising input', { weak: 100, medium: 300, strong: 900 }, 1), stepTest('rising again', { weak: 150, medium: 450, strong: 1200 }, 2)],
  view: null,
  hints: [
    'The more the cells fire, the harder something should hold them back. What could sense how busy they are?',
    'Let the pyramidal cells excite an inhibitory cell that inhibits all three of them.',
  ],
  reveal: {
    title: 'Feedback inhibition',
    text: 'Cortical pyramidal cells excite one another, and those connections alone would turn any input into a seizure. Basket cells driven by the pyramidal cells themselves supply inhibition that rises and falls with the pyramidal cells\' own activity, so their output stays in proportion to their input. In recordings from cortex, excitation and inhibition arriving at a cell rise and fall together (Haider and colleagues, 2006). When inhibition fails, as with drugs that block GABA-A receptors or in some epilepsies, activity runs away.',
  },
  unlocks: [],
  notebook: [
    { id: '3-2-a',
      text: 'Feedback inhibition grows with the {0}, so it acts as a gain control.',
      blanks: [{ answer: 'cells\' own firing', options: ['cells\' own firing', 'strength of the input', 'time since the last meal'] }],
      card: { q: 'In feedback inhibition, what drives the interneuron?', a: 'The very cells it inhibits, so inhibition grows with their firing' } },
    { id: '3-2-b',
      text: 'Without inhibition, strongly connected excitatory cells {0}.',
      blanks: [{ answer: 'run away', options: ['run away', 'fall silent', 'slow down'] }],
      card: { q: 'What do recurrently connected excitatory cells do without inhibition?', a: 'Run away into seizure-like firing that outlasts the input' } },
  ],
  experiment: {
    id: '3-2-x',
    question: 'In the brain\'s version, a drug blocks GABA-A receptors. The cells…',
    options: ['fire a little more', 'run away and keep firing after the input stops', 'fall silent', 'fire in a slow rhythm'], answer: 1,
    build: { nodes: fbBuild().nodes, edges: fbBuild().edges.filter((e) => e.receptor !== 'gabaa') },
    test: 0,
    after: 'With GABA-A blocked, the cells\' excitation of each other runs away and outlasts the input: a seizure in miniature. Blocking GABA-A receptors, for instance with bicuculline, is a standard way to make brain slices seize.',
    card: { q: 'What happens to cortical activity when GABA-A receptors are blocked?', a: 'It runs away into seizure-like discharges' },
  },
  reference: fbBuild(),
  wrong: [
    { name: 'no inhibition', build: fbStart, failId: 'runaway' },
    { name: 'inhibition driven by the input', build: fbBuild({ feedforward: true }), failId: 'flat' },
    { name: 'GABA-B feedback', build: fbBuild({ back: 'gabab' }), failId: 'deaf' },
    { name: 'feedback too weak', build: fbBuild({ s2: 1 }), failId: 'runaway' },
  ],
};

// ---------------------------------------------------------------------------
// 3-3 Loudest wins (lateral inhibition, winner-take-all)
//
// Three input lines each drive one pyramidal cell (fixed AMPA 1). Pass: the cell with the
// loudest input fires at least 8 Hz and every other cell at most a third of that.
//   no inhibition            every cell fires                                 -> 'all-fire'
//   each cell -> own SOM -> the other two cells, GABA-A 2/2, 2/3, 3/1, 3/2     -> pass
//   one SOM shared by all, 2/3                                               -> pass
//   one PV shared by all     all turned down together                        -> 'losers-through'
//   lateral PV (GABA-A)      quiet scene: inhibition wears off between the
//                            winner's spikes                                 -> 'losers-through'
//   lateral SOM 3/3          the middle cell locks the others out            -> 'wrong-winner'
//   strong lateral GABA-B    keeps the first winner after the switch         -> 'stuck'

const IN3 = ['i1', 'i2', 'i3'];
const wtaStart = {
  nodes: [
    ...IN3.map((id, k) => ({ id, type: 'input', x: 80, y: 70 + 110 * k, fixed: true, port: id, label: `line ${k + 1}`, sealed: 'out' })),
    ...P3.map((id, k) => ({ id, type: 'pyr', x: 300, y: 70 + 110 * k, fixed: true, port: id })),
  ],
  edges: IN3.map((i, k) => fixedEdge(`d${k + 1}`, i, P3[k], 'ampa', 1)),
};

function lateral({ type = 'som', s1 = 2, s2 = 2, back = 'gabaa' } = {}) {
  const nodes = P3.map((p, k) => ({ id: `s${k + 1}`, type, x: 560, y: 70 + 110 * k }));
  const edges = P3.flatMap((p, k) => [
    edge(`${p}s`, p, `s${k + 1}`, 'ampa', s1),
    ...P3.filter((q) => q !== p).map((q) => edge(`s${k + 1}${q}`, `s${k + 1}`, q, back, s2)),
  ]);
  return withNodes(wtaStart, nodes, edges);
}
function shared({ type = 'pv', s1 = 2, s2 = 2 } = {}) {
  return withNodes(wtaStart, [{ id: 'x', type, x: 560, y: 180 }],
    P3.flatMap((p) => [edge(`${p}x`, p, 'x', 'ampa', s1), edge(`x${p}`, 'x', p, 'gabaa', s2)]));
}

// Judge one window: `win` is the index (0-2) of the cell that should win.
function judge(r, m, ids, t0, t1, win) {
  const rates = ids.map((id) => m.rate(r, id, t0, t1));
  const top = rates.indexOf(Math.max(...rates));
  const loser = Math.max(...rates.filter((_, k) => k !== win));
  return { rates, top, ok: rates[win] >= 8 && top === win && loser <= rates[win] / 3, silent: rates[win] < 8 && top === win, loserShare: rates[win] ? loser / rates[win] : 1 };
}
function wtaFail(j, build, win) {
  if (j.silent) return { id: 'silent', text: 'Even the cell with the loudest input hardly fires. The competition has silenced everyone.' };
  if (j.top !== win) return { id: 'wrong-winner', text: 'The wrong cell wins. Once one cell gets ahead, it locks the others out, even when another has the louder input.' };
  if (!inhibitoryIds(build).length) return { id: 'all-fire', text: 'Every cell reports its own input. Nothing makes them compete.' };
  return { id: 'losers-through', text: 'The loudest cell fires most, but the others still get through. Inhibition that turns everyone down together, or that wears off between the winner\'s spikes, leaves the losers in the game.' };
}
const rateLine = (j) => j.rates.map((x) => Math.round(x)).join(' / ') + ' Hz';

function sceneTest(name, hzs, win) {
  return {
    name,
    stimulus: { duration: 800, inputs: Object.fromEntries(IN3.map((i, k) => [i, { kind: 'drive', hz: hzs[k] }])) },
    check(r, { m, ports, build }) {
      const j = judge(r, m, P3.map((p) => ports[p]), 200, 800, win);
      return { pass: j.ok, readouts: [{ label: 'cells 1 / 2 / 3', value: rateLine(j), ok: j.ok }], fail: j.ok ? null : wtaFail(j, build, win) };
    },
    scope: { show: ['p1', 'p2', 'p3'], mode: 'raster', window: [0, 800] },
  };
}
const switchTest = {
  name: 'the loudest changes',
  stimulus: {
    duration: 1400,
    inputs: {
      i1: [{ kind: 'drive', hz: 700, start: 0, end: 700 }, { kind: 'drive', hz: 300, start: 700, end: 1400 }],
      i2: { kind: 'drive', hz: 450 },
      i3: [{ kind: 'drive', hz: 300, start: 0, end: 700 }, { kind: 'drive', hz: 700, start: 700, end: 1400 }],
    },
  },
  check(r, { m, ports, build }) {
    const ids = P3.map((p) => ports[p]);
    const a = judge(r, m, ids, 200, 700, 0), b = judge(r, m, ids, 900, 1400, 2);
    const readouts = [
      { label: 'before the change', value: rateLine(a), ok: a.ok },
      { label: 'after the change', value: rateLine(b), ok: b.ok },
    ];
    let fail = null;
    if (!a.ok) fail = wtaFail(a, build, 0);
    else if (!b.ok && b.top === 0) fail = { id: 'stuck', text: 'The first winner keeps winning after another input has become louder. Its hold on the others lasts too long to let go.' };
    else if (!b.ok) fail = wtaFail(b, build, 2);
    return { pass: !fail, readouts, fail };
  },
  scope: { show: ['p1', 'p2', 'p3'], mode: 'raster', window: [0, 1400] },
};

const loudestWins = {
  id: '3-3',
  title: 'Loudest wins',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'Three lines each drive their own pyramidal cell. Only the cell with the loudest input should fire; the others should be held to a third of its rate or less, even when all the inputs are quiet, and the winner should change when the loudest input changes.',
  palette: motifPalette(['pyr', 'pv', 'som']),
  rules: ['inputs-excite'],
  start: wtaStart,
  tests: [sceneTest('loud', [900, 600, 400], 0), sceneTest('quiet', [250, 400, 170], 1), switchTest],
  view: null,
  hints: [
    'Each cell should hold back the others, so that whoever fires most silences the rest.',
    'A pyramidal cell cannot inhibit anything itself. Give each one an inhibitory cell that inhibits the other two.',
    'If the losers slip through between the winner\'s spikes, the inhibition is too brief. Which interneuron\'s inhibition lasts longer?',
  ],
  reveal: {
    title: 'Lateral inhibition',
    text: 'Each cell inhibits its neighbours through local interneurons, so the busiest cell quietens the rest and small differences become large ones. Keffer Hartline found this in the eye of the horseshoe crab in the 1950s. In our own retina, horizontal cells give each cone an inhibitory surround, which exaggerates contrast at edges. In the olfactory bulb, granule cells link mitral cells to one another so that similar smells can be told apart. In cortex, SOM cells collect input from many pyramidal cells and inhibit them all; they suppress responses to large stimuli (Adesnik and colleagues, 2012). Strong enough, lateral inhibition lets only the loudest through: winner-take-all.',
  },
  unlocks: [],
  notebook: [
    { id: '3-3-a',
      text: 'In lateral inhibition, each cell inhibits its {0}, so the most active cell quietens the rest.',
      blanks: [{ answer: 'neighbours', options: ['neighbours', 'own input', 'own axon'] }],
      card: { q: 'What is lateral inhibition?', a: 'Each cell inhibits its neighbours (through interneurons), so the most active ones suppress the rest' } },
    { id: '3-3-b',
      text: 'In the retina, lateral inhibition from horizontal cells exaggerates contrast at {0}.',
      blanks: [{ answer: 'edges', options: ['edges', 'the blind spot', 'the centre of gaze only'] }],
      card: { q: 'What does lateral inhibition in the retina do to an image?', a: 'Exaggerates contrast at edges (centre-surround receptive fields)' } },
    { id: '3-3-c',
      text: 'In the olfactory bulb, lateral inhibition between mitral cells runs through {0} cells.',
      blanks: [{ answer: 'granule', options: ['granule', 'Purkinje', 'motor'] }],
      card: { q: 'Which cells carry lateral inhibition between mitral cells in the olfactory bulb?', a: 'Granule cells' } },
  ],
  experiment: {
    id: '3-3-x',
    question: 'In the brain\'s version, the SOM cells are replaced by basket cells, whose inhibition is brief. With quiet inputs…',
    options: ['the loudest still wins clearly', 'the losers get through', 'nobody fires'], answer: 1,
    build: lateral({ type: 'pv' }),
    test: 1,
    readout(r, { m, ports }) { return [{ label: 'cells 1 / 2 / 3', value: rateLine(judge(r, m, P3.map((p) => ports[p]), 200, 800, 1)) }]; },
    after: 'Basket-cell inhibition fades within about 10 ms. With a quiet input the winner\'s spikes are far apart, so the losers fire in the gaps. Slower, longer-lasting inhibition suits a competition.',
    card: { q: 'Why does brief inhibition make a poor winner-take-all when inputs are weak?', a: 'It wears off between the winner\'s widely spaced spikes, letting the losers fire' },
  },
  reference: lateral(),
  wrong: [
    { name: 'no inhibition', build: wtaStart, failId: 'all-fire' },
    { name: 'one shared PV cell', build: shared(), failId: 'losers-through' },
    { name: 'lateral PV cells', build: lateral({ type: 'pv' }), failId: 'losers-through' },
    { name: 'lateral SOM, strongest', build: lateral({ s1: 3, s2: 3 }), failId: 'wrong-winner' },
  ],
};

// ---------------------------------------------------------------------------
// 3-4 Keep time (PING gamma; the proof level for the spiking engine)
//
// Three fixed pyramidal cells get an independent Poisson drive (stimulus kind 'drive');
// the player must close a loop through a fast inhibitory cell. Volleys are counted with
// m.rhythm(..., { gap: 8 }) so stray single spikes do not count as extra volleys.
// Volleys per second at drive 450 / 800 / 1350 Hz (seed 1):
//   PV loop 3/3 (reference)   34 / 46 / 53     PV loop 2/2 (UI default)  41 / 54 / 58, cv <= .36
//   PV loop 3/2               40 / 53 / 61     PV loop 2/3               45 / 49 / 55, cv .47 at low drive (fails)
//   SOM loop 3/3              14 / 16 / 28 -> 'too-slow'     SOM 2/2   23 / 31 / 38 -> 'too-slow'
//   PV with GABA-B            cv .34-.67, sparse clumps    -> 'too-slow' / 'no-rhythm'
//   excitatory loop           busiest cell 60 / 98 / 134 Hz  -> 'runaway'
//   PV driven by the input instead of the pyramidal cells: no E-before-I order -> 'wrong-order'
//   (input -> PV NMDA 1, PV -> cells GABA-A 1 has 37-53 volleys/s but its PV spikes do not
//   follow pyramidal spikes). Beat: cv <= 0.42 of the intervals between volleys.
// Brute force (scripts/enumerate.mjs 3-4, one added cell, up to 3 class edges): 52 of 2836
//   simulated builds pass; the six-synapse ones are PV loops 3/3, 3/2, 2/2, 3/1. Seven-synapse
//   passes use a SOM cell with weak (strength 1) GABA-A plus extra drive: SOM-paced low gamma,
//   which real cortex also has.
// Experiment: the reference with the PV cell's inhibition lasting 25 ms instead of 10 slows
// the rhythm (see the 3-4-x numbers in test output).

const W = 200, T = 1000;              // measure from 200 ms (settling) to the end
const BAND = [30, 80];

// Fraction of the player's inhibitory spikes that follow a pyramidal spike within 8 ms.
function leadShare(r, m, pyrIds, inhIds) {
  const e = pyrIds.flatMap((id) => m.spikesOf(r, id, W, T)).sort((a, b) => a - b);
  const i = inhIds.flatMap((id) => m.spikesOf(r, id, W, T));
  if (!i.length) return null;
  let led = 0;
  for (const t of i) {
    let lo = 0, hi = e.length;           // last pyramidal spike before t
    while (lo < hi) { const mid = (lo + hi) >> 1; if (e[mid] < t) lo = mid + 1; else hi = mid; }
    if (lo > 0 && t - e[lo - 1] <= 8) led++;
  }
  return led / i.length;
}

function checkGamma(r, { m, ports, build }) {
  const ids = P3.map((p) => ports[p]);
  const q = m.rhythm(r, ids, W, T, { gap: 8 });
  const busiest = r.flags.maxExcHz ?? 0;
  const per = Math.round(q.perSec);
  // cv 0.42: PV loops with GABA-A reach at most 0.41 (2/2) over seeds 1-3; loops through
  // weak GABA-B give 0.42-0.57 (scattered spikes merged into irregular "volleys").
  const steady = q.cv != null && q.cv <= 0.42;
  const runaway = r.flags.runaway || busiest > 75;
  const inBand = per >= BAND[0] && per <= BAND[1];
  const lead = leadShare(r, m, ids, inhibitoryIds(build));
  const ordered = lead == null || lead >= 0.7;
  const readouts = [
    { label: 'volleys per second', value: `${per}`, ok: inBand },
    { label: 'beat', value: q.cv == null ? 'none' : steady ? 'steady' : 'ragged', ok: steady },
    { label: 'busiest moment', value: `${Math.round(busiest)} Hz per cell`, ok: !runaway },
  ];
  if (lead != null) readouts.push({ label: 'inhibitory spikes just after a pyramidal spike', value: `${Math.round(lead * 100)}%`, ok: ordered });
  let fail = null;
  if (runaway) fail = { id: 'runaway', text: 'The cells fire flat out, with nothing to hold them back.' };
  else if (per < BAND[0]) fail = { id: 'too-slow', text: 'The cells fire in rare clumps, then stay quiet for a long time. Whatever silences them lasts far too long.' };
  else if (!steady) fail = { id: 'no-rhythm', text: 'The cells fire, but not together. There is no steady beat.' };
  else if (per > BAND[1]) fail = { id: 'too-fast', text: 'The volleys come too fast. Something should make the cells wait a little longer between them.' };
  else if (!ordered) fail = { id: 'wrong-order', text: 'There is a beat, but the inhibitory cells are not answering the pyramidal cells: they fire on their own schedule. In this circuit the pyramidal cells should call each beat and the inhibition should follow.' };
  return { pass: !fail, readouts, fail };
}

const driveTest = (name, hz) => ({
  name,
  stimulus: { duration: T, inputs: { in: { kind: 'drive', hz } } },
  check: checkGamma,
  scope: { show: ['p1', 'p2', 'p3'], mode: 'raster', window: [200, 600] },
});

const gammaStart = {
  nodes: [
    { id: 'in', type: 'input', x: 80, y: 180, fixed: true, port: 'in', label: 'drive' },
    { id: 'p1', type: 'pyr', x: 330, y: 80, fixed: true, port: 'p1' },
    { id: 'p2', type: 'pyr', x: 330, y: 180, fixed: true, port: 'p2' },
    { id: 'p3', type: 'pyr', x: 330, y: 280, fixed: true, port: 'p3' },
  ],
  edges: P3.map((p) => edge(`d${p}`, 'in', p, 'ampa', 1)),
};

// A loop through one extra cell `x` of the given type and return receptor.
function loop(type, back, s1 = 3, s2 = 3, xOpts) {
  const b = structuredClone(gammaStart);
  b.nodes.push({ id: 'x', type, x: 560, y: 180, ...(xOpts ? { opts: xOpts } : {}) });
  for (const p of P3) {
    b.edges.push(edge(`${p}x`, p, 'x', 'ampa', s1));
    b.edges.push(edge(`x${p}`, 'x', p, back, s2));
  }
  return b;
}

const keepTime = {
  id: '3-4',
  title: 'Keep time',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'A steady drive arrives at three pyramidal cells. Make them fire together in steady volleys, 30 to 80 a second, at all three drive levels, with the pyramidal cells leading each volley. No runaway.',
  palette: motifPalette(['pyr', 'pv', 'som']),
  rules: ['inputs-excite'],
  start: gammaStart,
  tests: [driveTest('drive low', 450), driveTest('drive medium', 800), driveTest('drive high', 1350)],
  view: null,
  hints: [
    'Each volley should end by silencing the cells for a short while. Who could do that, and who would tell it when?',
    'Let the pyramidal cells excite one fast inhibitory cell, and let it inhibit all of them. The inhibition must be brief.',
  ],
  reveal: {
    title: 'How cortex does it: PING',
    text: 'This is the pyramidal-interneuron gamma loop (PING). Pyramidal cells fire, PV basket cells answer within a millisecond or two, and fast GABA-A inhibition silences everyone. As it wears off, the best-driven cells fire first and the cycle repeats, 30 to 80 times a second. How long the inhibition lasts sets the pace, and stronger drive quickens it. Fast rhythms like this have been seen in the EEG since the 1930s; the loop behind them was worked out in the 1990s and 2000s, and PV cells were shown to pace gamma by switching them on and off with light in 2009.',
  },
  unlocks: [],
  notebook: [
    { id: '3-4-a',
      text: 'The gamma period is mostly set by how long {0} inhibition lasts, and stronger drive shortens it.',
      blanks: [{ answer: 'GABA-A', options: ['AMPA', 'NMDA', 'GABA-A', 'GABA-B'] }],
      card: { q: 'In PING, what sets the period of the gamma rhythm?', a: 'Mostly how long the PV cells\' GABA-A inhibition lasts (about 10-25 ms), shortened by stronger drive to the pyramidal cells' } },
    { id: '3-4-b',
      text: 'Gamma comes from a loop of pyramidal cells and fast-spiking {0} interneurons.',
      blanks: [{ answer: 'PV', options: ['PV', 'SOM', 'VIP'] }],
      card: { q: 'Which interneurons pace cortical gamma?', a: 'PV (fast-spiking basket) cells' } },
    { id: '3-4-c',
      text: 'With slow {0} inhibition, the loop fires in rare clumps instead of a fast beat.',
      blanks: [{ answer: 'GABA-B', options: ['GABA-A', 'GABA-B', 'AMPA'] }],
      card: { q: 'Why can GABA-B inhibition not pace gamma?', a: 'It lasts hundreds of ms, far longer than a 12-30 ms gamma cycle' } },
    { id: '3-4-d',
      text: 'Stronger drive makes the gamma rhythm a little {0}.',
      blanks: [{ answer: 'faster', options: ['faster', 'slower', 'stop'] }],
      card: { q: 'What does stronger drive do to PING gamma frequency?', a: 'Raises it a little (cells recover from inhibition sooner)' } },
  ],
  experiment: {
    id: '3-4-x',
    question: 'In the brain\'s version, the basket cell\'s inhibition is made to last about two and a half times longer. The rhythm…',
    options: ['stops', 'slows', 'speeds up', 'is unchanged'], answer: 1,
    build: loop('pv', 'gabaa', 3, 3, { ipscTau: 25 }),
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'volleys per second', value: `${Math.round(m.rhythm(r, P3.map((p) => ports[p]), W, T, { gap: 8 }).perSec)}` }];
    },
    after: 'The volleys come further apart: after each one the pyramidal cells must wait longer for the inhibition to wear off. Drugs that make GABA-A currents last longer, such as barbiturates, slow gamma in brain slices.',
    card: { q: 'What happens to gamma if GABA-A inhibition lasts longer?', a: 'It slows' },
  },
  reference: loop('pv', 'gabaa'),
  wrong: [
    { name: 'excitation only', build: loop('pyr', 'ampa'), failId: 'runaway' },
    { name: 'PV with GABA-B', build: loop('pv', 'gabab'), failId: 'too-slow' },
    { name: 'SOM instead of PV', build: loop('som', 'gabaa'), failId: 'too-slow' },
    { name: 'PV driven by the input, not the cells', build: withNodes(gammaStart, [{ id: 'x', type: 'pv', x: 560, y: 180 }],
      [edge('inx', 'in', 'x', 'nmda', 1), ...P3.map((p) => edge(`x${p}`, 'x', p, 'gabaa', 1))]), failId: 'wrong-order' },
  ],
};

// ---------------------------------------------------------------------------
// 3-5 Swim (half-centre oscillator)
//
// The brainstem drives the left and right spinal excitatory interneurons (part 'ein',
// strong K(Ca): each burst tires itself out). Pass: the two sides take turns (opposition,
// the correlation of their smoothed activity, at most -0.35) at least once every two
// seconds, at a slow and a fast drive (400 and 1200 Hz), and neither side dominates.
// Opposition / cycles per second at drive 400 | 1200 (seed 1):
//   nothing added              0.00 / 4.4 | 0.12 / 9.7                -> 'uncoordinated'
//   each side excites the other +0.24 | +0.39                         -> 'stiff'
//   crossing cin cells 2/2     -0.52 / 3.6 | -0.76 / 6.1  (seeds 2, 3 similar) -> pass
//   cin 2/3, 3/2               -0.54 / 2.5 | -0.86 / 1.7 ; -0.56 / 1.9 | -0.87 / 0.8 -> pass
//   cin 3/3                    one side holds the body bent at the fast drive
//   cin 1/2                    -0.06 at the slow drive (one spike does not fire it) -> 'uncoordinated'
//   PV basket cells 2/2        ~0: their 10 ms inhibition is too brief -> 'uncoordinated'
//   (grid of 72 two-cell builds: cin AMPA 2 x GABA-A 1-3 and AMPA 3 x 1-2 pass, and PV at AMPA 3
//   x GABA-A 2-3 passes too; enumerate.mjs (grouped) also finds one shared cin, L/R -> cin AMPA 3,
//   cin -> L/R GABA-A 2: shared inhibition plus fatigue also alternates)
//   only one crossing cell     17/12 | 51/16 spikes per second       -> 'lopsided'
//   cin with GABA-B 3/3        one side silenced                     -> 'lopsided'

const swimStart = {
  nodes: [
    { id: 'in', type: 'input', x: 80, y: 180, fixed: true, port: 'in', label: 'brainstem', sealed: 'out' },
    { id: 'L', type: 'ein', x: 330, y: 80, fixed: true, port: 'left', label: 'left side' },
    { id: 'R', type: 'ein', x: 330, y: 280, fixed: true, port: 'right', label: 'right side' },
  ],
  edges: [fixedEdge('dL', 'in', 'L', 'ampa', 1), fixedEdge('dR', 'in', 'R', 'ampa', 1)],
};

function halfCentre({ type = 'cin', s1 = 2, s2 = 2, back = 'gabaa', sides = 2 } = {}) {
  const nodes = [{ id: 'xl', type, x: 560, y: 110, label: 'crosses to right' }], edges = [edge('Lx', 'L', 'xl', 'ampa', s1), edge('xR', 'xl', 'R', back, s2)];
  if (sides === 2) { nodes.push({ id: 'xr', type, x: 560, y: 250, label: 'crosses to left' }); edges.push(edge('Rx', 'R', 'xr', 'ampa', s1), edge('xL', 'xr', 'L', back, s2)); }
  return withNodes(swimStart, nodes, edges);
}
const mutual = withNodes(swimStart, [], [edge('LR', 'L', 'R', 'ampa', 2), edge('RL', 'R', 'L', 'ampa', 2)]);

const SW = [200, 2000];
function swimTest(name, hz) {
  return {
    name,
    stimulus: { duration: SW[1], inputs: { in: { kind: 'drive', hz } } },
    check(r, { m, ports, build }) {
      const [l, rr] = [ports.left, ports.right];
      const rl = m.rate(r, l, ...SW), rrt = m.rate(r, rr, ...SW);
      const c = opposition(r, l, rr, ...SW), f = switches(r, l, rr, ...SW);
      const lopsided = Math.max(rl, rrt) > 2 * Math.min(rl, rrt) + 2;
      const opposed = c <= -0.35, often = f >= 0.5;
      const readouts = [
        { label: 'left / right', value: `${Math.round(rl)} / ${Math.round(rrt)} spikes per second`, ok: !lopsided },
        { label: 'the two sides', value: c >= 0.15 ? 'fire together' : c > -0.35 ? 'ignore each other' : 'take turns', ok: opposed },
        { label: 'left-right cycles per second', value: f.toFixed(1), ok: often },
      ];
      let fail = null;
      const inh = inhibitoryIds(build);
      if (rl < 2 && rrt < 2) fail = { id: 'silent', text: 'Neither side fires. The body lies still.' };
      else if (lopsided) fail = { id: 'lopsided', text: 'One side fires far more than the other, so the body curls towards it. Each side should be able to hold the other down in turn.' };
      else if (c >= 0.15) fail = { id: 'stiff', text: 'The two sides fire at the same moments. Both sides of the body pull together and it stiffens instead of swimming.' };
      else if (!opposed) fail = { id: 'uncoordinated', text: inh.some((id) => typeOf(build, id) === 'pv')
        ? 'Each side still fires on its own schedule. A basket cell\'s inhibition is over in about 10 ms, so unless it fires hard and often it cannot hold the other side down for a whole stroke.'
        : inh.length
          ? 'Each side still fires mostly on its own schedule. Your inhibition is there, but it does not reliably hold the other side down. Right idea, too weak.'
          : 'Each side fires on its own schedule, ignoring the other. Nothing makes one side wait while the other fires.' };
      else if (!often) fail = { id: 'stuck', text: 'The sides take turns too rarely: one holds the body bent for a second or more before letting go.' };
      return { pass: !fail, readouts, fail };
    },
    scope: { show: ['L', 'R'], mode: 'raster', window: [200, 1400] },
  };
}

const swim = {
  id: '3-5',
  title: 'Swim',
  engine: 'spiking',
  client: 'Lamprey spinal cord',
  job: 'The brainstem sends a steady drive to both sides of the spinal cord. Make the left and right sides take turns, so the body bends one way and then the other and the animal swims, at a slow drive and a fast one.',
  palette: motifPalette(['ein', 'cin', 'pv']),
  rules: ['inputs-excite'],
  start: swimStart,
  tests: [swimTest('slow swimming', 400), swimTest('fast swimming', 1200)],
  view: 'swim',
  hints: [
    'While one side fires, the other should be held quiet. Each side tires after a burst of firing; what happens to the other side then?',
    'An excitatory cell cannot inhibit. Let each side excite a crossing inhibitory cell that inhibits the other side.',
  ],
  reveal: {
    title: 'Half-centres',
    text: 'Two groups of cells, each exciting its own side and inhibiting the other, take turns: one side fires until it tires, the other is released, and so on. Thomas Graham Brown proposed this in 1911, after finding that a cat\'s spinal cord could still produce stepping movements with its sensory nerves cut. Sten Grillner and colleagues traced the circuit in the lamprey, a jawless fish whose isolated spinal cord keeps producing the swimming rhythm in a dish: excitatory interneurons drive their own side, and crossing interneurons inhibit the other side with glycine. The brainstem only has to switch it on.',
  },
  unlocks: [],
  notebook: [
    { id: '3-5-a',
      text: 'A half-centre oscillator is two groups of cells that {0} each other.',
      blanks: [{ answer: 'inhibit', options: ['inhibit', 'excite', 'ignore'] }],
      card: { q: 'What is a half-centre oscillator?', a: 'Two groups of cells that inhibit each other, so they fire in turn' } },
    { id: '3-5-b',
      text: 'Each burst ends because the active side {0}, releasing the other side from inhibition.',
      blanks: [{ answer: 'tires', options: ['tires', 'is excited', 'is cut'] }],
      card: { q: 'In a half-centre oscillator, why does each burst end?', a: 'The active side tires (adaptation), so its inhibition of the other side fades' } },
    { id: '3-5-c',
      text: 'Graham Brown proposed the half-centre in {0}, after showing that a cat\'s spinal cord can step with its sensory nerves cut.',
      blanks: [{ answer: '1911', options: ['1871', '1911', '1971'] }],
      card: { q: 'Who proposed the half-centre model of the spinal rhythm, and when?', a: 'Thomas Graham Brown, 1911' } },
    { id: '3-5-d',
      text: 'In the swimming lamprey, the crossing inhibitory cells release {0}.',
      blanks: [{ answer: 'glycine', options: ['glycine', 'dopamine', 'acetylcholine'] }],
      card: { q: 'What transmitter do the crossing inhibitory interneurons of the lamprey spinal cord release?', a: 'Glycine' } },
  ],
  experiment: {
    id: '3-5-x',
    question: 'In the brain\'s version, the crossing cell on the right side is cut, so only the left side can inhibit the right. At the fast drive the animal…',
    options: ['swims as before', 'curls to one side', 'stiffens', 'swims faster'], answer: 1,
    build: halfCentre({ sides: 1 }),
    test: 1,
    after: 'With only one side able to inhibit the other, the left side wins nearly every contest and fires most of the time, so the body bends to the left. Both crossings are needed for turns to be taken.',
    card: { q: 'What does a half-centre oscillator need on both sides to alternate?', a: 'Inhibition of the other side: with only one crossing, one side dominates' },
  },
  reference: halfCentre(),
  wrong: [
    { name: 'nothing added', build: swimStart, failId: 'uncoordinated' },
    { name: 'each side excites the other', build: mutual, failId: 'stiff' },
    { name: 'basket cells', build: halfCentre({ type: 'pv' }), failId: 'uncoordinated' },
    { name: 'one crossing only', build: halfCentre({ sides: 1 }), failId: 'lopsided' },
  ],
};

// ---------------------------------------------------------------------------
// 3-6 Open the gate (disinhibition)
//
// A sensory line drives the reader at strength 3, but a SOM cell kept busy by local
// activity (opts.bias 2, ~20 Hz) holds it shut with GABA-A 3. Pass: with the attention line
// on, the reader relays at least half the sensory spikes; without it, almost none; and
// attention alone does not fire it. Sensory spikes followed (no attention -> attention):
//   attention -> VIP -> SOM, 2/1..2/3     0 -> 0.50-0.67      3/x  0 -> 0.75-0.83   -> pass
//   VIP 1/x                               0 -> 0.17 (VIP barely fires)            -> 'shut'
//   attention -> reader, AMPA 1-2 / NMDA   0 -> 0.08-0.17                          -> 'shut'
//   attention -> reader, AMPA 3            fires 18 Hz to attention alone          -> 'fires-alone'
//   sensory -> VIP -> SOM                  the gate opens with no attention        -> 'leaks'

const gateStart = {
  nodes: [
    { id: 'sens', type: 'input', x: 80, y: 80, fixed: true, port: 'sens', label: 'sensory' },
    { id: 'att', type: 'input', x: 80, y: 290, fixed: true, port: 'attend', label: 'attention' },
    { id: 'som', type: 'som', x: 450, y: 210, fixed: true, port: 'som', label: 'SOM (busy)', opts: { bias: 2 } },
    { id: 'out', type: 'pyr', x: 640, y: 80, fixed: true, port: 'out', sealed: 'out', label: 'reader' },
  ],
  edges: [fixedEdge('so', 'sens', 'out', 'ampa', 3), fixedEdge('io', 'som', 'out', 'gabaa', 3)],
};
const gate = (s1 = 2, s2 = 2, from = 'att') => withNodes(gateStart, [{ id: 'v', type: 'vip', x: 260, y: 290 }],
  [edge('av', from, 'v', 'ampa', s1), edge('vs', 'v', 'som', 'gabaa', s2)]);

const SENS = { kind: 'regular', hz: 20, start: 100, end: 700 };
const ATT = { kind: 'drive', hz: 100, start: 100, end: 700 };
function gateTest(name, inputs, want) {
  return {
    name,
    stimulus: { duration: 700, inputs },
    check(r, { m, ports, build }) {
      const follow = inputs.sens ? m.followRatio(r, ports.out, 'sens', 100, 700) : null;
      const outHz = m.rate(r, ports.out, 100, 700), somHz = m.rate(r, ports.som, 100, 700);
      const readouts = [];
      if (follow != null) readouts.push({ label: 'sensory spikes relayed', value: `${Math.round(follow * 100)}%`, ok: want === 'open' ? follow >= 0.35 : follow <= 0.1 });
      else readouts.push({ label: 'reader', value: `${Math.round(outHz)} Hz`, ok: outHz <= 3 });
      readouts.push({ label: 'SOM cell', value: `${Math.round(somHz)} Hz` });
      let fail = null;
      if (want === 'shut' && follow > 0.1) fail = { id: 'leaks', text: 'The sensory signal gets through with no attention asked for. The gate should stay shut until the attention line is active.' };
      else if (want === 'quiet' && outHz > 3) fail = { id: 'fires-alone', text: 'The reader fires to the attention signal itself. It should relay the sensory signal, not make up its own.' };
      else if (want === 'open' && follow < 0.35) {
        const inh = inhibitoryIds(build).length > 0;
        fail = { id: 'shut', text: somHz >= 8 && inh
          ? 'Attention arrives, but the SOM cell keeps firing and the gate stays mostly shut. Right idea, too weak.'
          : somHz >= 8
            ? 'Attention arrives, but the SOM cell keeps firing and its inhibition still wins. Adding excitation to the reader is not enough to open the gate.'
            : 'The SOM cell is quiet, yet the sensory signal still does not get through.' };
      }
      return { pass: !fail, readouts, fail };
    },
    scope: { show: ['sens', 'som', 'out'], mode: 'raster', window: [0, 700] },
  };
}

const openTheGate = {
  id: '3-6',
  title: 'Open the gate',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'A busy SOM cell keeps the reader shut. Let the sensory signal through only while the attention line is active: relay at least a third of the sensory spikes then, almost none otherwise, and never fire for attention alone.',
  palette: motifPalette(['pyr', 'vip']),
  rules: ['inputs-excite'],
  start: gateStart,
  tests: [
    gateTest('sensory, no attention', { sens: SENS }, 'shut'),
    gateTest('sensory with attention', { sens: SENS, att: ATT }, 'open'),
    gateTest('attention alone', { att: ATT }, 'quiet'),
  ],
  view: null,
  hints: [
    'The reader already gets plenty of sensory excitation. What is stopping it?',
    'You cannot inhibit the SOM cell straight from the attention line: input lines only excite. Excite a cell that can.',
  ],
  reveal: {
    title: 'Disinhibition',
    text: 'Inhibiting an inhibitor opens a gate without adding any excitation of its own, so the cell relays its input faithfully instead of firing on its own. In cortex, inputs from other areas and from the brain\'s arousal systems excite VIP cells in the upper layers; VIP cells inhibit SOM cells, and SOM cells release their hold on the pyramidal cells\' dendrites. In mice, whisking or running switches this gate on (Lee and colleagues, 2013; Fu and colleagues, 2014). The basal ganglia use the same trick on a larger scale: their output nuclei hold the thalamus under constant inhibition, and the striatum inhibits them to release a chosen movement. That circuit comes in chapter 5.',
  },
  unlocks: [],
  notebook: [
    { id: '3-6-a',
      text: 'VIP interneurons mostly inhibit {0} interneurons.',
      blanks: [{ answer: 'SOM', options: ['SOM', 'pyramidal', 'motor'] }],
      card: { q: 'What do VIP interneurons mostly inhibit?', a: 'SOM interneurons (so exciting VIP cells disinhibits pyramidal cells)' } },
    { id: '3-6-b',
      text: 'Inhibiting an inhibitor opens a gate. This is called {0}.',
      blanks: [{ answer: 'disinhibition', options: ['disinhibition', 'feedback', 'adaptation'] }],
      card: { q: 'What is disinhibition?', a: 'Inhibiting an inhibitory cell, which releases its targets' } },
    { id: '3-6-c',
      text: 'In the basal ganglia, the output nuclei inhibit the thalamus all the time, and the striatum {0} them to let a movement through.',
      blanks: [{ answer: 'inhibits', options: ['inhibits', 'excites', 'ignores'] }],
      card: { q: 'How does the striatum release a movement through the basal ganglia?', a: 'By inhibiting the output nuclei (GPi/SNr), which disinhibits the thalamus' } },
  ],
  experiment: {
    id: '3-6-x',
    question: 'In the brain\'s version, the SOM cell is silenced with light. With no attention signal, the sensory spikes…',
    options: ['are still blocked', 'get through', 'fire the reader constantly, even between them'], answer: 1,
    // silenced: its tonic drive is taken away, so it never fires
    build: { nodes: gate().nodes.map((n) => (n.id === 'som' ? { ...n, opts: { ...n.opts, bias: 0 } } : n)), edges: gate().edges },
    label: 'SOM cell silenced',
    test: 0,
    after: 'With the SOM cell out of the way the reader relays every sensory spike, attention or not. The gate is not an extra input; it is the removal of a brake that is normally on.',
    card: { q: 'What happens to a pyramidal cell\'s sensory responses when SOM interneurons are silenced?', a: 'They grow: SOM cells normally hold them back' },
  },
  reference: gate(),
  wrong: [
    { name: 'attention excites the reader', build: withNodes(gateStart, [], [edge('ao', 'att', 'out', 'ampa', 2)]), failId: 'shut' },
    { name: 'attention excites the reader strongly', build: withNodes(gateStart, [], [edge('ao', 'att', 'out', 'ampa', 3)]), failId: 'fires-alone' },
    { name: 'VIP too weakly driven', build: gate(1, 2), failId: 'shut' },
    { name: 'gate opened by the sensory line', build: gate(3, 3, 'sens'), failId: 'leaks' },
  ],
};

// ---------------------------------------------------------------------------
// 3-7 Hold that thought (persistent activity)
//
// Three pyramidal cells sit close to threshold (opts.bias 0.85; in a working animal
// background input keeps prefrontal cells depolarised). A 100 ms cue fires them; the job
// is to keep them firing until a clear signal, then stop. Mean rate during the delay
// (all-to-all recurrent edges among the three, cue 100 Hz for 100 ms):
//   NMDA 3 all to all + clear -> PV -> cells (2/2, 3/3 or GABA-B)   ~58 Hz, silent after -> pass
//   NMDA 1-2, AMPA 1-3               0 (forgets at once)                                 -> 'forgets'
//   NMDA 3 plus AMPA 1               ~110 Hz, runaway                                    -> 'runaway'
//   NMDA 3 + feedback PV             0: persistence is all-or-none                       -> 'forgets'
//   NMDA 3 with no clear path        never stops                                         -> 'stuck'
// Weaker bias (0.7) holds for ~400 ms and then fades.

const holdStart = {
  nodes: [
    { id: 'cue', type: 'input', x: 80, y: 90, fixed: true, port: 'cue', label: 'cue' },
    { id: 'clr', type: 'input', x: 80, y: 290, fixed: true, port: 'clear', label: 'clear' },
    ...P3.map((id, k) => ({ id, type: 'pyr', x: [330, 560, 330][k], y: [70, 180, 290][k], fixed: true, port: id, opts: { bias: 0.85 } })),
  ],
  edges: P3.map((p) => fixedEdge(`c${p}`, 'cue', p, 'ampa', 2)),
};
function hold({ rec = [['nmda', 3]], clear = { type: 'pv', s1: 3, s2: 3, back: 'gabaa' }, feedback = false } = {}) {
  const nodes = [], edges = [];
  for (const [receptor, s] of rec) for (const p of P3) for (const q of P3) if (p !== q) edges.push(edge(`${p}${q}${receptor}`, p, q, receptor, s));
  if (clear) {
    nodes.push({ id: 'x', type: clear.type, x: 200, y: 190 });
    edges.push(edge('cx', 'clr', 'x', 'ampa', clear.s1), ...P3.map((p) => edge(`x${p}`, 'x', p, clear.back, clear.s2)));
  }
  if (feedback) {
    nodes.push({ id: 'f', type: 'pv', x: 640, y: 300 });
    edges.push(...P3.flatMap((p) => [edge(`${p}f`, p, 'f', 'ampa', 2), edge(`f${p}`, 'f', p, 'gabaa', 2)]));
  }
  return withNodes(holdStart, nodes, edges);
}

const CUE = (t) => ({ kind: 'poisson', hz: 100, start: t, end: t + 100 });
const CLEAR = (t) => ({ kind: 'regular', hz: 200, start: t, end: t + 50 });

function holdFail(r, m, ids, build, early) {
  if (r.flags.runaway) return { id: 'runaway', text: 'The cells fire flat out: the memory has become a seizure.' };
  const fbInh = build.edges.some((e) => ids.includes(e.from) && INHIBITORY.has(typeOf(build, e.to)));
  if (fbInh) return { id: 'forgets', text: 'The activity dies away. Holding activity is all or nothing here: inhibition that grows with the cells\' own firing tips them back to silence.' };
  return { id: 'forgets', text: early > 5
    ? 'The cells hold on for a moment after the cue, then the activity fades. They need to keep each other going for longer.'
    : 'The activity dies as soon as the cue ends. Nothing keeps it going.' };
}

const holdTests = [
  {
    name: 'cue, wait, clear',
    stimulus: { duration: 2400, inputs: { cue: CUE(200), clr: CLEAR(1600) } },
    check(r, { m, ports, build }) {
      const ids = P3.map((p) => ports[p]);
      const before = m.meanRate(r, ids, 0, 200), early = m.meanRate(r, ids, 400, 800), late = m.meanRate(r, ids, 1200, 1600), after = m.meanRate(r, ids, 1800, 2400);
      const held = late >= 5 && !r.flags.runaway;
      const readouts = [
        { label: 'during the wait', value: `${Math.round(late)} Hz per cell`, ok: held },
        { label: 'after the clear signal', value: `${Math.round(after)} Hz per cell`, ok: after <= 1 },
      ];
      let fail = null;
      if (before > 0) fail = { id: 'restless', text: 'The cells fire before the cue arrives. There is nothing yet to remember.' };
      else if (!held) fail = holdFail(r, m, ids, build, early);
      else if (after > 1) fail = { id: 'stuck', text: inhibitoryIds(build).length
        ? 'The memory holds, but the clear signal does not stop it. Right idea, too weak.'
        : 'The memory holds, but nothing can clear it. It will last for ever.' };
      return { pass: !fail, readouts, fail };
    },
    scope: { show: ['cue', 'p1', 'p2', 'p3', 'clr'], mode: 'raster', window: [0, 2400] },
  },
  {
    name: 'no cue',
    stimulus: { duration: 1000, inputs: { clr: CLEAR(500) } },
    check(r, { m, ports }) {
      const hzAll = m.meanRate(r, P3.map((p) => ports[p]), 0, 1000);
      const pass = hzAll <= 1;
      return { pass, readouts: [{ label: 'cells', value: `${Math.round(hzAll)} Hz`, ok: pass }],
        fail: pass ? null : { id: 'restless', text: 'The cells fire with no cue to remember.' } };
    },
    scope: { show: ['p1', 'p2', 'p3', 'clr'], mode: 'raster', window: [0, 1000] },
  },
  {
    name: 'clear, then a new cue',
    stimulus: { duration: 2000, inputs: { cue: [CUE(200), CUE(1100)], clr: CLEAR(800) } },
    check(r, { m, ports, build }) {
      const ids = P3.map((p) => ports[p]);
      const gap = m.meanRate(r, ids, 950, 1100), second = m.meanRate(r, ids, 1500, 2000), early = m.meanRate(r, ids, 1250, 1500);
      const ok2 = second >= 5 && !r.flags.runaway;
      const readouts = [
        { label: 'after clearing', value: `${Math.round(gap)} Hz per cell`, ok: gap <= 1 },
        { label: 'holding the new cue', value: `${Math.round(second)} Hz per cell`, ok: ok2 },
      ];
      let fail = null;
      if (gap > 1) fail = { id: 'stuck', text: 'The clear signal does not stop the memory.' };
      else if (!ok2) fail = second < 5 && m.meanRate(r, ids, 400, 800) >= 5
        ? { id: 'no-reload', text: 'After clearing, the cells cannot take in a new cue: the clearing inhibition lasts too long.' }
        : holdFail(r, m, ids, build, early);
      return { pass: !fail, readouts, fail };
    },
    scope: { show: ['cue', 'p1', 'p2', 'p3', 'clr'], mode: 'raster', window: [0, 2000] },
  },
];

const holdThatThought = {
  id: '3-7',
  title: 'Hold that thought',
  engine: 'spiking',
  client: 'Prefrontal cortex',
  job: 'A brief cue fires these three cells. Keep them firing after the cue has gone, for more than a second, until the clear signal arrives; then they should fall silent, ready for the next cue. No runaway.',
  palette: motifPalette(['pyr', 'pv', 'som']),
  rules: ['inputs-excite'],
  start: holdStart,
  tests: holdTests,
  view: null,
  hints: [
    'Once the cue has gone, the only thing that can keep the cells firing is each other.',
    'Fast excitation fades between spikes. Which receptor lingers for about 100 ms? Every cell will need it from both of the others, at full strength.',
    'To clear the memory, the clear line must silence all three cells at once, briefly.',
  ],
  reveal: {
    title: 'Persistent activity',
    text: 'Cells that excite one another strongly enough can keep firing after their input has gone, holding a memory as activity. Joaquin Fuster (1971) and Patricia Goldman-Rakic\'s laboratory (Funahashi and colleagues, 1989) found such cells in the prefrontal cortex of monkeys: they fire throughout a delay of several seconds while the monkey keeps a cue in mind. Xiao-Jing Wang argued that slow NMDA receptors make this activity stable (1999), and blocking NMDA receptors in monkey prefrontal cortex reduces the delay firing (Wang and colleagues, 2013). Here the memory is all or nothing and the cells fire fast; real circuits hold it at modest rates, balanced by inhibition.',
  },
  unlocks: [],
  notebook: [
    { id: '3-7-a',
      text: 'A memory can be held as activity: cells that excite one another keep firing after the {0} has gone.',
      blanks: [{ answer: 'cue', options: ['cue', 'cell', 'synapse'] }],
      card: { q: 'How can a circuit hold a memory for seconds without changing any synapse?', a: 'As persistent activity: recurrently connected cells keep each other firing after the cue' } },
    { id: '3-7-b',
      text: 'Slow {0} receptors suit holding activity better than fast AMPA receptors.',
      blanks: [{ answer: 'NMDA', options: ['NMDA', 'GABA-A', 'GABA-B'] }],
      card: { q: 'Why are NMDA receptors thought to matter for persistent activity?', a: 'They last about 100 ms, bridging the gaps between spikes so recurrent excitation does not die out' } },
    { id: '3-7-c',
      text: 'Cells in {0} cortex keep firing while a monkey holds a cue in mind through a delay.',
      blanks: [{ answer: 'prefrontal', options: ['prefrontal', 'primary visual', 'motor'] }],
      card: { q: 'Where did Fuster and Goldman-Rakic find delay-period activity?', a: 'Prefrontal cortex' } },
  ],
  experiment: {
    id: '3-7-x',
    question: 'In the brain\'s version, a drug blocks NMDA receptors. After the cue, the cells…',
    options: ['hold on as before', 'stop firing soon after the cue ends', 'run away'], answer: 1,
    build: { nodes: hold().nodes, edges: hold().edges.filter((e) => e.receptor !== 'nmda') },
    test: 0,
    after: 'Without NMDA receptors the cells stop as soon as the cue ends: fast AMPA excitation alone fades between spikes. Blocking NMDA receptors in monkey prefrontal cortex likewise weakens delay activity.',
    card: { q: 'What happens to prefrontal delay activity when NMDA receptors are blocked?', a: 'It weakens or collapses' },
  },
  reference: hold(),
  wrong: [
    { name: 'AMPA instead of NMDA', build: hold({ rec: [['ampa', 3]] }), failId: 'forgets' },
    { name: 'NMDA too weak', build: hold({ rec: [['nmda', 2]] }), failId: 'forgets' },
    { name: 'NMDA and AMPA', build: hold({ rec: [['nmda', 3], ['ampa', 1]] }), failId: 'runaway' },
    { name: 'no clear path', build: hold({ clear: null }), failId: 'stuck' },
    { name: 'feedback inhibition added', build: hold({ feedback: true }), failId: 'forgets' },
  ],
};

export default {
  chapter: {
    n: 3,
    title: 'Motifs',
    intro: 'A few cells wired in the right pattern can do what no single cell can. The same small circuits turn up all over the nervous system, from the spinal cord to the cortex.',
    rule: 'In cortex, long wires excite and inhibition is local. Input lines from elsewhere are excitatory; to inhibit, excite a local interneuron. Spikes cost energy. (Mostly true of cortex. Subcortical nuclei break it.)',
  },
  levels: [onlyTogether, turnItDown, loudestWins, keepTime, swim, openTheGate, holdThatThought],
};
