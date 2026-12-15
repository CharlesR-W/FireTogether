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

import { RULES } from '../engine/rate.js';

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

const BG_PALETTE = { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], maps: MAPS };

// the player's (and the level's) edges from one tile to another
const edgesOf = (build, from, to) => (build?.edges || []).filter((e) => e.from === from && e.to === to);
const has = (build, from, to) => edgesOf(build, from, to).length > 0;
const mapOf = (e) => e?.map || 'topo';
const noTick = (rs, labels) => rs.map((x) => (labels.includes(x.label) ? { label: x.label, value: x.value } : x));

// ===========================================================================
// 5-1 Hold steady (balanced cortex)
//
// E -> E is given at strength 3: on its own it runs away. The player adds the
// drive and the loop with the interneurons. Passing builds (s51 sweep, 0-3 each):
// in->E 2 with E->I / I->E 2/3, 3/2 or 3/3; in->E 3 with 2/3 or 3/3; in->E 1 3/2;
// 2/2 runs away. Feedforward in->I 1 passes beside in->E 2 (3/2) or 3; in->I 2
// silences the pyramidal cells. Runaway = pinned near the 150 Hz ctxE ceiling
// (engine flag) or a peak at 90% of it; the probe (10 Hz) must leave them >= 1 Hz.
// Every passing build shows the paradox in the second test (I falls when the
// probe drives it); the experiment removes E -> E and I rises instead.

const EI_TILES = [
  tile('in', 'input', 90, 150, 'thalamic drive', { sealed: 'in' }),
  tile('pr', 'input', 90, 300, 'extra drive to I', { sealed: true }),
  tile('E', 'ctxE', 340, 110, 'pyramidal cells'),
  tile('I', 'ctxI', 560, 250, 'interneurons'),
];
const eiGiven = () => fix([syn('E', 'E', 'ampa', 3), syn('pr', 'I', 'ampa', 1)]);
const eiBuild = (edges) => ({ nodes: EI_TILES, edges: [...eiGiven(), ...edges] });
const EI_REF = () => [syn('in', 'E', 'ampa', 2), syn('E', 'I', 'ampa', 3), syn('I', 'E', 'gabaa', 3)];
const EI_STEPS = [[2, 0, 500], [6, 500, 1000], [20, 1000, 1500]];
const EI_SCOPE = { show: ['E', 'I'], mode: 'rate', window: [0, 1500] };
const E_MAX = 150, KEEP = 1; // the ctxE ceiling (populations.js); the least the pyramidal cells may fall to in test 2
const runaway = (r, m, id) => (r.flags.runawayNodes || []).includes(id) || m.peakHz(r, id) >= 0.9 * E_MAX;

function eiFail(kind, build, iHz) {
  if (kind === 'runaway') {
    const text = !has(build, 'I', 'E') ? `The pyramidal cells ran up to their ${E_MAX} Hz ceiling. Their excitation of one another feeds on itself, and nothing inhibits them.`
      : !has(build, 'E', 'I') ? `The pyramidal cells ran up to their ${E_MAX} Hz ceiling. The interneurons inhibit them, but nothing tells the interneurons how active the pyramidal cells are, so the inhibition does not grow as the excitation does.`
        : `The pyramidal cells ran up to their ${E_MAX} Hz ceiling. The interneurons push back, but less than the pyramidal cells excite one another.`;
    return { id: 'runaway', text };
  }
  const text = !has(build, 'in', 'E') ? 'The pyramidal cells stay nearly silent even under strong drive: the drive never reaches them.'
    : has(build, 'in', 'I') ? `The pyramidal cells stay nearly silent even under strong drive. Here the drive excites the interneurons directly as well (${r0(iHz)} Hz), and at this strength their inhibition outweighs the drive's excitation of the pyramidal cells. In this model, feedforward inhibition has to stay weaker than the direct excitation it comes with.`
      : 'The pyramidal cells stay nearly silent even under strong drive: the inhibition holds them down harder than the drive lifts them.';
  return { id: 'silent', text };
}

const holdSteady = {
  id: '5-1',
  title: 'Hold steady',
  engine: 'rate',
  client: 'Neocortex, layer 2/3',
  job: 'The thalamus drives this patch of cortex weakly, then harder, then hard. Its pyramidal cells already excite one another strongly. Make their rate follow the drive, each step at least half as high again as the last and at least 5 Hz at the top, without running up to their ceiling (150 Hz in this model). In the second test the interneurons get extra drive of their own, and the patch must hold: no runaway, and the pyramidal cells still firing at 1 Hz or more. Watch what the interneurons themselves do.',
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 0, edges: 6 } },
  rules: ['inputs-excite'],
  start: { nodes: EI_TILES, edges: eiGiven() },
  tests: [
    { name: 'rising drive',
      stimulus: { duration: 1500, settle: 600, inputs: { in: { kind: 'rate', points: EI_STEPS.flatMap(([hz, a, b]) => [[a, hz], [b - 0.01, hz]]) } } },
      check(r, { m, ports, build }) {
        const e = EI_STEPS.map(([, a, b]) => m.hz(r, ports.E, b - 200, b));
        const i = EI_STEPS.map(([, a, b]) => m.hz(r, ports.I, b - 200, b));
        const rising = e[1] > 1.5 * e[0] && e[2] > 1.5 * e[1];
        let fail = null;
        if (runaway(r, m, ports.E)) fail = eiFail('runaway', build);
        else if (e[2] < 5) fail = eiFail('silent', build, i[2]);
        else if (!rising) fail = { id: 'flat', text: `The pyramidal rate barely follows the drive (${e.map((x) => x.toFixed(1)).join(', ')} Hz): each step should be at least half as high again as the last.` };
        return { pass: !fail, fail, readouts: [
          { label: 'pyramidal (low / mid / high)', value: `${e.map((x) => x.toFixed(1)).join(' / ')} Hz`, ok: !fail },
          { label: 'interneurons (low / mid / high)', value: `${i.map(r0).join(' / ')} Hz` },
          { label: `pyramidal peak (ceiling ${E_MAX})`, value: `${r0(m.peakHz(r, ports.E))} Hz` },
        ] };
      },
      scope: EI_SCOPE },
    { name: 'extra drive to the interneurons',
      stimulus: { duration: 1000, settle: 600, inputs: { in: C(20), pr: C(10, 500) } },
      check(r, { m, ports, build }) {
        const Ib = m.hz(r, ports.I, 300, 500), Ia = m.hz(r, ports.I, 800, 1000);
        const Eb = m.hz(r, ports.E, 300, 500), Ea = m.hz(r, ports.E, 800, 1000);
        let fail = null;
        if (runaway(r, m, ports.E)) fail = eiFail('runaway', build);
        else if (Eb < 5) fail = eiFail('silent', build, Ib);
        else if (Ea < KEEP) fail = { id: 'silenced', text: `The extra drive to the interneurons silences the pyramidal cells (${Eb.toFixed(1)} → ${Ea.toFixed(1)} Hz); they should keep firing at ${KEEP} Hz or more. The inhibition is strong for the drive the pyramidal cells get.` };
        return { pass: !fail, fail, readouts: [
          { label: `pyramidal: before → with extra drive (${KEEP} Hz or more)`, value: `${Eb.toFixed(1)} → ${Ea.toFixed(1)} Hz`, ok: !fail },
          { label: 'interneurons: before → with extra drive', value: `${r0(Ib)} → ${r0(Ia)} Hz` },
          { label: `pyramidal peak (ceiling ${E_MAX})`, value: `${r0(m.peakHz(r, ports.E))} Hz` },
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
    text: 'In much of cortex, recurrent excitation is strong enough that on its own it would run away; fast interneurons that track the pyramidal rate hold it, and excitation and inhibition rise together with the input. Such a network is called inhibition-stabilised. Tsodyks and colleagues predicted in 1997 the odd thing in your second test: drive the interneurons harder and they end up firing less, because the pyramidal cells that drive them fall further. Ozeki, Ferster and colleagues found the signature in cat visual cortex in 2009, and optogenetic tests suggest it is widespread. Real cortex also has feedforward inhibition: thalamic input excites the interneurons, often more strongly than the pyramidal cells, and their inhibition follows within milliseconds, sharpening timing. This rate model does not resolve timing that fine, so here strong feedforward inhibition only silences the patch. No one tunes the balance by hand: inhibitory synapses are themselves plastic, and are thought to find it from local signals.',
  },
  unlocks: ['ctxE', 'ctxI'],
  notebook: [
    { id: '5-1-a',
      text: 'In a cortex with strong recurrent excitation, extra steady drive to the interneurons makes their own rate {0}.',
      blanks: [{ answer: 'fall', options: ['fall', 'rise', 'stay the same'] }],
      card: { q: 'In an inhibition-stabilised network, what happens to the interneurons\' rate if you drive them harder?', a: 'It falls (the paradoxical effect): excitation drops and takes their input with it' } },
    { id: '5-1-b', told: true,
      text: 'A network whose excitation would run away on its own, but is held by fast feedback inhibition, is called {0}.',
      blanks: [{ answer: 'inhibition-stabilised', options: ['inhibition-stabilised', 'feedforward', 'disinhibited'] }],
      card: { q: 'What does "inhibition-stabilised" mean?', a: 'Recurrent excitation alone would be unstable; fast feedback inhibition holds it' } },
    { id: '5-1-c',
      text: 'As the drive grows, the pyramidal cells and the interneurons {0}.',
      blanks: [{ answer: 'rise together', options: ['rise together', 'trade off', 'stay fixed'] }],
      card: { q: 'As drive to a balanced cortical patch rises, what do excitation and inhibition do?', a: 'Rise together, roughly in proportion' } },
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
    after: 'Without recurrent excitation the interneurons simply fire more when pushed, as you would expect. In this model the paradoxical fall happens only when the pyramidal cells would run away without them, which is why experimenters look for it.',
    card: { q: 'In a simple model of pyramidal cells and interneurons, how can you tell if it is inhibition-stabilised?', a: 'Drive the interneurons gently: if their steady rate falls, it is. In cortex the result depends on which cells are driven' },
  },
  reference: eiBuild(EI_REF()),
  wrong: [
    { name: 'excitation only', build: eiBuild([syn('in', 'E', 'ampa', 2)]), failId: 'runaway' },
    { name: 'the loop at default strength', build: eiBuild([syn('in', 'E', 'ampa', 2), syn('E', 'I', 'ampa', 2), syn('I', 'E', 'gabaa', 2)]), failId: 'runaway' },
    { name: 'the loop, and the drive onto the interneurons too', build: eiBuild([...EI_REF(), syn('in', 'I', 'ampa', 2)]), failId: 'silent' },
  ],
};

// ===========================================================================
// 5-2 Let one through (release by disinhibition)
//
// Tiles: cortex, dopamine cells, D1 striatum, GPi, thalamus. Given: GPi holds the
// thalamus (gabaa 3), dopamine reaches D1. Bids are 11 Hz (not 10, so that no
// common build releases at exactly the bid's rate): at that rate cortex
// exciting the thalamus directly (even at strength 3) cannot outweigh the hold,
// which is the level's decision (excite, or lift the hold). Thalamus Hz for a bid
// of 11: ctx->d1 / d1->gpi 2/2 13, 2/3 15, 3/2 15, 3/1 15, 1/3 1, 1/1 0; a
// whisper of 4 releases only at 3/3. ctx->thal 3: 1 Hz (it releases at 15-20).

const RELEASE_TILES = bgTiles().filter((n) => ['ctx', 'snc', 'd1', 'gpi', 'thal'].includes(n.id));
const releaseGiven = () => fix([syn('gpi', 'thal', 'gabaa', 3), syn('snc', 'd1', 'd1', 2)]);
const releaseBuild = (edges, tiles = RELEASE_TILES) => ({ nodes: tiles, edges: [...releaseGiven(), ...edges] });

function releaseCheck(bids, want) {
  return (r, { m, ports, build }) => {
    const [t0, t1] = BIDS_WINDOW;
    const th = m.unitHz(r, ports.thal, t0, t1), gpi = m.unitHz(r, ports.gpi, t0, t1), d1 = m.unitHz(r, ports.d1, t0, t1);
    const rel = m.activeUnits(th, 5);
    const ok = rel.length === want.length && want.every((w) => rel.includes(w));
    let fail = null;
    const held = want.find((w) => !rel.includes(w));
    if (!want.length && rel.length && Math.max(...bids) === 0) fail = { id: 'unheld', text: 'With no bid at all, an action got through. The thalamus should stay held until cortex asks.' };
    else if (!want.length && rel.length) fail = { id: 'twitchy', text: `A whisper of a bid got through (the striatal cells fired ${r0(Math.max(...d1))} Hz). Cortex murmurs all the time; only a real bid should open anything.` };
    else if (held != null) {
      const a = `action ${held + 1}`;
      if (has(build, 'ctx', 'thal')) fail = { id: 'pushed', text: `Cortex excites the thalamus directly, but GPi's steady inhibition outweighs it: ${a} fires only ${r0(th[held])} Hz. Pushing on a held cell does not free it.` };
      else if (has(build, 'ctx', 'gpi')) fail = { id: 'tightened', text: `Cortex excites GPi, and GPi holds the thalamus: the bid tightened the hold it should lift (GPi ${r0(gpi[held])} Hz in that channel).` };
      else if (edgesOf(build, 'ctx', 'd1').some((e) => mapOf(e) !== 'topo')) fail = { id: 'jammed', text: `Cortex bid, but ${a} stayed held (GPi ${r0(gpi[held])} Hz there). The bid reaches the striatum spread across every channel, not matched to its own, so the striatal cells in that channel get only a share of it.` };
      else if (edgesOf(build, 'd1', 'gpi').some((e) => mapOf(e) !== 'topo')) fail = { id: 'jammed', text: `Cortex bid, but ${a} stayed held (GPi ${r0(gpi[held])} Hz there). The striatal cells in that channel fire, but their inhibition is spread across every channel of GPi, so each channel gets only a share of it.` };
      else if (has(build, 'ctx', 'd1') && d1[held] < 1) fail = { id: 'jammed', text: `Cortex bid, but ${a} stayed held: the striatal cells in that channel stay silent, so the bid never gets past them.` };
      else fail = { id: 'jammed', text: `Cortex bid, but ${a} stayed held: GPi in that channel still fires ${r0(gpi[held])} Hz. Something has to quieten it there.` };
    } else if (!ok) fail = { id: 'smeared', text: `A bid in one channel released others that never bid. Keep the channels apart${[...edgesOf(build, 'ctx', 'd1'), ...edgesOf(build, 'd1', 'gpi')].some((e) => mapOf(e) !== 'topo') ? ': here a connection reaches every channel instead of its own' : ''}.` };
    return { pass: !fail, fail, readouts: [
      { label: 'bids', value: `${bids.join(' / ')} Hz` },
      { label: 'released', value: rel.length ? rel.map(chan).join(', ') : 'none', ok },
      { label: 'thalamus', value: `${hzList(th)} Hz`, ok },
      { label: 'GPi', value: `${hzList(gpi)} Hz` },
      { label: 'striatum D1', value: `${hzList(d1)} Hz` },
    ] };
  };
}
const RELEASE_SCOPE = { show: ['thal', 'gpi', 'd1'], mode: 'rate', window: [0, 800] };
const RELEASE_TESTS = [
  ['no bid', [0, 0, 0], []],
  ['a bid for action 2', [0, 11, 0], [1]],
  ['a bid for action 1', [11, 0, 0], [0]],
  ['bids for actions 1 and 3', [11, 0, 11], [0, 2]],
  ['a whisper for action 2', [0, 4, 0], []],
];

const letOneThrough = {
  id: '5-2',
  title: 'Let one through',
  engine: 'rate',
  client: 'Basal ganglia',
  job: 'The motor thalamus has a steady drive of its own and would fire if nothing held it. The output nucleus, GPi, fires all the time and holds every channel of it, and so every action, shut. When cortex bids for an action (11 Hz on its line), open that action and no other; a whisper (4 Hz) should open nothing. An action is open when its channel of the thalamus fires at 5 Hz or more.',
  palette: { ...BG_PALETTE, max: { cells: 0, edges: 4 } },
  rules: ['inputs-excite'],
  start: { nodes: RELEASE_TILES, edges: releaseGiven() },
  tests: RELEASE_TESTS.map(([name, bids, want]) => ({ name, stimulus: bidStimulus(bids), check: releaseCheck(bids, want), scope: RELEASE_SCOPE })),
  view: null,
  hints: [
    'GPi is holding everything shut, and cortex can only excite. Exciting the held cells harder will not lift a hold.',
    'A double negative: excite cells that inhibit the inhibitor. And keep each channel to itself.',
  ],
  reveal: {
    title: 'How the brain does it: release by disinhibition',
    text: 'The output nuclei of the basal ganglia (GPi and the substantia nigra pars reticulata) fire at 60 to 80 Hz all the time, holding the thalamus and brainstem motor centres in check. To act, cortex excites striatal projection cells, which are inhibitory and nearly silent at rest; they quieten the output in one channel and the action is released: a double negative. Hikosaka and Wurtz saw it in monkeys in the early 1980s: nigral cells pause just before a saccade, freeing the superior colliculus to fire. Cortex does excite the motor thalamus directly too, but the pallidal inhibition gates what that input can do. And the long projections here are inhibitory: the cortical rule of thumb "long wires excite" does not hold in the basal ganglia.',
  },
  unlocks: ['d1msn', 'gpi'],
  notebook: [
    { id: '5-2-a',
      text: 'The output nucleus of the basal ganglia fires {0} and inhibits the thalamus.',
      blanks: [{ answer: 'all the time', options: ['all the time', 'only when an action is chosen', 'only in sleep'] }],
      card: { q: 'Which basal ganglia nuclei fire tonically at rest?', a: 'The output nuclei, GPi and SNr (about 60-80 Hz); the striatal projection cells are nearly silent' } },
    { id: '5-2-b',
      text: 'The direct route releases an action by inhibiting an {0}: a double negative.',
      blanks: [{ answer: 'inhibitor', options: ['inhibitor', 'exciter', 'interneuron'] }],
      card: { q: 'How does the direct pathway release an action?', a: 'Striatal (D1) cells inhibit GPi/SNr, which stops inhibiting the thalamus: disinhibition' } },
    { id: '5-2-c',
      text: 'Striatal projection cells fire {0} until cortex bids strongly.',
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
    after: 'Here the thalamic cells have a steady drive of their own, standing in for the excitation they receive from cortex and elsewhere; only the output nucleus\'s inhibition keeps every action shut. The basal ganglia work by holding everything and releasing one thing, not by starting it.',
    card: { q: 'Why do the basal ganglia output nuclei fire tonically?', a: 'To hold every action shut by default; an action is released by pausing them' },
  },
  reference: releaseBuild(DIRECT()),
  wrong: [
    { name: 'cortex straight onto the thalamus', build: releaseBuild([syn('ctx', 'thal', 'ampa', 3)]), failId: 'pushed' },
    { name: 'cortex onto GPi', build: releaseBuild([syn('ctx', 'gpi', 'ampa', 2)]), failId: 'tightened' },
    { name: 'direct route to all channels', build: releaseBuild([syn('ctx', 'd1', 'ampa', 2), syn('d1', 'gpi', 'gabaa', 3, { map: 'all' })]), failId: 'smeared' },
    { name: 'right idea, too strong', build: releaseBuild([syn('ctx', 'd1', 'ampa', 3), syn('d1', 'gpi', 'gabaa', 3)]), failId: 'twitchy' },
  ],
};

// ===========================================================================
// 5-3 Pick one (selection: the proof level for the basal ganglia)
//
// Same parts as bgTiles but the STN has three units, so its map matters, and the
// layout is spread out. Given: the hold, dopamine, the direct route (built in
// 5-2), and GPe's outputs. A level rule allows only connections the basal ganglia
// have, with cortical and striatal outputs kept to their own channel: that closes the round-1
// bypasses (lateral inhibition among D1 cells, a diffuse indirect route). The
// decision is the STN's map: focused it holds a lone bid, to all it selects.
// Sweep notes are in the scratch scripts; passing builds all have ctx->stn and a
// stn->gpi "to all" brake (2/3 or 3/2 without the indirect route; more with it).

const PICK_POS = { ctx: [70, 190], snc: [70, 340], d1: [240, 70], d2: [240, 300], stn: [420, 190], gpe: [420, 340], gpi: [610, 70], thal: [760, 200] };
const PICK_TILES = bgTiles().map((n) => ({ ...n, x: PICK_POS[n.id][0], y: PICK_POS[n.id][1], ...(n.id === 'stn' ? { opts: U3 } : {}) }));
const pickGiven = () => [...bgGiven(true), ...fix([...DIRECT(), syn('gpe', 'gpi', 'gabaa', 1), syn('gpe', 'stn', 'gabaa', 1)])];
const pickBuild = (edges) => ({ nodes: PICK_TILES, edges: [...pickGiven(), ...edges] });
const brakes = ({ hyp = [2, 3], ind = null, map = 'all' } = {}) => [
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

// Level rule: only the connections the basal ganglia have (beyond those placed),
// and striatal outputs keep to their channel.
const BG_LINKS = { ctx: ['d1', 'd2', 'stn'], d2: ['gpe'], stn: ['gpi', 'gpe'], gpe: ['gpi', 'stn'], d1: ['gpi'], gpi: ['thal'], snc: ['d1', 'd2'] };
const TILE_NAME = { ctx: 'cortex', snc: 'the dopamine cells', d1: 'D1 striatum', d2: 'D2 striatum', stn: 'the STN', gpe: 'GPe', gpi: 'GPi', thal: 'the thalamus' };
bgWiring.label = 'Build only connections the basal ganglia have; cortex and the striatum keep to their own channel.';
function bgWiring(level, build) {
  const out = [];
  for (const e of build.edges || []) {
    if (e.fixed) continue;
    if (!(BG_LINKS[e.from] || []).includes(e.to))
      out.push({ rule: 'anatomy', edge: e.id, text: e.from === e.to && ['d1', 'd2'].includes(e.from)
        ? 'Connections among striatal projection cells are sparse and weak; they are left out here.'
        : `${TILE_NAME[e.from][0].toUpperCase()}${TILE_NAME[e.from].slice(1)} has no direct connection to ${TILE_NAME[e.to]} in this model.` });
    else if (['d1', 'd2'].includes(e.from) && mapOf(e) !== 'topo')
      out.push({ rule: 'anatomy', edge: e.id, text: 'Striatal cells project within their own channel: keep their map matched.' });
    else if (e.from === 'ctx' && mapOf(e) !== 'topo')
      out.push({ rule: 'anatomy', edge: e.id, text: `Cortex reaches ${TILE_NAME[e.to]} channel by channel: keep this map matched.` });
  }
  return out.length ? out : null;
}

// selectionCheck, with failure lines that read the build
function pickCheck(bids, want) {
  const base = selectionCheck(bids, want);
  return (r, ctx) => {
    const out = base(r, ctx);
    const b = ctx.build, brake = edgesOf(b, 'stn', 'gpi')[0];
    const driven = has(b, 'ctx', 'stn') || (has(b, 'ctx', 'd2') && has(b, 'd2', 'gpe'));
    const lone = bids.filter((x) => x > 0).length === 1;
    out.readouts = noTick(out.readouts, ['bids', 'GPi']);
    if (out.fail?.id === 'two-released' && !brake)
      out.fail.text = 'More than one action got through. Each channel here is released by its own bid alone, so nothing lets a strong bid hold back a weaker one.';
    else if (out.fail?.id === 'two-released' && !driven)
      out.fail.text = 'More than one action got through. The STN excites GPi, but no bid reaches the STN, so its push does not grow when a stronger bid arrives.';
    else if (out.fail?.id === 'two-released')
      out.fail.text = mapOf(brake) === 'topo'
        ? 'More than one action got through. Each channel\'s brake here grows with its own bid only, so it cannot weigh one bid against another.'
        : 'More than one action got through: the brake that every bid feeds is too light to hold back the weaker bids.';
    else if (out.fail?.id === 'jammed' && lone)
      out.fail.text = brake && mapOf(brake) === 'topo'
        ? 'A bid with no rival was held back. The brake in its channel is fed by that same bid, so it rises to meet it.'
        : 'A bid with no rival was held back: the brake presses harder than even a lone bid can lift.';
    else if (out.fail?.id === 'jammed')
      out.fail.text = brake && mapOf(brake) === 'topo'
        ? 'Cortex bid, but every action stayed held. Each channel\'s brake is fed by its own bid, so the strongest bid meets the strongest brake.'
        : 'Cortex bid, but every action stayed held: the brake outweighs even the strongest bid.';
    return out;
  };
}

const pickOne = {
  id: '5-3',
  title: 'Pick one',
  engine: 'rate',
  client: 'Basal ganglia',
  job: 'Your release route is in place, but now cortex bids for several actions at once, and the body can do only one. Let the strongest bid through and hold the others; a lone bid of 10 Hz should get through, and with no bid nothing moves. Build only connections the basal ganglia have; cortical and striatal cells keep to their own channel.',
  palette: { ...BG_PALETTE, max: { cells: 0, edges: 6 } },
  rules: ['inputs-excite', bgWiring],
  start: { nodes: PICK_TILES, edges: pickGiven() },
  tests: PICK_TESTS.map(([name, bids, want]) => ({ name, stimulus: bidStimulus(bids), check: pickCheck(bids, want), scope: SCOPE })),
  view: null,
  hints: [
    'The direct route releases every channel that bids. The losing channels need to be held back harder whenever a stronger bid is about.',
    'A focused brake grows with its own channel\'s bid. What would a brake that every bid feeds do?',
  ],
  reveal: {
    title: 'How the brain does it: focused go, diffuse stop',
    text: 'Each action has its own focused direct route, but the subthalamic nucleus, the one excitatory nucleus inside the basal ganglia, spreads its output more widely across GPi than the striatum does. Every bid feeds this common brake; only the channel whose direct route is strongest gets under it. Mink described this in 1996 as a focused "go" set in a diffuse "stop", and Redgrave, Prescott and Gurney argued in 1999 that it makes the basal ganglia a central switch that picks one action at a time. There is a third route you may have left unbuilt: the indirect route, from D2 striatal cells through GPe, which in most accounts also restrains actions; how it divides that work with the STN is still debated.',
  },
  unlocks: ['d2msn', 'gpe', 'stn'],
  notebook: [
    { id: '5-3-a',
      text: 'Here, for selection, the STN must excite the output nucleus in {0}.',
      blanks: [{ answer: 'every channel at once', options: ['every channel at once', 'one channel only'] }],
      card: { q: 'How can the STN act as a brake on competing actions?', a: 'Its output spreads across several GPi channels, so every bid raises the brake; only the most strongly bid channel overcomes it' } },
    { id: '5-3-b',
      text: 'With a diffuse brake in place, only the {0} bid gets through.',
      blanks: [{ answer: 'strongest', options: ['strongest', 'first', 'weakest'] }],
      card: { q: 'What do the basal ganglia do with competing bids for action, in the "central switch" view?', a: 'Select one: the strongest bid is released, the rest are held' } },
    { id: '5-3-c',
      text: 'A brake fed only by its own channel\'s bid {0}.',
      blanks: [{ answer: 'holds a lone bid as well', options: ['holds a lone bid as well', 'picks the strongest bid', 'has no effect'] }],
      card: { q: 'Why can a focused brake not select between actions?', a: 'It grows with its own channel\'s bid, so it cannot compare channels: strong enough to hold losers, it holds a lone winner too' } },
  ],
  experiment: {
    id: '5-3-x',
    question: 'Focus the STN: each of its channels now excites only its own channel of GPi. A single bid of 10 for action 2, with no rival. What is released?',
    options: ['action 2', 'nothing', 'all three'], answer: 1,
    build: pickBuild(brakes({ map: 'topo' })),
    test: 1,
    readout(r, { m, ports }) { return [{ label: 'thalamus', value: `${hzList(m.unitHz(r, ports.thal, ...BIDS_WINDOW))} Hz` }]; },
    after: 'A focused brake presses on each channel in proportion to its own bid, so it cannot compare bids: strong enough to hold the losers, it also holds a lone winner. In this model, selection needs a brake that every bid feeds and every channel feels.',
    card: { q: 'Why spread the STN brake across channels in this model?', a: 'So each channel is held by the sum of all bids; only the strongest escapes' },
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
// inputs; a level rule keeps the wiring anatomical (the retina reaches only the
// relay, top-down input the relay or TRN, the TRN inhibits only relay cells).
// Attention on the relay alone gives 59/30 Hz (2.0 times; the test asks 2.5):
// passing builds add TRN inhibition that spreads across both channels, driven
// either by the relay's branches (reference) or by top-down input to the TRN.
// Every passing build needs trn -> thal, so the experiment cuts that.

const U2 = { units: 2 };
const TH_TILES = [
  tile('pfc', 'input', 90, 80, 'attention (top-down)', { opts: U2, sealed: 'in' }),
  tile('eye', 'input', 90, 230, 'retina (2 spots)', { opts: U2, sealed: 'in' }),
  tile('sleep', 'input', 240, 330, 'sleep signal', { sealed: 'in' }),
  tile('trn', 'trn', 330, 110, 'TRN', { opts: U2 }),
  tile('thal', 'thal', 430, 250, 'thalamus (relay)', { opts: U2 }),
  tile('ctx', 'ctxE', 660, 170, 'visual cortex', { opts: U2 }),
];
const thBuild = (edges) => ({ nodes: TH_TILES, edges });
const RELAY = () => [syn('eye', 'thal', 'ampa', 2), syn('thal', 'ctx', 'ampa', 2)];
const SLEEPGATE = () => [syn('sleep', 'trn', 'ampa', 2), syn('trn', 'thal', 'gabaa', 2)];
const TH_REF = () => [...RELAY(), syn('sleep', 'trn', 'ampa', 2), syn('trn', 'thal', 'gabaa', 2, { map: 'all' }), syn('thal', 'trn', 'ampa', 2), syn('pfc', 'thal', 'ampa', 1)];
const thStim = ({ s = [0, 0], a = [0, 0], sl = 0 }) => ({ duration: 600, settle: 600,
  inputs: { eye: { kind: 'const', hz: 20, mask: s }, pfc: { kind: 'const', hz: 20, mask: a }, sleep: C(sl * 20) } });
const TH_SCOPE = { show: ['ctx', 'thal', 'trn'], mode: 'rate', window: [0, 600] };
const side = (i) => (i === 0 ? 'left' : 'right');
const RATIO = 2.5, SPOT = 15;

const TH_LINKS = { eye: ['thal'], pfc: ['thal', 'trn'], sleep: ['thal', 'trn'], thal: ['ctx', 'trn'], ctx: ['thal', 'trn'], trn: ['thal'] };
const TH_WHY = {
  eye: 'Here the retina reaches only the thalamic relay.',
  pfc: 'Here top-down attention acts on the thalamus and its reticular nucleus.',
  sleep: 'Here the sleep signal acts on the thalamus and its reticular nucleus.',
  trn: 'The reticular nucleus inhibits only thalamic relay cells.',
};
thWiring.label = 'Wire only as the thalamus is wired: the retina reaches the relay, top-down input the relay or its reticular nucleus, and the reticular nucleus inhibits relay cells.';
function thWiring(level, build) {
  const out = [];
  for (const e of build.edges || []) if (!e.fixed && !(TH_LINKS[e.from] || []).includes(e.to))
    out.push({ rule: 'anatomy', edge: e.id, text: TH_WHY[e.from] || 'The thalamus and cortex have no such connection in this model.' });
  return out.length ? out : null;
}

function thCheck(kind, k) {
  return (r, { m, ports, build }) => {
    const c = m.unitHz(r, ports.ctx, 300, 600), t = m.unitHz(r, ports.thal, 300, 600);
    const o = 1 - k;
    let fail = null, main;
    if (kind === 'one') {
      if (c[k] < SPOT) fail = { id: 'blocked', text: !has(build, 'eye', 'thal') || !has(build, 'thal', 'ctx') ? `The ${side(k)} spot never reaches cortex: the relay from the retina through the thalamus is not complete.`
        : `The ${side(k)} spot reaches cortex at only ${r0(c[k])} Hz; it should get there at ${SPOT} Hz or more.${has(build, 'thal', 'trn') && has(build, 'trn', 'thal') ? ' The relay excites the reticular nucleus, which inhibits the relay in return; here that loop holds the spot down.' : has(build, 'trn', 'thal') ? ' The reticular nucleus holds the relay down even while awake.' : ''}` };
      else if (c[o] > 0.5 * c[k]) fail = { id: 'smeared', text: `A spot on the ${side(k)} lights up cortex on the ${side(o)} too (${r0(c[o])} Hz). Keep the two spots apart.` };
      main = { label: 'cortex (left / right)', value: `${hzList(c)} Hz`, ok: !fail };
    } else if (kind === 'attend') {
      const ratio = c[o] > 0.5 ? c[k] / c[o] : Infinity;
      if (c[k] < 10) fail = { id: 'blocked', text: `The attended spot reaches cortex at only ${r0(c[k])} Hz. Attention should help it through, not shut it out.` };
      else if (ratio >= RATIO && c[o] >= SPOT) fail = { id: 'unfocused', text: `The other spot still comes through at ${r0(c[o])} Hz, as strongly as a spot on its own. Lifting the attended channel is half of it; the other channel has to be held back too, below ${SPOT} Hz.` };
      else if (ratio < RATIO) {
        const why = !has(build, 'pfc', 'thal') && !has(build, 'pfc', 'trn') ? 'Attention is not connected to anything, so both spots come through alike.'
          : !has(build, 'pfc', 'thal') ? 'Here attention acts only through the reticular nucleus, and it does not favour the attended spot over the other.'
            : 'Attention lifts the attended channel, but the other still comes through strongly.';
        fail = { id: 'unfocused', text: `The attended spot comes through ${ratio.toFixed(1)} times as strongly as the other; it needs ${RATIO} times. ${why}` };
      }
      main = { label: 'cortex, attended / other', value: `${r0(c[k])} / ${r0(c[o])} Hz (${Number.isFinite(ratio) ? ratio.toFixed(1) : 'over 10'} times; needs ${RATIO} times, and the other under ${SPOT} Hz)`, ok: !fail };
    } else {
      if (Math.max(...c) >= 3) fail = { id: 'awake', text: !has(build, 'sleep', 'trn') ? 'Asleep, and cortex still gets the picture: the sleep signal does not reach the reticular nucleus.'
        : !has(build, 'trn', 'thal') ? 'Asleep, and cortex still gets the picture: the reticular nucleus fires, but it does not reach the relay.'
          : `Asleep, and cortex still gets the picture (${hzList(c)} Hz): the relay is inhibited, but not enough to close the gate.` };
      main = { label: 'cortex (left / right)', value: `${hzList(c)} Hz`, ok: !fail };
    }
    return { pass: !fail, fail, readouts: [
      main,
      { label: 'thalamus', value: `${hzList(t)} Hz` },
      { label: 'TRN', value: `${hzList(m.unitHz(r, ports.trn, 300, 600))} Hz` },
    ] };
  };
}

const gatekeeper = {
  id: '5-4',
  title: 'Gatekeeper',
  engine: 'rate',
  client: 'Thalamus, visual relay',
  job: `Pass what each eye-spot sees to visual cortex, each to its own place, at ${SPOT} Hz or more. When attention picks one of two spots, cortex should see that one at least ${RATIO} times as strongly as the other, and the other more weakly than a spot on its own (under ${SPOT} Hz). Asleep, cortex should see nothing (under 3 Hz). Wire only as the thalamus is wired: the retina reaches the relay, top-down input the relay or its reticular nucleus, and the reticular nucleus inhibits relay cells.`,
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], maps: MAPS, max: { cells: 0, edges: 8 } },
  rules: ['inputs-excite', thWiring],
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
    'Lifting the attended channel is half of it. Inhibition that subtracts the same amount from both channels hurts the weaker one most.',
  ],
  reveal: {
    title: 'How the brain does it: the thalamic gate',
    text: 'Nearly all sensory input reaches cortex through a thalamic relay, and relay axons give off branches to the thalamic reticular nucleus (TRN), a thin shell of inhibitory cells that inhibits the relay in return; corticothalamic axons from cortex and prefrontal areas reach both. Crick proposed in 1984 that the TRN acts as an attentional searchlight; recordings in monkeys (McAlonan, Cavanaugh and Wurtz, 2008) and mice (Halassa\'s lab, from 2015) found that attention changes TRN firing, and with it what the relay passes. The "sleep signal" is the game\'s stand-in: in non-REM sleep, falling acetylcholine and noradrenaline help tip relay and TRN cells into burst mode, and the TRN paces sleep spindles, 11 to 15 Hz rhythms that may help protect sleep from disturbance. This rate model has no bursts and no rhythm; it shows only the gate closing.',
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
      card: { q: 'How can attention act before cortex?', a: 'At the thalamus: top-down input lifts the attended relay channel, and TRN inhibition holds back the others' } },
    { id: '5-4-c', told: true,
      text: 'In non-REM sleep the reticular nucleus paces {0}, and sensory responses can change.',
      blanks: [{ answer: 'spindles', options: ['spindles', 'gamma', 'theta'] }],
      card: { q: 'Which sleep rhythm does the TRN pace, and at what frequency?', a: 'Sleep spindles, about 11-15 Hz, in non-REM sleep' } },
  ],
  experiment: {
    id: '5-4-x',
    question: 'Cut the reticular nucleus\'s synapses onto the relay, keeping everything else. Two spots, attend left: what does cortex see?',
    options: [`the left spot at least ${RATIO} times as strongly`, 'the left spot more, but by less', 'nothing'], answer: 1,
    build: thBuild(TH_REF().filter((e) => e.id !== 'trn-thal')),
    test: 2,
    readout(r, { m, ports }) { return [{ label: 'cortex (left / right)', value: `${hzList(m.unitHz(r, ports.ctx, 300, 600))} Hz` }]; },
    after: 'Attention still lifts the left channel, but both channels now come through strongly. Inhibition that takes the same amount off both channels hurts the weaker one more, which is how the reticular nucleus sharpens what attention picks in this model.',
    card: { q: 'How does TRN inhibition sharpen attention\'s effect in this model?', a: 'Equal inhibition on every channel leaves the boosted one far ahead. In real thalamus, attention can also ease TRN inhibition of the attended channel' },
  },
  reference: thBuild(TH_REF()),
  wrong: [
    { name: 'relay only', build: thBuild(RELAY()), failId: 'unfocused' },
    { name: 'relay, sleep gate and attention on the relay', build: thBuild([...RELAY(), ...SLEEPGATE(), syn('pfc', 'thal', 'ampa', 2)]), failId: 'unfocused' },
    { name: 'gain only: strong attention on the relay, gate shared', build: thBuild([...RELAY(), syn('sleep', 'trn', 'ampa', 2), syn('trn', 'thal', 'gabaa', 2, { map: 'all' }), syn('pfc', 'thal', 'ampa', 3)]), failId: 'unfocused' },
    { name: 'relay to all', build: thBuild([syn('eye', 'thal', 'ampa', 2, { map: 'all' }), syn('thal', 'ctx', 'ampa', 2), ...SLEEPGATE()]), failId: 'smeared' },
    { name: 'no sleep gate', build: thBuild([...RELAY(), syn('trn', 'thal', 'gabaa', 2, { map: 'all' }), syn('thal', 'trn', 'ampa', 2), syn('pfc', 'thal', 'ampa', 1)]), failId: 'awake' },
  ],
};

// ===========================================================================
// 5-5 Blink in time (cerebellum, eyeblink conditioning)
//
// All new synapses strength 2 ('weights'). Given: mossy fibres (tone -> granule),
// the interneurons' feed-forward inhibition, Purkinje -> deep nucleus. The player
// wires the parallel fibres (with a rule), the puff to the olive and the climbing
// fibre. Tone 100-700 ms; puff 50 ms at 100 + interval; 8 pairings, then the tone
// alone. The cf rule's lagging trace (rate.js, tauTrace 50 ms) puts the learned
// pause just before the puff: interval 200, the deep nucleus crosses 8 Hz ~150 ms
// after the tone and peaks at ~225-250; interval 400 at ~350 and ~425-450.
// Strength 3 everywhere silences the Purkinje cells, which is why strength 2 is
// fixed. Failure lines read the build: no route, no rule, Hebbian, deaf olive,
// no climbing fibre, puff straight to the deep nucleus.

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
const TONE_ON = 100;
const TONE = C(20, TONE_ON, 700);
const cbStim = (interval, paired = true) => ({ duration: 700, inputs: { tone: TONE },
  train: { trials: 8, duration: 700, inputs: { ...(paired ? { tone: TONE } : {}), puff: C(20, TONE_ON + interval, TONE_ON + interval + 50) } } });
const CB_SCOPE = { show: ['dcn', 'pc', 'io'], mode: 'rate', window: [0, 700] };
const CLOSED = 8, OPEN = 5;
const SPAN = 450; // the tests judge the eyelid from 50 ms after the tone to 50 ms past the later puff

// the eyelid (deep nucleus) averaged over a stretch of the tone, in ms after it began
const lidOver = (r, m, id, a, b) => m.hz(r, id, TONE_ON + a, TONE_ON + b);
function closesAt(r, m, id) {
  for (let t = 50; t <= 525; t += 25) if (lidOver(r, m, id, t, t + 25) >= CLOSED) return t;
  return null;
}
// what in the build stops the tone being timed (null when the wiring is complete)
function cbDiagnose(build) {
  const pf = edgesOf(build, 'gr', 'pc')[0];
  if (!pf) return { id: 'no-route', text: 'The tone reaches the Purkinje cells only through the interneurons, which inhibit them. With no parallel-fibre synapse onto the Purkinje cells there is nothing there for training to change.' };
  if (has(build, 'puff', 'dcn') && !has(build, 'puff', 'io')) return { id: 'reflex', text: 'The puff drives the deep nucleus directly: that is a reflex, closing the eye when the puff lands. Nothing here teaches the tone to close it beforehand.' };
  if (!has(build, 'puff', 'io')) return { id: 'deaf-olive', text: 'The inferior olive never hears the puff, so nothing tells the Purkinje cells when it came.' };
  if (!has(build, 'io', 'pc')) return { id: 'no-teacher', text: 'The olive hears the puff, but its climbing fibre does not reach the Purkinje cells, so they are never told when it came.' };
  if (!pf.rule || pf.rule === 'none') return { id: 'no-rule', text: 'Nothing in this build changes with training, so after the pairings the tone does what it did before them.' };
  if (pf.rule === 'hebb') return { id: 'hebb', text: 'The parallel-fibre synapses changed with training, but their rule takes no account of the climbing fibre, so it cannot learn when the puff comes.' };
  return null;
}

// the parallel-fibre synapses after training, as a share of where they started
function pfReadout(r, build) {
  const e = edgesOf(build, 'gr', 'pc')[0], E = e && r.edges?.[e.id];
  if (!e) return { label: 'parallel-fibre synapses', value: 'none' };
  if (!E?.final?.length) return { label: 'parallel-fibre synapses after training', value: 'unchanged' };
  const w0 = e.w0 ?? RULES[e.rule]?.w0 ?? e.strength, f = Array.from(E.final);
  const pc = (x) => `${Math.round((100 * x) / w0)}%`;
  return { label: 'parallel-fibre synapses after training', value: `${pc(f.reduce((a, b) => a + b, 0) / f.length)} of their start on average, the weakest ${pc(Math.min(...f))}` };
}

function cbCheck(interval) {
  return (r, { m, ports, build }) => {
    const id = ports.dcn;
    const pcHz = (a, b) => r0(lidOver(r, m, ports.pc, a, b));
    const at = closesAt(r, m, id);
    const rows = [
      { label: 'puff came', value: interval == null ? 'never with the tone' : `${interval} ms after the tone began` },
    ];
    let fail = null;
    if (interval == null) {
      let top = 0; for (let t = 50; t < SPAN; t += 25) top = Math.max(top, lidOver(r, m, id, t, t + 25));
      if (top >= OPEN) fail = { id: 'jumpy', text: `The eye ${top >= CLOSED ? 'closed' : 'began to close'} (${r0(top)} Hz) to a tone that has never come before a puff. Only a tone that predicts the puff should do that.` };
      rows.push({ label: `eyelid during the tone, highest`, value: `${top.toFixed(1)} Hz (open below ${OPEN})`, ok: !fail },
        { label: 'Purkinje: before / during the tone', value: `${r0(m.hz(r, ports.pc, 0, TONE_ON))} / ${pcHz(50, SPAN)} Hz` });
    } else {
      const due = lidOver(r, m, id, interval, interval + 50), early = lidOver(r, m, id, 50, interval - 100);
      const outcome = early >= OPEN ? { id: 'always-shut', text: `The eyelid is closing from early in the tone (${r0(early)} Hz). It should stay open until shortly before the puff.` }
        : due < CLOSED ? (at != null ? { id: 'mistimed', text: `The eye begins to close ${at} ms after the tone began, but is open again when the puff is due at ${interval} ms.` }
          : { id: 'no-blink', text: `When the puff is due the eyelid is at ${r0(due)} Hz, still open: the Purkinje cells never pause enough to set the deep nucleus free.` })
          : null;
      if (outcome) fail = cbDiagnose(build) || outcome;
      rows.push({ label: 'eyelid when the puff is due', value: `${r0(due)} Hz (closed at ${CLOSED} or more)`, ok: due >= CLOSED },
        { label: 'eyelid early in the tone', value: `${r0(early)} Hz (open below ${OPEN})`, ok: early < OPEN },
        { label: 'Purkinje: before the tone / early / when the puff is due', value: `${r0(m.hz(r, ports.pc, 0, TONE_ON))} / ${pcHz(50, interval - 100)} / ${pcHz(interval, interval + 50)} Hz` });
    }
    if (fail && interval == null) fail = cbDiagnose(build) || fail;
    rows.push({ label: 'eye begins to close', value: at == null ? 'never' : `${at} ms after the tone began` }, pfReadout(r, build));
    return { pass: !fail, fail, readouts: rows };
  };
}

const blinkInTime = {
  id: '5-5',
  title: 'Blink in time',
  engine: 'rate',
  client: 'Cerebellum',
  job: `A tone, then a puff of air in the eye. After eight pairings the eye should close on the tone alone, just before the puff would arrive, whether the puff came early or late: the deep nucleus at ${CLOSED} Hz or more means the eyelid is closed, below ${OPEN} Hz it is open. Closed when the puff is due, open early in the tone. A tone that never came before a puff should leave the eye open. Every synapse you add is set at strength 2, except that a parallel-fibre synapse with the climbing-fibre rule starts at full strength, 3; training changes it from there.`,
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
    'The deep nucleus fires faster when the Purkinje cells above it pause. Something must change them during training, and something must tell them when the puff came.',
    'Only one part here hears the puff and reaches the Purkinje cells. Which of the rules on offer listens to it?',
  ],
  reveal: {
    title: 'How the brain does it: Marr, Albus and the eyeblink',
    text: 'Mossy fibres bring the tone to the granule cells, the most numerous neurons in the brain, whose parallel fibres cross thousands of Purkinje cells; one idea is that different granule cells respond at different delays after the tone, giving a time base. The puff drives the inferior olive, whose climbing fibre fires its Purkinje cell with an unmistakable complex spike. Parallel-fibre synapses active just before it weaken (long-term depression, found by Ito in the early 1980s), so after training the Purkinje cells pause before the puff, and a pause in Purkinje firing lets the deep nucleus fire faster, closing the eye. Marr (1969) proposed that climbing fibres teach; Albus (1971) predicted the weakening. Thompson\'s lab traced the circuit in rabbits, which need hundreds of pairings over days, not eight. And Purkinje cells are inhibitory cells with long axons: another exception to "long wires excite".',
  },
  unlocks: ['granule', 'mli', 'purkinje', 'io', 'dcn', 'cf'],
  notebook: [
    { id: '5-5-a',
      text: 'During training, the olive\'s climbing fibre told the Purkinje cells {0}.',
      blanks: [{ answer: 'when the puff came', options: ['when the puff came', 'when the tone began', 'how loud the tone was'] }],
      card: { q: 'What does the climbing fibre carry in eyeblink conditioning?', a: 'A teaching signal from the inferior olive, fired by the puff: it marks when the error came' } },
    { id: '5-5-b',
      text: 'In cerebellar learning, parallel-fibre synapses active just before the climbing-fibre signal {0}.',
      blanks: [{ answer: 'weaken', options: ['weaken', 'strengthen', 'stay the same'] }],
      card: { q: 'Which synapse changes in cerebellar learning, and which way?', a: 'Parallel fibre to Purkinje cell: it weakens (LTD) when active just before climbing-fibre input' } },
    { id: '5-5-c',
      text: 'Purkinje cells fire {0} and inhibit the deep nucleus; a pause sets it free.',
      blanks: [{ answer: 'all the time', options: ['all the time', 'only when learning', 'only after a puff'] }],
      card: { q: 'What do Purkinje cells do at rest?', a: 'Fire tonically (simple spikes, ~50-100 Hz), inhibiting the deep cerebellar nuclei' } },
  ],
  experiment: {
    id: '5-5-x',
    question: 'Remove the interneurons\' inhibition of the Purkinje cells, and train as before with the puff at 200 ms. Afterwards, the tone alone…',
    options: ['closes the eye just before the puff, as before', 'never closes the eye', 'closes the eye from early in the tone'], answer: 1,
    build: cbBuild(CB_REF(), fix([syn('tone', 'gr', 'ampa', 2), syn('gr', 'mli', 'ampa', 2), syn('pc', 'dcn', 'gabaa', 2)])),
    test: 0,
    readout(r, { m, ports }) { return [{ label: 'eyelid when the puff is due', value: `${r0(lidOver(r, m, ports.dcn, 200, 250))} Hz` }, { label: 'Purkinje during the tone', value: `${r0(lidOver(r, m, ports.pc, 100, 500))} Hz` }]; },
    after: 'The parallel fibres now drive the Purkinje cells so hard that even after learning they never pause enough, and the deep nucleus stays shut. The interneurons, driven by the same parallel fibres, keep the Purkinje cells in a range where a pause can matter.',
    card: { q: 'What do the cerebellar basket and stellate cells do?', a: 'Feed-forward inhibition of Purkinje cells, driven by the same parallel fibres' },
  },
  reference: cbBuild(CB_REF()),
  wrong: [
    { name: 'no learning rule', build: cbBuild(CB_REF('none')), failId: 'no-rule' },
    { name: 'puff straight to the deep nucleus', build: cbBuild([syn('gr', 'pc', 'ampa', 2), syn('puff', 'dcn', 'ampa', 2)]), failId: 'reflex' },
    { name: 'the olive never hears the puff', build: cbBuild([syn('gr', 'pc', 'ampa', 2, { rule: 'cf' }), syn('io', 'pc', 'ampa', 2)]), failId: 'deaf-olive' },
    { name: 'Hebbian parallel fibres', build: cbBuild(CB_REF('hebb')), failId: 'hebb' },
  ],
};

// ===========================================================================
// 5-6 Remember the place (hippocampus CA3)
//
// Eight pattern elements. Given: entorhinal cortex -> CA3 (strength 3, matched).
// The player adds CA3 -> CA3 with the Hebbian rule and the basket cells' loop
// (CA3 -> inh, inh -> CA3), all at strength 1 ('weights'). The first sensible
// build, the Hebbian recurrent edge alone, ignites. Reference: cue half of a
// stored place -> the rest at ~44 Hz, others 0. A "matched" self-loop latches the
// last place on; no rule, or anti-Hebbian, completes nothing; feedforward
// inhibition (ec -> inh) alongside the loop also passes.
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
const hcGiven = () => fix([syn('ec', 'ca3', 'ampa', 3)]);
const HC_LOOP = () => [syn('ca3', 'inh', 'ampa', 1), syn('inh', 'ca3', 'gabaa', 1)];
const hcBuild = (edges, given = hcGiven()) => ({ nodes: HC_TILES, edges: [...given, ...edges] });
const HC_REF = (extra = {}, loop = HC_LOOP()) => [syn('ca3', 'ca3', 'ampa', 1, { rule: 'hebb', ...extra }), ...loop];
const PLACE_A = [0, 1, 2, 3], PLACE_B = [4, 5, 6, 7];
const hcStim = (stored, cue) => ({ duration: 1400, learn: [[0, 900]],
  inputs: { ec: { kind: 'pattern', hz: 20, steps: [{ start: 100, end: 300, on: stored }, { start: 1000, end: 1400, on: cue }] } } });
const HC_SCOPE = { show: ['ca3', 'ec', 'inh'], mode: 'rate', window: [0, 1400] };
const els = (a) => a.map((i) => i + 1).join(', ');

// expect: the units that should come back (not cued); quiet: units that must stay silent
function hcCheck(cue, expect, quiet) {
  return (r, { m, ports, build }) => {
    const u = m.unitHz(r, ports.ca3, 1200, 1400), mid = m.unitHz(r, ports.ca3, 600, 900), between = Math.max(...mid);
    const back = expect.map((i) => u[i]), stray = quiet.map((i) => u[i]);
    const hot = Math.max(mid.filter((x) => x >= 80).length, u.filter((x) => x >= 80).length);
    const recalled = !expect.length || Math.min(...back) >= 10, clean = Math.max(...stray) < 3;
    const inhibited = has(build, 'inh', 'ca3') && (has(build, 'ca3', 'inh') || has(build, 'ec', 'inh'));
    let fail = null;
    if (hot >= 6) fail = { id: 'ignites', text: `CA3 ignited: its excitation spread to ${hot} of the 8 elements and ran them to the ceiling. ${inhibited ? 'The inhibition here does not keep pace with it.' : 'Nothing here pushes back as CA3 grows more active.'}` };
    else if (between > 5) fail = { id: 'stuck', text: `After the place was shown, CA3 kept firing (${r0(between)} Hz) long after it had gone. A memory should wait to be cued, not stay switched on.` };
    else if (!recalled) fail = { id: 'no-recall', text: 'The cue came back as itself and nothing more: the rest of the place stayed silent (it should reach 10 Hz).' };
    else if (!clean) fail = { id: expect.length ? 'intrusion' : 'false-memory',
      text: expect.length ? 'Elements that were never part of the place fired along with it.' : 'Half of a place never shown brought back its other half. Only what was stored should come back.' };
    return { pass: !fail, fail, readouts: [
      { label: 'cued elements', value: els(cue) },
      ...(expect.length ? [{ label: `recalled (${els(expect)}), needs 10 Hz`, value: `${hzList(back)} Hz`, ok: recalled }] : []),
      { label: 'should stay quiet (under 3 Hz)', value: `${hzList(stray)} Hz`, ok: clean },
      { label: 'CA3 before the cue (5 Hz at most)', value: `${r0(between)} Hz`, ok: between <= 5 },
    ] };
  };
}

const rememberThePlace = {
  id: '5-6',
  title: 'Remember the place',
  engine: 'rate',
  client: 'Hippocampus, CA3',
  job: 'The entorhinal cortex shows CA3 a place once, as a pattern of eight elements. Later it offers half of that pattern. Bring back the other half (10 Hz or more), and nothing else (under 3 Hz); between showing and cue, CA3 should rest (5 Hz at most). Half of a place never shown should bring back nothing. Every synapse you add is set at strength 1; a learning rule changes it from there with training.',
  palette: { cells: [], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: ['hebb', 'antihebb'], delays: [], drugs: [], maps: MAPS, max: { cells: 0, edges: 4 }, strength: 1 },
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
    'The elements of a place must be able to reach every other element. And a network that excites itself needs something that grows with its activity and pushes back.',
  ],
  reveal: {
    title: 'How the brain does it: CA3, a memory that completes itself',
    text: 'CA3 pyramidal cells excite one another through dense recurrent collaterals whose synapses strengthen when both sides fire together, so one experience can be stored at once and a fragment brings back the whole: pattern completion, proposed by Marr in 1971. Mice whose CA3 pyramidal cells lack NMDA receptors recall poorly from partial cues (Nakazawa and colleagues, 2002). Basket cells hold the recurrent excitation in check, and only in a band: too little inhibition and CA3 ignites, as it does in seizures; too much and a fragment cannot complete. After surgery removed parts of both medial temporal lobes, H.M. could scarcely form new memories of events. Skills and much older factual knowledge survived. One thing the level gave you free: your two places shared nothing. Before CA3, the dentate gyrus recodes similar experiences into sparse, distinct codes (pattern separation), so two near-identical places are not stored as one.',
  },
  unlocks: ['ca3', 'dg', 'hebb'],
  notebook: [
    { id: '5-6-a',
      text: 'CA3\'s recurrent connections let {0} of a stored pattern bring back the whole.',
      blanks: [{ answer: 'a fragment', options: ['a fragment', 'only all', 'a different pattern'] }],
      card: { q: 'What are CA3\'s recurrent connections for?', a: 'Pattern completion: store an episode in one go, recall it from a partial cue' } },
    { id: '5-6-b', told: true,
      text: 'The dentate gyrus turns similar inputs into {0} codes before CA3 stores them.',
      blanks: [{ answer: 'sparse, distinct', options: ['sparse, distinct', 'dense, similar', 'identical'] }],
      card: { q: 'What does the dentate gyrus do?', a: 'Pattern separation: recodes similar inputs as sparse, distinct patterns, so CA3 stores them apart' } },
    { id: '5-6-c',
      text: 'With too little inhibition, a recurrent network like CA3 {0}.',
      blanks: [{ answer: 'ignites', options: ['ignites', 'forgets', 'goes silent'] }],
      card: { q: 'What does inhibition do for CA3 recall?', a: 'Too little and recurrent excitation ignites the network (seizure-like); too much and a cue cannot complete the pattern' } },
  ],
  experiment: {
    id: '5-6-x',
    question: 'Silence the basket cells, then store place A and cue half of it as before. Afterwards CA3…',
    options: ['brings back place A', 'brings back nothing', 'fires everywhere'], answer: 2,
    build: hcBuild(HC_REF({}, [])),
    test: 0,
    readout(r, { m, ports }) { return [{ label: 'CA3 elements', value: `${hzList(m.unitHz(r, ports.ca3, 1200, 1400))} Hz` }]; },
    after: 'Without inhibition, the recurrent excitation that completes a pattern spreads to every element and runs to the ceiling: one reason the hippocampus is a common seat of epileptic seizures.',
    card: { q: 'Why is CA3 prone to seizure-like activity?', a: 'Dense recurrent excitation; only inhibition keeps it from igniting' },
  },
  reference: hcBuild(HC_REF()),
  wrong: [
    { name: 'Hebbian recurrent edge, no inhibition', build: hcBuild(HC_REF({}, [])), failId: 'ignites' },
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
