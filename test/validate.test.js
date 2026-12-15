// House rules (src/game/validate.js) and runLevel bookkeeping (src/game/run.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, chargeable, DEFAULT_STRENGTH } from '../src/game/validate.js';
import { simulate } from '../src/engine/index.js';
import { levels } from '../src/levels/index.js';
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

// ---- chargeable parts, hand-edited and stale saves (review items 16-21)

test('limits and score count the same parts: editable start parts count, build fixed flags do not', () => {
  const lv = level({ palette: { max: { cells: 2, edges: 2 } } });
  lv.start.edges.push({ id: 's2', from: 'in', to: 'out', receptor: 'nmda', strength: 1 }); // editable
  lv.palette.receptors.push('nmda');
  const b = build([pv], [{ id: 's2', from: 'in', to: 'out', receptor: 'nmda', strength: 1 }, { id: 'a', from: 'out', to: 'x', receptor: 'ampa' }]);
  assert.deepEqual(validate(lv, b), []);
  assert.deepEqual([chargeable(lv, b).nodes.length, chargeable(lv, b).edges.length], [1, 2]);
  assert.deepEqual([runLevel(lv, b).score.cells, runLevel(lv, b).score.edges], [1, 2]);
  b.edges.push({ id: 'b', from: 'x', to: 'out', receptor: 'gabaa' });
  assert.deepEqual(rules(validate(lv, b)), ['limit']);
  assert.equal(runLevel(lv, b).score.edges, 3);
  // claiming fixed: true does not make a player part free
  const c = build([{ ...pv, fixed: true }, { id: 'y', type: 'pv', fixed: true }, { id: 'z', type: 'pyr', fixed: true }],
    [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', fixed: true }]);
  assert.deepEqual(rules(validate(level(), c)), ['limit']);
  assert.equal(runLevel(level({ palette: { max: {} } }), c).score.edges, 1);
  // a changed fixed edge is no longer the level's
  const d = build();
  d.edges[0] = { ...d.edges[0], delay: 4 };
  assert.ok(rules(validate(level(), d)).includes('fixed'));
  assert.equal(chargeable(level(), d).edges.length, 1);
});

test('ids and ports are unique; exemptions apply only to the level edge itself', () => {
  assert.ok(rules(validate(level(), build([pv, { id: 'x', type: 'pyr' }]))).includes('wiring'));
  assert.ok(rules(validate(level(), build([{ id: 'x', type: 'pv', port: 'out' }]))).includes('wiring'));
  const lv = level({ palette: { receptors: ['ampa', 'gabaa', 'nmda'] } });
  lv.start.nodes[0].sealed = 'out';
  // a second edge reusing the start edge's id: duplicate, and not exempt from the seal
  const dup = build([], [{ id: 's1', from: 'in', to: 'out', receptor: 'nmda', strength: 3 }]);
  const r = rules(validate(lv, dup));
  assert.ok(r.includes('wiring') && r.includes('fixed'), r.join());
  // a seal cannot be lifted from the build
  const b = build([pv], [{ id: 'a', from: 'in', to: 'x', receptor: 'ampa' }]);
  b.nodes[0] = { ...b.nodes[0], sealed: false };
  assert.deepEqual(rules(validate(lv, b)), ['fixed']);
});

test('settings: level nodes keep their opts, player cells have none, synapse fields whitelisted', () => {
  const lv = level();
  lv.start.nodes[1].opts = { bias: 0.5 };
  const b = build();
  b.nodes[1] = { ...b.nodes[1], opts: {} };
  assert.deepEqual(rules(validate(lv, b)), ['fixed']);
  assert.deepEqual(rules(validate(level(), build([{ ...pv, opts: { bias: 2 } }]))), ['palette']);
  assert.deepEqual(validate(level(), build([{ ...pv, opts: {} }])), []);
  const w0 = build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', w0: -1 }]);
  assert.deepEqual(rules(validate(level(), w0)), ['palette']);
  const mapped = build([pv], [{ id: 'a', from: 'out', to: 'x', receptor: 'ampa', map: 'random' }]);
  assert.deepEqual(rules(validate(level(), mapped)), ['palette']);
  assert.deepEqual(validate(level({ palette: { maps: ['topo', 'random'] } }), mapped), []);
  // a field the level's own edge carries is fine, unchanged
  const lv2 = level();
  lv2.start.edges[0].eta = 2;
  const keep = build();
  keep.edges[0] = { ...keep.edges[0], eta: 2 };
  assert.deepEqual(validate(lv2, keep), []);
  keep.edges[0].eta = 5;
  assert.ok(rules(validate(lv2, keep)).includes('fixed'));
});

test('drugs: from the palette, once each, dose 1 unless palette.doses offers others', () => {
  const lv = level({ palette: { drugs: ['ssri', 'benzo'] } });
  assert.deepEqual(validate(lv, { ...build(), drugs: ['ssri', { id: 'benzo' }, ] }), []);
  assert.deepEqual(rules(validate(lv, { ...build(), drugs: ['ssri', 'ssri'] })), ['palette']);
  assert.deepEqual(rules(validate(lv, { ...build(), drugs: ['levodopa'] })), ['palette']);
  assert.deepEqual(rules(validate(lv, { ...build(), drugs: [{ id: 'ssri', dose: 3 }] })), ['palette']);
  assert.deepEqual(validate(lv, { ...build(), drugs: [{ id: 'ssri', dose: 1 }] }), []);
  assert.deepEqual(rules(validate(lv, { ...build(), drugs: {} })), ['palette']);
  const dosed = level({ palette: { drugs: ['ssri'], doses: [0.3, 1, 3] } });
  assert.deepEqual(validate(dosed, { ...build(), drugs: [{ id: 'ssri', dose: 3 }] }), []);
  assert.deepEqual(validate(dosed, { ...build(), drugs: ['ssri'] }), []);
  assert.deepEqual(rules(validate(dosed, { ...build(), drugs: [{ id: 'ssri', dose: -1 }] })), ['palette']);
});

test('levels: palette.doses, where given, is a short ascending list containing 1', () => {
  for (const lv of levels) {
    const d = lv.palette?.doses;
    if (d == null) continue;
    assert.ok(Array.isArray(d) && d.includes(1) && d.every((x, i) => x > 0 && (i === 0 || x > d[i - 1])), lv.id);
  }
});

test('a missing strength means what the engine makes of it (rate: 2), also under the weights rule', () => {
  const lv = { ...level({ rules: ['weights'] }), engine: 'rate' };
  lv.palette.cells = ['ctxE']; lv.start = { nodes: [{ id: 'in', type: 'input', port: 'in', fixed: true }, { id: 'E', type: 'ctxE', port: 'E', fixed: true }], edges: [] };
  const b = { nodes: lv.start.nodes, edges: [{ id: 'a', from: 'in', to: 'E', receptor: 'ampa' }] };
  assert.deepEqual(rules(validate(lv, b)), ['weights']);
  assert.deepEqual(validate(lv, { ...b, edges: [{ ...b.edges[0], strength: 1 }] }), []);
  // the default the validator assumes is the engine's
  const stim = { duration: 300, inputs: { in: { kind: 'const', hz: 10 } } };
  for (const engine of ['rate', 'spiking']) {
    const nodes = engine === 'rate' ? lv.start.nodes : [{ id: 'in', type: 'input', port: 'in' }, { id: 'E', type: 'pyr' }];
    const st = engine === 'rate' ? stim : { duration: 300, inputs: { in: { kind: 'regular', hz: 50 } } };
    const bare = simulate({ nodes, edges: [{ id: 'a', from: 'in', to: 'E', receptor: 'ampa' }] }, st, { engine });
    const dflt = simulate({ nodes, edges: [{ id: 'a', from: 'in', to: 'E', receptor: 'ampa', strength: DEFAULT_STRENGTH[engine] }] }, st, { engine });
    const other = simulate({ nodes, edges: [{ id: 'a', from: 'in', to: 'E', receptor: 'ampa', strength: DEFAULT_STRENGTH[engine] === 1 ? 3 : 1 }] }, st, { engine });
    const sig = (r) => JSON.stringify(engine === 'rate' ? Array.from(r.nodes.E.rate) : Array.from(r.nodes.E.v));
    assert.equal(sig(bare), sig(dflt), engine);
    assert.notEqual(sig(bare), sig(other), engine);
  }
});

test('function rules are skipped when the structure is broken, and a throwing rule is caught', () => {
  const throws = () => { throw new Error('boom'); };
  const lv = level({ rules: [(l, b) => ({ rule: 'custom', text: b.nodes.find((n) => n.type === 'som').id })] });
  // an unknown-to-this-level part with a synapse: palette error, the rule does not run
  const b = build([{ id: 'x', type: 'som' }], [{ id: 'a', from: 'x', to: 'out', receptor: 'gabaa' }]);
  assert.deepEqual(rules(validate(lv, b)), ['palette']);
  assert.deepEqual(rules(validate(level({ rules: [throws] }), build())), ['wiring']);
});
