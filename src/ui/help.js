// The "?" help card (one screen: building, the scope, the ruler) and the
// three-step pointer shown the first time a level opens.
import { h, fill, holdFocus } from './dom.js';

let shutOpen = null;
export function openHelp() {
  shutOpen?.();
  let release = () => {};
  const close = () => { document.removeEventListener('keydown', onKey); back.remove(); shutOpen = null; release(); };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); close(); } };
  const shut = h('button', { class: 'btn', type: 'button' }, 'Close');
  shut.addEventListener('click', close);
  const sec = (title, ...items) => h('section', null, h('h4', null, title), h('ul', null, ...items.map((x) => h('li', null, ...[].concat(x)))));
  const k = (x) => h('kbd', null, x);
  const box = h('div', { class: 'modal helpcard', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Help' },
    h('div', { class: 'kicker' }, 'How to play'),
    h('h2', null, 'Build it, run it, read the scope'),
    h('div', { class: 'help-grid' },
      sec('Building',
        ['Drag a part from the left onto the canvas.'],
        ['To wire, point at a cell and drag from its small round handle to another cell. Then pick a receptor.'],
        ['Click a cell or synapse to see and change it. ', k('Delete'), ' removes it.'],
        [k('Ctrl'), '+', k('Z'), ' undo, ', k('Ctrl'), '+', k('Shift'), '+', k('Z'), ' redo.'],
        ['Some moves are refused: the message names the house rule they break.']),
      sec('Running',
        [k('Ctrl'), '+', k('Enter'), ' or ', h('b', null, '▶ Run tests'), ' runs every test of the job.'],
        ['A level is solved when all its lights are green. Then the debrief shows how the brain does it.'],
        ['Fewer cells, fewer synapses and less energy score better. The brain’s own score is there to beat.'],
        ['Stuck? The hints on the right come one at a time.']),
      sec('The scope',
        ['It shows the last run of one test. Click a light to see another test.'],
        ['Spike raster: one row per cell, one tick per spike. Below it, their pooled firing rate.'],
        ['Rates: how fast each population fires. Several stacked rows are the units of one population.'],
        ['Click a cell on the canvas to add it to the scope or take it off. Point at the scope to read values.'],
        ['Learning synapses get a strip of their weights; a hatched zone is the experience before the test.']),
      sec('The ruler',
        ['Every part has a timescale. The ruler puts them all on one line, from a millisecond to weeks.'],
        ['A rhythm or a memory needs a part that is slow enough. Look there first.'])),
    h('div', { class: 'actions' }, h('span', { class: 'dim small', style: { marginRight: 'auto' } }, 'Press ? at any time to open this card.'), shut));
  const back = h('div', { class: 'modal-back help' }, box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  release = holdFocus(back);
  document.body.append(back);
  shutOpen = close;
  shut.focus();
  return { close };
}

const STEPS = [
  ['.job', 'The job', 'A brain region wants something done. This card says what, never how. The tests below it are what will be checked.'],
  ['.canvas-panel', 'The canvas', 'Build here. Drag parts in from the left, then wire one cell to another from the small handle that appears when you point at a cell.'],
  ['[data-act=run]', 'Run tests', 'Runs the job’s tests. The scope below shows what your circuit did, and why a test failed.'],
];

/** The three-step pointer. onDone runs when it is finished or skipped. Returns { stop }. */
export function startTour(onDone) {
  let i = 0, el = null;
  const finish = () => { stop(); onDone?.(); };
  const onKey = (e) => { if (e.key === 'Escape') finish(); };
  const onResize = () => show();
  function stop() { for (const o of document.querySelectorAll('.tour-target')) o.classList.remove('tour-target'); el?.remove(); el = null; document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize); }
  function show() {
    el?.remove();
    const [sel, title, text] = STEPS[i];
    const target = document.querySelector(sel);
    if (!target) { if (++i < STEPS.length) show(); else finish(); return; }
    const next = h('button', { class: 'btn go small', type: 'button' }, i + 1 < STEPS.length ? 'Next' : 'Start');
    next.addEventListener('click', () => { if (++i < STEPS.length) show(); else finish(); });
    const skip = h('button', { class: 'btn small', type: 'button' }, 'Skip');
    skip.addEventListener('click', finish);
    el = h('div', { class: 'tour', role: 'dialog', 'aria-label': title },
      h('div', { class: 'kicker' }, `${i + 1} of ${STEPS.length} · ${title}`), h('p', null, text), h('div', { class: 'actions' }, skip, next));
    document.body.append(el);
    // beside the target: right of it if there is room, else below, else above
    const r = target.getBoundingClientRect(), b = el.getBoundingClientRect();
    let x, y, side;
    if (r.right + 14 + b.width < innerWidth - 8 && r.width < innerWidth * 0.4) { x = r.right + 14; y = r.top + Math.min(24, r.height / 2) - 14; side = 'left'; }
    else if (r.bottom + 14 + b.height < innerHeight - 8) { x = Math.min(r.left + 20, innerWidth - b.width - 8); y = r.bottom + 12; side = 'top'; }
    else { x = Math.min(Math.max(8, r.right - b.width), innerWidth - b.width - 8); y = r.top - b.height - 12; side = 'bottom'; }
    if (sel === '.canvas-panel') { x = r.left + 18; y = r.top + 44; side = 'none'; }
    Object.assign(el.style, { left: `${Math.round(x)}px`, top: `${Math.round(Math.max(8, y))}px` });
    el.dataset.side = side;
    for (const o of document.querySelectorAll('.tour-target')) o.classList.remove('tour-target');
    target.classList.add('tour-target');
    next.focus();
  }
  document.addEventListener('keydown', onKey);
  addEventListener('resize', onResize);
  show();
  return { stop };
}
