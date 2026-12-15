// Title / map screen: premise, chapters as rows of level chips, house rules so far, notebook link.
import { h, s, fill } from './dom.js';
import { levelStatus, revealedChapters, ruleText } from './progress.js';
import { openHelp } from './help.js';
import { entriesOf } from '../game/cards.js';

/** A small raster: scattered spikes that fall into step, left to right. Decoration, seeded. */
function heroRaster(W = 420, H = 118, rows = 9) {
  let x = 12345;
  const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
  const svg = s('svg', { class: 'hero', viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
  const rowH = H / rows;
  for (let r = 0; r < rows; r++) {
    const inh = r >= rows - 2;
    let d = '';
    for (let t = 4 + rnd() * 14; t < W - 4; t += 11 + rnd() * 16) {
      const k = t / W;               // how far into the sweep: 0 noisy, 1 locked
      const beat = 34, phase = inh ? 4 : 0;
      const locked = Math.round((t - phase) / beat) * beat + phase + (rnd() - 0.5) * 4;
      const tt = k < 0.35 ? t : k < 0.6 ? (rnd() < (k - 0.35) * 4 ? locked : t) : locked;
      if (k > 0.55 && rnd() < 0.25) continue;
      d += `M${tt.toFixed(1)},${(r * rowH + 2).toFixed(1)}v${(rowH - 4).toFixed(1)}`;
    }
    svg.append(s('path', { d, stroke: inh ? '#5aa9ff' : '#ff9a3c', 'stroke-width': 1.6, 'stroke-opacity': inh ? 0.8 : 0.9 }));
  }
  return svg;
}

const PREMISE = 'Brain regions send you jobs: make these cells keep time, make that cell ignore its input, hold a memory for a few seconds. Each job says what the circuit must do, never how. You build it from real parts under the rules evolution had to follow, run it on the scope, and find out how the brain itself does it.';

export function mountMap(root, app) {
  const { chapters } = app.state.src;
  const status = levelStatus(chapters, app.state.save, app.state.unlockAll);
  const known = new Set(chapters.flatMap((c) => (c.levels || []).flatMap((l) => entriesOf(l).map((e) => e.id))));
  const nbCount = Object.keys(app.state.save.notebook).filter((id) => known.has(id)).length;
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
  const nb = h('button', { class: 'btn', type: 'button' }, `Notebook · ${nbCount} entr${nbCount === 1 ? 'y' : 'ies'}`);
  nb.addEventListener('click', () => app.show('notebook'));
  // Begin / Continue: the first open, unsolved level
  const all = chapters.flatMap((c) => (c.chapter.n > 0 || chapters.length === 1 ? c.levels || [] : []));
  const nextUp = all.find((l) => status[l.id] === 'open') || all.find((l) => status[l.id] !== 'locked');
  const anySolved = all.some((l) => status[l.id] === 'solved');
  const begin = nextUp ? h('button', { class: 'btn go big', type: 'button', 'data-act': 'begin' }, anySolved ? `Continue · ${nextUp.id} ${nextUp.title}` : 'Begin') : null;
  begin?.addEventListener('click', () => app.openLevel(nextUp.id));
  const how = h('button', { class: 'btn', type: 'button' }, 'How to play');
  how.addEventListener('click', () => openHelp());
  fill(root, h('main', { class: 'map scroll' },
    h('div', { class: 'map-inner' },
      h('header', { class: 'title-block' },
        h('div', null,
          h('h1', null, 'Fire Together'),
          h('div', { class: 'tagline' }, 'Circuits from real neurons, under the rules evolution had to follow.'),
          h('p', { class: 'premise' }, PREMISE),
          h('div', { class: 'title-actions' }, begin, how, nb)),
        heroRaster()),
      h('div', { class: 'map-grid' },
        h('div', { class: 'chapters' }, ...rows),
        h('aside', { class: 'panel house' }, h('h3', null, 'House rules so far'),
          rules.length ? h('ol', null, ...rules.map((c) => h('li', null, h('span', { class: 'mono dim' }, c.chapter.n), ' ', ruleText(c.chapter))))
            : h('p', { class: 'dim' }, 'You will meet them one chapter at a time.'))))));
}
