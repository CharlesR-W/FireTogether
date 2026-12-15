// Which levels are open. A level opens when the one before it is solved; the
// first level of a chapter opens when half of the previous chapter is solved.
// Chapters with no levels are skipped over. ?unlock opens everything.

export function levelStatus(chapters, save, unlockAll = false) {
  const st = {};
  const solved = (id) => save.levels[id]?.solved === true;
  let prev = null; // previous chapter that has levels
  for (const ch of chapters) {
    const lv = ch.levels || [];
    if (!lv.length) continue;
    const prevHalf = !prev || prev.filter((l) => solved(l.id)).length * 2 >= prev.length;
    lv.forEach((l, i) => {
      const open = unlockAll || (i === 0 ? prevHalf : solved(lv[i - 1].id));
      st[l.id] = solved(l.id) ? 'solved' : open ? 'open' : 'locked';
    });
    prev = lv;
  }
  return st;
}

/** Chapters whose house rule the player has met (any level of it open). */
export function revealedChapters(chapters, status) {
  return chapters.filter((c) => (c.levels || []).some((l) => status[l.id] !== 'locked' && status[l.id]));
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** Why a level is locked, in words, from the rule above: a chapter's first job
 *  opens when half the previous chapter is solved; any other job opens when the
 *  one before it is solved. With `id`, the reason for that level (null if it is
 *  open); without, the reason for the next locked thing. `chapters` are
 *  { chapter, levels } as in src/levels/index.js. */
export function lockReason(chapters, status, id = null) {
  const withLevels = chapters.filter((c) => (c.levels || []).length);
  const title = (c) => c.chapter?.title || `chapter ${c.chapter?.n}`;
  const half = (i) => {
    const prev = withLevels[i - 1].levels;
    const need = Math.ceil(prev.length / 2) - prev.filter((l) => status[l.id] === 'solved').length;
    return `Solve ${WORDS[need] ?? need} more job${need === 1 ? '' : 's'} in ${title(withLevels[i - 1])} to open ${title(withLevels[i])}.`;
  };
  const after = (lv, k) => `Solve ${lv[k - 1].id} ${lv[k - 1].title} to open ${lv[k].id} ${lv[k].title}.`;
  if (id != null) {
    if (status[id] !== 'locked') return null;
    for (let i = 0; i < withLevels.length; i++) {
      const k = withLevels[i].levels.findIndex((l) => l.id === id);
      if (k > 0) return after(withLevels[i].levels, k);
      if (k === 0) return i > 0 ? half(i) : null;
    }
    return null;
  }
  for (let i = 1; i < withLevels.length; i++) if (status[withLevels[i].levels[0].id] === 'locked') return half(i);
  for (const c of withLevels) {
    const k = c.levels.findIndex((l) => status[l.id] === 'locked');
    if (k > 0) return after(c.levels, k);
  }
  return null;
}

/** The level after this one, if any. */
export function nextLevel(levels, id) {
  const i = levels.findIndex((l) => l.id === id);
  return i >= 0 ? levels[i + 1] || null : null;
}

/** A chapter's house rule as shown to the player: addressed to "you". Rule text
 *  written about "the player" is turned round here, so it reads right whatever
 *  the level file says. */
export function ruleText(chapter) {
  return String(chapter?.rule ?? '')
    .replace(/\b([Tt])he player chooses\b/g, (_, t) => (t === 'T' ? 'You choose' : 'you choose'))
    .replace(/\b([Tt])he player(?:'|’)s\b/g, (_, t) => (t === 'T' ? 'Your' : 'your'))
    .replace(/\b([Tt])he player\b/g, (_, t) => (t === 'T' ? 'You' : 'you'));
}
