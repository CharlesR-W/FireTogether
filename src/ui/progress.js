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
