// Where the game's data and runner come from: the real modules when they are
// usable, the development mock otherwise (or always, with ?mock).
//   const src = await loadSource();
//   ?dev (real modules) also lists the development smoke-test levels.
//   src.parts, src.chapters, src.levels, src.levelById, src.runLevel, src.runTest, src.m, src.validate, src.mock
import * as mock from './dev-mock.js';

async function tryImport(path) {
  try { return await import(path); } catch (e) { console.info(`[source] ${path} not usable: ${e.message}`); return null; }
}

export async function loadSource({ forceMock = false, dev = false } = {}) {
  const [partsMod, levelsMod, runMod, valMod] = forceMock ? [] : await Promise.all([
    tryImport('../engine/parts/index.js'), tryImport('../levels/index.js'),
    tryImport('../game/run.js'), tryImport('../game/validate.js'),
  ]);
  const realParts = partsMod?.parts || {};
  const realChapters = (levelsMod?.chapters || []).filter((c) => c && c.chapter);
  const realLevels = realChapters.flatMap((c) => c.levels || []);
  const realRun = typeof runMod?.runLevel === 'function' ? runMod.runLevel : null;
  const useMock = forceMock || !realLevels.length || !realRun || !Object.keys(realParts).length;

  // Real parts win; mock parts only fill gaps while developing.
  const parts = useMock ? { ...mock.mockParts, ...realParts } : realParts;
  for (const [id, p] of Object.entries(parts)) if (!p.id) p.id = id;
  // ?dev adds the smoke-test levels that run on the real engine (R-1, R-2)
  const devChapter = { chapter: { ...mock.mockChapters[0].chapter, n: 0, title: 'Development' }, levels: mock.mockChapters[0].levels.filter((l) => l.realEngine) };
  const chapters = useMock ? [...realChapters.filter((c) => c.levels?.length), ...mock.mockChapters] : dev ? [devChapter, ...realChapters] : realChapters;
  const levels = chapters.flatMap((c) => (c.levels || []).map((l) => Object.assign(l, { chapterN: c.chapter.n })));
  const isMockLevel = (l) => !l.realEngine && mock.mockChapters.some((c) => c.levels.includes(l));
  const runLevel = (level, build) => (!realRun || isMockLevel(level) ? mock.mockRunLevel(level, build, parts) : realRun(level, build));
  const realTest = typeof runMod?.runTest === 'function' ? runMod.runTest : null;
  const runTest = (level, test, build) => (!realTest || isMockLevel(level) ? mock.mockRunTest(level, test, build, parts) : realTest(level, test, build));
  const realVal = typeof valMod?.validate === 'function' ? valMod.validate : null;
  const validate = (level, build) => {
    const v = !realVal || isMockLevel(level) ? mock.mockValidate(level, build, parts) : realVal(level, build);
    return Array.isArray(v) ? v : v?.errors || [];
  };
  return { parts, chapters, levels, levelById: (id) => levels.find((l) => l.id === id), runLevel, runTest, m: runMod?.m || {}, validate, mock: useMock };
}
