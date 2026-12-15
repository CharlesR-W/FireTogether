// Chapter 5 levels (rate engine): canonical circuits. See docs/INTERFACES.md §5
// and the header of src/engine/rate.js. Each tile is a population; tiles of
// several units are channels (basal ganglia, thalamus) or pattern elements
// (hippocampus). Where it matters the player chooses an edge's map
// (palette.maps: matched / to all / scattered), the "rule" of the chapter.
//
//   5-1 Hold steady      cortex: strong recurrent excitation held by feedback inhibition
//   5-2 Let one through  basal ganglia: release by disinhibition (direct route, focused)
//   5-3 Pick one         basal ganglia: diffuse STN brake, so only the strongest bid wins
//   5-4 Gatekeeper       thalamus: relay, gated by the reticular nucleus (sleep, attention)
//   5-5 Blink in time    cerebellum: learn the timing of a blink from an error signal
//   5-6 Remember the place  hippocampus CA3: store once, recall from half
//
// The exports bgTiles / bgEdges / bgTests / selectionCheck / bidStimulus are used
// by chapter 6 (6-2): keep their behaviour. bgTests() with no list still runs the
// original five BG_TESTS on the original circuit (single STN).
//
// Tuning notes (rate engine, default seed) are next to each level.

export const BIDS_WINDOW = [500, 800];
export const bidStimulus = (bids) => ({ duration: 800, settle: 800, inputs: { ctx: { kind: 'const', hz: 1, mask: bids } } });

const U3 = { units: 3 };
const tile = (id, type, x, y, label, extra = {}) => ({ id, type, x, y, fixed: true, port: id, label, ...extra });
const syn = (from, to, receptor, strength, extra = {}) => ({ id: `${from}-${to}`, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });
const fix = (edges) => edges.map((e) => ({ ...e, fixed: true }));
const C = (hz, start = 0, end = 1e12) => ({ kind: 'const', hz, start, end });
const MAPS = ['topo', 'all', 'random'];
const r0 = (x) => Math.round(x);
const hzList = (a) => a.map((v) => Math.round(v)).join(' / ');

// ===========================================================================
// Basal ganglia tiles and checks (shared with chapter 6)

// The basal ganglia tiles. snc may carry { loss } (chapter 6).
export function bgTiles(sncOpts = {}) {
  return [
    tile('ctx', 'input', 80, 180, 'cortex (3 bids)', { opts: U3, sealed: 'in' }),
    tile('snc', 'snc', 80, 320, 'dopamine cells', { opts: { ...sncOpts }, sealed: true }),
    tile('d1', 'd1msn', 240, 90, 'striatum D1', { opts: U3 }),
    tile('d2', 'd2msn', 240, 270, 'striatum D2', { opts: U3 }),
    tile('stn', 'stn', 420, 190, 'STN'),
    tile('gpe', 'gpe', 420, 300, 'GPe', { opts: U3 }),
    tile('gpi', 'gpi', 570, 90, 'GPi (output)', { opts: U3 }),
    tile('thal', 'thal', 690, 190, 'thalamus (3 actions)', { opts: U3, sealed: 'out' }),
  ];
}
// Given: the output holds the thalamus; dopamine reaches the striatum.
export const bgGiven = (fixed = false) => [
  syn('gpi', 'thal', 'gabaa', 3, fixed ? { fixed: true } : {}),
  syn('snc', 'd1', 'd1', 2, fixed ? { fixed: true } : {}),
  syn('snc', 'd2', 'd2', 2, fixed ? { fixed: true } : {}),
];
const DIRECT = () => [syn('ctx', 'd1', 'ampa', 2), syn('d1', 'gpi', 'gabaa', 3)];
const INDIRECT = () => [syn('ctx', 'd2', 'ampa', 2), syn('d2', 'gpe', 'gabaa', 3), syn('gpe', 'gpi', 'gabaa', 1)];
const HYPER = () => [syn('ctx', 'stn', 'ampa', 1), syn('stn', 'gpi', 'ampa', 3), syn('gpe', 'stn', 'gabaa', 1)];
// The full circuit with a single, diffuse STN (6-2's given circuit).
export const bgEdges = (fixed = false) => [...bgGiven(fixed), ...[...DIRECT(), ...INDIRECT(), ...HYPER()].map((e) => (fixed ? { ...e, fixed: true } : e))];

const chan = (i) => `${i + 1}`;

// Selection check: `want` is the channel index that should be released, or -1 for none.
// Shared with 6-2, which adds a dopamine readout.
export function selectionCheck(bids, want, extraReadouts) {
  return (r, { m, ports }) => {
    const [t0, t1] = BIDS_WINDOW;
    const th = m.unitHz(r, ports.thal, t0, t1);
    const out = m.unitHz(r, ports.gpi, t0, t1);
    const rel = m.activeUnits(th, 5);
    const okSel = want < 0 ? rel.length === 0 : rel.length === 1 && rel[0] === want;
    const readouts = [
      { label: 'bids', value: bids.join(' / '), ok: true },
      { label: 'released', value: rel.length ? rel.map(chan).join(', ') : 'none', ok: okSel },
      { label: 'thalamus', value: `${hzList(th)} Hz`, ok: okSel },
      { label: 'GPi', value: `${hzList(out)} Hz`, ok: true },
      ...(extraReadouts ? extraReadouts(r, m, ports) : []),
    ];
    let fail = null;
    if (want < 0 && rel.length) fail = { id: 'unheld', text: 'With no bid at all, an action got through. The thalamus should stay held down until cortex asks.' };
    else if (want >= 0 && !rel.length) fail = { id: 'jammed', text: 'Cortex bid, but every action stayed held. Something must lift the hold in the channel that bids.' };
    else if (rel.length > 1) fail = { id: 'two-released', text: 'More than one action got through at once. The weaker bids should be held back harder than the strongest.' };
    else if (want >= 0 && rel[0] !== want) fail = { id: 'wrong-one', text: 'One action got through, but not the one with the strongest bid.' };
    return { pass: !fail, readouts, fail };
  };
}

const SCOPE = { show: ['thal', 'gpi', 'd1', 'stn'], mode: 'rate', window: [0, 800] };
// [name, bids, channel that should win (-1 none)]
export const BG_TESTS = [
  ['no bids', [0, 0, 0], -1],
  ['one bid', [0, 20, 0], 1],
  ['three bids', [5, 10, 20], 2],
  ['three bids, reordered', [10, 20, 5], 1],
  ['three bids, reordered again', [20, 5, 10], 0],
];
export const bgTests = (extraReadouts, list = BG_TESTS) => list.map(([name, bids, want]) => ({
  name, stimulus: bidStimulus(bids), check: selectionCheck(bids, want, extraReadouts), scope: SCOPE,
}));

// House rule for 5-2 and 5-3: bids enter the basal ganglia through the striatum and the STN.
const BG_ENTRY = ['d1', 'd2', 'stn'];
function cortexEntersBG(level, build) {
  const out = [];
  for (const e of build.edges || []) if (e.from === 'ctx' && !e.fixed && !BG_ENTRY.includes(e.to))
    out.push({ rule: 'entry', text: 'Here cortex reaches the basal ganglia through the striatum and the STN only.', edge: e.id });
  return out.length ? out : null;
}
const BG_PALETTE = { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], maps: MAPS };

// ===========================================================================
// 5-1 Hold steady (balanced cortex)
//
// E -> E is given at strength 3: on its own it runs away (the "genome wires every
// patch so"). The player adds the drive and the loop with the interneurons.
// Sweep (input->E 2; E->I, I->E 1-3; I->I 0-3; input->I 0-2; 108 builds): 15 pass
// the rising-drive test, all with a 3 in the loop; E->I 2 + I->E 2 runs away.
// Every build that passes it also shows the paradox (I falls 4-30 % when the
// probe drives it), so the paradox is the experiment: with E->E 1, I rises.
// Reference: E 1.6 / 3.4 / 9.4 Hz at drive 2 / 6 / 20 Hz; I 55 -> 41 Hz with the probe.

const EI_TILES = [
  tile('in', 'input', 90, 150, 'thalamic drive', { sealed: 'in' }),
  tile('pr', 'input', 90, 300, 'extra drive to I', { sealed: true }),
  tile('E', 'ctxE', 340, 110, 'pyramidal cells'),
  tile('I', 'ctxI', 560, 250, 'interneurons'),
];
const eiGiven = () => fix([syn('E', 'E', 'ampa', 3), syn('pr', 'I', 'ampa', 1)]);
const eiBuild = (edges) => ({ nodes: EI_TILES, edges: [...eiGiven(), ...edges] });
const EI_REF = () => [syn('in', 'E', 'ampa', 2), syn('E', 'I', 'ampa', 3), syn('I', 'E', 'gabaa', 3), syn('I', 'I', 'gabaa', 1)];
const EI_STEPS = [[2, 0, 500], [6, 500, 1000], [20, 1000, 1500]];
const EI_SCOPE = { show: ['E', 'I'], mode: 'rate', window: [0, 1500] };
const runaway = (r, m, id) => r.flags.runaway || m.peakHz(r, id) >= 100;

const holdSteady = {
  id: '5-1',
  title: 'Hold steady',
  engine: 'rate',
  client: 'Neocortex, layer 2/3',
  job: 'The thalamus drives this patch of cortex weakly, then harder, then hard. Its pyramidal cells already excite each other strongly. Make their rate follow the drive, low, middle and high, without running away, even when the interneurons get some extra drive of their own.',
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 0, edges: 6 } },
  rules: ['inputs-excite'],
  start: { nodes: EI_TILES, edges: eiGiven() },
  tests: [
    { name: 'rising drive',
      stimulus: { duration: 1500, settle: 600, inputs: { in: { kind: 'rate', points: EI_STEPS.flatMap(([hz, a, b]) => [[a, hz], [b - 0.01, hz]]) } } },
      check(r, { m, ports }) {
        const e = EI_STEPS.map(([, a, b]) => m.hz(r, ports.E, b - 200, b));
        const i = EI_STEPS.map(([, a, b]) => m.hz(r, ports.I, b - 200, b));
        const ran = runaway(r, m, ports.E);
        const rising = e[1] > 1.5 * e[0] && e[2] > 1.5 * e[1];
        let fail = null;
        if (ran) fail = { id: 'runaway', text: 'The pyramidal cells ran away to their ceiling. Their own excitation feeds on itself: something must push back as fast as it grows.' };
        else if (e[2] < 5) fail = { id: 'silent', text: 'The patch stays nearly silent even under strong drive. It is held too hard, or the drive never arrives.' };
        else if (!rising) fail = { id: 'flat', text: 'The rate does not follow the drive: it barely changes from low to high.' };
        return { pass: !fail, fail, readouts: [
          { label: 'pyramidal (low / mid / high)', value: `${e.map((x) => x.toFixed(1)).join(' / ')} Hz`, ok: !fail },
          { label: 'interneurons', value: `${i.map(r0).join(' / ')} Hz`, ok: true },
        ] };
      },
      scope: EI_SCOPE },
    { name: 'extra drive to the interneurons',
      stimulus: { duration: 1000, settle: 600, inputs: { in: C(20), pr: C(20, 500) } },
      check(r, { m, ports }) {
        const Ib = m.hz(r, ports.I, 300, 500), Ia = m.hz(r, ports.I, 800, 1000);
        const Eb = m.hz(r, ports.E, 300, 500), Ea = m.hz(r, ports.E, 800, 1000);
        let fail = null;
        if (runaway(r, m, ports.E)) fail = { id: 'runaway', text: 'The pyramidal cells ran away to their ceiling. Their own excitation feeds on itself: something must push back as fast as it grows.' };
        else if (Eb < 5) fail = { id: 'silent', text: 'The patch stays nearly silent even under strong drive. It is held too hard, or the drive never arrives.' };
        return { pass: !fail, fail, readouts: [
          { label: 'interneurons before / after', value: `${r0(Ib)} → ${r0(Ia)} Hz`, ok: true },
          { label: 'pyramidal before / after', value: `${Eb.toFixed(1)} → ${Ea.toFixed(1)} Hz`, ok: !fail },
        ] };
      },
      scope: { show: ['E', 'I', 'pr'], mode: 'rate', window: [0, 1000] } },
  ],
  view: null,
  hints: [
    'Excitation between the pyramidal cells feeds on itself. You need something that grows as fast as their rate and pushes back.',
    'Feedback inhibition: the pyramidal cells excite the interneurons, which inhibit them in return. With recurrent excitation this strong, the loop has to be strong too.',
  ],
  reveal: {
    title: 'How cortex does it: an inhibition-stabilised network',
    text: 'In much of cortex, recurrent excitation is strong enough that on its own it would run away; fast interneurons that track the pyramidal rate hold it, and excitation and inhibition rise together with the input. Tsodyks and colleagues predicted in 1997 the odd thing you may have seen in the second test: drive the interneurons harder and they end up firing less, because the pyramidal cells that drive them fall further. Ozeki, Ferster and colleagues found the signature in cat visual cortex in 2009, and optogenetic tests suggest it is widespread. No one tunes the balance by hand: inhibitory synapses are themselves plastic, and are thought to find it from local signals.',
  },
  unlocks: ['ctxE', 'ctxI'],
  notebook: [
    { id: '5-1-a',
      text: 'In a cortex with strong recurrent excitation, extra steady drive to the interneurons makes their own rate {0}.',
      blanks: [{ answer: 'fall', options: ['fall', 'rise', 'stay the same'] }],
      card: { q: 'In an inhibition-stabilised network, what happens to the interneurons\' rate if you drive them harder?', a: 'It falls (the paradoxical effect): excitation drops and takes their input with it' } },
    { id: '5-1-b',
      text: 'A network whose excitation would run away on its own, but is held by fast feedback inhibition, is called {0}.',
      blanks: [{ answer: 'inhibition-stabilised', options: ['inhibition-stabilised', 'feedforward', 'disinhibited'] }],
      card: { q: 'What does "inhibition-stabilised" mean?', a: 'Recurrent excitation alone would be unstable; fast feedback inhibition holds it' } },
    { id: '5-1-c',
      text: 'As the drive grows, excitation and inhibition in cortex {0}.',
      blanks: [{ answer: 'rise together', options: ['rise together', 'trade off', 'stay fixed'] }],
      card: { q: 'As sensory drive rises in cortex, what do excitation and inhibition do?', a: 'Rise together, roughly in proportion (balance)' } },
  ],
  experiment: {
    id: '5-1-x',
    question: 'Remove the excitation between the pyramidal cells, so that it could never run away. The same extra drive reaches the interneurons. Their rate…',
    options: ['falls, as before', 'rises', 'does not change'], answer: 1,
    build: { nodes: EI_TILES, edges: [...eiGiven().filter((e) => e.id !== 'E-E'), ...EI_REF()] },
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'interneurons before → after', value: `${r0(m.hz(r, ports.I, 300, 500))} → ${r0(m.hz(r, ports.I, 800, 1000))} Hz` }];
    },
    after: 'Without recurrent excitation the interneurons simply fire more when pushed, as you would expect. The paradoxical fall happens only when the pyramidal cells would run away without them: it is the test experimenters use to tell the two regimes apart.',
    card: { q: 'How can you tell experimentally whether a cortical network is inhibition-stabilised?', a: 'Drive its interneurons: if their steady rate falls, it is' },
  },
  reference: eiBuild(EI_REF()),
  wrong: [
    { name: 'excitation only', build: eiBuild([syn('in', 'E', 'ampa', 2)]), failId: 'runaway' },
    { name: 'right idea, too weak', build: eiBuild([syn('in', 'E', 'ampa', 2), syn('E', 'I', 'ampa', 2), syn('I', 'E', 'gabaa', 2)]), failId: 'runaway' },
    { name: 'feedforward inhibition only', build: eiBuild([syn('in', 'E', 'ampa', 2), syn('in', 'I', 'ampa', 2), syn('I', 'E', 'gabaa', 3)]), failId: 'silent' },
  ],
};

// ===========================================================================
// 5-2 Let one through (release by disinhibition)
//
// Tiles: cortex, dopamine cells, D1 striatum, GPi, thalamus (positions as in 5-3).
// Given: GPi holds the thalamus (gabaa 3), dopamine reaches D1.
// ctx->d1 / d1->gpi strengths: most pairs release a bid of 20 cleanly; a bid of 4
// is held except at 3/3 ("too strong"); 1/1 never releases. d1->gpi "to all"
// releases all three on one bid; "scattered" releases the wrong channels.

const RELEASE_TILES = bgTiles().filter((n) => ['ctx', 'snc', 'd1', 'gpi', 'thal'].includes(n.id));
const releaseGiven = () => fix([syn('gpi', 'thal', 'gabaa', 3), syn('snc', 'd1', 'd1', 2)]);
const releaseBuild = (edges, tiles = RELEASE_TILES) => ({ nodes: tiles, edges: [...releaseGiven(), ...edges] });

function releaseCheck(bids, want) {
  return (r, { m, ports }) => {
    const [t0, t1] = BIDS_WINDOW;
    const th = m.unitHz(r, ports.thal, t0, t1);
    const rel = m.activeUnits(th, 5);
    const ok = rel.length === want.length && want.every((w) => rel.includes(w));
    let fail = null;
    if (!want.length && rel.length && Math.max(...bids) === 0) fail = { id: 'unheld', text: 'With no bid at all, an action got through. The thalamus should stay held until cortex asks.' };
    else if (!want.length && rel.length) fail = { id: 'twitchy', text: 'A whisper of a bid got through. Cortex murmurs all the time; only a real bid should move anything.' };
    else if (want.some((w) => !rel.includes(w))) fail = { id: 'jammed', text: 'Cortex bid, but the action stayed held. Something has to lift the hold, in that channel.' };
    else if (!ok) fail = { id: 'smeared', text: 'A bid in one channel released others that never bid. Keep the channels apart.' };
    return { pass: !fail, fail, readouts: [
      { label: 'bids', value: bids.join(' / '), ok: true },
      { label: 'released', value: rel.length ? rel.map(chan).join(', ') : 'none', ok },
      { label: 'thalamus', value: `${hzList(th)} Hz`, ok },
      { label: 'GPi', value: `${hzList(m.unitHz(r, ports.gpi, t0, t1))} Hz`, ok: true },
    ] };
  };
}
const RELEASE_SCOPE = { show: ['thal', 'gpi', 'd1'], mode: 'rate', window: [0, 800] };
const RELEASE_TESTS = [
  ['no bid', [0, 0, 0], []],
  ['a bid for action 2', [0, 20, 0], [1]],
  ['a bid for action 1', [20, 0, 0], [0]],
  ['bids for actions 1 and 3', [20, 0, 15], [0, 2]],
  ['a whisper for action 2', [0, 4, 0], []],
];

const letOneThrough = {
  id: '5-2',
  title: 'Let one through',
  engine: 'rate',
  client: 'Basal ganglia',
  job: 'The output nucleus (GPi) fires all the time and holds every action shut. When cortex bids for an action, open that action and no other. A whisper of a bid should open nothing.',
  palette: { ...BG_PALETTE, max: { cells: 0, edges: 4 } },
  rules: ['inputs-excite', cortexEntersBG],
  start: { nodes: RELEASE_TILES, edges: releaseGiven() },
  tests: RELEASE_TESTS.map(([name, bids, want]) => ({ name, stimulus: bidStimulus(bids), check: releaseCheck(bids, want), scope: RELEASE_SCOPE })),
  view: null,
  hints: [
    'GPi is already holding everything shut, and cortex can only excite. Exciting more things will not lift a hold.',
    'A double negative: excite cells that inhibit the inhibitor. And keep each channel to itself.',
  ],
  reveal: {
    title: 'How the brain does it: release by disinhibition',
    text: 'The output nuclei of the basal ganglia (GPi and the substantia nigra pars reticulata) fire at 60 to 80 Hz all the time, holding the thalamus and brainstem motor centres in check. To act, cortex excites striatal projection cells, which are inhibitory and nearly silent at rest; they quieten the output in one channel and the action is released: a double negative. Hikosaka and Wurtz saw it in monkeys in the early 1980s: nigral cells pause just before a saccade, freeing the superior colliculus to fire. Note that the long projections here are inhibitory: the cortical rule of thumb "long wires excite" does not hold in the basal ganglia.',
  },
  unlocks: ['d1msn', 'gpi'],
  notebook: [
    { id: '5-2-a',
      text: 'The output nucleus of the basal ganglia fires {0} and inhibits the thalamus.',
      blanks: [{ answer: 'all the time', options: ['all the time', 'only when an action is chosen', 'only in sleep'] }],
      card: { q: 'Which basal ganglia nuclei fire tonically at rest?', a: 'The output nuclei GPi and SNr (~60-80 Hz), and GPe; striatal projection cells are nearly silent' } },
    { id: '5-2-b',
      text: 'The direct route releases an action by inhibiting an {0}: a double negative.',
      blanks: [{ answer: 'inhibitor', options: ['inhibitor', 'exciter', 'interneuron'] }],
      card: { q: 'How does the direct pathway release an action?', a: 'Striatal (D1) cells inhibit GPi/SNr, which stops inhibiting the thalamus: disinhibition' } },
    { id: '5-2-c',
      text: 'Striatal projection cells fire {0} at rest.',
      blanks: [{ answer: 'hardly at all', options: ['hardly at all', 'steadily at 60 Hz', 'in bursts'] }],
      card: { q: 'How active are striatal projection neurons at rest?', a: 'Nearly silent: they fire only with strong, convergent cortical input' } },
  ],
  experiment: {
    id: '5-2-x',
    question: 'Suppose the output nucleus did not fire at rest. With no bid at all, the thalamus…',
    options: ['stays quiet', 'lets every action through', 'lets only action 2 through'], answer: 1,
    build: releaseBuild(DIRECT(), RELEASE_TILES.map((n) => (n.id === 'gpi' ? { ...n, opts: { ...n.opts, base: 0 } } : n))),
    test: 0,
    readout(r, { m, ports }) { return [{ label: 'thalamus', value: `${hzList(m.unitHz(r, ports.thal, ...BIDS_WINDOW))} Hz` }]; },
    after: 'Thalamic cells fire on their own; only the output nucleus\'s steady inhibition keeps every action shut. The basal ganglia work by holding everything and releasing one thing, not by starting it.',
    card: { q: 'Why do the basal ganglia output nuclei fire tonically?', a: 'To hold every action shut by default; an action is released by pausing them' },
  },
  reference: releaseBuild(DIRECT()),
  wrong: [
    { name: 'striatum straight onto the thalamus', build: releaseBuild([syn('ctx', 'd1', 'ampa', 2), syn('d1', 'thal', 'gabaa', 2)]), failId: 'jammed' },
    { name: 'direct route to all channels', build: releaseBuild([syn('ctx', 'd1', 'ampa', 2), syn('d1', 'gpi', 'gabaa', 3, { map: 'all' })]), failId: 'smeared' },
    { name: 'right idea, too strong', build: releaseBuild([syn('ctx', 'd1', 'ampa', 3), syn('d1', 'gpi', 'gabaa', 3)]), failId: 'twitchy' },
  ],
};

// ===========================================================================
// 5-3 Pick one (selection: the proof level for the basal ganglia)
//
// Same tiles as bgTiles but the STN has three units, so its map matters: its
// default map onto GPi is "matched" (focused), and a focused brake never passes.
// Given: the hold, dopamine, the direct route (built in 5-2), and GPe's outputs.
// The player adds the brakes: ctx->stn, stn->gpi (to all), optionally ctx->d2, d2->gpe.
// Sweep (ctx->stn, stn->gpi "to all" 1-3; indirect none or 1-3 x 1-3): the
// all-default build (every strength 2) passes; without the indirect route only
// 2/3 and 3/2 pass; about a third of the 81 builds pass in all.

const PICK_TILES = bgTiles().map((n) => (n.id === 'stn' ? { ...n, opts: U3 } : n));
const pickGiven = () => [...bgGiven(true), ...fix([...DIRECT(), syn('gpe', 'gpi', 'gabaa', 1), syn('gpe', 'stn', 'gabaa', 1)])];
const pickBuild = (edges) => ({ nodes: PICK_TILES, edges: [...pickGiven(), ...edges] });
const brakes = ({ hyp = [2, 2], ind = [2, 2], map = 'all' } = {}) => [
  ...(hyp ? [syn('ctx', 'stn', 'ampa', hyp[0]), syn('stn', 'gpi', 'ampa', hyp[1], map ? { map } : {})] : []),
  ...(ind ? [syn('ctx', 'd2', 'ampa', ind[0]), syn('d2', 'gpe', 'gabaa', ind[1])] : []),
];
const PICK_TESTS = [
  ['no bids', [0, 0, 0], -1],
  ['one bid', [0, 10, 0], 1],
  ['two bids', [20, 10, 0], 0],
  ['two bids, other side', [0, 10, 20], 2],
  ['three bids', [5, 10, 20], 2],
  ['three bids, reordered', [10, 20, 5], 1],
];

// selectionCheck, with a pointed message when a bid with no rival is held
function pickCheck(bids, want) {
  const base = selectionCheck(bids, want);
  return (r, ctx) => {
    const out = base(r, ctx);
    if (out.fail?.id === 'jammed' && bids.filter((b) => b > 0).length === 1)
      out.fail = { id: 'jammed', text: 'A bid with no rival was held back. Nothing competes with it here, so what is holding it?' };
    return out;
  };
}

const pickOne = {
  id: '5-3',
  title: 'Pick one',
  engine: 'rate',
  client: 'Basal ganglia',
  job: 'Your release route is in place, but now cortex bids for several actions at once, and the body can do only one. Let the strongest bid through and hold the others. With no bid, nothing moves.',
  palette: { ...BG_PALETTE, max: { cells: 0, edges: 6 } },
  rules: ['inputs-excite', cortexEntersBG],
  start: { nodes: PICK_TILES, edges: pickGiven() },
  tests: PICK_TESTS.map(([name, bids, want]) => ({ name, stimulus: bidStimulus(bids), check: pickCheck(bids, want), scope: SCOPE })),
  view: null,
  hints: [
    'The direct route releases every channel that bids. The losers need holding back harder whenever a stronger bid is about.',
    'A brake that sums all the bids and presses on every channel at once: the STN, with its outputs spread wide. The indirect route through GPe helps.',
  ],
  reveal: {
    title: 'How the brain does it: focused go, diffuse stop',
    text: 'Each action has its own focused direct route, but the subthalamic nucleus, the one excitatory nucleus inside the basal ganglia, spreads its output across many channels of GPi. Every bid feeds this common brake; only the channel whose direct route is strongest gets under it. Mink described this in 1996 as a focused "go" set in a diffuse "stop", and Redgrave, Prescott and Gurney argued in 1999 that it makes the basal ganglia a central switch that picks one action at a time. The long projections are inhibitory again, except the STN\'s: in the basal ganglia "long wires excite" is the exception.',
  },
  unlocks: ['d2msn', 'gpe', 'stn'],
  notebook: [
    { id: '5-3-a',
      text: 'The STN excites the output nucleus in {0}.',
      blanks: [{ answer: 'every channel at once', options: ['every channel at once', 'one channel only'] }],
      card: { q: 'Why is the hyperdirect (STN) route a brake on every action?', a: 'The STN projects diffusely, exciting GPi across channels; only the most strongly bid channel overcomes it' } },
    { id: '5-3-b',
      text: 'With a diffuse brake in place, only the {0} bid gets through.',
      blanks: [{ answer: 'strongest', options: ['strongest', 'first', 'weakest'] }],
      card: { q: 'What do the basal ganglia do with competing bids for action, in the "central switch" view?', a: 'Select one: the strongest bid is released, the rest are held' } },
    { id: '5-3-c',
      text: 'Inside the basal ganglia, most long projections are {0}.',
      blanks: [{ answer: 'inhibitory', options: ['inhibitory', 'excitatory'] }],
      card: { q: 'Which basal ganglia projections are excitatory?', a: 'Cortex to striatum and STN, and the STN\'s outputs; the striatum, GPe and GPi/SNr are GABAergic' } },
  ],
  experiment: {
    id: '5-3-x',
    question: 'Focus the STN: each of its channels now excites only its own channel of GPi. A single bid of 10 for action 2, with no rival. What is released?',
    options: ['action 2', 'nothing', 'all three'], answer: 1,
    build: pickBuild(brakes({ map: 'topo' })),
    test: 1,
    readout(r, { m, ports }) { return [{ label: 'thalamus', value: `${hzList(m.unitHz(r, ports.thal, ...BIDS_WINDOW))} Hz` }]; },
    after: 'A focused brake presses on each channel in proportion to its own bid, so it cannot compare bids: strong enough to hold the losers, it also holds a lone winner. Selection needs a brake that every bid feeds and every channel feels.',
    card: { q: 'Why must the STN brake be diffuse for action selection?', a: 'So each channel is held by the sum of all bids; only the strongest escapes' },
  },
  reference: pickBuild(brakes()),
  wrong: [
    { name: 'no brakes', build: pickBuild([]), failId: 'two-released' },
    { name: 'focused STN', build: pickBuild(brakes({ map: null })), failId: 'jammed' },
    { name: 'brake too strong', build: pickBuild(brakes({ hyp: [3, 3] })), failId: 'jammed' },
  ],
};

// ===========================================================================
// 5-4 Gatekeeper (thalamus and its reticular nucleus)
//
// Two channels (spots in the visual field). Retina -> thalamus -> cortex is a
// relay; the TRN, the only inhibitory tile, gates it. Sleep and attention are
// inputs. Tuned (cortex Hz per channel): relay alone 36/7 to one spot but no
// attention effect; retina -> thalamus "to all" smears (21/21); sleep -> TRN ->
// thalamus closes the gate in sleep (1/1); attention needs the TRN too (see ref).

const U2 = { units: 2 };
const TH_TILES = [
  tile('pfc', 'input', 90, 80, 'attention (prefrontal)', { opts: U2, sealed: 'in' }),
  tile('eye', 'input', 90, 230, 'retina (2 spots)', { opts: U2, sealed: 'in' }),
  tile('sleep', 'input', 240, 320, 'sleep signal', { sealed: 'in' }),
  tile('trn', 'trn', 330, 120, 'TRN', { opts: U2 }),
  tile('thal', 'thal', 420, 250, 'thalamus (relay)', { opts: U2 }),
  tile('ctx', 'ctxE', 650, 170, 'visual cortex', { opts: U2 }),
];
const thBuild = (edges) => ({ nodes: TH_TILES, edges });
const RELAY = () => [syn('eye', 'thal', 'ampa', 2), syn('thal', 'ctx', 'ampa', 2)];
const SLEEPGATE = () => [syn('sleep', 'trn', 'ampa', 2), syn('trn', 'thal', 'gabaa', 2)];
const TH_REF = () => [...RELAY(), syn('sleep', 'trn', 'ampa', 2), syn('trn', 'thal', 'gabaa', 2, { map: 'all' }), syn('thal', 'trn', 'ampa', 2), syn('pfc', 'thal', 'ampa', 1)];
const thStim = ({ s = [0, 0], a = [0, 0], sl = 0 }) => ({ duration: 600, settle: 600,
  inputs: { eye: { kind: 'const', hz: 20, mask: s }, pfc: { kind: 'const', hz: 20, mask: a }, sleep: C(sl * 20) } });
const TH_SCOPE = { show: ['ctx', 'thal', 'trn'], mode: 'rate', window: [0, 600] };
const side = (i) => (i === 0 ? 'left' : 'right');

function thCheck(kind, k) {
  return (r, { m, ports }) => {
    const c = m.unitHz(r, ports.ctx, 300, 600), t = m.unitHz(r, ports.thal, 300, 600);
    const o = 1 - k;
    let fail = null, ok = true;
    if (kind === 'one') {
      if (c[k] < 15) fail = { id: 'blocked', text: `The ${side(k)} spot hardly reaches cortex. The relay must pass what the eye sees.` };
      else if (c[o] > 0.5 * c[k]) fail = { id: 'smeared', text: `A spot on the ${side(k)} lights up cortex on the ${side(o)} too. Keep the two spots apart.` };
    } else if (kind === 'attend') {
      if (c[k] < 10) fail = { id: 'blocked', text: 'The attended spot hardly reaches cortex. Attention should help it through, not shut it out.' };
      else if (c[k] < 2.5 * c[o]) fail = { id: 'unfocused', text: `Attending to the ${side(k)} spot barely changes what cortex sees: the ${side(o)} spot comes through almost as strongly.` };
    } else if (Math.max(...c) >= 3) fail = { id: 'awake', text: 'Asleep, and cortex still gets the picture. In sleep the gate should close.' };
    ok = !fail;
    return { pass: ok, fail, readouts: [
      { label: 'cortex (left / right)', value: `${hzList(c)} Hz`, ok },
      { label: 'thalamus', value: `${hzList(t)} Hz`, ok: true },
      { label: 'TRN', value: `${hzList(m.unitHz(r, ports.trn, 300, 600))} Hz`, ok: true },
    ] };
  };
}

const gatekeeper = {
  id: '5-4',
  title: 'Gatekeeper',
  engine: 'rate',
  client: 'Thalamus, visual relay',
  job: 'Pass what each eye-spot sees to visual cortex, each to its own place. When prefrontal cortex attends to one spot, cortex should see that one much more than the other. Asleep, cortex should see nothing.',
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], maps: MAPS, max: { cells: 0, edges: 8 } },
  rules: ['inputs-excite'],
  start: { nodes: TH_TILES, edges: [] },
  tests: [
    { name: 'a spot on the left', stimulus: thStim({ s: [1, 0] }), check: thCheck('one', 0), scope: TH_SCOPE },
    { name: 'a spot on the right', stimulus: thStim({ s: [0, 1] }), check: thCheck('one', 1), scope: TH_SCOPE },
    { name: 'two spots, attend left', stimulus: thStim({ s: [1, 1], a: [1, 0] }), check: thCheck('attend', 0), scope: TH_SCOPE },
    { name: 'two spots, attend right', stimulus: thStim({ s: [1, 1], a: [0, 1] }), check: thCheck('attend', 1), scope: TH_SCOPE },
    { name: 'two spots, asleep', stimulus: thStim({ s: [1, 1], sl: 1 }), check: thCheck('sleep'), scope: TH_SCOPE },
  ],
  view: null,
  hints: [
    'A relay passes everything. Gating it takes inhibition, and only one population here makes it.',
    'The reticular nucleus is a shell of inhibitory cells that relay axons pass through on their way to cortex. Drive it to close the gate; let the relay feed it, and a busy channel quietens the others.',
  ],
  reveal: {
    title: 'How the brain does it: the thalamic gate',
    text: 'Nearly all sensory input reaches cortex through a thalamic relay, and relay axons give off branches to the thalamic reticular nucleus (TRN), a thin shell of inhibitory cells that inhibits the relay in return. Crick proposed in 1984 that the TRN acts as an attentional searchlight; recordings in monkeys (McAlonan, Cavanaugh and Wurtz, 2008) and mice (Halassa\'s lab, from 2015) found that attention changes TRN firing, and with it what the relay passes. In sleep the TRN drives spindles, 11 to 15 Hz bursts during which little sensory input gets through. The "sleep signal" is the game\'s stand-in: in the brain, sleep comes mostly from withdrawing brainstem acetylcholine and noradrenaline, which tips relay and TRN cells into burst mode.',
  },
  unlocks: ['thal', 'trn'],
  notebook: [
    { id: '5-4-a',
      text: 'The thalamic reticular nucleus is a shell of {0} cells around the relay.',
      blanks: [{ answer: 'inhibitory', options: ['inhibitory', 'excitatory', 'dopamine'] }],
      card: { q: 'What is the thalamic reticular nucleus (TRN)?', a: 'A thin shell of GABAergic cells around the thalamus; relay and cortical axons excite it, and it inhibits the relay' } },
    { id: '5-4-b',
      text: 'Attention can boost the attended input as early as the {0}.',
      blanks: [{ answer: 'thalamus', options: ['thalamus', 'retina', 'motor cortex'] }],
      card: { q: 'How can attention act before cortex?', a: 'Through the TRN: top-down input shifts its inhibition so the thalamus passes attended inputs and suppresses others' } },
    { id: '5-4-c',
      text: 'In sleep the reticular nucleus drives {0}, and little input reaches cortex.',
      blanks: [{ answer: 'spindles', options: ['spindles', 'gamma', 'theta'] }],
      card: { q: 'Which sleep rhythm does the TRN generate, and at what frequency?', a: 'Sleep spindles, ~11-15 Hz' } },
  ],
  experiment: {
    id: '5-4-x',
    question: 'Cut the branches from the relay to the reticular nucleus, so it hears only the sleep signal. Two spots, attend left: what does cortex see?',
    options: ['the left spot much more than the right', 'the left spot only a little more', 'nothing'], answer: 1,
    build: thBuild(TH_REF().filter((e) => e.id !== 'thal-trn')),
    test: 2,
    readout(r, { m, ports }) { return [{ label: 'cortex (left / right)', value: `${hzList(m.unitHz(r, ports.ctx, 300, 600))} Hz` }]; },
    after: 'Attention alone nudges the left channel up a little, but without the relay\'s branches the TRN cannot press harder on the losing channel. The searchlight works by competition through the reticular shell.',
    card: { q: 'Which connection lets thalamic channels compete through the TRN?', a: 'Relay axon branches excite TRN cells, which inhibit neighbouring relay channels' },
  },
  reference: thBuild(TH_REF()),
  wrong: [
    { name: 'relay only', build: thBuild(RELAY()), failId: 'unfocused' },
    { name: 'relay and sleep gate', build: thBuild([...RELAY(), ...SLEEPGATE()]), failId: 'unfocused' },
    { name: 'relay to all', build: thBuild([syn('eye', 'thal', 'ampa', 2, { map: 'all' }), syn('thal', 'ctx', 'ampa', 2), ...SLEEPGATE()]), failId: 'smeared' },
  ],
};

// ===========================================================================
// 5-5 Blink in time (cerebellum, eyeblink conditioning)
//
// All new synapses strength 2 ('weights'). Given: mossy fibres (tone -> granule),
// the interneurons' feed-forward inhibition, Purkinje -> deep nucleus. The player
// wires the parallel fibres (with a rule), the puff to the olive and the climbing
// fibre. Tone 100-700 ms; puff 50 ms at 100 + interval; 8 pairings, then the tone
// alone. Reference, deep-nucleus Hz in 50 ms bins from 100 ms: interval 200 peaks
// ~16 Hz at 250-300 ms after the tone, interval 400 at 450-500 (both ~50 ms
// late); naive and unpaired stay at 1-2 Hz. Strength 3 everywhere silences the
// Purkinje cells, which is why strength 2 is fixed. ~60-170 ms a test.

const CB_TILES = [
  tile('tone', 'input', 80, 190, 'tone', { sealed: 'in' }),
  tile('puff', 'input', 80, 320, 'air puff', { sealed: 'in' }),
  tile('gr', 'granule', 230, 190, 'granule cells'),
  tile('mli', 'mli', 370, 80, 'interneurons'),
  tile('pc', 'purkinje', 530, 110, 'Purkinje cells'),
  tile('io', 'io', 380, 320, 'inferior olive'),
  tile('dcn', 'dcn', 670, 240, 'deep nucleus (blink)', { sealed: 'out' }),
];
const cbGiven = () => fix([syn('tone', 'gr', 'ampa', 2), syn('gr', 'mli', 'ampa', 2), syn('mli', 'pc', 'gabaa', 2), syn('pc', 'dcn', 'gabaa', 2)]);
const cbBuild = (edges, given = cbGiven()) => ({ nodes: CB_TILES, edges: [...given, ...edges] });
const CB_REF = (rule = 'cf') => [syn('gr', 'pc', 'ampa', 2, { rule }), syn('puff', 'io', 'ampa', 2), syn('io', 'pc', 'ampa', 2)];
const TONE = C(20, 100, 700);
const cbStim = (interval, paired = true) => ({ duration: 700, inputs: { tone: TONE },
  train: { trials: 8, duration: 700, inputs: { ...(paired ? { tone: TONE } : {}), puff: C(20, 100 + interval, 150 + interval) } } });
const CB_SCOPE = { show: ['dcn', 'pc', 'io'], mode: 'rate', window: [0, 700] };

// the blink: the deep nucleus's strongest 50 ms bin from 100 to 500 ms after the tone
// (later bins see the end of the granule time base)
function blinkOf(r, m, id) {
  let best = 0, at = 0;
  for (let t = 200; t <= 550; t += 25) { const hz = m.hz(r, id, t, t + 50); if (hz > best) { best = hz; at = t + 25 - 100; } }
  return { hz: best, at };
}
function cbCheck(interval) {
  return (r, { m, ports }) => {
    const b = blinkOf(r, m, ports.dcn), early = m.hz(r, ports.dcn, 150, 250);
    const blinked = b.hz >= 8;
    let fail = null;
    if (early >= 5) fail = { id: 'always-shut', text: 'The eyelid is half shut from the moment the tone starts. It should stay open until just before the puff, and only once it has learned when that is.' };
    else if (interval == null) {
      if (blinked) fail = { id: 'jumpy', text: 'The eye closed to a tone that has never come before a puff. Only a tone that predicts the puff should do that.' };
    } else if (!blinked) fail = { id: 'no-blink', text: 'After the pairings the tone still brings no blink: nothing was learned, or the deep nucleus is never set free.' };
    else if (Math.abs(b.at - interval) > 125) fail = { id: 'mistimed', text: `The eye closes, but at ${b.at} ms, not near the puff at ${interval} ms. The blink has to be timed.` };
    return { pass: !fail, fail, readouts: [
      { label: 'puff came at', value: interval == null ? 'never with the tone' : `${interval} ms`, ok: true },
      { label: 'blink', value: blinked ? `${r0(b.hz)} Hz at ${b.at} ms` : `none (${r0(b.hz)} Hz)`, ok: !fail },
      { label: 'eyelid early in the tone', value: `${r0(early)} Hz`, ok: early < 5 },
      { label: 'Purkinje, lowest', value: `${r0(Math.min(...[200, 300, 400, 500].map((t) => m.hz(r, ports.pc, t, t + 50))))} Hz`, ok: true },
    ] };
  };
}

const blinkInTime = {
  id: '5-5',
  title: 'Blink in time',
  engine: 'rate',
  client: 'Cerebellum',
  job: 'A tone, then a puff of air in the eye. After a few pairings the eye should close on the tone alone, just before the puff would arrive, whether the puff came early or late. A tone that never came before a puff should do nothing.',
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: ['hebb', 'cf'], delays: [], drugs: [], max: { cells: 0, edges: 5 }, strength: 2 },
  rules: ['weights', 'inputs-excite'],
  start: { nodes: CB_TILES, edges: cbGiven() },
  tests: [
    { name: 'puff 200 ms after the tone', stimulus: cbStim(200), check: cbCheck(200), scope: CB_SCOPE },
    { name: 'puff 400 ms after the tone', stimulus: cbStim(400), check: cbCheck(400), scope: CB_SCOPE },
    { name: 'puffs without the tone', stimulus: cbStim(200, false), check: cbCheck(null), scope: CB_SCOPE },
  ],
  view: null,
  hints: [
    'The deep nucleus can only fire when the Purkinje cells above it fall silent. Something must teach them when to pause, and something must say when they got it wrong.',
    'The climbing fibre from the inferior olive carries the error. Parallel-fibre synapses that were active just before it should weaken: the climbing-fibre rule.',
  ],
  reveal: {
    title: 'How the brain does it: Marr, Albus and the eyeblink',
    text: 'Mossy fibres bring the tone to the granule cells, the most numerous neurons in the brain, whose parallel fibres cross thousands of Purkinje cells; different granule cells are thought to be active at different delays after the tone, giving a time base. The puff drives the inferior olive, whose climbing fibre fires its Purkinje cell with an unmistakable complex spike: the error signal. Parallel-fibre synapses active just before it weaken (long-term depression, found by Ito in the early 1980s), so after training the Purkinje cells pause before the puff and release the deep nucleus, which closes the eye. Marr (1969) and Albus (1971) predicted this; Thompson\'s lab traced the circuit in rabbits. A real rabbit needs hundreds of pairings over days, not eight. And Purkinje cells are inhibitory cells with long axons: another exception to "long wires excite".',
  },
  unlocks: ['granule', 'mli', 'purkinje', 'io', 'dcn', 'cf'],
  notebook: [
    { id: '5-5-a',
      text: 'The climbing fibre from the inferior olive carries {0}.',
      blanks: [{ answer: 'the error', options: ['the error', 'the tone', 'the blink command'] }],
      card: { q: 'What does the climbing fibre carry?', a: 'An error (teaching) signal from the inferior olive, as complex spikes at ~1 Hz' } },
    { id: '5-5-b',
      text: 'In cerebellar learning, parallel-fibre synapses active just before the error {0}.',
      blanks: [{ answer: 'weaken', options: ['weaken', 'strengthen', 'stay the same'] }],
      card: { q: 'Which synapse changes in cerebellar learning, and which way?', a: 'Parallel fibre to Purkinje cell: it weakens (LTD) when active just before climbing-fibre input' } },
    { id: '5-5-c',
      text: 'Purkinje cells fire {0} and inhibit the deep nuclei; a pause sets them free.',
      blanks: [{ answer: 'all the time', options: ['all the time', 'only when learning', 'only after a puff'] }],
      card: { q: 'What do Purkinje cells do at rest?', a: 'Fire tonically (simple spikes, ~50-100 Hz), inhibiting the deep cerebellar nuclei' } },
    { id: '5-5-d',
      text: 'A rabbit learns a timed blink in {0} pairings.',
      blanks: [{ answer: 'hundreds of', options: ['a handful of', 'hundreds of', 'millions of'] }],
      card: { q: 'How long does eyeblink conditioning take?', a: 'Hundreds of tone-puff pairings, over several days' } },
  ],
  experiment: {
    id: '5-5-x',
    question: 'Remove the interneurons\' inhibition of the Purkinje cells, and train as before with the puff at 200 ms. The eye…',
    options: ['blinks on time as before', 'never blinks', 'stays shut the whole time'], answer: 1,
    build: cbBuild(CB_REF(), fix([syn('tone', 'gr', 'ampa', 2), syn('pc', 'dcn', 'gabaa', 2)])),
    test: 0,
    readout(r, { m, ports }) { const b = blinkOf(r, m, ports.dcn); return [{ label: 'deep nucleus, highest', value: `${r0(b.hz)} Hz` }, { label: 'Purkinje', value: `${r0(m.hz(r, ports.pc, 200, 600))} Hz` }]; },
    after: 'The parallel fibres drive the Purkinje cells so hard that even after learning they never pause enough, and the deep nucleus stays shut. The interneurons, driven by the same parallel fibres, keep Purkinje cells in a range where a pause can matter.',
    card: { q: 'What do the cerebellar basket and stellate cells do?', a: 'Feed-forward inhibition of Purkinje cells, driven by the same parallel fibres' },
  },
  reference: cbBuild(CB_REF()),
  wrong: [
    { name: 'no learning rule', build: cbBuild(CB_REF('none')), failId: 'always-shut' },
    { name: 'puff straight to the deep nucleus', build: cbBuild([syn('gr', 'pc', 'ampa', 2), syn('puff', 'dcn', 'ampa', 2)]), failId: 'always-shut' },
    { name: 'the olive never hears the puff', build: cbBuild([syn('gr', 'pc', 'ampa', 2, { rule: 'cf' }), syn('io', 'pc', 'ampa', 2)]), failId: 'no-blink' },
    { name: 'Hebbian parallel fibres', build: cbBuild(CB_REF('hebb')), failId: 'always-shut' },
  ],
};

// ===========================================================================
// 5-6 Remember the place (hippocampus CA3)
//
// Eight pattern elements. Given: entorhinal cortex -> CA3 (strength 3, matched)
// and the basket cells' loop (CA3 -> inh 1, inh -> CA3 2), the fiddly part:
// recall works only from about (1,1) to (1,2) of these strengths. The player adds
// CA3 -> CA3 with the Hebbian rule (strength 1, 'weights'). Reference: cue half
// of a stored place -> the rest at ~22 Hz (cue units ~59), others 0. A "matched"
// self-loop latches the last place on; no rule, or learning on the entorhinal
// input, completes nothing.
//
// The dentate gyrus is not a level: in this engine (means over sources, random
// maps of 2-3 sources) a sparse dentate separates near-twin places only to a
// cosine of ~0.5 against ~0.8 without it, too thin a margin to test. It is in
// the reveal and a card.

const U8 = { units: 8 };
const HC_TILES = [
  tile('ec', 'input', 100, 190, 'entorhinal cortex', { opts: U8, sealed: 'in' }),
  tile('ca3', 'ca3', 380, 150, 'CA3', { opts: U8 }),
  tile('inh', 'ctxI', 560, 290, 'basket cells'),
];
const hcGiven = (inh = true) => fix([syn('ec', 'ca3', 'ampa', 3), ...(inh ? [syn('ca3', 'inh', 'ampa', 1), syn('inh', 'ca3', 'gabaa', 2)] : [])]);
const hcBuild = (edges, given = hcGiven()) => ({ nodes: HC_TILES, edges: [...given, ...edges] });
const HC_REF = (extra = {}) => [syn('ca3', 'ca3', 'ampa', 1, { rule: 'hebb', ...extra })];
const PLACE_A = [0, 1, 2, 3], PLACE_B = [4, 5, 6, 7];
const hcStim = (stored, cue) => ({ duration: 1400, learn: [[0, 900]],
  inputs: { ec: { kind: 'pattern', hz: 20, steps: [{ start: 100, end: 300, on: stored }, { start: 1000, end: 1400, on: cue }] } } });
const HC_SCOPE = { show: ['ca3', 'ec', 'inh'], mode: 'rate', window: [0, 1400] };
const els = (a) => a.map((i) => i + 1).join(', ');

// expect: the units that should come back (not cued); quiet: units that must stay silent
function hcCheck(cue, expect, quiet) {
  return (r, { m, ports }) => {
    const u = m.unitHz(r, ports.ca3, 1200, 1400), between = Math.max(...m.unitHz(r, ports.ca3, 600, 900));
    const back = expect.map((i) => u[i]), stray = quiet.map((i) => u[i]);
    let fail = null;
    if (between > 5) fail = { id: 'stuck', text: 'After the place was shown, CA3 kept firing it long after it had gone. A memory should wait to be cued, not stay switched on.' };
    else if (expect.length && Math.min(...back) < 10) fail = { id: 'no-recall', text: 'The cue came back as itself and nothing more: the rest of the place stayed silent.' };
    else if (Math.max(...stray) >= 3) fail = { id: expect.length ? 'intrusion' : 'false-memory',
      text: expect.length ? 'Elements that were never part of the place fired along with it.' : 'Half of a place never shown brought back its other half. Only what was stored should come back.' };
    return { pass: !fail, fail, readouts: [
      { label: 'cued elements', value: els(cue), ok: true },
      ...(expect.length ? [{ label: `recalled (${els(expect)})`, value: `${hzList(back)} Hz`, ok: !fail || fail.id === 'intrusion' }] : []),
      { label: 'should stay quiet', value: `${hzList(stray)} Hz`, ok: !fail || fail.id === 'no-recall' },
      { label: 'CA3 before the cue', value: `${r0(between)} Hz`, ok: between <= 5 },
    ] };
  };
}

const rememberThePlace = {
  id: '5-6',
  title: 'Remember the place',
  engine: 'rate',
  client: 'Hippocampus, CA3',
  job: 'The entorhinal cortex shows CA3 a place once, as a pattern of eight elements. Later it offers half of that pattern. Bring back the other half, and nothing else. Half of a place never shown should bring back nothing.',
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: ['hebb', 'antihebb'], delays: [], drugs: [], maps: MAPS, max: { cells: 0, edges: 3 }, strength: 1 },
  rules: ['weights', 'inputs-excite'],
  start: { nodes: HC_TILES, edges: hcGiven() },
  tests: [
    { name: 'place A, then half of it', stimulus: hcStim(PLACE_A, [0, 1]), check: hcCheck([0, 1], [2, 3], [4, 5, 6, 7]), scope: HC_SCOPE },
    { name: 'place B, then the other half of it', stimulus: hcStim(PLACE_B, [6, 7]), check: hcCheck([6, 7], [4, 5], [0, 1, 2, 3]), scope: HC_SCOPE },
    { name: 'place B, then half of A', stimulus: hcStim(PLACE_B, [0, 1]), check: hcCheck([0, 1], [], [2, 3, 4, 5, 6, 7]), scope: HC_SCOPE },
  ],
  view: null,
  hints: [
    'One showing has to be enough, and half the place must bring back the rest. The elements of a place have to come to excite one another.',
    'Recurrent collaterals: CA3 cells excite each other, and a fast Hebbian rule binds those that fired together. Each element must be able to reach every other.',
  ],
  reveal: {
    title: 'How the brain does it: CA3, a memory that completes itself',
    text: 'CA3 pyramidal cells excite one another through dense recurrent collaterals whose synapses strengthen when both sides fire together, so one experience can be stored at once and a fragment brings back the whole: pattern completion, proposed by Marr in 1971 and impaired in mice whose CA3 synapses cannot change (Nakazawa and colleagues, 2002). Patient H.M., who lost both medial temporal lobes in 1953, could no longer form new memories of events, though his skills and older memories remained. The level gave you two things free. The inhibition works only in a narrow band: too little and CA3 ignites, as it does in seizures; too much and the fragment cannot complete. And your two places shared nothing: before CA3, the dentate gyrus recodes similar experiences into sparse, distinct codes (pattern separation), so two near-identical places are not stored as one.',
  },
  unlocks: ['ca3', 'dg', 'hebb'],
  notebook: [
    { id: '5-6-a',
      text: 'CA3\'s recurrent connections let {0} of a stored pattern bring back the whole.',
      blanks: [{ answer: 'a fragment', options: ['a fragment', 'only all', 'a different pattern'] }],
      card: { q: 'What are CA3\'s recurrent connections for?', a: 'Pattern completion: store an episode in one go, recall it from a partial cue' } },
    { id: '5-6-b',
      text: 'The dentate gyrus turns similar inputs into {0} codes before CA3 stores them.',
      blanks: [{ answer: 'sparse, distinct', options: ['sparse, distinct', 'dense, similar', 'identical'] }],
      card: { q: 'What does the dentate gyrus do?', a: 'Pattern separation: recodes similar inputs as sparse, distinct patterns, so CA3 stores them apart' } },
    { id: '5-6-c',
      text: 'With too little inhibition, a recurrent network like CA3 {0}.',
      blanks: [{ answer: 'ignites', options: ['ignites', 'forgets', 'goes silent'] }],
      card: { q: 'What does inhibition do for CA3 recall?', a: 'Too little and recurrent excitation ignites the network (seizure-like); too much and a cue cannot complete the pattern' } },
    { id: '5-6-d',
      text: 'After losing both hippocampi, H.M. could not form new memories of {0}.',
      blanks: [{ answer: 'events', options: ['events', 'motor skills'] }],
      card: { q: 'What did patient H.M. lose after his 1953 surgery?', a: 'The ability to form new episodic (declarative) memories; skills and older memories were spared' } },
  ],
  experiment: {
    id: '5-6-x',
    question: 'Silence the basket cells, then store place A and cue half of it as before. CA3…',
    options: ['brings back place A', 'brings back nothing', 'fires everywhere'], answer: 2,
    build: hcBuild(HC_REF(), hcGiven(false)),
    test: 0,
    readout(r, { m, ports }) { return [{ label: 'CA3 elements', value: `${hzList(m.unitHz(r, ports.ca3, 1200, 1400))} Hz` }]; },
    after: 'Without inhibition, the recurrent excitation that completes a pattern spreads to every element and runs to the ceiling: one reason the hippocampus is a common seat of epileptic seizures.',
    card: { q: 'Why is CA3 prone to seizure-like activity?', a: 'Dense recurrent excitation; only inhibition keeps it from igniting' },
  },
  reference: hcBuild(HC_REF()),
  wrong: [
    { name: 'recurrent, no rule', build: hcBuild(HC_REF({ rule: 'none' })), failId: 'no-recall' },
    { name: 'recurrent, matched', build: hcBuild(HC_REF({ map: 'topo' })), failId: 'stuck' },
    { name: 'recurrent, anti-Hebbian', build: hcBuild(HC_REF({ rule: 'antihebb' })), failId: 'no-recall' },
  ],
};

export default {
  chapter: {
    n: 5,
    title: 'Canonical circuits',
    intro: 'Each tile is now a population of thousands of cells, and the scope shows their rates. Some nuclei are always on, holding their targets down until something releases them. The same few designs recur, each solving one problem.',
    rule: 'The genome cannot name every synapse. You wire populations by rule.',
  },
  levels: [holdSteady, letOneThrough, pickOne, gatekeeper, blinkInTime, rememberThePlace],
};
