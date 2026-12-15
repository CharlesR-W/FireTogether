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
// both together are. Alone, the reader sums inputs up to ~18 ms apart (pairs 5 fired of 5
// up to 6 ms, 4 at 8, 3 at 12, 2 at 16, 0 at 20). A PV cell excited by both lines at
// strength 3 fires ~0.4 ms after the first arrival; with a 2-3 ms delay on either leg its
// inhibition lands just after a coincident pair has fired the reader and vetoes the second
// input of any pair further apart (window ~2 ms). With the default 1 ms delay it vetoes
// everything ('vetoed'); with input strength 2 a single line does not fire the PV, so the
// window stays wide ('too-weak'). The 'together' pairs come 100 ms apart, as touches do while
// a rat whisks (about ten a second). PV passes with a total delay of 4-6 ms (5 of 6 pairs over
// seeds 1-5). SOM fails at every strength and delay (1-4 of 6): its inhibition (40 ms, two
// spikes per pair once its inputs facilitate) adds to the reader's K(Ca) and holds the reader
// down when the next pair comes. At 200 ms apart SOM passed and beat the brain's score. GABA-B
// lets the first pair through and then lingers over the next ones ('vetoed'). The other tests'
// trials are 600 ms apart, so the reader's K(Ca) does not carry over and blur the window. The enumerator does not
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

// Pairs in the 'together' test come in quick succession, as touches do while whisking (GAP_QUICK); in the other
// tests the trials are far apart (GAP_SLOW), so the reader's adaptation (K(Ca), 300 ms) does not
// carry over from one trial to the next and blur the window being measured.
const GAP_QUICK = 100, GAP_SLOW = 600;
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

// Inhibition onto the reader that outlasts a basket cell's: GABA-B, or a SOM cell's 40 ms.
const lastingInhibition = (build, out) => build.edges.some((e) => e.to === out &&
  inhibitoryIds(build).includes(e.from) && (e.receptor === 'gabab' || typeOf(build, e.from) === 'som'));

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
        else if (each[0] && (!each[TOGETHER.length - 1] || lastingInhibition(build, ports.out))) fail = { id: 'vetoed', text: 'The first pair gets through, but the inhibition it sets off lasts so long that it holds the reader down when the next pairs come, 100 ms later.' };
        else if (n > 0) fail = { id: 'vetoed', text: 'Some pairs get through, but others that arrive within a millisecond of each other are cut off: the inhibition lands just as the reader is about to fire. It needs to come a little later.' };
        else fail = { id: 'vetoed', text: 'Nothing gets through, even when the two arrive together. The inhibition lands before the two inputs can add up: it needs to come a little later.' };
      }
      return { pass, readouts, fail };
    },
    scope: { show: ['a', 'b', 'out'], mode: 'voltage', window: [80, 100 + GAP_QUICK * 3] },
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
  job: 'Lines A and B each bring a whisker signal. The reader should fire only when they arrive within about a millisecond of each other, never when they are a few ms apart, and never for one alone. Pairs come about ten a second, as touches do while the rat whisks.',
  palette: motifPalette(['pyr', 'pv', 'som'], { delays: [1, 2, 3] }),
  rules: ['inputs-excite'],
  start: ffStart,
  tests: ffTests,
  view: null,
  hints: [
    'On its own the reader adds up inputs that arrive more than 10 ms apart. Something has to cut it off soon after the first input arrives.',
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
      card: { q: 'Which interneurons provide feedforward inhibition in the thalamocortical and hippocampal pathways?', a: 'PV (fast-spiking basket) cells' },
      told: true },
  ],
  experiment: {
    id: '3-1-x',
    question: 'In the brain\'s version, the basket cell is silenced. Inputs that arrive how far apart can now add up to fire the reader?',
    options: ['still only about 1 ms', 'at least 12 ms', 'none: it never fires'], answer: 1,
    build: ffStart,
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'pairs (4 to 12 ms apart) that fired', value: `${firedTrials(r, m, ports.out, APART.length, GAP_SLOW)} of ${APART.length}` }];
    },
    after: 'Without the basket cell the reader adds up every pair in the test, even inputs 12 ms apart, because its membrane holds charge for tens of ms. The interneuron shrinks the window to a millisecond or two.',
    card: { q: 'Without feedforward inhibition, can a cortical cell add up two inputs that arrive 10 ms apart?', a: 'Yes: its membrane holds charge for tens of ms, so the window is more than 10 ms wide' },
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
//   feedback PV x/1        graded, but 95-111 Hz at the strong input              -> 'too-loud'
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
      // 'loud' covers the engine's runaway flag (a 200 ms window above 100 Hz); it is a true
      // runaway only if the firing is also flat or outlasts the input, otherwise 'too-loud'.
      const loud = r.flags.runaway || rate.strong > 100;
      const deaf = rate.weak < 3, flat = rate.strong < 2 * rate.weak || rate.medium < rate.weak || rate.strong < rate.medium, lingers = after > 2;
      const runaway = loud && (flat || lingers);
      const readouts = [
        { label: 'weak / medium / strong input', value: `${Math.round(rate.weak)} / ${Math.round(rate.medium)} / ${Math.round(rate.strong)} Hz per cell`, ok: !loud && !deaf && !flat },
        { label: 'after the input stops', value: `${Math.round(after)} Hz`, ok: !lingers },
      ];
      let fail = null;
      const inh = inhibitoryIds(build);
      // Inhibitory cells that hear only the input line, not the three cells.
      const fromInput = inh.length > 0 && !build.edges.some((e) => P3.includes(e.from) && inh.includes(e.to));
      const fullStrength = build.edges.filter((e) => inh.includes(e.from)).every((e) => e.strength >= 3);
      if (runaway) fail = { id: 'runaway', text: !inh.length
        ? 'The cells excite each other into firing flat out, whatever the input, and keep going after it stops.'
        : fromInput
          ? (lingers
            ? 'The cells still run away and keep going after the input stops. Your inhibition is driven by the input line alone, so it does not grow when the cells drive each other.'
            : 'The cells stop when the input stops, but while it is on their firing does not follow it: at times they pass 100 spikes a second, and a stronger input gets no more than a weaker one. Your inhibition is driven by the input line alone, so it does not grow when the cells drive each other.')
          : 'The cells still run away, firing flat out whatever the input. Your inhibition is there but cannot keep up with them.' };
      else if (loud) fail = { id: 'too-loud', text: fullStrength
        ? 'The firing climbs with the input and stops when it stops, but the strong input drives the cells above 100 spikes a second. Even at full strength, this inhibition does not hold them back enough at the top.'
        : 'The firing climbs with the input and stops when it stops, but the strong input drives the cells above 100 spikes a second. The inhibition is not strong enough at the top.' };
      else if (lingers) fail = { id: 'lingers', text: 'The cells keep firing after the input has stopped: they are keeping each other going.' };
      else if (deaf) fail = { id: 'deaf', text: 'A weak input gets almost no answer (under 3 spikes a second). The cells are held down so hard, or for so long, that only a strong input gets through.' };
      else if (flat) fail = { id: 'flat', text: fromInput
        ? 'The firing does not climb with the input: a stronger input gets about as much as a weaker one, or less. Your inhibition is driven by the input line, so it grows exactly as the input does.'
        : 'The firing does not climb with the input: a stronger input should get at least twice what the weak one gets, and the medium one something in between.' };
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
  job: 'These three pyramidal cells excite each other strongly. Keep their firing in proportion to the input: some firing for a weak input, at least twice as much for a strong one but never more than 100 spikes a second per cell, and silence when the input stops.',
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
    text: 'Cortical pyramidal cells excite one another. If those connections are strong enough, activity can run away without inhibition. Basket cells driven by the pyramidal cells themselves supply inhibition that rises and falls with the pyramidal cells\' own activity, so their output stays in proportion to their input. In recordings from cortex, excitation and inhibition arriving at a cell rise and fall together (Haider and colleagues, 2006). SOM cells give feedback inhibition too, and are recruited more the longer the pyramidal cells keep firing (Silberberg and Markram, 2007). When inhibition fails, as with drugs that block GABA-A receptors or in some epilepsies, activity runs away.',
  },
  unlocks: [],
  notebook: [
    { id: '3-2-a',
      text: 'Feedback inhibition grows with the {0}, so it acts as a gain control.',
      blanks: [{ answer: 'cells\' own firing', options: ['cells\' own firing', 'strength of the input', 'distance between the cells'] }],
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
    { name: 'feedback too weak', build: fbBuild({ s2: 1 }), failId: 'too-loud' },
  ],
};

// ---------------------------------------------------------------------------
// 3-3 Loudest wins (lateral inhibition, winner-take-all)
//
// Three input lines each drive one pyramidal cell (fixed AMPA 1). Pass: the cell with the
// loudest input fires at least 8 Hz and every other cell at most a third of that.
//   no inhibition            every cell fires                                 -> 'all-fire'
//   each cell -> own SOM -> the other two cells, GABA-A 2/2, 2/3, 3/1, 3/2     -> pass
//   one SOM shared by all    fails 'quiet' at every strength tried (1/3 .. 3/3): it turns the
//                            winner down with the losers                     -> 'losers-through'
//   one PV shared by all     all turned down together                        -> 'losers-through'
//   lateral PV (GABA-A)      quiet scene: inhibition wears off between the
//                            winner's spikes                                 -> 'losers-through'
//   lateral SOM 3/3          the middle cell locks the others out            -> 'wrong-winner'
//   strong lateral GABA-B    keeps the first winner after the switch         -> 'stuck'
//   lateral PV, GABA-B 3/1   passed at exactly a third (8 / 6 / 24) when the new winner was judged
//                            from 200 ms after the switch; judged from 100 ms after, it is still
//                            held by the old winner                          -> 'stuck'
//   interneurons that hardly fire (PV driven at 1-2) get their own line     -> 'losers-through'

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
// `inhHz`: the mean rate of the player's inhibitory cells over the same window.
function wtaFail(j, build, win, inhHz) {
  if (j.silent) return { id: 'silent', text: 'Even the cell with the loudest input hardly fires. The competition has silenced everyone.' };
  if (j.top !== win) return { id: 'wrong-winner', text: 'The wrong cell wins. Once one cell gets ahead, it locks the others out, even when another has the louder input.' };
  if (!inhibitoryIds(build).length) return { id: 'all-fire', text: 'Every cell reports its own input. Nothing makes them compete.' };
  if (inhHz < 2) return { id: 'losers-through', text: 'Your inhibitory cells hardly fire (under 2 spikes a second), so every cell reports its own input as if they were not there. Whatever excites them is not enough to make them fire.' };
  return { id: 'losers-through', text: 'The loudest cell fires most, but the others still get through. Inhibition that turns everyone down together, or that wears off between the winner\'s spikes, leaves the losers in the game.' };
}
const inhRate = (r, m, build, t0, t1) => { const inh = inhibitoryIds(build); return inh.length ? m.meanRate(r, inh, t0, t1) : 0; };
const rateLine = (j) => j.rates.map((x) => Math.round(x)).join(' / ') + ' Hz';

function sceneTest(name, hzs, win) {
  return {
    name,
    stimulus: { duration: 800, inputs: Object.fromEntries(IN3.map((i, k) => [i, { kind: 'drive', hz: hzs[k] }])) },
    check(r, { m, ports, build }) {
      const j = judge(r, m, P3.map((p) => ports[p]), 200, 800, win);
      return { pass: j.ok, readouts: [{ label: 'cells 1 / 2 / 3', value: rateLine(j), ok: j.ok }], fail: j.ok ? null : wtaFail(j, build, win, inhRate(r, m, build, 200, 800)) };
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
    // The change comes at 700 ms; the new winner is judged from 800 ms, so it has 100 ms to take over.
    const a = judge(r, m, ids, 200, 700, 0), b = judge(r, m, ids, 800, 1400, 2);
    const early = judge(r, m, ids, 700, 850, 2);
    const readouts = [
      { label: 'before the change', value: rateLine(a), ok: a.ok },
      { label: 'after the change', value: rateLine(b), ok: b.ok },
    ];
    let fail = null;
    if (!a.ok) fail = wtaFail(a, build, 0, inhRate(r, m, build, 200, 700));
    else if (!b.ok && (b.top === 0 || early.top === 0)) fail = { id: 'stuck', text: 'The first winner keeps winning after another input has become louder. Its hold on the others lasts too long to let go.' };
    else if (!b.ok) fail = wtaFail(b, build, 2, inhRate(r, m, build, 800, 1400));
    return { pass: !fail, readouts, fail };
  },
  scope: { show: ['p1', 'p2', 'p3'], mode: 'raster', window: [0, 1400] },
};

const loudestWins = {
  id: '3-3',
  title: 'Loudest wins',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'Three lines each drive their own pyramidal cell. Only the cell with the loudest input should fire; the others should be held to a third of its rate or less, even when all the inputs are quiet, and the winner should change within 100 ms when the loudest input changes.',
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
    text: 'Each cell inhibits its neighbours through local interneurons, so the busiest cell quietens the rest and small differences become large ones. Keffer Hartline found this in the eye of the horseshoe crab in the 1950s. In our own retina, horizontal cells give each cone an inhibitory surround, which exaggerates contrast at edges. In the olfactory bulb, granule cells link mitral cells to one another so that similar smells can be told apart. In cortex, SOM cells excited by pyramidal cells inhibit the pyramidal cells around them, and this helps suppress responses to large stimuli (Adesnik and colleagues, 2012). Strong enough, lateral inhibition lets only the loudest through: winner-take-all.',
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
      card: { q: 'What does lateral inhibition in the retina do to an image?', a: 'Exaggerates contrast at edges (centre-surround receptive fields)' },
      told: true },
    { id: '3-3-c',
      text: 'A SOM cell\'s inhibition lasts {0} a basket cell\'s, so it can outlast the gaps between the spikes of a weakly driven winner.',
      blanks: [{ answer: 'longer than', options: ['longer than', 'about as long as', 'not as long as'] }],
      card: { q: 'Whose inhibition of a pyramidal cell lasts longer: a SOM cell\'s or a PV basket cell\'s?', a: 'A SOM cell\'s (about 40 ms, against about 10 ms): it lands on the dendrites and reaches the cell body later' } },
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
// Three fixed pyramidal cells get an independent Poisson drive (stimulus kind 'drive', fixed
// edges, so extra drive cannot push a slow loop into band). The start has no loop. (The second
// version pre-placed a SOM loop; playtesters solved it by changing that one cell's type to PV.)
// The decision: which interneuron closes the loop, since the inhibition's duration sets the
// period. Volleys are counted with m.rhythm(..., { gap: 8 }). Volleys per second at drive
// 450 / 800 / 1350 Hz, seeds 1-3:
//   nothing added                      ragged, then runaway      -> 'no-rhythm'
//   SOM loop 3/3                       14-15 / 16-19 / 24-28     -> 'too-slow'
//   SOM loop + PV loop 3/3             stays under 30 at low drive -> 'too-slow'
//   SOM alone, any of 18 strength x GABA-A/B pairs: none pass (too slow, or ragged when weak)
//   PV loop 3/3 (reference)            34 / 46 / 53; passes seeds 1-5 (3/2 too; 2/2, 3/1 4 of 5)
//   SOM 1/1 + PV 3/2                   35-36 / 46-53 / 51-56 (passes)
//   PV with GABA-B                     6 / 13 / 18, ragged     -> 'too-slow'
//   excitatory loop                    busiest cell 136-191 Hz -> 'runaway'
//   PV driven by the input instead of the pyramidal cells: no E-before-I order -> 'wrong-order'
//   Beat: cv <= 0.42 of the intervals between volleys.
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
    { label: 'volleys per second', value: runaway && per < BAND[0] ? 'none: no gaps' : `${per}`, ok: inBand && !runaway },
    { label: 'beat', value: q.cv == null ? 'none' : steady ? 'steady' : 'ragged', ok: steady },
    { label: 'busiest moment', value: `${Math.round(busiest)} Hz per cell`, ok: !runaway },
  ];
  if (lead != null) readouts.push({ label: 'inhibitory spikes just after a pyramidal spike', value: `${Math.round(lead * 100)}%`, ok: ordered });
  let fail = null;
  const inh = inhibitoryIds(build).length > 0;
  // Does any pyramidal cell excite any of the player's inhibitory cells?
  const heard = build.edges.some((e) => ids.includes(e.from) && inhibitoryIds(build).includes(e.to));
  if (runaway) fail = { id: 'runaway', text: inh
    ? 'The cells fire flat out, with no gaps between volleys: the inhibition does not hold them back.'
    : 'The cells fire flat out, with nothing to hold them back.' };
  else if (per < BAND[0]) fail = { id: 'too-slow', text: inh && !heard
    ? 'The volleys come fewer than 30 times a second, or not at all. No pyramidal cell excites your inhibitory cells, so nothing makes the inhibition answer each volley.'
    : 'The volleys come fewer than 30 times a second. After each one, whatever silences the cells holds them down too long before the next.' };
  else if (!steady) fail = { id: 'no-rhythm', text: inh && !heard
    ? 'The cells fire, but not in a steady beat. No pyramidal cell excites your inhibitory cells, so the inhibition keeps its own time instead of answering each volley.'
    : inh
    ? 'The cells fire, but not together: the inhibition does not silence them all at once, so there is no steady beat.'
    : 'The cells fire, but not together. There is no steady beat.' };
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

// The drive lines are fixed, so extra drive cannot be used to push a slow loop into band.
const gammaBare = {
  nodes: [
    { id: 'in', type: 'input', x: 80, y: 180, fixed: true, port: 'in', label: 'drive' },
    { id: 'p1', type: 'pyr', x: 330, y: 80, fixed: true, port: 'p1' },
    { id: 'p2', type: 'pyr', x: 330, y: 180, fixed: true, port: 'p2' },
    { id: 'p3', type: 'pyr', x: 330, y: 280, fixed: true, port: 'p3' },
  ],
  edges: P3.map((p) => fixedEdge(`d${p}`, 'in', p, 'ampa', 1)),
};
// A SOM cell closing a loop with the three cells (a wrong build: it beats too slowly).
function withSom(base, s1 = 3, s2 = 3) {
  return withNodes(base, [{ id: 's', type: 'som', x: 560, y: 290 }],
    P3.flatMap((p) => [edge(`${p}s`, p, 's', 'ampa', s1), edge(`s${p}`, 's', p, 'gabaa', s2)]));
}
const gammaSom = withSom(gammaBare);

// A loop through one extra cell `x` of the given type and return receptor, on `base`.
function loop(type, back, s1 = 3, s2 = 3, xOpts, base = gammaBare) {
  const b = structuredClone(base);
  b.nodes.push({ id: 'x', type, x: 560, y: 110, ...(xOpts ? { opts: xOpts } : {}) });
  for (const p of P3) {
    b.edges.push(edge(`${p}x`, p, 'x', 'ampa', s1));
    b.edges.push(edge(`x${p}`, 'x', p, back, s2));
  }
  return b;
}
// The brain's version: one PV basket cell in a loop with the three cells.
const gammaRef = (xOpts) => loop('pv', 'gabaa', 3, 3, xOpts);

const keepTime = {
  id: '3-4',
  title: 'Keep time',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'A steady drive arrives at three pyramidal cells. Make them fire together in steady volleys, 30 to 80 a second, at all three drive levels, with the pyramidal cells leading each volley (at least 70% of inhibitory spikes just after a pyramidal spike). Do not let them get too busy: over any fifth of a second, the excitatory cells may average no more than 75 spikes a second each, and no one cell may go above 150.',
  palette: motifPalette(['pyr', 'pv', 'som']),
  rules: ['inputs-excite'],
  start: gammaBare,
  tests: [driveTest('drive low', 450), driveTest('drive medium', 800), driveTest('drive high', 1350)],
  view: null,
  hints: [
    'Something has to silence all three cells at once after each volley, then let go. Whatever does it, how long it lasts sets the gap between volleys.',
    'Compare how long a SOM cell\'s inhibition lasts with a basket cell\'s.',
    'Let the pyramidal cells excite a basket cell that inhibits all three of them.',
  ],
  reveal: {
    title: 'How cortex does it: PING',
    text: 'This is the pyramidal-interneuron gamma loop (PING). Pyramidal cells fire, PV basket cells answer within a millisecond or two, and fast GABA-A inhibition silences everyone. As it wears off, the best-driven cells fire first and the cycle repeats, 30 to 80 times a second. How long the inhibition lasts sets the pace, which is why a loop through a SOM cell, with inhibition lasting about 40 ms, beats too slowly. Stronger drive quickens either loop: here the basket-cell loop went from about 35 to about 55 volleys a second as the drive tripled. In mouse visual cortex, Chen and colleagues (2017) tied SOM cells mostly to slower rhythms of about 15-30 Hz and PV cells to faster gamma, though the two ranges overlap. Fast rhythms like this have been seen in the EEG since the 1930s; the loop behind them was worked out in the 1990s and 2000s, and PV cells were shown to pace gamma by switching them on and off with light in 2009.',
  },
  unlocks: [],
  notebook: [
    { id: '3-4-a',
      text: 'In a loop of pyramidal cells and inhibitory cells, the period of the rhythm is mostly set by how long the {0} lasts.',
      blanks: [{ answer: 'inhibition', options: ['inhibition', 'excitation', 'input'] }],
      card: { q: 'In a loop of pyramidal cells and inhibitory interneurons, what mostly sets the period of the rhythm?', a: 'How long the inhibition lasts after each volley; stronger drive also shortens it' } },
    { id: '3-4-b',
      text: 'Gamma comes from a loop of pyramidal cells and fast-spiking {0} interneurons.',
      blanks: [{ answer: 'PV', options: ['PV', 'SOM', 'VIP'] }],
      card: { q: 'Which interneurons pace cortical gamma?', a: 'PV (fast-spiking basket) cells' } },
    { id: '3-4-c',
      text: 'A loop through {0} cells, whose inhibition lasts longer, beats more slowly than one through basket cells.',
      blanks: [{ answer: 'SOM', options: ['SOM', 'PV', 'pyramidal'] }],
      card: { q: 'Why does a loop through SOM cells beat more slowly than a loop through PV basket cells?', a: 'SOM inhibition lasts longer, so the pyramidal cells wait longer before the next volley' } },
    { id: '3-4-d',
      text: 'Stronger drive makes the gamma rhythm {0}.',
      blanks: [{ answer: 'faster', options: ['faster', 'slower', 'stop'] }],
      card: { q: 'What does stronger drive do to PING gamma frequency?', a: 'Here it raises it: the cells overcome the inhibition sooner after each volley' } },
  ],
  experiment: {
    id: '3-4-x',
    question: 'In the brain\'s version, the basket cell\'s inhibition is made to last about two and a half times longer. The rhythm…',
    options: ['stops', 'slows', 'speeds up', 'is unchanged'], answer: 1,
    build: gammaRef({ ipscTau: 25 }),
    label: 'basket cell inhibition 25 ms',
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'volleys per second', value: `${Math.round(m.rhythm(r, P3.map((p) => ports[p]), W, T, { gap: 8 }).perSec)}` }];
    },
    after: 'The volleys come further apart: after each one the pyramidal cells must wait longer for the inhibition to wear off. Drugs that make GABA-A currents last longer, such as barbiturates, slow gamma in brain slices.',
    card: { q: 'What happens to gamma if GABA-A inhibition lasts longer?', a: 'It slows' },
  },
  reference: gammaRef(),
  wrong: [
    { name: 'nothing added', build: gammaBare, failId: 'no-rhythm' },
    { name: 'a SOM loop', build: gammaSom, failId: 'too-slow' },
    { name: 'PV loop added to a full-strength SOM loop', build: loop('pv', 'gabaa', 3, 3, undefined, gammaSom), failId: 'too-slow' },
    { name: 'excitation only', build: loop('pyr', 'ampa'), failId: 'runaway' },
    { name: 'PV with GABA-B', build: loop('pv', 'gabab'), failId: 'too-slow' },
    { name: 'PV driven by the input, not the cells', build: withNodes(gammaBare, [{ id: 'x', type: 'pv', x: 560, y: 180 }],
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
        // Cycles only mean something when the sides take turns; otherwise show no rhythm.
        { label: 'left-right cycles per second', value: opposed ? f.toFixed(1) : 'none: no turns', ok: opposed && often },
      ];
      let fail = null;
      const inh = inhibitoryIds(build);
      // Does a's firing reach b through one of the player's inhibitory cells?
      const turnsOff = (a, b) => build.edges.some((e1) => e1.from === a && inh.includes(e1.to)
        && build.edges.some((e2) => e2.from === e1.to && e2.to === b && e2.receptor.startsWith('gaba')));
      const lToR = turnsOff('L', 'R'), rToL = turnsOff('R', 'L'), crossed = lToR && rToL;
      // A cell that hears both sides and inhibits both, with no cell that hears one side only.
      const hears = (id, a) => build.edges.some((e) => e.from === a && e.to === id);
      const hits = (id, b) => build.edges.some((e) => e.from === id && e.to === b && e.receptor.startsWith('gaba'));
      const sharedOnly = inh.some((id) => hears(id, 'L') && hears(id, 'R') && hits(id, 'L') && hits(id, 'R'))
        && !inh.some((id) => hears(id, 'L') !== hears(id, 'R'));
      const fullStrength = build.edges.filter((e) => inh.includes(e.from) || inh.includes(e.to)).every((e) => e.strength >= 3);
      if (rl < 2 && rrt < 2) fail = { id: 'silent', text: 'Neither side fires. The body lies still.' };
      else if (lopsided) fail = { id: 'lopsided', text: 'One side fires far more than the other, so the body curls towards it. Each side should be able to hold the other down in turn.' };
      else if (c >= 0.15) fail = { id: 'stiff', text: 'The two sides fire at the same moments. Both sides of the body pull together and it stiffens instead of swimming.' };
      else if (!opposed) fail = { id: 'uncoordinated', text: !inh.length
        ? 'Each side fires on its own schedule, ignoring the other. Nothing makes one side wait while the other fires.'
        : lToR !== rToL
          ? 'Each side still fires mostly on its own schedule. Only one side\'s firing can hold the other down; the other side has no way to answer.'
          : !crossed
            ? 'Each side still fires mostly on its own schedule. Your inhibition is there, but neither side\'s firing holds the other side down.'
          : sharedOnly
            ? 'Each side still fires mostly on its own schedule. Your inhibitory cell hears both sides and inhibits both, so it holds down the side that is firing as hard as the side that should wait.'
          : inh.some((id) => typeOf(build, id) === 'pv')
            ? 'Each side still fires mostly on its own schedule. A basket cell\'s inhibition is over in about 10 ms, so unless it fires hard and often it cannot hold the other side down for a whole stroke.'
            : fullStrength
              ? 'Each side still fires mostly on its own schedule. Your inhibition is there, but it does not reliably hold the other side down.'
              : 'Each side still fires mostly on its own schedule. Your inhibition is there, but not strong enough to hold the other side down reliably.' };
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
  job: 'The brainstem sends a steady drive to both sides of the spinal cord. Make the left and right sides take turns, so the body bends one way and then the other and the animal swims, at a slow drive and a fast one: at least one left-right cycle every two seconds, and neither side firing more than about twice as much as the other.',
  palette: motifPalette(['ein', 'cin', 'pv']),
  rules: ['inputs-excite'],
  start: swimStart,
  tests: [swimTest('slow swimming', 400), swimTest('fast swimming', 1200)],
  view: 'swim',
  hints: [
    'While one side fires, the other should be held quiet. Each side tires after a burst of firing; what happens to the other side then?',
    'An excitatory cell cannot inhibit. Let each side excite an inhibitory cell that inhibits the other side.',
    'If the sides still ignore each other, the inhibition may be too brief to hold a side down between its own spikes. Compare how long each inhibitory cell\'s inhibition lasts.',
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
      blanks: [{ answer: 'slows and stops (adaptation)', options: ['slows and stops (adaptation)', 'is excited by the other side', 'loses its drive'] }],
      card: { q: 'In a half-centre oscillator, why does each burst end?', a: 'The active side adapts (here a calcium-activated potassium current builds up) and slows and stops, so its inhibition of the other side fades' } },
    { id: '3-5-c',
      text: 'Graham Brown proposed the half-centre in {0}, after showing that a cat\'s spinal cord can step with its sensory nerves cut.',
      blanks: [{ answer: '1911', options: ['1871', '1911', '1971'] }],
      card: { q: 'Who proposed the half-centre model of the spinal rhythm, and when?', a: 'Thomas Graham Brown, 1911' },
      told: true },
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
// on, the reader relays at least 40% of the sensory spikes; without it, almost none; and
// attention alone does not fire it. Sensory spikes followed (no attention -> attention):
//   attention -> VIP -> SOM, 2/1..2/3     0 -> 0.50-0.67      3/x  0 -> 0.75-0.83   -> pass
//   VIP 1/x                               0 -> 0.17 (VIP barely fires)            -> 'shut'
//   attention -> reader, AMPA 1-2 / NMDA   0 -> 0.08-0.17                          -> 'shut'
//   attention -> reader, AMPA 3            fires 18 Hz to attention alone          -> 'fires-alone'
//   sensory -> VIP -> SOM                  the gate opens with no attention        -> 'leaks'
// Excitation alone tops out at 33% over seeds 1-3 (attention -> reader AMPA 2 + NMDA 3; more
// fires the reader to attention alone; relays through a pyramidal cell stay under 20%), while
// every attention -> VIP -> SOM gate from 2/1 up gives 42-83%: hence 40% (it was 30%, and the
// AMPA 2 + NMDA 3 build passed with no cells). PV and SOM are offered beside VIP; PV -> SOM
// and SOM -> SOM would also open the gate (42-83%), so cortexWiring refuses them, as cortex
// does (Pfeffer and colleagues, 2013).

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

// Which interneuron may inhibit a SOM cell: cortex's wiring (Pfeffer and colleagues, 2013).
const cortexWiring = Object.assign((level, build) => {
  const type = (id) => build.nodes.find((n) => n.id === id)?.type;
  return build.edges.filter((e) => type(e.to) === 'som' && ['som', 'pv'].includes(type(e.from))).map((e) => ({
    rule: 'cortex', edge: e.id,
    text: type(e.from) === 'som'
      ? 'In cortex, SOM cells avoid inhibiting one another (Pfeffer and colleagues, 2013).'
      : 'In cortex, PV basket cells inhibit pyramidal cells and one another, but give too little inhibition to SOM cells to matter here (Pfeffer and colleagues, 2013).',
  }));
}, { label: 'Interneurons keep to the connections found in cortex; a refused synapse says why.' });

const SENS = { kind: 'regular', hz: 20, start: 100, end: 700 };
const ATT = { kind: 'drive', hz: 100, start: 100, end: 700 };
function gateTest(name, inputs, want) {
  return {
    name,
    stimulus: { duration: 700, inputs },
    check(r, { m, ports, build }) {
      const follow = inputs.sens ? m.followRatio(r, ports.out, 'sens', 100, 700) : null;
      const outHz = m.rate(r, ports.out, 100, 700), somHz = m.rate(r, ports.som, 100, 700);
      // Judge on the whole percentage shown, so the readout and the verdict never disagree.
      const pct = follow == null ? null : Math.round(follow * 100);
      const readouts = [];
      if (follow != null) readouts.push({ label: 'sensory spikes relayed', value: `${pct}%`, ok: want === 'open' ? pct >= 40 : pct <= 10 });
      else readouts.push({ label: 'reader', value: `${Math.round(outHz)} Hz`, ok: outHz <= 3 });
      readouts.push({ label: 'SOM cell', value: `${Math.round(somHz)} Hz` });
      let fail = null;
      if (want === 'shut' && pct > 10) fail = { id: 'leaks', text: 'The sensory signal gets through with no attention asked for. The gate should stay shut until the attention line is active.' };
      else if (want === 'quiet' && outHz > 3) fail = { id: 'fires-alone', text: 'The reader fires to the attention signal itself. It should relay the sensory signal, not make up its own.' };
      else if (want === 'open' && pct < 40) {
        const inh = inhibitoryIds(build);
        const onSom = build.edges.filter((e) => inh.includes(e.from) && e.to === 'som');
        const chain = build.edges.filter((e) => onSom.some((o) => o.from === e.to)).concat(onSom);
        fail = { id: 'shut', text: !build.edges.some((e) => e.from === 'att')
          ? 'Nothing listens to the attention line yet, so the SOM cell keeps firing and holds the reader shut.'
          : somHz < 8
            ? 'The SOM cell is quiet, yet the sensory signal still does not get through.'
            : onSom.length
              ? chain.every((e) => e.strength >= 3)
                ? 'Attention arrives, but the SOM cell keeps firing and the gate stays mostly shut.'
                : 'Attention arrives, and the SOM cell is held back a little, but not enough: it keeps firing and the gate stays mostly shut.'
              : inh.length
                ? 'Attention arrives, but the SOM cell keeps firing and its inhibition still holds the reader shut.'
                : 'Attention arrives, but the SOM cell keeps firing and its inhibition still wins. Adding excitation to the reader is not enough to open the gate.' };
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
  job: 'A busy SOM cell keeps the reader shut. Let the sensory signal through only while the attention line is active: relay at least 40% of the sensory spikes then, at most 10% otherwise, and never fire for attention alone (3 spikes a second at most).',
  palette: motifPalette(['pyr', 'pv', 'som', 'vip']),
  rules: ['inputs-excite', cortexWiring],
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
    text: 'Inhibiting an inhibitor opens a gate without adding any excitation of its own, so the cell passes on its own input instead of firing to the attention signal. In cortex, inputs from other areas and from the brain\'s arousal systems excite VIP cells in the upper layers; VIP cells inhibit SOM cells, and SOM cells release their hold on the pyramidal cells\' dendrites. In mice, whisking or running switches this gate on (Lee and colleagues, 2013; Fu and colleagues, 2014). The basal ganglia use the same trick on a larger scale: their output nuclei hold the thalamus under constant inhibition, and the striatum inhibits them to release a chosen movement. That circuit comes in chapter 5.',
  },
  unlocks: [],
  notebook: [
    { id: '3-6-a',
      text: 'VIP interneurons mostly inhibit {0} interneurons.',
      blanks: [{ answer: 'SOM', options: ['SOM', 'pyramidal', 'motor'] }],
      card: { q: 'What do VIP interneurons mostly inhibit?', a: 'SOM interneurons (so exciting VIP cells disinhibits pyramidal cells)' },
      told: true },
    { id: '3-6-b',
      text: 'Inhibiting an inhibitor opens a gate. This is called {0}.',
      blanks: [{ answer: 'disinhibition', options: ['disinhibition', 'feedback', 'adaptation'] }],
      card: { q: 'What is disinhibition?', a: 'Inhibiting an inhibitory cell, which releases its targets' } },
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
//   Clear cell energy: PV 2/x 12, 3/x 48; SOM 1/x 6, 2/x 9, 3/x 21 (all pass). Which interneuron
//   clears delay activity is not known, so the reveal says a SOM cell will do it too.
//   NMDA 1-2, AMPA 1-3               0 (forgets at once)                                 -> 'forgets'
//   NMDA 3 ring or hub (not all to all), NMDA 2 + AMPA 1 -> 'forgets'; NMDA 2 + AMPA 2 ~105 Hz
//   -> 'runaway'. Cell bias 0.85-1.0 changes none of this: persistence needs NMDA 3 all to all.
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
function hold({ rec = [['nmda', 3]], clear = { type: 'pv', s1: 2, s2: 2, back: 'gabaa' }, feedback = false } = {}) {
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

// Diagnose a memory that is not held. Recurrent edges among the three cells decide the line:
// none; fast (AMPA) only; slow (NMDA) but not from both others to every cell; slow but weak.
// AMPA-only recurrence dies here (unlike 3-2's runaway) because the shared cue makes the three
// cells fire at the same moments: their 2 ms AMPA reaches the others during the refractory
// period and raised threshold that follow their own spikes. In 3-2 the cells' inputs were
// independent, so they fired out of step and AMPA could keep them going.
function holdFail(r, m, ids, build, early) {
  if (r.flags.runaway) return { id: 'runaway', text: 'The cells fire flat out, above 100 spikes a second: the memory has become a seizure.' };
  const fbInh = build.edges.some((e) => ids.includes(e.from) && INHIBITORY.has(typeOf(build, e.to)));
  if (fbInh) return { id: 'forgets', text: 'The activity dies away. Holding activity is all or nothing here: inhibition that grows with the cells\' own firing tips them back to silence.' };
  const rec = build.edges.filter((e) => ids.includes(e.from) && ids.includes(e.to) && e.from !== e.to);
  if (!rec.length) return { id: 'forgets', text: 'The activity dies as soon as the cue ends. Once the cue has gone, nothing excites the cells.' };
  const slow = rec.filter((e) => e.receptor === 'nmda');
  if (!slow.length) return { id: 'forgets', text: 'The cells excite each other, yet the activity dies as soon as the cue ends. The cue makes all three fire at the same moments, so each one\'s fast excitation reaches the others while they are still recovering from their own spikes, and it is over within a few ms.' };
  const everyPair = ids.every((q) => ids.every((p) => p === q || slow.some((e) => e.from === p && e.to === q)));
  if (!everyPair) return { id: 'forgets', text: 'The activity dies away after the cue. Not every cell gets slow excitation from both of the others, and what there is cannot keep them going.' };
  return { id: 'forgets', text: early > 5
    ? 'The cells hold on for a moment after the cue, then the activity fades: their slow excitation of each other is not strong enough to keep them going.'
    : 'The activity dies soon after the cue ends: the cells\' slow excitation of each other is not strong enough to keep them going.' };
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
        // Silence after the clear only counts if there was a memory to clear: otherwise no mark.
        { label: 'after the clear signal', value: `${Math.round(after)} Hz per cell`, ...(held ? { ok: after <= 1 } : {}) },
        { label: 'busiest moment', value: `${Math.round(r.flags.maxExcHz ?? 0)} Hz per cell`, ok: !r.flags.runaway },
      ];
      let fail = null;
      if (before > 0) fail = { id: 'restless', text: 'The cells fire before the cue arrives. There is nothing yet to remember.' };
      else if (!held) fail = holdFail(r, m, ids, build, early);
      else if (after > 1) fail = { id: 'stuck', text: inhibitoryIds(build).length
        ? 'The memory holds, but the clear signal does not stop it: it does not silence all three cells at once.'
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
        { label: 'after clearing', value: `${Math.round(gap)} Hz per cell`, ...(m.meanRate(r, ids, 400, 800) >= 5 ? { ok: gap <= 1 } : {}) },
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
  job: 'A brief cue fires these three cells. Keep them firing (at least 5 spikes a second) after the cue has gone, for more than a second, until the clear signal arrives; then they should fall silent, ready for the next cue. No runaway: no more than 100 spikes a second per cell.',
  palette: motifPalette(['pyr', 'pv', 'som']),
  rules: ['inputs-excite'],
  start: holdStart,
  tests: holdTests,
  view: null,
  hints: [
    'Once the cue has gone, the only thing that can keep the cells firing is each other.',
    'The cue makes the cells fire in step, so fast excitation between them arrives while they are recovering from their own spikes. Which receptor lasts about 100 ms? Every cell will need it from both of the others, at full strength.',
    'To clear the memory, the clear line must silence all three cells at once, briefly.',
  ],
  reveal: {
    title: 'Persistent activity',
    text: 'Cells that excite one another strongly enough can keep firing after their input has gone, holding a memory as activity. Joaquin Fuster (1971) and Patricia Goldman-Rakic\'s laboratory (Funahashi and colleagues, 1989) found such cells in the prefrontal cortex of monkeys: they fire throughout a delay of several seconds while the monkey keeps a cue in mind. Xiao-Jing Wang argued that slow NMDA receptors make this activity stable (1999), and blocking NMDA receptors in monkey prefrontal cortex reduces the delay firing (Wang and colleagues, 2013). Here the memory is all or nothing and the cells fire fast; real circuits hold it at modest rates, balanced by inhibition. Fast AMPA excitation can keep cells going too, as long as they fire out of step; after a shared cue the cells fire together, and only slow excitation lasts long enough to carry them past their own recovery. Which interneurons clear such a memory in the brain is not known: any inhibition that silences all the cells at once will do, and here a SOM cell does it as well as a basket cell.',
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
      card: { q: 'Why are NMDA receptors thought to matter for persistent activity?', a: 'Their excitation lasts about 100 ms, bridging the gaps between spikes so recurrent excitation does not die out' } },
    { id: '3-7-c',
      text: 'Cells in {0} cortex keep firing while a monkey holds a cue in mind through a delay.',
      blanks: [{ answer: 'prefrontal', options: ['prefrontal', 'primary visual', 'motor'] }],
      card: { q: 'Where did Fuster and Goldman-Rakic find delay-period activity?', a: 'Prefrontal cortex' },
      told: true },
  ],
  experiment: {
    id: '3-7-x',
    question: 'In the brain\'s version, a drug blocks NMDA receptors. After the cue, the cells…',
    options: ['hold on as before', 'stop firing soon after the cue ends', 'run away'], answer: 1,
    build: { nodes: hold().nodes, edges: hold().edges.filter((e) => e.receptor !== 'nmda') },
    test: 0,
    after: 'Without NMDA receptors the cells stop as soon as the cue ends: the cue fires them in step, and their fast AMPA excitation of each other is over before they can fire again. Blocking NMDA receptors in monkey prefrontal cortex likewise weakens delay activity.',
    card: { q: 'What happens to prefrontal delay activity when NMDA receptors are blocked?', a: 'It weakens or collapses' },
  },
  reference: hold(),
  wrong: [
    { name: 'AMPA instead of NMDA', build: hold({ rec: [['ampa', 3]] }), failId: 'forgets' },
    { name: 'no recurrence', build: hold({ rec: [] }), failId: 'forgets' },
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
