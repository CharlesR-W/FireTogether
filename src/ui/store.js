// App state, the editing history of the open build, and autosave.
// Views subscribe with on(fn) and are told which part changed:
// 'build' | 'select' | 'result' | 'save' | 'screen' | 'scope'.
import { loadSave, writeSave, storeBuild, levelRec, recordAttempt } from '../game/save.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const listeners = new Set();

export const state = {
  src: null,              // from source.js
  save: null,
  unlockAll: false,
  screen: 'map',          // 'map' | 'level' | 'notebook'
  level: null,
  build: null,
  past: [], future: [],
  selection: null,        // { kind: 'node' | 'edge', id }
  out: null,              // last runLevel output for this level
  stale: false,           // build changed since `out`
  viewTest: 0,
  scopeShow: {},          // test index -> node ids shown (overrides test.scope.show)
  hints: 0,
  refScore: {},           // level id -> score of level.reference
};

export const on = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function emit(what) { for (const fn of [...listeners]) fn(what); }

let saveTimer = null;
export function persist(now = false) {
  clearTimeout(saveTimer);
  const go = () => writeSave(state.save, state.src?.storage);
  if (now) go(); else saveTimer = setTimeout(go, 250);
}

export function initSave(reset) {
  if (reset) try { localStorage.removeItem('firetogether.v1'); } catch {}
  state.save = loadSave();
}

// ---------- opening a level ----------

export function openLevel(level, { ref = false } = {}) {
  state.level = level;
  const rec = levelRec(state.save, level.id);
  const start = ref && level.reference ? level.reference : rec.build || level.start;
  try { state.build = normaliseBuild(clone(start), level, state.src?.parts); } catch (e) {
    console.warn(`[store] saved build for ${level.id} unusable, starting afresh: ${e.message}`);
    state.build = normaliseBuild(clone(level.start || { nodes: [], edges: [] }), level, state.src?.parts);
  }
  state.past = []; state.future = [];
  state.selection = null; state.out = null; state.stale = false;
  state.viewTest = 0; state.scopeShow = {}; state.hints = rec.hints || 0;
  state.screen = 'level';
}

/**
 * Make a build (often from an old save) safe to draw: fixed nodes always come
 * from the level (so a stale save cannot lose them or change what they are), nodes of unknown
 * part types and synapses with a missing end are dropped, positions are numbers.
 */
export function normaliseBuild(b, level, parts) {
  b = b && typeof b === 'object' ? b : {};
  b.nodes = Array.isArray(b.nodes) ? b.nodes.filter((n) => n && typeof n === 'object' && n.id != null) : [];
  b.edges = Array.isArray(b.edges) ? b.edges.filter((e) => e && typeof e === 'object' && e.id != null) : [];
  const fixed = new Map((level.start?.nodes || []).filter((f) => f.fixed).map((f) => [f.id, f]));
  b.nodes = b.nodes.map((n) => {
    const f = fixed.get(n.id);
    // keep what the player set on a fixed node (position, channels, options);
    // what makes it the job's own part comes from the level
    if (f) return { ...clone(f), ...n, type: f.type, port: f.port, label: f.label, fixed: true, sealed: f.sealed };
    return n;
  }).filter((n) => fixed.has(n.id) || n.fixed !== true); // a fixed node the level no longer has
  for (const f of fixed.values()) if (!b.nodes.some((n) => n.id === f.id)) b.nodes.push(clone(f));
  if (parts && Object.keys(parts).length) b.nodes = b.nodes.filter((n) => fixed.has(n.id) || parts[n.type]);
  for (const n of b.nodes) { if (!Number.isFinite(n.x)) n.x = 380; if (!Number.isFinite(n.y)) n.y = 180; }
  const ids = new Set(b.nodes.map((n) => n.id));
  b.edges = b.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && (!parts || !Object.keys(parts).length || parts[e.receptor] || e.receptor == null));
  for (const e of b.edges) { e.strength ??= 1; e.stp ??= 'none'; e.rule ??= 'none'; e.delay ??= 1; }
  // the job's own synapses come from the level too
  for (const se of level.start?.edges || []) {
    if (!se.fixed || !ids.has(se.from) || !ids.has(se.to)) continue;
    const k = b.edges.findIndex((e) => e.id === se.id);
    const fresh = { strength: 1, stp: 'none', rule: 'none', delay: 1, ...clone(se) };
    if (k >= 0) b.edges[k] = fresh; else b.edges.push(fresh);
  }
  if (Array.isArray(b.drugs)) b.drugs = b.drugs.filter((d) => !parts || !Object.keys(parts).length || parts[d]);
  if (level.palette?.drugs?.length) b.drugs = b.drugs || [];
  return b;
}

// ---------- editing ----------

const RULE_NAMES = {
  dale: "Dale's principle", 'inputs-excite': 'Long wires excite', spikes: 'Spikes only',
  weights: 'No one sets the weights', limit: 'Parts limit', limits: 'Parts limit', palette: 'Parts list', fixed: 'Fixed parts',
  wiring: 'Wiring', engine: 'Simulator', anatomy: 'Anatomy',
};
export const ruleName = (id) => RULE_NAMES[id] || null;

/**
 * Replace the build with `next` if it breaks no new house rule.
 * Returns null on success, or the first new validate error (the action is refused).
 */
export function commit(next, { history = true, check = true } = {}) {
  if (check) {
    const before = new Set(state.src.validate(state.level, state.build).map((e) => e.text));
    const fresh = state.src.validate(state.level, next).filter((e) => !before.has(e.text));
    if (fresh.length) return fresh[0];
  }
  if (history) { state.past.push(clone(state.build)); if (state.past.length > 200) state.past.shift(); state.future = []; }
  state.build = next;
  if (state.out) state.stale = true;
  autosave();
  emit('build');
  return null;
}

/** Apply fn to a copy of the build, then commit it. */
export function edit(fn, opts) { const next = clone(state.build); fn(next); return commit(next, opts); }

export function undo() {
  if (!state.past.length) return false;
  state.future.push(clone(state.build)); state.build = state.past.pop();
  fixSelection(); autosave(); emit('build'); return true;
}
export function redo() {
  if (!state.future.length) return false;
  state.past.push(clone(state.build)); state.build = state.future.pop();
  fixSelection(); autosave(); emit('build'); return true;
}

function fixSelection() {
  const sel = state.selection;
  if (!sel) return;
  const list = sel.kind === 'node' ? state.build.nodes : state.build.edges;
  if (!list.some((x) => x.id === sel.id)) state.selection = null;
}

export function select(sel) { state.selection = sel; emit('select'); }

function autosave() { storeBuild(state.save, state.level.id, state.build); persist(); }

export function newId(prefix, build = state.build) {
  const used = new Set([...build.nodes, ...build.edges].map((x) => x.id));
  let i = 1; while (used.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

// ---------- running ----------

export function run() {
  const lv = state.level;
  let out;
  try { out = state.src.runLevel(lv, clone(state.build)); } catch (e) {
    console.error(e);
    out = { errors: [{ rule: 'engine', text: `The simulator stopped: ${e.message}` }], tests: [], pass: false, score: null };
  }
  const wasSolved = levelRec(state.save, lv.id).solved;
  const att = recordAttempt(state.save, lv.id, out);
  state.out = out; state.stale = false;
  const firstFail = out.tests.findIndex((t) => !t.pass);
  state.viewTest = firstFail >= 0 ? firstFail : Math.min(state.viewTest, Math.max(0, out.tests.length - 1));
  persist(true);
  emit('result');
  return { out, att, newlySolved: out.pass && !wasSolved };
}

/** Score of the level's reference build ("the brain's"), cached. */
export function referenceScore(level) {
  if (state.refScore[level.id] !== undefined) return state.refScore[level.id];
  if (!level.reference) return (state.refScore[level.id] = null);
  try { state.refScore[level.id] = state.src.runLevel(level, clone(level.reference)).score || null; } catch { state.refScore[level.id] = null; }
  return state.refScore[level.id];
}

/** Static part of a score: player-placed cells and synapses, no simulation. */
export function countScore(level, build) {
  const startEdges = new Set((level.start?.edges || []).map((e) => e.id));
  const startNodes = new Set((level.start?.nodes || []).map((n) => n.id));
  const sc = { cells: build.nodes.filter((n) => !n.fixed && !startNodes.has(n.id)).length, edges: build.edges.filter((e) => !startEdges.has(e.id)).length };
  // as runLevel: on levels that offer channels, every channel fitted to any cell counts
  if (level.palette?.channels?.length) sc.channels = build.nodes.reduce((k, n) => k + (n.channels?.length || 0), 0);
  return sc;
}
