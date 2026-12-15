// Chapter 4 levels: Learning. See docs/INTERFACES.md §5 and the header of
// src/engine/spiking.js (TRAINING PHASES, PLASTICITY).
//
// Every level uses the 'weights' rule: each new synapse starts at a fixed
// strength and only a plasticity rule can change it. Each test runs an
// experience (stimulus.train) first and then tests what the circuit became,
// with learning frozen. Each level has at least two experiences that demand
// opposite outcomes of the same build, plus a probe, so nothing hard-wired
// passes. From 4-2 on every rule taught so far is on offer, and readouts show
// each learning synapse's weight before and after training (result.edges[id].w0
// and .wEnd), so the player sees what learning did.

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

/** An edge's weight halfway through training (its end weight if no trace was kept). */
function wHalf(r, e) {
  const E = r.edges[e.id];
  if (!E?.wt?.length || !(E.wt[0] < 0)) return E?.wEnd ?? e.strength ?? 1;
  const i = E.wt.findIndex((t) => t >= E.wt[0] / 2);
  return E.w[i < 0 ? E.w.length - 1 : i];
}

/** The build's synapses from `from` onto `to`, with their weights before (w0) and after training (w). */
function syn(r, build, from, to) {
  const es = build.edges.filter((e) => e.from === from && e.to === to && r.edges[e.id]);
  const w0 = es.reduce((a, e) => a + (r.edges[e.id].w0 ?? e.strength ?? 1), 0);
  const w = es.reduce((a, e) => a + r.edges[e.id].wEnd, 0);
  const mid = es.reduce((a, e) => a + wHalf(r, e), 0);
  const rules = [...new Set(es.map((e) => e.rule || 'none'))];
  const receptors = [...new Set(es.map((e) => e.receptor))];
  return { n: es.length, w0, w, mid, rules, receptors, grew: w > w0 + 0.2, shrank: w < w0 - 0.2 };
}
const f1 = (x) => x.toFixed(1);
/** Readout of a synapse's weight before and after training (not part of any pass condition). */
const wRead = (label, s) => ({ label, value: s.n ? `${f1(s.w0)} → ${f1(s.w)}` : 'none' });

const fmtSp = (n) => `${n} spike${n === 1 ? '' : 's'}`;

const RULES = ['hebb', 'hebbscale', 'stdp', 'antihebb', 'gated', 'istdp'];   // in the order the chapter teaches them
const taught = (k) => RULES.slice(0, k);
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

const read41 = (r, { m, ports, build }) => {
  const n = { tone: cnt(m, r, ports.alarm, 150, 270), light: cnt(m, r, ports.alarm, 550, 670) };
  const s = { tone: syn(r, build, ports.tone, ports.alarm), light: syn(r, build, ports.light, ports.alarm) };
  return { n, s, readouts: [wRead('tone synapse', s.tone), wRead('light synapse', s.light)] };
};

function check41(want) {
  // want: { tone: bool, light: bool }
  return (r, ctx) => {
    const { n, s, readouts: wr } = read41(r, ctx);
    const fires = (k) => k >= 2;
    const ok = { tone: fires(n.tone) === want.tone, light: fires(n.light) === want.light };
    const readouts = [
      { label: 'tone alone', value: fmtSp(n.tone), ok: ok.tone },
      { label: 'light alone', value: fmtSp(n.light), ok: ok.light },
      ...wr,
    ];
    let fail = null;
    const bad = !ok.tone ? 'tone' : !ok.light ? 'light' : null;
    if (bad) {
      const k = s[bad];
      if (want[bad] && !k.n) fail = { id: 'no-path', text: `The ${bad} came before every shock, but the alarm cell has no synapse from it to change.` };
      else if (want[bad] && k.grew && k.receptors.every((x) => x === 'nmda'))
        fail = { id: 'nmda-only', text: `The ${bad} came just before every shock, and its synapse grew from ${f1(k.w0)} to ${f1(k.w)}. But it is an NMDA synapse: at rest magnesium blocks most of its current, so the ${bad} alone barely stirs the alarm cell.` };
      else if (want[bad]) fail = { id: 'no-learning', text: `The ${bad} came just before every shock, yet afterwards it still does not set off the alarm cell. ` + (!k.grew ? 'Its synapse is as weak as the day it was made: nothing in training changed it.' : 'Its synapse grew, but not into one the alarm cell answers on its own.') };
      else fail = { id: 'false-alarm', text: `The ${bad} never came with a shock, yet the alarm cell now fires to it.` + (k.grew ? ' Its synapse grew anyway.' : '') };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope41 = { show: ['tone', 'light', 'alarm'], mode: 'raster', window: [100, 750] };
const ref41 = (receptor = 'ampa') => grow(start41(), [], [E('t', 'tone', 'alarm', receptor, 'hebb'), E('l', 'light', 'alarm', receptor, 'hebb')]);

const level41 = {
  id: '4-1',
  title: 'Ring a bell',
  engine: 'spiking',
  client: 'Amygdala, lateral nucleus',
  job: 'Some days a tone comes just before each shock, some days a light does. Afterwards, the warning cue alone should set off the alarm cell (2 spikes or more), and the other cue should not (1 or none).',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'nmda', 'gabaa'], rules: taught(1), max: { cells: 3, edges: 8 } },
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
    'A Hebbian synapse grows when its input and its target cell fire within about 20 ms of each other. The shock makes the alarm cell fire.',
  ],
  reveal: {
    title: 'How the amygdala does it: long-term potentiation',
    text: 'Fear conditioning, Pavlov\'s bell with a shock for food, is stored partly at synapses onto lateral amygdala cells. Their NMDA receptors pass much current only when glutamate arrives while the cell is depolarised, so they detect the pairing; the calcium they let in makes the spine add AMPA receptors, which carry the learned response. Bliss and Lømo found this long-term potentiation in the rabbit hippocampus in 1973; seconds of pairing induce it and it lasts hours to weeks. Here a dozen pairings do it; an animal can learn from one. Order matters too: a cue just after a shock can sometimes gain fear after one pairing, or come to signal safety after many. A rule that ignores order, like this one, cannot capture that.',
  },
  unlocks: ['hebb'],
  notebook: [
    { id: '4-1-a',
      text: 'A Hebbian synapse strengthens when its input fires {0} the target cell.',
      blanks: [{ answer: 'close in time to', options: ['close in time to', 'a fifth of a second before', 'at any time, whatever'] }],
      card: { q: 'Hebb\'s rule: when does a synapse strengthen?', a: 'When its input and the target cell fire close together in time (within tens of ms)' } },
    { id: '4-1-b',
      text: 'After training, only the synapse of the cue that came {0} the shock had grown.',
      blanks: [{ answer: 'together with', options: ['together with', 'long before', 'without'] }],
      card: { q: 'Under a Hebbian rule, which cue\'s synapse grows in fear conditioning?', a: 'The one whose cue arrives within tens of ms of the shock-driven firing, so that input and cell fire together' } },
    { id: '4-1-c', told: true,
      text: 'LTP is induced in {0} and can last {1}.',
      blanks: [{ answer: 'seconds', options: ['microseconds', 'seconds', 'days'] }, { answer: 'hours to weeks', options: ['milliseconds', 'a few seconds', 'hours to weeks'] }],
      card: { q: 'How fast is LTP induced, and how long does it last?', a: 'Induced in seconds; lasts hours to weeks or more' } },
  ],
  experiment: {
    id: '4-1-x',
    question: 'In the brain\'s version, the cues\' synapses are NMDA instead of AMPA, with the same rule. After the tone warns, the tone alone…',
    options: ['sets off the alarm cell', 'barely stirs it', 'sets it off, and the light does too'], answer: 1,
    build: ref41('nmda'),
    test: 0,
    readout: (r, ctx) => { const { n, readouts } = read41(r, ctx); return [{ label: 'tone alone', value: fmtSp(n.tone) }, readouts[0]]; },
    after: 'The NMDA synapse grew just as much, but magnesium blocks most of its current at a resting cell, so on its own it can hardly depolarise it. In the amygdala NMDA receptors detect the pairing; the AMPA receptors the synapse then adds carry the learned response.',
    card: { q: 'Why is an NMDA-only synapse weak at a resting cell, however much it grows?', a: 'Magnesium blocks much of its current at resting voltages; depolarisation relieves the block' },
    label: 'NMDA synapses' },
  reference: ref41(),
  wrong: [
    { name: 'no rule', build: grow(start41(), [], [E('t', 'tone', 'alarm'), E('l', 'light', 'alarm')]), failId: 'no-learning' },
    { name: 'only the tone learns', build: grow(start41(), [], [E('t', 'tone', 'alarm', 'ampa', 'hebb')]), failId: 'no-path' },
    { name: 'NMDA synapses', build: ref41('nmda'), failId: 'nmda-only' },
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

const read42 = (r, { m, ports, build }) => {
  const n = CUES2.map((c, i) => cnt(m, r, ports.alarm, T42[i], T42[i] + 180));
  const s = CUES2.map((c) => syn(r, build, ports[c], ports.alarm));
  return { n, s, wr: CUES2.map((c, i) => wRead(`${c} synapse`, s[i])) };
};

function check42(paired) {
  return (r, ctx) => {
    const { n, s, wr } = read42(r, ctx);
    const readouts = [...CUES2.map((c, i) => ({ label: `${c} alone`, value: fmtSp(n[i]), ok: (n[i] >= 2) === (c === paired) })), ...wr];
    let fail = null;
    const falses = CUES2.filter((c, i) => c !== paired && n[i] >= 2);
    const pi = CUES2.indexOf(paired);
    if (falses.length) {
      const grown = falses.filter((c) => s[CUES2.indexOf(c)].grew);
      const what = falses.length >= 2 ? 'cues that never came with a shock' : `the ${falses[0]}, which never came with a shock`;
      fail = grown.length
        ? { id: 'runaway', text: `The alarm cell now fires to ${what}. In a busy world every cue sometimes fires with the cell by chance; each chance coincidence made its synapse a little stronger, and nothing in this build ever made one weaker.` }
        : { id: 'false-alarm', text: `The alarm cell fires to ${what}, though its synapse never grew.` };
    } else if (paired && n[pi] < 2) {
      const k = s[pi];
      fail = !k.n ? { id: 'no-path', text: `The ${paired} came before every shock, but the alarm cell has no synapse from it.` }
        : k.grew ? { id: 'too-weak', text: `The ${paired} synapse grew, from ${f1(k.w0)} to ${f1(k.w)}, but not into one the alarm cell answers on its own.` }
          : { id: 'no-learning', text: `The ${paired} came before every shock, yet afterwards it leaves the alarm cell cold. ${k.shrank ? 'Its synapse even shrank.' : 'Its synapse never changed.'}` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope42 = { show: ['tone', 'light', 'smell', 'alarm'], mode: 'raster', window: [100, 900] };
const ref42 = (rule) => grow(start42(), [], CUES2.map((c) => E(c[0], c, 'alarm', 'ampa', rule)));
const noShock42 = () => { const b = ref42('hebbscale'); b.edges = b.edges.filter((e) => e.id !== 'us'); return b; };

const level42 = {
  id: '4-2',
  title: 'A busy world',
  engine: 'spiking',
  client: 'Amygdala, lateral nucleus',
  job: 'As before, but now every cue also turns up at odd moments all day. Afterwards only the cue that warned of the shock may set off the alarm cell (2 spikes or more); some days the shocks come out of the blue, and then no cue should.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'nmda', 'gabaa'], rules: taught(2), max: { cells: 3, edges: 10 } },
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
    text: 'Under Hebb\'s rule every chance coincidence leaves a synapse a little stronger, and a stronger synapse fires the cell more often, so it gains still more: positive feedback. Cortical and hippocampal cells push back by synaptic scaling, found by Gina Turrigiano in 1998: block a culture\'s activity and every synapse grows; raise it and every synapse shrinks, by the same factor, so their proportions, and what they learned, survive. The cell needs only its own average rate to do this. It is slow, hours to days, against seconds for LTP.',
  },
  unlocks: ['hebbscale'],
  notebook: [
    { id: '4-2-a',
      text: 'With plain Hebb in a busy world, chance coincidences {0}.',
      blanks: [{ answer: 'strengthen every synapse', options: ['strengthen every synapse', 'cancel out', 'weaken every synapse'] }],
      card: { q: 'Why does Hebb\'s rule alone fail when inputs also fire at random?', a: 'Chance coincidences strengthen every synapse and nothing weakens any, so cues that never predicted anything grow too' } },
    { id: '4-2-b',
      text: 'When a cell has been too quiet for a long time, synaptic scaling turns its synapses {0}.',
      blanks: [{ answer: 'up', options: ['up', 'down', 'off'] }],
      card: { q: 'What does homeostatic synaptic scaling do to a cell that is too quiet, or too active?', a: 'Scales all its excitatory synapses up (too quiet) or down (too active) by one factor, keeping their proportions' } },
    { id: '4-2-c', told: true,
      text: 'Synaptic scaling acts over {0}.',
      blanks: [{ answer: 'hours to days', options: ['milliseconds', 'seconds', 'hours to days', 'years'] }],
      card: { q: 'How fast is homeostatic synaptic scaling?', a: 'Slow: hours to days' } },
  ],
  experiment: {
    id: '4-2-x',
    question: 'In the brain\'s version, the shock line is cut, so in training the alarm cell hears only the cues at their odd moments. Afterwards, the three cue synapses have…',
    options: ['all shrunk', 'all grown', 'stayed as they were'], answer: 1,
    build: noShock42(),
    test: 0,
    readout: (r, ctx) => { const { n, wr } = read42(r, ctx); return [...CUES2.map((c, i) => ({ label: `${c} alone`, value: fmtSp(n[i]) })), ...wr]; },
    after: 'With no shocks the cell fired far below its usual rate, so scaling turned every synapse up, by the same factor, until the cues could fire it again. Turrigiano saw the same in a dish: block activity and every synapse grows.',
    card: { q: 'What does synaptic scaling do to a cell deprived of input?', a: 'Turns all its synapses up by the same factor, until it fires at its usual rate again' },
    label: 'shock line cut' },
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
// Each test ends with one more sweep, to show when the cell now fires.

const POS3 = ['l2', 'l1', 'c', 'r1', 'r2'];
const NAME3 = { l2: 'far left', l1: 'left', c: 'centre', r1: 'right', r2: 'far right' };
const STEP3 = 8;           // ms between positions
const T_TEST3 = { l2: 100, l1: 200, r1: 300, r2: 400 };
const T_SWEEP3 = 460;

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

function test43(dir) {
  const order = dir === 'left' ? [...POS3].reverse() : POS3;
  const inputs = {};
  order.forEach((p, k) => { inputs[p] = { kind: 'spikes', times: [...(T_TEST3[p] != null ? [T_TEST3[p]] : []), T_SWEEP3 + k * STEP3] }; });
  return { duration: 560, inputs };
}
/** The probe's test: the four positions one at a time, and no sweep. */
const TEST43_JUMP = { duration: 500, inputs: Object.fromEntries(Object.entries(T_TEST3).map(([p, t]) => [p, { kind: 'spikes', times: [t] }])) };

const read43 = (r, { m, ports, build }, dir = 'right') => {
  const centre = T_SWEEP3 + 2 * STEP3;
  const first = (r.nodes[ports.cell]?.spikes || []).find((t) => t >= T_SWEEP3 && t < T_SWEEP3 + 60);
  const d = first == null ? null : Math.round(first - centre);
  const s = Object.fromEntries(['l2', 'l1', 'r1', 'r2'].map((p) => [p, syn(r, build, ports[p], ports.cell)]));
  const ws = Object.values(s);
  return {
    s,
    readouts: [
      ...(dir ? [{ label: 'in a last sweep, the first spike', value: d == null ? 'none' : d === 0 ? 'as the dot reaches the centre' : `${Math.abs(d)} ms ${d < 0 ? 'before' : 'after'} the dot reaches the centre` }] : []),
      { label: 'synapses: far left, left, right, far right', value: ws.every((k) => k.n)
        ? `began at ${f1(ws[0].w0)}; halfway ${ws.map((k) => f1(k.mid)).join(', ')}; at the end ${ws.map((k) => f1(k.w)).join(', ')}`
        : ws.map((k) => (k.n ? f1(k.w) : 'none')).join(', ') },
    ],
  };
};

function check43(dir) {
  const want = dir === 'right' ? { l2: true, r1: false, r2: false }
    : dir === 'left' ? { r2: true, l1: false, l2: false } : { l2: false, l1: false, r1: false, r2: false };
  return (r, ctx) => {
    const { m, ports } = ctx;
    const { s, readouts: extra } = read43(r, ctx, dir);
    const fired = Object.fromEntries(Object.entries(T_TEST3).map(([p, t]) => [p, cnt(m, r, ports.cell, t, t + 15) > 0]));
    const readouts = [...['l2', 'l1', 'r1', 'r2'].map((p) => ({ label: NAME3[p], value: fired[p] ? 'fires' : 'silent', ok: want[p] == null ? undefined : fired[p] === want[p] })), ...extra];
    let fail = null;
    const early = Object.keys(want).find((p) => want[p] && !fired[p]);
    const echo = Object.keys(want).find((p) => !want[p] && fired[p]);
    if (echo) {
      fail = dir
        ? { id: 'hindsight', text: `The cell fires to the ${NAME3[echo]} position, where the dot only ever arrived after the cell had fired. ${s[echo].grew ? 'Its synapse grew all the same.' : 'Its synapse never shrank.'}` }
        : { id: 'hindsight', text: `The dot jumped about at random, so no position predicted anything, yet the cell now fires to the ${NAME3[echo]} position.${s[echo].grew ? ' Its synapse grew from chance coincidences.' : ''}` };
    } else if (early) {
      const k = s[early];
      const late = Object.keys(want).filter((p) => !want[p]).map((p) => s[p]).filter((x) => x.n);
      const lateGrew = late.length && late.some((x) => x.w >= 0.75 * k.w);
      fail = !k.n ? { id: 'no-path', text: `The dot always passed the ${NAME3[early]} position first, but the cell has no synapse from it.` }
        : !k.grew ? { id: 'no-learning', text: `The dot always passed the ${NAME3[early]} position first, yet the cell still ignores it: its synapse ${k.shrank ? 'shrank' : 'never changed'}.` }
          : lateGrew && k.rules.includes('hebbscale')
            ? { id: 'no-order', text: `The ${NAME3[early]} synapse ended at ${f1(k.w)}, but those of positions the dot reached only after the cell had fired grew too, up to ${f1(Math.max(...late.map((x) => x.w)))}, and scaling turned them all down together. The ${NAME3[early]} position never pulled far enough ahead to fire the cell on its own.` }
            : { id: 'too-weak', text: `The ${NAME3[early]} synapse grew, from ${f1(k.w0)} to ${f1(k.w)}, but not into one that fires the cell on its own.` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope43 = { show: ['l2', 'l1', 'r1', 'r2', 'cell'], mode: 'raster', window: [50, 540] };
const ref43 = (rule) => grow(start43(), [], POS3.filter((p) => p !== 'c').map((p) => E(p, p, 'cell', 'ampa', rule)));

const level43 = {
  id: '4-3',
  title: 'See it coming',
  engine: 'spiking',
  client: 'Visual cortex, layer 4',
  job: 'A dot sweeps across five positions; when it reaches the centre, the lookout cell fires. Afterwards the lookout should fire as soon as the dot appears at the far side it comes from, and never to a position the dot has already passed. Some days it sweeps right, some days left; some days it only jumps about, and then no position should fire it.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'nmda', 'gabaa'], rules: taught(3), max: { cells: 3, edges: 10 } },
  rules: ['inputs-excite', 'weights'],
  start: start43(),
  tests: [
    { name: 'sweeps right', stimulus: { ...test43('right'), train: train43('right') }, check: check43('right'), scope: scope43 },
    { name: 'sweeps left', stimulus: { ...test43('left'), train: train43('left') }, check: check43('left'), scope: scope43 },
    { name: 'dot jumps about', stimulus: { ...TEST43_JUMP, train: train43(null) }, check: check43(null), scope: scope43 },
  ],
  view: null,
  hints: [
    'A position the dot reaches before the centre helps predict the cell\'s firing; one it reaches after cannot. A plain Hebbian synapse cannot tell before from after.',
    'Spike-timing-dependent plasticity: input just before the cell fires strengthens the synapse, input just after weakens it.',
  ],
  reveal: {
    title: 'How cortex does it: spike-timing-dependent plasticity',
    text: 'Real synapses care about order. Input that arrives up to about 20 ms before the cell fires strengthens the synapse; input that arrives just after weakens it (Markram and colleagues, 1997; Bi and Poo, 1998). As the earliest positions grow strong, the cell fires sooner, and the later inputs, now arriving after it has fired, fade: the cell learns the earliest reliable predictor. Place fields in the hippocampus shift backwards along a rat\'s path within a few laps, as this rule would predict (Mehta and colleagues, 2000).',
  },
  unlocks: ['stdp'],
  notebook: [
    { id: '4-3-a',
      text: 'With spike-timing-dependent plasticity, input arriving just {0} the cell fires strengthens the synapse; input arriving just {1} weakens it.',
      blanks: [{ answer: 'before', options: ['before', 'after'] }, { answer: 'after', options: ['before', 'after'] }],
      card: { q: 'STDP: which order strengthens a synapse?', a: 'Input just before the cell fires (input just after weakens it)' } },
    { id: '4-3-b', told: true,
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
    readout: (r, ctx) => read43(r, ctx).readouts,
    after: 'A symmetric window strengthens inputs on both sides of the spike, so the cell learns where the dot has been as well as where it is going. Order needs an asymmetric window.',
    card: { q: 'What does an STDP window gain over a symmetric Hebbian one?', a: 'It distinguishes inputs that precede a spike from those that follow it' } },
  reference: ref43('stdp'),
  wrong: [
    { name: 'Hebb', build: ref43('hebb'), failId: 'hindsight' },
    { name: 'Hebb with scaling', build: ref43('hebbscale'), failId: 'no-order' },
    { name: 'no rule', build: ref43('none'), failId: 'no-learning' },
  ],
};

// ---------------------------------------------------------------------------
// 4-4 Divide the work: competitive learning. Hebbian feedforward synapses (held
// by scaling) plus inhibition between the two outputs through basket cells, so
// each output takes a different shape. A new synapse from one cell cannot fire a
// basket cell, so the recruitment of inhibition has to be learned too. Which
// spots pair into shapes changes per test, so no wiring can be fixed in
// advance; either assignment passes. Probe: train on full shapes, test on one
// spot of each.

const SPOTS4 = ['s1', 's2', 's3', 's4'];
const PAIRS4 = { '12': [['s1', 's2'], ['s3', 's4']], '13': [['s1', 's3'], ['s2', 's4']], '14': [['s1', 's4'], ['s2', 's3']] };
const HZ4 = 80, NOISE4 = 0.3;
const WIN4 = [[100, 270], [450, 620]];   // test windows for shape A and shape B
const S4 = 2;                            // strength of every synapse at the start (palette.strength)

function start44() {
  return {
    nodes: [
      ...SPOTS4.map((s, i) => ({ id: s, type: 'input', x: 90, y: 50 + i * 85, fixed: true, port: s, label: `spot ${i + 1}` })),
      { id: 'o1', type: 'pyr', x: 400, y: 95, fixed: true, port: 'o1', label: 'cell 1' },
      { id: 'o2', type: 'pyr', x: 400, y: 265, fixed: true, port: 'o2', label: 'cell 2' },
    ],
    edges: SPOTS4.flatMap((s) => ['o1', 'o2'].map((o) => E(s + o, s, o, 'ampa', 'none', S4))),
  };
}

const shape4 = (spots, t0, t1) => Object.fromEntries(spots.map((s) => [s, { kind: 'poisson', hz: HZ4, start: t0, end: t1 }]));

function stim44(pair, half) {
  const [A, B] = PAIRS4[pair];
  const train = { duration: 400, repeat: 40, noise: NOISE4, inputs: { ...shape4(A, 0, 100), ...shape4(B, 200, 300) } };
  const inputs = half ? { ...shape4([A[0]], ...WIN4[0]), ...shape4([B[1]], ...WIN4[1]) } : { ...shape4(A, ...WIN4[0]), ...shape4(B, ...WIN4[1]) };
  return { duration: 700, noise: NOISE4, train, inputs };
}

/** Interneurons that inhibit an output cell, with the output cells that drive them. */
function rivals44(build, ports) {
  const outs = [ports.o1, ports.o2];
  const inh = [...new Set(build.edges.filter((e) => e.receptor === 'gabaa' && outs.includes(e.to)).map((e) => e.from))];
  return inh.map((id) => ({ id, from: build.edges.filter((e) => e.to === id && outs.includes(e.from)), to: build.edges.filter((e) => e.from === id && outs.includes(e.to)) }));
}

/** Weights of a list of edges before and after training, as "2.0 → 2.9, 3.0". */
function wList(r, es) {
  const w0 = es.map((e) => r.edges[e.id]?.w0 ?? e.strength ?? 1), w = es.map((e) => r.edges[e.id]?.wEnd ?? w0[0]);
  return w0.every((x) => Math.abs(x - w0[0]) < 0.05) ? `${f1(w0[0])} → ${w.map(f1).join(', ')}` : w0.map((x, i) => `${f1(x)} → ${f1(w[i])}`).join('; ');
}

/** If the interneurons between the cells barely fire, a sentence saying so and why; else null. */
function basket44(r, ctx) {
  const { riv, up, iSp, kind } = read44(r, ctx);
  if (!riv.length) return null;
  const one = kind === 'basket cells' ? 'basket cell' : 'interneuron';
  if (!up.length) return `Nothing drives the ${one} between them.`;
  const most = Math.max(0, ...iSp);
  if (most > 5) return null;
  const grew = up.some((e) => r.edges[e.id] && r.edges[e.id].wEnd > r.edges[e.id].w0 + 0.2);
  return `The ${one} between them ${most ? `fires only ${fmtSp(most)}` : 'never fires'} while the shapes are shown, too few to silence the rival: one cell's new synapse can barely fire it, and ${grew ? 'that synapse did not grow enough' : 'nothing in training made that synapse stronger'}.`;
}

const read44 = (r, { ports, build }) => {
  const ws = ['o1', 'o2'].map((o) => SPOTS4.map((s) => syn(r, build, ports[s], ports[o])));
  const riv = rivals44(build, ports);
  const up = riv.flatMap((x) => x.from), down = riv.flatMap((x) => x.to);
  const iSp = riv.map((x) => (r.nodes[x.id]?.spikes || []).filter((t) => WIN4.some(([a, b]) => t >= a && t < b)).length);
  const kind = riv.length && riv.every((x) => build.nodes.find((n) => n.id === x.id)?.type === 'pv') ? 'basket cells' : 'interneurons';
  const readouts = ws.map((row, i) => ({ label: `cell ${i + 1} synapses, spots 1 to 4`, value: `${f1(S4)} → ${row.map((k) => f1(k.w)).join(', ')}` }));
  if (riv.length) {
    if (up.length) readouts.push({ label: `cells → ${kind}`, value: wList(r, up) });
    readouts.push({ label: `${kind} → cells`, value: wList(r, down) });
    readouts.push({ label: `${kind}, while the shapes are shown`, value: iSp.map(fmtSp).join(', ') });
  }
  return { ws, riv, up, iSp, kind, readouts };
};

function check44(pair, half) {
  const [A, B] = PAIRS4[pair];
  const nm = (spots) => spots.map((s) => s.slice(1)).join('+');
  const shapeName = half ? [`spot ${A[0].slice(1)} alone`, `spot ${B[1].slice(1)} alone`] : [`shape ${nm(A)}`, `shape ${nm(B)}`];
  return (r, ctx) => {
    const { m, ports, build } = ctx;
    const { ws, readouts: wr } = read44(r, ctx);
    const n = ['o1', 'o2'].map((o) => WIN4.map(([a, b]) => cnt(m, r, ports[o], a, b)));
    const ans = n.map((row) => row.map((k) => k >= 4));
    const quiet = n.map((row) => row.map((k) => k <= 2));
    const sel = [0, 1].map((i) => ans[i][0] && quiet[i][1] ? 0 : ans[i][1] && quiet[i][0] ? 1 : -1);
    const pass = sel[0] >= 0 && sel[1] >= 0 && sel[0] !== sel[1];
    const short = half ? [A[0], B[1]].map((s) => `spot ${s.slice(1)}`) : [nm(A), nm(B)];
    const readouts = [...[0, 1].map((i) => ({ label: `cell ${i + 1} (${short[0]} / ${short[1]})`, value: `${n[i][0]} / ${n[i][1]} spikes`, ok: sel[i] >= 0 && sel[i] !== sel[1 - i] })), ...wr];
    let fail = null;
    const spotList = (ks) => { const ids = ks.map((k) => k + 1); return ids.length > 1 ? `spots ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : `spot ${ids[0]}`; };
    if (!pass) {
      const both = [0, 1].find((i) => !quiet[i][0] && !quiet[i][1]);
      const none = [0, 1].find((i) => !ans[i][0] && !ans[i][1]);
      if (both != null) {
        const row = ws[both];
        const wOf = (spots) => spots.map((sp) => row[SPOTS4.indexOf(sp)].w);
        const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
        const [hi, lo] = mean(wOf(A)) >= mean(wOf(B)) ? [A, B] : [B, A];
        const why = row.every((k) => k.grew) ? 'Every one of its synapses grew, so it learned the world, not a shape.'
          : row.every((k) => !k.grew && !k.shrank) ? `Its synapses are as they began, and at strength ${S4} either shape fires it.`
            : `Its synapses ended at ${wOf(hi).map(f1).join(' and ')} from spots ${nm(hi)}, and at ${wOf(lo).map(f1).join(' and ')} from spots ${nm(lo)}: both shapes still reach it.`;
        const tail = row.every((k) => k.grew) ? null : basket44(r, ctx);
        fail = { id: 'unselective', text: `Cell ${both + 1} answers both ${half ? 'spots' : 'shapes'}. ${why}${tail ? ' ' + tail : ''}` };
      } else if (sel[0] >= 0 && sel[0] === sel[1]) {
        const { riv, kind } = read44(r, ctx);
        const tail = !riv.length ? 'Something has to carry the news across.'
          : basket44(r, ctx) || `The ${kind} fire, but not enough to stop the rival firing along, so the rival learns too.`;
        fail = { id: 'twins', text: `Both cells learned ${shapeName[sel[0]]}, and neither learned the other. A synapse onto cell 1 sees only its spot and cell 1; it cannot know that cell 2 has already taken that shape. ${tail}` };
      } else if (none != null) {
        const row = ws[none];
        fail = row.some((k) => k.grew)
          ? { id: 'too-weak', text: `Cell ${none + 1} answers neither ${half ? 'spot' : 'shape'} properly. Its synapses from ${spotList([0, 1, 2, 3].filter((k) => row[k].grew))} grew, but its rival or its other synapses hold it back.` }
          : row.some((k) => k.shrank)
            ? { id: 'no-learning', text: `Cell ${none + 1} answers neither ${half ? 'spot' : 'shape'}. Its synapses shrank and none grew.` }
            : { id: 'no-learning', text: `Cell ${none + 1} answers neither ${half ? 'spot' : 'shape'}. Training left its synapses as they began.` };
      } else {
        fail = { id: 'unselective', text: 'The cells answer the shapes only half-heartedly, each a little to both.' };
      }
    }
    return { pass, readouts, fail };
  };
}

const scope44 = { show: ['s1', 's2', 's3', 's4', 'o1', 'o2'], mode: 'raster', window: [80, 640] };

function ref44(ff = 'hebbscale', recruit = 'hebb', lat = 'antihebb') {
  const b = start44();
  for (const e of b.edges) e.rule = ff;
  if (!recruit) return b;
  return grow(b, [
    { id: 'i1', type: 'pv', x: 650, y: 95, label: 'basket 1' },
    { id: 'i2', type: 'pv', x: 650, y: 265, label: 'basket 2' },
  ], [
    E('o1i1', 'o1', 'i1', 'ampa', recruit, S4), E('i1o2', 'i1', 'o2', 'gabaa', lat, S4),
    E('o2i2', 'o2', 'i2', 'ampa', recruit, S4), E('i2o1', 'i2', 'o1', 'gabaa', lat, S4),
  ]);
}

const level44 = {
  id: '4-4',
  title: 'Divide the work',
  engine: 'spiking',
  client: 'Visual cortex, layer 2/3',
  job: 'Two shapes keep appearing, each two of the four spots lit together. Afterwards each cell should answer one shape (4 spikes or more) and ignore the other (2 or fewer). Either cell may take either shape, but not the same one. Which spots make a shape changes from test to test. In the last test, after the same training, each shape shows only one of its two spots; each cell should still answer its own. In this patch of cortex every new synapse starts at strength 2.',
  palette: { ...PALETTE_BASE, strength: S4, cells: ['pyr', 'pv'], receptors: ['ampa', 'gabaa'], rules: taught(4), max: { cells: 4, edges: 22 } },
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
    'Let each cell drive a basket cell that inhibits the other cell, so whichever answers a shape first silences its rival. One new synapse cannot fire a basket cell, so that synapse has to learn as well.',
  ],
  reveal: {
    title: 'How cortex does it: competition',
    text: 'Hebbian synapses alone make every cell learn the loudest thing in its input. Inhibition between cells turns them into rivals: whoever wins a pattern silences the other, so the loser never fires with it and never learns it. Here the rivalry itself had to be learned: a cell\'s synapse onto a basket cell was at first too weak to fire it and grew as the two fired together. Synapses onto real interneurons do change, by rules that differ from synapse to synapse. In hippocampus Lamsa and colleagues found Hebbian strengthening at some feedforward inputs (2005), and at some feedback inputs strengthening only while the interneuron stayed hyperpolarised (2007). Plain Hebb stands in for them here. Peter Földiák showed in 1990 that Hebbian feedforward synapses plus anti-Hebbian inhibition between outputs make cells pick out different features.',
  },
  unlocks: ['antihebb'],
  notebook: [
    { id: '4-4-a',
      text: 'Without competition, Hebbian cells fed the same input learn {0} feature.',
      blanks: [{ answer: 'the same', options: ['the same', 'a random', 'a different'] }],
      card: { q: 'What happens to several Hebbian cells sharing input, with no competition?', a: 'They all learn the same, dominant feature' } },
    { id: '4-4-b',
      text: 'Lateral inhibition lets the cell that wins a pattern {0} its rival, so only the winner\'s synapses to that pattern grow.',
      blanks: [{ answer: 'silence', options: ['silence', 'excite', 'copy'] }],
      card: { q: 'How does lateral inhibition make cells learn different features?', a: 'The winner silences its rivals, so only its own synapses to that pattern strengthen' } },
    { id: '4-4-c',
      text: 'The inhibition between the rivals worked only once each cell\'s synapse onto its {0} had grown.',
      blanks: [{ answer: 'basket cell', options: ['basket cell', 'rival', 'input'] }],
      card: { q: 'Why might lateral inhibition between two cells need to be learned?', a: 'One new synapse cannot fire the interneuron; the cell-to-interneuron synapse must grow before the interneuron can silence the rival' } },
  ],
  experiment: {
    id: '4-4-x',
    question: 'In the brain\'s version, the cells\' synapses onto the basket cells cannot learn; everything else is the same. In the first test, the two cells…',
    options: ['still take one shape each', 'both learn the same shape', 'learn nothing at all'], answer: 1,
    build: ref44('hebbscale', 'none'),
    test: 0,
    readout: (r, ctx) => read44(r, ctx).readouts,
    after: 'One cell\'s new synapse can barely fire a basket cell: here each fired two or three spikes a shape, too few to silence the rival, so both cells grew the same synapses. The rivalry has to be learned along with the shapes.',
    card: { q: 'What happens to competitive learning if the inhibition between rivals never fires?', a: 'The cells learn the same feature' },
    label: 'synapses onto basket cells fixed' },
  reference: ref44(),
  wrong: [
    { name: 'no rivalry', build: ref44('hebbscale', null), failId: 'twins' },
    { name: 'fixed rivalry', build: ref44('hebbscale', 'none', 'none'), failId: 'twins' },
    { name: 'anti-Hebbian inhibition only', build: ref44('hebbscale', 'none', 'antihebb'), failId: 'twins' },
    { name: 'Hebb alone, with rivalry', build: ref44('hebb'), failId: 'unselective' },
  ],
};

// ---------------------------------------------------------------------------
// 4-5 Worth it: three-factor learning. The animal presses on both cues (a fixed
// 'urge' input fires the press cell during each); juice follows one of them.
// Plain Hebb learns both. A dopamine-gated synapse learns only if dopamine
// arrives within ~1 s of its eligibility trace, and only a dopamine cell driven
// by the juice line can supply it. Probe: juice 3 s late -> nothing learned.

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

const read45 = (r, { m, ports, build }) => {
  const n = { red: cnt(m, r, ports.press, 100, 230), green: cnt(m, r, ports.press, 400, 530) };
  const s = { red: syn(r, build, ports.red, ports.press), green: syn(r, build, ports.green, ports.press) };
  return { n, s, wr: [wRead('red synapse', s.red), wRead('green synapse', s.green)] };
};

function check45(pays) {
  return (r, ctx) => {
    const { ports, build } = ctx;
    const { n, s, wr } = read45(r, ctx);
    const want = { red: pays === 'red', green: pays === 'green' };
    const fires = (k) => k >= 2;
    const readouts = [...['red', 'green'].map((c) => ({ label: `${c} light alone`, value: fmtSp(n[c]), ok: fires(n[c]) === want[c] })), ...wr];
    let fail = null;
    const wrongOn = ['red', 'green'].find((c) => !want[c] && fires(n[c]));
    const wrongOff = ['red', 'green'].find((c) => want[c] && !fires(n[c]));
    const daCells = build.nodes.filter((nd) => nd.type === 'da').map((nd) => nd.id);
    const daFed = build.edges.some((e) => e.from === ports.juice && daCells.includes(e.to));
    if (wrongOn) {
      fail = pays === 'late'
        ? { id: 'too-late', text: `The juice came more than two seconds after the presses, too late to say which press earned it, yet the ${wrongOn} light now sets off a press.` }
        : { id: 'both', text: `The ${wrongOn} light never paid, yet it now sets off a press. The cell fired with both lights in training, and a synapse that sees only its own light and its own cell cannot know which press brought juice.` };
    } else if (wrongOff) {
      const k = s[wrongOff];
      fail = !k.n ? { id: 'no-path', text: `The ${wrongOff} light paid, but the press cell has no synapse from it.` }
        : k.grew ? { id: 'too-weak', text: `The ${wrongOff} synapse grew, from ${f1(k.w0)} to ${f1(k.w)}, but not into one that sets off a press on its own.` }
          : { id: 'no-learning', text: `The ${wrongOff} light paid every time, yet its synapse ${k.shrank ? 'shrank' : 'never changed'}. ` + (daCells.length && !daFed
            ? 'There is a dopamine cell, but nothing tells it about the juice.'
            : `The juice arrived, but no synapse onto the press cell can sense juice${daCells.length ? ' in time' : ''}: the news has to be broadcast.`) };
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
  job: 'A red light and a green light come on in turn, and the animal presses a lever at both. Some days juice follows the red press, some days the green, a third of a second later; some days it comes late, more than two seconds after the second press. Afterwards only a light that paid should set off a press (2 spikes or more).',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv', 'da'], receptors: ['ampa', 'gabaa'], rules: taught(5), max: { cells: 3, edges: 8 } },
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
    'Let the juice drive a dopamine cell. Its dopamine reaches every synapse at once; a dopamine-gated synapse keeps a fading eligibility trace of its recent coincidences and changes only when dopamine finds the trace.',
  ],
  reveal: {
    title: 'How the brain does it: dopamine and the third factor',
    text: 'A synapse that sees only its own input and its own cell cannot know which of its coincidences led to a reward a second later. So coincidences leave an eligibility trace, a chemical mark that fades over about a second, and dopamine, broadcast from the midbrain, converts the traces it finds into lasting change (Yagishita and colleagues, 2014, saw spines grow only when dopamine came 0.3 to 2 s after the pairing). Wolfram Schultz found in the 1990s that dopamine cells fire to unexpected reward, and with learning move their burst to the cue that predicts it. The classic site of this learning is the striatum; motor cortex needs dopamine to learn new skills too.',
  },
  unlocks: ['gated', 'da'],
  notebook: [
    { id: '4-5-a',
      text: 'A dopamine-gated synapse changes only when {0} arrives while its eligibility trace lasts.',
      blanks: [{ answer: 'dopamine', options: ['dopamine', 'an input spike', 'GABA'] }],
      card: { q: 'What is an eligibility trace?', a: 'A fading chemical mark left at a synapse by a pre-post coincidence, which a later third factor (e.g. dopamine) turns into a weight change' } },
    { id: '4-5-b',
      text: 'Juice a third of a second after a press taught the synapse; juice more than two seconds later {0}.',
      blanks: [{ answer: 'mostly missed the trace', options: ['mostly missed the trace', 'taught it twice as much', 'taught both lights fully'] }],
      card: { q: 'Why does a much later reward barely strengthen a dopamine-gated synapse?', a: 'The eligibility trace has mostly faded (it lasts about a second), so the dopamine finds little to convert' } },
    { id: '4-5-c', told: true,
      text: 'Dopamine cells fire to {0} reward, and after learning to the cue that predicts it.',
      blanks: [{ answer: 'unexpected', options: ['every', 'unexpected', 'missed'] }],
      card: { q: 'What do midbrain dopamine cells signal (Schultz)?', a: 'Reward prediction error: they burst to unexpected reward, and after learning to the predictive cue' } },
  ],
  experiment: {
    id: '4-5-x',
    question: 'In the brain\'s version, the juice line goes straight to the press cell instead of to the dopamine cell. After red pays, the red light…',
    options: ['sets off a press', 'does nothing', 'sets off a press, and so does green'], answer: 1,
    build: grow(start45(), [], [E('r', 'red', 'press', 'ampa', 'gated'), E('g', 'green', 'press', 'ampa', 'gated'), E('j', 'juice', 'press')]),
    test: 0,
    readout: (r, ctx) => read45(r, ctx).wr,
    after: 'The juice now reaches the press cell, but a dopamine-gated synapse changes only with dopamine, and none came. The news of a reward has to reach the synapse as a broadcast chemical.',
    card: { q: 'Why can\'t a reward signal wired as an ordinary synapse teach a dopamine-gated synapse?', a: 'The gated synapse changes only when dopamine is present; reward must arrive as a broadcast neuromodulator' },
    label: 'juice to the press cell' },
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
// set point either way. Fixed inhibition fits one day only; feedback inhibition
// never fires (one new synapse from the cell cannot fire the PV cell). Probe:
// the other ear goes quiet partway through training, so inhibition must shrink.

const HZ6 = { sound: 700, ear: 2500 };   // independent drive per synapse
const BAND6 = [3, 25];                     // acceptable rate, spikes per second

function start46() {
  return {
    nodes: [
      { id: 'sound', type: 'input', x: 90, y: 90, fixed: true, port: 'sound', label: 'sound' },
      { id: 'ear', type: 'input', x: 90, y: 280, fixed: true, port: 'ear', label: 'other ear', sealed: 'out' },
      { id: 'cell', type: 'pyr', x: 560, y: 190, fixed: true, port: 'cell', label: 'cell' },
    ],
    edges: [E('es', 'sound', 'cell', 'ampa', 'none', 1, { fixed: true }), E('ee', 'ear', 'cell', 'ampa', 'none', 1, { fixed: true })],
  };
}

const in6 = (ear) => ({ sound: { kind: 'drive', hz: HZ6.sound }, ...(ear ? { ear: { kind: 'drive', hz: HZ6.ear } } : {}) });
const day6 = (ear) => ({ duration: 1000, repeat: 4, inputs: in6(ear) });
const stim46 = (days, earInTest) => ({ duration: 1000, train: days.map(day6), inputs: in6(earInTest) });

const read46 = (r, { m, ports, build }) => {
  const inh = build.edges.filter((e) => e.to === ports.cell && e.receptor === 'gabaa' && r.edges[e.id]);
  const srcs = [...new Set(inh.map((e) => e.from))];
  const w0 = inh.reduce((a, e) => a + (r.edges[e.id].w0 ?? e.strength), 0), w = inh.reduce((a, e) => a + r.edges[e.id].wEnd, 0);
  const mid = inh.reduce((a, e) => a + wHalf(r, e), 0);
  const iHz = srcs.reduce((a, id) => a + cnt(m, r, id, 0, 1000), 0);
  const readouts = [{ label: 'inhibitory synapses', value: inh.length ? `began at ${f1(w0)}; halfway ${f1(mid)}; at the end ${f1(w)}` : 'none' }];
  if (srcs.length) readouts.push({ label: srcs.length > 1 ? 'interneurons' : 'interneuron', value: `${iHz} spikes/s` });
  return { inh, srcs, w0, w, mid, iHz, readouts };
};

function check46(kind) {
  return (r, ctx) => {
    const { m, ports, build } = ctx;
    const hz = cnt(m, r, ports.cell, 0, 1000);
    const ok = hz >= BAND6[0] && hz <= BAND6[1];
    const I = read46(r, ctx);
    const readouts = [{ label: 'cell rate', value: `${hz} spikes/s`, ok }, ...I.readouts];
    let fail = null;
    if (!ok) {
      const learned = Math.abs(I.w - I.w0) > 0.2;
      const fedBack = I.srcs.length && I.srcs.every((id) => build.edges.some((e) => e.to === id && e.from === ports.cell));
      if (hz > BAND6[1]) {
        fail = { id: 'too-loud', text: `The cell shouts at ${hz} spikes a second. ` + (!I.inh.length ? 'Nothing holds its excitation back.'
          : I.iHz === 0 ? `There is an inhibitory synapse, but its interneuron never fires${fedBack ? ': driven only by the cell itself, one new synapse cannot fire it' : ''}, so the inhibition never acts.`
            : learned ? `Its inhibition changed, from ${f1(I.w0)} to ${f1(I.w)}, but not by enough.`
              : `Its inhibition is the same as on any other day${kind === 'ear' ? ', though the other ear has added its excitation' : ''}; nothing told it how much excitation there was.`) };
      } else {
        fail = { id: 'too-quiet', text: `The cell is all but silent, ${hz} spike${hz === 1 ? '' : 's'} a second. ` + (I.w > I.w0 + 0.2
          ? `Its inhibition grew, from ${f1(I.w0)} to ${f1(I.w)}, until it outweighed the cell's excitation: ${I.inh.some((e) => e.rule === 'antihebb')
            ? 'this rule strengthens it whenever the interneuron and the cell fire together, whatever the cell\'s rate, and an unanswered input spike takes back only a tiny step'
            : 'nothing in this rule stops it at the right rate'}.`
          : 'Its inhibition is more than its excitation on this day.') };
      }
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope46 = { show: ['sound', 'cell'], mode: 'raster', window: [0, 500] };

function ref46(rule = 'istdp', nPv = 1, feedback = false) {
  const nodes = [], edges = [];
  for (let k = 0; k < nPv; k++) {
    nodes.push({ id: 'pv' + k, type: 'pv', x: 330, y: 190 + k * 90 });
    edges.push(E('sp' + k, feedback ? 'cell' : 'sound', 'pv' + k), E('pc' + k, 'pv' + k, 'cell', 'gabaa', rule));
  }
  return grow(start46(), nodes, edges);
}

const level46 = {
  id: '4-6',
  title: 'Keep your head',
  engine: 'spiking',
  client: 'Auditory cortex',
  job: 'A sound drives the cell, and on some days the other ear adds its own excitation. Whatever the day, the cell should settle between 3 and 25 spikes a second: never silent, never shouting.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv', 'som'], receptors: ['ampa', 'gabaa'], rules: taught(6), max: { cells: 3, edges: 8 } },
  rules: ['inputs-excite', 'weights'],
  start: start46(),
  tests: [
    { name: 'one ear', stimulus: stim46([false], false), check: check46('plain'), scope: scope46 },
    { name: 'both ears', stimulus: stim46([true], true), check: check46('ear'), scope: scope46 },
    { name: 'the other ear falls quiet', stimulus: stim46([true, false], false), check: check46('ends'), scope: scope46 },
  ],
  view: null,
  hints: [
    'The cell needs inhibition that grows with its excitation. A fixed amount suits one day and not the other, so the inhibitory synapse itself has to learn, and its interneuron has to fire for it to learn anything.',
    'Inhibitory plasticity strengthens an inhibitory synapse whenever its target cell fires above its usual rate, and weakens it when the cell fires below.',
  ],
  reveal: {
    title: 'How cortex does it: inhibition that keeps pace',
    text: 'Cortical cells receive excitation and inhibition in step: when one rises, so does the other, and the cell stays sensitive instead of saturating (Wehr and Zador, 2003). Part of that balance is learned. Inhibitory synapses have their own spike-timing plasticity, and Vogels and colleagues showed in 2011 that a simple form of it drives a cell to a set rate whatever its excitation, as here. In auditory cortex, inhibition fell first, excitation grew, then inhibition caught up over hours (Froemke, 2007). The inhibitory synapse needs only its own spikes and the target\'s; the target\'s rate does the rest.',
  },
  unlocks: ['istdp'],
  notebook: [
    { id: '4-6-a',
      text: 'With inhibitory plasticity, the cell\'s inhibition ended {0} on days with more excitation.',
      blanks: [{ answer: 'stronger', options: ['stronger', 'weaker', 'the same'] }],
      card: { q: 'What is E/I balance, and how can it be learned?', a: 'Excitation and inhibition onto a cell rising and falling together; inhibitory plasticity strengthens inhibition when excitation rises' } },
    { id: '4-6-b',
      text: 'Inhibitory plasticity strengthens inhibition when the target cell fires {0} its usual rate.',
      blanks: [{ answer: 'above', options: ['above', 'below', 'at'] }],
      card: { q: 'How does inhibitory plasticity (Vogels 2011) keep a cell\'s rate in check?', a: 'Inhibitory synapses strengthen when the target fires above a set rate and weaken below it' } },
    { id: '4-6-c', told: true,
      text: 'In cortex, excitation and inhibition onto a cell tend to rise and fall {0}.',
      blanks: [{ answer: 'together', options: ['together', 'in opposition', 'independently'] }],
      card: { q: 'What did Wehr and Zador (2003) find about excitation and inhibition in auditory cortex?', a: 'They rise and fall together, inhibition lagging excitation by a few ms' } },
  ],
  experiment: {
    id: '4-6-x',
    question: 'In the brain\'s version, the inhibitory synapse is fixed at its starting strength. With both ears, the cell…',
    options: ['stays between 3 and 25 spikes a second', 'shouts', 'falls silent'], answer: 1,
    build: ref46('none'),
    test: 1,
    readout: (r, ctx) => [{ label: 'cell rate', value: `${cnt(ctx.m, r, ctx.ports.cell, 0, 1000)} spikes/s` }, ...read46(r, ctx).readouts],
    after: 'Fixed inhibition suits one amount of excitation. When the other ear joined in, nothing told the inhibitory synapse, so the cell ran away.',
    card: { q: 'Why can\'t fixed inhibition keep a cell in range when its excitation changes?', a: 'Here the interneuron fired the same whatever the excitation, so the inhibitory synapse itself had to adapt' },
    label: 'inhibition fixed' },
  reference: ref46(),
  wrong: [
    { name: 'fixed inhibition', build: ref46('none'), failId: 'too-loud' },
    { name: 'twice the fixed inhibition', build: ref46('none', 2), failId: 'too-loud' },
    { name: 'feedback inhibition that learns', build: ref46('istdp', 1, true), failId: 'too-loud' },
    { name: 'anti-Hebbian inhibition', build: ref46('antihebb'), failId: 'too-quiet' },
  ],
};

// ---------------------------------------------------------------------------
// 4-7 One eye shut: ocular dominance. A young binocular cell already answers
// both eyes. In training an open eye sees scenes (a burst of spikes; when both
// eyes are open and aligned, the same spikes in both), and a shut eye only idles.
// The shut eye must lose the cell, but only to an open rival: probe, both eyes
// shut -> both kept (Wiesel and Hubel 1965). With a squint the eyes see
// different scenes at different moments and the cell must keep only one, either.
// Hebb keeps everything; STDP lets one of two aligned eyes win and keeps both
// eyes under a squint; Hebb with scaling passes.

const EYES7 = ['left', 'right'];
const T7 = { left: 100, right: 500 };
const S7 = 3;   // the young cell's synapses from each eye

function start47() {
  return {
    nodes: [
      { id: 'left', type: 'input', x: 90, y: 90, fixed: true, port: 'left', label: 'left eye' },
      { id: 'right', type: 'input', x: 90, y: 290, fixed: true, port: 'right', label: 'right eye' },
      { id: 'cell', type: 'pyr', x: 520, y: 190, fixed: true, port: 'cell', label: 'cell' },
    ],
    edges: EYES7.map((e) => E(e[0], e, 'cell', 'ampa', 'none', S7)),
  };
}

function scene7(rnd, t0) {
  const t = [];
  for (let x = t0; ;) { x += -Math.log(1 - rnd()) * 1000 / 80; if (x > t0 + 100) break; t.push(x); }
  return t;
}

/** cond per eye: 'open' | 'shut' | 'squint' (open, but seeing its own scenes at its own moments). */
function train47(cond, seed) {
  const rnd = lcg(seed);
  const phases = [];
  for (let k = 0; k < 30; k++) {
    const shared = scene7(rnd, 50), own = { left: scene7(rnd, 50), right: scene7(rnd, 175) };
    const inputs = {};
    for (const e of EYES7) {
      inputs[e] = [{ kind: 'poisson', hz: 5 }];
      if (cond[e] === 'open') inputs[e].push({ kind: 'spikes', times: shared });
      if (cond[e] === 'squint') inputs[e].push({ kind: 'spikes', times: own[e] });
    }
    phases.push({ duration: 300, inputs });
  }
  return phases;
}

const stim47 = (cond, seed) => ({
  duration: 800,
  train: train47(cond, seed),
  inputs: Object.fromEntries(EYES7.map((e) => [e, { kind: 'regular', hz: 50, start: T7[e], end: T7[e] + 100 }])),
});

const read47 = (r, { m, ports, build }) => {
  const n = Object.fromEntries(EYES7.map((e) => [e, cnt(m, r, ports.cell, T7[e], T7[e] + 130)]));
  const s = Object.fromEntries(EYES7.map((e) => [e, syn(r, build, ports[e], ports.cell)]));
  return { n, s, wr: EYES7.map((e) => wRead(`${e} eye synapse`, s[e])) };
};

function check47(cond) {
  const shut = EYES7.filter((e) => cond[e] === 'shut');
  const squint = EYES7.every((e) => cond[e] === 'squint');
  return (r, ctx) => {
    const { n, s, wr } = read47(r, ctx);
    const fires = (k) => k >= 2;
    const want = Object.fromEntries(EYES7.map((e) => [e, shut.length === 1 ? cond[e] !== 'shut' : true]));
    const nFire = EYES7.filter((e) => fires(n[e])).length;
    const okEye = (e) => (squint ? nFire === 1 : fires(n[e]) === want[e]);
    const readouts = [...EYES7.map((e) => ({ label: `${e} eye alone`, value: fmtSp(n[e]), ok: okEye(e) })), ...wr];
    let fail = null;
    const rules = [...new Set(EYES7.flatMap((e) => s[e].rules))];
    const only = (x) => rules.length === 1 && rules[0] === x;
    const kept = !squint && EYES7.find((e) => !want[e] && fires(n[e]));
    const lost = !squint && EYES7.find((e) => want[e] && !fires(n[e]));
    if (squint && nFire !== 1) {
      fail = nFire === 2
        ? { id: 'binocular', text: 'The eyes never saw the same thing at the same moment, yet the cell still answers both. ' + (EYES7.every((e) => s[e].grew)
          ? 'Each eye fired the cell on its own, so each eye\'s synapse grew from its own scenes, and nothing set one eye against the other.'
          : EYES7.every((e) => !s[e].grew && !s[e].shrank) ? 'Neither synapse changed.' : 'Neither eye lost enough ground to the other.') }
        : { id: 'lost', text: `With a squint the cell should keep one eye, but it has dropped both: its synapses ended at ${EYES7.map((e) => f1(s[e].w)).join(' and ')}.` };
    } else if (kept) {
      const k = s[kept];
      fail = { id: 'kept', text: `The ${kept} eye was shut all through training, yet it still drives the cell. ` + (k.grew
        ? (only('stdp') ? 'Its random spikes fell just before the cell\'s spikes about as often as just after, and its synapse even grew.'
          : 'Its synapse grew from chance coincidences whenever the open eye fired the cell, and nothing in this build ever made it weaker.')
        : k.shrank ? `Its synapse shrank, from ${f1(k.w0)} to ${f1(k.w)}, but not by enough.`
          : only('stdp') ? 'Its random spikes fell just before the cell\'s spikes about as often as just after, so its synapse barely moved.'
            : 'Its synapse is as strong as on the day it was made: idling never weakened it.') };
    } else if (lost) {
      const k = s[lost];
      fail = !k.n ? { id: 'no-path', text: `The cell has no synapse from the ${lost} eye.` }
        : !k.shrank ? { id: 'too-weak', text: `The cell does not answer the ${lost} eye, though its synapse ended at ${f1(k.w)}: the other synapses onto the cell hold it back.` }
          : shut.length === 0 && EYES7.every((e) => cond[e] === 'open')
            ? { id: 'lost', text: `Both eyes saw the same scenes at the same moments, yet the cell has dropped the ${lost} eye: its synapse shrank to ${f1(k.w)}. The two eyes competed, and one won a contest neither should have.` }
            : shut.length === 2
              ? { id: 'lost', text: `With both eyes shut neither eye had a rival, yet the ${lost} eye's synapse shrank to ${f1(k.w)} and the cell has dropped it.` }
              : { id: 'lost', text: `The ${lost} eye saw every scene, yet its synapse shrank to ${f1(k.w)} and the cell has dropped it.` };
    }
    return { pass: !fail, readouts, fail };
  };
}

const scope47 = { show: ['left', 'right', 'cell'], mode: 'raster', window: [50, 700] };
const ref47 = (rule) => { const b = start47(); for (const e of b.edges) e.rule = rule; return b; };

const level47 = {
  id: '4-7',
  title: 'One eye shut',
  engine: 'spiking',
  client: 'Visual cortex, layer 4',
  job: 'A young cell already answers both eyes (2 spikes or more to either alone). Some weeks one eye is kept shut (a shut eye still fires now and then, at random); afterwards the cell should answer only the eye that saw. If both eyes saw the same scenes, or neither saw at all, it should still answer both. Some weeks the eyes squint: both see, but never the same thing at the same moment; afterwards the cell should answer one eye only, either one.',
  palette: { ...PALETTE_BASE, cells: ['pyr', 'pv'], receptors: ['ampa', 'gabaa'], rules: taught(6), max: { cells: 3, edges: 8 } },
  rules: ['inputs-excite', 'weights'],
  start: start47(),
  tests: [
    { name: 'left eye shut', stimulus: stim47({ left: 'shut', right: 'open' }, 71), check: check47({ left: 'shut', right: 'open' }), scope: scope47 },
    { name: 'right eye shut', stimulus: stim47({ left: 'open', right: 'shut' }, 72), check: check47({ left: 'open', right: 'shut' }), scope: scope47 },
    { name: 'both eyes open', stimulus: stim47({ left: 'open', right: 'open' }, 73), check: check47({ left: 'open', right: 'open' }), scope: scope47 },
    { name: 'a squint', stimulus: stim47({ left: 'squint', right: 'squint' }, 74), check: check47({ left: 'squint', right: 'squint' }), scope: scope47 },
    { name: 'both eyes shut', stimulus: stim47({ left: 'shut', right: 'shut' }, 75), check: check47({ left: 'shut', right: 'shut' }), scope: scope47 },
  ],
  view: null,
  hints: [
    'A shut eye still fires a little, at random. Its synapse sees that idle firing and the cell\'s spikes, which the open eye causes. The shut eye should lose ground only when there is a rival that fires the cell, and two eyes that take turns are rivals too.',
    'If the cell fires too much, scaling turns every synapse down; Hebb then props up only the ones that helped fire it.',
  ],
  reveal: {
    title: 'How the visual cortex does it: competition between the eyes',
    text: 'Wiesel and Hubel sewed one eyelid of young kittens shut. Months later almost every cell in visual cortex answered only the open eye, though the shut eye\'s own pathway still worked. Shut both eyes and many cells still answered both: the eyes compete, and an active rival makes the shut eye lose far more ground. In 1965 Hubel and Wiesel gave kittens a squint instead: both eyes saw, but never the same thing at the same place, and most cells came to answer one eye only. It works only in a critical period early in life; in adult cats shutting an eye does little. A child\'s lazy eye is treated by patching the good one, early, for the same reason. The game simplifies: in real cortex weak activation can depress the shut eye\'s synapses, as BCM-type rules predict, and the later rise of the open eye\'s responses may involve both scaling and potentiation.',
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
      card: { q: 'Why does binocular deprivation do less harm to cortical responses than monocular deprivation?', a: 'The eyes compete: an active rival makes a deprived eye lose more ground' } },
    { id: '4-7-c',
      text: 'With a squint both eyes see, but cells come to answer {0}, because the eyes\' inputs no longer fire {1}.',
      blanks: [{ answer: 'one eye only', options: ['one eye only', 'both eyes', 'neither eye'] }, { answer: 'together', options: ['together', 'at all', 'apart'] }],
      card: { q: 'What does an artificial squint (strabismus) do to binocular cells (Hubel and Wiesel 1965)?', a: 'Most become monocular: the eyes are active but uncorrelated, so they compete' } },
    { id: '4-7-d', told: true,
      text: 'Ocular dominance can be changed easily only during a {0}.',
      blanks: [{ answer: 'critical period', options: ['critical period', 'night\'s sleep', 'single spike'] }],
      card: { q: 'When can ocular dominance be shifted easily?', a: 'In a critical period early in life (first months in cats; years in humans)' } },
  ],
  experiment: {
    id: '4-7-x',
    question: 'In the brain\'s version, the eyes\' synapses follow plain Hebb, with no scaling. After the left eye is shut, the left eye…',
    options: ['loses the cell', 'still drives the cell'], answer: 1,
    build: ref47('hebb'),
    test: 0,
    readout: (r, ctx) => { const { n, wr } = read47(r, ctx); return [{ label: 'left eye alone', value: fmtSp(n.left) }, ...wr]; },
    after: 'Under plain Hebb the shut eye\'s idle spikes sometimes coincide with the cell\'s, so its synapse can only grow. Losing needs something that takes ground away, here scaling, which turns all synapses down while the open eye keeps the cell busy.',
    card: { q: 'Why can plain Hebbian learning not explain the loss of a shut eye?', a: 'It never weakens a synapse; the shut eye\'s idle spikes can only strengthen it' },
    label: 'plain Hebb' },
  reference: ref47('hebbscale'),
  wrong: [
    { name: 'Hebb', build: ref47('hebb'), failId: 'kept' },
    { name: 'STDP', build: ref47('stdp'), failId: 'binocular' },
    { name: 'no rule', build: ref47('none'), failId: 'kept' },
  ],
};

// ---------------------------------------------------------------------------

export default {
  chapter: {
    n: 4,
    title: 'Learning',
    intro: 'Nothing can reach into a brain and set a synapse. Each one changes by its own local rule, from what it can sense, and the circuit has to organise itself.',
    rule: 'No one sets the weights. A synapse can change only from what it can sense: its presynaptic activity, its postsynaptic activity, and broadcast chemicals. No error is delivered unless a real pathway carries it. Every new synapse starts at the same strength; you choose rules and route signals, and experience does the rest. Learning levels are tested with two different experiences on the same build, so nothing hard-wired can pass.',
  },
  levels: [level41, level42, level43, level44, level45, level46, level47],
};
