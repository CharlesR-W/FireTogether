// Notebook screen: two views, Statements (completed statements and observed
// experiments, by chapter) and Parts (the encyclopaedia of parts met), a chapter
// filter, a list that scrolls inside, and a sticky flashcard export (a tick
// list chooses what goes in).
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

let view = 'statements', chapterPick = 'all'; // remembered for the session

export function mountNotebook(root, app) {
  const { chapters, parts } = app.state.src;
  const nb = app.state.save.notebook;
  const ex0 = app.state.save.settings.exportExclude;
  const excluded = new Set(Array.isArray(ex0) ? ex0.filter((x) => typeof x === 'string') : []);
  // statements marked `told` (the reveal said so; the player did not see it) stay out of the export unless asked for
  let withTold = app.state.save.settings.exportTold === true;
  const toldBoxes = [];
  const status = levelStatus(chapters, app.state.save, app.state.unlockAll);
  const shown = chapters.filter((c) => (c.levels || []).length);
  const chName = (c) => `${String(c.chapter.n).padStart(2, '0')} · ${c.chapter.title || `Chapter ${c.chapter.n}`}`;

  // statements, grouped by chapter; each a tick box for the export
  const doneOf = (c) => (c.levels || []).flatMap((l) => entriesOf(l).filter((e) => nb[e.id]).map((e) => ({ e, l })));
  let anyTold = false;
  const stmtGroups = new Map();
  for (const c of shown) {
    const done = doneOf(c);
    if (!done.length) continue;
    const rows = done.map(({ e, l }) => {
      const box = h('input', { type: 'checkbox', checked: !excluded.has(e.id), title: 'Include in flashcard export' });
      if (e.told) { anyTold = true; toldBoxes.push(box); }
      box.addEventListener('change', () => {
        box.checked ? excluded.delete(e.id) : excluded.add(e.id);
        app.state.save.settings.exportExclude = [...excluded]; app.persist(); count();
      });
      return h('label', { class: `nb-st${e.kind === 'experiment' ? ' exp' : ''}` }, box,
        h('span', { class: 'nb-text' }, e.kind === 'experiment' ? experimentEntry(e.exp, app.state.save.levels[l.id]?.experiment) : filledStatement(e.st),
          e.told ? h('span', { class: 'told', title: 'The debrief told you this; you did not see it happen in your circuit.' }, ' told') : null),
        h('span', { class: 'from mono' }, l.id));
    });
    stmtGroups.set(c, h('section', { class: 'nb-group' }, h('h3', { class: 'nb-ch' }, chName(c), h('span', { class: 'mono muted' }, String(rows.length))), ...rows));
  }
  const nStmts = shown.reduce((k, c) => k + doneOf(c).length, 0);

  // parts the player has met, by kind; filtered by the chapter where they appear
  const seenAll = seenParts(chapters, status, parts);
  const partsIn = (c) => (c ? new Set(seenParts([c], status, parts)) : null);

  const list = h('div', { class: 'nb-list scroll', tabindex: '0' });
  const tabs = h('div', { class: 'nb-tabs', role: 'tablist', 'aria-label': 'Notebook view' });
  const chips = h('div', { class: 'nb-filter', role: 'group', 'aria-label': 'Chapter' });

  function draw() {
    list.dataset.view = view;
    fill(tabs, ...[['statements', 'Statements', nStmts], ['parts', 'Parts', seenAll.length]].map(([k, label, n]) => {
      const b = h('button', { class: `nb-tab${view === k ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(view === k), 'data-view': k },
        label, h('span', { class: 'mono count' }, String(n)));
      b.addEventListener('click', () => { view = k; draw(); });
      return b;
    }));
    fill(chips, ...[['all', 'All', 'All chapters'], ...shown.map((c) => [String(c.chapter.n), String(c.chapter.n), chName(c)])].map(([k, label, title]) => {
      const b = h('button', { class: `nb-chip${chapterPick === k ? ' on' : ''}`, type: 'button', title, 'aria-pressed': String(chapterPick === k), 'data-chapter': k }, label);
      b.addEventListener('click', () => { chapterPick = k; draw(); });
      return b;
    }));
    const pickC = chapterPick === 'all' ? null : shown.find((c) => String(c.chapter.n) === chapterPick);
    if (view === 'statements') {
      const groups = pickC ? [stmtGroups.get(pickC)].filter(Boolean) : [...stmtGroups.values()];
      fill(list, groups.length ? groups
        : h('p', { class: 'nb-empty muted' }, pickC ? `Nothing yet from ${pickC.chapter.title || `chapter ${pickC.chapter.n}`}. Solve one of its jobs and complete its debrief.`
          : 'Nothing yet. Solve a job and complete its debrief; the statements and experiments land here.'));
    } else {
      const only = partsIn(pickC);
      const seen = only ? seenAll.filter((id) => only.has(id)) : seenAll;
      const groups = KIND_ORDER.map(([kind, title]) => [title, seen.filter((id) => parts[id].kind === kind)]).filter(([, ids]) => ids.length)
        .map(([title, ids]) => h('section', { class: 'nb-group' }, h('h3', { class: 'nb-ch' }, title, h('span', { class: 'mono muted' }, String(ids.length))),
          h('div', { class: 'enc-grid' }, ...ids.map((id) => partCard(parts, id)))));
      fill(list, groups.length ? groups : h('p', { class: 'nb-empty muted' }, pickC ? 'No parts met in this chapter yet.' : 'No parts met yet.'));
    }
    list.scrollTop = 0;
  }

  const info = h('span', { class: 'nb-info muted' });
  const exp = h('button', { class: 'btn go', type: 'button' }, 'Export flashcards');
  const cards = () => makeCards(chapters, nb, { exclude: [...excluded], includeTold: withTold });
  const count = () => {
    const n = cards().length; info.textContent = `${n} card${n === 1 ? '' : 's'} · tab-separated, for Anki`; exp.disabled = !n;
    for (const b of toldBoxes) { b.disabled = !withTold; b.title = withTold ? 'Include in flashcard export' : 'Told facts are left out; tick “include told” to export them'; }
  };
  const toldBox = h('input', { type: 'checkbox', checked: withTold });
  toldBox.addEventListener('change', () => { withTold = toldBox.checked; app.state.save.settings.exportTold = withTold; app.persist(); count(); });
  const toldOpt = anyTold ? h('label', { class: 'nb-told', title: 'Facts the debrief told you, which you did not see happen. Left out of the cards unless ticked.' }, toldBox, 'Include told') : null;
  exp.addEventListener('click', () => {
    const blob = new Blob([toTSV(cards())], { type: 'text/tab-separated-values' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'fire-together-cards.tsv' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  count();
  draw();

  fill(root, h('main', { class: 'notebook' },
    h('header', { class: 'nb-head' }, h('h1', null, 'Notebook'), tabs, chips),
    list,
    h('footer', { class: 'nb-foot' }, info, h('span', { class: 'spacer' }), toldOpt, exp)));
}
