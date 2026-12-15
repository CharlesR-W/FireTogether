// The debrief sheet, opened by the player from the Debrief button after a pass:
// what the circuit did, how the brain does it, score and new parts, the rest
// under "Read more"; then the experiment (if any and not done) and the notebook
// statements one at a time. The last action is "Next · <id> <title> →".
// Each blank is a drop-down; a wrong choice shakes and resets; a completed
// statement is saved to the notebook. Skipping never completes a statement.
import { h, fill, holdFocus } from './dom.js';
import { glyphIcon } from './theme.js';
import { fillStatement } from '../game/cards.js';
import { experimentStep } from './experiment.js';

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const listWords = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The reveal text split into a short explanation (a sentence or two) and the rest. */
export function splitReveal(text, min = 150) {
  const ss = String(text || '').split(/(?<=[.!?])\s+(?=[A-Z(“"])/);
  let short = '', k = 0;
  while (k < ss.length && (short.length < min || k === 0)) short += (short ? ' ' : '') + ss[k++];
  // keep at least two sentences back for "Read more", else show it all
  if (ss.length - k < 2) return { short: ss.join(' '), rest: '' };
  return { short, rest: ss.slice(k).join(' ') };
}

export function openDebrief(ctx) {
  // ctx: { level, parts, score, fresh, ref, done(id) -> bool, onComplete(id) -> saved?, next: level|null, onNext(), onClose(),
  //        runTest(level, test, build), m, onExperiment({ picked, right }) -> saved?, onMap(), onNotebook?(),
//        nextLocked?: string (why the next job is still locked; then the way on is the map) }
  // fresh: score is from a passing run of the circuit on the canvas; otherwise it is the saved best.
  const { level } = ctx;
  const box = h('div', { class: 'modal sheet debrief', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'debrief-title' });
  const back = h('div', { class: 'modal-back' }, box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const release = holdFocus(back);
  document.body.append(back);
  let expRun = null, closed = false;
  function close() {
    if (closed) return;
    closed = true;
    expRun?.cancel(); document.removeEventListener('keydown', onKey); back.remove(); release(); ctx.onClose?.();
  }

  const stmts = level.notebook || [];
  const todo = stmts.filter((st) => !ctx.done(st.id));
  const exp = level.experiment;
  const expTodo = !!(exp?.id && level.reference && exp.build && ctx.runTest && !ctx.done(exp.id));
  const next = ctx.next && !ctx.nextLocked ? ctx.next : null;
  const nextLabel = next ? `Next · ${next.id} ${next.title} →` : 'Back to the map';
  // the next job is still locked: say what opens it, where the way on would be
  const lockNote = () => (ctx.next && ctx.nextLocked ? h('p', { class: 'next-lock muted small' }, ctx.nextLocked) : null);
  const stmtLabel = `Notebook · ${todo.length} statement${todo.length === 1 ? '' : 's'} →`;
  const afterExp = () => (todo.length ? stmtLabel : nextLabel);

  const btn = (label, fn, cls = 'btn') => { const b = h('button', { class: cls, type: 'button' }, label); b.addEventListener('click', fn); return b; };
  // Leave the debrief for the next job (or the map). Nothing unfinished is marked done.
  const skipBtn = () => btn(next ? 'Skip to next job' : 'Skip to the map', () => finish(), 'btn quiet skip');
  const extra = () => (!next && ctx.onNotebook ? btn('Notebook', () => { close(); ctx.onNotebook(); }) : null);

  /** One page of the sheet: fixed heading and action row, a reading column that scrolls between. */
  function page({ kicker, title, body, actions, cls = '' }) {
    box.className = `modal sheet debrief ${cls}`.trim();
    fill(box,
      h('header', { class: 'sheet-head' }, h('div', { class: 'kicker' }, kicker), h('h2', { id: 'debrief-title' }, title)),
      h('div', { class: 'sheet-body', tabindex: '-1' }, h('div', { class: 'reading' }, ...body)),
      h('footer', { class: 'sheet-actions' }, ...actions));
  }

  function reveal() {
    const sc = ctx.score, ref = ctx.ref, fresh = ctx.fresh !== false;
    const tests = (level.tests || []).map((t, i) => t.name || `test ${i + 1}`);
    const n = tests.length;
    const did = n
      ? `${fresh ? 'Your circuit' : 'Your best circuit'} passed ${n === 1 ? 'the test' : n === 2 ? 'both tests' : `all ${NUM[n] || n} tests`}: ${listWords(tests)}.`
      : `${fresh ? 'Your circuit' : 'Your best circuit'} did the job.`;
    const { short, rest } = splitReveal(level.reveal?.text);
    const cmp = (k, label) => (sc?.[k] == null && ref?.[k] == null ? null
      : h('div', { class: 'score-item' }, h('span', { class: 'k' }, label), h('b', { class: 'mono' }, sc?.[k] ?? '—'),
        ref?.[k] != null ? h('span', { class: 'brain mono' }, `brain ${ref[k]}`) : null));
    const unlocked = (level.unlocks || []).filter((id) => ctx.parts[id]);
    const go = expTodo ? btn('Experiment →', experiment, 'btn go') : todo.length ? btn(stmtLabel, () => statement(0), 'btn go') : btn(nextLabel, finish, 'btn go');
    page({
      kicker: `${level.id} ${level.title} · Debrief`,
      title: fresh ? 'All tests passed' : 'Solved',
      body: [
        h('section', { class: 'did' }, h('h3', null, 'What your circuit did'), h('p', null, did),
          fresh ? null : h('p', { class: 'muted small' }, 'The circuit on the bench has changed since, so this is your saved best.')),
        h('section', { class: 'brain' }, h('h3', null, 'How the brain does it'), h('p', { class: 'brain-name' }, level.reveal?.title || 'Solved'),
          short ? h('p', { class: 'reveal-text' }, short) : null),
        h('section', { class: 'score' }, h('h3', null, fresh ? 'Score' : 'Your best score', h('span', { class: 'muted' }, ' · lower is better')),
          h('div', { class: 'score-line' }, cmp('cells', 'Cells'), cmp('edges', 'Synapses'), cmp('channels', 'Channels'), cmp('energy', 'Energy')),
          unlocked.length ? h('div', { class: 'unlocks' }, h('span', { class: 'k' }, 'New parts'),
            ...unlocked.map((id) => h('span', { class: 'chipline' }, glyphIcon(ctx.parts, id, 18), ctx.parts[id].name))) : null),
        rest ? h('details', { class: 'more' }, h('summary', null, 'Read more'), h('p', { class: 'reveal-text' }, rest)) : null,
        expTodo || todo.length ? null : lockNote(),
      ],
      actions: [btn('Back to circuit', close), h('span', { class: 'spacer' }), expTodo || todo.length ? skipBtn() : extra(), go],
    });
    go.focus();
  }

  function experiment() {
    expRun = experimentStep(box, { level, parts: ctx.parts, runTest: ctx.runTest, m: ctx.m,
      onRecord: (r) => ctx.onExperiment?.(r), doneLabel: afterExp(), onLater: close,
      skip: skipBtn(),
      onDone: () => { expRun = null; todo.length ? statement(0) : finish(); } });
  }

  function statement(i) {
    const st = todo[i];
    const parts = String(st.text).split(/(\{\d+\})/);
    const got = new Array(st.blanks.length).fill(false), resets = [];
    const last = i + 1 >= todo.length;
    const nextBtn = btn(last ? nextLabel : 'Next statement →', () => (last ? finish() : statement(i + 1)), 'btn go');
    nextBtn.disabled = true;
    const skip = skipBtn();
    const status = h('p', { class: 'stmt-status muted', role: 'status' }, st.blanks.length > 1 ? 'Choose the words for each blank.' : 'Choose the words that complete it.');
    const line = h('p', { class: 'stmt' }, ...parts.map((seg) => {
      const m = seg.match(/^\{(\d+)\}$/);
      if (!m) return seg;
      const k = +m[1], blank = st.blanks[k];
      const sel = h('select', { class: 'blank', 'data-blank': k, 'aria-label': st.blanks.length > 1 ? `Blank ${k + 1} of ${st.blanks.length}` : 'Blank' },
        h('option', { value: '', disabled: true, selected: true }, '…'), ...blank.options.map((o) => h('option', { value: o }, o)));
      sel.addEventListener('change', () => {
        clearTimeout(resets[k]);
        if (sel.value === blank.answer) {
          got[k] = true; sel.classList.add('right'); sel.disabled = true;
          if (got.every(Boolean)) {
            const saved = ctx.onComplete(st.id) !== false;
            fill(status, saved ? h('span', { class: 'ok' }, 'Saved to your notebook ✓')
              : h('span', { class: 'bad' }, 'Added to your notebook, but this browser would not save it.'));
            status.classList.remove('muted');
            nextBtn.disabled = false; nextBtn.focus();
            if (last && !next) skip.hidden = true; // both would now lead to the map
          } else box.querySelector('select.blank:not(:disabled)')?.focus();
        } else {
          sel.classList.remove('shake'); void sel.offsetWidth; sel.classList.add('shake');
          fill(status, h('span', { class: 'bad' }, `Not “${sel.value}”. Try again.`));
          resets[k] = setTimeout(() => { if (!got[k]) sel.value = ''; }, 320);
        }
      });
      return sel;
    }));
    page({
      kicker: h('span', null, `${level.id} ${level.title} · Notebook ${i + 1} of ${todo.length}`,
        st.told ? h('span', { class: 'told', title: 'A fact from the debrief, not something your circuit showed. Left out of the flashcards unless you ask for it.' }, ' · told') : null),
      title: st.told ? 'What did the debrief tell you?' : 'What did you just see?',
      body: [line, status, last ? lockNote() : null],
      actions: [btn('Later', close), h('span', { class: 'spacer' }), skip, nextBtn],
      cls: 'statements',
    });
    box.querySelector('select')?.focus();
  }

  function finish() { close(); if (next) ctx.onNext(); else ctx.onMap?.(); }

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
