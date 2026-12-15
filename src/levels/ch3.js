// Chapter 3 levels. See docs/INTERFACES.md §5.
//
// 3-4 "Keep time" is the proof level for the spiking engine: pyramidal-interneuron
// gamma (PING). Three fixed pyramidal cells get an independent Poisson drive
// (stimulus kind 'drive'); the player must close a loop through a fast inhibitory
// cell. Tuned numbers (spiking engine, 3 pyr, reference build, seeds 1-3):
//   drive 450 / 800 / 1350 Hz -> ~34 / ~46 / ~52 volleys per second, cv 0.23-0.32
//   PV with GABA-B            -> 6-20 volleys per second (sparse clumps)  -> 'too-slow'
//   excitatory loop instead   -> busiest 200 ms reaches 136-193 Hz          -> 'runaway'
//   no added parts            -> ragged, 50-130 Hz                          -> 'no-rhythm' / 'runaway'
//   SOM instead of PV (3/3)   -> 14 / 16 / 28 volleys per second (its GABA-A decays over 40 ms) -> 'too-slow'
//   Brute force (scripts/enumerate.mjs 3-4): of 763 legal one-cell builds, 13 pass; the only
//   six-synapse one is the reference. PV loop at strength 2 either way fails.

const W = 200, T = 1000;              // measure from 200 ms (settling) to the end
const PYR = ['p1', 'p2', 'p3'];

function checkGamma(r, { m, ports }) {
  const ids = PYR.map((p) => ports[p]);
  const q = m.rhythm(r, ids, W, T);
  const busiest = r.flags.maxExcHz ?? 0;
  const per = Math.round(q.perSec);
  const steady = q.cv != null && q.cv <= 0.45;
  const runaway = r.flags.runaway || busiest > 60;
  const inBand = per >= 25 && per <= 60;
  const readouts = [
    { label: 'volleys per second', value: `${per}`, ok: inBand },
    { label: 'beat', value: q.cv == null ? 'none' : steady ? 'steady' : 'ragged', ok: steady },
    { label: 'busiest moment', value: `${Math.round(busiest)} Hz per cell`, ok: !runaway },
  ];
  let fail = null;
  if (runaway) fail = { id: 'runaway', text: 'The cells fire flat out, with nothing to hold them back.' };
  else if (per < 25) fail = { id: 'too-slow', text: 'The cells fire in rare clumps, then stay quiet for a long time. Whatever silences them lasts far too long.' };
  else if (!steady) fail = { id: 'no-rhythm', text: 'The cells fire, but not together. There is no steady beat.' };
  else if (per > 60) fail = { id: 'too-fast', text: 'The volleys come too fast. Something should make the cells wait a little longer between them.' };
  return { pass: !fail, readouts, fail };
}

const driveTest = (name, hz) => ({
  name,
  stimulus: { duration: T, inputs: { in: { kind: 'drive', hz } } },
  check: checkGamma,
  scope: { show: ['p1', 'p2', 'p3'], mode: 'raster', window: [200, 600] },
});

const start = {
  nodes: [
    { id: 'in', type: 'input', x: 80, y: 180, fixed: true, port: 'in', label: 'drive', sealed: 'out' },
    { id: 'p1', type: 'pyr', x: 330, y: 80, fixed: true, port: 'p1' },
    { id: 'p2', type: 'pyr', x: 330, y: 180, fixed: true, port: 'p2' },
    { id: 'p3', type: 'pyr', x: 330, y: 280, fixed: true, port: 'p3' },
  ],
  edges: PYR.map((p) => ({ id: `d${p}`, from: 'in', to: p, receptor: 'ampa', strength: 1, stp: 'none', rule: 'none', delay: 1 })),
};

// A loop through one extra cell `x` of the given type and return receptor.
function loop(type, back, s1 = 3, s2 = 3) {
  const b = structuredClone(start);
  b.nodes.push({ id: 'x', type, x: 560, y: 180 });
  for (const p of PYR) {
    b.edges.push({ id: `${p}x`, from: p, to: 'x', receptor: 'ampa', strength: s1, stp: 'none', rule: 'none', delay: 1 });
    b.edges.push({ id: `x${p}`, from: 'x', to: p, receptor: back, strength: s2, stp: 'none', rule: 'none', delay: 1 });
  }
  return b;
}

const keepTime = {
  id: '3-4',
  title: 'Keep time',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'A steady drive arrives at three pyramidal cells. Make them fire together in steady volleys, 25 to 60 a second, at all three drive levels. No runaway.',
  palette: {
    cells: ['pyr', 'pv', 'som'],
    receptors: ['ampa', 'nmda', 'gabaa', 'gabab'],
    channels: [],
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 8, edges: 24 },
  },
  rules: ['inputs-excite'],
  start,
  tests: [driveTest('drive low', 450), driveTest('drive medium', 800), driveTest('drive high', 1350)],
  view: null,
  hints: [
    'Each volley should end by silencing the cells for a short while. Who could do that, and who would tell it when?',
    'Let the pyramidal cells excite one fast inhibitory cell, strongly enough that a single spike fires it, and let it inhibit all of them. The inhibition must be brief.',
  ],
  reveal: {
    title: 'How cortex does it: PING',
    text: 'This is the pyramidal-interneuron gamma loop (PING). Pyramidal cells fire, PV basket cells answer within a millisecond or two, and fast GABA-A inhibition silences everyone. As it wears off, the best-driven cells fire first and the cycle repeats every 20 to 30 ms. The gamma rhythm (30 to 80 Hz) was recorded by Hans Berger in the 1920s; the loop behind it was worked out in the 1990s and 2000s, and PV cells were shown to pace it by switching them on and off with light in 2009.',
  },
  unlocks: [],
  notebook: [
    { id: '3-4-a',
      text: 'The period of the gamma rhythm is set by how long {0} inhibition lasts.',
      blanks: [{ answer: 'GABA-A', options: ['AMPA', 'NMDA', 'GABA-A', 'GABA-B'] }],
      card: { q: 'In PING, what sets the period of the gamma rhythm?', a: 'How long GABA-A inhibition from PV cells lasts (about 10-25 ms)' } },
    { id: '3-4-b',
      text: 'Gamma comes from a loop of pyramidal cells and fast-spiking {0} interneurons.',
      blanks: [{ answer: 'PV', options: ['PV', 'SOM', 'VIP'] }],
      card: { q: 'Which interneurons pace cortical gamma?', a: 'PV (fast-spiking basket) cells' } },
    { id: '3-4-c',
      text: 'With slow {0} inhibition, the loop fires in rare clumps instead of a fast beat.',
      blanks: [{ answer: 'GABA-B', options: ['GABA-A', 'GABA-B', 'AMPA'] }],
      card: { q: 'Why can GABA-B inhibition not pace gamma?', a: 'It lasts hundreds of ms, far longer than a 20-30 ms gamma cycle' } },
    { id: '3-4-d',
      text: 'Stronger drive makes the gamma rhythm a little {0}.',
      blanks: [{ answer: 'faster', options: ['faster', 'slower', 'stop'] }],
      card: { q: 'What does stronger drive do to PING gamma frequency?', a: 'Raises it a little (cells recover from inhibition sooner)' } },
  ],
  reference: loop('pv', 'gabaa'),
  wrong: [
    { name: 'excitation only', build: loop('pyr', 'ampa'), failId: 'runaway' },
    { name: 'PV with GABA-B', build: loop('pv', 'gabab'), failId: 'too-slow' },
    { name: 'SOM instead of PV', build: loop('som', 'gabaa'), failId: 'too-slow' },
  ],
};

export default {
  chapter: {
    n: 3,
    title: 'Motifs',
    intro: 'Small circuits of a few cells. The same few patterns turn up all over the brain.',
    rule: 'Long wires excite. Input lines from elsewhere are excitatory; to inhibit, excite a local interneuron. Spikes cost energy.',
  },
  levels: [keepTime],
};
