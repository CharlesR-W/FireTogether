// After a solve: the reveal panel, the experiment (if the level has one and it
// has not been done), then the debrief statements one at a time.
// Each blank is a drop-down; a wrong choice shakes and resets; a completed
// statement is saved to the notebook.
import { h, fill, holdFocus } from './dom.js';
import { glyphIcon } from './theme.js';
import { fillStatement } from '../game/cards.js';
import { experimentStep } from './experiment.js';

export function openDebrief(ctx) {
  // ctx: { level, parts, score, fresh, ref, done(id) -> bool, onComplete(id) -> saved?, next: level|null, onNext(), onClose(),
  //        runTest(level, test, build), m, onExperiment({ picked, right }) -> saved? }
  // fresh: score is from a passing run of the circuit on the canvas; otherwise it is the saved best.
  const { level } = ctx;
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
  const back = h('div', { class: 'modal-back' }, box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const release = holdFocus(back);
  document.body.append(back);
  let expRun = null;
  function close() { expRun?.cancel(); document.removeEventListener('keydown', onKey); back.remove(); release(); ctx.onClose?.(); }

  const stmts = level.notebook || [];
  const todo = stmts.filter((st) => !ctx.done(st.id));
  const exp = level.experiment;
  const expTodo = !!(exp?.id && level.reference && exp.build && ctx.runTest && !ctx.done(exp.id));
  const afterLabel = () => (todo.length ? `Debrief: ${todo.length} statement${todo.length > 1 ? 's' : ''} →` : ctx.next ? 'Next level →' : 'Back to the map');
  const afterReveal = () => (expTodo ? experiment() : todo.length ? statement(0) : finish());

  function experiment() {
    expRun = experimentStep(box, { level, parts: ctx.parts, runTest: ctx.runTest, m: ctx.m,
      onRecord: (r) => ctx.onExperiment?.(r), doneLabel: afterLabel(), onLater: close,
      onDone: () => { box.classList.remove('wide'); todo.length ? statement(0) : finish(); } });
  }

  function reveal() {
    const sc = ctx.score, ref = ctx.ref, fresh = ctx.fresh !== false;
    const cmp = (k, label) => h('span', null, `${label} `, h('b', { class: 'mono' }, sc?.[k] ?? '—'), ref?.[k] != null ? h('span', { class: 'dim mono' }, ` / brain ${ref[k]}`) : null);
    const go = h('button', { class: 'btn go', type: 'button' }, expTodo ? 'Debrief: an experiment →' : afterLabel());
    go.addEventListener('click', afterReveal);
    const stay = h('button', { class: 'btn', type: 'button' }, 'Stay on this level');
    stay.addEventListener('click', close);
    fill(box,
      h('div', { class: 'kicker ok' }, fresh ? 'All tests passed' : 'Solved'),
      h('h2', null, level.reveal?.title || 'Solved'),
      h('p', { class: 'reveal-text' }, level.reveal?.text || ''),
      h('div', { class: 'score-line' }, fresh ? null : h('span', { class: 'dim' }, 'Your best:'), cmp('cells', 'cells'), cmp('edges', 'synapses'), sc?.channels != null || ref?.channels != null ? cmp('channels', 'channels') : null, cmp('energy', 'energy')),
      (level.unlocks || []).filter((id) => ctx.parts[id]).length ? h('div', { class: 'unlocks' }, h('span', { class: 'kicker' }, 'Unlocked'),
        ...level.unlocks.filter((id) => ctx.parts[id]).map((id) => h('span', { class: 'chipline' }, glyphIcon(ctx.parts, id, 18), ctx.parts[id].name))) : null,
      h('div', { class: 'actions' }, stay, go));
    go.focus();
  }

  function statement(i) {
    const st = todo[i];
    const parts = String(st.text).split(/(\{\d+\})/);
    const got = new Array(st.blanks.length).fill(false), resets = [];
    const nextBtn = h('button', { class: 'btn go', type: 'button', disabled: true }, i + 1 < todo.length ? 'Next statement →' : ctx.next ? 'Next level →' : 'Back to the map');
    nextBtn.addEventListener('click', () => (i + 1 < todo.length ? statement(i + 1) : finish()));
    const status = h('div', { class: 'stmt-status dim' }, 'Choose the words that complete it.');
    const line = h('p', { class: 'stmt' }, ...parts.map((seg) => {
      const m = seg.match(/^\{(\d+)\}$/);
      if (!m) return seg;
      const k = +m[1], blank = st.blanks[k];
      const sel = h('select', { class: 'blank', 'data-blank': k }, h('option', { value: '', disabled: true, selected: true }, '…'), ...blank.options.map((o) => h('option', { value: o }, o)));
      sel.addEventListener('change', () => {
        clearTimeout(resets[k]);
        if (sel.value === blank.answer) {
          got[k] = true; sel.classList.add('right'); sel.disabled = true;
          if (got.every(Boolean)) {
            const saved = ctx.onComplete(st.id) !== false;
            fill(status, saved ? h('span', { class: 'ok' }, 'Saved to your notebook ✓')
              : h('span', { class: 'bad' }, 'Added to your notebook, but this browser would not save it.'));
            nextBtn.disabled = false; nextBtn.focus();
          }
        } else {
          sel.classList.remove('shake'); void sel.offsetWidth; sel.classList.add('shake');
          resets[k] = setTimeout(() => { if (!got[k]) sel.value = ''; }, 320);
        }
      });
      return sel;
    }));
    const skip = h('button', { class: 'btn', type: 'button' }, 'Later');
    skip.addEventListener('click', close);
    fill(box,
      h('div', { class: 'kicker' }, `Debrief · ${i + 1} of ${todo.length}`,
        st.told ? h('span', { class: 'told', title: 'A fact from the reveal, not something your circuit showed. Left out of the flashcards unless you ask for it.' }, ' · told') : null),
      h('h2', null, st.told ? 'What did the reveal tell you?' : 'What did you just see?'),
      line, status,
      h('div', { class: 'actions' }, skip, nextBtn));
    box.querySelector('select')?.focus();
  }

  function finish() { close(); if (ctx.next) ctx.onNext(); else ctx.onMap?.(); }

  reveal();
  return { close };
}

/** A completed statement as HTML, blanks highlighted. */
export function filledStatement(st) {
  const el = h('span', null);
  const parts = String(st.text).split(/(\{\d+\})/);
  for (const seg of parts) {
    const m = seg.match(/^\{(\d+)\}$/);
    el.append(m ? h('mark', null, st.blanks[+m[1]]?.answer ?? '___') : seg);
  }
  return el;
}
export { fillStatement };
