// Chapter 4 levels: Learning. See docs/INTERFACES.md §5 and the header of
// src/engine/spiking.js (TRAINING PHASES, PLASTICITY).
//
// Every level uses the 'weights' rule: each new synapse starts at strength 1
// and only a plasticity rule can change it. Each test runs an experience
// (stimulus.train) first and then tests what the circuit became, with learning
// frozen. Each level has at least two experiences that demand opposite
// outcomes of the same build, plus a probe, so nothing hard-wired passes.

// ---------------------------------------------------------------------------
// helpers

const E = (id, from, to, receptor = 'ampa', rule = 'none', strength = 1, extra = {}) =>
  ({ id, from, to, receptor, strength, stp: 'none', rule, delay: 1, ...extra });

/** A copy of `start` with extra nodes and edges. */
function grow(start, nodes = [], edges = []) {
  const b = structuredClone(start);
  b.nodes.push(...structuredClone(nodes));
  b.edges.push(...structuredClone(edges));
  return b;
}

const cnt = (m, r, id, t0, t1) => m.count(r, id, t0, t1);

/** Learned weight summed over the build's synapses from `from` onto `to` (start of test). */
function wSum(r, build, from, to) {
  let w = 0, n = 0;
  for (const e of build.edges) if (e.from === from && e.to === to && r.edges[e.id]) { w += r.edges[e.id].wEnd; n++; }
  return { w, n };
}

const fmtSp = (n) => `${n} spike${n === 1 ? '' : 's'}`;

const PALETTE_BASE = { channels: [], stp: false, delays: [], drugs: [], strength: 1 };

// ---------------------------------------------------------------------------
// 4-1 Ring a bell: Hebbian association (Pavlovian fear conditioning).
//
// A tone and a light reach an amygdala cell; a shock already fires it. In
// training one cue comes just before each shock and the other comes alone.
// After training the warning cue alone must fire the cell and the other must not.
// Probe: tone and shock in the same trials but far apart in time -> neither cue.

const W1 = {
  cue: (t0) => ({ kind: 'regular', hz: 50, start: t0, end: t0 + 100 }),          // 5 spikes
  shock: (t0) => ({ kind: 'regular', hz: 50, start: t0 + 2, end: t0 + 102 }),
};

function start41() {
  return {
    nodes: [
      { id: 'tone', type: 'input', x: 90, y: 70, fixed: true, port: 'tone', label: 'tone' },
      { id: 'light', type: 'input', x: 90, y: 180, fixed: true, port: 'light', label: 'light' },
      { id: 'shock', type: 'input', x: 90, y: 290, fixed: true, port: 'shock', label: 'shock', sealed: 'out' },
      { id: 'alarm', type: 'pyr', x: 600, y: 180, fixed: true, port: 'alarm', label: 'alarm' },
    ],
    edges: [E('us', 'shock', 'alarm', 'ampa', 'none', 3, { fixed: true })],
  };
}

const TEST41 = { duration: 900, inputs: { tone: W1.cue(150), light: W1.cue(550) } };

function train41(paired) {
  // paired: 'tone' | 'light' | null (probe: shock long after the tone)
  const other = paired === 'tone' ? 'light' : 'tone';
  const inputs = paired
    ? { [paired]: W1.cue(50), shock: W1.shock(50), [other]: W1.cue(350) }
    : { tone: W1.cue(50), shock: W1.shock(250), light: W1.cue(450) };
  return { duration: 600, repeat: 12, inputs };
}

function check41(want) {
  // want: { tone: bool, light: bool }
  return (r, { m, ports, build }) => {
    const nTone = cnt(m, r, ports.alarm, 150, 270), nLight = cnt(m, r, ports.alarm, 550, 670);
    const fires = (n) => n >= 2;
    const okT = fires(nTone) === want.tone, okL = fires(nLight) === want.light;
    const readouts = [
      { label: 'tone alone', value: fmtSp(nTone), ok: okT },
      { label: 'light alone', value: fmtSp(nLight), ok: okL },
    ];
    let fail = null;
    const bad = !okT ? 'tone' : !okL ? 'light' : null;
    if (bad) {
      const shouldFire = want[bad];
      const { w, n } = wSum(r, build, ports[bad], ports.alarm);
      if (shouldFire && !n) fail = { id: 'no-path', text: `The ${bad} came before every shock, but the alarm cell has no synapse from it to change.` };
      else if (shouldFire) fail = { id: 'no-learning', text: `The ${bad} came just before every shock, yet afterwards it still leaves the alarm cell cold. ` + (w / n < 1.2 ? 'Its synapse is as weak as the day it was made: nothing in training changed it.' : 'Its synapse grew, but not into one the alarm cell answers on its own.') };
      else fail = { id: 'false-alarm', text: `The ${bad} never came with a shock, yet the alarm cell now fires to it.` + (w > 1.5 ? ' Its synapse grew anyway.' : '') };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope41 = { show: ['tone', 'light', 'alarm'], mode: 'raster', window: [100, 750] };

const level41 = {
  id: '4-1',
  title: 'Ring a bell',
  engine: 'spiking',
  client: 'Amygdala, lateral nucleus',
  job: 'Some days a tone comes just before each shock, some days a light does. Afterwards, the warning cue alone should set off the alarm cell, and the other cue should not.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'nmda', 'gabaa'], rules: ['hebb'], max: { cells: 3, edges: 8 } },
  rules: ['inputs-excite', 'weights'],
  start: start41(),
  tests: [
    { name: 'tone warns', stimulus: { ...TEST41, train: train41('tone') }, check: check41({ tone: true, light: false }), scope: scope41 },
    { name: 'light warns', stimulus: { ...TEST41, train: train41('light') }, check: check41({ tone: false, light: true }), scope: scope41 },
    { name: 'shock comes late', stimulus: { ...TEST41, train: train41(null) }, check: check41({ tone: false, light: false }), scope: scope41 },
  ],
  view: null,
  hints: [
    'A new synapse is too weak to fire the alarm cell. Which synapse should grow is something only the training can tell, so give every cue a synapse that can change.',
    'A Hebbian synapse grows when its input fires just before (or with) its target cell. The shock makes the alarm cell fire.',
  ],
  reveal: {
    title: 'How the amygdala does it: long-term potentiation',
    text: 'Fear conditioning, Pavlov\'s bell with a shock for food, is stored partly at synapses onto lateral amygdala cells. The synapse grows because its NMDA receptors open only when glutamate arrives while the cell is depolarised: calcium floods in, and the spine inserts more AMPA receptors. Bliss and Lømo found this long-term potentiation in the rabbit hippocampus in 1973; seconds of pairing induce it and it lasts hours to weeks. Here a dozen pairings do it; an animal may need only one or two.',
  },
  unlocks: ['hebb'],
  notebook: [
    { id: '4-1-a',
      text: 'A Hebbian synapse strengthens when its input fires {0} the target cell fires.',
      blanks: [{ answer: 'just before or as', options: ['just before or as', 'a second after', 'whenever', 'instead of when'] }],
      card: { q: 'Hebb\'s rule: when does a synapse strengthen?', a: 'When its input fires just before or as the target cell fires' } },
    { id: '4-1-b',
      text: 'The NMDA receptor opens only with glutamate {0} depolarisation, and the {1} that flows in triggers potentiation.',
      blanks: [{ answer: 'and', options: ['and', 'or', 'without'] }, { answer: 'calcium', options: ['sodium', 'calcium', 'chloride', 'potassium'] }],
      card: { q: 'Why is the NMDA receptor a coincidence detector for LTP?', a: 'It needs glutamate and depolarisation together (Mg block); the calcium it admits triggers LTP' } },
    { id: '4-1-c',
      text: 'Long-term potentiation makes a synapse stronger by adding {0} receptors.',
      blanks: [{ answer: 'AMPA', options: ['AMPA', 'GABA-A', 'dopamine'] }],
      card: { q: 'What does LTP add to a potentiated synapse?', a: 'More AMPA receptors' } },
    { id: '4-1-d',
      text: 'LTP is induced in {0} and can last {1}.',
      blanks: [{ answer: 'seconds', options: ['microseconds', 'seconds', 'days'] }, { answer: 'hours to weeks', options: ['milliseconds', 'a few seconds', 'hours to weeks'] }],
      card: { q: 'How fast is LTP induced, and how long does it last?', a: 'Induced in seconds; lasts hours to weeks or more' } },
  ],
  reference: grow(start41(), [], [E('t', 'tone', 'alarm', 'ampa', 'hebb'), E('l', 'light', 'alarm', 'ampa', 'hebb')]),
  wrong: [
    { name: 'no rule', build: grow(start41(), [], [E('t', 'tone', 'alarm'), E('l', 'light', 'alarm')]), failId: 'no-learning' },
    { name: 'only the tone learns', build: grow(start41(), [], [E('t', 'tone', 'alarm', 'ampa', 'hebb')]), failId: 'no-path' },
  ],
};

// ---------------------------------------------------------------------------
// 4-2 Busy world: Hebb alone runs away; synaptic scaling holds it.

const CUES2 = ['tone', 'light', 'smell'];
const BG2 = 6;  // Hz, background firing of every cue line during training

function start42() {
  return {
    nodes: [
      { id: 'tone', type: 'input', x: 90, y: 50, fixed: true, port: 'tone', label: 'tone' },
      { id: 'light', type: 'input', x: 90, y: 135, fixed: true, port: 'light', label: 'light' },
      { id: 'smell', type: 'input', x: 90, y: 220, fixed: true, port: 'smell', label: 'smell' },
      { id: 'shock', type: 'input', x: 90, y: 305, fixed: true, port: 'shock', label: 'shock', sealed: 'out' },
      { id: 'alarm', type: 'pyr', x: 600, y: 180, fixed: true, port: 'alarm', label: 'alarm', opts: { targetHz: 6 } },
    ],
    edges: [E('us', 'shock', 'alarm', 'ampa', 'none', 3, { fixed: true })],
  };
}

const T42 = [150, 450, 750];   // test presentations of tone, light, smell
const TEST42 = { duration: 1000, inputs: Object.fromEntries(CUES2.map((c, i) => [c, { kind: 'regular', hz: 50, start: T42[i], end: T42[i] + 160 }])) };

function train42(paired) {
  const inputs = {};
  const slots = paired ? [350, 650] : [50, 350, 650];
  for (const c of CUES2) inputs[c] = [W1.cue(c === paired ? 50 : slots.shift()), { kind: 'poisson', hz: BG2 }];
  inputs.shock = W1.shock(paired ? 50 : 850);
  return { duration: 1000, repeat: 12, inputs };
}

function check42(paired) {
  return (r, { m, ports, build }) => {
    const n = CUES2.map((c, i) => cnt(m, r, ports.alarm, T42[i], T42[i] + 180));
    const readouts = CUES2.map((c, i) => ({ label: `${c} alone`, value: fmtSp(n[i]), ok: (n[i] >= 2) === (c === paired) }));
    let fail = null;
    const falses = CUES2.filter((c, i) => c !== paired && n[i] >= 2);
    const pi = CUES2.indexOf(paired);
    if (falses.length) {
      const grown = falses.filter((c) => wSum(r, build, ports[c], ports.alarm).w > 2).length;
      fail = falses.length >= 2 || grown
        ? { id: 'runaway', text: `The alarm cell now fires to ${falses.length >= 2 ? 'cues that never came with a shock' : `the ${falses[0]}, which never came with a shock`}. In a busy world every cue sometimes fires with the cell by chance, each chance coincidence made its synapse stronger, and nothing ever made one weaker.` }
        : { id: 'false-alarm', text: `The alarm cell fires to the ${falses[0]}, which never came with a shock.` };
    } else if (paired && n[pi] < 2) {
      const { w, n: k } = wSum(r, build, ports[paired], ports.alarm);
      fail = !k ? { id: 'no-path', text: `The ${paired} came before every shock, but the alarm cell has no synapse from it.` }
        : w > 1.2 ? { id: 'too-weak', text: `The ${paired} synapse grew, but not enough to fire the alarm cell on its own.` }
          : { id: 'no-learning', text: `The ${paired} came before every shock, yet afterwards it leaves the alarm cell cold.` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope42 = { show: ['tone', 'light', 'smell', 'alarm'], mode: 'raster', window: [100, 900] };
const ref42 = (rule) => grow(start42(), [], CUES2.map((c) => E(c[0], c, 'alarm', 'ampa', rule)));

const level42 = {
  id: '4-2',
  title: 'A busy world',
  engine: 'spiking',
  client: 'Amygdala, lateral nucleus',
  job: 'As before, but now every cue also turns up at odd moments all day. Afterwards only the cue that warned of the shock may set off the alarm cell.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'nmda', 'gabaa'], rules: ['hebb', 'hebbscale'], max: { cells: 3, edges: 10 } },
  rules: ['inputs-excite', 'weights'],
  start: start42(),
  tests: [
    { name: 'tone warns', stimulus: { ...TEST42, train: train42('tone') }, check: check42('tone'), scope: scope42 },
    { name: 'smell warns', stimulus: { ...TEST42, train: train42('smell') }, check: check42('smell'), scope: scope42 },
    { name: 'shocks out of the blue', stimulus: { ...TEST42, train: train42(null) }, check: check42(null), scope: scope42 },
  ],
  view: null,
  hints: [
    'Watch the weights during training. Every synapse that can only grow will, given enough chance coincidences. Something must pull them back.',
    'Synaptic scaling: a cell that fires too much for too long turns all its excitatory synapses down by the same factor. The strongest stays the strongest; the rest sink.',
  ],
  reveal: {
    title: 'How cells keep Hebb in check: synaptic scaling',
    text: 'Hebb\'s rule is positive feedback: a stronger synapse fires the cell more, which strengthens it further, and chance coincidences feed every synapse a little. Cortical and hippocampal cells push back by synaptic scaling, found by Gina Turrigiano in 1998: block a culture\'s activity and every synapse grows; raise it and every synapse shrinks, by the same factor, so their proportions and what they learned survive. The cell needs only its own average rate to do this. It is slow, hours to days, against seconds for LTP; long-term depression (next) is the fast opposing force.',
  },
  unlocks: ['hebbscale'],
  notebook: [
    { id: '4-2-a',
      text: 'Hebbian learning alone is {0}: stronger synapses fire the cell more, which makes them stronger still.',
      blanks: [{ answer: 'unstable', options: ['unstable', 'self-limiting', 'too slow'] }],
      card: { q: 'Why is Hebb\'s rule unstable on its own?', a: 'Positive feedback: strong synapses fire the cell, which strengthens them further; nothing weakens any' } },
    { id: '4-2-b',
      text: 'Synaptic scaling multiplies all of a cell\'s excitatory synapses by {0} factor, so their {1} are kept.',
      blanks: [{ answer: 'the same', options: ['the same', 'a random', 'a different'] }, { answer: 'proportions', options: ['proportions', 'absolute sizes', 'receptor types'] }],
      card: { q: 'What does homeostatic synaptic scaling do?', a: 'Scales all of a cell\'s excitatory synapses by one factor to hold its average rate, keeping their proportions' } },
    { id: '4-2-c',
      text: 'Synaptic scaling acts over {0}.',
      blanks: [{ answer: 'hours to days', options: ['milliseconds', 'seconds', 'hours to days', 'years'] }],
      card: { q: 'How fast is homeostatic synaptic scaling?', a: 'Slow: hours to days' } },
  ],
  reference: ref42('hebbscale'),
  wrong: [
    { name: 'Hebb alone', build: ref42('hebb'), failId: 'runaway' },
  ],
};

// ---------------------------------------------------------------------------
// 4-3 See it coming: spike-timing-dependent plasticity.
//
// A dot sweeps across five positions, 8 ms apart; the centre input fires the
// cell. After a rightward sweep the cell must fire to the far-left position on
// its own (where the dot comes from) and not to the right-hand positions (where
// it has been). Leftward: the mirror image. Probe: the dot jumps about at random.

const POS3 = ['l2', 'l1', 'c', 'r1', 'r2'];
const NAME3 = { l2: 'far left', l1: 'left', c: 'centre', r1: 'right', r2: 'far right' };
const STEP3 = 8;           // ms between positions
const T_TEST3 = { l2: 100, l1: 200, r1: 300, r2: 400 };

function start43() {
  return {
    nodes: [
      ...POS3.map((p, i) => ({ id: p, type: 'input', x: 110 + i * 135, y: 60, fixed: true, port: p, label: NAME3[p], ...(p === 'c' ? { sealed: 'out' } : {}) })),
      { id: 'cell', type: 'pyr', x: 380, y: 280, fixed: true, port: 'cell', label: 'lookout' },
    ],
    edges: [E('us', 'c', 'cell', 'ampa', 'none', 3, { fixed: true })],
  };
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function train43(dir) {
  const T0 = 40, D = 120, N = 180;
  if (dir === 'right' || dir === 'left') {
    const order = dir === 'right' ? POS3 : [...POS3].reverse();
    const inputs = Object.fromEntries(order.map((p, k) => [p, { kind: 'spikes', times: [T0 + k * STEP3] }]));
    return { duration: D, repeat: N, inputs };
  }
  // the dot jumps: a fresh shuffle of the five positions on every sweep
  const rnd = lcg(43);
  const phases = [];
  for (let n = 0; n < N; n++) {
    const order = [...POS3];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    phases.push({ duration: D, inputs: Object.fromEntries(order.map((p, k) => [p, { kind: 'spikes', times: [T0 + k * STEP3] }])) });
  }
  return phases;
}

const TEST43 = { duration: 500, inputs: Object.fromEntries(Object.entries(T_TEST3).map(([p, t]) => [p, { kind: 'spikes', times: [t] }])) };

function check43(dir) {
  const want = dir === 'right' ? { l2: true, r1: false, r2: false }
    : dir === 'left' ? { r2: true, l1: false, l2: false } : { l2: false, l1: false, r1: false, r2: false };
  return (r, { m, ports, build }) => {
    const fired = Object.fromEntries(Object.entries(T_TEST3).map(([p, t]) => [p, cnt(m, r, ports.cell, t, t + 15) > 0]));
    const readouts = ['l2', 'l1', 'r1', 'r2'].map((p) => ({ label: NAME3[p], value: fired[p] ? 'fires' : 'silent', ok: want[p] == null ? undefined : fired[p] === want[p] }));
    let fail = null;
    const early = Object.keys(want).find((p) => want[p] && !fired[p]);
    const echo = Object.keys(want).find((p) => !want[p] && fired[p]);
    if (echo) {
      const { w } = wSum(r, build, ports[echo], ports.cell);
      fail = dir
        ? { id: 'hindsight', text: `The cell fires to the ${NAME3[echo]} position, where the dot only ever arrived after the cell had fired. Its synapse grew all the same.` }
        : { id: 'hindsight', text: `The dot jumped about at random, so no position predicted anything, yet the cell now fires to the ${NAME3[echo]} position.${w > 1.5 ? ' Its synapse grew from chance coincidences.' : ''}` };
    } else if (early) {
      const { w, n } = wSum(r, build, ports[early], ports.cell);
      fail = !n ? { id: 'no-path', text: `The dot always passed the ${NAME3[early]} position first, but the cell has no synapse from it.` }
        : w < 1.3 ? { id: 'no-learning', text: `The dot always passed the ${NAME3[early]} position first, yet the cell still ignores it.` }
          : { id: 'too-weak', text: `The ${NAME3[early]} synapse grew, but not enough to fire the cell on its own.` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope43 = { show: ['l2', 'l1', 'r1', 'r2', 'cell'], mode: 'raster', window: [50, 450] };
const ref43 = (rule) => grow(start43(), [], POS3.filter((p) => p !== 'c').map((p) => E(p, p, 'cell', 'ampa', rule)));

const level43 = {
  id: '4-3',
  title: 'See it coming',
  engine: 'spiking',
  client: 'Visual cortex, layer 4',
  job: 'A dot sweeps across five positions; when it reaches the centre, the lookout cell fires. Afterwards the lookout should fire as soon as the dot appears at the far side it comes from, and never to a position the dot has already passed. Some days it sweeps right, some days left.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'nmda', 'gabaa'], rules: ['hebb', 'hebbscale', 'stdp'], max: { cells: 3, edges: 10 } },
  rules: ['inputs-excite', 'weights'],
  start: start43(),
  tests: [
    { name: 'sweeps right', stimulus: { ...TEST43, train: train43('right') }, check: check43('right'), scope: scope43 },
    { name: 'sweeps left', stimulus: { ...TEST43, train: train43('left') }, check: check43('left'), scope: scope43 },
    { name: 'dot jumps about', stimulus: { ...TEST43, train: train43(null) }, check: check43(null), scope: scope43 },
  ],
  view: null,
  hints: [
    'A position the dot reaches before the centre helps predict the cell\'s firing; one it reaches after cannot. A plain Hebbian synapse cannot tell before from after.',
    'Spike-timing-dependent plasticity: input just before the cell fires strengthens the synapse, input just after weakens it.',
  ],
  reveal: {
    title: 'How cortex does it: spike-timing-dependent plasticity',
    text: 'Real synapses care about order. Input that arrives up to about 20 ms before the cell fires strengthens the synapse; input that arrives just after weakens it (Markram and colleagues, 1997; Bi and Poo, 1998). As the earliest positions grow strong, the cell fires sooner, and the later inputs, now arriving after it has fired, fade: the cell learns the earliest reliable predictor. Place fields in the hippocampus shift backwards along a rat\'s path within a few laps in just this way (Mehta, 2000).',
  },
  unlocks: ['stdp'],
  notebook: [
    { id: '4-3-a',
      text: 'With spike-timing-dependent plasticity, input arriving just {0} the cell fires strengthens the synapse; input arriving just {1} weakens it.',
      blanks: [{ answer: 'before', options: ['before', 'after'] }, { answer: 'after', options: ['before', 'after'] }],
      card: { q: 'STDP: which order strengthens a synapse?', a: 'Input just before the cell fires (input just after weakens it)' } },
    { id: '4-3-b',
      text: 'The STDP window spans about {0} on each side of the postsynaptic spike.',
      blanks: [{ answer: '20 ms', options: ['1 ms', '20 ms', '1 s', '1 min'] }],
      card: { q: 'How wide is the STDP window?', a: 'About ±20 ms' } },
    { id: '4-3-c',
      text: 'Under STDP, a cell trained on a repeated sequence comes to fire at the {0} input of the sequence.',
      blanks: [{ answer: 'earliest', options: ['earliest', 'last', 'strongest'] }],
      card: { q: 'What does STDP do to a cell\'s response to a repeated input sequence?', a: 'Moves it earlier, to the earliest reliable predictor' } },
  ],
  experiment: {
    id: '4-3-x',
    question: 'In the brain\'s version, the synapses follow plain Hebb instead, which cannot tell before from after. After a rightward sweep, the right-hand positions…',
    options: ['still leave the cell silent', 'now fire the cell too', 'fire it more weakly than before'], answer: 1,
    build: ref43('hebb'),
    test: 0,
    after: 'A symmetric window strengthens inputs on both sides of the spike, so the cell learns where the dot has been as well as where it is going. Order needs an asymmetric window.',
    card: { q: 'What does an STDP window gain over a symmetric Hebbian one?', a: 'It distinguishes cause (input before) from consequence (input after)' } },
  reference: ref43('stdp'),
  wrong: [
    { name: 'Hebb', build: ref43('hebb'), failId: 'hindsight' },
    { name: 'Hebb with scaling', build: ref43('hebbscale'), failId: 'too-weak' },
    { name: 'no rule', build: ref43('none'), failId: 'no-learning' },
  ],
};

// ---------------------------------------------------------------------------
// 4-4 Divide the work: competitive learning. Hebbian feedforward synapses (held
// by scaling) plus mutual inhibition between the two outputs, so each output
// takes a different shape (Foldiak 1990). Which spots pair into shapes changes
// per test, so no wiring can be fixed in advance; either assignment passes.
// Probe: train on full shapes, test on half of each.

const SPOTS4 = ['s1', 's2', 's3', 's4'];
const PAIRS4 = { '12': [['s1', 's2'], ['s3', 's4']], '13': [['s1', 's3'], ['s2', 's4']], '14': [['s1', 's4'], ['s2', 's3']] };
const HZ4 = 80, NOISE4 = 0.3;
const WIN4 = [[100, 270], [450, 620]];   // test windows for shape A and shape B

function start44() {
  return {
    nodes: [
      ...SPOTS4.map((s, i) => ({ id: s, type: 'input', x: 90, y: 50 + i * 85, fixed: true, port: s, label: `spot ${i + 1}` })),
      { id: 'o1', type: 'pyr', x: 420, y: 95, fixed: true, port: 'o1', label: 'cell 1' },
      { id: 'o2', type: 'pyr', x: 420, y: 265, fixed: true, port: 'o2', label: 'cell 2' },
    ],
    edges: SPOTS4.flatMap((s) => ['o1', 'o2'].map((o) => E(s + o, s, o, 'ampa', 'none', 2))),
  };
}

const shape4 = (spots, t0, t1) => Object.fromEntries(spots.map((s) => [s, { kind: 'poisson', hz: HZ4, start: t0, end: t1 }]));

function stim44(pair, half) {
  const [A, B] = PAIRS4[pair];
  const train = { duration: 400, repeat: 40, noise: NOISE4, inputs: { ...shape4(A, 0, 100), ...shape4(B, 200, 300) } };
  const inputs = half ? { ...shape4([A[0]], ...WIN4[0]), ...shape4([B[1]], ...WIN4[1]) } : { ...shape4(A, ...WIN4[0]), ...shape4(B, ...WIN4[1]) };
  return { duration: 700, noise: NOISE4, train, inputs };
}

function check44(pair, half) {
  const [A, B] = PAIRS4[pair];
  const nm = (spots) => spots.map((s) => s.slice(1)).join('+');
  const shapeName = half ? [`spot ${A[0].slice(1)} alone`, `spot ${B[1].slice(1)} alone`] : [`shape ${nm(A)}`, `shape ${nm(B)}`];
  return (r, { m, ports, build }) => {
    const n = ['o1', 'o2'].map((o) => WIN4.map(([a, b]) => cnt(m, r, ports[o], a, b)));
    const ans = n.map((row) => row.map((k) => k >= 4));
    const quiet = n.map((row) => row.map((k) => k <= 2));
    const sel = [0, 1].map((i) => ans[i][0] && quiet[i][1] ? 0 : ans[i][1] && quiet[i][0] ? 1 : -1);
    const pass = sel[0] >= 0 && sel[1] >= 0 && sel[0] !== sel[1];
    const short = half ? [A[0], B[1]].map((s) => `spot ${s.slice(1)}`) : [nm(A), nm(B)];
    const readouts = [0, 1].map((i) => ({ label: `cell ${i + 1} (${short[0]} / ${short[1]})`, value: `${n[i][0]} / ${n[i][1]} spikes`, ok: sel[i] >= 0 && sel[i] !== sel[1 - i] }));
    let fail = null;
    if (!pass) {
      const both = [0, 1].find((i) => !quiet[i][0] && !quiet[i][1]);
      const none = [0, 1].find((i) => !ans[i][0] && !ans[i][1]);
      if (both != null) {
        fail = { id: 'unselective', text: `Cell ${both + 1} answers both ${half ? 'spots' : 'shapes'}. Every one of its synapses grew, so it learned the world, not a shape.` };
      } else if (sel[0] >= 0 && sel[0] === sel[1]) {
        const rivalry = build.edges.some((e) => e.receptor === 'gabaa' && (e.to === ports.o1 || e.to === ports.o2));
        fail = { id: 'twins', text: `Both cells learned ${shapeName[sel[0]]}, and nobody learned the other. A synapse onto cell 1 sees only its spot and cell 1; it cannot know that cell 2 has already taken that shape. ` + (rivalry ? 'There is inhibition between them, but it does not stop the rival firing along, so the rival learns too.' : 'Something has to carry the news across.') };
      } else if (none != null) {
        const ws = SPOTS4.map((s) => wSum(r, build, ports[s], ports['o' + (none + 1)]));
        const grown = ws.some(({ w, n: k }) => k && w / k > 2.3);
        fail = grown
          ? { id: 'too-weak', text: `Cell ${none + 1} answers neither ${half ? 'spot' : 'shape'} properly. Some of its synapses grew, but not enough.` }
          : { id: 'no-learning', text: `Cell ${none + 1} answers neither ${half ? 'spot' : 'shape'}. Training left its synapses as they began.` };
      } else {
        fail = { id: 'unselective', text: 'The cells answer the shapes only half-heartedly, each a little to both.' };
      }
    }
    return { pass, readouts, fail };
  };
}

const scope44 = { show: ['s1', 's2', 's3', 's4', 'o1', 'o2'], mode: 'raster', window: [80, 640] };

function ref44(ff = 'hebbscale', lat = 'antihebb', inter = 'som') {
  const b = start44();
  for (const e of b.edges) e.rule = ff;
  if (!lat) return b;
  return grow(b, [
    { id: 'i1', type: inter, x: 680, y: 95, label: 'i1' },
    { id: 'i2', type: inter, x: 680, y: 265, label: 'i2' },
  ], [
    E('o1i1', 'o1', 'i1', 'ampa', 'none', 2), E('i1o2', 'i1', 'o2', 'gabaa', lat, 2),
    E('o2i2', 'o2', 'i2', 'ampa', 'none', 2), E('i2o1', 'i2', 'o1', 'gabaa', lat, 2),
  ]);
}

const level44 = {
  id: '4-4',
  title: 'Divide the work',
  engine: 'spiking',
  client: 'Visual cortex, layer 2/3',
  job: 'Two shapes keep appearing, each two of the four spots lit together. Afterwards each cell should answer one shape and ignore the other. Either cell may take either shape, but not the same one. Which spots make a shape changes from test to test.',
  palette: { ...PALETTE_BASE, strength: 2, cells: ['pyr', 'pv', 'som'], receptors: ['ampa', 'gabaa'], rules: ['hebb', 'hebbscale', 'stdp', 'antihebb'], max: { cells: 4, edges: 14 } },
  rules: ['inputs-excite', 'weights'],
  start: start44(),
  tests: [
    { name: 'spots 1+2 and 3+4', seed: 1, stimulus: stim44('12'), check: check44('12'), scope: scope44 },
    { name: 'spots 1+3 and 2+4', seed: 2, stimulus: stim44('13'), check: check44('13'), scope: scope44 },
    { name: 'spots 1+4 and 2+3', seed: 3, stimulus: stim44('14'), check: check44('14'), scope: scope44 },
    { name: 'half a shape', seed: 4, stimulus: stim44('12', true), check: check44('12', true), scope: scope44 },
  ],
  view: null,
  hints: [
    'With learning that only grows what fires together, both cells chase whichever shape they happen to answer first. Each cell needs to hear when the other has fired.',
    'Let each cell drive an interneuron that inhibits the other cell, so whichever answers a shape first silences its rival. A somatostatin cell suits: its input grows stronger the longer the pyramidal cell keeps firing.',
  ],
  reveal: {
    title: 'How cortex does it: competition',
    text: 'Hebbian synapses alone make every cell learn the loudest thing in its input. Mutual inhibition turns them into rivals: whoever wins a pattern suppresses the others, so they never fire with it and never learn it. Peter Földiák showed in 1990 that Hebbian feedforward synapses plus anti-Hebbian inhibition between outputs make cells pick out different features. In cortex the inhibition comes from interneurons such as somatostatin cells, which pyramidal cells recruit through facilitating synapses when they fire hard.',
  },
  unlocks: ['antihebb'],
  notebook: [
    { id: '4-4-a',
      text: 'Without competition, Hebbian cells fed the same input learn {0} feature.',
      blanks: [{ answer: 'the same', options: ['the same', 'a random', 'a different'] }],
      card: { q: 'What happens to several Hebbian cells sharing input, with no competition?', a: 'They all learn the same, dominant feature' } },
    { id: '4-4-b',
      text: 'Lateral inhibition lets the cell that wins a pattern {0} its rivals, so only the winner\'s synapses grow.',
      blanks: [{ answer: 'silence', options: ['silence', 'excite', 'copy'] }],
      card: { q: 'How does lateral inhibition make cells learn different features?', a: 'The winner silences its rivals, so only its own synapses to that pattern strengthen' } },
    { id: '4-4-c',
      text: 'An anti-Hebbian inhibitory synapse grows when the two cells it joins {0}.',
      blanks: [{ answer: 'fire together', options: ['fire together', 'are both silent', 'fire in turn'] }],
      card: { q: 'Anti-Hebbian lateral inhibition: when does it strengthen?', a: 'When the two cells fire together, pushing them to fire apart' } },
  ],
  reference: ref44(),
  wrong: [
    { name: 'no rivalry', build: ref44('hebbscale', null), failId: 'twins' },
    { name: 'Hebb alone, with rivalry', build: ref44('hebb'), failId: 'unselective' },
  ],
};

// ---------------------------------------------------------------------------
// 4-5 Worth it: three-factor learning. The animal presses on both cues (a fixed
// 'urge' input fires the press cell during each); juice follows one of them.
// Plain Hebb learns both. A dopamine-gated synapse learns only if dopamine
// arrives within ~1 s of its tag, and only a dopamine cell driven by the juice
// line can supply it. Probe: juice 3 s late -> nothing learned.

const T5 = { red: 100, green: 2100 };       // cue onsets within each 6 s training trial
const JUICE5 = { red: 400, green: 2400, late: 4500 };

function start45() {
  return {
    nodes: [
      { id: 'red', type: 'input', x: 90, y: 50, fixed: true, port: 'red', label: 'red light' },
      { id: 'green', type: 'input', x: 90, y: 130, fixed: true, port: 'green', label: 'green light' },
      { id: 'urge', type: 'input', x: 90, y: 210, fixed: true, port: 'urge', label: 'urge to press', sealed: 'out' },
      { id: 'juice', type: 'input', x: 90, y: 290, fixed: true, port: 'juice', label: 'juice' },
      { id: 'press', type: 'pyr', x: 560, y: 130, fixed: true, port: 'press', label: 'press' },
    ],
    edges: [E('us', 'urge', 'press', 'ampa', 'none', 3, { fixed: true })],
  };
}

const cue5 = (t0) => ({ kind: 'regular', hz: 50, start: t0, end: t0 + 100 });

function train45(pays) {
  const inputs = {
    red: cue5(T5.red), green: cue5(T5.green),
    urge: [{ ...cue5(T5.red + 2) }, { ...cue5(T5.green + 2) }],
    juice: { kind: 'regular', hz: 300, start: JUICE5[pays], end: JUICE5[pays] + 100 },
  };
  return { duration: 6000, repeat: 6, inputs };
}

const TEST45 = { duration: 700, inputs: { red: cue5(100), green: cue5(400) } };

function check45(pays) {
  return (r, { m, ports, build }) => {
    const n = { red: cnt(m, r, ports.press, 100, 230), green: cnt(m, r, ports.press, 400, 530) };
    const want = { red: pays === 'red', green: pays === 'green' };
    const fires = (k) => k >= 2;
    const readouts = ['red', 'green'].map((c) => ({ label: `${c} light alone`, value: fmtSp(n[c]), ok: fires(n[c]) === want[c] }));
    let fail = null;
    const wrongOn = ['red', 'green'].find((c) => !want[c] && fires(n[c]));
    const wrongOff = ['red', 'green'].find((c) => want[c] && !fires(n[c]));
    const hasDa = build.nodes.some((nd) => nd.type === 'da');
    if (wrongOn) {
      fail = pays === 'late'
        ? { id: 'too-late', text: `The juice came three seconds after the presses, too late to say which press earned it, yet the ${wrongOn} light now sets off a press.` }
        : { id: 'both', text: `The ${wrongOn} light never paid, yet it now sets off a press. The cell fired with both lights in training, and a synapse that sees only its own light and its own cell cannot know which press brought juice.` };
    } else if (wrongOff) {
      const { w, n: k } = wSum(r, build, ports[wrongOff], ports.press);
      fail = !k ? { id: 'no-path', text: `The ${wrongOff} light paid, but the press cell has no synapse from it.` }
        : w / k > 1.3 ? { id: 'too-weak', text: `The ${wrongOff} synapse grew, but not enough to set off a press on its own.` }
          : { id: 'no-learning', text: `The ${wrongOff} light paid every time, yet nothing changed. The juice arrived, but no synapse onto the press cell can sense juice${hasDa ? ' in time' : ''}: the news has to be broadcast.` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope45 = { show: ['red', 'green', 'press'], mode: 'raster', window: [50, 600] };

function ref45(rule = 'gated', da = true) {
  const edges = [E('r', 'red', 'press', 'ampa', rule), E('g', 'green', 'press', 'ampa', rule)];
  if (!da) return grow(start45(), [], edges);
  return grow(start45(), [{ id: 'vta', type: 'da', x: 330, y: 290, label: 'dopamine' }], [...edges, E('j', 'juice', 'vta')]);
}

const level45 = {
  id: '4-5',
  title: 'Worth it',
  engine: 'spiking',
  client: 'Motor cortex',
  job: 'A red light and a green light come on in turn, and the animal presses a lever at both. Some days juice follows the red press, some days the green. Afterwards only the light that paid should set off a press.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv', 'da'], receptors: ['ampa', 'gabaa'], rules: ['hebb', 'hebbscale', 'stdp', 'gated'], max: { cells: 3, edges: 8 } },
  rules: ['inputs-excite', 'weights'],
  start: start45(),
  tests: [
    { name: 'red pays', stimulus: { ...TEST45, train: train45('red') }, check: check45('red'), scope: scope45 },
    { name: 'green pays', stimulus: { ...TEST45, train: train45('green') }, check: check45('green'), scope: scope45 },
    { name: 'juice comes late', stimulus: { ...TEST45, train: train45('late') }, check: check45(null), scope: scope45 },
  ],
  view: null,
  hints: [
    'The press cell fires with both lights, so anything that learns from light and press alone learns both. The synapses need a third signal that says "that one paid".',
    'Let the juice drive a dopamine cell. Its dopamine reaches every synapse at once; a dopamine-gated synapse keeps a fading tag of its recent coincidences and changes only when dopamine finds the tag.',
  ],
  reveal: {
    title: 'How the brain does it: dopamine and the third factor',
    text: 'A synapse that sees only its own input and its own cell cannot know which of its coincidences led to a reward a second later. So coincidences leave a chemical tag that fades over about a second, and dopamine, broadcast from the midbrain, converts the tags it finds into lasting change (Yagishita and colleagues, 2014, saw spines grow only when dopamine came 0.3 to 2 s after the pairing). Wolfram Schultz found in the 1990s that dopamine cells fire to unexpected reward, and with learning move their burst to the cue that predicts it: they signal the error in a prediction. The classic site of this learning is the striatum; motor cortex needs dopamine to learn new skills too.',
  },
  unlocks: ['gated', 'da'],
  notebook: [
    { id: '4-5-a',
      text: 'In three-factor learning, a pre-post coincidence leaves an {0} that dopamine can convert into a weight change.',
      blanks: [{ answer: 'eligibility trace', options: ['eligibility trace', 'action potential', 'inhibitory current'] }],
      card: { q: 'What is an eligibility trace?', a: 'A fading tag left at a synapse by a pre-post coincidence, which a later third factor (e.g. dopamine) turns into a weight change' } },
    { id: '4-5-b',
      text: 'The tag lasts about {0}, so a reward that comes much later teaches nothing.',
      blanks: [{ answer: 'a second', options: ['a millisecond', 'a second', 'an hour'] }],
      card: { q: 'Roughly how long can dopamine arrive after a pairing and still potentiate it?', a: 'Up to about 1-2 s' } },
    { id: '4-5-c',
      text: 'Dopamine cells fire to {0} reward, and after learning to the cue that predicts it.',
      blanks: [{ answer: 'unexpected', options: ['every', 'unexpected', 'missed'] }],
      card: { q: 'What do midbrain dopamine cells signal (Schultz)?', a: 'Reward prediction error: they burst to unexpected reward, and after learning to the predictive cue' } },
  ],
  reference: ref45(),
  wrong: [
    { name: 'Hebb', build: ref45('hebb', false), failId: 'both' },
    { name: 'gated, no dopamine cell', build: ref45('gated', false), failId: 'no-learning' },
  ],
};

// ---------------------------------------------------------------------------
// 4-6 Keep your head: inhibitory plasticity (Vogels 2011). The cell's
// excitation differs between days (the other ear sometimes adds its drive); a
// feedforward PV cell's synapse with the istdp rule settles the cell near its
// set point either way. Fixed inhibition fits one day only. Probe: the other
// ear goes quiet partway through training, so inhibition must shrink again.

const HZ6 = { sound: 700, ear: 2500 };   // independent drive per synapse
const BAND6 = [3, 25];                     // acceptable rate, spikes per second

function start46() {
  return {
    nodes: [
      { id: 'sound', type: 'input', x: 90, y: 90, fixed: true, port: 'sound', label: 'sound' },
      { id: 'ear', type: 'input', x: 90, y: 280, fixed: true, port: 'ear', label: 'other ear', sealed: 'out' },
      { id: 'cell', type: 'pyr', x: 560, y: 190, fixed: true, port: 'cell', label: 'cell', opts: { targetHz: 8 } },
    ],
    edges: [E('es', 'sound', 'cell', 'ampa', 'none', 1, { fixed: true }), E('ee', 'ear', 'cell', 'ampa', 'none', 1, { fixed: true })],
  };
}

const in6 = (ear) => ({ sound: { kind: 'drive', hz: HZ6.sound }, ...(ear ? { ear: { kind: 'drive', hz: HZ6.ear } } : {}) });
const day6 = (ear) => ({ duration: 1000, repeat: 4, inputs: in6(ear) });
const stim46 = (days, earInTest) => ({ duration: 1000, train: days.map(day6), inputs: in6(earInTest) });

function check46(kind) {
  return (r, { m, ports, build }) => {
    const hz = cnt(m, r, ports.cell, 0, 1000);
    const ok = hz >= BAND6[0] && hz <= BAND6[1];
    const readouts = [{ label: 'cell rate', value: `${hz} spikes/s`, ok }];
    let fail = null;
    if (!ok) {
      const inh = build.edges.filter((e) => e.to === ports.cell && e.receptor === 'gabaa');
      const learned = inh.some((e) => r.edges[e.id] && Math.abs(r.edges[e.id].wEnd - (r.edges[e.id].w0 ?? 1)) > 0.2);
      if (hz > BAND6[1]) {
        fail = { id: 'too-loud', text: `The cell shouts at ${hz} spikes a second. ` + (!inh.length ? 'Nothing holds its excitation back.'
          : learned ? 'Its inhibition changed, but not by enough.' : `Its inhibition is the same as on any other day${kind === 'ear' ? ', though the other ear has added its excitation' : ''}; nothing told it how much excitation there was.`) };
      } else {
        fail = { id: 'too-quiet', text: `The cell is all but silent, ${hz} spike${hz === 1 ? '' : 's'} a second. ` + (kind === 'ends' && learned
          ? 'Its inhibition grew while the other ear was busy, and never shrank back when it fell quiet.'
          : 'Its inhibition is more than its excitation on this day.') };
      }
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope46 = { show: ['sound', 'cell'], mode: 'raster', window: [0, 500] };

function ref46(rule = 'istdp', nPv = 1) {
  const nodes = [], edges = [];
  for (let k = 0; k < nPv; k++) {
    nodes.push({ id: 'pv' + k, type: 'pv', x: 330, y: 190 + k * 90 });
    edges.push(E('sp' + k, 'sound', 'pv' + k), E('pc' + k, 'pv' + k, 'cell', 'gabaa', rule));
  }
  return grow(start46(), nodes, edges);
}

const level46 = {
  id: '4-6',
  title: 'Keep your head',
  engine: 'spiking',
  client: 'Auditory cortex',
  job: 'A sound drives the cell, and on some days the other ear adds its own excitation. Whatever the day, the cell should settle between 3 and 25 spikes a second: never silent, never shouting.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv', 'som'], receptors: ['ampa', 'gabaa'], rules: ['hebb', 'hebbscale', 'stdp', 'antihebb', 'istdp'], max: { cells: 3, edges: 8 } },
  rules: ['inputs-excite', 'weights'],
  start: start46(),
  tests: [
    { name: 'one ear', stimulus: stim46([false], false), check: check46('plain'), scope: scope46 },
    { name: 'both ears', stimulus: stim46([true], true), check: check46('ear'), scope: scope46 },
    { name: 'the other ear falls quiet', stimulus: stim46([true, false], false), check: check46('ends'), scope: scope46 },
  ],
  view: null,
  hints: [
    'The cell needs inhibition that grows with its excitation. A fixed amount suits one day and not the other, so the inhibitory synapse itself has to learn.',
    'Inhibitory plasticity strengthens an inhibitory synapse whenever its target cell fires above its set point, and weakens it when the cell fires below.',
  ],
  reveal: {
    title: 'How cortex does it: inhibition that keeps pace',
    text: 'Cortical cells receive excitation and inhibition in step: when one rises, so does the other, and the cell stays sensitive instead of saturating (Wehr and Zador, 2003). Part of that balance is learned. Inhibitory synapses have their own spike-timing plasticity, and Vogels and colleagues showed in 2011 that a simple form of it drives a cell to a set rate whatever its excitation, as here. In auditory cortex, after excitation is changed, inhibition follows and restores the balance within minutes to hours (Froemke, 2007). The inhibitory synapse needs only its own spikes and the target\'s; the target\'s rate does the rest.',
  },
  unlocks: ['istdp'],
  notebook: [
    { id: '4-6-a',
      text: 'In cortex, excitation and inhibition onto a cell tend to rise and fall {0}.',
      blanks: [{ answer: 'together', options: ['together', 'in opposition', 'independently'] }],
      card: { q: 'What is E/I balance?', a: 'Excitation and inhibition onto a cell rising and falling together, keeping it sensitive' } },
    { id: '4-6-b',
      text: 'Inhibitory plasticity strengthens inhibition when the target cell fires {0} its set point.',
      blanks: [{ answer: 'above', options: ['above', 'below', 'at'] }],
      card: { q: 'How does inhibitory plasticity (Vogels 2011) keep a cell\'s rate in check?', a: 'Inhibitory synapses strengthen when the target fires above a set rate and weaken below it' } },
  ],
  reference: ref46(),
  wrong: [
    { name: 'fixed inhibition', build: ref46('none'), failId: 'too-loud' },
    { name: 'twice the fixed inhibition', build: ref46('none', 2), failId: 'too-loud' },
    { name: 'anti-Hebbian inhibition', build: ref46('antihebb'), failId: 'too-quiet' },
  ],
};

// ---------------------------------------------------------------------------
// 4-7 One eye shut: ocular dominance. A binocular cell; in training an open
// eye sees scenes (bursts, simultaneous in both eyes when both are open) and a
// shut eye only idles. The shut eye must lose the cell, but only when the other
// eye is open: probe, both eyes shut -> both keep it (Wiesel and Hubel 1965).
// Hebb alone keeps the shut eye; STDP lets one of two open eyes win.

const EYES7 = ['left', 'right'];
const T7 = { left: 100, right: 500 };

function start47() {
  return {
    nodes: [
      { id: 'left', type: 'input', x: 90, y: 90, fixed: true, port: 'left', label: 'left eye' },
      { id: 'right', type: 'input', x: 90, y: 290, fixed: true, port: 'right', label: 'right eye' },
      { id: 'cell', type: 'pyr', x: 520, y: 190, fixed: true, port: 'cell', label: 'cell' },
    ],
    edges: [],
  };
}

const eye7 = (open) => [{ kind: 'poisson', hz: 5 }, ...(open ? [{ kind: 'poisson', hz: 80, start: 50, end: 150 }] : [])];

function stim47(open) {
  return {
    duration: 800,
    train: { duration: 300, repeat: 30, inputs: { left: eye7(open.left), right: eye7(open.right) } },
    inputs: Object.fromEntries(EYES7.map((e) => [e, { kind: 'regular', hz: 50, start: T7[e], end: T7[e] + 100 }])),
  };
}

function check47(open) {
  return (r, { m, ports, build }) => {
    const n = Object.fromEntries(EYES7.map((e) => [e, cnt(m, r, ports.cell, T7[e], T7[e] + 130)]));
    const nOpen = EYES7.filter((e) => open[e]).length;
    const want = Object.fromEntries(EYES7.map((e) => [e, nOpen !== 1 || open[e]]));
    const fires = (k) => k >= 2;
    const readouts = EYES7.map((e) => ({ label: `${e} eye alone`, value: fmtSp(n[e]), ok: fires(n[e]) === want[e] }));
    let fail = null;
    const kept = EYES7.find((e) => !want[e] && fires(n[e]));
    const lost = EYES7.find((e) => want[e] && !fires(n[e]));
    const w = (e) => { const s = wSum(r, build, ports[e], ports.cell); return s.n ? s.w / s.n : 0; };
    const startW = build.edges.find((e) => e.to === ports.cell)?.strength ?? 2;
    if (kept) {
      fail = { id: 'kept', text: `The ${kept} eye was shut all through training, yet it still drives the cell. ` + (w(kept) > startW + 0.2
        ? 'Its synapse grew from chance coincidences whenever the open eye fired the cell, and nothing ever made it weaker.'
        : 'Its synapse is as strong as on the day it was made: idling never weakened it.') };
    } else if (lost) {
      const other = lost === 'left' ? 'right' : 'left';
      fail = !wSum(r, build, ports[lost], ports.cell).n ? { id: 'no-path', text: `The cell has no synapse from the ${lost} eye.` }
        : w(lost) > startW - 0.3 ? { id: 'too-weak', text: `The cell does not answer the ${lost} eye${open[lost] ? ', though it saw every scene' : ''}: its synapse never grew strong enough.` }
          : nOpen === 2 ? { id: 'lost', text: `Both eyes saw the same scenes, yet the cell has dropped the ${lost} eye. The two eyes competed and one won a contest neither should have.` }
            : { id: 'lost', text: `With both eyes shut neither eye had a rival, yet the cell has dropped the ${lost} eye.${w(other) > w(lost) + 0.5 ? ' One eye won all the same.' : ''}` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope47 = { show: ['left', 'right', 'cell'], mode: 'raster', window: [50, 700] };
const ref47 = (rule) => grow(start47(), [], EYES7.map((e) => E(e[0], e, 'cell', 'ampa', rule, 2)));

const level47 = {
  id: '4-7',
  title: 'One eye shut',
  engine: 'spiking',
  client: 'Visual cortex, layer 4',
  job: 'A young cell takes input from both eyes. Some weeks one eye is kept shut. Afterwards the cell should answer only the eye that saw, but if both eyes saw, or neither did, it should answer both.',
  palette: { ...PALETTE_BASE, strength: 2, cells: ['pyr', 'pv'], receptors: ['ampa', 'gabaa'], rules: ['hebb', 'hebbscale', 'stdp', 'antihebb'], max: { cells: 3, edges: 6 } },
  rules: ['inputs-excite', 'weights'],
  start: start47(),
  tests: [
    { name: 'left eye shut', stimulus: stim47({ left: false, right: true }), check: check47({ left: false, right: true }), scope: scope47 },
    { name: 'right eye shut', stimulus: stim47({ left: true, right: false }), check: check47({ left: true, right: false }), scope: scope47 },
    { name: 'both eyes open', stimulus: stim47({ left: true, right: true }), check: check47({ left: true, right: true }), scope: scope47 },
    { name: 'both eyes shut', stimulus: stim47({ left: false, right: false }), check: check47({ left: false, right: false }), scope: scope47 },
  ],
  view: null,
  hints: [
    'A shut eye still fires a little, at random. Its synapse sees that idle firing and the cell\'s spikes, which the open eye causes. Which rule makes that synapse lose ground, and only when there is a rival?',
    'If the cell fires too much, scaling turns every synapse down; Hebb then props up only the ones that helped fire it.',
  ],
  reveal: {
    title: 'How the visual cortex does it: competition between the eyes',
    text: 'Wiesel and Hubel sewed one eyelid of young kittens shut. Months later almost every cell in visual cortex answered only the open eye, though the shut eye\'s own pathway still worked. Shut both eyes and many cells still answered both: the eyes compete, and an eye loses only to a rival. It works only in a critical period, the first few months of a cat\'s life; an adult cat\'s eye can be shut for a year with little effect. In mice the shut eye\'s synapses weaken within about three days and the open eye\'s strengthen over a week, the slow, homeostatic part. A child\'s lazy eye is treated by patching the good one, early, for the same reason.',
  },
  unlocks: [],
  notebook: [
    { id: '4-7-a',
      text: 'Shutting one eye in a young animal makes visual cortex cells answer {0}.',
      blanks: [{ answer: 'the open eye only', options: ['the open eye only', 'the shut eye only', 'both eyes equally'] }],
      card: { q: 'What does monocular deprivation in the critical period do to visual cortex (Wiesel and Hubel)?', a: 'Cells come to answer only the open eye' } },
    { id: '4-7-b',
      text: 'Shutting both eyes causes {0} loss than shutting one, because the eyes {1}.',
      blanks: [{ answer: 'less', options: ['less', 'more', 'the same'] }, { answer: 'compete', options: ['compete', 'cooperate', 'never meet'] }],
      card: { q: 'Why does binocular deprivation do less harm to cortical responses than monocular deprivation?', a: 'The eyes compete; a deprived eye loses only to an active rival' } },
    { id: '4-7-c',
      text: 'Ocular dominance can be changed easily only during a {0}.',
      blanks: [{ answer: 'critical period', options: ['critical period', 'night\'s sleep', 'single spike'] }],
      card: { q: 'When can ocular dominance be shifted easily?', a: 'In a critical period early in life (first months in cats; years in humans)' } },
  ],
  reference: ref47('hebbscale'),
  wrong: [
    { name: 'Hebb', build: ref47('hebb'), failId: 'kept' },
    { name: 'STDP', build: ref47('stdp'), failId: 'lost' },
    { name: 'no rule', build: ref47('none'), failId: 'too-weak' },
  ],
};

// ---------------------------------------------------------------------------

export default {
  chapter: {
    n: 4,
    title: 'Learning',
    intro: 'Nothing can reach into a brain and set a synapse. Each one changes by its own local rule, from what it can sense, and the circuit has to organise itself.',
    rule: 'No one sets the weights. A synapse can change only from what it can sense: its presynaptic activity, its postsynaptic activity, and broadcast chemicals. No error is delivered unless a real pathway carries it. Every new synapse starts at the same strength; the player chooses rules and routes signals, experience does the rest. Learning levels are tested with two different experiences on the same build, so nothing hard-wired can pass.',
  },
  levels: [level41, level42, level43, level44, level45, level46, level47],
};
