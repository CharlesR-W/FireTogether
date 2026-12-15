// Title / map screen: premise, chapters as rows of level chips, house rules so far, notebook link.
import { h, fill } from './dom.js';
import { levelStatus, revealedChapters } from './progress.js';

const PREMISE = 'Brain regions send you jobs: make these cells keep time, make that cell ignore its input, hold a memory for a few seconds. Each job says what the circuit must do, never how. You build it from real parts under the rules evolution had to follow, run it on the scope, and find out how the brain itself does it.';

export function mountMap(root, app) {
  const { chapters } = app.state.src;
  const status = levelStatus(chapters, app.state.save, app.state.unlockAll);
  const nbCount = Object.keys(app.state.save.notebook).length;
  const rows = chapters.map((c) => {
    const lv = c.levels || [];
    const solved = lv.filter((l) => status[l.id] === 'solved').length;
    return h('section', { class: 'chapter' },
      h('div', { class: 'ch-head' }, h('span', { class: 'ch-n mono' }, c.chapter.n), h('div', null,
        h('div', { class: 'ch-title' }, c.chapter.title || `Chapter ${c.chapter.n}`),
        h('div', { class: 'ch-intro' }, c.chapter.intro || ''))),
      h('div', { class: 'chips' }, lv.length ? lv.map((l) => {
        const st = status[l.id];
        const chip = h('button', { class: `chip-level ${st}`, type: 'button', disabled: st === 'locked', 'data-level': l.id, title: st === 'locked' ? 'Locked' : l.title },
          h('span', { class: 'id mono' }, l.id), h('span', { class: 't' }, st === 'locked' ? '' : l.title), st === 'solved' ? h('span', { class: 'tick' }, '✓') : null);
        chip.addEventListener('click', () => app.openLevel(l.id));
        return chip;
      }) : h('span', { class: 'dim', style: { fontSize: '12px' } }, 'In preparation.')),
      h('div', { class: 'ch-count mono dim' }, lv.length ? `${solved}/${lv.length}` : ''));
  });
  const rules = revealedChapters(chapters, status).filter((c) => c.chapter.rule);
  const nb = h('button', { class: 'btn', type: 'button' }, `Notebook · ${nbCount} statement${nbCount === 1 ? '' : 's'}`);
  nb.addEventListener('click', () => app.show('notebook'));
  fill(root, h('main', { class: 'map scroll' },
    h('div', { class: 'map-inner' },
      h('header', { class: 'title-block' },
        h('h1', null, 'Fire Together'),
        h('p', { class: 'premise' }, PREMISE),
        h('div', { class: 'title-actions' }, nb)),
      h('div', { class: 'map-grid' },
        h('div', { class: 'chapters' }, ...rows),
        h('aside', { class: 'panel house' }, h('h3', null, 'House rules so far'),
          rules.length ? h('ol', null, ...rules.map((c) => h('li', null, h('span', { class: 'mono dim' }, c.chapter.n), ' ', c.chapter.rule)))
            : h('p', { class: 'dim' }, 'You will meet them one chapter at a time.'))))));
}
