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
// Failure lines are chosen from the pair reader's build: NMDA with little AMPA is the
// magnesium block ('silent'), AMPA alone forgets, weak NMDA is "too weak".
// NMDA in this engine is too weak to make a robust two-line AND gate (peaks sit 1-3 mV
// from threshold), so the Mg block appears here as "needs the cell already lifted":
// the pair's first spike lifts the cell through AMPA and the slow NMDA current carries
// it to the second. The experiment (NMDA only) shows the silent synapse.

const edge = (id, from, to, receptor, strength = 2, extra = {}) =>
  ({ id, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });

const verdict = (readouts, fail) => ({ pass: !fail, readouts, fail });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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
    // strengths of the line's synapses onto each reader (0 if none)
    const onto = (to, rec) => Math.max(0, ...build.edges.filter((e) => e.to === to && e.receptor === rec).map((e) => e.strength));
    const [pa, pn, ca] = [onto(p, 'ampa'), onto(p, 'nmda'), onto(c, 'ampa')];
    let fail = null;
    if (!nc) fail = { id: 'copy-weak', text: `The copier never fires. One input spike has to carry it all the way to threshold.${ca && ca < 3 ? ' Right idea, too weak.' : ''}` };
    else if (hit < times.length) fail = { id: 'copy-weak', text: `The copier answers only ${hit} of the ${times.length} spikes.${ca && ca < 3 ? ' Right idea, too weak.' : ''}` };
    else if (nc > times.length) fail = { id: 'copy-extra', text: 'The copier fires extra spikes after the inputs. Something keeps pushing it long after each spike has gone.' };
    else if (loneFired || early || stray > 0) fail = { id: 'too-eager', text: 'The pair reader fires to a single spike. It should wait for the second.' };
    else if (answered < pairs.length) {
      const gap = pairs[0][1] - pairs[0][0];
      const what = np ? `answers only ${answered} of ${pairs.length} pairs` : 'never fires, even to two spikes';
      if (pn && pa < 2) fail = { id: 'silent', text: `The pair reader ${what} ${gap} ms apart. ${pa ? 'Each spike barely lifts it' : 'Nothing lifts it'}, so magnesium blocks most of its NMDA current.` };
      else if (!pn && !np && gap <= 10) fail = { id: 'silent', text: 'The pair reader never fires, even to two spikes close together. Whatever reaches it barely moves it.' };
      else if (!pn) fail = { id: 'forgets', text: `The pair reader has forgotten the first spike by the time the second arrives ${gap} ms later. It needs something that lasts longer.` };
      else fail = { id: 'forgets', text: `The pair reader answers ${answered} of ${pairs.length} pairs ${gap} ms apart.${pn < 3 ? ' Right idea, too weak.' : ''}` };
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
    'AMPA is fast and gone in a few milliseconds; NMDA lasts about 100 ms, but near rest magnesium blocks most of its current. Give the pair reader a modest AMPA synapse to lift it, and a strong NMDA synapse to carry it to the second spike.',
  ],
  reveal: {
    title: 'How it works: AMPA and NMDA',
    text: 'Most excitatory synapses in the brain carry both receptors for glutamate. AMPA opens and closes within a few milliseconds and carries the message; NMDA stays open for about 100 ms, but at rest magnesium ions block most of its current, so it passes much only when the cell is already depolarised. Mayer, Westbrook and Guthrie, and Nowak and colleagues, found the magnesium block in 1984; it makes NMDA a detector of "input arrived while this cell was already busy", the trigger for long-term potentiation in CA1. Real cells read pairs with dendrites and calcium as well; here one point-sized cell does it all.',
  },
  unlocks: ['nmda'],
  notebook: [
    { id: '2-1-a',
      text: 'The AMPA current is over within about {0}; the NMDA current lasts about {1}.',
      blanks: [
        { answer: '2 ms', options: ['0.1 ms', '2 ms', '100 ms', '1 s'] },
        { answer: '100 ms', options: ['2 ms', '10 ms', '100 ms', '10 s'] },
      ],
      card: { q: 'How long do AMPA and NMDA currents last?', a: 'AMPA about 2 ms; NMDA about 100 ms' } },
    { id: '2-1-b',
      text: 'At rest, NMDA receptors are blocked by {0}, which leaves when the cell is {1}.',
      blanks: [
        { answer: 'magnesium', options: ['magnesium', 'sodium', 'calcium', 'chloride'] },
        { answer: 'depolarised', options: ['depolarised', 'hyperpolarised', 'at rest'] },
      ],
      card: { q: 'What does the magnesium block of NMDA receptors do?', a: 'At rest it blocks most of their current; depolarisation relieves it, so NMDA detects input that arrives while the cell is already busy' } },
    { id: '2-1-c', told: true,
      text: 'Unlike most AMPA receptors, NMDA receptors let in {0}, the signal that starts long-term potentiation.',
      blanks: [{ answer: 'calcium', options: ['calcium', 'chloride', 'magnesium'] }],
      card: { q: 'What does an open NMDA receptor let in that most AMPA receptors do not?', a: 'Calcium, the trigger for long-term potentiation' } },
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
    after: 'With nothing to lift it, the cell stays near rest, magnesium blocks most of the NMDA current and the synapse passes very little. Such "silent synapses" are common in young brains; they are switched on by adding AMPA receptors.',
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
  return (r, { m, ports, build }) => {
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
    const path = vetoPath(r, m, build, c, b0, b1);
    let fail = null;
    if (duringHz > before + 5) fail = { id: 'excites', text: 'B makes the cell fire faster, not slower. B releases glutamate, and glutamate on this cell excites.' };
    else if (during > 0 && (duringHz >= before * 0.8 || path.fires <= 1)) fail = { id: 'unmoved', text: `The cell fires straight through B as if nothing had happened.${path.why}` };
    else if (during > 0) fail = { id: 'leaks', text: `The cell is slowed while B fires but still gets ${plural(during, 'spike')} through${resumed ? '' : `, and is back only ${gap == null ? 'long' : `${gap} ms`} after B stops`}.${path.why}` };
    else if (!resumed) fail = { id: 'lingers', text: `${gap == null ? 'The cell is silenced and stays silent long after B has stopped.' : `The cell stays silent for ${gap} ms after B stops; the client wants it back within 50 ms.`}${path.lingers}` };
    return verdict(readouts, fail);
  };
}

// What B's inhibition looks like: is there an inhibitory cell between B and the cell, does
// it fire, and is any synapse on the way below full strength?
function vetoPath(r, m, build, c, b0, b1) {
  const fromB = build.edges.filter((e) => e.from === 'B' && e.to !== c);
  const inh = build.edges.filter((e) => e.to === c && fromB.some((f) => f.to === e.from) && ['gabaa', 'gabab'].includes(e.receptor));
  const senders = [...new Set(inh.map((e) => e.from))];
  const fires = senders.length ? Math.max(...senders.map((id) => m.count(r, id, b0, b1))) : 0;
  // how late the interneuron starts, and how long it keeps firing after B stops
  const start = Math.min(Infinity, ...senders.map((id) => (m.firstSpike(r, id, b0) ?? Infinity) - b0));
  const after = Math.max(0, ...senders.map((id) => (m.spikesOf(r, id, b1, b1 + 300).at(-1) ?? b1) - b1));
  const weak = [...inh, ...fromB.filter((e) => inh.some((i) => i.from === e.to))].some((e) => e.strength < 3);
  const tail = weak ? ' Right idea, too weak.' : '';
  const why = !inh.length ? ' Nothing that B drives inhibits it.'
    : fires <= 1 ? ` The interneuron B drives ${fires ? 'fires only once' : 'never fires'}.${tail}`
    : start > 20 ? ` The interneuron B drives takes ${Math.round(start)} ms to start firing.`
    : tail || ' What reaches it is not enough.';
  const somA = inh.some((e) => e.receptor === 'gabaa' && build.nodes.find((n) => n.id === e.from)?.type === 'som');
  const lingers = after > 5 ? ` The interneuron keeps firing for ${Math.round(after)} ms after B stops.`
    : somA && !inh.some((e) => e.receptor === 'gabab') ? ' A SOM cell\'s inhibition lasts about 40 ms, four times a basket cell\'s.'
    : ' Whatever silences it lingers.';
  return { inh: inh.length, fires, why, tail, lingers };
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
    'Dale\'s principle: a cell releases the same transmitter or transmitters at each of its endings. Let B excite a fast inhibitory interneuron strongly enough to fire it, and let that cell inhibit yours through a receptor whose effect is brief.',
  ],
  reveal: {
    title: 'How it works: an interneuron does the inhibiting',
    text: 'Most long-range cortical connections are excitatory, so when one area silences another it does so by exciting local GABA-releasing interneurons, often fast PV basket cells. The rule behind this is Dale\'s principle: Henry Dale argued in 1935 that a neuron uses the same transmitter at all of its terminals, and John Eccles gave it the name in 1954. GABA-A receptors open chloride channels for about 10 ms, so the silence ends almost as soon as B does. Real cells can co-release a second transmitter, and real feedforward inhibition usually hits the same cells the pathway excites; the game keeps the two apart.',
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
    { id: '2-2-c', told: true,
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
// 2-3 Slow but not fast (short-term facilitation, twice; depression as the trap)
//
// One line, two fixed bare cells. Protocols: lone spikes 500 ms apart; a 10 Hz train;
// a 50 Hz train, 670 ms of quiet, a second 50 Hz train (10 spikes each).
// The follower must copy lone spikes and the slow train spike for spike, answer the
// start of each fast train, then fall silent through its second half: a high-cut filter.
// A depressing synapse (the word-match answer) runs down even at 10 Hz and fails; the
// working circuit is a strong plain AMPA synapse plus inhibition from a cell recruited
// through facilitating synapses (a SOM cell, whose inputs facilitate), the
// frequency-dependent disynaptic inhibition of layer 5. A level rule refuses 'fac' onto PV
// (and 'dep' onto SOM): the target decides. Without it PV 'fac' (AMPA 3) -> GABA-A 3 passed.
// The steady cell must ignore lone spikes and the first spike of a train, fire through
// the rest and stop when it stops: a facilitating synapse of modest strength.
// Tuned numbers (seed 1):
//   follower AMPA 3 + SOM (AMPA 2 or 3) -> GABA-A 1-3     copies 10 Hz; quiet late in 50 Hz   pass
//   follower AMPA 3 + SOM (AMPA 1) -> GABA-A              SOM never recruited                 'fol-steady'
//   follower AMPA 3 + PV (no fac) -> GABA-A 3             4 late spikes in 50 Hz             'fol-steady'
//   follower AMPA 3 + SOM -> GABA-B                       silenced in the 10 Hz train too     'fol-held'
//   follower AMPA 3 dep                                   answers 2 of 10 at 10 Hz            'fol-tires'
//   follower AMPA 3 alone                                 copies everything                   'fol-steady'
//   GABA-A from a SOM cell cannot silence a 10 Hz train: it fades between spikes 100 ms apart.
//   steady AMPA 2 fac (reference)     lone none; 10 Hz 4-9; 50 Hz 2,4,6,8 | 11,13..19   pass
//   steady AMPA 2, no STP             silent at 10 Hz                             'steady-silent'
//   steady AMPA 2 + NMDA 3, no STP    keeps firing after the 50 Hz train          'steady-lingers'
//   steady AMPA 3 fac                 fires to lone spikes                        'steady-eager'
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
    { id: 'fol', type: 'bare', x: 560, y: 110, fixed: true, port: 'fol', sealed: 'out', label: 'follower' },
    { id: 'steady', type: 'bare', x: 560, y: 290, fixed: true, port: 'steady', sealed: 'out', label: 'steady cell' },
  ],
  edges: [],
};

const INHIB = ['gabaa', 'gabab'];
const into = (build, id) => build.edges.filter((e) => e.to === id);

// Level rule: the target cell decides how its inputs change from spike to spike, as the
// reveal says. Without it a PV cell with facilitating inputs stands in for the SOM cell.
const targetDecides = Object.assign((level, build) => {
  const type = (id) => build.nodes.find((n) => n.id === id)?.type;
  return build.edges
    .filter((e) => (type(e.to) === 'pv' && e.stp === 'fac') || (type(e.to) === 'som' && e.stp === 'dep'))
    .map((e) => ({ rule: 'target-decides', edge: e.id, text: type(e.to) === 'pv'
      ? 'Inputs onto a PV cell cannot facilitate here: the target cell decides, and a PV cell\'s inputs depress or stay plain.'
      : 'Inputs onto a SOM cell cannot depress here: the target cell decides, and a SOM cell\'s inputs facilitate.' }));
}, { label: 'The target cell decides how its inputs change from spike to spike: onto a PV cell they cannot facilitate, onto a SOM cell they cannot depress.' });

function checkWarm(groups) {
  return (r, { m, ports, build }) => {
    const f = ports.fol, s = ports.steady;
    const trains = groups.filter((g) => g.length > 1), lone = groups.filter((g) => g.length === 1);
    const fast = trains.filter((g) => g[1] - g[0] < 30), slow = trains.filter((g) => g[1] - g[0] >= 30);
    const half = (g) => g[Math.floor(g.length / 2)];
    const hit = (t) => m.count(r, f, t, t + 6) > 0;
    // follower: every lone spike, every spike of a slow train, the first spike of a fast train
    const want = [...lone.flat(), ...slow.flat(), ...fast.map((g) => g[0])];
    const got = want.filter(hit).length;
    const late = fast.reduce((n, g) => n + m.count(r, f, half(g), g.at(-1) + 10), 0);
    // steady: quiet for lone spikes and a train's first spike; at least 3 spikes from each
    // train's third spike on; nothing from 10 ms after a train ends
    const stLone = lone.reduce((n, g) => n + m.count(r, s, g[0], g[0] + 100), 0);
    const stFirst = trains.reduce((n, g) => n + m.count(r, s, g[0], g[1]), 0);
    const carried = trains.filter((g) => m.count(r, s, g[2], g.at(-1) + 10) >= 3).length;
    const stAfter = trains.reduce((n, g) => n + m.count(r, s, g.at(-1) + 10, g.at(-1) + 300), 0);
    const readouts = [{ label: fast.length ? 'follower: starts' : 'follower', value: `${got} of ${want.length}`, ok: got === want.length }];
    if (fast.length) readouts.push({ label: 'follower: late spikes', value: `${late}`, ok: !late });
    if (trains.length) {
      readouts.push(
        { label: 'steady: kept going', value: `in ${carried} of ${plural(trains.length, 'train')}`, ok: carried === trains.length },
        { label: 'steady: out of turn', value: stFirst ? 'at the start' : stAfter ? 'after the end' : 'never', ok: !stFirst && !stAfter },
      );
    } else readouts.push({ label: 'steady cell', value: stLone ? `fired ${plural(stLone, 'time')}` : 'quiet', ok: !stLone });

    const fIn = into(build, f);
    const fExc = fIn.filter((e) => !INHIB.includes(e.receptor) && build.nodes.find((n) => n.id === e.from)?.type === 'input');
    const fInh = fIn.filter((e) => INHIB.includes(e.receptor));
    const strongest = Math.max(0, ...fExc.filter((e) => e.receptor === 'ampa').map((e) => e.strength));
    const sFac = into(build, s).find((e) => e.stp === 'fac' && e.receptor === 'ampa');
    let fail = null;
    if (got < want.length) {
      const slowGot = slow.flat().filter(hit).length, slowN = slow.flat().length;
      const loneGot = [...lone.flat(), ...fast.map((g) => g[0])].filter(hit).length;
      if (loneGot < want.length - slowN || !got) fail = { id: 'fol-weak', text: `The follower misses ${want.length - got === 1 ? 'a spike' : 'spikes'} that come after a quiet spell.${strongest && strongest < 3 && !fExc.some((e) => e.stp === 'dep') ? ' Right idea, too weak.' : ' One spike after a rest should be enough to fire it.'}` };
      else if (fExc.some((e) => e.stp === 'dep')) fail = { id: 'fol-tires', text: `The follower answers only ${slowGot} of the ${slowN} spikes in the slow train. Its synapse runs down from spike to spike, and 100 ms between spikes is not long enough to recover.` };
      else if (fInh.length) fail = { id: 'fol-held', text: `The follower answers only ${slowGot} of the ${slowN} spikes in the slow train. Whatever holds it down lasts longer than the 100 ms between spikes.` };
      else fail = { id: 'fol-weak', text: `The follower answers only ${got} of the ${want.length} spikes it should copy.` };
    } else if (late) {
      const helpers = [...new Set(fInh.map((e) => e.from))];
      const helped = helpers.reduce((n, id) => n + m.count(r, id, fast[0][0], fast[0].at(-1) + 10), 0);
      const atOnce = helpers.some((id) => m.count(r, id, fast[0][0], fast[0][1]) > 0);
      if (!fInh.length) fail = { id: 'fol-steady', text: 'The follower keeps firing all the way through the fast train. Nothing pushes it down as the train goes on.' };
      else if (atOnce && fInh.every((e) => e.strength >= 2)) fail = { id: 'fol-steady', text: `The follower still fires ${plural(late, 'time')} late in the fast train. The cell meant to quieten it fires from the very first spike, no harder at the end than at the start, and the follower gets in ahead of each of its spikes.` };
      else if (helped < 2) fail = { id: 'fol-steady', text: 'The follower keeps firing all the way through the fast train. The cell meant to quieten it hardly fires: it is not recruited as the train goes on.' };
      else fail = { id: 'fol-steady', text: `The follower is slowed late in the fast train but still fires ${plural(late, 'time')}.${fInh.every((e) => e.strength >= 3) ? ' The inhibition starts too late or ends too soon to catch each spike.' : ' Right idea, too weak.'}` };
    } else if (stLone || stFirst) fail = { id: 'steady-eager', text: 'The steady cell fires to a single spike. It should wait until a train has been going for a while.' };
    else if (stAfter) fail = { id: 'steady-lingers', text: 'The steady cell keeps firing after the train has ended. Something in its synapse lasts too long.' };
    else if (carried < trains.length) fail = { id: 'steady-silent', text: `The steady cell stays quiet through ${trains.length > 1 ? 'a' : 'the'} train. Each spike needs to count for more than the one before.${sFac && sFac.strength < 3 ? ' Right idea, too weak.' : ''}` };
    return verdict(readouts, fail);
  };
}

const warmTest = ([name, groups, duration]) => ({
  name,
  stimulus: { duration, inputs: { in: { kind: 'spikes', times: groups.flat() } } },
  check: checkWarm(groups),
  scope: { show: ['in', 'fol', 'steady'], mode: groups.length > 1 && groups[0].length > 1 ? 'raster' : 'voltage', window: [0, groups[0].length > 1 ? 400 : 650] },
});

// fol: [[receptor, strength, stp]] straight from the line; helper: null or
// { type, s1, stp, rec, s2 } for line -> interneuron -> follower; steady likewise.
const warmBuild = ({ fol = [['ampa', 3, 'none']], helper = { type: 'som', s1: 3, stp: 'none', rec: 'gabaa', s2: 2 }, steady = [['ampa', 2, 'fac']] } = {}) => {
  const b = structuredClone(warmStart);
  b.edges.push(...fol.map(([rec, s, stp]) => edge(`f-${rec}`, 'in', 'fol', rec, s, { stp })));
  if (helper) {
    b.nodes.push({ id: 'x', type: helper.type, x: 360, y: 30 });
    b.edges.push(edge('in-x', 'in', 'x', 'ampa', helper.s1, { stp: helper.stp }), edge('x-fol', 'x', 'fol', helper.rec, helper.s2));
  }
  b.edges.push(...steady.map(([rec, s, stp]) => edge(`s-${rec}`, 'in', 'steady', rec, s, { stp })));
  return b;
};

const warmingUp = {
  id: '2-3',
  title: 'Slow but not fast',
  engine: 'spiking',
  client: 'Neocortex, layer 5',
  job: 'Two cells read the same line. The follower should copy lone spikes and a slow 10 Hz train spike for spike; in a fast 50 Hz train it should answer the first spike and be silent for the second half. The steady cell should ignore lone spikes and the first spike of any train, fire at least three times through the rest of it, and stop when it stops.',
  palette: { cells: ['pv', 'som'], receptors: ['ampa', 'nmda', 'gabaa'], channels: [], stp: ['dep', 'fac'], rules: [], delays: [], drugs: [], max: { cells: 2, edges: 7 } },
  rules: [targetDecides],
  start: warmStart,
  tests: WARM_PROTOCOLS.map(warmTest),
  view: null,
  hints: [
    'What the follower must ignore is not a spike but a rate. Something has to build up only when spikes come close together, and then hold the follower down.',
    'A facilitating synapse builds up in a fast train and barely at all in a slow one. Use that twice: once to excite the steady cell, and once to recruit an inhibitory cell that stops the follower. SOM cells\' inputs facilitate already.',
  ],
  reveal: {
    title: 'How it works: synapses that change from spike to spike',
    text: 'A synapse\'s strength changes from spike to spike. At a facilitating synapse release starts unlikely and calcium left over from each spike makes the next more likely; at a depressing one each spike uses up some of the vesicles ready for release. In 1998 Markram, Wang and Tsodyks, and Reyes and colleagues, found that one pyramidal axon can depress onto one cell and facilitate onto another: the target decides. In 2007 Silberberg and Markram, in layer 5, and Kapfer and colleagues, in layer 2/3, showed that a fast train from even one pyramidal cell can recruit SOM (Martinotti) cells through facilitating synapses, which then inhibit its neighbours: inhibition that grows with the rate. Real synapses mix depression and facilitation; here each is purely one or the other.',
  },
  unlocks: [],
  notebook: [
    { id: '2-3-a',
      text: 'At a facilitating synapse, the first spike after a rest has {0} effect, and a fast train builds it up.',
      blanks: [{ answer: 'little', options: ['little', 'the most', 'no lasting'] }],
      card: { q: 'What is short-term facilitation?', a: 'Each spike in a fast train has more effect than the last; the first after a rest has little' } },
    { id: '2-3-b',
      text: 'At a depressing synapse, each spike of a 10 Hz train has {0} effect than the one before.',
      blanks: [{ answer: 'less', options: ['less', 'more', 'the same'] }],
      card: { q: 'What is short-term depression?', a: 'Each spike in a train has less effect than the last, even at 10 Hz' } },
    { id: '2-3-c',
      text: 'A SOM cell, whose inputs facilitate, joins in only once a {0} train is under way.',
      blanks: [{ answer: 'fast', options: ['fast', 'slow', 'single-spike'] }],
      card: { q: 'When do SOM (Martinotti) cells join in?', a: 'Once a fast train is under way: their inputs facilitate' } },
    { id: '2-3-d', told: true,
      text: 'Facilitation comes from {0} left in the terminal after each spike.',
      blanks: [{ answer: 'calcium', options: ['calcium', 'sodium', 'glutamate'] }],
      card: { q: 'What causes short-term facilitation?', a: 'Calcium left in the terminal from earlier spikes makes release more likely' } },
  ],
  experiment: {
    id: '2-3-x',
    question: 'In the brain\'s version, the SOM cell is removed and the follower\'s synapse depresses. In the slow 10 Hz train the follower…',
    options: ['still copies every spike', 'answers only the first spike or two', 'fires twice for each spike'], answer: 1,
    build: warmBuild({ fol: [['ampa', 3, 'dep']], helper: null }),
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'follower', value: `${m.count(r, ports.fol)} spikes for 10 inputs` }];
    },
    after: 'Each spike releases some of the vesicles docked and ready at the terminal, and refilling them takes hundreds of milliseconds, so even 100 ms between spikes is too short. A depressing synapse makes an onset detector, signalling when activity starts or changes; a cut-off for fast trains needs inhibition that grows with the rate.',
    card: { q: 'What causes short-term depression?', a: 'Running down the vesicles ready for release; they refill over hundreds of ms' },
  },
  reference: warmBuild(),
  wrong: [
    { name: 'follower on a depressing synapse', build: warmBuild({ fol: [['ampa', 3, 'dep']], helper: null }), failId: 'fol-tires' },
    { name: 'follower alone', build: warmBuild({ helper: null }), failId: 'fol-steady' },
    { name: 'PV without facilitation', build: warmBuild({ helper: { type: 'pv', s1: 3, stp: 'none', rec: 'gabaa', s2: 3 } }), failId: 'fol-steady' },
    { name: 'SOM never recruited', build: warmBuild({ helper: { type: 'som', s1: 1, stp: 'none', rec: 'gabaa', s2: 3 } }), failId: 'fol-steady' },
    { name: 'follower too weak', build: warmBuild({ fol: [['ampa', 2, 'none']] }), failId: 'fol-weak' },
    { name: 'steady without facilitation', build: warmBuild({ steady: [['ampa', 2, 'none']] }), failId: 'steady-silent' },
    { name: 'steady on NMDA, no facilitation', build: warmBuild({ steady: [['ampa', 2, 'none'], ['nmda', 3, 'none']] }), failId: 'steady-lingers' },
    { name: 'steady too strong', build: warmBuild({ steady: [['ampa', 3, 'fac']] }), failId: 'steady-eager' },
  ],
};

// ---------------------------------------------------------------------------
// 2-4 Fast, then slow (GABA-A against GABA-B, and both on one synapse)
//
// A fixed bare cell with a constant bias of 4 fires about every 11 ms. Lines S and L each
// deliver a 3-spike burst (5 ms apart). S must give a pause of 40 to 110 ms. L must silence
// the cell from 4 ms after the burst starts, for at least 200 ms. GABA-B takes about 10.5 ms
// to grow strong enough to stop the cell, so GABA-B 3 alone passes only if the cell's next
// spike is due more than ~10.5 ms after the burst (or before 4 ms). Phase sweep (cell spikes
// at 303.1, 313.9, ...; period 10.75 ms): GABA-B 3 alone fails for bursts at 303.5-309.5 ms,
// a 6.5 ms window, and every GABA-A + GABA-B pair passes at every phase (GABA-A stops any
// spike due 3 ms or more after the burst). So line L is tested twice, at 306 and 311.5 ms,
// half a cycle apart: whatever the cell's phase, one of them catches GABA-B alone (at the
// current phase, 306 does, 2.5-3.5 ms from either edge). GABA-B 1 and 2 alone fail at every
// phase. Tuned numbers (seed 1; the line drives a PV cell with AMPA 3, which fires 4 spikes;
// at AMPA 2 it fires once, late in the burst):
//   PV 3 -> GABA-A 2 / 3                       pause 48 / 49 ms                  S pass, L 'too-short'
//   PV 3 -> GABA-B 2 / 3                       one more spike, then 285 / 424    'late-start'
//   PV 3 -> GABA-A + GABA-B 2 / 3 (reference)  silent 293 / 433 ms               L pass
//   PV 3 -> GABA-A 1-3 + GABA-B 1              silent 135 ms                     'too-short'
//   PV 2 -> anything                           fires once, too late              'no-pause'
//   one PV with both receptors, fed by both lines: S pause too long             'too-long'

const PAUSE_AT = 306;
const LATER = PAUSE_AT + 5.5; // second L burst, half the cell's cycle later
const burst = (at) => [at, at + 5, at + 10];
const QUIET = 4; // L: the cell should be silent from this many ms after the burst starts
const FROM = PAUSE_AT + QUIET;
const LONG = 200;
const pauseStart = {
  nodes: [
    { id: 'S', type: 'input', x: 130, y: 90, fixed: true, port: 'S', label: 'line S' },
    { id: 'L', type: 'input', x: 130, y: 280, fixed: true, port: 'L', label: 'line L' },
    { id: 'cell', type: 'bare', x: 600, y: 180, fixed: true, port: 'cell', sealed: 'out', label: 'busy cell', opts: { bias: 4 } },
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

function tooShortWhy(onto, weak, extra, helperSpikes) {
  const has = (rec) => onto.some((e) => e.receptor === rec);
  if (has('gabaa') && has('gabab') && weak) return ' Right idea, too weak.';
  if (helperSpikes <= 1 && onto.length) return ' The interneuron fires only once, late in the burst.';
  if (has('gabab') && !has('gabaa') && extra) return ' What stops it is slow to take hold, and weak.';
  if (!has('gabab')) return ' Its inhibition wears off within tens of milliseconds.';
  return '';
}

function checkPause(kind, PAUSE_AT) {
  const FROM = PAUSE_AT + QUIET, BURST = burst(PAUSE_AT);
  return (r, { m, ports, build }) => {
    const c = ports.cell;
    const steady = m.count(r, c, 100, PAUSE_AT) >= 10;
    const end = r.t.at(-1);
    const gap = longestPause(r, m, c, PAUSE_AT, end);
    const next = m.firstSpike(r, c, FROM);
    const now = Math.round((next ?? end) - PAUSE_AT); // silent from the burst's start
    const ok = kind === 'S' ? gap >= 40 && gap <= 110 : next == null || next - FROM >= LONG;
    const show = (g, t0 = PAUSE_AT) => (g >= end - t0 - 1 ? 'until the end' : `${g} ms`);
    const readouts = [
      { label: 'before the burst', value: steady ? 'firing steadily' : 'not firing', ok: steady },
      kind === 'S' ? { label: 'pause', value: show(gap), ok }
        : { label: 'silent from the burst', value: show(now), ok },
    ];
    const extra = m.count(r, c, FROM, FROM + 40);
    if (kind === 'L' && !ok && extra && gap > now) readouts.push({ label: 'longest pause', value: show(gap) });
    // the line's interneurons and their synapses onto the cell
    const helpers = build.edges.filter((e) => e.from === kind).map((e) => e.to).filter((id) => id !== c);
    const onto = build.edges.filter((e) => e.to === c && helpers.includes(e.from) && ['gabaa', 'gabab'].includes(e.receptor));
    const helperSpikes = helpers.length ? Math.max(...helpers.map((id) => m.count(r, id, PAUSE_AT, PAUSE_AT + 30))) : 0;
    const weak = onto.some((e) => e.strength < 3);
    let fail = null;
    if (!steady) fail = { id: 'stalled', text: 'The cell is not firing before the burst arrives, so there is nothing to pause.' };
    else if (gap < 40) fail = { id: 'no-pause', text: `The cell pauses for only ${gap} ms after the burst on line ${kind} (it usually fires every 11 ms); it should pause for at least ${kind === 'S' ? 40 : LONG} ms.${
      !onto.length ? ` Nothing that line ${kind} drives inhibits it.`
      : helperSpikes <= 1 ? ` The interneuron line ${kind} drives fires ${helperSpikes ? 'only once, near the end of the burst' : 'not at all'}.`
      : weak ? ' Right idea, too weak.' : ''}` };
    else if (kind === 'S' && gap > 110) {
      // does the interneuron keep firing after the burst is over?
      const tail = Math.max(0, ...onto.map((e) => (m.spikesOf(r, e.from, BURST.at(-1) + 15, end).at(-1) ?? 0) - BURST.at(-1)));
      fail = { id: 'too-long', text: `The cell stops for ${show(gap)} after the burst on line S. This pause should be brief, 110 ms at most.${tail > 0 ? ` The interneuron keeps firing for ${Math.round(tail)} ms after the burst ends.`
        : onto.some((e) => e.receptor === 'gabaa' && build.nodes.find((n) => n.id === e.from)?.type === 'som') ? ' A SOM cell\'s inhibition lasts about 40 ms, four times a basket cell\'s, and a strong dose of it holds the cell down for several times that.'
        : ' What stops it lasts too long.'}` };
    }
    else if (kind === 'L' && extra && gap >= LONG) fail = { id: 'late-start', text: `The cell fires ${plural(extra, 'more spike')} just after the burst on line L, and only then stops, for ${show(gap)}. The long pause should start at once.${onto.length && onto.every((e) => e.receptor === 'gabab') ? ' What stops it is slow to take hold.' : ''}` };
    else if (kind === 'L' && !ok) fail = { id: 'too-short', text: `The cell is silent for ${now} ms after the burst on line L and then carries on; it should stay silent for at least ${LONG} ms.${tooShortWhy(onto, weak, extra, helperSpikes)}` };
    return verdict(readouts, fail);
  };
}

const pauseTest = (kind, at = PAUSE_AT, name = `burst on line ${kind}`) => ({
  name,
  stimulus: { duration: 1100, inputs: { [kind]: { kind: 'spikes', times: burst(at) } } },
  check: checkPause(kind, at),
  scope: { show: [kind, 'cell'], mode: 'voltage', window: [200, 800] },
});

// line -> interneuron (AMPA s1) -> cell, one chain per line: [type, s1, [[receptor, s2], ...]]
function pauseBuild(sChain = ['pv', 3, [['gabaa', 3]]], lChain = ['pv', 3, [['gabaa', 3], ['gabab', 3]]]) {
  const b = structuredClone(pauseStart);
  for (const [line, [type, s1, outs], y] of [['S', sChain, 90], ['L', lChain, 280]]) {
    const x = `${line.toLowerCase()}x`;
    b.nodes.push({ id: x, type, x: 370, y });
    b.edges.push(edge(`${line}-${x}`, line, x, 'ampa', s1), ...outs.map(([rec, s2]) => edge(`${x}-${rec}`, x, 'cell', rec, s2)));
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
  title: 'Stop at once, stay stopped',
  engine: 'spiking',
  client: 'Hippocampus, CA3',
  job: `This cell fires about every 11 ms. A burst on line S should make it pause for 40 to 110 ms, then carry on. A burst on line L should silence it at once, with no spike from 4 ms after the burst starts, and keep it silent for at least ${LONG} ms.`,
  palette: {
    cells: ['pv', 'som'],
    receptors: ['ampa', 'nmda', 'gabaa', 'gabab'],
    channels: [], stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 3, edges: 8 },
  },
  rules: [],
  start: pauseStart,
  tests: [pauseTest('S'), pauseTest('L'), pauseTest('L', LATER, 'burst on line L, 5.5 ms later')],
  view: null,
  hints: [
    'Both lines release glutamate, so each needs an inhibitory cell to act for it. Watch how soon each kind of inhibition takes hold, and how long it lasts.',
    'Give each line its own interneuron. One synapse can carry more than one receptor, and line L needs one that acts fast and one that lasts.',
  ],
  reveal: {
    title: 'How it works: fast and slow inhibition',
    text: 'GABA-A receptors are ionotropic: the receptor is itself a chloride channel, so it opens within a millisecond and closes within tens. GABA-B receptors are metabotropic: GABA binding sets off a G protein, which opens potassium channels (GIRK) and pulls the cell towards −90 mV for a few hundred ms. Norman Bowery found GABA-B in 1980 as GABA receptors that baclofen could activate and bicuculline could not block. Many hippocampal pyramidal cells get both from the same inhibitory fibres: a fast IPSP, then a slow one. Real GABA-B receptors sit beside the synapse and often need strong or repeated release, though a single neurogliaform-cell spike can suffice; here any interneuron can use either receptor.',
  },
  unlocks: ['gabab'],
  notebook: [
    { id: '2-4-a',
      text: 'Inhibition through GABA-A receptors lasts about {0}; through GABA-B receptors it lasts {1}.',
      blanks: [
        { answer: '10 ms', options: ['1 ms', '10 ms', 'hundreds of ms', 'minutes'] },
        { answer: 'hundreds of ms', options: ['1 ms', '10 ms', 'hundreds of ms', 'minutes'] },
      ],
      card: { q: 'How long do GABA-A and GABA-B inhibition last?', a: 'GABA-A about 10 ms; GABA-B hundreds of ms' } },
    { id: '2-4-b',
      text: 'GABA-B inhibition takes {0} to build up, so a busy cell can fire {1} before it stops.',
      blanks: [
        { answer: 'tens of ms', options: ['under 1 ms', 'tens of ms', 'seconds'] },
        { answer: 'once more', options: ['not at all', 'once more', 'for seconds'] },
      ],
      card: { q: 'How soon does GABA-B inhibition take hold?', a: 'Slowly, over tens of ms; GABA-A takes hold within a millisecond or two' } },
    { id: '2-4-c', told: true,
      text: 'GABA-B receptors act through a {0}, which opens {1} channels and pulls the cell towards about −90 mV.',
      blanks: [
        { answer: 'G protein', options: ['G protein', 'chloride pore', 'gap junction'] },
        { answer: 'potassium', options: ['potassium', 'chloride', 'sodium', 'calcium'] },
      ],
      card: { q: 'How does GABA-B inhibit a cell?', a: 'Through a G protein that opens potassium (GIRK) channels, pulling it towards −90 mV' } },
  ],
  experiment: {
    id: '2-4-x',
    question: 'Bicuculline blocks GABA-A receptors and leaves GABA-B alone. With it in the bath, after a burst on line L the cell…',
    options: ['still stops at once, for a long time', 'fires a spike or two, then stops for a long time', 'does not pause at all'], answer: 1,
    build: (() => {
      const b = pauseBuild();
      b.edges = b.edges.filter((e) => !(e.from === 'lx' && e.receptor === 'gabaa'));
      return b;
    })(),
    test: 1,
    readout(r, { m, ports }) {
      const c = ports.cell;
      return [
        { label: 'spikes just after', value: `${m.count(r, c, FROM, FROM + 40)}` },
        { label: 'longest pause', value: `${longestPause(r, m, c, PAUSE_AT, r.t.at(-1))} ms` },
      ];
    },
    after: 'Without the fast GABA-A part, the slow GABA-B part still arrives, but tens of milliseconds late. Bowery found GABA-B this way: GABA responses that bicuculline could not block.',
    card: { q: 'What does bicuculline leave of the inhibition onto a hippocampal pyramidal cell?', a: 'The slow, late GABA-B part; it blocks the fast GABA-A part' } },
  reference: pauseBuild(),
  wrong: [
    { name: 'GABA-A alone on L', build: pauseBuild(undefined, ['pv', 3, [['gabaa', 3]]]), failId: 'too-short' },
    { name: 'GABA-B alone on L', build: pauseBuild(undefined, ['pv', 3, [['gabab', 3]]]), failId: 'late-start' },
    { name: 'GABA-B on S', build: pauseBuild(['pv', 3, [['gabab', 3]]]), failId: 'too-long' },
    { name: 'one interneuron for both lines', build: sharedBuild(), failId: 'too-long' },
    { name: 'L too weak', build: pauseBuild(undefined, ['pv', 3, [['gabaa', 1], ['gabab', 1]]]), failId: 'too-short' },
    { name: 'S interneuron driven at 2', build: pauseBuild(['pv', 2, [['gabaa', 3]]]), failId: 'no-pause' },
  ],
};

// ---------------------------------------------------------------------------
// 2-5 Every terminal (acetylcholine; Dale's principle at the motor neuron's two targets)
//
// A command line drives a motor neuron through a fixed AMPA 3 synapse, and the motor neuron
// drives its muscle fibre through a fixed nicotinic 3 synapse. The line is sealed, so any
// brake has to come from the motor neuron itself. The motor neuron releases acetylcholine,
// so the editor refuses AMPA from it. The brake must hold from the start: no more than
// 70 Hz over the first 100 ms as well as 30-70 Hz over 200-1000 ms, which a slow GABA-B
// brake cannot do. Tuned numbers (seed 1; motor neuron Hz over 0-100 ms and 200-1000 ms,
// under a 300 Hz Poisson command; the muscle follows every spike up to ~100 Hz):
//   no brake                                    120 / 131 Hz                 'runaway'
//   PV (nicotinic 3) -> GABA-A 3 (reference)    40 / 50 Hz                   pass
//   ... GABA-A 2                                60 / 61 Hz                   pass
//   ... GABA-A 1                                  - / 83 Hz                  'runaway'
//   PV with nicotinic 2 -> GABA-A 2 / 3         90 / 90, 80 / 84 Hz          'runaway'
//   PV -> GABA-B 1                              80 / 40 Hz                   'slow-start'
//   PV -> GABA-B 2 / 3                          26 / 18 Hz                   'stalled' / 'misses'
//   SOM -> GABA-A 3                             30 / 25 Hz                   'stalled'
// Single commands 150 ms apart each give one motor spike with any brake except GABA-B 3;
// two commands 20 ms apart would lose the second (true of real recurrent inhibition), so
// the test spaces them out.

const RATE_MIN = 30, RATE_MAX = 70;
const SINGLES = [50, 200, 350, 500, 650];
const nmjStart = {
  nodes: [
    { id: 'cmd', type: 'input', x: 120, y: 120, fixed: true, port: 'cmd', sealed: 'out', label: 'command' },
    { id: 'mn', type: 'motor', x: 360, y: 120, fixed: true, port: 'mn', label: 'motor neuron' },
    { id: 'mus', type: 'muscle', x: 630, y: 120, fixed: true, port: 'mus', sealed: 'out', label: 'muscle fibre' },
  ],
  edges: [edge('cmd-mn', 'cmd', 'mn', 'ampa', 3, { fixed: true }), edge('mn-mus', 'mn', 'mus', 'nach', 3, { fixed: true })],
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
    { label: 'twitches', value: `${f.hit} for ${f.n} spikes` },
  ];
  let fail = null;
  if (answered < SINGLES.length) fail = { id: 'misses', text: `The motor neuron answers only ${answered} of the ${SINGLES.length} commands, though they come 150 ms apart. Its brake is still on from the last one: it lasts too long.` };
  else if (extra) fail = { id: 'extra', text: 'The motor neuron fires extra spikes between commands.' };
  return verdict(readouts, fail);
}

function checkStrong(r, { m, ports, build }) {
  const { mn, mus } = ports;
  const hz = Math.round(m.rate(r, mn, 200, 1000));
  const early = Math.round(m.rate(r, mn, 0, 100));
  const f = followed(r, m, mn, mus, 200, 1000);
  const readouts = [
    { label: 'first 100 ms', value: `${early} Hz`, ok: early <= RATE_MAX },
    { label: 'from 200 ms', value: `${hz} Hz`, ok: hz >= RATE_MIN && hz <= RATE_MAX },
    { label: 'twitches', value: `${f.hit} of ${f.n} spikes` },
  ];
  // the brake: cells the motor neuron drives that inhibit it back
  const helpers = build.edges.filter((e) => e.from === mn && e.to !== mus).map((e) => e.to);
  const back = build.edges.filter((e) => e.to === mn && helpers.includes(e.from) && ['gabaa', 'gabab'].includes(e.receptor));
  const loop = build.edges.filter((e) => (e.from === mn && helpers.includes(e.to)) || back.includes(e));
  const helperSpikes = back.length ? Math.max(...back.map((e) => m.count(r, e.from, 200, 1000))) : 0;
  const motorSpikes = m.count(r, mn, 200, 1000);
  const weak = loop.some((e) => e.strength < 3) ? ' Right idea, too weak.' : '';
  let fail = null;
  if (hz > RATE_MAX) {
    const why = !back.length ? ' Nothing holds it back.'
      : helperSpikes < 0.6 * motorSpikes ? ` The interneuron fires only ${helperSpikes} times for its ${motorSpikes} spikes.${weak}`
      : weak || ' What holds it back is not enough.';
    fail = { id: 'runaway', text: `Under a strong command the motor neuron fires at ${hz} Hz, faster than the client wants (no more than ${RATE_MAX}).${why}` };
  } else if (hz < RATE_MIN) fail = { id: 'stalled', text: `Under a strong command the motor neuron manages only ${hz} Hz. The brake is too heavy or lasts too long.` };
  else if (early > RATE_MAX) fail = { id: 'slow-start', text: `For the first 100 ms of the strong command the motor neuron fires at ${early} Hz, before its brake takes hold; it should stay at ${RATE_MAX} Hz or below from the start.${back.length && back.every((e) => e.receptor === 'gabab') ? ' What holds it back is slow to take hold.' : ''}` };
  return verdict(readouts, fail);
}

const nmjBuild = ({ type = 'pv', inS = 3, back = 'gabaa', backS = 3 } = {}) => {
  const b = structuredClone(nmjStart);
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
  job: `The motor neuron already drives its muscle fibre. Keep it in check: under a strong command it should fire at ${RATE_MIN} to ${RATE_MAX} Hz, and no faster than ${RATE_MAX} Hz even in the first 100 ms. Each lone command, 150 ms apart, should still make it fire once.`,
  palette: {
    cells: ['pv', 'som'],
    receptors: ['ampa', 'nmda', 'nach', 'gabaa', 'gabab'],
    channels: [], stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 2, edges: 7 },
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
    'Let the motor neuron excite an inhibitory interneuron through nicotinic receptors, and let that cell inhibit the motor neuron back. Watch how soon the brake takes hold, and how long it lasts.',
  ],
  reveal: {
    title: 'How it works: the Renshaw cell',
    text: 'Motor neuron axons send a branch back into the spinal cord, onto Renshaw cells, which inhibit the same motor neurons and keep them from running away. In 1954 Eccles, Fatt and Koketsu showed that this branch, like the main axon at the muscle, releases acetylcholine onto nicotinic receptors, and they named the rule behind it after Henry Dale. At the muscle, Bernard Katz found that acetylcholine is released in packets of several thousand molecules, and each spike releases several times more than the fibre needs, so it fires every time. Real Renshaw cells are fast: one motor spike makes a Renshaw cell fire a burst within a few milliseconds. A SOM cell can pass here with fewer spikes, but none sits in the ventral horn. Real Renshaw cells also release glycine as well as GABA; the game gives them GABA.',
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
      card: { q: 'Does one motor neuron spike fire its muscle fibre?', a: 'Yes, every time, at the rates a braked motor neuron fires' } },
    { id: '2-5-c',
      text: 'A motor neuron\'s branch inside the spinal cord releases {0}, the same as at the muscle.',
      blanks: [{ answer: 'acetylcholine', options: ['acetylcholine', 'glutamate', 'GABA'] }],
      card: { q: 'What does a motor neuron release onto Renshaw cells in the spinal cord?', a: 'Acetylcholine, as at the muscle' } },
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
    after: 'With its acetylcholine input blocked, the Renshaw cell falls silent and the brake is off. Eccles, Fatt and Koketsu found that nicotinic blockers greatly reduced the Renshaw cells\' response, which showed that the motor neuron\'s branch in the spinal cord releases acetylcholine.',
    card: { q: 'How was acetylcholine shown to excite Renshaw cells?', a: 'Nicotinic blockers greatly reduced their response to motor axon branches (Eccles, Fatt and Koketsu, 1954)' },
  },
  reference: nmjBuild(),
  wrong: [
    { name: 'no brake', build: nmjBuild({ type: null }), failId: 'runaway' },
    { name: 'brake too weak', build: nmjBuild({ backS: 1 }), failId: 'runaway' },
    { name: 'defaults (strength 2)', build: nmjBuild({ inS: 2, backS: 2 }), failId: 'runaway' },
    { name: 'GABA-B brake', build: nmjBuild({ back: 'gabab' }), failId: 'misses' },
    { name: 'light GABA-B brake', build: nmjBuild({ back: 'gabab', backS: 1 }), failId: 'slow-start' },
    { name: 'SOM brake', build: nmjBuild({ type: 'som' }), failId: 'stalled' },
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
