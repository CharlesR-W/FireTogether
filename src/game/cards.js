// Notebook -> Anki flashcards as tab-separated text. See DESIGN.md §5.
//
// makeCards(chapters, notebook, { exclude }) -> [{ id, q, a, tags }]
// toTSV(cards) -> 'question\tanswer\ttags\n...'
// Only statements the player completed (notebook[id] true) are included, minus
// any id in `exclude`. Tag: Biology::Neuro::FireTogether::Ch<N>.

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

export function makeCards(chapters, notebook = {}, { exclude = [] } = {}) {
  const skip = new Set(exclude);
  const out = [];
  for (const ch of chapters || []) {
    const n = ch.chapter?.n;
    for (const lv of ch.levels || []) {
      for (const st of lv.notebook || []) {
        if (!notebook[st.id] || skip.has(st.id)) continue;
        out.push({ id: st.id, ...cardFor(st), tags: `${TAG_ROOT}::Ch${n}` });
      }
    }
  }
  return out;
}

const cell = (x) => String(x ?? '').replace(/[\t\r\n]+/g, ' ').trim();

// Anki (2.1.54+) reads these header lines, so the file imports with no setup.
export const ANKI_HEADER = '#separator:tab\n#html:false\n#tags column:3\n';

export function toTSV(cards, { header = true } = {}) {
  const body = cards.map((c) => [c.q, c.a, c.tags].map(cell).join('\t')).join('\n') + (cards.length ? '\n' : '');
  return (header ? ANKI_HEADER : '') + body;
}
