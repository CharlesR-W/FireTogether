// App state, the editing history of the open build, and autosave.
// Views subscribe with on(fn) and are told which part changed:
// 'build' | 'select' | 'result' | 'save' | 'screen' | 'scope'.
import { KEY, loadSave, writeSave, wipeSave, storageWorks, mergeSaves, normalise, storeBuild, levelRec, recordAttempt } from '../game/save.js';
import { cleanDrugs } from './drugs.js';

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
  saveFailed: false,      // the last write to storage failed (blocked or full)
};

export const on = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function emit(what) { for (const fn of [...listeners]) fn(what); }

// Saving. persist() marks the save changed and writes it soon (or now); flush()
// writes only if something changed, so an idle tab never overwrites what
// another tab saved. Nothing is written before initSave() has loaded the save.
let saveTimer = null, dirty = false;
export function persist(now = false) {
  dirty = true;
  clearTimeout(saveTimer);
  if (now) return flush();
  saveTimer = setTimeout(flush, 250);
  return !state.saveFailed;
}
/** Write the save if it has unsaved changes. Returns false if storage refused it. */
export function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!state.save || !dirty) return !state.saveFailed;
  const ok = writeSave(state.save, state.src?.storage);
  if (ok) dirty = false;
  if (ok === state.saveFailed) { state.saveFailed = !ok; emit('savefail'); }
  return ok;
}

export function initSave(reset) {
  if (reset) wipeSave(state.src?.storage);
  state.save = loadSave(state.src?.storage);
  state.saveFailed = !storageWorks(state.src?.storage);
  dirty = false;
}

/**
 * Another tab wrote the save (a `storage` event): adopt its save, keeping
 * anything only this tab has (solved levels, best scores, notebook entries).
 * The open build stays as it is on screen. Returns true if the save changed.
 */
export function adoptSave(raw) {
  if (!state.save || raw == null) return false;
  let theirs;
  try { theirs = normalise(JSON.parse(raw)); } catch { return false; }
  const merged = mergeSaves(theirs, state.save);
  if (state.level && state.build) storeBuild(merged, state.level.id, state.build);
  state.save = merged;
  // no write back unless this tab has its own changes pending (its timer will
  // write the union); otherwise two tabs would answer each other forever
  emit('save');
  return true;
}
export const SAVE_KEY = KEY;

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
 * Make a build (often from an old save) safe to draw. Fixed nodes come from the
 * level, keeping only the player's position and, where the level lets them be
 * edited, channels; so a stale or hand-edited save cannot lose them or change
 * what they are. Nodes of unknown part types, duplicate ids and malformed
 * synapses are dropped; positions are numbers; channel and drug lists are lists.
 */
export function normaliseBuild(b, level, parts) {
  const known = (id) => !parts || !Object.keys(parts).length || !!parts[id];
  const isId = (x) => typeof x === 'string' || Number.isFinite(x);
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const strList = (x) => (Array.isArray(x) ? [...new Set(x.filter((c) => typeof c === 'string' && known(c)))] : null);
  const unique = (list) => { const seen = new Set(); return list.filter((x) => !seen.has(x.id) && seen.add(x.id)); };
  b = isObj(b) ? b : {};
  b.nodes = unique(Array.isArray(b.nodes) ? b.nodes.filter((n) => isObj(n) && isId(n.id)) : []);
  b.edges = unique(Array.isArray(b.edges) ? b.edges.filter((e) => isObj(e) && isId(e.id)) : []);
  const fixed = new Map((level.start?.nodes || []).filter((f) => f.fixed).map((f) => [f.id, f]));
  b.nodes = b.nodes.map((n) => {
    const f = fixed.get(n.id);
    if (!f) return n;
    const out = { ...clone(f), fixed: true };
    if (Number.isFinite(n.x)) out.x = n.x;
    if (Number.isFinite(n.y)) out.y = n.y;
    const ch = strList(n.channels);
    if (f.opts?.editable && level.palette?.channels?.length && ch) out.channels = ch;
    return out;
  }).filter((n) => fixed.has(n.id) || n.fixed !== true); // a fixed node the level no longer has
  for (const f of fixed.values()) if (!b.nodes.some((n) => n.id === f.id)) b.nodes.push(clone(f));
  b.nodes = b.nodes.filter((n) => fixed.has(n.id) || (typeof n.type === 'string' && known(n.type)));
  for (const n of b.nodes) {
    if (!Number.isFinite(n.x)) n.x = 380;
    if (!Number.isFinite(n.y)) n.y = 180;
    if ('channels' in n) { const ch = strList(n.channels); if (ch) n.channels = ch; else delete n.channels; }
    if ('opts' in n && !isObj(n.opts)) delete n.opts;
  }
  const ids = new Set(b.nodes.map((n) => n.id));
  b.edges = b.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && typeof e.receptor === 'string' && known(e.receptor));
  for (const e of b.edges) {
    if (!Number.isFinite(e.strength)) e.strength = 1;
    if (typeof e.stp !== 'string') e.stp = 'none';
    if (typeof e.rule !== 'string') e.rule = 'none';
    if (!Number.isFinite(e.delay)) e.delay = 1;
  }
  // the job's own synapses come from the level too
  for (const se of level.start?.edges || []) {
    if (!se.fixed || !ids.has(se.from) || !ids.has(se.to)) continue;
    const k = b.edges.findIndex((e) => e.id === se.id);
    const fresh = { strength: 1, stp: 'none', rule: 'none', delay: 1, ...clone(se) };
    if (k >= 0) b.edges[k] = fresh; else b.edges.push(fresh);
  }
  if ('drugs' in b || level.palette?.drugs?.length) b.drugs = cleanDrugs(b.drugs, level, parts);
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
  if (state.out) state.stale = true;
  fixSelection(); autosave(); emit('build'); return true;
}
export function redo() {
  if (!state.future.length) return false;
  state.past.push(clone(state.build)); state.build = state.future.pop();
  if (state.out) state.stale = true;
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
/**
 * The same, worked out after the page has drawn (the reference simulation can
 * take a second); calls done(score) once known. Returns a cancel function.
 */
export function referenceScoreLater(level, done) {
  if (state.refScore[level.id] !== undefined) { done?.(state.refScore[level.id]); return () => {}; }
  let cancelled = false;
  const go = () => { if (!cancelled) done?.(referenceScore(level)); };
  // two frames: one to paint the result, then the work
  const t = setTimeout(() => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => setTimeout(go, 0)) : go()), 0);
  return () => { cancelled = true; clearTimeout(t); };
}

/** Static part of a score: player-placed cells and synapses, no simulation. */
export function countScore(level, build) {
  // as runLevel and the limits (validate.js chargeable()): every part except the level's own fixed
  // parts counts, including editable parts the level pre-placed; a `fixed` flag in the build is ignored
  // (the build is normalised against the level, so matching ids is enough here)
  const fx = (list) => new Set((list || []).filter((p) => p.fixed).map((p) => p.id));
  const fn = fx(level.start?.nodes), fe = fx(level.start?.edges);
  const sc = { cells: build.nodes.filter((n) => !fn.has(n.id)).length, edges: build.edges.filter((e) => !fe.has(e.id)).length };
  // as runLevel: on levels that offer channels, every channel fitted to any cell counts
  if (level.palette?.channels?.length) sc.channels = build.nodes.reduce((k, n) => k + (n.channels?.length || 0), 0);
  return sc;
}
