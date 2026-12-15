// The interface's store: saving discipline, history and the repair of saved builds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state, persist, flush, initSave, adoptSave, normaliseBuild, edit, undo, redo } from '../src/ui/store.js';
import { KEY } from '../src/game/save.js';
import { givenDrugs, cleanDrugs, doseLabel, levelDoses } from '../src/ui/drugs.js';

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  let writes = 0;
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { writes++; m.set(k, String(v)); }, removeItem: (k) => m.delete(k), writes: () => writes };
};
const solvedSave = () => JSON.stringify({ levels: { '1-1': { solved: true } }, notebook: { a: true } });

test('nothing is written before the save is loaded', () => {
  const st = memStore({ [KEY]: solvedSave() });
  state.src = { storage: st }; state.save = null;
  persist(true); flush();
  assert.equal(st.writes(), 0);
  assert.equal(JSON.parse(st.getItem(KEY)).levels['1-1'].solved, true);
});

test('an idle tab does not write; a changed one does, once', () => {
  const st = memStore({ [KEY]: solvedSave() });
  state.src = { storage: st };
  initSave(false);
  const probes = st.writes();             // initSave checks that storage can be written
  flush();
  assert.equal(st.writes(), probes);
  state.save.settings.tourDone = true;
  persist(true);
  assert.equal(st.writes(), probes + 1);
  flush();
  assert.equal(st.writes(), probes + 1);
  assert.equal(state.saveFailed, false);
});

test('a failed write is remembered and reported', () => {
  const st = memStore();
  state.src = { storage: st };
  initSave(false);
  st.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(persist(true), false);
  assert.equal(state.saveFailed, true);
});

test('another tab’s save is adopted and joined with this one', () => {
  const st = memStore({ [KEY]: solvedSave() });
  state.src = { storage: st }; state.level = null; state.build = null;
  initSave(false);
  const theirs = JSON.stringify({ levels: { '2-1': { solved: true } }, notebook: { b: true } });
  assert.equal(adoptSave(theirs), true);
  assert.equal(state.save.levels['1-1'].solved, true);
  assert.equal(state.save.levels['2-1'].solved, true);
  assert.deepEqual(Object.keys(state.save.notebook).sort(), ['a', 'b']);
  assert.equal(adoptSave('{broken'), false);
});

test('undo and redo mark the last result stale', () => {
  state.src = { storage: memStore(), validate: () => [] };
  initSave(false);
  state.level = { id: 't', start: { nodes: [], edges: [] } };
  state.build = { nodes: [], edges: [] }; state.past = []; state.future = [];
  edit((b) => b.nodes.push({ id: 'n1', type: 'pyr', x: 1, y: 1 }));
  state.out = { pass: true }; state.stale = false;
  undo();
  assert.equal(state.stale, true);
  state.stale = false;
  redo();
  assert.equal(state.stale, true);
});

const parts = { pyr: { kind: 'cell' }, bare: { kind: 'cell' }, ampa: { kind: 'receptor' }, kdr: { kind: 'channel' }, nav: { kind: 'channel' }, levo: { kind: 'drug' }, halo: { kind: 'drug' } };

test('normaliseBuild: fixed nodes come from the level, keeping position and editable channels', () => {
  const level = {
    palette: { channels: ['kdr', 'nav'] },
    start: { nodes: [
      { id: 'snc', type: 'pyr', x: 100, y: 100, fixed: true, opts: { loss: 0.85 } },
      { id: 'cell', type: 'bare', x: 300, y: 100, fixed: true, opts: { editable: true } },
    ], edges: [] },
  };
  const b = normaliseBuild({ nodes: [
    { id: 'snc', type: 'pyr', x: 120, y: 90, opts: {}, port: 'x', sealed: false, channels: ['kdr'] },
    { id: 'cell', type: 'bare', x: 'a', y: 50, channels: ['kdr', 'bogus', 7, 'kdr'] },
  ], edges: [] }, level, parts);
  const snc = b.nodes.find((n) => n.id === 'snc'), cell = b.nodes.find((n) => n.id === 'cell');
  assert.deepEqual(snc.opts, { loss: 0.85 });
  assert.equal(snc.x, 120); assert.equal(snc.y, 90);
  assert.equal('port' in snc, false); assert.equal('sealed' in snc, false);
  assert.equal(snc.channels, undefined);             // not an editable cell
  assert.deepEqual(cell.channels, ['kdr']);
  assert.equal(cell.x, 300); assert.equal(cell.y, 50);
});

test('normaliseBuild: malformed lists and synapses are repaired or dropped', () => {
  const level = { palette: { drugs: ['levo'] }, start: { nodes: [], edges: [] } };
  const b = normaliseBuild({ nodes: [
    { id: 'a', type: 'pyr', x: 1, y: 1, channels: {} },
    { id: 'b', type: 'pyr', x: 2, y: 2, opts: 'x' },
    { id: 'b', type: 'pyr', x: 3, y: 3 },
    { id: 'c', type: 'nope', x: 3, y: 3 },
  ], edges: [
    { id: 'e1', from: 'a', to: 'b', receptor: 'ampa', strength: 'big' },
    { id: 'e2', from: 'a', to: 'b' },
    { id: 'e3', from: 'a', to: 'b', receptor: { id: 'ampa' } },
    { id: 'e4', from: { id: 'a' }, to: 'b', receptor: 'ampa' },
    { id: 'e1', from: 'b', to: 'a', receptor: 'ampa' },
  ], drugs: {} }, level, parts);
  assert.deepEqual(b.nodes.map((n) => n.id), ['a', 'b']);
  assert.equal('channels' in b.nodes[0], false);
  assert.equal('opts' in b.nodes[1], false);
  assert.deepEqual(b.edges.map((e) => e.id), ['e1']);
  assert.equal(b.edges[0].strength, 1);
  assert.deepEqual(b.drugs, []);
});

test('drugs: both entry forms are read; doses are snapped to what the level offers', () => {
  assert.deepEqual(givenDrugs({ drugs: ['levo', { id: 'halo', dose: 3 }, { dose: 2 }, 7] }), [{ id: 'levo', dose: 1 }, { id: 'halo', dose: 3 }]);
  assert.deepEqual(givenDrugs({ drugs: {} }), []);
  const dosed = { palette: { drugs: ['levo', 'halo'], doses: [3, 0.3, 1] } };
  assert.deepEqual(levelDoses(dosed), [0.3, 1, 3]);
  assert.deepEqual(cleanDrugs(['levo', { id: 'halo', dose: 2.5 }, 'levo', { id: 'levo', dose: 1 }], dosed, parts), ['levo', { id: 'halo', dose: 3 }]);
  assert.deepEqual(cleanDrugs([{ id: 'halo', dose: 3 }, { id: 'levo', dose: 1 }], { palette: { drugs: ['levo', 'halo'] } }, parts), ['halo', 'levo']);
  assert.equal(doseLabel(0.3, [0.3, 1, 3]), 'low');
  assert.equal(doseLabel(3, [0.3, 1, 3]), 'high');
  assert.equal(doseLabel(0.3, [0.3, 1]), '×0.3');
  assert.equal(levelDoses({ palette: { doses: [0.5, 2] } }), null);   // must contain 1
});
