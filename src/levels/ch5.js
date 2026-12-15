// Chapter 5 levels (rate engine). See docs/INTERFACES.md §5 and the header of
// src/engine/rate.js.
//
// 5-3 "Pick one" is the proof level for the basal ganglia. Every nucleus is a
// fixed tile of three channels (node.opts.units = 3; the STN and SNc are single,
// diffuse populations), and the output nucleus (GPi) already holds the thalamus
// shut. The player draws the routes between the tiles; the channel-to-channel
// mapping is automatic (topographic between equal tiles, diffuse to and from
// the single ones). Tuned numbers (reference build, thalamus Hz per channel,
// 500-800 ms; "released" = above 5 Hz):
//   no bids        0 / 0 / 0         one bid 20 on 2    0 / 15 / 0
//   bids 5/10/20   0 / 0 / 15        bids 10/20/5       0 / 15 / 0  (losers under 1 Hz)
//   bids 20/5/10   15 / 0 / 0
//   direct route only        -> two channels released ('two-released')
//   brakes but no direct     -> nothing released ('jammed')
// Sensitivity (sweep of the 8 player strengths, each 1-3, with these routes):
// about 10 % of the 6561 combinations pass, so there are many answers, but most
// single-strength changes from the reference break one test. Equal strong bids
// release every bidding channel (no test asks for a tie-break).

export const BIDS_WINDOW = [500, 800];
export const bidStimulus = (bids) => ({ duration: 800, settle: 800, inputs: { ctx: { kind: 'const', hz: 1, mask: bids } } });

const U3 = { units: 3 };
const tile = (id, type, x, y, label, extra = {}) => ({ id, type, x, y, fixed: true, port: id, label, ...extra });
const syn = (from, to, receptor, strength, extra = {}) => ({ id: `${from}-${to}`, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });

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
// Given in 5-3: the output holds the thalamus; dopamine reaches the striatum.
export const bgGiven = (fixed = false) => [
  syn('gpi', 'thal', 'gabaa', 3, fixed ? { fixed: true } : {}),
  syn('snc', 'd1', 'd1', 2, fixed ? { fixed: true } : {}),
  syn('snc', 'd2', 'd2', 2, fixed ? { fixed: true } : {}),
];
const DIRECT = () => [syn('ctx', 'd1', 'ampa', 2), syn('d1', 'gpi', 'gabaa', 3)];
const INDIRECT = () => [syn('ctx', 'd2', 'ampa', 2), syn('d2', 'gpe', 'gabaa', 3), syn('gpe', 'gpi', 'gabaa', 1)];
const HYPER = () => [syn('ctx', 'stn', 'ampa', 1), syn('stn', 'gpi', 'ampa', 3), syn('gpe', 'stn', 'gabaa', 1)];
// The full circuit (5-3's reference; 6-2's given circuit).
export const bgEdges = (fixed = false) => [...bgGiven(fixed), ...[...DIRECT(), ...INDIRECT(), ...HYPER()].map((e) => (fixed ? { ...e, fixed: true } : e))];

const chan = (i) => `${i + 1}`;
const hzList = (a) => a.map((v) => Math.round(v)).join(' / ');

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

const pickStart = { nodes: bgTiles(), edges: bgGiven(true) };
const withEdges = (edges) => ({ nodes: bgTiles(), edges: [...bgGiven(true), ...edges] });

const pickOne = {
  id: '5-3',
  title: 'Pick one',
  engine: 'rate',
  client: 'Basal ganglia',
  job: 'Cortex bids for three actions at once. The output nucleus (GPi) fires all the time and holds every action shut. Wire the nuclei so that the strongest bid, and only that one, gets through. With no bid, nothing moves.',
  palette: {
    cells: [],
    receptors: ['ampa', 'gabaa'],
    channels: [],
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 0, edges: 12 },
  },
  rules: ['inputs-excite'],
  start: pickStart,
  tests: bgTests(),
  view: null,
  hints: [
    'GPi already holds every action shut. To let one through, something must quieten GPi in that channel only. Cortex can only excite.',
    'The direct route is a double negative: cortex excites striatal cells that inhibit GPi. Then add brakes that grow with the total of all bids, so only the strongest channel beats them: the STN excites GPi in every channel at once.',
  ],
  reveal: {
    title: 'How the brain does it: the basal ganglia',
    text: 'The output nuclei of the basal ganglia (GPi and the substantia nigra) fire at 60 to 80 Hz and hold the thalamus and brainstem in check. Cortex excites striatal cells that inhibit the output in one channel: the direct route, a double negative. The indirect route through GPe and the hyperdirect route through the subthalamic nucleus press the brake, and the STN does so across all channels at once. In 1999 Redgrave, Prescott and Gurney argued that this makes the basal ganglia a central switch that picks one action at a time.',
  },
  unlocks: ['d1msn', 'd2msn', 'gpe', 'stn', 'gpi'],
  notebook: [
    { id: '5-3-a',
      text: 'The output nucleus fires all the time and {0} the thalamus.',
      blanks: [{ answer: 'inhibits', options: ['inhibits', 'excites', 'ignores'] }],
      card: { q: 'What does GPi do to the thalamus at rest?', a: 'It fires tonically (60-80 Hz) and inhibits it: every action is held by default' } },
    { id: '5-3-b',
      text: 'The direct route releases an action by inhibiting an {0} nucleus: a double negative.',
      blanks: [{ answer: 'inhibitory', options: ['inhibitory', 'excitatory'] }],
      card: { q: 'How does the direct pathway release an action?', a: 'Striatal D1 cells inhibit GPi, which stops inhibiting the thalamus (disinhibition)' } },
    { id: '5-3-c',
      text: 'The STN excites the output nucleus in {0}.',
      blanks: [{ answer: 'every channel at once', options: ['every channel at once', 'one channel only'] }],
      card: { q: 'Why is the hyperdirect (STN) route a brake on every action?', a: 'The STN projects diffusely, exciting GPi across all channels; only the most strongly bid channel overcomes it' } },
  ],
  reference: withEdges([...DIRECT(), ...INDIRECT(), ...HYPER()]),
  wrong: [
    { name: 'direct route only', build: withEdges(DIRECT()), failId: 'two-released' },
    { name: 'brakes but no direct route', build: withEdges([...INDIRECT(), ...HYPER()]), failId: 'jammed' },
  ],
};

export default {
  chapter: {
    n: 5,
    title: 'Canonical circuits',
    intro: 'Each tile is now a population of thousands of cells, and the scope shows their rates. Some nuclei are always on.',
    rule: 'The genome cannot name every synapse. You wire populations by rule.',
  },
  levels: [pickOne],
};
