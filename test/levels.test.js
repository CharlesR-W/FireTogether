// Generic checks over every level of every chapter (docs/INTERFACES.md §8).
// Authors only fill in level data; this file finds the mistakes. With no levels it
// passes trivially.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chapters, levels } from '../src/levels/index.js';
import { parts } from '../src/engine/parts/index.js';
import { validate } from '../src/game/validate.js';
import { runLevel } from '../src/game/run.js';

const KINDS = { cells: ['cell', 'population'], receptors: ['receptor'], channels: ['channel'], rules: ['rule'], drugs: ['drug'] };
const AMERICAN = /\b(color|colors|behavior|behaviors|center|centers|favorite|neighbor|neighbors|gray|fiber|fibers|analyze|labeled|signaling|modeling)\b/i;

const errText = (errs) => errs.map((e) => `${e.rule}: ${e.text}`).join('; ');
const summary = (out) => out.tests.map((t) => `${t.name}: ${t.pass ? 'pass' : `FAIL ${t.fail?.id}`} [${(t.readouts || []).map((r) => `${r.label} ${r.value}`).join(', ')}]`).join(' | ');

function playerText(lv) {
  const out = [lv.title, lv.job, lv.client, ...(lv.hints || []), lv.reveal?.title, lv.reveal?.text];
  for (const s of lv.notebook || []) out.push(s.text, s.card?.q, s.card?.a);
  return out.filter(Boolean);
}

test('chapters are well formed', () => {
  assert.equal(chapters.length, 6);
  chapters.forEach((c, i) => {
    assert.equal(c.chapter?.n, i + 1, `chapter ${i + 1} number`);
    assert.ok(Array.isArray(c.levels), `chapter ${i + 1} levels`);
  });
  const ids = levels.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate level ids: ${ids}`);
});

if (!levels.length) test('no levels yet', () => {});

for (const lv of levels) {
  test(`${lv.id} ${lv.title}: fields`, () => {
    for (const f of ['id', 'title', 'engine', 'job', 'palette', 'start', 'tests', 'hints', 'reveal', 'notebook', 'reference', 'wrong'])
      assert.ok(lv[f] != null, `missing field ${f}`);
    assert.match(lv.id, /^\d-\d+$/);
    assert.ok(['spiking', 'rate'].includes(lv.engine), `engine ${lv.engine}`);
    assert.ok(lv.tests.length > 0, 'no tests');
    for (const t of lv.tests) {
      assert.ok(t.name && t.stimulus && typeof t.check === 'function', `test ${t.name} needs name, stimulus, check`);
      if (t.scope?.show) for (const id of t.scope.show) {
        const ports = new Set((lv.reference.nodes || []).flatMap((n) => [n.id, n.port].filter(Boolean)));
        assert.ok(ports.has(id), `scope of ${t.name} shows unknown node or port ${id}`);
      }
    }
    assert.ok(lv.wrong.length > 0, 'no wrong builds');
    for (const s of playerText(lv)) assert.doesNotMatch(s, AMERICAN, `American spelling in: ${s}`);
  });

  test(`${lv.id}: palette ids exist`, () => {
    for (const [key, kinds] of Object.entries(KINDS)) {
      for (const id of lv.palette[key] || []) {
        assert.ok(parts[id], `palette.${key}: unknown part ${id}`);
        assert.ok(kinds.includes(parts[id].kind), `palette.${key}: ${id} is a ${parts[id].kind}`);
      }
    }
    for (const id of lv.unlocks || []) assert.ok(parts[id], `unlocks: unknown part ${id}`);
  });

  test(`${lv.id}: notebook`, () => {
    const ids = new Set();
    for (const s of lv.notebook) {
      assert.ok(s.id && !ids.has(s.id), `notebook id ${s.id} missing or repeated`);
      ids.add(s.id);
      const holes = (s.text.match(/\{\d+\}/g) || []).length;
      assert.equal(holes, (s.blanks || []).length, `${s.id}: ${holes} blanks in text, ${(s.blanks || []).length} defined`);
      for (const b of s.blanks || []) assert.ok(b.options.includes(b.answer), `${s.id}: answer ${b.answer} not among options`);
      assert.ok(s.card?.q && s.card?.a, `${s.id}: card needs q and a`);
    }
  });

  test(`${lv.id}: start is contained in reference and validates`, () => {
    const ref = new Map(lv.reference.nodes.map((n) => [n.id, n]));
    for (const n of lv.start.nodes || []) {
      const r = ref.get(n.id);
      assert.ok(r, `start node ${n.id} missing from reference`);
      assert.equal(r.type, n.type, `node ${n.id} type`);
      assert.equal(r.port ?? null, n.port ?? null, `node ${n.id} port`);
    }
    const refE = new Map((lv.reference.edges || []).map((e) => [e.id, e]));
    for (const e of lv.start.edges || []) {
      const r = refE.get(e.id);
      assert.ok(r, `start edge ${e.id} missing from reference`);
      assert.deepEqual([r.from, r.to, r.receptor], [e.from, e.to, e.receptor], `edge ${e.id}`);
    }
    assert.deepEqual(validate(lv, lv.start), [], errText(validate(lv, lv.start)));
  });

  test(`${lv.id}: reference validates and passes every test`, () => {
    const out = runLevel(lv, lv.reference);
    assert.deepEqual(out.errors, [], errText(out.errors));
    assert.ok(out.pass, summary(out));
  });

  for (const w of lv.wrong) {
    test(`${lv.id}: wrong build "${w.name}" fails with ${w.failId}`, () => {
      const out = runLevel(lv, w.build);
      assert.deepEqual(out.errors, [], errText(out.errors));
      assert.ok(!out.pass, `passes: ${summary(out)}`);
      const hit = out.tests.find((t) => !t.pass && t.fail?.id === w.failId);
      assert.ok(hit, `no test fails with ${w.failId}: ${summary(out)}`);
      assert.ok(hit.fail.text, 'fail.text is empty');
      assert.doesNotMatch(hit.fail.text, AMERICAN);
    });
  }
}
