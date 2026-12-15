// Notebook -> Anki flashcards as tab-separated text. See DESIGN.md §5.
//
// makeCards(chapters, notebook, { exclude, includeTold }) -> [{ id, q, a, tags }]
// toTSV(cards) -> 'question\tanswer\ttags\n...'
// Only statements the player completed (notebook[id] true) are included, minus
// any id in `exclude`. A level's experiment (DESIGN.md §5) counts as one more
// entry: once observed (notebook[experiment.id] true) its card is exported too.
// A statement with `told: true` (a fact the reveal told, which the player did
// not see happen) is left out unless includeTold is set.
// Tag: Biology::Neuro::FireTogether::Ch<N>.

export const TAG_ROOT = 'Biology::Neuro::FireTogether';

/** Statement text with blanks filled: '{0}' -> answer. mark wraps each answer. */
export function fillStatement(stmt, mark = (x) => x) {
  return String(stmt.text).replace(/\{(\d+)\}/g, (_, i) => mark(stmt.blanks?.[+i]?.answer ?? '___'));
}

export function cardFor(stmt) {
  if (stmt.card?.q && stmt.card?.a) return { q: stmt.card.q, a: stmt.card.a };
  // Fallback: a cloze-style question from the statement itself.
  return {
    q: String(stmt.text).replace(/\{(\d+)\}/g, '___'),
    a: (stmt.blanks || []).map((b) => b.answer).join('; '),
  };
}

/** The card for an experiment: its own card, else question -> right option. */
export function experimentCard(exp) {
  if (exp.card?.q && exp.card?.a) return { q: exp.card.q, a: exp.card.a };
  return { q: String(exp.question ?? ''), a: String(exp.options?.[exp.answer] ?? '') };
}

/** Notebook entries of a level, in order: its statements, then its experiment. */
export function entriesOf(lv) {
  const out = (lv.notebook || []).map((st) => ({ kind: 'statement', id: st.id, st, told: !!st.told, ...cardFor(st) }));
  if (lv.experiment?.id) out.push({ kind: 'experiment', id: lv.experiment.id, exp: lv.experiment, ...experimentCard(lv.experiment) });
  return out;
}

export function makeCards(chapters, notebook = {}, { exclude = [], includeTold = false } = {}) {
  const skip = new Set(exclude);
  const out = [];
  for (const ch of chapters || []) {
    const n = ch.chapter?.n;
    for (const lv of ch.levels || []) {
      for (const e of entriesOf(lv)) {
        if (!notebook[e.id] || skip.has(e.id) || (e.told && !includeTold)) continue;
        out.push({ id: e.id, q: e.q, a: e.a, tags: `${TAG_ROOT}::Ch${n}` });
      }
    }
  }
  return out;
}

// One field: no tabs or line breaks; a field with a double quote is quoted
// (internal quotes doubled), so a leading " cannot open a field that runs on.
const cell = (x) => {
  const t = String(x ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  return t.includes('"') ? `"${t.replace(/"/g, '""')}"` : t;
};

// Anki (2.1.54+) reads these header lines, so the file imports with no setup.
export const ANKI_HEADER = '#separator:tab\n#html:false\n#tags column:3\n';

export function toTSV(cards, { header = true } = {}) {
  const body = cards.map((c) => [c.q, c.a, c.tags].map(cell).join('\t')).join('\n') + (cards.length ? '\n' : '');
  return (header ? ANKI_HEADER : '') + body;
}
