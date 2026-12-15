// Chapter 2 levels: one synapse. See docs/INTERFACES.md §5.
//
// The chapter's idea: the sender chooses the chemical, the receptor decides what it
// does and how fast. Each level is a discrimination across two or three stimulus
// protocols, so the receptor that "sounds right" is not enough on its own.
//
// 2-1 "Two readers" (AMPA against NMDA). One line, two fixed bare cells (a pyramidal
// cell's slow adaptation spoils later pairs).
// Tuned numbers (seed 1; spikes 250 ms apart, pairs 10 and 40 ms apart):
//   copy AMPA 3                         one spike per input, 2-3 ms after it       pass
//   pairs AMPA 2 + NMDA 3 (reference)   silent to lone spikes; fires to pairs
//                                       10 to 90 ms apart (not 120)                pass
//   pairs AMPA 3                        fires to every spike                       'too-eager'
//   pairs AMPA 2                        fires to the 10 ms pairs only (not 20)     'forgets'
//   pairs AMPA 2 + NMDA 2               fires to pairs up to 45 ms apart, 2 of 3 at 50  pass (thin)
//   pairs AMPA 2 + NMDA 1               10 ms pairs only (not 30)                  'forgets'
// Per-cell sweep (every AMPA 0-3 x NMDA 0-3 onto one cell): the pair reader passes only
// with AMPA 2 + NMDA 2 or 3; the copier with AMPA 3 plus any NMDA.
//   pairs NMDA 3 alone, AMPA 1 + NMDA 3 never fires (NMDA 3 alone ~3.5 mV)          'silent'
// NMDA in this engine is too weak to make a robust two-line AND gate (peaks sit 1-3 mV
// from threshold), so the Mg block appears here as "needs the cell already lifted":
// the pair's first spike lifts the cell through AMPA and the slow NMDA current carries
// it to the second. The experiment (NMDA only) shows the silent synapse.

const edge = (id, from, to, receptor, strength = 2, extra = {}) =>
  ({ id, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });

const verdict = (readouts, fail) => ({ pass: !fail, readouts, fail });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hasEdge = (build, to, receptor) => build.edges.some((e) => e.to === to && e.receptor === receptor);

// ---------------------------------------------------------------------------
// 2-1 Two readers

const readersStart = {
  nodes: [
    { id: 'in', type: 'input', x: 150, y: 180, fixed: true, port: 'in', label: 'line' },
    { id: 'copy', type: 'bare', x: 500, y: 90, fixed: true, port: 'copy', sealed: 'out', label: 'copier' },
    { id: 'pairs', type: 'bare', x: 500, y: 270, fixed: true, port: 'pairs', sealed: 'out', label: 'pair reader' },
  ],
  edges: [],
};

// groups: arrays of input times; a lone spike is [t], a pair is [t1, t2].
function checkReaders(groups) {
  const times = groups.flat();
  return (r, { m, ports, build }) => {
    const c = ports.copy, p = ports.pairs;
    // copier: one spike within 6 ms of every input spike, nothing else
    const hit = times.filter((t) => m.count(r, c, t, t + 6) > 0).length;
    const nc = m.count(r, c);
    // pair reader: nothing before a group's last spike; at least one spike within 30 ms after it
    const pairs = groups.filter((g) => g.length > 1);
    const early = groups.reduce((s, g) => s + m.count(r, p, g[0], g.at(-1) + 1), 0);
    const answered = pairs.filter((g) => m.count(r, p, g.at(-1) + 1, g.at(-1) + 30) > 0).length;
    const np = m.count(r, p);
    const stray = np - groups.reduce((s, g) => s + m.count(r, p, g[0], g.at(-1) + 30), 0);
    const lone = groups.length - pairs.length;
    const loneFired = groups.filter((g) => g.length === 1 && m.count(r, p, g[0], g[0] + 30) > 0).length;
    const readouts = [
      { label: 'copier', value: `${nc} out for ${times.length} in`, ok: hit === times.length && nc === times.length },
    ];
    if (pairs.length) readouts.push({ label: 'pairs answered', value: `${answered} of ${pairs.length}`, ok: answered === pairs.length && !early });
    if (lone) readouts.push({ label: 'pair reader', value: loneFired ? `fired to ${loneFired} of ${lone}` : 'quiet', ok: !loneFired });
    let fail = null;
    if (!nc) fail = { id: 'copy-weak', text: 'The copier never fires. One input spike has to carry it all the way to threshold.' };
    else if (hit < times.length) fail = { id: 'copy-weak', text: `The copier answers only ${hit} of the ${times.length} spikes. Right idea, too weak.` };
    else if (nc > times.length) fail = { id: 'copy-extra', text: 'The copier fires extra spikes after the inputs. Something keeps pushing it long after each spike has gone.' };
    else if (loneFired || early || stray > 0) fail = { id: 'too-eager', text: 'The pair reader fires to a single spike. It should wait for the second.' };
    else if (pairs.length && !np && pairs[0][1] - pairs[0][0] <= 10) fail = { id: 'silent', text: 'The pair reader never fires, even to two spikes close together. Whatever reaches it barely moves it.' };
    else if (answered < pairs.length) {
      const slow = hasEdge(build, p, 'nmda');
      fail = { id: 'forgets', text: `The pair reader has forgotten the first spike by the time the second arrives ${pairs[0][1] - pairs[0][0]} ms later.${slow ? ' Right idea, too weak.' : ' It needs something that lasts longer.'}` };
    }
    return verdict(readouts, fail);
  };
}

const readersTest = (name, groups, duration) => ({
  name,
  stimulus: { duration, inputs: { in: { kind: 'spikes', times: groups.flat() } } },
  check: checkReaders(groups),
  scope: { show: ['in', 'copy', 'pairs'], mode: 'voltage', window: [0, Math.min(duration, 250)] },
});

const readersBuild = (pairEdges, copy = 3) => ({
  nodes: readersStart.nodes,
  edges: [
    ...(copy ? [edge('c-ampa', 'in', 'copy', 'ampa', copy)] : []),
    ...Object.entries(pairEdges).map(([rec, s]) => edge(`p-${rec}`, 'in', 'pairs', rec, s)),
  ],
});

const twoReaders = {
  id: '2-1',
  title: 'Two readers',
  engine: 'spiking',
  client: 'Hippocampus, CA1',
  job: 'Two cells read the same line. The copier should answer every spike at once, one for one. The pair reader should ignore lone spikes and fire once for every two spikes that arrive up to 40 ms apart.',
  palette: { cells: [], receptors: ['ampa', 'nmda'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 0, edges: 4 } },
  rules: [],
  start: readersStart,
  tests: [
    readersTest('lone spikes', [[50], [300], [550], [800]], 900),
    readersTest('pairs 10 ms apart', [[50, 60], [350, 360], [650, 660]], 800),
    readersTest('pairs 40 ms apart', [[50, 90], [400, 440], [750, 790]], 900),
  ],
  view: null,
  hints: [
    'The pair reader has to remember the first spike for 40 ms, but one spike alone must not be enough. Look at how long each receptor\'s current lasts.',
    'AMPA is fast and gone in a few milliseconds; NMDA lasts about 100 ms but barely opens while the cell is near rest (magnesium blocks it). Give the pair reader a modest AMPA synapse to lift it, and a strong NMDA synapse to carry it to the second spike.',
  ],
  reveal: {
    title: 'How it works: AMPA and NMDA',
    text: 'Most excitatory synapses in the brain carry both receptors for glutamate. AMPA opens and closes within a few milliseconds and carries the message; NMDA stays open for about 100 ms, but at rest a magnesium ion plugs its pore, so it passes current only when the cell is already depolarised. Mayer, Westbrook and Guthrie, and Nowak and colleagues, found the magnesium block in 1984; it makes NMDA a detector of "input arrived while this cell was already busy", the trigger for long-term potentiation in CA1. Real cells read pairs with dendrites and calcium as well; here one point-sized cell does it all.',
  },
  unlocks: ['nmda'],
  notebook: [
    { id: '2-1-a',
      text: 'The AMPA current is over within about {0}; the NMDA current lasts about {1}.',
      blanks: [
        { answer: '2-5 ms', options: ['0.1 ms', '2-5 ms', '100 ms', '1 s'] },
        { answer: '100 ms', options: ['2 ms', '10 ms', '100 ms', '10 s'] },
      ],
      card: { q: 'How long do AMPA and NMDA currents last?', a: 'AMPA a few ms; NMDA about 100 ms' } },
    { id: '2-1-b',
      text: 'At rest, NMDA receptors are blocked by {0}, which leaves when the cell is {1}.',
      blanks: [
        { answer: 'magnesium', options: ['magnesium', 'sodium', 'calcium', 'chloride'] },
        { answer: 'depolarised', options: ['depolarised', 'hyperpolarised', 'at rest'] },
      ],
      card: { q: 'What is the magnesium block of NMDA receptors for?', a: 'It makes NMDA pass current only when the cell is already depolarised: a coincidence detector' } },
    { id: '2-1-c',
      text: 'AMPA receptors pass mainly {0} ions; NMDA receptors also let in {1}.',
      blanks: [
        { answer: 'sodium and potassium', options: ['sodium and potassium', 'chloride', 'magnesium'] },
        { answer: 'calcium', options: ['calcium', 'chloride', 'magnesium'] },
      ],
      card: { q: 'Which ions pass through AMPA and NMDA receptors?', a: 'AMPA: Na+ and K+; NMDA: Na+, K+ and Ca2+' } },
  ],
  experiment: {
    id: '2-1-x',
    question: 'In the brain\'s version, the pair reader\'s synapse has NMDA receptors but no AMPA receptors. Two spikes 10 ms apart now…',
    options: ['fire it as before', 'fire it twice', 'barely move it', 'fire it to each spike'], answer: 2,
    build: readersBuild({ nmda: 3 }),
    test: 1,
    readout(r, { m, ports }) {
      const n = m.count(r, ports.pairs);
      return [{ label: 'pair reader', value: n ? `${n} spikes` : `peaks at ${Math.round(m.peakV(r, ports.pairs))} mV` }];
    },
    after: 'With nothing to lift it, the cell stays near rest, magnesium stays in the pore and the NMDA receptors pass almost nothing. Such "silent synapses" are common in young brains; they are switched on by adding AMPA receptors.',
    card: { q: 'What is a silent synapse?', a: 'One with NMDA but no AMPA receptors: it passes almost no current at rest' },
  },
  reference: readersBuild({ ampa: 2, nmda: 3 }),
  wrong: [
    { name: 'pair reader on strong AMPA', build: readersBuild({ ampa: 3 }), failId: 'too-eager' },
    { name: 'pair reader on AMPA only', build: readersBuild({ ampa: 2 }), failId: 'forgets' },
    { name: 'NMDA too weak', build: readersBuild({ ampa: 2, nmda: 1 }), failId: 'forgets' },
    { name: 'NMDA only', build: readersBuild({ nmda: 3 }), failId: 'silent' },
    { name: 'copier too weak', build: readersBuild({ ampa: 2, nmda: 3 }, 2), failId: 'copy-weak' },
  ],
};

// ---------------------------------------------------------------------------
// 2-2 Veto (first meeting with Dale's principle)
//
// Line A drives a pyramidal cell at 40 Hz through a fixed AMPA 3 synapse (one spike per
// A spike). Line B at 100 Hz, for 300 ms and for 50 ms, must silence it, and it must
// fire again within 50 ms of B stopping. The editor refuses B -> cell with a GABA
// receptor (B releases glutamate). Tuned numbers (seed 1; spikes during B; ms from B's
// end to the cell's next spike, 300 ms B / 50 ms B):
//   B -> PV (AMPA 3) -> cell GABA-A 3 or 2 (reference)   0, 27 / 28              pass
//   ... GABA-A 1                                         1 leak / 0, 4 / 28      'leaks'
//   B -> PV with AMPA 1 or 2                             PV never fires          'unmoved'
//   ... GABA-B 3 / GABA-B 1                              0, >300 / 504, 254      'lingers'
//   B -> SOM (AMPA 3 or 2) -> GABA-A                     0, 63-103               'lingers'
//   B -> VIP -> GABA-A 3                                 0, 27 / 28              pass
//   B -> cell AMPA                                       fires more              'excites'

const VETO_A = { kind: 'regular', hz: 40 };
const vetoStart = {
  nodes: [
    { id: 'A', type: 'input', x: 130, y: 90, fixed: true, port: 'A', label: 'line A (drive)' },
    { id: 'B', type: 'input', x: 130, y: 280, fixed: true, port: 'B', label: 'line B (veto)' },
    { id: 'cell', type: 'pyr', x: 580, y: 90, fixed: true, port: 'cell', sealed: 'out', label: 'cell' },
  ],
  edges: [edge('drive', 'A', 'cell', 'ampa', 3, { fixed: true })],
};

function checkVeto(b0, b1) {
  return (r, { m, ports }) => {
    const c = ports.cell;
    const before = m.count(r, c, 100, b0) * 1000 / (b0 - 100);
    const during = m.count(r, c, b0 + 5, b1);
    const duringHz = during * 1000 / (b1 - b0 - 5);
    const next = m.firstSpike(r, c, b1);
    const gap = next == null ? null : Math.round(next - b1);
    const resumed = gap != null && gap <= 50;
    const readouts = [
      { label: 'spikes while B fires', value: `${during}`, ok: during === 0 },
      { label: 'back after B stops', value: gap == null ? 'not yet' : `after ${gap} ms`, ok: resumed },
    ];
    let fail = null;
    if (duringHz > before + 5) fail = { id: 'excites', text: 'B makes the cell fire faster, not slower. B releases glutamate, and glutamate on this cell excites.' };
    else if (during > 0 && duringHz >= before * 0.8) fail = { id: 'unmoved', text: 'The cell fires straight through B as if nothing had happened. Nothing that B drives reaches it, or what does is too weak to matter.' };
    else if (during > 0) fail = { id: 'leaks', text: `The cell is slowed while B fires but still gets ${during} spike${during === 1 ? '' : 's'} through. Right idea, too weak.` };
    else if (!resumed) fail = { id: 'lingers', text: gap == null ? 'The cell is silenced and stays silent long after B has stopped. Whatever silences it lingers.' : `The cell stays silent for ${gap} ms after B stops; the client wants it back within 50 ms. Whatever silences it lingers.` };
    return verdict(readouts, fail);
  };
}

const vetoTest = (name, b0, b1, duration) => ({
  name,
  stimulus: { duration, inputs: { A: VETO_A, B: { kind: 'regular', hz: 100, start: b0, end: b1 } } },
  check: checkVeto(b0, b1),
  scope: { show: ['B', 'cell'], mode: 'voltage', window: [b0 - 100, Math.min(duration, b1 + 150)] },
});

// B -> interneuron (AMPA s1) -> cell (receptor, s2)
function vetoBuild(type = 'pv', rec = 'gabaa', s1 = 3, s2 = 3) {
  const b = structuredClone(vetoStart);
  b.nodes.push({ id: 'x', type, x: 360, y: 280 });
  b.edges.push(edge('bx', 'B', 'x', 'ampa', s1), edge('xc', 'x', 'cell', rec, s2));
  return b;
}

const veto = {
  id: '2-2',
  title: 'Veto',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'Line A keeps this cell firing. Line B comes from another area and should be able to shut it up: silent for as long as B fires, and firing again within 50 ms of B stopping.',
  palette: {
    cells: ['pyr', 'pv', 'som'],
    receptors: ['ampa', 'nmda', 'gabaa', 'gabab'],
    channels: [], stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 2, edges: 6 },
  },
  rules: [],
  start: vetoStart,
  tests: [vetoTest('B for 300 ms', 300, 600, 800), vetoTest('B for 50 ms', 300, 350, 550)],
  view: null,
  hints: [
    'Line B releases glutamate at every synapse it makes, so it cannot inhibit anything directly. Is there a cell that could do it for B?',
    'Dale\'s principle: one cell, one transmitter. Let B excite a fast inhibitory interneuron strongly enough to fire it, and let that cell inhibit yours through a receptor whose effect is brief.',
  ],
  reveal: {
    title: 'How it works: an interneuron does the inhibiting',
    text: 'Pathways between brain areas are nearly all glutamatergic, so when one area silences another it does so by exciting local GABA-releasing interneurons, often fast PV basket cells. The rule behind this is Dale\'s principle: Henry Dale argued in 1935 that a neuron uses the same transmitter at all of its terminals, and John Eccles gave it the name in 1954. GABA-A receptors open chloride channels for about 10 ms, so the silence ends almost as soon as B does. Real cells can co-release a second transmitter, and real feedforward inhibition usually hits the same cells the pathway excites; the game keeps the two apart.',
  },
  unlocks: ['pv'],
  notebook: [
    { id: '2-2-a',
      text: 'Dale\'s principle: a neuron releases {0} transmitter at all of its synapses.',
      blanks: [{ answer: 'the same', options: ['the same', 'a different', 'a random'] }],
      card: { q: 'What is Dale\'s principle?', a: 'A neuron releases the same transmitter(s) at all of its synapses' } },
    { id: '2-2-b',
      text: 'To silence a cell, a glutamate pathway excites a local {0} that releases {1}.',
      blanks: [
        { answer: 'interneuron', options: ['interneuron', 'pyramidal cell', 'glial cell'] },
        { answer: 'GABA', options: ['GABA', 'glutamate', 'acetylcholine'] },
      ],
      card: { q: 'How can an excitatory pathway inhibit a cell?', a: 'By exciting a local inhibitory (GABA) interneuron' } },
    { id: '2-2-c',
      text: 'GABA-A receptors pass {0} ions, and their current lasts about {1}.',
      blanks: [
        { answer: 'chloride', options: ['chloride', 'sodium', 'calcium', 'potassium'] },
        { answer: '10 ms', options: ['1 ms', '10 ms', '200 ms', '10 s'] },
      ],
      card: { q: 'Which ion does the GABA-A receptor pass, and how long does its current last?', a: 'Chloride; about 10 ms' } },
  ],
  experiment: {
    id: '2-2-x',
    question: 'In the brain\'s version, line A is cut, so the cell sits at rest (−65 mV) when B starts. While B fires, the cell\'s voltage…',
    options: ['plunges far below rest', 'dips only a few millivolts', 'rises towards threshold'], answer: 1,
    build: { nodes: vetoBuild().nodes, edges: vetoBuild().edges.filter((e) => e.id !== 'drive') },
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'lowest voltage while B fires', value: `${Math.round(m.minV(r, ports.cell, 300, 600))} mV (rest −65 mV)` }];
    },
    after: 'GABA-A opens chloride channels, and chloride\'s reversal potential (about −70 mV) sits close to rest, so at rest little current flows. The open channels still clamp the cell near −70 mV and short out any excitation that arrives: shunting inhibition.',
    card: { q: 'Why does GABA-A inhibition barely move a cell at rest?', a: 'Its chloride current reverses near rest (about −70 mV); it works by shunting' },
  },
  reference: vetoBuild('pv', 'gabaa', 3, 3),
  wrong: [
    { name: 'B excites the cell', build: { nodes: vetoStart.nodes, edges: [...vetoStart.edges, edge('bc', 'B', 'cell', 'ampa', 3)] }, failId: 'excites' },
    { name: 'interneuron not fired', build: vetoBuild('pv', 'gabaa', 2, 3), failId: 'unmoved' },
    { name: 'inhibition too weak', build: vetoBuild('pv', 'gabaa', 3, 1), failId: 'leaks' },
    { name: 'GABA-B', build: vetoBuild('pv', 'gabab', 3, 3), failId: 'lingers' },
    { name: 'SOM instead of PV', build: vetoBuild('som', 'gabaa', 3, 3), failId: 'lingers' },
  ],
};

// ---------------------------------------------------------------------------
// 2-3 Warming up (short-term depression and facilitation)
//
// One line, two fixed bare cells. Protocols: lone spikes 500 ms apart; a 10 Hz train;
// a 50 Hz train, 670 ms of quiet, a second 50 Hz train (10 spikes each). Tuned numbers
// (seed 1; which input spikes, counted from 0, each cell answers):
//   onset AMPA 3 dep (reference)     lone all; 10 Hz 0,1; 50 Hz 0,1 | 10          pass
//   onset AMPA 3 dep + any NMDA dep  much the same                               pass
//   onset AMPA 3, no STP             every spike                                 'onset-steady'
//   onset AMPA 2 dep                 never                                       'onset-weak'
//   steady AMPA 2 fac (reference)    lone none; 10 Hz 4-9; 50 Hz 2,4,6,8 | 11,13..19   pass
//   steady AMPA 2 fac + NMDA 1 fac   a little more                               pass
//   steady AMPA 2 fac + NMDA 2 fac   fires again 21-23 ms after a 50 Hz train    'steady-lingers'
//   steady AMPA 2, no STP            silent at 10 Hz; every third spike at 50    'steady-silent'
//   steady AMPA 2 + NMDA 3, no STP   10 Hz 2-9, but at 50 Hz keeps firing 17 and
//                                    44 ms after the train (NMDA persistence)    'steady-lingers'
//   steady AMPA 3 fac                fires to lone spikes (the first spike is half
//                                    strength, still enough)                     'steady-eager'
// Facilitation here needs about 7 Hz or more: at 5 Hz the reference steady cell is silent.

const train = (t0, hz, n) => Array.from({ length: n }, (_, i) => t0 + (i * 1000) / hz);
const WARM_PROTOCOLS = [
  ['lone spikes', [[50], [550], [1050]], 1150],
  ['10 Hz train', [train(50, 10, 10)], 1100],
  ['50 Hz, quiet, 50 Hz', [train(50, 50, 10), train(900, 50, 10)], 1200],
];

const warmStart = {
  nodes: [
    { id: 'in', type: 'input', x: 150, y: 180, fixed: true, port: 'in', label: 'line' },
    { id: 'onset', type: 'bare', x: 500, y: 90, fixed: true, port: 'onset', sealed: 'out', label: 'onset cell' },
    { id: 'steady', type: 'bare', x: 500, y: 270, fixed: true, port: 'steady', sealed: 'out', label: 'steady cell' },
  ],
  edges: [],
};

function checkWarm(groups) {
  return (r, { m, ports, build }) => {
    const o = ports.onset, s = ports.steady;
    const trains = groups.filter((g) => g.length > 1), lone = groups.filter((g) => g.length === 1);
    const half = (g) => g[Math.floor(g.length / 2)];
    // onset: answers each lone spike and each train's first spike; quiet through each train's second half
    const starts = groups.filter((g) => m.count(r, o, g[0], g[0] + 6) > 0).length;
    const onLate = trains.reduce((n, g) => n + m.count(r, o, half(g), g.at(-1) + 10), 0);
    // steady: quiet for lone spikes and the first spike of a train; at least 3 spikes from
    // each train's third spike on; nothing more than 10 ms after a train ends
    const stLone = lone.reduce((n, g) => n + m.count(r, s, g[0], g[0] + 100), 0);
    const stFirst = trains.reduce((n, g) => n + m.count(r, s, g[0], g[1]), 0);
    const carried = trains.filter((g) => m.count(r, s, g[2], g.at(-1) + 10) >= 3).length;
    const stAfter = trains.reduce((n, g) => n + m.count(r, s, g.at(-1) + 10, g.at(-1) + 300), 0);
    const readouts = [{ label: 'onset: starts', value: `${starts} of ${groups.length}`, ok: starts === groups.length }];
    if (trains.length) {
      readouts.push(
        { label: 'onset: late spikes', value: `${onLate}`, ok: !onLate },
        { label: 'steady: kept going', value: `in ${carried} of ${plural(trains.length, 'train')}`, ok: carried === trains.length },
        { label: 'steady: out of turn', value: stFirst ? 'at the start' : stAfter ? 'after the end' : 'never', ok: !stFirst && !stAfter },
      );
    } else readouts.push({ label: 'steady cell', value: stLone ? `fired ${plural(stLone, 'time')}` : 'quiet', ok: !stLone });
    const dep = (id) => build.edges.some((e) => e.to === id && e.stp && e.stp !== 'none');
    let fail = null;
    if (starts < groups.length) fail = { id: 'onset-weak', text: `The onset cell misses ${groups.length - starts === 1 ? 'a start' : 'starts'} it should answer.${dep(o) ? ' Right idea, too weak.' : ' One spike after a quiet spell should be enough to fire it.'}` };
    else if (onLate) fail = { id: 'onset-steady', text: 'The onset cell keeps firing all the way through the train. It should answer the start and then tire.' };
    else if (stLone || stFirst) fail = { id: 'steady-eager', text: 'The steady cell fires to a single spike. It should wait until a train has been going for a while.' };
    else if (stAfter) fail = { id: 'steady-lingers', text: 'The steady cell keeps firing after the train has ended. Something in its synapse lasts too long.' };
    else if (carried < trains.length) fail = { id: 'steady-silent', text: `The steady cell stays quiet through ${trains.length > 1 ? 'a' : 'the'} train. Each spike needs to count for more than the one before.${dep(s) ? ' Right idea, too weak.' : ''}` };
    return verdict(readouts, fail);
  };
}

const warmTest = ([name, groups, duration]) => ({
  name,
  stimulus: { duration, inputs: { in: { kind: 'spikes', times: groups.flat() } } },
  check: checkWarm(groups),
  scope: { show: ['in', 'onset', 'steady'], mode: groups.length > 1 && groups[0].length > 1 ? 'raster' : 'voltage', window: [0, groups[0].length > 1 ? 400 : 650] },
});

const warmBuild = (onset = [['ampa', 3, 'dep']], steady = [['ampa', 2, 'fac']]) => ({
  nodes: warmStart.nodes,
  edges: [
    ...onset.map(([rec, s, stp]) => edge(`o-${rec}`, 'in', 'onset', rec, s, { stp })),
    ...steady.map(([rec, s, stp]) => edge(`s-${rec}`, 'in', 'steady', rec, s, { stp })),
  ],
});

const warmingUp = {
  id: '2-3',
  title: 'Warming up',
  engine: 'spiking',
  client: 'Neocortex, layer 5',
  job: 'Two cells read the same line. The onset cell should fire when activity starts after a quiet spell, then fall silent while it carries on. The steady cell should ignore lone spikes and the start of a train, fire through the rest of it, and stop when it stops.',
  palette: { cells: [], receptors: ['ampa', 'nmda'], channels: [], stp: ['dep', 'fac'], rules: [], delays: [], drugs: [], max: { cells: 0, edges: 4 } },
  rules: [],
  start: warmStart,
  tests: WARM_PROTOCOLS.map(warmTest),
  view: null,
  hints: [
    'The two cells need synapses that change while a train goes on: one that gets weaker with use, one that gets stronger. Select a synapse to see what it can do.',
    'A depressing synapse is strongest on the first spike after a rest and runs down in a train; a facilitating one starts weak and builds up. The onset cell needs a strong depressing synapse, the steady cell a modest facilitating one.',
  ],
  reveal: {
    title: 'How it works: short-term plasticity',
    text: 'A synapse\'s strength changes from spike to spike. At a depressing synapse each spike uses up some of the vesicles ready for release, and they take about half a second to be replaced; at a facilitating synapse release starts unlikely and calcium left over from each spike makes the next more likely. In 1998 Markram, Wang and Tsodyks, and Reyes and colleagues, recorded pairs of cells in rat cortex and found that one pyramidal axon can depress onto one cell and facilitate onto another: the target cell decides. Here you pick the kind for each synapse yourself, and each is purely one or the other; real synapses mix both.',
  },
  unlocks: [],
  notebook: [
    { id: '2-3-a',
      text: 'At a depressing synapse, each spike in a fast train has {0} effect than the one before.',
      blanks: [{ answer: 'less', options: ['less', 'more', 'the same'] }],
      card: { q: 'What is short-term depression?', a: 'Each spike in a fast train has less effect than the last; it recovers over about half a second' } },
    { id: '2-3-b',
      text: 'At a facilitating synapse, the first spike after a rest has {0} effect, and the train builds it up.',
      blanks: [{ answer: 'little', options: ['little', 'the most', 'no lasting'] }],
      card: { q: 'What causes short-term facilitation?', a: 'Calcium left in the terminal from earlier spikes makes release more likely' } },
    { id: '2-3-c',
      text: 'A depressing synapse signals best when activity {0}; a facilitating one when activity {1}.',
      blanks: [
        { answer: 'starts or changes', options: ['starts or changes', 'goes on at a high rate', 'stops'] },
        { answer: 'goes on at a high rate', options: ['starts or changes', 'goes on at a high rate', 'stops'] },
      ],
      card: { q: 'What do depressing and facilitating synapses each signal best?', a: 'Depressing: onsets and changes; facilitating: sustained high-rate activity' } },
    { id: '2-3-d',
      text: 'After a train, a depressing synapse recovers its full strength in about {0}.',
      blanks: [{ answer: 'half a second', options: ['a millisecond', 'half a second', 'an hour'] }],
      card: { q: 'How long does short-term depression take to recover?', a: 'About half a second (hundreds of ms)' } },
  ],
  experiment: {
    id: '2-3-x',
    question: 'In the brain\'s version, the onset cell\'s synapse never runs short of vesicles ready for release. In the 50 Hz trains the onset cell now…',
    options: ['still fires only at the start', 'fires to every spike', 'never fires at all'], answer: 1,
    build: warmBuild([['ampa', 3, 'none']]),
    test: 2,
    readout(r, { m, ports }) {
      return [{ label: 'onset cell', value: `${m.count(r, ports.onset)} spikes for 20 inputs` }];
    },
    after: 'Depression is a supply problem. Each spike releases some of the vesicles docked and ready at the terminal, and refilling them takes hundreds of milliseconds; with an endless supply a strong synapse simply copies the train.',
    card: { q: 'What causes short-term depression?', a: 'Running down the vesicles ready for release; they refill over hundreds of ms' },
  },
  reference: warmBuild(),
  wrong: [
    { name: 'onset without depression', build: warmBuild([['ampa', 3, 'none']]), failId: 'onset-steady' },
    { name: 'onset too weak', build: warmBuild([['ampa', 2, 'dep']]), failId: 'onset-weak' },
    { name: 'steady without facilitation', build: warmBuild(undefined, [['ampa', 2, 'none']]), failId: 'steady-silent' },
    { name: 'steady on NMDA, no facilitation', build: warmBuild(undefined, [['ampa', 2, 'none'], ['nmda', 3, 'none']]), failId: 'steady-lingers' },
    { name: 'steady too strong', build: warmBuild(undefined, [['ampa', 3, 'fac']]), failId: 'steady-eager' },
    { name: 'swapped', build: warmBuild([['ampa', 3, 'fac']], [['ampa', 2, 'dep']]), failId: 'onset-steady' },
  ],
};

// ---------------------------------------------------------------------------
// 2-4 Two kinds of pause (GABA-A against GABA-B; ionotropic against metabotropic)
//
// A fixed bare cell with a constant bias of 1.5 fires steadily every 26 ms. Lines S and
// L each deliver one 3-spike burst (5 ms apart) at 300 ms. S must give a pause of 40 to
// 110 ms, L a pause of at least 300 ms. Tuned numbers (seed 1; longest silence after the
// burst, ms; "PV 3" = the line's AMPA strength onto PV, which then fires 4 spikes, or 1 at
// strength 2):
//   PV 3 -> GABA-A 1 / 2 / 3                 60 / 71 / 77       brief
//   PV 2 -> GABA-A 1 / 3                     46 / 62            brief
//   PV 3 -> GABA-B 1 / 2 / 3                 517 / 655 / 794    long
//   PV 2 -> GABA-B 1 / 2 / 3                 241 / 382 / 521    long except strength 1
//   SOM 3 -> GABA-A 1 / 2 / 3                151 / 195 / 218    neither ('too-long' on S,
//                                                               'too-short' on L)
//   one PV with both receptors, fed by both lines: every pause long ('too-long' on S)
// A single spike, rather than a burst, gives a much shorter GABA-B pause (PV 3 -> GABA-B 1:
// 231 ms), in keeping with real GABA-B needing strong release.

const PAUSE_AT = 300;
const pauseStart = {
  nodes: [
    { id: 'S', type: 'input', x: 130, y: 90, fixed: true, port: 'S', label: 'line S' },
    { id: 'L', type: 'input', x: 130, y: 280, fixed: true, port: 'L', label: 'line L' },
    { id: 'cell', type: 'bare', x: 600, y: 180, fixed: true, port: 'cell', sealed: 'out', label: 'busy cell', opts: { bias: 1.5 } },
  ],
  edges: [],
};

// Longest silence of the cell that starts within 60 ms of the burst.
function longestPause(r, m, id, t0, t1) {
  const s = [t0, ...m.spikesOf(r, id, t0, t1), t1];
  let best = 0;
  for (let i = 1; i < s.length; i++) if (s[i - 1] <= t0 + 60) best = Math.max(best, s[i] - s[i - 1]);
  return Math.round(best);
}

function checkPause(kind) {
  return (r, { m, ports }) => {
    const c = ports.cell;
    const steady = m.count(r, c, 100, PAUSE_AT) >= 5;
    const end = r.t.at(-1);
    const gap = longestPause(r, m, c, PAUSE_AT, end);
    const ok = kind === 'S' ? gap >= 40 && gap <= 110 : gap >= 300;
    const readouts = [
      { label: 'before the burst', value: steady ? 'firing steadily' : 'not firing', ok: steady },
      { label: 'pause', value: gap >= end - PAUSE_AT ? 'until the end' : `${gap} ms`, ok },
    ];
    let fail = null;
    if (!steady) fail = { id: 'stalled', text: 'The cell is not firing before the burst arrives, so there is nothing to pause.' };
    else if (gap < 40) fail = { id: 'no-pause', text: `The cell barely notices the burst on line ${kind}; it keeps firing at its usual pace. Either nothing that line ${kind} drives reaches the cell, or it is too weak to stop it.` };
    else if (kind === 'S' && gap > 110) fail = { id: 'too-long', text: `The cell stops for ${gap >= end - PAUSE_AT ? 'the rest of the run' : `${gap} ms`} after the burst on line S. This pause should be brief, over within about a tenth of a second.` };
    else if (kind === 'L' && gap < 300) fail = { id: 'too-short', text: `The cell stops for ${gap} ms after the burst on line L and then carries on. This pause should last at least 300 ms. Something slower is needed.` };
    return verdict(readouts, fail);
  };
}

const pauseTest = (kind) => ({
  name: `burst on line ${kind}`,
  stimulus: { duration: 1100, inputs: { [kind]: { kind: 'spikes', times: [PAUSE_AT, PAUSE_AT + 5, PAUSE_AT + 10] } } },
  check: checkPause(kind),
  scope: { show: [kind, 'cell'], mode: 'voltage', window: [150, 1100] },
});

// line -> interneuron (AMPA s1) -> cell (receptor, s2), one chain per line
function pauseBuild(sChain = ['pv', 'gabaa', 3, 3], lChain = ['pv', 'gabab', 3, 3]) {
  const b = structuredClone(pauseStart);
  for (const [line, [type, rec, s1, s2], y] of [['S', sChain, 90], ['L', lChain, 280]]) {
    const x = `${line.toLowerCase()}x`;
    b.nodes.push({ id: x, type, x: 370, y });
    b.edges.push(edge(`${line}-${x}`, line, x, 'ampa', s1), edge(`${x}-cell`, x, 'cell', rec, s2));
  }
  return b;
}
const sharedBuild = () => {
  const b = structuredClone(pauseStart);
  b.nodes.push({ id: 'x', type: 'pv', x: 370, y: 180 });
  b.edges.push(edge('S-x', 'S', 'x', 'ampa', 3), edge('L-x', 'L', 'x', 'ampa', 3), edge('x-a', 'x', 'cell', 'gabaa', 3), edge('x-b', 'x', 'cell', 'gabab', 3));
  return b;
};

const twoPauses = {
  id: '2-4',
  title: 'Two kinds of pause',
  engine: 'spiking',
  client: 'Hippocampus, CA3',
  job: 'This cell fires all the time. A burst on line S should make it pause briefly, for no more than about a tenth of a second. A burst on line L should stop it for at least 300 ms.',
  palette: {
    cells: ['pv', 'som'],
    receptors: ['ampa', 'nmda', 'gabaa', 'gabab'],
    channels: [], stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 3, edges: 8 },
  },
  rules: [],
  start: pauseStart,
  tests: [pauseTest('S'), pauseTest('L')],
  view: null,
  hints: [
    'Both lines release glutamate, so each needs an inhibitory cell to act for it. The two pauses differ in how long the inhibition lasts.',
    'GABA-A lasts about 10 ms; GABA-B, which works through a G protein, lasts hundreds. Give each line its own interneuron, and give the two interneurons different receptors on the cell.',
  ],
  reveal: {
    title: 'How it works: fast and slow inhibition',
    text: 'GABA-A receptors are ionotropic: the receptor is itself a chloride channel, so it opens within a millisecond and closes within tens. GABA-B receptors are metabotropic: GABA binding sets off a G protein, which opens potassium channels (GIRK) and pulls the cell towards −90 mV for a few hundred ms. Norman Bowery found GABA-B in 1980 as GABA receptors that baclofen could activate and bicuculline could not block. Real GABA-B receptors sit beside the synapse and need strong or repeated release to be reached, and the slow cells that rely on them, such as neurogliaform cells, are their own types; here any interneuron can use either receptor.',
  },
  unlocks: ['gabab'],
  notebook: [
    { id: '2-4-a',
      text: 'Inhibition through GABA-A receptors lasts about {0}; through GABA-B receptors it lasts {1}.',
      blanks: [
        { answer: '10-20 ms', options: ['1 ms', '10-20 ms', 'hundreds of ms', 'minutes'] },
        { answer: 'hundreds of ms', options: ['1 ms', '10-20 ms', 'hundreds of ms', 'minutes'] },
      ],
      card: { q: 'How long do GABA-A and GABA-B inhibition last?', a: 'GABA-A about 10-20 ms; GABA-B hundreds of ms' } },
    { id: '2-4-b',
      text: 'GABA-B receptors open {0} channels, which pull the cell down towards about {1}.',
      blanks: [
        { answer: 'potassium', options: ['potassium', 'chloride', 'sodium', 'calcium'] },
        { answer: '−90 mV', options: ['−90 mV', '−65 mV', '0 mV'] },
      ],
      card: { q: 'Which ion carries GABA-B inhibition?', a: 'Potassium (through GIRK channels), reversing near −90 mV' } },
    { id: '2-4-c',
      text: 'GABA-A is {0}: the receptor is itself the channel. GABA-B is {1}: it acts through a G protein.',
      blanks: [
        { answer: 'ionotropic', options: ['ionotropic', 'metabotropic'] },
        { answer: 'metabotropic', options: ['ionotropic', 'metabotropic'] },
      ],
      card: { q: 'Ionotropic against metabotropic receptors?', a: 'Ionotropic: the receptor is a channel, fast (ms). Metabotropic: acts through G proteins, slow (100s of ms or more)' } },
  ],
  experiment: {
    id: '2-4-x',
    question: 'In the brain\'s version, the synapse from line S\'s interneuron carries GABA-B receptors as well as GABA-A. After a burst on line S, the cell…',
    options: ['still pauses briefly', 'pauses for a long time', 'does not pause at all'], answer: 1,
    build: (() => {
      const b = pauseBuild();
      b.edges.push(edge('sx-cell-b', 'sx', 'cell', 'gabab', 3));
      return b;
    })(),
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'pause', value: `${longestPause(r, m, ports.cell, PAUSE_AT, r.t.at(-1))} ms` }];
    },
    after: 'The fast GABA-A part is over within tens of milliseconds, but the slow GABA-B part keeps the cell down for hundreds. Strong stimulation of inhibitory fibres in the hippocampus gives just this: a fast inhibitory potential followed by a slow one.',
    card: { q: 'What follows strong stimulation of inhibitory fibres onto a hippocampal pyramidal cell?', a: 'A fast IPSP (GABA-A) then a slow IPSP (GABA-B)' },
  },
  reference: pauseBuild(),
  wrong: [
    { name: 'GABA-A on both', build: pauseBuild(undefined, ['pv', 'gabaa', 3, 3]), failId: 'too-short' },
    { name: 'GABA-B on both', build: pauseBuild(['pv', 'gabab', 3, 3]), failId: 'too-long' },
    { name: 'one interneuron with both receptors', build: sharedBuild(), failId: 'too-long' },
    { name: 'SOM with GABA-A for the long pause', build: pauseBuild(undefined, ['som', 'gabaa', 3, 3]), failId: 'too-short' },
    { name: 'S interneuron never fires', build: pauseBuild(['pv', 'gabaa', 1, 3]), failId: 'no-pause' },
  ],
};

// ---------------------------------------------------------------------------
// 2-5 Every terminal (acetylcholine; Dale's principle at the motor neuron's two targets)
//
// A command line drives a motor neuron through a fixed AMPA 3 synapse; the line is sealed,
// so any brake has to come from the motor neuron itself. The motor neuron releases
// acetylcholine, so the editor refuses AMPA from it, to the muscle and to the Renshaw
// cell alike. Tuned numbers (seed 1; motor neuron Hz, 200-1000 ms, under a 300 Hz
// Poisson command; the muscle follows every motor spike at nicotinic 3):
//   no brake                                    130 Hz                       'runaway'
//   PV (nicotinic 3) -> GABA-A 3 (reference)    50 Hz                        pass
//   ... GABA-A 2                                57 Hz                        pass
//   ... GABA-A 1                                84 Hz                        'runaway'
//   PV with nicotinic 2 -> GABA-A 3             82 Hz                        'runaway'
//   PV -> GABA-B 1                              39 Hz                        pass
//   PV -> GABA-B 3                              19 Hz, loses single commands 'misses'
//   SOM -> GABA-A 3                             22 Hz                        'stalled'
// Single commands 150 ms apart each give one motor spike and one twitch with any brake
// except GABA-B 3; two commands 20 ms apart would lose the second (true of real recurrent
// inhibition), so the test spaces them out.

const RATE_MIN = 30, RATE_MAX = 70;
const SINGLES = [50, 200, 350, 500, 650];
const nmjStart = {
  nodes: [
    { id: 'cmd', type: 'input', x: 120, y: 120, fixed: true, port: 'cmd', sealed: 'out', label: 'command' },
    { id: 'mn', type: 'motor', x: 360, y: 120, fixed: true, port: 'mn', label: 'motor neuron' },
    { id: 'mus', type: 'muscle', x: 630, y: 120, fixed: true, port: 'mus', sealed: 'out', label: 'muscle fibre' },
  ],
  edges: [edge('cmd-mn', 'cmd', 'mn', 'ampa', 3, { fixed: true })],
};

// Share of motor spikes followed by a muscle spike within 5 ms.
const followed = (r, m, mn, mus, t0, t1) => {
  const s = m.spikesOf(r, mn, t0, t1);
  return { n: s.length, hit: s.filter((t) => m.count(r, mus, t, t + 5) > 0).length };
};

function checkSingles(r, { m, ports }) {
  const { mn, mus } = ports;
  const answered = SINGLES.filter((t) => m.count(r, mn, t, t + 6) > 0).length;
  const extra = m.count(r, mn) - answered;
  const f = followed(r, m, mn, mus, 0, Infinity);
  const readouts = [
    { label: 'commands answered', value: `${answered} of ${SINGLES.length}`, ok: answered === SINGLES.length && !extra },
    { label: 'twitches', value: `${m.count(r, mus)} for ${f.n} spikes`, ok: f.n > 0 && f.hit === f.n },
  ];
  let fail = null;
  if (f.n && f.hit < f.n) fail = twitchFail(r, m, mus, f);
  else if (answered < SINGLES.length) fail = { id: 'misses', text: `The motor neuron answers only ${answered} of the ${SINGLES.length} commands, though they come 150 ms apart. Its brake is still on from the last one: it lasts too long.` };
  else if (extra) fail = { id: 'extra', text: 'The motor neuron fires extra spikes between commands.' };
  return verdict(readouts, fail);
}

function twitchFail(r, m, mus, f) {
  return m.count(r, mus)
    ? { id: 'no-twitch', text: `The muscle twitches for only ${f.hit} of ${f.n} motor spikes. Right idea, too weak.` }
    : { id: 'no-twitch', text: 'The muscle never twitches. The motor neuron fires, but nothing it releases reaches the muscle, or what reaches it is too weak.' };
}

function checkStrong(r, { m, ports }) {
  const { mn, mus } = ports;
  const hz = Math.round(m.rate(r, mn, 200, 1000));
  const f = followed(r, m, mn, mus, 200, 1000);
  const readouts = [
    { label: 'motor neuron', value: `${hz} Hz`, ok: hz >= RATE_MIN && hz <= RATE_MAX },
    { label: 'twitches', value: `${f.hit} of ${f.n} spikes`, ok: f.n > 0 && f.hit >= 0.95 * f.n },
  ];
  let fail = null;
  if (f.n && f.hit < 0.95 * f.n) fail = twitchFail(r, m, mus, f);
  else if (hz > RATE_MAX) fail = { id: 'runaway', text: `Under a strong command the motor neuron fires at ${hz} Hz, faster than the client wants (no more than ${RATE_MAX}). Nothing holds it back${hz < 100 ? ', or not hard enough' : ''}.` };
  else if (hz < RATE_MIN) fail = { id: 'stalled', text: `Under a strong command the motor neuron manages only ${hz} Hz. The brake is too heavy or lasts too long.` };
  return verdict(readouts, fail);
}

const nmjBuild = ({ type = 'pv', inS = 3, back = 'gabaa', backS = 3, musS = 3 } = {}) => {
  const b = structuredClone(nmjStart);
  b.edges.push(edge('mn-mus', 'mn', 'mus', 'nach', musS));
  if (type) {
    b.nodes.push({ id: 'ren', type, x: 360, y: 290 });
    b.edges.push(edge('mn-ren', 'mn', 'ren', 'nach', inS), edge('ren-mn', 'ren', 'mn', back, backS));
  }
  return b;
};

const everyTerminal = {
  id: '2-5',
  title: 'Every terminal',
  engine: 'spiking',
  client: 'Spinal cord, ventral horn',
  job: 'Connect the motor neuron to its muscle fibre so that every spike makes a twitch. Then keep the motor neuron in check: under a strong command it should fire at 30 to 70 Hz, and each lone command, 150 ms apart, should still get its twitch.',
  palette: {
    cells: ['pv', 'som'],
    receptors: ['ampa', 'nmda', 'nach', 'gabaa', 'gabab'],
    channels: [], stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 2, edges: 6 },
  },
  rules: [],
  start: nmjStart,
  tests: [
    { name: 'single commands', stimulus: { duration: 750, inputs: { cmd: { kind: 'spikes', times: SINGLES } } }, check: checkSingles,
      scope: { show: ['cmd', 'mn', 'mus'], mode: 'voltage', window: [0, 400] } },
    { name: 'strong command', stimulus: { duration: 1000, inputs: { cmd: { kind: 'poisson', hz: 300, start: 0, end: 1000 } } }, check: checkStrong,
      scope: { show: ['mn', 'mus'], mode: 'raster', window: [200, 600] } },
  ],
  view: null,
  hints: [
    'A motor neuron releases acetylcholine at every terminal it has, so every cell it touches needs a receptor for acetylcholine. The command line is sealed: any brake must come from the motor neuron\'s own spikes.',
    'Let the motor neuron excite an inhibitory interneuron through nicotinic receptors, and let that cell inhibit the motor neuron back, briefly. The muscle needs a strong nicotinic synapse.',
  ],
  reveal: {
    title: 'How it works: the Renshaw cell',
    text: 'Motor neuron axons send a branch back into the spinal cord, onto Renshaw cells, which inhibit the same motor neurons and keep them from running away. In 1954 Eccles, Fatt and Koketsu showed that this branch, like the main axon at the muscle, releases acetylcholine onto nicotinic receptors, and they named the rule behind it after Henry Dale. At the muscle, Bernard Katz found that acetylcholine is released in packets of a few thousand molecules, and each spike releases enough of them to fire the fibre every time. Real Renshaw cells release glycine as well as GABA; the game gives them GABA.',
  },
  unlocks: ['nach', 'motor', 'muscle'],
  notebook: [
    { id: '2-5-a',
      text: 'At the neuromuscular junction the motor neuron releases {0}, which opens {1} receptors on the muscle.',
      blanks: [
        { answer: 'acetylcholine', options: ['acetylcholine', 'glutamate', 'GABA', 'dopamine'] },
        { answer: 'nicotinic', options: ['nicotinic', 'AMPA', 'NMDA', 'GABA-A'] },
      ],
      card: { q: 'Transmitter and receptor at the neuromuscular junction?', a: 'Acetylcholine, on nicotinic receptors' } },
    { id: '2-5-b',
      text: 'Each spike in a motor neuron {0} its muscle fibre.',
      blanks: [{ answer: 'fires', options: ['fires', 'sometimes fires', 'only nudges'] }],
      card: { q: 'Why does one motor neuron spike always fire its muscle fibre?', a: 'It releases far more acetylcholine than needed (a large safety factor)' } },
    { id: '2-5-c',
      text: 'A motor neuron\'s branch inside the spinal cord releases {0}, the same as at the muscle.',
      blanks: [{ answer: 'acetylcholine', options: ['acetylcholine', 'glutamate', 'GABA'] }],
      card: { q: 'Which classic case showed Dale\'s principle in the spinal cord?', a: 'Motor neurons release acetylcholine onto Renshaw cells as well as onto muscle (Eccles, 1954)' } },
    { id: '2-5-d',
      text: 'Renshaw cells feed {0} back onto the motor neurons that excite them.',
      blanks: [{ answer: 'inhibition', options: ['inhibition', 'excitation', 'acetylcholine'] }],
      card: { q: 'What do Renshaw cells do?', a: 'Recurrent inhibition: excited by motor neurons, they inhibit them back' } },
  ],
  experiment: {
    id: '2-5-x',
    question: 'In the brain\'s version, a drug that blocks nicotinic receptors reaches the Renshaw cell but not the muscle. Under the strong command, the motor neuron…',
    options: ['fires faster', 'fires slower', 'stops firing'], answer: 0,
    build: (() => { const b = nmjBuild(); b.edges = b.edges.filter((e) => e.id !== 'mn-ren'); return b; })(),
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'motor neuron', value: `${Math.round(m.rate(r, ports.mn, 200, 1000))} Hz` }];
    },
    after: 'With its acetylcholine input blocked, the Renshaw cell falls silent and the brake is off. Eccles, Fatt and Koketsu used nicotinic blockers in just this way to show that the motor neuron\'s branch in the spinal cord releases acetylcholine.',
    card: { q: 'How was acetylcholine shown to excite Renshaw cells?', a: 'Nicotinic blockers stopped their response to motor axon branches (Eccles, Fatt and Koketsu, 1954)' },
  },
  reference: nmjBuild(),
  wrong: [
    { name: 'no brake', build: nmjBuild({ type: null }), failId: 'runaway' },
    { name: 'brake too weak', build: nmjBuild({ backS: 1 }), failId: 'runaway' },
    { name: 'GABA-B brake', build: nmjBuild({ back: 'gabab' }), failId: 'misses' },
    { name: 'SOM brake', build: nmjBuild({ type: 'som' }), failId: 'stalled' },
    { name: 'weak synapse on the muscle', build: nmjBuild({ musS: 1 }), failId: 'no-twitch' },
  ],
};

export default {
  chapter: {
    n: 2,
    title: 'One synapse',
    intro: 'A synapse can be fast or slow, brief or lingering, tiring or warming up. You will wire one, two or three cells and find out which receptor does what.',
    rule: 'A cell releases the same transmitter at all of its synapses, so in this game a cell is excitatory or inhibitory, never both. The sender chooses the chemical; the receptor decides what it does and how fast. (Real cells can co-release a second transmitter; the game gives each cell one.)',
  },
  levels: [twoReaders, veto, warmingUp, twoPauses, everyTerminal],
};
