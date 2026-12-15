// Rail panels for the player's own record on this level: the attempts and score
// (opened from Attempts in the top bar), and the hints (opened from Hint in the
// brief). level.js mounts them in its rail.
import { h } from './dom.js';
import { glyphIcon } from './theme.js';

/** Attempts, score (now / best / the brain's), and after a solve the unlocked parts.
 *  ctx: { parts, level, rec(), score(), refScore(), solved(), onReveal() } */
export function attemptsPanel(ctx) {
  const rec = ctx.rec();
  const atts = rec.attempts || [];
  const list = h('div', { class: 'attempts' }, ...(atts.length ? atts.slice().reverse().map((a) => h('div', { class: `att${a.pass ? ' pass' : ''}` },
    h('span', { class: 'n' }, `#${a.n}`), h('span', { class: 'tx' }, a.pass ? 'Passed' : a.text),
    a.pass && a.score ? h('span', { class: 'sc', title: 'cells, synapses, channels, energy' }, `${a.score.cells}c ${a.score.edges}s ${a.score.channels != null ? `${a.score.channels}ch ` : ''}${a.score.energy}e`) : null))
    : [h('div', { class: 'none' }, 'No runs yet.')]));

  // the brain's numbers only after a pass: before that they give away the shape of the answer
  const passed = ctx.solved();
  const now = ctx.score(), best = rec.best, ref = passed ? ctx.refScore() : null;
  const cell = (v, other) => h('td', { class: `num${v != null && other != null && v <= other ? ' better' : ''}` }, v ?? '—');
  const line = (label, k) => h('tr', null, h('td', null, label), cell(now?.[k], ref?.[k]), h('td', { class: 'num' }, best?.[k] ?? '—'), passed ? h('td', { class: 'num' }, ref?.[k] ?? '—') : null);
  const lv = ctx.level;
  const score = h('section', { class: 'score' },
    h('h3', null, 'Score', h('span', { class: 'sub' }, '· lower is better')),
    h('table', { class: 'readings' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Now'), h('th', null, 'Best'), passed ? h('th', null, 'Brain') : null)),
      h('tbody', null, line('Cells', 'cells'), line('Synapses', 'edges'),
        [now, best, ref].some((x) => x?.channels != null) ? line('Channels', 'channels') : null, line('Energy', 'energy'))),
    passed ? null : h('p', { class: 'note' }, 'Pass the level to compare with the brain’s own circuit.'),
    h('p', { class: 'note' }, lv?.engine !== 'rate' ? 'Energy is the spikes your cells fired over all tests.'
      : (lv.tests || []).some((t) => t.stimulus?.days != null) ? 'Energy is the activity of your parts over all tests: their firing rate (Hz) times the days it lasts.'
        : 'Energy is the activity of your parts over all tests.'));

  let solved = null;
  if (passed) {
    const open = h('button', { class: 'tbtn', type: 'button', 'data-act': 'debrief-again' }, 'Open the debrief');
    open.addEventListener('click', ctx.onReveal);
    solved = h('section', { class: 'solved' }, h('h3', null, 'Solved'),
      lv.reveal ? h('div', { class: 'un' }, h('span', { class: 'k' }, 'How the brain does it'), lv.reveal.title) : null,
      ...(lv.unlocks || []).filter((id) => ctx.parts[id]).map((id) => h('div', { class: 'un part' },
        glyphIcon(ctx.parts, id, 20), h('div', null, h('span', { class: 'k' }, 'New part'), ctx.parts[id].name))),
      open);
  }
  return h('div', { class: 'attempts-panel' }, solved, h('h3', null, 'Attempts', h('span', { class: 'sub' }, `· ${atts.length}`)), list, score);
}

/** Hints, one at a time. ctx: { level, hints(), onHint() } */
export function hintsPanel(ctx) {
  const hs = ctx.level.hints || [];
  const shown = ctx.hints();
  const more = h('button', { class: 'tbtn', type: 'button' }, shown === 0 ? 'Show a hint' : 'Show the next hint');
  more.addEventListener('click', ctx.onHint);
  return h('div', { class: 'hints-panel' },
    h('p', { class: 'note' }, `${shown} of ${hs.length} shown. Hints do not change your score.`),
    ...hs.slice(0, shown).map((t, i) => h('div', { class: 'hint' }, h('span', { class: 'k' }, i === 0 ? 'Nudge' : i === hs.length - 1 ? 'The idea' : `Hint ${i + 1}`), h('p', null, t))),
    shown < hs.length ? more : null);
}
