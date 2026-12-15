// Right column: attempts log, score (now / best / the brain's), hints, and
// after a solve the reveal and the unlocked parts.
import { h, fill } from './dom.js';
import { glyphIcon } from './theme.js';

export function createSidebar(col, ctx) {
  // ctx: { parts, level, rec(), score(), refScore(), hints(), onHint(), solved(), onReveal() }
  const attList = h('div', { class: 'list scroll' });
  const attempts = h('section', { class: 'panel attempts' }, h('h3', null, 'Attempts'), attList);
  const score = h('section', { class: 'panel score' });
  const hints = h('section', { class: 'panel hints' });
  const unlocked = h('section', { class: 'panel unlocked' });
  fill(col, attempts, score, hints, unlocked);

  function render() {
    const rec = ctx.rec();
    const atts = rec.attempts || [];
    fill(attList, ...(atts.length ? atts.slice().reverse().map((a) => h('div', { class: `att${a.pass ? ' pass' : ''}` },
      h('span', { class: 'n' }, `#${a.n}`), h('span', { class: 'tx' }, a.pass ? 'passed ✓' : a.text),
      a.pass && a.score ? h('span', { class: 'sc', title: 'cells, synapses, channels, energy' }, `${a.score.cells}c ${a.score.edges}s ${a.score.channels != null ? `${a.score.channels}ch ` : ''}${a.score.energy}e`) : null))
      : [h('div', { class: 'none' }, 'No runs yet.')]));

    // the brain's numbers only after a pass: before that they give away the shape of the answer
    const passed = ctx.solved();
    const now = ctx.score(), best = rec.best, ref = passed ? ctx.refScore() : null;
    const cell = (v, other) => h('td', { class: v != null && other != null && v <= other ? 'better' : '' }, v ?? '—');
    const line = (label, k) => h('tr', null, h('td', null, label), cell(now?.[k], ref?.[k]), h('td', null, best?.[k] ?? '—'), passed ? h('td', null, ref?.[k] ?? '—') : null);
    fill(score, h('h3', null, 'Score', h('span', { class: 'sub' }, '· lower is better')),
      h('table', null, h('tr', null, h('th', null, ''), h('th', null, 'now'), h('th', null, 'best'), passed ? h('th', null, 'brain') : null),
        line('cells', 'cells'), line('synapses', 'edges'),
        [now, best, ref].some((x) => x?.channels != null) ? line('channels', 'channels') : null, line('energy', 'energy')),
      passed ? null : h('div', { class: 'note' }, 'Pass the level to compare with the brain’s own circuit.'),
      h('div', { class: 'note' }, ctx.level?.engine !== 'rate' ? 'Energy is the spikes your cells fired over all tests.'
        : (ctx.level.tests || []).some((t) => t.stimulus?.days != null) ? 'Energy is the activity of your parts over all tests: their firing rate (Hz) times the days it lasts.'
          : 'Energy is the activity of your parts over all tests.'));

    const hs = ctx.level.hints || [];
    const shown = ctx.hints();
    const more = h('button', { class: 'btn small', type: 'button' }, shown === 0 ? 'Show a hint' : 'Show the second hint');
    more.addEventListener('click', ctx.onHint);
    fill(hints, h('h3', null, 'Hints', h('span', { class: 'sub' }, `· ${shown} of ${hs.length}`)),
      ...hs.slice(0, shown).map((t, i) => h('div', { class: 'hint' }, h('span', { class: 'k' }, i === 0 ? 'nudge' : 'the idea'), t)),
      shown < hs.length ? more : null);

    unlocked.style.display = ctx.solved() ? '' : 'none';
    if (ctx.solved()) {
      const lv = ctx.level;
      const again = h('button', { class: 'btn small', type: 'button', style: { marginTop: '2px' } }, 'Reveal and notebook');
      again.addEventListener('click', ctx.onReveal);
      fill(unlocked, h('h3', null, 'Solved'),
        lv.reveal ? h('div', { class: 'un' }, h('span', { class: 'k' }, 'How the brain does it'), lv.reveal.title) : null,
        ...(lv.unlocks || []).filter((id) => ctx.parts[id]).map((id) => h('div', { class: 'un part' },
          glyphIcon(ctx.parts, id, 20), h('div', null, h('span', { class: 'k' }, 'New part'), ctx.parts[id].name))),
        again);
    }
  }
  return { render };
}
