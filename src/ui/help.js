// Help: one sheet on how to play (Wire and Move, connecting, Run, the
// instrument, Debrief). The old first-run tour is retired: startTour() stays
// exported for callers but finishes at once.
import { h, holdFocus } from './dom.js';

let shutOpen = null;
export function openHelp() {
  shutOpen?.();
  let release = () => {};
  const close = () => { document.removeEventListener('keydown', onKey); back.remove(); shutOpen = null; release(); };
  const onKey = (e) => {
    if (e.key === 'Escape' || (e.key === '?' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName))) { e.preventDefault(); close(); }
  };
  const shut = h('button', { class: 'btn', type: 'button' }, 'Close');
  shut.addEventListener('click', close);
  const k = (x) => h('kbd', null, x);
  const b = (x) => h('b', null, x);
  const sec = (title, ...items) => h('section', null, h('h3', null, title), h('ul', null, ...items.map((x) => h('li', null, ...[].concat(x)))));
  const box = h('div', { class: 'modal sheet helpcard', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'help-title' },
    h('header', { class: 'sheet-head' }, h('div', { class: 'kicker' }, 'How to play'), h('h2', { id: 'help-title' }, 'Build it, run it, read what happened')),
    h('div', { class: 'sheet-body' }, h('div', { class: 'help-grid' },
      sec('Wire and Move',
        [b('Wire'), ' (', k('W'), ') connects cells. It is the tool you start with on a job that needs synapses.'],
        [b('Move'), ' (', k('M'), ') drags cells around. In Wire, hold ', k('Shift'), ' to move one.'],
        ['Click a cell’s name, or a cell in Move, to see and change it. ', k('Delete'), ' removes it.']),
      sec('Connect two cells',
        ['Click a cell, then click another: that wires the first into the second.'],
        ['Or drag straight from one cell to the other.'],
        ['Then pick a receptor. If a connection breaks a house rule, the reason shows instead.']),
      sec('Run',
        [b('Run tests'), ' (', k('Ctrl'), '+', k('Enter'), ') runs every test of the job. Each test gets a tick or a cross.'],
        ['The brief shows what each test asks for and what your circuit did.'],
        [k('Ctrl'), '+', k('Z'), ' undoes, ', k('Ctrl'), '+', k('Shift'), '+', k('Z'), ' redoes.']),
      sec('The instrument',
        ['After a run the signals play out over time, and the circuit lights up as cells fire.'],
        [b('Play'), ' or pause with ', k('Space'), '. Drag across the traces to scrub back and forth.'],
        [b('Step'), ': click the traces, then ', k('←'), ' ', k('→'), ' go one step at a time. ', k('Home'), ' and ', k('End'), ' jump to the ends.'],
        ['Click a test’s name to see that test instead. Nothing you replay counts as a new attempt.']),
      sec('Debrief',
        ['When every test passes, click ', b('Debrief'), ' to see how the brain does it.'],
        ['An experiment asks you to predict, then shows both versions. A few statements go into your notebook.'],
        ['You can skip to the next job at any time and finish the debrief later.']),
      sec('Stuck?',
        ['Hints come one at a time. Fewer cells, fewer synapses and less energy score better.'],
        ['Every part has a timescale: a rhythm or a memory needs a part that is slow enough.']))),
    h('footer', { class: 'sheet-actions' }, h('span', { class: 'muted small' }, 'Press ', k('?'), ' at any time to open this.'), h('span', { class: 'spacer' }), shut));
  const back = h('div', { class: 'modal-back help' }, box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  release = holdFocus(back);
  document.body.append(back);
  shutOpen = close;
  shut.focus();
  return { close };
}

/** The first-run tour is retired: Help explains the tools instead. Kept so
 *  callers still work; it finishes at once. Returns { stop }. */
export function startTour(onDone) {
  onDone?.();
  return { stop() {} };
}
