// Chapter 6 levels (rate engine): modulators and drugs. See docs/INTERFACES.md
// §5 and the header of src/engine/rate.js.
//
// The circuit is mostly given and something is wrong with it. The player's parts
// are modulatory projections (which nucleus, which slow receptor) and drugs, each
// of a mechanism class acting on a target. A drug acts everywhere its target
// exists, so most levels carry a side-effect test.
//
//   6-1 The switch that holds   sleep/wake flip-flop; orexin stabilises waking
//   6-2 Not enough dopamine     Parkinson's disease: precursor, enzyme, releaser
//   6-3 A storm in the cortex   GABA-A modulator (sedation) vs use-dependent Na block
//   6-4 The dose that stops working  tolerance, withdrawal, and a blocker's rebound
//   6-5 The cell that listens to itself  SSRI and the 5-HT1A autoreceptor, over weeks
//   6-6 Sleep pressure          adenosine pushes the switch; caffeine blocks it
//   6-7 One target, many places  a D2 blocker's wanted and unwanted effects
//
// Tuning notes are next to each level. Levels 6-4 to 6-7 run on the slow clock
// (stimulus.days), so their scope axis is in days.

import { bgTiles, bgEdges, bgTests, BIDS_WINDOW } from './ch5.js';

const tile = (id, type, x, y, label, extra = {}) => ({ id, type, x, y, fixed: true, port: id, label, ...extra });
const syn = (from, to, receptor, strength, extra = {}) => ({ id: `${from}-${to}-${receptor}`, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });
const fix = (edges) => edges.map((e) => ({ ...e, fixed: true }));
const C = (hz, start = 0, end = 1e12) => ({ kind: 'const', hz, start, end });
const r1 = (x) => Math.round(x * 10) / 10;
const pct = (x) => `${Math.round(x * 100)} %`;

// ===========================================================================
// 6-1 The switch that holds (sleep/wake flip-flop, and orexin)
//
// Given: the sleep nucleus inhibits the arousal nucleus (VLPO -| LC, GABA-A 3).
// The player adds the return arm (LC -| VLPO through the a2 autoreceptor-type
// receptor, strength 3) and the orexin arm (orexin -> LC through ox, strength 3,
// plus VLPO -| orexin so that sleep can still happen).
// Tuned (bases overridden so both states read clearly on the scope: VLPO 8 Hz,
// LC 4 Hz; LC/VLPO Hz in the last second, noise 0.8, 30 s runs):
//   reference (a2 3, ox 3, vlpo->orx 1-3)  wake 8.9/0.0  sleep 0.0/8.0  flips 0-1
//   no return arm (or alpha1, or a2 1-2)   both states collapse to sleep
//   no orexin                              wake 1.7/4.4 under noise, flips 4-9
//   orexin at strength 2                   bistable but flips 5-13
//   orexin 3 but orexin cells not silenced sleep state lost (lc 8.9 when asleep)

const SLEEP_TILES = [
  tile('orx', 'orexin', 150, 80, 'orexin cells'),
  tile('lc', 'lc', 560, 110, 'locus coeruleus', { opts: { base: 4 } }),
  tile('vlpo', 'vlpo', 330, 270, 'VLPO (sleep-on)', { opts: { base: 8 } }),
];
const sleepGiven = () => fix([syn('vlpo', 'lc', 'gabaa', 3)]);
const sleepBuild = (edges) => ({ nodes: SLEEP_TILES, edges: [...sleepGiven(), ...edges], drugs: [] });
const SLEEP_ARMS = ({ a2 = 3, ox = 3, vo = 2 } = {}) => [
  ...(a2 ? [syn('lc', 'vlpo', 'alpha2', a2)] : []),
  ...(ox ? [syn('orx', 'lc', 'ox', ox)] : []),
  ...(vo ? [syn('vlpo', 'orx', 'gabaa', vo)] : []),
];
const SLEEP_SCOPE = { show: ['lc', 'vlpo', 'orx'], mode: 'rate' };
const NOISY = 30000;

const stateCheck = (want) => (r, { m, ports }) => {
  const [t0, t1] = [3000, 4000];
  const lc = m.hz(r, ports.lc, t0, t1), vlpo = m.hz(r, ports.vlpo, t0, t1), orx = m.hz(r, ports.orx, t0, t1);
  const awake = lc > 1.5 && vlpo < 2, asleep = vlpo > 4 && lc < 1;
  const orexinRight = want === 'wake' ? orx > 1.5 : true;
  const ok = (want === 'wake' ? awake : asleep) && orexinRight;
  const readouts = [
    { label: 'started', value: want === 'wake' ? 'awake' : 'asleep', ok: true },
    { label: 'arousal (LC)', value: `${r1(lc)} Hz`, ok },
    { label: 'sleep-on (VLPO)', value: `${r1(vlpo)} Hz`, ok },
    { label: 'orexin', value: `${r1(orx)} Hz`, ok: orexinRight },
    { label: 'state at the end', value: awake ? 'awake' : asleep ? 'asleep' : 'neither', ok },
  ];
  let fail = null;
  if (want === 'wake' && !awake) fail = { id: 'no-wake', text: 'It began awake and drifted off anyway. Nothing stops the sleep-on cells, so they win from any starting point: a switch needs both sides to push back.' };
  else if (want === 'sleep' && !asleep) fail = { id: 'wont-sleep', text: 'It began asleep and woke up by itself. Something is holding arousal up even while the sleep-on cells fire, so this state cannot last.' };
  else if (!orexinRight) fail = { id: 'orexin-off', text: `The two states hold, but the orexin cells are nearly silent while awake (${r1(orx)} Hz). In the brain these cells fire most during active waking and stop in sleep: they are on the arousal side of the switch.` };
  return { pass: !fail, readouts, fail };
};

const flickerCheck = (startAwake) => (r, { m, ports }) => {
  const n = m.flips(r, ports.lc, ports.vlpo, 0, NOISY, { bin: 500, margin: 1 });
  const ok = n <= 2;
  return {
    pass: ok,
    readouts: [
      { label: 'started', value: startAwake ? 'awake' : 'asleep', ok: true },
      { label: 'switches', value: `${n} in 30 s`, ok },
      { label: 'arousal (LC)', value: `${r1(m.hz(r, ports.lc))} Hz mean`, ok: true },
    ],
    fail: ok ? null : { id: 'flicker', text: `The state changed ${n} times in half a minute. Both states hold when nothing disturbs them, but noise is enough to tip the switch: it needs something that leans on one side and holds it there.` },
  };
};

const switchHolds = {
  id: '6-1',
  title: 'The switch that holds',
  engine: 'rate',
  client: 'Hypothalamus, sleep medicine clinic',
  job: 'The sleep-on cells of the VLPO already inhibit the arousal cells. Finish the switch so that waking and sleep are each states the brain can stay in: started awake it stays awake, started asleep it stays asleep, and a noisy half-hour does not throw it back and forth. The orexin cells, as in the brain, must be firing while it is awake.',
  palette: {
    cells: [],
    receptors: ['alpha1', 'alpha2', 'ox', 'gabaa'],
    channels: [],
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 0, edges: 4 },
  },
  rules: [],
  start: sleepBuild([]),
  tests: [
    { name: 'started awake', stimulus: { duration: 4000, init: { lc: 40, vlpo: 0, orx: 20 } }, check: stateCheck('wake'), scope: SLEEP_SCOPE },
    { name: 'started asleep', stimulus: { duration: 4000, init: { lc: 0, vlpo: 60, orx: 0 } }, check: stateCheck('sleep'), scope: SLEEP_SCOPE },
    { name: 'a noisy day', stimulus: { duration: NOISY, noise: 0.8, init: { lc: 40, vlpo: 0, orx: 20 } }, check: flickerCheck(true), scope: { ...SLEEP_SCOPE, window: [0, NOISY] }, opts: { sample: 10 }, seed: 6 },
    { name: 'a noisy night', stimulus: { duration: NOISY, noise: 0.8, init: { lc: 0, vlpo: 60, orx: 0 } }, check: flickerCheck(false), scope: { ...SLEEP_SCOPE, window: [0, NOISY] }, opts: { sample: 10 }, seed: 6 },
  ],
  view: null,
  hints: [
    'One-way inhibition gives one state, not two. Let the arousal cells answer: noradrenaline reaches the VLPO, and one of its two receptors quietens a cell. Then find something that leans on the arousal side to stop the switch wobbling.',
    'Mutual inhibition makes a flip-flop: whichever side is ahead holds the other down. Orexin cells excite the arousal side and keep it there. But if nothing ever quietens the orexin cells, sleep becomes impossible.',
  ],
  reveal: {
    title: 'How the brain does it: the sleep switch',
    text: 'Sleep-promoting cells of the ventrolateral preoptic nucleus and the arousal nuclei (locus coeruleus for noradrenaline, raphe for serotonin, tuberomammillary nucleus for histamine) inhibit each other, so the brain sits in waking or in sleep and crosses between them quickly: Saper called it a flip-flop. The orexin cells of the lateral hypothalamus lean on the arousal side and keep waking stable, and the VLPO quietens them in turn, so sleep is still possible. People who lose those few tens of thousands of orexin cells have narcolepsy, and dogs with a broken orexin receptor gene showed why in 1999. Here each nucleus is one tile; in the brain each is a few tens of thousands of cells with its own transmitter.',
  },
  unlocks: ['vlpo', 'lc', 'orexin', 'alpha1', 'alpha2', 'ox'],
  notebook: [
    { id: '6-1-a',
      text: 'Waking and sleep are each stable because the two sets of cells {0} each other.',
      blanks: [{ answer: 'inhibit', options: ['inhibit', 'excite', 'ignore'] }],
      card: { q: 'What circuit makes sleep and waking two stable states?', a: 'Mutual inhibition between sleep-on (VLPO) and arousal nuclei: a flip-flop' } },
    { id: '6-1-b',
      text: 'Orexin cells hold waking steady by {0} the arousal cells, and the sleep-on cells {1} the orexin cells.',
      blanks: [
        { answer: 'exciting', options: ['exciting', 'inhibiting'] },
        { answer: 'quieten', options: ['quieten', 'excite'] },
      ],
      card: { q: 'What do orexin cells do in the sleep switch, and what happens when they are lost?', a: 'They excite the arousal side so waking holds; losing them causes narcolepsy' } },
    { id: '6-1-c',
      text: 'A modulatory receptor passes its effect on over about {0}, a fast synapse over about {1}.',
      blanks: [
        { answer: 'a second', options: ['a second', 'a millisecond', 'a minute'] },
        { answer: 'ten milliseconds', options: ['ten milliseconds', 'ten seconds', 'ten minutes'] },
      ],
      card: { q: 'How fast is a metabotropic (G-protein) receptor compared with an ionotropic one?', a: 'Hundreds of ms to seconds, against ~1-10 ms: it works through a G protein, not by being a channel itself' } },
    { id: '6-1-d',
      text: 'Noradrenaline for the brain comes from the {0}.',
      blanks: [{ answer: 'locus coeruleus', options: ['locus coeruleus', 'raphe nuclei', 'substantia nigra'] }],
      card: { q: 'Where do the brain\'s noradrenaline cells live, and how many are there?', a: 'Locus coeruleus, in the pons: about 30,000 cells projecting almost brain-wide' } },
    { id: '6-1-e', told: true,
      text: 'The orexin cells sit in the {0}, and there are only a few {1} of them.',
      blanks: [
        { answer: 'hypothalamus', options: ['hypothalamus', 'pons', 'thalamus'] },
        { answer: 'tens of thousands', options: ['tens of thousands', 'hundred', 'million'] },
      ],
      card: { q: 'Where do the orexin cells live?', a: 'The lateral hypothalamus: a few tens of thousands of cells, lost in narcolepsy' } },
  ],
  experiment: {
    id: '6-1-x',
    question: 'Take the orexin cells away, as narcolepsy does, and watch the same noisy day.',
    options: ['sleep for the whole day', 'waking for the whole day', 'waking and sleep alternating at random'], answer: 2,
    build: sleepBuild(SLEEP_ARMS({ ox: 0, vo: 0 })),
    test: 2,
    readout(r, { m, ports }) {
      return [{ label: 'switches', value: `${m.flips(r, ports.lc, ports.vlpo, 0, NOISY, { bin: 500, margin: 1 })} in 30 s` },
        { label: 'arousal (LC)', value: `${r1(m.hz(r, ports.lc))} Hz mean` }];
    },
    after: 'Without orexin both states still exist, but nothing holds the switch on one side, so a small push tips it either way. Losing those cells is what happens in type 1 narcolepsy, and it leaves both states unstable: sudden sleep by day and broken sleep by night.',
    card: { q: 'Why does losing orexin cells cause sudden sleep by day and broken sleep at night?', a: 'The sleep/wake switch loses its stabiliser, so both waking and sleep become easy to tip over' },
    label: 'orexin cells lost',
  },
  reference: sleepBuild(SLEEP_ARMS()),
  wrong: [
    { name: 'one-way inhibition only', build: sleepBuild(SLEEP_ARMS({ a2: 0, ox: 0, vo: 0 })), failId: 'no-wake' },
    { name: 'the return arm excites instead', build: sleepBuild([syn('lc', 'vlpo', 'alpha1', 3), ...SLEEP_ARMS({ a2: 0 })]), failId: 'no-wake' },
    { name: 'right idea, too weak', build: sleepBuild(SLEEP_ARMS({ a2: 2 })), failId: 'no-wake' },
    { name: 'mutual inhibition, no orexin', build: sleepBuild(SLEEP_ARMS({ ox: 0, vo: 0 })), failId: 'flicker' },
    { name: 'orexin too weak to hold it', build: sleepBuild(SLEEP_ARMS({ ox: 2 })), failId: 'flicker' },
    { name: 'orexin cells never quietened', build: sleepBuild(SLEEP_ARMS({ vo: 0 })), failId: 'wont-sleep' },
    { name: 'orexin on the sleep side', build: sleepBuild([syn('orx', 'vlpo', 'ox', 1), syn('lc', 'orx', 'alpha2', 3), syn('lc', 'vlpo', 'alpha2', 3)]), failId: 'orexin-off' },
  ],
};

// ===========================================================================
// 6-2 Not enough dopamine (the proof level for drugs)
//
// The basal ganglia of chapter 5 are given whole, but 85 % of the dopamine cells
// are lost (snc opts.loss), so close bids jam. The player's only parts are drugs.
// Tuned numbers (bids 10/15/20 and reorderings; winner's thalamus Hz, 500-800 ms;
// dopamine = mean level, normal 1.0; the healthy circuit gives 15 Hz):
//   no drug              nothing released        dopamine 0.15   'jammed'
//   levodopa             one channel, ~10 Hz     dopamine 0.45   pass (reference)
//   levodopa + MAO-B     one channel, ~15 Hz     dopamine 0.81   pass
//   levodopa + D2 block  one channel, ~8 Hz                      'd2-blocked'
//   MAO-B alone          nothing                 dopamine 0.27   'jammed'
//   D2 antagonist        nothing                 dopamine 0.15   'jammed'
//   releaser             two channels (10, 15)   dopamine 3.3    'two-released'
//   releaser + D2 block  selection looks right   dopamine 3.3    'too-much'
// (the last one is why the checks carry a dopamine ceiling: flooding the
// striatum and then blocking one of the two pathways is not a treatment)
// Not in the palette: the D2 agonist alone does not rescue this circuit in the
// rate engine (D1 cells still lack dopamine), unlike in the clinic.

// Close bids: with normal dopamine these select cleanly; with 85 % loss they jam.
// (Widely spaced bids, as in 5-3, still get through at 15 % dopamine.)
const BG_TESTS_6 = [
  ['no bids', [0, 0, 0], -1],
  ['three close bids', [10, 15, 20], 2],
  ['three close bids, reordered', [20, 10, 15], 0],
  ['three close bids, reordered again', [15, 20, 10], 1],
];

// The chapter-5 tiles, spread over the canvas for this chapter's layout.
const BG_XY = { ctx: [60, 170], snc: [150, 300], d1: [250, 60], d2: [255, 215], stn: [430, 130], gpe: [425, 295], gpi: [595, 65], thal: [700, 190] };
const bg6Tiles = (sncOpts) => bgTiles(sncOpts).map((n) => ({ ...n, x: BG_XY[n.id][0], y: BG_XY[n.id][1] }));

const sick = { nodes: bg6Tiles({ loss: 0.85 }), edges: bgEdges(true) };
const dosed = (...drugs) => ({ ...structuredClone(sick), drugs });
const healthy = { nodes: bg6Tiles(), edges: bgEdges(true), drugs: [] };

const dopamineReadout = (r, m) => {
  const da = m.modMean(r, 'da', ...BIDS_WINDOW);
  return [{ label: 'dopamine', value: `${pct(da)} of normal`, ok: da <= DA_MAX }];
};

// Selection can also be restored by flooding the striatum and then blocking D2,
// which is not a treatment: the ceiling says so in the circuit's own terms.
// And supplying dopamine while blocking D2 leaves the indirect pathway unable
// to feel it: the winning channel's D2 cells stay as loud as its D1 cells.
const DA_MAX = 2;
const D2_READ_MAX = 0.68;
const withDaCeiling = (tests, specs) => tests.map((t, i) => ({
  ...t,
  check: (r, ctx) => {
    const v = t.check(r, ctx) || {};
    if (!v.pass) return v;
    const da = ctx.m.modMean(r, 'da', ...BIDS_WINDOW);
    if (da > DA_MAX) return { pass: false, readouts: v.readouts, fail: { id: 'too-much', text: `Selection looks right here, but dopamine in the striatum is ${pct(da)} of normal. You have flooded it and then taken the flood off one of the two pathways. In the clinic that is how dyskinesia arises, and the striatum can no longer report how strong a bid was: the message is the dopamine level, not the receptor you left open.` } };
    const w = specs?.[i]?.[2] ?? -1;
    if (w < 0) return v;
    const direct = ctx.m.unitHz(r, ctx.ports.d1 || 'd1', ...BIDS_WINDOW)[w] || 0;
    const indirect = ctx.m.unitHz(r, ctx.ports.d2 || 'd2', ...BIDS_WINDOW)[w] || 0;
    const ratio = direct > 1 ? indirect / direct : 0;
    if (ratio <= D2_READ_MAX) return v;
    return {
      pass: false,
      readouts: [...(v.readouts || []), { label: 'winning channel, indirect pathway', value: `${pct(ratio)} of its direct pathway`, ok: false }],
      fail: { id: 'd2-blocked', text: `The bid does get through, but only the direct pathway is reading the dopamine you supplied: on the winning channel the indirect cells are still at ${pct(ratio)} of the direct ones, where dopamine should have quietened them to about three fifths. You are treating with one hand and blocking with the other. A D2 blocker makes parkinsonism worse, which is exactly the trouble antipsychotics cause.` },
    };
  },
}));

const notEnough = {
  id: '6-2',
  title: 'Not enough dopamine',
  engine: 'rate',
  client: 'Basal ganglia, in Parkinson\'s disease',
  job: 'This is the circuit you built in chapter 5, but most of its dopamine cells have died, and now when cortex bids for several actions, none gets through. Choose drugs that bring selection back: the strongest bid wins, only one action at a time, and nothing moves with no bid.',
  palette: {
    cells: [],
    receptors: [],
    channels: [],
    stp: false, rules: [], delays: [],
    drugs: ['levodopa', 'maob', 'd2block', 'amphetamine'],
    max: { cells: 0, edges: 0 },
  },
  rules: [],
  start: sick,
  tests: withDaCeiling(bgTests(dopamineReadout, BG_TESTS_6), BG_TESTS_6),
  view: null,
  hints: [
    'The wiring is fine. What is missing is dopamine. Which drugs leave the striatum with more of it?',
    'The surviving dopamine cells can make more dopamine if they are given its building block, a precursor. Slowing its breakdown helps a little more. Flooding the striatum with dopamine is too much.',
  ],
  reveal: {
    title: 'How the clinic does it: levodopa',
    text: 'In Parkinson\'s disease the dopamine cells of the substantia nigra die, and movement becomes slow and hard to start once a large part of them and of their striatal endings are gone. Levodopa is the molecule dopamine is made from: given as a drug it supplies the material, in surviving dopamine terminals and in serotonin terminals too. MAO-B inhibitors such as selegiline slow the breakdown of dopamine, a modest help on their own. Too much dopamine has the opposite problem: unwanted movements get through. Arvid Carlsson showed in 1957 that levodopa woke up animals whose dopamine had been drained, and shared a Nobel Prize for it in 2000.',
  },
  unlocks: ['levodopa', 'maob', 'd2block', 'amphetamine'],
  notebook: [
    { id: '6-2-a',
      text: 'With most dopamine cells lost, the basal ganglia let {0} action through.',
      blanks: [{ answer: 'no', options: ['no', 'every', 'the strongest'] }],
      card: { q: 'Why is it hard to start a movement in Parkinson\'s disease?', a: 'With little dopamine the direct route is too weak to lift the output\'s hold, so here no bid is released at all' } },
    { id: '6-2-b',
      text: 'Levodopa helps because it is a {0} of dopamine.',
      blanks: [{ answer: 'precursor', options: ['precursor', 'blocker', 'breakdown product'] }],
      card: { q: 'How does levodopa treat Parkinson\'s disease?', a: 'It is the molecule dopamine is made from: it gives the surviving terminals the material to release more' } },
    { id: '6-2-c',
      text: 'Slowing the breakdown of dopamine alone helps only {0}, because so little is released.',
      blanks: [{ answer: 'a little', options: ['a little', 'a lot'] }],
      card: { q: 'Why is an MAO-B inhibitor weak on its own in advanced Parkinson\'s disease?', a: 'It only slows the breakdown of what is released, and the few surviving cells release little' } },
    { id: '6-2-d',
      text: 'A dopamine releaser gives too much, and {0} action gets through.',
      blanks: [{ answer: 'more than one', options: ['more than one', 'no'] }],
      card: { q: 'What goes wrong in the basal ganglia with too much dopamine?', a: 'Weaker bids get through as well. In patients the unwanted movements of levodopa treatment involve changes in dopamine release and in the circuits answering it' } },
    { id: '6-2-e', told: true,
      text: 'The dopamine cells for the dorsal striatum sit in the {0}.',
      blanks: [{ answer: 'substantia nigra', options: ['substantia nigra', 'raphe nuclei', 'locus coeruleus'] }],
      card: { q: 'Where do the brain\'s dopamine cells live, and where do they project?', a: 'Midbrain: substantia nigra compacta to the dorsal striatum, VTA to accumbens and cortex' } },
  ],
  experiment: {
    id: '6-2-x',
    question: 'Put the dopamine cells back (no drug, no cell loss) and bid 10, 15 and 20 again. The weakest bid, action 1…',
    options: ['gets through as well', 'is held back', 'releases every action'], answer: 1,
    build: healthy,
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'thalamus', value: `${m.unitHz(r, ports.thal, ...BIDS_WINDOW).map((v) => Math.round(v)).join(' / ')} Hz` },
        { label: 'dopamine', value: `${pct(m.modMean(r, 'da', ...BIDS_WINDOW))} of normal` }];
    },
    after: 'With its dopamine the same circuit separates bids that differ by only a quarter: the winner comes through at about 15 Hz and the losers stay under 1 Hz. In this model dopamine is not itself the signal to move; it sets how readily the striatum answers cortex at all. Real dopamine cells do more than that, and can signal movement initiation themselves.',
    card: { q: 'What does dopamine do to the striatum\'s response to cortex?', a: 'It sets the gain: D1 cells respond more, D2 cells less, so bids separate instead of jamming' },
    label: 'dopamine cells intact',
  },
  reference: dosed('levodopa'),
  wrong: [
    { name: 'no drug', build: dosed(), failId: 'jammed' },
    { name: 'MAO-B inhibitor alone', build: dosed('maob'), failId: 'jammed' },
    { name: 'D2 antagonist', build: dosed('d2block'), failId: 'jammed' },
    { name: 'dopamine releaser', build: dosed('amphetamine'), failId: 'two-released' },
  ],
};

// ===========================================================================
// 6-3 A storm in the cortex (use-dependence)
//
// Two patches of cortex, each with recurrent NMDA excitation and its own
// inhibitory cells. The focus has lost some of its inhibition (gabaa 1 instead
// of 2), so a strong input sends it to the ceiling. The healthy patch is the
// side-effect test: the drug reaches it too.
// Tuned (focus peak in 3 s; healthy patch Hz during a 12 Hz input):
//   no drug                     peak 136   healthy 11.8   'storm'
//   GABA-A modulator (benzo)    peak  60   healthy  5.5   stops it, 'sedated'
//   sodium-channel blocker      peak  29   healthy 13.5   pass (reference)
//   cholinesterase inhibitor    peak 148   healthy 12.7   'storm' (worse)
//   H1 antagonist               peak 136   healthy 11.8   'storm' (no target)

const STORM_TILES = [
  tile('in1', 'input', 55, 165, 'input to the focus', { sealed: 'in' }),
  tile('ctxA', 'ctxE', 230, 65, 'the focus', { sealed: true }),
  tile('pvA', 'ctxI', 305, 215, 'its inhibitory cells', { sealed: true }),
  tile('in2', 'input', 430, 300, 'ordinary input', { sealed: 'in' }),
  tile('ctxB', 'ctxE', 610, 65, 'cortex nearby', { sealed: true }),
  tile('pvB', 'ctxI', 685, 215, 'its inhibitory cells', { sealed: true }),
  tile('bf', 'bf', 90, 300, 'basal forebrain (ACh)', { sealed: true }),
];
const stormBuild = (drugs = [], gA = 1) => ({
  nodes: STORM_TILES,
  edges: fix([
    syn('in1', 'ctxA', 'ampa', 2), syn('ctxA', 'ctxA', 'nmda', 2), syn('ctxA', 'pvA', 'ampa', 2), syn('pvA', 'ctxA', 'gabaa', gA),
    syn('in2', 'ctxB', 'ampa', 2), syn('ctxB', 'ctxB', 'nmda', 2), syn('ctxB', 'pvB', 'ampa', 2), syn('pvB', 'ctxB', 'gabaa', 2),
    syn('bf', 'ctxA', 'm1', 1), syn('bf', 'ctxB', 'm1', 1),
  ]),
  drugs,
});

const stormCheck = (r, { m, ports }) => {
  const peak = m.peakHz(r, ports.ctxA, 0, 3000), after = m.hz(r, ports.ctxA, 2000, 3000);
  const ok = peak < 75;
  return {
    pass: ok,
    readouts: [
      { label: 'the focus, at its worst', value: `${Math.round(peak)} Hz`, ok },
      { label: 'its inhibitory cells', value: `${Math.round(m.peakHz(r, ports.pvA, 0, 3000))} Hz peak`, ok: true },
      { label: 'a second after', value: `${r1(after)} Hz`, ok: true },
    ],
    fail: ok ? null : { id: 'storm', text: `The input set the focus off: it ran to ${Math.round(peak)} Hz, its cells firing as fast as they can, and dragged its inhibitory cells up with it. That is the discharge you were asked to stop.` },
  };
};

const sedationCheck = (r, { m, ports }) => {
  const b = m.hz(r, ports.ctxB, 700, 1200), pv = m.hz(r, ports.pvB, 700, 1200);
  const ok = b >= 8;
  return {
    pass: ok,
    readouts: [
      { label: 'input', value: '12 Hz', ok: true },
      { label: 'cortex nearby', value: `${r1(b)} Hz`, ok },
      { label: 'untreated, it answers at', value: '11.8 Hz', ok: true },
      { label: 'its inhibitory cells', value: `${r1(pv)} Hz, against 27.7 Hz untreated`, ok: true },
    ],
    fail: ok ? null : { id: 'sedated', text: `Healthy cortex answers at only ${r1(b)} Hz to an ordinary input, against about 12 Hz untreated. Your drug reached the whole brain and damped all of it: that is sedation.` },
  };
};

const storm = {
  id: '6-3',
  title: 'A storm in the cortex',
  engine: 'rate',
  client: 'Cortex, epilepsy clinic',
  job: 'A scar has left this patch of cortex short of inhibitory cells, and a strong input now sends it into a discharge at its ceiling rate. Find a drug that stops the discharge and still lets healthy cortex a few millimetres away answer an ordinary input.',
  palette: {
    cells: [],
    receptors: [],
    channels: [],
    stp: false, rules: [], delays: [],
    drugs: ['benzo', 'nablock', 'achei', 'antihist'],
    doses: [0.3, 1, 3],
    max: { cells: 0, edges: 0 },
  },
  rules: [],
  start: stormBuild(),
  tests: [
    { name: 'the focus is triggered', stimulus: { duration: 3000, inputs: { in1: C(60, 200, 700) } }, check: stormCheck, scope: { show: ['ctxA', 'pvA'], mode: 'rate' } },
    { name: 'ordinary traffic nearby', stimulus: { duration: 1500, inputs: { in2: C(12, 200, 1200) } }, check: sedationCheck, scope: { show: ['ctxB', 'pvB'], mode: 'rate' } },
  ],
  view: null,
  hints: [
    'Two of these drugs damp the cortex. One damps it whatever it is doing; the other damps it in proportion to how fast it is firing.',
    'Sodium channels spend time inactivated after each spike, and a cell firing at 100 Hz keeps them inactivated far more of the time than one firing at 10 Hz. A drug that prefers that state therefore builds up its block mostly in the storm. This is use-dependence.',
  ],
  reveal: {
    title: 'How the clinic does it: use-dependence',
    text: 'A focal seizure begins in a network in one part of the brain; a local loss of inhibition, as here, is one of the many ways such a network becomes prone to seizures. Benzodiazepines, which make GABA more effective at GABA-A receptors throughout the brain, stop a seizure quickly and are what is given for one that will not stop, but they sedate. Carbamazepine, phenytoin and lamotrigine bind inactivated sodium channels much more readily than resting ones, and fast firing leaves channels inactivated far more of the time, so the block builds up in the discharge and barely touches ordinary firing. Watch the inhibitory cells of the healthy patch while it does: they are the fastest cells there, so they feel the drug first, which is one reason drugs of this kind can make some kinds of seizure worse. Merritt and Putnam found phenytoin\'s anticonvulsant action in cats in 1936 and reported its clinical success in 1938, looking for exactly that: an anticonvulsant that did not sedate.',
  },
  unlocks: ['ctxE', 'ctxI', 'benzo', 'nablock', 'achei'],
  notebook: [
    { id: '6-3-a',
      text: 'A sodium-channel blocker of this kind damps a cell firing at 100 Hz {0} than one firing at 10 Hz.',
      blanks: [{ answer: 'much more', options: ['much more', 'much less', 'exactly as much'] }],
      card: { q: 'Why does a use-dependent sodium-channel blocker stop a seizure without stopping normal firing?', a: 'It binds channels in the inactivated state, which fast firing produces far more often' } },
    { id: '6-3-b',
      text: 'A positive allosteric modulator makes the transmitter\'s own effect bigger, so where there is no transmitter it does {0}.',
      blanks: [{ answer: 'nothing', options: ['nothing', 'the same', 'the opposite'] }],
      card: { q: 'How does a benzodiazepine strengthen GABA-A inhibition?', a: 'It binds at a site of its own and makes GABA\'s effect bigger; at ordinary doses it needs GABA to open the channel' } },
    { id: '6-3-c',
      text: 'The drug reaches every GABA-A synapse in the brain, which is why it also makes the patient {0}.',
      blanks: [{ answer: 'sleepy', options: ['sleepy', 'alert', 'nothing at all'] }],
      card: { q: 'Why do benzodiazepines sedate when used as anticonvulsants?', a: 'GABA-A receptors are widespread, so the drug strengthens inhibition well beyond the focus' } },
    { id: '6-3-d',
      text: 'A cholinesterase inhibitor leaves more acetylcholine about, which makes cortex {0} excitable.',
      blanks: [{ answer: 'more', options: ['more', 'less'] }],
      card: { q: 'What does a cholinesterase inhibitor do to cortex in this model?', a: 'It leaves more acetylcholine about, which raises cortical excitability and makes the discharge worse' } },
    { id: '6-3-e', told: true,
      text: 'The acetylcholine that reaches the cortex comes from the {0}, and the cells that supply the thalamus sit in the {1}.',
      blanks: [
        { answer: 'basal forebrain', options: ['basal forebrain', 'locus coeruleus', 'raphe nuclei'] },
        { answer: 'brainstem', options: ['brainstem', 'striatum', 'cerebellum'] },
      ],
      card: { q: 'Where does the brain\'s acetylcholine come from?', a: 'The basal forebrain (nucleus basalis) for the cortex and the brainstem for the thalamus; striatal interneurons supply the striatum itself' } },
  ],
  experiment: {
    id: '6-3-x',
    question: 'Give the focus back the inhibition it lost (its GABA-A synapse at normal strength, no drug), and trigger it again.',
    options: ['it still discharges', 'it answers the input and stops', 'it falls silent'], answer: 1,
    build: stormBuild([], 2),
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'the focus, at its worst', value: `${Math.round(m.peakHz(r, ports.ctxA, 0, 3000))} Hz` }];
    },
    after: 'The fault is a few millimetres of cortex with too little inhibition, and the repair that would fix it exactly is local. A drug carried in the blood is not: it reaches the same target in every patch of cortex, if not quite equally, and the art of the clinic is choosing a target that is busiest where the disease is.',
    card: { q: 'Why can a drug never be as precise as fixing the circuit?', a: 'The blood carries it to its target wherever that target is; selectivity has to come from state or rate, not place' },
    label: 'inhibition restored',
  },
  reference: stormBuild(['nablock']),
  wrong: [
    { name: 'no drug', build: stormBuild([]), failId: 'storm' },
    { name: 'GABA-A positive modulator', build: stormBuild(['benzo']), failId: 'sedated' },
    { name: 'cholinesterase inhibitor', build: stormBuild(['achei']), failId: 'storm' },
    { name: 'H1 antagonist (no target here)', build: stormBuild(['antihist']), failId: 'storm' },
  ],
};

// ===========================================================================
// 6-4 The dose that stops working (receptor adaptation: tolerance, withdrawal)
//
// Dopamine cells are given; the player builds the brake that the opioid acts
// on. Only the VTA GABA cells carry μ receptors (part params.express), so a
// brake made of ordinary cortical inhibitory cells does nothing.
// The three protocols run on the slow clock. With the brake at strength 1
// (dopamine cells resting at 1.7 Hz):
//   days 0-2   drug-free          dopamine 1.67 Hz   brake 10.0 Hz
//   day 2      the drug starts    dopamine 4.30      brake  1.7
//   days 14-16 still on the drug  dopamine 2.22      brake  8.0   (tolerance)
//   days 16-17 stopped            dopamine 0.41      brake 18.0   (withdrawal)
//   days 26-30 a fortnight later  dopamine 1.66      brake 10.0   (recovered)
// A blocker on day 8 of the drug drops dopamine to 0.61 Hz at once; the same
// blocker in a drug-free system changes nothing (the model has no endogenous
// opioid tone). Strength 2 or 3 leaves the dopamine cells nearly silent at rest.

const OPI_TILES = [tile('vta', 'vta', 560, 130, 'dopamine cells (VTA)', { sealed: 'out' })];
const opiBuild = (cell, s = 1) => ({
  nodes: [...OPI_TILES, ...(cell ? [{ id: 'brake', type: cell, x: 260, y: 200, port: 'brake', label: 'the brake' }] : [])],
  edges: cell ? [syn('brake', 'vta', 'gabaa', s)] : [],
  drugs: [],
});
const OPI_SCOPE = { show: ['vta', 'brake'], mode: 'rate' };
const DAYS = { step: 0.5, duration: 800 };
const hzD = (r, m, id, a, z) => m.hzDays(r, id, a, z);

const toleranceCheck = (r, { m, ports }) => {
  const v = (a, z) => hzD(r, m, ports.vta, a, z);
  const base = v(0, 2), first = v(2, 2.6), late = v(14, 16), off = v(16, 17), later = v(26, 30);
  const rose = first > 1.8 * base, tol = late < base + 0.5 * (first - base);
  const dip = off < 0.7 * base, back = Math.abs(later - base) < 0.3 * base;
  const quiet = base < 1;
  const b = (a, z) => (ports.brake ? hzD(r, m, ports.brake, a, z) : null);
  const brake = (label, a, z) => (ports.brake ? [{ label, value: `${r1(b(a, z))} Hz`, ok: true }] : []);
  const readouts = [
    { label: 'dopamine cells, before the drug', value: `${r1(base)} Hz`, ok: !quiet },
    { label: 'the first days on it', value: `${r1(first)} Hz`, ok: rose },
    { label: 'after a fortnight on it', value: `${r1(late)} Hz`, ok: tol },
    { label: 'the day after stopping', value: `${r1(off)} Hz`, ok: dip },
    { label: 'a fortnight after that', value: `${r1(later)} Hz`, ok: back },
    ...brake('the brake cells, before the drug', 0, 2),
    ...brake('the brake, first days on it', 2, 2.6),
    ...brake('the brake, after a fortnight', 14, 16),
    ...brake('the brake, the day after stopping', 16, 17),
  ];
  let fail = null;
  if (!rose) fail = { id: 'no-effect', text: `The drug did nothing at all: ${r1(first)} Hz against ${r1(base)} Hz before it. It can only act where its receptor is, and the cells you used do not carry one.` };
  else if (quiet) fail = { id: 'too-quiet', text: `The drug works, but the brake is so strong that the dopamine cells rest at ${r1(base)} Hz, almost silent. In the midbrain they tick over at a few Hz; make the brake lighter.` };
  else if (!tol || !dip || !back) fail = { id: 'no-adapt', text: 'The effect neither faded nor rebounded in the way this system does.' };
  return { pass: !fail, readouts, fail };
};

const blockerCheck = (adapted) => (r, { m, ports }) => {
  const v = (a, z) => hzD(r, m, ports.vta, a, z);
  const base = v(0, 2), before = adapted ? v(7, 8) : v(3, 4), during = adapted ? v(8, 9) : v(4, 5);
  const ok = adapted ? during < 0.7 * base : Math.abs(during - before) < 0.2 * base + 0.1;
  const readouts = [
    { label: 'before any drug', value: `${r1(base)} Hz`, ok: true },
    { label: 'the day before the blocker', value: `${r1(before)} Hz`, ok: true },
    { label: 'on the blocker', value: `${r1(during)} Hz`, ok },
  ];
  let fail = null;
  if (!ok && adapted) fail = { id: 'no-precip', text: `The blocker did not uncover anything: ${r1(during)} Hz, still around the old resting rate. In a system that has adapted to the drug, blocking the receptor should drop it below baseline at once.` };
  else if (!ok) fail = { id: 'blocker-alone', text: `The blocker changed the resting rate on its own (${r1(before)} to ${r1(during)} Hz), which it should not: there is no opioid here for it to displace.` };
  return { pass: !fail, readouts, fail };
};

const adaptation = {
  id: '6-4',
  title: 'The dose that stops working',
  engine: 'rate',
  client: 'Midbrain, pain medicine',
  job: 'A μ-opioid agonist raises the firing of these dopamine cells, though here the dopamine cells carry no μ receptors of their own. Build the brake it really acts on, and leave the dopamine cells ticking over at their normal resting rate of a few Hz. Then watch what a fortnight of treatment does, and what stopping does.',
  palette: {
    cells: ['vtagaba', 'ctxI'],
    receptors: ['gabaa'],
    channels: [],
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 1, edges: 1 },
  },
  rules: [],
  start: opiBuild(null),
  tests: [
    { name: 'a fortnight of treatment, then stopping', stimulus: { days: 30, ...DAYS, drugs: { morphine: [[2, 16]] } }, check: toleranceCheck, scope: OPI_SCOPE },
    { name: 'a blocker on day 8 of treatment', stimulus: { days: 14, ...DAYS, drugs: { morphine: [[2, 12]], naloxone: [[8, 9]] } }, check: blockerCheck(true), scope: OPI_SCOPE },
    { name: 'the blocker on its own', stimulus: { days: 8, ...DAYS, drugs: { naloxone: [[4, 5]] } }, check: blockerCheck(false), scope: OPI_SCOPE },
  ],
  view: null,
  hints: [
    'Inhibiting an inhibitor excites. Which of these two kinds of cell carries the receptor the drug acts on? Their cards say.',
    'The VTA GABA cells carry μ-opioid receptors; the drug quietens them, and the dopamine cells they were holding down fire more. This is disinhibition, as in chapter 3. Watch the brake cells themselves over the fortnight.',
  ],
  reveal: {
    title: 'How the brain does it: adaptation',
    text: 'μ-opioid receptors sit on the GABA cells of the ventral tegmental area and the periaqueductal grey, and on spinal and brainstem pain pathways; their natural ligands are the endorphins and enkephalins. Quietening a GABA cell lets whatever it was holding down fire more, which is how opioids raise dopamine cell firing without exciting a dopamine cell directly: Johnson and North showed it in slices in 1992 (some dopamine cells answer opioids themselves as well; here they do not). Keep a receptor occupied for days and two things happen: it answers less, and the cell builds up signalling of its own that pulls the other way. Both blunt the drug, which is tolerance; the opposing pull is what is left when the drug goes, which is withdrawal. In this model they are one slow term that grows against the drug and takes days to fade: one adaptation, seen once while the drug is there and once after it has gone. It is why a blocker given to someone who has adapted brings on withdrawal within minutes, and why the clinic reduces such drugs slowly rather than stopping them.',
  },
  unlocks: ['vtagaba', 'mu', 'morphine', 'naloxone'],
  notebook: [
    { id: '6-4-a',
      text: 'The drug raises dopamine cell firing by {0} the cells that hold them down.',
      blanks: [{ answer: 'inhibiting', options: ['inhibiting', 'exciting', 'replacing'] }],
      card: { q: 'How does a μ-opioid agonist raise dopamine cell firing?', a: 'By inhibiting the GABA cells that hold them down: disinhibition, not direct excitation' } },
    { id: '6-4-b',
      text: 'Tolerance and withdrawal are {0} opposing adaptation, seen while the drug is there and after it has gone.',
      blanks: [{ answer: 'one', options: ['one', 'two unrelated'] }],
      card: { q: 'What is the relation between tolerance and withdrawal?', a: 'One adaptation seen twice: the cells build a pull against the drug, which fades its effect and then, uncovered, overshoots' } },
    { id: '6-4-c',
      text: 'Blocking the receptor in a system that has adapted to the drug brings the rebound on {0}.',
      blanks: [{ answer: 'at once', options: ['at once', 'after a fortnight', 'never'] }],
      card: { q: 'Why does an antagonist cause withdrawal in someone adapted to an agonist?', a: 'It strips the drug\'s effect in minutes and leaves the slow opposing adaptation uncovered: precipitated withdrawal' } },
    { id: '6-4-d',
      text: 'The same blocker, given where there is no drug and no adaptation, does {0}.',
      blanks: [{ answer: 'almost nothing', options: ['almost nothing', 'the same thing'] }],
      card: { q: 'What does a receptor antagonist do when its receptor is not being stimulated?', a: 'Very little: an antagonist can only remove what an agonist is doing' } },
    { id: '6-4-e',
      text: 'In this model the adaptation takes about {0} to build and about as long to undo.',
      blanks: [{ answer: 'a week', options: ['a week', 'a minute', 'a year'] }],
      card: { q: 'How fast is receptor adaptation, against the receptor\'s own signalling?', a: 'Signalling in seconds; the adaptation here in days to a couple of weeks, either way. Real receptors can desensitise within minutes, and slower changes build and fade at their own rates' } },
  ],
  experiment: {
    id: '6-4-x',
    question: 'Watch the brake cells themselves through the fortnight on the drug. Between the first days and the fourteenth they…',
    options: ['stay as quiet as they were on day 2', 'climb back to nearly their old rate', 'fall silent altogether'], answer: 1,
    build: opiBuild('vtagaba'),
    test: 0,
    readout(r, { m, ports }) {
      return [{ label: 'brake, before the drug', value: `${r1(hzD(r, m, ports.brake, 0, 2))} Hz` },
        { label: 'brake, first days on it', value: `${r1(hzD(r, m, ports.brake, 2, 2.6))} Hz` },
        { label: 'brake, after a fortnight', value: `${r1(hzD(r, m, ports.brake, 14, 16))} Hz` },
        { label: 'brake, the day after stopping', value: `${r1(hzD(r, m, ports.brake, 16, 17))} Hz` }];
    },
    after: 'The drug is still there on day 14, at the same dose, and the cells it is supposed to be inhibiting are firing almost as fast as before it started. Nothing about the drug changed: these cells have built up a drive of their own against it, which cancels most of what it does. Take the drug away and that drive is left with nothing to oppose, so the same cells overshoot to nearly twice their old rate for days.',
    card: { q: 'Where does tolerance happen?', a: 'In the cells, not in the drug: the same dose arrives, the receptor answers less and the cell builds a pull against it' },
    label: 'the brake cells',
  },
  reference: opiBuild('vtagaba'),
  wrong: [
    { name: 'no brake at all', build: opiBuild(null), failId: 'no-effect' },
    { name: 'a brake without the receptor', build: opiBuild('ctxI'), failId: 'no-effect' },
    { name: 'the right cells, too strong a brake', build: opiBuild('vtagaba', 2), failId: 'too-quiet' },
  ],
};

// ===========================================================================
// 6-5 The cell that listens to itself (autoreceptors, and a slow change)
//
// The serotonin cells of the raphe project to hippocampal pyramidal cells
// (given). The player adds the autoreceptor: the raphe's own 5-HT1A receptor,
// as a self-projection. A reuptake blocker is then given from day 7 of a
// six-week run. Over that run the engine's slow adaptation (5ht1a adaptAuto
// 0.9, tauSlow 7 days) desensitises the autoreceptor.
// Tuned (serotonin level, 1 = normal; raphe Hz; hippocampal Hz; drug-free
// days 3-7, then the first day on it, then weeks 5-6):
//   5-HT1A autoreceptor 2   level 0.56 1.38 2.06   raphe 1.12 0.68 1.03   (reference)
//   5-HT1A autoreceptor 3   level 0.37 0.65 1.13   raphe 0.73 0.33 0.56   'too-tight'
//   5-HT1A autoreceptor 1   level 0.74 2.37 2.86   raphe 1.48 1.17 1.43   too weak
//   5-HT2A self-projection  level 2.67 12.4 11.7   raphe 5.33 6.32 5.86   runs away
//   no autoreceptor         level 1.00 3.98 4.00   raphe 2.00 2.00 2.00
// The hippocampal cells (reference) go 6.4 -> 4.4 -> 3.8 Hz: the change at six
// weeks is 1.3 times the change on the first day. The drug-free check (level at
// least half of normal, firing at least 1 Hz) is what rules strength 3 out.

const SSRI_TILES = [
  tile('in', 'input', 70, 300, 'input to the hippocampus', { sealed: 'in' }),
  tile('raphe', 'raphe', 230, 130, 'raphe (serotonin cells)'),
  tile('ca1', 'ca1', 610, 150, 'hippocampal cells', { sealed: true }),
];
const ssriBuild = (auto, as = 2) => ({
  nodes: SSRI_TILES,
  edges: [...fix([syn('in', 'ca1', 'ampa', 1), syn('raphe', 'ca1', '5ht1a', 2)]),
    ...(auto ? [syn('raphe', 'raphe', auto, as)] : [])],
  drugs: [],
});
const SSRI_STIM = { days: 42, step: 0.5, duration: 1000, inputs: { in: C(20) }, drugs: { ssri: [[7, 42]] } };
const SSRI_WINDOWS = { before: [3, 7], day1: [7.4, 8.1], weeks: [35, 42] };

const autoCheck = (r, { m, ports }) => {
  const R = (w) => m.hzDays(r, ports.raphe, ...SSRI_WINDOWS[w]);
  const L = (w) => m.levelDays(r, ports.raphe, ...SSRI_WINDOWS[w]);
  const before = R('before'), day1 = R('day1'), weeks = R('weeks');
  const fell = day1 < 0.7 * before, recovered = weeks > 1.25 * day1, climbed = L('weeks') > 1.25 * L('day1');
  const tight = L('before') < 0.5 || before < 1;
  const ok = fell && recovered && climbed && !tight;
  const readouts = [
    { label: 'serotonin, drug-free', value: `${pct(L('before'))} of normal`, ok: !tight },
    { label: 'firing, drug-free', value: `${r1(before)} Hz`, ok: !tight },
    { label: 'serotonin, first day on it', value: `${pct(L('day1'))}`, ok: true },
    { label: 'firing, first day on it', value: `${r1(day1)} Hz`, ok: fell },
    { label: 'serotonin, weeks 5-6', value: `${pct(L('weeks'))}`, ok: climbed },
    { label: 'firing, weeks 5-6', value: `${r1(weeks)} Hz`, ok: recovered },
  ];
  let fail = null;
  if (tight) fail = { id: 'too-tight', text: `Before any drug at all, these cells idle at ${r1(before)} Hz and the serotonin they release is ${pct(L('before'))} of normal. Negative feedback this tight strangles the system it is meant to steady; in the brainstem these cells tick along at 1 to 2 Hz with their autoreceptors in place. Use a lighter touch.` };
  else if (day1 > before) fail = { id: 'self-excites', text: `The drug raised the serotonin level and the cells answered by firing faster still (${r1(before)} to ${r1(day1)} Hz), which runs away. A cell that listens to its own transmitter has to be slowed by it, not spurred on.` };
  else if (!fell) fail = { id: 'no-fall', text: `The serotonin level rose the first day, but the cells went on firing at ${r1(day1)} Hz against ${r1(before)} Hz before. Right idea, if you placed something: these cells feel their own serotonin, and strongly.` };
  else if (!recovered || !climbed) fail = { id: 'no-recovery', text: 'The firing fell and stayed down: nothing gave way over the weeks.' };
  return { pass: ok, readouts, fail };
};

const targetCheck = (r, { m, ports }) => {
  const T = (w) => m.hzDays(r, ports.ca1, ...SSRI_WINDOWS[w]);
  const base = T('before'), early = base - T('day1'), late = base - T('weeks');
  const ok = early > 0 && late > 1.15 * early;
  return {
    pass: ok,
    readouts: [
      { label: 'drug-free', value: `${r1(base)} Hz`, ok: true },
      { label: 'first day on the drug', value: `${r1(T('day1'))} Hz`, ok: true },
      { label: 'weeks 5-6', value: `${r1(T('weeks'))} Hz`, ok },
      { label: 'the change, first day', value: `${r1(early)} Hz`, ok: true },
      { label: 'the change, weeks 5-6', value: `${r1(late)} Hz`, ok },
    ],
    fail: ok ? null : { id: 'not-delayed', text: `The hippocampal cells felt the whole change on the first day (${r1(early)} Hz then, ${r1(late)} Hz at six weeks). What this circuit does slowly is let the serotonin level keep climbing, and that needs the cells' own brake to give way.` },
  };
};

const autoreceptor = {
  id: '6-5',
  title: 'The cell that listens to itself',
  engine: 'rate',
  client: 'Raphe nuclei and hippocampus',
  job: 'A serotonin reuptake blocker will be given from the end of the first week. As it stands these cells do not feel their own transmitter at all. Give them the receptor they carry in the brainstem, and see what the drug then does on its first day and after six weeks.',
  palette: {
    cells: [],
    receptors: ['5ht1a', '5ht2a'],
    channels: [],
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 0, edges: 1 },
    self: true,
  },
  rules: [],
  start: ssriBuild(null),
  tests: [
    { name: 'six weeks of a reuptake blocker', stimulus: SSRI_STIM, check: autoCheck, scope: { show: ['raphe'], mode: 'rate' } },
    { name: 'what the hippocampal cells see', stimulus: SSRI_STIM, check: targetCheck, scope: { show: ['ca1'], mode: 'rate' } },
  ],
  view: null,
  hints: [
    'A cell can synapse on itself, and a nucleus can carry receptors for the very transmitter it releases. Which of these two serotonin receptors would slow a cell down?',
    'The autoreceptor is 5-HT1A, and it is inhibitory: more serotonin in the cleft, less firing. It is also the receptor in this chapter that desensitises when it is over-stimulated for a fortnight.',
  ],
  reveal: {
    title: 'How the brain does it: the autoreceptor',
    text: 'The serotonin cells of the raphe nuclei, a few hundred thousand of them along the brainstem midline, carry 5-HT1A receptors on themselves: serotonin slows its own release, which is how a broadcast system keeps its level steady. A reuptake blocker therefore does two opposite things at once, and the firing drops in the first days, which Blier and de Montigny recorded in the rat in 1983: fewer serotonin cells active after two days of treatment, and normal firing again after a fortnight. The autoreceptor desensitises over the following weeks and the firing comes back while the drug is still being taken. This is a well-measured slow change and the clearest case of a receptor adapting to a drug in the other direction; whether it is what sets the weeks a clinical antidepressant effect takes is still argued, and attempts to short-circuit it with a 5-HT1A blocker have not settled the question.',
  },
  unlocks: ['raphe', '5ht1a', '5ht2a', 'ssri', 'ht1ablock'],
  notebook: [
    { id: '6-5-a',
      text: 'An autoreceptor is a receptor for a cell\'s own transmitter; this one {0} the cell.',
      blanks: [{ answer: 'slows', options: ['slows', 'speeds up'] }],
      card: { q: 'What is an autoreceptor for?', a: 'Negative feedback on a cell\'s own transmitter: it holds the released level steady. Not all of them inhibit - some make release easier' } },
    { id: '6-5-b',
      text: 'A reuptake blocker needs the cells to be {0}, because it only slows the clearing of what they release.',
      blanks: [{ answer: 'firing', options: ['firing', 'silent', 'adapted'] }],
      card: { q: 'What is the difference between a reuptake blocker and a releaser?', a: 'A blocker only amplifies what firing releases; a releaser pushes transmitter out whether the cell fires or not' } },
    { id: '6-5-c',
      text: 'On the first day the drug raises the serotonin level and the cells fire {0}.',
      blanks: [{ answer: 'less', options: ['less', 'more', 'the same'] }],
      card: { q: 'What does an SSRI do to serotonin cell firing on the first day?', a: 'It lowers it: the extra serotonin around their own cell bodies and dendrites reaches their 5-HT1A autoreceptors' } },
    { id: '6-5-d',
      text: 'Over several weeks on the drug the autoreceptor {0} and the firing comes back.',
      blanks: [{ answer: 'desensitises', options: ['desensitises', 'multiplies', 'disappears'] }],
      card: { q: 'What slow change does an SSRI make in the raphe, and over what time?', a: '5-HT1A autoreceptors desensitise over 1-3 weeks, so firing recovers while the level stays high' } },
    { id: '6-5-e', told: true,
      text: 'Serotonin for the whole forebrain comes from the {0}.',
      blanks: [{ answer: 'raphe nuclei', options: ['raphe nuclei', 'locus coeruleus', 'basal forebrain'] }],
      card: { q: 'Where do the brain\'s serotonin cells live?', a: 'The raphe nuclei, along the brainstem midline: a few hundred thousand cells projecting throughout the brain' } },
  ],
  experiment: {
    id: '6-5-x',
    question: 'Give a 5-HT1A blocker alongside, from the beginning. On the first days of the reuptake blocker, the serotonin level now rises…',
    options: ['less than before', 'about as much as before', 'further than before'], answer: 2,
    build: { ...ssriBuild('5ht1a'), drugs: ['ht1ablock'] },
    test: 0,
    readout(r, { m, ports }) {
      const L = (w) => m.levelDays(r, ports.raphe, ...SSRI_WINDOWS[w]);
      return [{ label: 'serotonin, drug-free', value: pct(L('before')) },
        { label: 'serotonin, first day on it', value: pct(L('day1')) },
        { label: 'firing, drug-free', value: `${r1(m.hzDays(r, ports.raphe, ...SSRI_WINDOWS.before))} Hz` },
        { label: 'firing, first day on it', value: `${r1(m.hzDays(r, ports.raphe, ...SSRI_WINDOWS.day1))} Hz` }];
    },
    after: 'With the brake held off, the level reaches about 260 % of normal on the first day instead of about 140 %, and the firing dips by a fifth instead of a third. This is why pindolol was tried alongside antidepressants. It is not a clean experiment in a patient either: the same receptor sits on forebrain cells, and the blocker reaches those too.',
    card: { q: 'Why is blocking an autoreceptor not a clean way to raise a transmitter\'s effect?', a: 'The same receptor subtype usually sits on the target cells too, and a drug cannot tell them apart' },
    label: 'with a 5-HT1A blocker',
  },
  reference: ssriBuild('5ht1a'),
  wrong: [
    { name: 'no autoreceptor', build: ssriBuild(null), failId: 'no-fall' },
    { name: 'the excitatory serotonin receptor', build: ssriBuild('5ht2a', 3), failId: 'self-excites' },
    { name: 'right idea, too weak', build: ssriBuild('5ht1a', 1), failId: 'no-fall' },
    { name: 'the brake too tight', build: ssriBuild('5ht1a', 3), failId: 'too-tight' },
  ],
};

// ===========================================================================
// 6-6 Sleep pressure (adenosine, caffeine, and receptors drifting the other way)
//
// The 6-1 switch again, with a patch of working cortex and the adenosine node,
// whose level follows the mean activity of the glutamate populations (tau 4 h).
// The player adds one projection from adenosine; only A1 on the arousal side
// is strong enough to tip the flip-flop, and caffeine (A1/A2A antagonist) then
// holds waking although the adenosine is still there. Over a fortnight on it
// the A1 receptors drift the other way (adapt 0.3, tauSlow 5 days), so when the
// drug stops the same adenosine bites harder than it ever did: the rebound.
// A1's adapt was raised from 0.3 to 0.9 (modulators.js) so that the fade during
// the fortnight is visible and not a 3 % wobble: on the reference the arousal
// cells run at 6.6 Hz a day in the first days on caffeine, 5.5 Hz in week 2 and
// 0.0 Hz in the week after stopping, against 4.8 Hz a day drug-free.
// Tuned (LC Hz in the morning and at the end of the day; LC Hz on days 10-15
// while on caffeine and on days 22-24 after stopping; one day at step 0.125,
// three weeks at a step of a day, so each point there is a day's average):
//   A1 -> LC 3   (reference)  4.5 -> 0.0, VLPO 7.2   on 5.5  after 0.0  VLPO 5.6
//   A1 -> LC 2                6.9 -> 6.2             never sleeps
//   A1 -> LC 1                8.1 -> 7.6             never sleeps
//   A1 -> orexin cells 3      4.5 -> 3.4             leans on waking, never sleeps
//   A1 -> VLPO 3             9.3 -> 9.0              wrong side: quietens sleep-on cells
//   A1 -> cortex 3            9.2 -> 8.9             lowers its own pressure
//   A2A -> LC 3              14.5 -> 15.4            excitatory: more awake
//   nothing                   9.2 -> 8.9
// On caffeine the reference ends the day at 6.8 Hz with the adenosine level at
// 1.86 of the morning: the pressure is unfelt, not gone.

const ADO_TILES = [
  tile('in', 'input', 55, 130, 'the day\'s work', { sealed: 'in' }),
  tile('ctx', 'ctxE', 230, 55, 'cortex at work', { sealed: 'out' }),
  tile('ado', 'adenosine', 430, 55, 'adenosine'),
  tile('orx', 'orexin', 120, 290, 'orexin cells', { sealed: 'out' }),
  tile('lc', 'lc', 650, 170, 'locus coeruleus', { opts: { base: 4 }, sealed: 'out' }),
  tile('vlpo', 'vlpo', 390, 300, 'VLPO (sleep-on)', { opts: { base: 8 }, sealed: 'out' }),
];
const adoBuild = (edges, drugs = []) => ({
  nodes: ADO_TILES,
  edges: [...fix([syn('in', 'ctx', 'ampa', 1), syn('lc', 'ctx', 'alpha1', 3),
    syn('vlpo', 'lc', 'gabaa', 3), syn('lc', 'vlpo', 'alpha2', 3), syn('orx', 'lc', 'ox', 3), syn('vlpo', 'orx', 'gabaa', 2)]),
  ...edges],
  drugs,
});
const adoArm = (to, receptor = 'a1', strength = 3) => [syn('ado', to, receptor, strength)];
const ADO_SCOPE = { show: ['lc', 'vlpo', 'ado'], mode: 'rate' };
const ADO_DAY = { days: 1, step: 0.125, duration: 1000, inputs: { in: C(5) }, init: { lc: 40, orx: 20 } };
const ADO_WEEKS = { days: 24, step: 1, duration: 1000, inputs: { in: C(5) }, init: { lc: 40, orx: 20 }, drugs: { caffeine: [[2, 16]] } };

// The A1 projection the player is being asked for, if it is there at all: used
// only to tell "on the wrong cells" from "on the right cells, too weak".
const a1OnArousal = (build, lc) => (build.edges || []).find((e) => e.to === lc && e.receptor === 'a1' && !e.fixed);

const pressureCheck = (caffeine) => (r, { m, ports, build }) => {
  const morning = m.hzDays(r, ports.lc, 0, 0.3);
  const night = m.hzDays(r, ports.lc, 0.85, 1);
  const vlpo = m.hzDays(r, ports.vlpo, 0.85, 1);
  const level = m.levelDays(r, ports.ado, 0.85, 1);
  const woke = morning > 2;
  const slept = night < 1 && vlpo > 4;
  const ok = caffeine ? woke && night > 2 : woke && slept;
  const readouts = [
    { label: 'arousal cells, morning', value: `${r1(morning)} Hz`, ok: woke },
    { label: 'arousal cells, end of the day', value: `${r1(night)} Hz`, ok: caffeine ? night > 2 : night < 1 },
    { label: 'sleep-on cells, end of the day', value: `${r1(vlpo)} Hz`, ok: caffeine ? true : vlpo > 4 },
    { label: 'adenosine, end of the day', value: `${pct(level)} of the morning level`, ok: true },
  ];
  let fail = null;
  if (!woke) fail = { id: 'never-wakes', text: `These cells were asleep by the morning (${r1(morning)} Hz). Sleep pressure has to build through the day, not sit on the switch from the start.` };
  else if (!caffeine && night > morning) fail = { id: 'more-awake', text: `By the end of the day the arousal cells were firing faster than in the morning (${r1(morning)} to ${r1(night)} Hz). The adenosine is reaching a receptor that excites the cell it sits on. Adenosine has two, and only one of them is inhibitory.` };
  else if (!caffeine && !slept) {
    const arm = a1OnArousal(build, ports.lc);
    fail = arm
      ? { id: 'too-weak', text: `The receptor is on the right cells, but a strength ${arm.strength} push is too weak to carry the switch over: a day's work built the adenosine up to ${pct(level)} of the morning level and the arousal cells still ended the day at ${r1(night)} Hz. A flip-flop holds itself in place, so the push has to be strong enough to break it.` }
      : { id: 'no-sleep', text: `A day's work built the adenosine up to ${pct(level)} of the morning level and the switch never crossed: the arousal cells ended the day at ${r1(night)} Hz. Nothing in your circuit lets that pressure push on the side that holds waking on.` };
  }
  else if (caffeine && night <= 2) fail = { id: 'caffeine-no-grip', text: 'The circuit fell asleep even with the adenosine receptors blocked, so whatever puts it to sleep here is not adenosine.' };
  return { pass: ok, readouts, fail };
};

const reboundCheck = (r, { m, ports }) => {
  const free = m.hzDays(r, ports.lc, 0, 2);
  const early = m.hzDays(r, ports.lc, 3, 5);
  const on = m.hzDays(r, ports.lc, 10, 15);
  const off = m.hzDays(r, ports.lc, 22, 24);
  const vlpo = m.hzDays(r, ports.vlpo, 22, 24);
  const held = on > 3, rebound = off < 2 && off < 0.5 * on && vlpo > 1;
  const ok = held && rebound;
  return {
    pass: ok,
    readouts: [
      { label: 'arousal, before the drug', value: `${r1(free)} Hz (daily mean)`, ok: true },
      { label: 'arousal, first days on it', value: `${r1(early)} Hz (daily mean)`, ok: held },
      { label: 'arousal, week 2 on it', value: `${r1(on)} Hz (daily mean)`, ok: held },
      { label: 'arousal, after stopping', value: `${r1(off)} Hz (daily mean)`, ok: rebound },
      { label: 'sleep-on, after stopping', value: `${r1(vlpo)} Hz (daily mean)`, ok: rebound },
    ],
    fail: ok ? null : (held
      ? { id: 'no-rebound', text: `In the second week on the drug the arousal cells ran at ${r1(on)} Hz a day and after stopping it ${r1(off)} Hz, which is no quieter than the drug-free circuit. For a rebound the blocked receptors have to drift the other way while the drug is on, so that the same adenosine bites harder once it goes.` }
      : { id: 'blocked-anyway', text: `The arousal cells were only at ${r1(on)} Hz a day in the second week, with the adenosine receptors blocked all the while. Fix the day first.` }),
  };
};

const sleepPressure = {
  id: '6-6',
  title: 'Sleep pressure',
  engine: 'rate',
  client: 'Hypothalamus, sleep medicine clinic',
  job: 'The same switch, with a patch of cortex doing a day\'s work. Adenosine collects while the brain works and clears while it rests, and this circuit cannot feel it: started awake, it stays awake for ever. Give the pressure somewhere to act, so that a day\'s work ends in sleep. Then see what a drug that blocks those receptors does, on the first day and after a fortnight.',
  palette: {
    cells: [],
    receptors: ['a1', 'a2a'],
    channels: [],
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 0, edges: 1 },
  },
  rules: [],
  start: adoBuild([]),
  tests: [
    { name: 'a day and a night', stimulus: ADO_DAY, check: pressureCheck(false), scope: ADO_SCOPE },
    { name: 'the same day, on caffeine', stimulus: { ...ADO_DAY, drugs: { caffeine: [[0, 1]] } }, check: pressureCheck(true), scope: ADO_SCOPE },
    { name: 'a fortnight on caffeine, then stopping', stimulus: ADO_WEEKS, check: reboundCheck, scope: ADO_SCOPE },
  ],
  view: null,
  hints: [
    'Adenosine is a signal of work done. Which cells, if they were quietened, would let the switch fall to the sleep side? And which of the two adenosine receptors quietens a cell?',
    'A1 is the inhibitory one. Put it on the arousal nucleus, strongly: the switch resists, so a weak push does nothing at all.',
  ],
  reveal: {
    title: 'How the brain does it: two clocks for sleep',
    text: 'Sleep is timed by two things at once: the circadian clock in the suprachiasmatic nucleus, and sleep pressure, which builds with time awake and falls during sleep. Adenosine is the best-understood carrier of that pressure, accumulating in the basal forebrain and elsewhere with the brain\'s metabolic work. It can slow wake-promoting cells through inhibitory A1 receptors, which is the route this level models, and it also promotes sleep through A2A receptors, which matter at least as much for caffeine\'s waking effect in mice. Caffeine blocks both: it does not remove the pressure, it stops it being felt, which is why the tiredness arrives all at once when it wears off. Weeks of it leave the brain readier to feel adenosine than before, so the same adenosine bites harder and a missed morning coffee brings headache and sleepiness for a few days. In some animal studies repeated caffeine raises the number of A1 receptors, and that is the explanation this level models; it is the mirror of the opioid level, where the cell built an opposing drive against a drug that quietened it. Different receptors adapt differently, and by different routes.',
  },
  unlocks: ['adenosine', 'a1', 'a2a', 'caffeine', 'orxblock'],
  notebook: [
    { id: '6-6-a',
      text: 'Adenosine builds up while the brain {0} and acts on the arousal cells through the {1} receptor, which quietens them.',
      blanks: [
        { answer: 'works', options: ['works', 'rests'] },
        { answer: 'A1', options: ['A1', 'A2A'] },
      ],
      card: { q: 'What carries sleep pressure, and through which receptor?', a: 'Adenosine, built up by metabolic work, acting on inhibitory A1 receptors on wake-promoting cells' } },
    { id: '6-6-b',
      text: 'Caffeine is an adenosine {0}: the pressure is still there, but it cannot be felt.',
      blanks: [{ answer: 'antagonist', options: ['antagonist', 'agonist', 'reuptake blocker'] }],
      card: { q: 'How does caffeine work?', a: 'It blocks A1 and A2A adenosine receptors, so accumulated sleep pressure is not felt' } },
    { id: '6-6-c',
      text: 'After a fortnight of the blocker these cells answer adenosine {0} strongly than before, so stopping the drug leaves them {1} than they ever were drug-free.',
      blanks: [
        { answer: 'more', options: ['more', 'less'] },
        { answer: 'quieter', options: ['quieter', 'busier'] },
      ],
      card: { q: 'What can weeks of a receptor blocker leave behind, and what happens on stopping?', a: 'The cell can end up more sensitive to the signal that was being blocked, so stopping leaves that signal acting harder than before; in some animal studies repeated caffeine raises the number of A1 receptors' } },
    { id: '6-6-d',
      text: 'A drug given for weeks and then stopped shows two faces of one adaptation: the effect {0} while it is taken, and the opposite appears when it {1}.',
      blanks: [
        { answer: 'fades', options: ['fades', 'grows'] },
        { answer: 'stops', options: ['stops', 'is doubled'] },
      ],
      card: { q: 'What links tolerance and withdrawal?', a: 'Often one adaptation seen twice: the cell shifts to oppose the drug, which blunts it while it is taken, and that shift stands exposed when the drug goes' } },
    { id: '6-6-e', told: true,
      text: 'The histamine cells that help hold waking on live in the {0}.',
      blanks: [{ answer: 'tuberomammillary nucleus', options: ['tuberomammillary nucleus', 'basal forebrain', 'raphe nuclei'] }],
      card: { q: 'Where do the brain\'s histamine cells live, and what blocks their receptors?', a: 'The tuberomammillary nucleus of the hypothalamus; older antihistamines block H1 and make people drowsy' } },
  ],
  experiment: {
    id: '6-6-x',
    question: 'On the caffeine day, also give a sleeping pill that blocks orexin receptors. The switch…',
    options: ['stays awake as before', 'falls asleep anyway', 'flickers between the two'], answer: 1,
    build: adoBuild(adoArm('lc'), ['orxblock']),
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'arousal cells, morning', value: `${r1(m.hzDays(r, ports.lc, 0, 0.3))} Hz` },
        { label: 'arousal cells, end of the day', value: `${r1(m.hzDays(r, ports.lc, 0.85, 1))} Hz` },
        { label: 'sleep-on cells, end of the day', value: `${r1(m.hzDays(r, ports.vlpo, 0.85, 1))} Hz` }];
    },
    after: 'It sleeps anyway: the arousal cells start the morning far lower than on caffeine alone and are silent by the evening. Blocking the orexin receptors takes away what was holding the arousal side up, so the switch falls over whether or not the pressure on it can be felt. This is how suvorexant works, and it is a different way into sleep from the older pills, which push on GABA-A instead.',
    card: { q: 'How does an orexin receptor antagonist cause sleep?', a: 'It removes the orexin push that holds the arousal side of the switch on, rather than sedating the whole brain' },
    label: 'with an orexin antagonist too',
  },
  reference: adoBuild(adoArm('lc')),
  wrong: [
    { name: 'nothing placed', build: adoBuild([]), failId: 'no-sleep' },
    { name: 'A1 on the sleep-on cells', build: adoBuild(adoArm('vlpo')), failId: 'no-sleep' },
    { name: 'A1 on the cortex itself', build: adoBuild(adoArm('ctx')), failId: 'no-sleep' },
    { name: 'the excitatory adenosine receptor', build: adoBuild(adoArm('lc', 'a2a')), failId: 'more-awake' },
    { name: 'right receptor, too weak', build: adoBuild(adoArm('lc', 'a1', 2)), failId: 'too-weak' },
  ],
};

// ===========================================================================
// 6-7 One target, many places (a D2 blocker's wanted and unwanted effects)
//
// Three places that carry the same D2 receptor: a mesolimbic pathway whose
// dopamine release has been driven far above normal, a dorsal striatum where it
// is normal, and the pituitary, where dopamine from the hypothalamus holds
// prolactin down. The player maps the third place (the D2 brake on the
// lactotrophs, strength 3) and chooses one drug. The test is a window: enough
// blockade to bring the over-driven pathway back, not so much that the normal
// ones are pushed out of their own range.
// Tuned (accumbens Hz with the extra drive on; accumbens and dorsal striatum Hz
// on a quiet day; prolactin release; D2 projections at strength 3):
//   no drug            1.6 | 4.9  4.1 | 3.1    the driven pathway stays shut down
//   D2 partial agonist 3.8 | 6.1  5.1 | 3.8    pass (reference)
//   D2 antagonist      8.0 | 12.1 10.4 | 7.9   every place pushed past normal
//   dopamine agonist   1.4 | 1.4  1.4 | 1.3    worse everywhere
//   D2 antagonist at a third of the dose (the experiment)
//                      4.2 | 9.2  7.8 | 5.8    window reached, normal places not
//   no brake on the pituitary                  prolactin 10.0 (its own base rate)
//   brake at strength 2, partial agonist       prolactin 6.5
// The healthy range (no extra drive, no drug) is 4.9 Hz in the accumbens and
// 4.1 Hz in the dorsal striatum.

const D2_TILES = [
  tile('drive', 'input', 55, 130, 'the drive', { sealed: 'in' }),
  tile('ctx', 'input', 55, 250, 'cortex', { sealed: 'in' }),
  tile('vta', 'vta', 215, 55, 'VTA', { sealed: true }),
  tile('nac', 'nac', 390, 55, 'accumbens', { sealed: true }),
  tile('snc', 'snc', 215, 300, 'SNc', { sealed: true }),
  tile('dstr', 'd2msn', 390, 300, 'dorsal striatum', { sealed: true }),
  tile('tida', 'tida', 600, 130, 'arcuate'),
  tile('pit', 'pit', 710, 265, 'pituitary', { sealed: 'out' }),
];
const d2Build = (brake, drugs = []) => ({
  nodes: D2_TILES,
  edges: [...fix([syn('ctx', 'nac', 'ampa', 2), syn('ctx', 'dstr', 'ampa', 2), syn('drive', 'vta', 'ampa', 2),
    syn('vta', 'nac', 'd2', 3), syn('snc', 'dstr', 'd2', 3)]),
  ...(brake ? [syn('tida', 'pit', 'd2', brake)] : [])],
  drugs,
});
const D2_STIM = (driveHz) => ({ duration: 6000, settle: 1000, inputs: { ctx: C(15), drive: C(driveHz) } });
const D2_WIN = [4000, 6000];
const D2_BAND = [3, 6.5];
const QUIET_MAX = 7.5;
const PROLACTIN_MAX = 6;
const hasBrake = (build) => (build?.edges || []).some((e) => e.from === 'tida' && e.to === 'pit');

const drivenCheck = (r, { m, ports, build }) => {
  const nac = m.hz(r, ports.nac, ...D2_WIN);
  const many = (build?.drugs || []).length > 1;
  const ok = !many && nac >= D2_BAND[0] && nac <= D2_BAND[1];
  if (many) {
    return {
      pass: false,
      readouts: [{ label: 'drugs on', value: `${build.drugs.length}`, ok: false }, { label: 'accumbens cells', value: `${r1(nac)} Hz`, ok: true }],
      fail: { id: 'two-drugs', text: 'The job asks for one drug. (A blocker and an agonist given together do behave rather like a partial agonist, which is worth knowing; but a patient takes one tablet, and here you are looking for the single drug that does it.)' },
    };
  }
  return {
    pass: ok,
    readouts: [
      { label: 'dopamine released, mesolimbic', value: `${pct(m.level(r, ports.vta, ...D2_WIN))} of normal`, ok: true },
      { label: 'accumbens cells', value: `${r1(nac)} Hz`, ok },
      { label: 'the healthy range', value: `${D2_BAND[0]} to ${D2_BAND[1]} Hz`, ok: true },
    ],
    fail: ok ? null : (nac < D2_BAND[0]
      ? { id: 'still-high', text: `These cells are still held down at ${r1(nac)} Hz, well under the ${D2_BAND[0]} to ${D2_BAND[1]} Hz of a healthy pathway. Dopamine here is several times normal and it is reaching D2 receptors; something has to compete with it for them.` }
      : { id: 'over-blocked', text: `Now they fire at ${r1(nac)} Hz, past the healthy range rather than back inside it. The receptor has been shut off, not turned down. In the clinic that is the restlessness and flatness of too much blockade.` }),
  };
};

const quietCheck = (r, { m, ports }) => {
  const nac = m.hz(r, ports.nac, ...D2_WIN), dstr = m.hz(r, ports.dstr, ...D2_WIN);
  const high = nac > QUIET_MAX || dstr > QUIET_MAX, low = nac < D2_BAND[0] || dstr < D2_BAND[0];
  const ok = !high && !low;
  return {
    pass: ok,
    readouts: [
      { label: 'accumbens cells', value: `${r1(nac)} Hz`, ok: nac <= QUIET_MAX && nac >= D2_BAND[0] },
      { label: 'dorsal striatum, indirect pathway', value: `${r1(dstr)} Hz`, ok: dstr <= QUIET_MAX && dstr >= D2_BAND[0] },
      { label: 'left alone, these sit at', value: '4.9 and 4.1 Hz', ok: true },
    ],
    fail: ok ? null : (high
      ? { id: 'stiff', text: `With dopamine at its normal level, your drug drove the indirect pathway of the dorsal striatum to ${r1(dstr)} Hz against 4.1 Hz untouched. That pathway holds movement back, and held too hard it gives the stiffness and slowness of Parkinson's disease. Your drug reaches this striatum as surely as the one you were treating.` }
      : { id: 'flattened', text: `Your drug pushed these cells the same way the excess dopamine does (${r1(nac)} and ${r1(dstr)} Hz). Whatever is wrong in the driven pathway, it is now wrong everywhere.` }),
  };
};

const prolactinCheck = (r, { m, ports, build }) => {
  const pro = m.hz(r, ports.pit, ...D2_WIN);
  const brake = hasBrake(build);
  const ok = brake && pro <= PROLACTIN_MAX;
  return {
    pass: ok,
    readouts: [
      { label: 'prolactin release', value: `${r1(pro)} Hz`, ok },
      { label: 'held down, this should be under', value: `${PROLACTIN_MAX} Hz`, ok: true },
    ],
    fail: ok ? null : (!brake
      ? { id: 'no-brake', text: `These cells release prolactin steadily on their own, and here nothing holds them back: ${r1(pro)} Hz. In the body dopamine from the hypothalamus reaches them through the blood and keeps them quiet. Until that brake is in your circuit you cannot see what a drug does to it.` }
      : { id: 'prolactin', text: `Prolactin release is up at ${r1(pro)} Hz. Either the brake is too weak to hold these cells, or your drug has taken the dopamine off their D2 receptors as well. In the clinic this shows up as milk production, missed periods and loss of libido: the commonest reason a patient stops taking a D2 blocker.` }),
  };
};

const manyPlaces = {
  id: '6-7',
  title: 'One target, many places',
  engine: 'rate',
  client: 'Psychiatry clinic, and endocrinology',
  job: 'Dopamine release in the mesolimbic pathway has been driven several times above normal and the cells it reaches are shut down. Two other places carry the same D2 receptor: the dorsal striatum, where dopamine is normal, and the pituitary, where dopamine from the hypothalamus holds prolactin down. Draw in that last brake, which is missing from this map, then choose one drug that brings the driven pathway back into its healthy range and leaves the other two where they are.',
  palette: {
    cells: [],
    receptors: ['d2'],
    channels: [],
    stp: false, rules: [], delays: [],
    drugs: ['d2block', 'd2partial', 'daagonist'],
    doses: [0.3, 1, 3],
    max: { cells: 0, edges: 1 },
  },
  rules: [],
  start: d2Build(null),
  tests: [
    { name: 'the overdriven pathway', stimulus: D2_STIM(10), check: drivenCheck, scope: { show: ['nac', 'vta'], mode: 'rate' } },
    { name: 'the places where dopamine is normal', stimulus: D2_STIM(0), check: quietCheck, scope: { show: ['nac', 'dstr'], mode: 'rate' } },
    { name: 'prolactin', stimulus: D2_STIM(0), check: prolactinCheck, scope: { show: ['pit', 'tida'], mode: 'rate' } },
  ],
  view: null,
  hints: [
    'The pituitary cells release prolactin unless something stops them, and the hypothalamic dopamine cells are right next to them: give them the same receptor the striatum uses. Then try each drug and read all three places, not just the one you are treating.',
    'A full blocker takes the receptor off dopamine everywhere, including the two places that were fine. What you want is something that competes with dopamine and then does a little of its work itself: a partial agonist.',
  ],
  reveal: {
    title: 'How the clinic does it: the therapeutic window',
    text: 'Most antipsychotics in use either block D2 receptors or partially activate them; some newer drugs act through muscarinic receptors instead. For the blockers, PET gives a rough working range: benefit becomes more likely around 65 % of striatal D2 receptors occupied, and stiffness and slowness around 80 %. That window is the problem, because a drug carried in the blood reaches the same receptor in several places, if not equally: the dorsal striatum (parkinsonism, and after years sometimes tardive dyskinesia) and the pituitary, where lifting dopamine\'s brake raises prolactin. Aripiprazole is a partial agonist: it competes with dopamine but has some activity of its own, so it pulls the signal down where dopamine is high and leaves a floor where dopamine is normal, which is why it causes less of both; the occupancy figures above do not apply to it. Clozapine is the standard treatment for illness that has resisted other drugs: it binds D2 loosely, hits many other receptors, and carries distinctive risks of its own. None of this is a cure, and the dopamine excess is itself only part of the illness.',
  },
  unlocks: ['tida', 'pit', 'd2partial'],
  notebook: [
    { id: '6-7-a',
      text: 'A drug carried in the blood can reach its target in every place that has it, so a D2 blocker reaches the pathway being treated, the {0} and the pituitary alike.',
      blanks: [{ answer: 'dorsal striatum', options: ['dorsal striatum', 'cerebellum', 'retina'] }],
      card: { q: 'Why does a D2 blocker cause stiffness and raise prolactin?', a: 'The same receptor sits in the dorsal striatum and on pituitary lactotrophs, and a drug in the blood reaches all of them, if not equally' } },
    { id: '6-7-b',
      text: 'Dopamine reaching the pituitary {0} the release of prolactin.',
      blanks: [{ answer: 'holds back', options: ['holds back', 'drives'] }],
      card: { q: 'What keeps prolactin release in check?', a: 'Dopamine from the arcuate nucleus, acting on D2 receptors on pituitary lactotrophs: a tonic brake' } },
    { id: '6-7-c',
      text: 'A partial agonist competes with the transmitter but only {0} activates the receptor, so it pulls the signal down where the transmitter is high and lifts it only a little where the transmitter is {1}.',
      blanks: [
        { answer: 'weakly', options: ['weakly', 'fully'] },
        { answer: 'normal', options: ['normal', 'absent'] },
      ],
      card: { q: 'What is a partial agonist, and why is one useful here?', a: 'It activates the receptor less fully than the transmitter does: it pulls a strong signal down and adds a little to a weak one, so one dose can suit places with different transmitter levels. How much it does depends on the cells and their dopamine supply' } },
    { id: '6-7-d',
      text: 'Too little blockade leaves the illness; too much gives stiffness. A useful drug has to stay inside a {0}.',
      blanks: [{ answer: 'window', options: ['window', 'single dose', 'receptor'] }],
      card: { q: 'What is the therapeutic window for antipsychotics in terms of D2 occupancy?', a: 'For many D2 antagonists benefit becomes more likely around 65 % of striatal D2 receptors occupied and movement side effects around 80 %. Rough guides, and partial agonists differ' } },
  ],
  experiment: {
    id: '6-7-x',
    question: 'Try the full blocker at a third of the dose instead. In the places where dopamine is normal, it…',
    options: ['leaves them where they were', 'still pushes them past normal', 'shuts them down'], answer: 1,
    build: d2Build(3, [{ id: 'd2block', dose: 0.3 }]),
    test: 1,
    readout(r, { m, ports }) {
      return [{ label: 'accumbens cells', value: `${r1(m.hz(r, ports.nac, ...D2_WIN))} Hz` },
        { label: 'dorsal striatum, indirect pathway', value: `${r1(m.hz(r, ports.dstr, ...D2_WIN))} Hz` },
        { label: 'prolactin release', value: `${r1(m.hz(r, ports.pit, ...D2_WIN))} Hz` }];
    },
    after: 'Lowering the dose lowers the blockade everywhere at once. On this quiet day the two places where dopamine is normal are still pushed well past where they started (4.9 and 4.1 Hz untouched), because here the drug has less dopamine to compete with. The driven pathway does come back into its range at this dose, but only along with everything else: the dose moves the places together rather than separating them. Treating them differently is what a partial agonist does.',
    card: { q: 'Why does lowering the dose of a D2 blocker not remove its side effects?', a: 'It lowers occupancy everywhere at once; the places differ in their dopamine level, and a blocker leaves no floor behind' },
    label: 'full blocker, a third of the dose',
  },
  reference: d2Build(3, ['d2partial']),
  wrong: [
    { name: 'the brake drawn, no drug', build: d2Build(3), failId: 'still-high' },
    { name: 'a full D2 blocker', build: d2Build(3, ['d2block']), failId: 'stiff' },
    { name: 'a dopamine agonist', build: d2Build(3, ['daagonist']), failId: 'flattened' },
    { name: 'the right drug, no brake mapped', build: d2Build(null, ['d2partial']), failId: 'no-brake' },
    { name: 'the brake too weak to hold', build: d2Build(2, ['d2partial']), failId: 'prolactin' },
  ],
};

export default {
  chapter: {
    n: 6,
    title: 'Modulators and drugs',
    intro: 'The circuits are mostly given, and something is wrong with each. Your parts are slow modulatory projections and drugs, each of a mechanism class with a target.',
    rule: 'Modulators are broadcast and slow. One small nucleus reaches widely, through slow receptors; a drug reaches its target in every place that has it.',
  },
  levels: [switchHolds, notEnough, storm, adaptation, autoreceptor, sleepPressure, manyPlaces],
};
