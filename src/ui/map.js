// The map: six chapters on the left with a progress line, one chapter's jobs on
// the right. The current job carries the only filled action (Begin on a fresh
// save, Continue otherwise); solved jobs reopen; locked jobs show their titles.
// The reason for the next lock comes from the unlock rule in progress.js.
import { h, s, fill, holdFocus } from './dom.js';
import { levelStatus, revealedChapters, ruleText, lockReason } from './progress.js';

/** Small stroke icons, drawn on currentColor. */
const ICONS = {
  check: 'M4 12l5 5L20 6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  book: 'M6 3H20V21H6Q3 21 3 18V6Q3 3 6 3ZM3 18Q3 15 6 15H20M8 8h7',
  notebook: 'M12 6Q8 3 2 5V20Q8 18 12 21Q16 18 22 20V5Q16 3 12 6V21',
};
export const icon = (name) => s('svg', { class: 'ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

/** A small raster: scattered spikes that fall into step, left to right. Decoration, seeded. */
function heroRaster(W = 300, H = 136, rows = 9) {
  let x = 8;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const svg = s('svg', { class: 'plate', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  for (let i = 0; i < rows; i++) {
    const y = i * 15 + 3, inh = i >= rows - 2;
    let d = '';
    for (let t = 3 + rnd() * 15; t < W * 0.53; t += 10 + rnd() * 20) d += `M${t.toFixed(1)} ${y}v10`;
    for (let j = 0; j < 5; j++) {
      if (rnd() > 0.87 && j < 4) continue;
      d += `M${(W * 0.567 + 28 * j + (inh ? 5 : 0) + rnd() * (4 - j) * 2).toFixed(1)} ${y}v10`;
    }
    svg.append(s('path', { d, stroke: `var(--${inh ? 'inh' : 'exc'})`, 'stroke-width': 2, 'stroke-linecap': 'round' }));
  }
  return svg;
}

const PREMISE = 'Brain regions send you jobs: keep time, ignore an input, hold a memory for a few seconds. Each job says what the circuit must do, never how. You build it from real parts under the rules evolution had to follow, run it, and then find out how the brain does it.';

export { lockReason }; // moved to progress.js

let picked = null; // chapter number the player chose this session

export function mountMap(root, app) {
  const { chapters } = app.state.src;
  const save = app.state.save;
  const status = levelStatus(chapters, save, app.state.unlockAll);
  const shown = chapters.filter((c) => (c.levels || []).length && (c.chapter.n > 0 || chapters.length === 1));
  const all = shown.flatMap((c) => c.levels);
  const nSolved = all.filter((l) => status[l.id] === 'solved').length;
  const allDone = all.length > 0 && nSolved === all.length;
  const fresh = !Object.values(save.levels || {}).some((r) => r && (r.solved || r.build || r.attempts?.length));
  const current = all.find((l) => status[l.id] === 'open') || null;
  const chapterOf = (id) => shown.find((c) => c.levels.some((l) => l.id === id));
  const chOpen = (c) => c.levels.some((l) => status[l.id] !== 'locked');
  if (picked != null && !shown.some((c) => c.chapter.n === picked && chOpen(c))) picked = null;
  let view = shown.find((c) => c.chapter.n === picked) || (current ? chapterOf(current.id) : allDone ? shown[shown.length - 1] : shown[0]);

  // left: title, progress line, chapters, the next lock or the way on
  const progress = h('div', { class: 'progress', 'aria-hidden': 'true' }, ...all.map((l) => h('i', { class: status[l.id] === 'solved' ? 'filled' : '' })));
  const nav = h('nav', { class: 'chapter-list', 'aria-label': 'Chapters' });
  const jobs = h('div', { class: 'jobs', role: 'list' });
  const intro = h('div', { class: 'intro' });
  const rulesBtn = h('button', { class: 'btn quiet', type: 'button' }, icon('book'), 'House rules');
  rulesBtn.addEventListener('click', () => openRules(chapters, status, rulesBtn));

  let foot;
  if (allDone) {
    const nb = h('button', { class: 'btn go', type: 'button' }, icon('notebook'), 'Notebook');
    nb.addEventListener('click', () => app.show('notebook'));
    const again = h('button', { class: 'btn', type: 'button' }, 'Revisit');
    again.addEventListener('click', () => { picked = shown[0].chapter.n; view = shown[0]; draw(); jobs.querySelector('.row button, button.row')?.focus(); });
    foot = h('div', { class: 'map-foot done' }, h('p', null, `All ${all.length} jobs solved. Read what you found in your notebook, or revisit any job.`), h('div', { class: 'map-foot-acts' }, nb, again));
  } else {
    const why = lockReason(shown, status);
    foot = why ? h('div', { class: 'map-foot' }, icon('lock'), h('span', null, why)) : null;
  }

  function draw() {
    fill(nav, ...shown.map((c) => {
      const lv = c.levels, n = lv.filter((l) => status[l.id] === 'solved').length;
      const open = chOpen(c), done = n === lv.length;
      const b = h('button', { class: `chapter-pick${c === view ? ' pick' : ''}${done ? ' done' : ''}`, type: 'button', disabled: !open, 'aria-pressed': String(c === view), 'data-chapter': c.chapter.n },
        h('span', { class: 'mono' }, String(c.chapter.n).padStart(2, '0')), h('span', { class: 'name' }, c.chapter.title || `Chapter ${c.chapter.n}`),
        !open ? icon('lock') : done ? icon('check') : h('span', { class: 'count mono' }, `${n}/${lv.length}`));
      if (!open) b.title = 'Locked';
      b.addEventListener('click', () => { picked = c.chapter.n; view = c; draw(); });
      return b;
    }));

    const k = shown.indexOf(view) + 1;
    const premise = fresh && view === shown[0];
    fill(intro,
      h('div', { class: 'intro-text' },
        h('div', { class: 'kicker' }, premise ? `Chapter ${k} of ${shown.length} · ${view.chapter.title}` : `Chapter ${k} of ${shown.length}`),
        h('h1', null, premise ? 'Build circuits from real neurons' : view.chapter.title || `Chapter ${view.chapter.n}`),
        h('p', null, premise ? PREMISE : view.chapter.intro || '')),
      heroRaster());

    // the first locked job of this chapter says what opens it
    const firstLocked = view.levels.findIndex((l) => status[l.id] === 'locked');
    fill(jobs, ...view.levels.map((l, i) => {
      const st = status[l.id];
      const id = h('span', { class: 'mono' }, l.id), title = h('span', { class: 'title' }, l.title);
      if (st === 'locked') {
        const after = i === firstLocked && i > 0 ? h('span', { class: 'after' }, `after ${view.levels[i - 1].id}`) : null;
        return h('div', { class: 'row locked', role: 'listitem', 'data-level': l.id }, id, title, h('span', { class: 'state' }, after, icon('lock')));
      }
      if (l === current) {
        const go = h('button', { class: 'btn go', type: 'button', 'data-act': 'begin', 'data-level': l.id }, fresh ? 'Begin' : 'Continue', icon('arrow'));
        go.addEventListener('click', () => app.openLevel(l.id));
        const row = h('div', { class: 'row pick', role: 'listitem' }, id, title, go);
        row.addEventListener('click', (e) => { if (e.target === row || e.target === title || e.target === id) app.openLevel(l.id); });
        return row;
      }
      const row = h('button', { class: `row ${st}`, type: 'button', role: 'listitem', 'data-level': l.id }, id, title,
        st === 'solved' ? h('span', { class: 'state ok' }, icon('check'), 'Solved') : h('span', { class: 'state' }, 'Open'));
      row.addEventListener('click', () => app.openLevel(l.id));
      return row;
    }));
  }
  draw();

  fill(root, h('main', { class: 'map' },
    h('aside', { class: 'map-side' },
      h('h1', null, 'Circuit map'),
      progress,
      h('div', { class: 'solved-row' }, h('p', { class: 'solved-count' }, h('b', null, nSolved), ` of ${all.length} jobs solved`), rulesBtn),
      nav,
      foot ? h('div', { class: 'map-side-end' }, foot) : null),
    h('section', { class: 'map-main' }, intro, jobs)));
}

/** House rules: in full, only those of chapters the player has reached. */
function openRules(chapters, status, from) {
  const rules = revealedChapters(chapters, status).filter((c) => c.chapter.rule);
  const shut = h('button', { class: 'btn', type: 'button' }, 'Close');
  const box = h('div', { class: 'modal sheet rules-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'House rules' },
    h('header', { class: 'sheet-head' }, h('div', { class: 'kicker' }, 'House rules so far'), h('h2', null, 'The rules evolution had to follow')),
    h('div', { class: 'sheet-body' },
      rules.length ? h('ol', { class: 'rules' }, ...rules.map((c) => h('li', null, h('span', { class: 'mono' }, String(c.chapter.n).padStart(2, '0')),
        h('div', null, h('b', null, c.chapter.title || `Chapter ${c.chapter.n}`), h('p', null, ruleText(c.chapter))))))
        : h('p', { class: 'muted' }, 'You will meet them one chapter at a time.'),
      rules.length < chapters.filter((c) => c.chapter.rule).length ? h('p', { class: 'muted small' }, 'More rules come with later chapters.') : null),
    h('footer', { class: 'sheet-actions' }, shut));
  const back = h('div', { class: 'modal-back' }, box);
  const release = holdFocus(back);
  const close = () => { document.removeEventListener('keydown', onKey); back.remove(); release(); from?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  shut.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  shut.focus();
}
