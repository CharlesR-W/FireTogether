// House rules (src/game/validate.js) and runLevel bookkeeping (src/game/run.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../src/game/validate.js';
import { runLevel, runTest, portsOf } from '../src/game/run.js';

const level = (over = {}) => ({
  id: '9-1', engine: 'spiking',
  palette: { cells: ['pyr', 'pv'], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 2, edges: 3 }, ...(over.palette || {}) },
  start: {
    nodes: [
      { id: 'in', type: 'input', port: 'in', fixed: true },
      { id: 'out', type: 'pyr', port: 'out', fixed: true },
    ],
    edges: [{ id: 's1', from: 'in', to: 'out', receptor: 'ampa', strength: 1, fixed: true }],
  },
  rules: over.rules || [],
  tests: over.tests || [],
});
const build = (nodes = [], edges = []) => {
  const lv = level();
  return { nodes: [...lv.start.nodes, ...nodes], edges: [...lv.start.edges, ...edges] };
};
const rules = (errs) => errs.map((e) => e.rule).sort();
const pv = { id: 'x', type: 'pv' };

test('a legal build has no errors', () => {
  assert.deepEqual(validate(level(), build([pv], [
    { id: 'a', from: 'out', to: 'x', receptor: 'ampa', strength: 3 },
    { id: 'b', from: 'x', to: 'out', receptor: 'gabaa', strength: 2 },
  ])), []);
});

test('dale: receptor must match the sender', () => {
  const errs = validate(level(), build([pv], [{ id: 'a', from: 'x', to: 'out', receptor: 'ampa' }]));
  assert.deepEqual(rules(errs), ['dale']);
  assert.match(errs[0].text, /GABA/);
});

test('palette: parts outside the palette', () => {
  assert.deepEqual(rules(validate(level(), build([{ id: 'x', type: 'som' }]))), ['palette']);
  assert.deepEqual(rules(validate(level(), build([pv], [{ id: 'a', from: 'x', to: 'out', receptor: 'gabab' }]))), ['palette']);
  assert.ok(rules(validate(level(), build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', delay: 3 }]))).includes('palette'));
  assert.deepEqual(rules(validate(level({ palette: { delays: [3] } }), build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', delay: 3 }]))), []);
});

test('short-term plasticity only when the palette allows it', () => {
  const b = build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', stp: 'dep' }]);
  assert.deepEqual(rules(validate(level(), b)), ['palette']);
  assert.deepEqual(rules(validate(level({ palette: { stp: true } }), b)), []);
  assert.deepEqual(rules(validate(level({ palette: { stp: ['fac'] } }), b)), ['palette']);
});

test('limit counts player parts only', () => {
  const b = build([pv, { id: 'y', type: 'pv' }, { id: 'z', type: 'pyr' }]);
  assert.deepEqual(rules(validate(level(), b)), ['limit']);
  assert.deepEqual(validate(level(), build([pv, { id: 'y', type: 'pv' }])), []);
});

test('fixed: level parts cannot be removed or changed', () => {
  const lv = level();
  assert.deepEqual(rules(validate(lv, { nodes: [lv.start.nodes[0]], edges: [] })), ['fixed', 'fixed']);
  const changed = build();
  changed.nodes[1] = { ...changed.nodes[1], type: 'pv' };
  assert.ok(rules(validate(lv, changed)).includes('fixed'));
  const edge = build();
  edge.edges[0] = { ...edge.edges[0], strength: 3 };
  assert.deepEqual(rules(validate(lv, edge)), ['fixed']);
});

test('sealed nodes refuse new synapses', () => {
  const lv = level();
  lv.start.nodes[0].sealed = 'out';
  const b = build([pv], [{ id: 'a', from: 'in', to: 'x', receptor: 'ampa' }]);
  assert.deepEqual(rules(validate(lv, b)), ['fixed']);
  lv.start.nodes[0].sealed = 'in';
  assert.deepEqual(validate(lv, b), []);
});

test('wiring: self-synapse, duplicates, into an input, bad strength', () => {
  assert.deepEqual(rules(validate(level(), build([], [{ id: 'a', from: 'out', to: 'out', receptor: 'ampa' }]))), ['wiring']);
  assert.deepEqual(rules(validate(level(), build([], [{ id: 'a', from: 'in', to: 'out', receptor: 'ampa' }]))), ['wiring']);
  assert.ok(rules(validate(level(), build([], [{ id: 'a', from: 'out', to: 'in', receptor: 'ampa' }]))).includes('wiring'));
  assert.deepEqual(rules(validate(level(), build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', strength: 4 }]))), ['wiring']);
  assert.deepEqual(rules(validate(level(), build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', strength: -1 }]))), ['spikes']);
});

test('inputs-excite and weights rules', () => {
  const lv = level({ rules: ['inputs-excite'], palette: { receptors: ['ampa', 'gabaa'] } });
  // an input re-labelled as GABAergic (opts.transmitter) passes Dale for GABA-A, but not the rule
  const b = build([], [{ id: 'a', from: 'in', to: 'out', receptor: 'gabaa' }]);
  b.nodes[0] = { ...b.nodes[0], opts: { transmitter: 'gaba' } };
  assert.ok(rules(validate(lv, b)).includes('inputs-excite'));
  assert.ok(!rules(validate(level(), b)).includes('inputs-excite'));
  const w = level({ rules: ['weights'] });
  assert.deepEqual(rules(validate(w, build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', strength: 2 }]))), ['weights']);
  assert.deepEqual(validate(w, build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa' }])), []);
});

test('a function rule', () => {
  const lv = level({ rules: [(l, b) => (b.nodes.length > 2 ? { rule: 'custom', text: 'no' } : null)] });
  assert.deepEqual(rules(validate(lv, build([pv]))), ['custom']);
  assert.deepEqual(validate(lv, build()), []);
});

test('runLevel: errors stop the run; score counts player parts; a throwing check fails', () => {
  const tests = [
    { name: 'fires', stimulus: { duration: 200, inputs: { in: { kind: 'regular', hz: 50 } } },
      check: (r, { m, ports }) => ({ pass: m.count(r, ports.in, 0, 200) === 10 }) },
    { name: 'boom', stimulus: { duration: 50 }, check: () => { throw new Error('x'); } },
  ];
  const lv = level({ tests });
  const bad = runLevel(lv, build([{ id: 'x', type: 'som' }]));
  assert.ok(bad.errors.length && !bad.pass && bad.tests.length === 0);
  const b = build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', strength: 3 }]);
  b.edges[0] = { ...b.edges[0] };
  const out = runLevel(lv, b);
  assert.deepEqual(out.errors, []);
  assert.equal(out.tests[0].pass, true);
  assert.equal(out.tests[1].pass, false);
  assert.equal(out.tests[1].fail.id, 'error');
  assert.equal(out.score.cells, 1);
  assert.equal(out.score.edges, 1);
  assert.equal(out.pass, false);
  assert.equal(runTest(lv, tests[0], b).pass, true);
  assert.deepEqual(portsOf(b), { in: 'in', out: 'out' });
});
