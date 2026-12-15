// Chapter 6 levels (rate engine). See docs/INTERFACES.md §5 and the header of
// src/engine/rate.js.
//
// 6-2 "Not enough dopamine" is the proof level for drugs. The basal ganglia from
// 5-3 are given whole, but 85 % of the dopamine cells are lost (snc opts.loss),
// so close bids jam. The player's only parts are drugs. Tuned numbers (bids
// 10/15/20 and reorderings; winner's thalamus Hz, 500-800 ms; dopamine = mean
// level, normal 1.0; the healthy circuit gives 15 Hz):
//   no drug              nothing released        dopamine 0.15   'jammed'
//   levodopa             one channel, ~10 Hz     dopamine 0.45   pass (reference)
//   levodopa + MAO-B     one channel, ~15 Hz     dopamine 0.81   pass
//   levodopa + D2 block  one channel, ~8 Hz                      pass (a little worse)
//   MAO-B alone          nothing                 dopamine 0.27   'jammed'
//   D2 antagonist        nothing                 dopamine 0.15   'jammed'
//   releaser             two channels (10, 15)   dopamine 3.3    'two-released'
// Not in the palette: the D2 agonist alone does not rescue this circuit in the
// rate engine (D1 cells still lack dopamine), unlike in the clinic.

import { bgTiles, bgEdges, bgTests } from './ch5.js';

// Close bids: with normal dopamine these select cleanly; with 85 % loss they jam.
// (Widely spaced bids, as in 5-3, still get through at 15 % dopamine.)
const TESTS = [
  ['no bids', [0, 0, 0], -1],
  ['three close bids', [10, 15, 20], 2],
  ['three close bids, reordered', [20, 10, 15], 0],
  ['three close bids, reordered again', [15, 20, 10], 1],
];

const start = { nodes: bgTiles({ loss: 0.85 }), edges: bgEdges(true) };
const dosed = (...drugs) => ({ ...structuredClone(start), drugs });

const dopamineReadout = (r, m) => {
  const da = m.modMean(r, 'da', 500, 800);
  return [{ label: 'dopamine', value: `${Math.round(da * 100)} % of normal`, ok: true }];
};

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
  start,
  tests: bgTests(dopamineReadout, TESTS),
  view: null,
  hints: [
    'The wiring is fine. What is missing is dopamine. Which drugs leave the striatum with more of it?',
    'The surviving dopamine cells can make more dopamine if they are given its building block, a precursor. Slowing its breakdown helps a little more. Flooding the striatum with dopamine is too much.',
  ],
  reveal: {
    title: 'How the clinic does it: levodopa',
    text: 'In Parkinson\'s disease the dopamine cells of the substantia nigra die, and movement becomes hard to start once most of them are gone. Levodopa, the precursor of dopamine, lets the surviving cells make and release more; MAO-B inhibitors such as selegiline slow its breakdown. Too much dopamine has the opposite problem: unwanted movements get through. Arvid Carlsson showed in 1957 that levodopa woke up animals whose dopamine had been drained, and shared a Nobel Prize for it in 2000.',
  },
  unlocks: ['levodopa', 'maob', 'd2block', 'amphetamine'],
  notebook: [
    { id: '6-2-a',
      text: 'With most dopamine cells lost, the basal ganglia let {0} action through.',
      blanks: [{ answer: 'no', options: ['no', 'every', 'the strongest'] }],
      card: { q: 'Why is it hard to start a movement in Parkinson\'s disease?', a: 'With little dopamine the direct route is too weak to lift the output\'s hold, so no action is released' } },
    { id: '6-2-b',
      text: 'Levodopa helps because it is a {0} of dopamine.',
      blanks: [{ answer: 'precursor', options: ['precursor', 'blocker', 'breakdown product'] }],
      card: { q: 'How does levodopa treat Parkinson\'s disease?', a: 'It is the precursor of dopamine: the surviving cells make and release more per spike' } },
    { id: '6-2-c',
      text: 'Slowing the breakdown of dopamine alone helps only {0}, because so little is released.',
      blanks: [{ answer: 'a little', options: ['a little', 'a lot'] }],
      card: { q: 'Why is an MAO-B inhibitor weak on its own in advanced Parkinson\'s disease?', a: 'It only makes released dopamine last longer, and the few surviving cells release little' } },
    { id: '6-2-d',
      text: 'A dopamine releaser gives too much, and {0} action gets through.',
      blanks: [{ answer: 'more than one', options: ['more than one', 'no'] }],
      card: { q: 'What goes wrong in the basal ganglia with too much dopamine?', a: 'Weaker bids are released too: unwanted movements (dyskinesia)' } },
  ],
  reference: dosed('levodopa'),
  wrong: [
    { name: 'no drug', build: dosed(), failId: 'jammed' },
    { name: 'MAO-B inhibitor alone', build: dosed('maob'), failId: 'jammed' },
    { name: 'D2 antagonist', build: dosed('d2block'), failId: 'jammed' },
    { name: 'dopamine releaser', build: dosed('amphetamine'), failId: 'two-released' },
  ],
};

export default {
  chapter: {
    n: 6,
    title: 'Modulators and drugs',
    intro: 'The circuits are mostly given, and something is wrong with each. Your parts are slow modulatory projections and drugs.',
    rule: 'Modulators are broadcast and slow. One small nucleus reaches everywhere at once, through slow receptors; drugs go everywhere too.',
  },
  levels: [notEnough],
};
