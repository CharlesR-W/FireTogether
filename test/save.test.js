import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, emptySave, normalise, loadSave, writeSave, recordAttempt, levelRec, bestOf, storeBuild, recordExperiment } from '../src/game/save.js';

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test('load tolerates missing, garbage and partial saves', () => {
  assert.deepEqual(loadSave(memStore()), emptySave());
  assert.deepEqual(loadSave(memStore({ [KEY]: '{not json' })), emptySave());
  assert.deepEqual(loadSave(memStore({ [KEY]: '[1,2]' })), emptySave());
  const s = loadSave(memStore({ [KEY]: JSON.stringify({ levels: { '3-4': { solved: 'yes', attempts: 'x' }, bad: 7 }, notebook: { a: 1, b: 0 } }) }));
  assert.equal(s.version, 1);
  assert.equal(s.levels['3-4'].solved, false);
  assert.deepEqual(s.levels['3-4'].attempts, []);
  assert.deepEqual(s.levels.bad, { solved: false, best: null, build: null, attempts: [] });
  assert.deepEqual(s.notebook, { a: true });
});

test('round trip and unknown fields kept', () => {
  const st = memStore();
  const s = emptySave();
  s.extra = { keep: 1 };
  storeBuild(s, '1-1', { nodes: [{ id: 'n1', type: 'pyr', x: 1, y: 2 }], edges: [] });
  writeSave(s, st);
  const back = loadSave(st);
  assert.deepEqual(back.extra, { keep: 1 });
  assert.equal(back.levels['1-1'].build.nodes[0].type, 'pyr');
});

test('attempts log the first failure and best is field-wise', () => {
  const s = emptySave();
  const fail = { errors: [], pass: false, score: { cells: 3, edges: 4, energy: 90 },
    tests: [{ name: 'a', pass: true }, { name: 'b', pass: false, fail: { id: 'runaway', text: 'It runs away.' } }] };
  assert.equal(recordAttempt(s, 'x', fail).text, 'It runs away.');
  const err = { errors: [{ rule: 'dale', text: 'Dale says no.' }], tests: [], pass: false };
  assert.equal(recordAttempt(s, 'x', err).text, 'Dale says no.');
  recordAttempt(s, 'x', { errors: [], tests: [], pass: true, score: { cells: 5, edges: 8, energy: 100 } });
  recordAttempt(s, 'x', { errors: [], tests: [], pass: true, score: { cells: 6, edges: 6, energy: 120 } });
  const rec = levelRec(s, 'x');
  assert.equal(rec.solved, true);
  assert.deepEqual(rec.attempts.map((a) => a.n), [1, 2, 3, 4]);
  assert.deepEqual(rec.best, { cells: 5, edges: 6, energy: 100 });
  assert.deepEqual(bestOf(null, null), null);
});

test('normalise is idempotent', () => {
  const s = normalise({ levels: { a: { solved: true, best: { cells: 1 }, attempts: [{ pass: true }] } } });
  assert.deepEqual(normalise(JSON.parse(JSON.stringify(s))), s);
});

test('an experiment is recorded in the notebook and on its level, and survives a reload', () => {
  const sv = emptySave();
  recordExperiment(sv, '3-4', '3-4-x', { picked: 2, right: false });
  assert.equal(sv.notebook['3-4-x'], true);
  assert.deepEqual(levelRec(sv, '3-4').experiment, { id: '3-4-x', picked: 2, right: false });
  const back = normalise(JSON.parse(JSON.stringify(sv)));
  assert.deepEqual(back.levels['3-4'].experiment, { id: '3-4-x', picked: 2, right: false });
});

test('channels count in the score when a level offers them', () => {
  assert.deepEqual(bestOf({ cells: 1, edges: 2, energy: 9, channels: 2 }, { cells: 1, edges: 3, energy: 5, channels: 1 }), { cells: 1, edges: 2, energy: 5, channels: 1 });
  assert.deepEqual(bestOf({ cells: 1, edges: 2, energy: 9 }, { cells: 2, edges: 1, energy: 9 }), { cells: 1, edges: 1, energy: 9 });
  const s = emptySave();
  recordAttempt(s, '1-4', { pass: true, score: { cells: 0, edges: 1, energy: 12, channels: 1 }, tests: [] });
  assert.equal(levelRec(s, '1-4').best.channels, 1);
  assert.equal(normalise(JSON.parse(JSON.stringify(s))).levels['1-4'].best.channels, 1);
});

test('storage that throws on access or on write: load gives an empty save, write says false', async () => {
  const { storageWorks, wipeSave } = await import('../src/game/save.js');
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.deepEqual(loadSave(), emptySave());
    assert.equal(writeSave(emptySave()), false);
    assert.equal(storageWorks(), false);
    assert.doesNotThrow(() => wipeSave());
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  }
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
  assert.equal(writeSave(emptySave(), full), false);
  assert.equal(storageWorks(full), false);
  assert.equal(storageWorks(memStore()), true);
});

test('writeSave never writes a missing save over a real one', () => {
  const st = memStore({ [KEY]: JSON.stringify({ levels: { '1-1': { solved: true } } }) });
  assert.equal(writeSave(null, st), false);
  assert.equal(loadSave(st).levels['1-1'].solved, true);
});

test('normalise: export settings become a list of ids and a strict boolean', () => {
  const s = normalise({ settings: { exportExclude: { a: 1 }, exportTold: 'false', tourDone: true } });
  assert.deepEqual(s.settings.exportExclude, []);
  assert.equal(s.settings.exportTold, false);
  assert.equal(s.settings.tourDone, true);
  const t = normalise({ settings: { exportExclude: ['x', 3, null], exportTold: true } });
  assert.deepEqual(t.settings.exportExclude, ['x']);
  assert.equal(t.settings.exportTold, true);
});

test('mergeSaves keeps the union of solved levels, best scores and notebook entries', async () => {
  const { mergeSaves } = await import('../src/game/save.js');
  const older = normalise({ levels: { '1-1': { solved: true, best: { cells: 1, edges: 2, energy: 5 } }, '1-2': { solved: true } }, notebook: { a: true }, settings: { tourDone: true } });
  const newer = normalise({ levels: { '1-1': { solved: false, best: { cells: 3, edges: 1, energy: 9 }, build: { nodes: [], edges: [] } }, '2-1': { solved: true } }, notebook: { b: true } });
  const m = mergeSaves(newer, older);
  assert.equal(m.levels['1-1'].solved, true);
  assert.deepEqual(m.levels['1-1'].best, { cells: 1, edges: 1, energy: 5 });
  assert.deepEqual(m.levels['1-1'].build, { nodes: [], edges: [] });
  assert.equal(m.levels['1-2'].solved, true);
  assert.equal(m.levels['2-1'].solved, true);
  assert.deepEqual(Object.keys(m.notebook).sort(), ['a', 'b']);
  assert.equal(m.settings.tourDone, true);
});
