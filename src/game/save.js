// The save file: one JSON object in localStorage. See docs/INTERFACES.md §7.
//
//   localStorage['firetogether.v1'] = {
//     version: 1,
//     levels: { [id]: { solved, best: {cells, edges, energy, channels?} | null, build, attempts: [] } },
//     notebook: { [stmtId | experimentId]: true },
//     settings: {}
//   }
//
// attempts[i] = { n, pass, text, score: {cells, edges, energy} | null, at }.
// Loading is tolerant: anything missing or malformed is replaced by a default,
// never thrown. Pure functions over a plain object; the storage is injectable
// so this runs in Node tests.

export const KEY = 'firetogether.v1';
export const VERSION = 1;
const MAX_ATTEMPTS = 200;

export const emptySave = () => ({ version: VERSION, levels: {}, notebook: {}, settings: {} });
const emptyLevel = () => ({ solved: false, best: null, build: null, attempts: [] });

const isObj = (x) => x != null && typeof x === 'object' && !Array.isArray(x);
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);

function cleanScore(sc) {
  if (!isObj(sc)) return null;
  const out = { cells: num(sc.cells), edges: num(sc.edges), energy: num(sc.energy) };
  if (num(sc.channels) != null) out.channels = num(sc.channels);   // only on levels that offer channels
  return out.cells == null && out.edges == null && out.energy == null ? null : out;
}

function cleanBuild(b) {
  if (!isObj(b) || !Array.isArray(b.nodes)) return null;
  return { ...b, nodes: b.nodes.filter(isObj), edges: Array.isArray(b.edges) ? b.edges.filter(isObj) : [] };
}

function cleanLevel(rec) {
  if (!isObj(rec)) return emptyLevel();
  return {
    ...rec,
    solved: rec.solved === true,
    best: cleanScore(rec.best),
    build: cleanBuild(rec.build),
    attempts: Array.isArray(rec.attempts)
      ? rec.attempts.filter(isObj).map((a, i) => ({ n: num(a.n) ?? i + 1, pass: a.pass === true, text: String(a.text ?? ''), score: cleanScore(a.score), at: num(a.at) }))
      : [],
  };
}

/** Bring any parsed value (or garbage) to the current shape. */
export function normalise(raw) {
  if (!isObj(raw)) return emptySave();
  const out = emptySave();
  for (const [k, v] of Object.entries(raw)) if (!(k in out)) out[k] = v; // keep unknown fields
  if (isObj(raw.levels)) for (const [id, rec] of Object.entries(raw.levels)) out.levels[id] = cleanLevel(rec);
  if (isObj(raw.notebook)) for (const [id, v] of Object.entries(raw.notebook)) if (v) out.notebook[id] = true;
  if (isObj(raw.settings)) out.settings = { ...raw.settings };
  out.version = VERSION;
  return out;
}

const store = (s) => s ?? (typeof localStorage !== 'undefined' ? localStorage : null);

export function loadSave(storage) {
  const st = store(storage);
  if (!st) return emptySave();
  try { return normalise(JSON.parse(st.getItem(KEY) ?? 'null')); } catch { return emptySave(); }
}

export function writeSave(save, storage) {
  const st = store(storage);
  if (!st) return false;
  try { st.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; }
}

export function wipeSave(storage) { const st = store(storage); try { st?.removeItem(KEY); } catch {} }

/** The record for a level, created if missing. */
export function levelRec(save, id) {
  if (!isObj(save.levels[id])) save.levels[id] = emptyLevel();
  return save.levels[id];
}

export function storeBuild(save, id, build) { levelRec(save, id).build = cleanBuild(JSON.parse(JSON.stringify(build))); }

/**
 * Log a run. `out` is runLevel's output. Returns the attempt.
 * text: the validate error, the first failing test's fail.text, or 'passed'.
 */
export function recordAttempt(save, id, out) {
  const rec = levelRec(save, id);
  const firstFail = (out.tests || []).find((t) => !t.pass);
  const text = out.errors?.length ? out.errors[0].text
    : out.pass ? 'passed'
    : firstFail?.fail?.text || `${firstFail?.name ?? 'a test'} failed`;
  const att = { n: (rec.attempts.at(-1)?.n ?? 0) + 1, pass: !!out.pass, text, score: cleanScore(out.score), at: Date.now() };
  rec.attempts.push(att);
  if (rec.attempts.length > MAX_ATTEMPTS) rec.attempts.splice(0, rec.attempts.length - MAX_ATTEMPTS);
  if (out.pass) {
    rec.solved = true;
    rec.best = bestOf(rec.best, att.score);
  }
  return att;
}

/** Field-wise minimum of two scores (each field is "lower is better"). */
export function bestOf(a, b) {
  if (!a) return b ? { ...b } : null;
  if (!b) return { ...a };
  const m = (x, y) => (x == null ? y : y == null ? x : Math.min(x, y));
  const out = { cells: m(a.cells, b.cells), edges: m(a.edges, b.edges), energy: m(a.energy, b.energy) };
  const ch = m(a.channels, b.channels);
  if (ch != null) out.channels = ch;
  return out;
}

export function completeStatement(save, stmtId) { save.notebook[stmtId] = true; }
/** An experiment observed: it joins the notebook either way; the prediction is kept on the level. */
export function recordExperiment(save, levelId, expId, { picked = null, right = false } = {}) {
  save.notebook[expId] = true;
  levelRec(save, levelId).experiment = { id: expId, picked: num(picked), right: right === true };
}
export const isSolved = (save, id) => save.levels[id]?.solved === true;
