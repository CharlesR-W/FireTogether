// Notebook screen: completed statements and observed experiments by chapter, the parts encyclopaedia,
// and flashcard export (a tick list chooses what goes in).
import { h, fill } from './dom.js';
import { partCard } from './partcard.js';
import { filledStatement } from './debrief.js';
import { makeCards, toTSV, entriesOf } from '../game/cards.js';
import { levelStatus } from './progress.js';

const KIND_ORDER = [['cell', 'Cells'], ['receptor', 'Receptors'], ['channel', 'Channels'], ['rule', 'Plasticity rules'], ['population', 'Populations'], ['modulator', 'Modulators'], ['drug', 'Drugs']];

/** Parts the player has met: palettes of open levels, plus unlocks of solved ones. */
export function seenParts(chapters, status, parts) {
  const ids = new Set();
  for (const c of chapters) for (const l of c.levels || []) {
    const st = status[l.id];
    if (!st || st === 'locked') continue;
    for (const [k, v] of Object.entries(l.palette || {})) if (Array.isArray(v) && k !== 'delays') v.forEach((id) => typeof id === 'string' && ids.add(id));
    for (const n of l.start?.nodes || []) ids.add(n.type);
    if (st === 'solved') (l.unlocks || []).forEach((id) => ids.add(id));
  }
  return [...ids].filter((id) => parts[id]);
}

/** An observed experiment: what was changed, what happened, and what you predicted. */
function experimentEntry(exp, rec) {
  const said = rec && rec.picked != null ? exp.options?.[rec.picked] : null;
  return h('span', null,
    h('span', { class: 'tag' }, 'experiment'), ' ',
    String(exp.question).replace(/…$/, '').trim(), ' ', h('mark', null, exp.options?.[exp.answer] ?? ''), '.',
    said != null ? h('span', { class: `said ${rec.right ? 'ok' : ''}` }, rec.right ? ' You predicted it.' : ` You predicted “${said}”.`) : null);
}

export function mountNotebook(root, app) {
  const { chapters, parts } = app.state.src;
  const nb = app.state.save.notebook;
  const ex0 = app.state.save.settings.exportExclude;
  const excluded = new Set(Array.isArray(ex0) ? ex0.filter((x) => typeof x === 'string') : []);
  // statements marked `told` (the reveal said so; the player did not see it) stay out of the export unless asked for
  let withTold = app.state.save.settings.exportTold === true;
  const toldBoxes = [];
  const status = levelStatus(chapters, app.state.save, app.state.unlockAll);

  const stmtCol = h('section', { class: 'panel nb-stmts scroll' }, h('h3', null, 'Statements'));
  let any = false, anyTold = false;
  for (const c of chapters) {
    const done = (c.levels || []).flatMap((l) => entriesOf(l).filter((e) => nb[e.id]).map((e) => ({ e, l })));
    if (!done.length) continue;
    any = true;
    stmtCol.append(h('div', { class: 'nb-ch' }, `Chapter ${c.chapter.n}${c.chapter.title ? ' · ' + c.chapter.title : ''}`));
    for (const { e, l } of done) {
      const box = h('input', { type: 'checkbox', checked: !excluded.has(e.id), title: 'Include in flashcard export' });
      if (e.told) { anyTold = true; toldBoxes.push(box); }
      box.addEventListener('change', () => {
        box.checked ? excluded.delete(e.id) : excluded.add(e.id);
        app.state.save.settings.exportExclude = [...excluded]; app.persist(); count();
      });
      stmtCol.append(h('label', { class: `nb-st${e.kind === 'experiment' ? ' exp' : ''}` }, box,
        h('span', null, e.kind === 'experiment' ? experimentEntry(e.exp, app.state.save.levels[l.id]?.experiment) : filledStatement(e.st),
          e.told ? h('span', { class: 'told', title: 'The debrief told you this; you did not see it happen in your circuit.' }, ' told') : null,
          h('span', { class: 'from mono' }, ` ${l.id}`))));
    }
  }
  if (!any) stmtCol.append(h('p', { class: 'dim' }, 'Nothing yet. Solve a level and complete its debrief; the statements and experiments land here.'));

  const enc = h('section', { class: 'panel nb-parts scroll' }, h('h3', null, 'Parts encyclopaedia'));
  const seen = seenParts(chapters, status, parts);
  for (const [kind, title] of KIND_ORDER) {
    const ids = seen.filter((id) => parts[id].kind === kind);
    if (!ids.length) continue;
    enc.append(h('div', { class: 'nb-ch' }, title), h('div', { class: 'enc-grid' }, ...ids.map((id) => partCard(parts, id))));
  }
  if (!seen.length) enc.append(h('p', { class: 'dim' }, 'No parts met yet.'));

  const info = h('span', { class: 'dim' });
  const exp = h('button', { class: 'btn go', type: 'button' }, 'Export flashcards');
  const cards = () => makeCards(chapters, nb, { exclude: [...excluded], includeTold: withTold });
  const count = () => {
    const n = cards().length; info.textContent = `${n} card${n === 1 ? '' : 's'} · tab-separated, for Anki`; exp.disabled = !n;
    for (const b of toldBoxes) { b.disabled = !withTold; b.title = withTold ? 'Include in flashcard export' : 'Told facts are left out; tick “include told” to export them'; }
  };
  const toldBox = h('input', { type: 'checkbox', checked: withTold });
  toldBox.addEventListener('change', () => { withTold = toldBox.checked; app.state.save.settings.exportTold = withTold; app.persist(); count(); });
  const toldOpt = anyTold ? h('label', { class: 'nb-told dim', title: 'Facts the debrief told you, which you did not see happen. Left out of the cards unless ticked.' }, toldBox, ' include told') : null;
  exp.addEventListener('click', () => {
    const blob = new Blob([toTSV(cards())], { type: 'text/tab-separated-values' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'fire-together-cards.tsv' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  count();

  fill(root, h('main', { class: 'notebook' },
    h('div', { class: 'nb-head' }, h('h2', null, 'Notebook'), info, toldOpt, exp),
    h('div', { class: 'nb-grid' }, stmtCol, enc)));
}
