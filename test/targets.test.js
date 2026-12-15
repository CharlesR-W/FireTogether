// Target marks against real runs: the reference build meets every mark the check
// judges; a wrong build shows a miss where its check fails. Keeps targets.js in
// step with the checks in src/levels/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levels } from '../src/levels/index.js';
import { runTest } from '../src/game/run.js';
import { describeTargets } from '../src/ui/targets.js';

const lv = (id) => levels.find((l) => l.id === id);
const wrong = (l, name) => l.wrong.find((w) => w.name === name || w.failId === name).build;
const judged = (d) => d.marks.filter((m) => m.status === 'met' || m.status === 'miss' || m.status === 'extra');
const statuses = (d) => judged(d).map((m) => m.status);

/** Every judged mark met when the test passes; at least one miss or extra when it fails. */
function agrees(l, i, build) {
  const out = runTest(l, l.tests[i], build);
  const d = describeTargets(l, i, build, out);
  if (out.pass) assert.ok(statuses(d).every((s) => s === 'met'), `${l.id}/${i}: passes but marks ${statuses(d)}`);
  else if (judged(d).length) assert.ok(statuses(d).some((s) => s !== 'met'), `${l.id}/${i}: fails (${out.fail?.id}) but every mark is met`);
  return { out, d };
}

test('before a run: planned marks only, no observed values', () => {
  for (const l of levels) {
    l.tests.forEach((t, i) => {
      const d = describeTargets(l, i, l.start);
      assert.ok(Array.isArray(d.rows) && Array.isArray(d.marks), l.id);
      for (const m of d.marks) assert.ok(m.status === 'planned' || m.status === 'context', `${l.id}/${i}: ${m.status}`);
      for (const r of d.rows) assert.equal(r.value, undefined, `${l.id}/${i}: ${r.label}`);
      assert.equal(d.focus, null);
    });
  }
});

test('rows follow the readouts of every level after a run', () => {
  const l = lv('2-1') || levels[3];
  const out = runTest(l, l.tests[0], l.reference);
  const d = describeTargets(l, 0, l.reference, out);
  assert.deepEqual(d.rows.map((r) => r.label), out.readouts.map((r) => r.label));
});

test('1-1: input spikes planned, reply windows met by the reference, missed by a weak synapse', () => {
  const l = lv('1-1');
  const before = describeTargets(l, 1, l.start);
  assert.deepEqual(before.marks.filter((m) => m.kind === 'stimulus').map((m) => m.from), [30, 110, 190]);
  assert.deepEqual(before.marks.filter((m) => m.kind === 'reply').map((m) => [m.from, m.to]), [[30, 40], [110, 120], [190, 200]]);
  for (const i of [0, 1]) {
    const { d } = agrees(l, i, l.reference);
    assert.equal(d.rows.find((r) => r.label === 'spikes out').target, i ? '3 of 3' : '1 of 1');
  }
  const { out, d } = agrees(l, 1, wrong(l, 'default strength'));
  assert.equal(out.pass, false);
  assert.deepEqual(d.marks.filter((m) => m.kind === 'reply').map((m) => m.status), ['miss', 'miss', 'miss']);
  assert.deepEqual(d.focus, { nodeId: 'cell', from: 30, to: 40 });
});

test('3-4: measured stretch, row targets, inhibitory cells offered as lanes', () => {
  const l = lv('3-4');
  for (let i = 0; i < l.tests.length; i++) {
    const out = runTest(l, l.tests[i], l.reference);
    const d = describeTargets(l, i, l.reference, out);
    assert.ok(out.pass);
    assert.equal(d.rows.find((r) => r.label === 'volleys per second').target, '30–80');
    assert.ok(d.rows.find((r) => r.label === 'inhibitory spikes just after a pyramidal spike'));
    assert.ok(d.marks.some((m) => m.kind === 'window' && m.from === 200 && m.to === 1000));
    assert.ok(d.show.length >= 1);
  }
  const bare = wrong(l, 'no-rhythm');
  const out = runTest(l, l.tests[0], bare);
  const d = describeTargets(l, 0, bare, out);
  assert.equal(out.pass, false);
  const share = d.rows.find((r) => r.label === 'inhibitory spikes just after a pyramidal spike');
  if (!out.readouts.some((r) => r.label === share.label)) assert.equal(share.value, '—');
});

test('4-1: cue windows on the alarm cell follow the training, met by the reference', () => {
  const l = lv('4-1');
  const kinds = [0, 1, 2].map((i) => describeTargets(l, i, l.start).marks.filter((m) => m.kind !== 'stimulus').map((m) => m.kind));
  assert.deepEqual(kinds, [['reply', 'silent'], ['silent', 'reply'], ['silent', 'silent']]);
  for (const i of [0, 1, 2]) agrees(l, i, l.reference);
  const { out, d } = agrees(l, 0, wrong(l, 'no-learning'));
  assert.equal(out.pass, false);
  assert.equal(d.marks.find((m) => m.kind === 'reply').status, 'miss');
  assert.equal(d.focus.from, 150);
});

test('5-3: one released channel, met by the reference, two released without brakes', () => {
  const l = lv('5-3');
  for (let i = 0; i < l.tests.length; i++) agrees(l, i, l.reference);
  const i = l.tests.findIndex((t) => t.name === 'three bids');
  const { out, d } = agrees(l, i, wrong(l, 'two-released'));
  if (!out.pass) assert.ok(d.marks.some((m) => m.unit != null && m.status === 'miss'));
  assert.equal(describeTargets(l, i, l.start).marks.filter((m) => m.kind === 'reply').length, 1);
});

test('6-3: peak bound and nearby mean, met by the reference, missed with no drug or a sedative', () => {
  const l = lv('6-3');
  agrees(l, 0, l.reference);
  agrees(l, 1, l.reference);
  const storm = agrees(l, 0, wrong(l, 'storm'));
  assert.equal(storm.out.pass, false);
  const b = storm.d.marks.find((m) => m.kind === 'bound');
  assert.equal(b.status, 'miss');
  assert.ok(b.value >= 75 && b.at >= 0 && b.at < 3000);
  const sed = agrees(l, 1, wrong(l, 'sedated'));
  assert.equal(sed.out.pass, false);
  assert.equal(sed.d.marks.find((m) => m.kind === 'window').status, 'miss');
});

test('6-4: drug schedule over days, judged windows from the readouts', () => {
  const l = lv('6-4');
  const d0 = describeTargets(l, 0, l.start);
  const drug = d0.marks.find((m) => m.kind === 'stimulus' && m.label === 'morphine');
  assert.deepEqual([drug.from, drug.to], [2 * 86400e3, 16 * 86400e3]);
  agrees(l, 0, l.reference);
});

test('every judged mark that names result rows names rows the brief shows (for highlighting)', () => {
  for (const l of levels) {
    l.tests.forEach((t, i) => {
      const d = describeTargets(l, i, l.reference, runTest(l, t, l.reference));
      const labels = new Set(d.rows.map((r) => r.label));
      for (const m of d.marks) for (const r of m.rows || []) assert.ok(labels.has(r), `${l.id}/${i}: mark row "${r}" is not a result row`);
    });
  }
});

test('criteria on the marks state what the checks measure', () => {
  const crit = (id, i) => describeTargets(lv(id), i, lv(id).start).marks.filter((m) => m.crit).map((m) => `${m.kind} ${m.crit}`);
  assert.deepEqual(crit('4-1', 0), ['reply ≥2 spikes', 'silent ≤1 spike']);
  assert.deepEqual(crit('4-1', 2), ['silent ≤1 spike', 'silent ≤1 spike']);
  assert.ok(crit('1-1', 0).every((c) => c === 'reply Spike within 10 ms'));
  const l = lv('5-3'), i = l.tests.findIndex((t) => t.name === 'two bids');
  const c53 = crit('5-3', i);
  assert.deepEqual(c53, ['reply Mean >5 Hz', 'silent Mean ≤5 Hz', 'silent Mean ≤5 Hz']);
});

test('4-1: weight rows carry the colour of their trace, the same in every test', () => {
  const l = lv('4-1');
  const keyOf = (i) => Object.fromEntries(describeTargets(l, i, l.reference, runTest(l, l.tests[i], l.reference)).rows.filter((r) => r.colour).map((r) => [r.label, r.colour]));
  const k0 = keyOf(0);
  assert.deepEqual(Object.keys(k0).sort(), ['light synapse', 'tone synapse']);
  assert.notEqual(k0['tone synapse'], k0['light synapse']);
  assert.deepEqual(keyOf(1), k0);
  assert.deepEqual(keyOf(2), k0);
});

test('6-4: short row names, the same names on the scope windows', () => {
  const l = lv('6-4');
  const d = describeTargets(l, 0, l.reference, runTest(l, l.tests[0], l.reference));
  const judgedShort = d.rows.filter((r) => !/^Brake/.test(r.short || '')).map((r) => r.short);
  assert.deepEqual(judgedShort, ['Baseline', 'Early rise', 'Tolerance', 'Withdrawal', 'Recovery']);
  const names = d.marks.filter((m) => m.kind === 'window' && m.status !== 'context').map((m) => m.name);
  assert.deepEqual(names, judgedShort);
  for (const m of d.marks.filter((z) => z.name && z.status !== 'context')) assert.equal(m.crit, d.rows.find((r) => r.label === m.rows[0]).target);
});
