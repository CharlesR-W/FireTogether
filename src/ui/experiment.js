// The experiment step of the debrief (DESIGN.md §5): predict, then see.
// The player picks an answer; both the brain's version (level.reference) and the
// altered build (experiment.build) are run on one of the level's tests and shown
// one above the other, named, on the same scales. Right or wrong, the observation
// goes into the notebook. The plots are static in this release (plotResult).
import { h, fill } from './dom.js';
import * as scope from './scope.js';
import { shortName } from './theme.js';
import { givenDrugs, drugText, doseLabel } from './drugs.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const portsOf = (b) => Object.fromEntries((b.nodes || []).filter((n) => n.port).map((n) => [n.port, n.id]));

/** Words for what experiment.build changes in the reference ("without PV basket; GABA-A → GABA-B"). */
export function describeChange(ref, alt, parts = {}, doses = null) {
  if (!ref || !alt) return 'changed';
  const nm = (n) => n?.label || parts[n?.type]?.name || n?.type || n?.id || '?';
  const rn = (id) => parts[id]?.name || id;
  const refN = new Map((ref.nodes || []).map((n) => [n.id, n])), altN = new Map((alt.nodes || []).map((n) => [n.id, n]));
  const refE = new Map((ref.edges || []).map((e) => [e.id, e])), altE = new Map((alt.edges || []).map((e) => [e.id, e]));
  const out = [];
  const removed = [...refN.values()].filter((n) => !altN.has(n.id));
  const added = [...altN.values()].filter((n) => !refN.has(n.id));
  const retyped = [...altN.values()].filter((n) => refN.has(n.id) && refN.get(n.id).type !== n.type);
  const group = (list) => { const c = new Map(); for (const x of list) c.set(x, (c.get(x) || 0) + 1); return [...c].map(([x, k]) => (k > 1 ? `${k} × ${x}` : x)); };
  if (removed.length) out.push(`without ${group(removed.map(nm)).join(', ')}`);
  if (added.length) out.push(`with ${group(added.map(nm)).join(', ')} added`);
  for (const n of retyped) out.push(`${nm(refN.get(n.id))} → ${parts[n.type]?.name || n.type}`);
  // channels fitted to a cell kept in both (a node without its own list has its part's preset)
  const chans = (n) => new Set(n.channels || parts[n.type]?.params?.channels || []);
  const cn = (id) => (parts[id] ? shortName(parts[id]) : id);
  for (const n of altN.values()) {
    const r = refN.get(n.id);
    if (!r || r.type !== n.type) continue;
    const before = chans(r), after = chans(n);
    const gone = [...before].filter((c) => !after.has(c)).map(cn), more = [...after].filter((c) => !before.has(c)).map(cn);
    const who = `the ${nm(n).replace(/^the /i, '')}`.replace(/^the ([A-Z])(?=[a-z])/, (_, c) => `the ${c.toLowerCase()}`);
    if (gone.length) out.push(`${gone.join(' and ')} removed from ${who}`);
    if (more.length) out.push(`${more.join(' and ')} added to ${who}`);
  }
  const gone = new Set(removed.map((n) => n.id));
  const swaps = new Map(), str = [], other = [];
  let lostEdges = 0, newEdges = 0;
  for (const e of refE.values()) {
    const a = altE.get(e.id);
    if (!a) { if (!gone.has(e.from) && !gone.has(e.to)) lostEdges++; continue; }
    if (a.receptor !== e.receptor) { const k = `${rn(e.receptor)} → ${rn(a.receptor)}`; swaps.set(k, (swaps.get(k) || 0) + 1); }
    if ((a.strength ?? 1) !== (e.strength ?? 1)) str.push(a.strength > e.strength ? 'stronger' : 'weaker');
    if ((a.rule || 'none') !== (e.rule || 'none')) other.push(a.rule && a.rule !== 'none' ? `${rn(a.rule)} learning` : 'learning off');
    if ((a.stp || 'none') !== (e.stp || 'none')) other.push('short-term plasticity changed');
    if ((a.delay ?? 1) !== (e.delay ?? 1)) other.push('delay changed');
  }
  for (const e of altE.values()) if (!refE.has(e.id)) newEdges++;
  for (const [k, c] of swaps) out.push(`${k}${c > 1 ? ` on ${c} synapses` : ''}`);
  if (str.length) out.push(`${str.length > 1 ? `${str.length} synapses` : 'a synapse'} ${str[0]}`);
  out.push(...new Set(other));
  if (lostEdges) out.push(`${lostEdges} synapse${lostEdges > 1 ? 's' : ''} cut`);
  if (newEdges && !added.length) out.push(`${newEdges} synapse${newEdges > 1 ? 's' : ''} added`);
  const dr = new Map(givenDrugs(ref).map((d) => [d.id, d.dose])), da = new Map(givenDrugs(alt).map((d) => [d.id, d.dose]));
  for (const [d, dose] of da) {
    if (!dr.has(d)) out.push(`with ${drugText(rn(d), dose, doses)}`);
    else if (dr.get(d) !== dose) out.push(`${rn(d)} at ${doseWords(dose, doses)} instead of ${doseWords(dr.get(d), doses)}`);
  }
  for (const d of dr.keys()) if (!da.has(d)) out.push(`without ${rn(d)}`);
  return out.join('; ') || 'changed';
}

const doseWords = (x, doses) => { const l = doseLabel(x, doses); return x === 1 ? 'the standard dose' : l.startsWith('×') ? l : `the ${l} dose`; };

/** Readouts for one experiment result: experiment.readout if given, else the test's own. */
function readoutsFor(exp, run, level, test, build, m, portsOf) {
  if (typeof exp.readout === 'function' && run.result) {
    try { return exp.readout(run.result, { m, ports: portsOf(build), build, level, test }) || []; } catch (e) { console.error(e); return [{ label: 'readout', value: 'failed' }]; }
  }
  return run.readouts || [];
}

/**
 * Show the experiment in `box` (the debrief sheet).
 * ctx: { level, parts, runTest, m, onRecord({picked, right}), onDone(), doneLabel, onLater(), skip?: Element }
 * Returns { cancel } so a closed sheet stops a pending run.
 */
export function experimentStep(box, ctx) {
  const { level, parts } = ctx;
  const exp = level.experiment;
  const test = level.tests?.[exp.test ?? 0] || level.tests?.[0];
  let cancelled = false, timer = null, ro = null, frame = 0;
  const changed = exp.label || describeChange(level.reference, exp.build, parts, level.palette?.doses);

  const opts = h('div', { class: 'exp-opts', role: 'radiogroup', 'aria-label': 'Your prediction' });
  const status = h('div', { class: 'exp-status muted', role: 'status' }, 'Pick what you think will happen. Then both versions run.');
  const notes = h('div', { class: 'exp-notes' });
  const later = h('button', { class: 'btn', type: 'button' }, 'Later');
  later.addEventListener('click', () => ctx.onLater());
  const go = h('button', { class: 'btn go', type: 'button', disabled: true }, ctx.doneLabel);
  go.addEventListener('click', () => { stop(); ctx.onDone(); });
  const btns = (exp.options || []).map((o, i) => {
    const b = h('button', { class: 'exp-opt', type: 'button', role: 'radio', 'aria-checked': 'false', 'data-opt': i }, o);
    b.addEventListener('click', () => pick(i));
    return b;
  });
  opts.append(...btns);

  const question = h('h2', { id: 'debrief-title', class: 'exp-q', title: exp.question }, exp.question);
  const pa = panel("Brain's version", 'ref'), pb = panel(`Changed: ${changed}`, 'alt');
  const stage = h('div', { class: 'exp-stage' }, pa.el, pb.el);
  const top = h('div', { class: 'exp-top' }, h('div', { class: 'exp-change' }, h('span', { class: 'k' }, 'Changed'), ' ', changed), opts, status);

  box.className = 'modal sheet exp wide';
  fill(box,
    h('header', { class: 'sheet-head' }, h('div', { class: 'kicker' }, `${level.id} ${level.title} · Experiment · predict, then look`), question),
    h('div', { class: 'sheet-body exp-body' }, top, notes, stage),
    h('footer', { class: 'sheet-actions' }, later, h('span', { class: 'spacer' }), ctx.skip || null, go));
  btns[0]?.focus();

  function panel(title, cls) {
    const plot = h('div', { class: 'exp-plot' }, h('div', { class: 'empty' }, 'Hidden until you predict.'));
    const readouts = h('div', { class: 'readouts' });
    const legend = h('div', { class: 'legend' });
    const el = h('section', { class: `exp-panel ${cls}` },
      h('div', { class: 'exp-head' }, h('h3', { class: 'exp-name' }, title), legend),
      h('div', { class: 'exp-row' }, plot, readouts));
    return { el, plot, readouts, legend, run: null, build: null };
  }

  function pick(i) {
    if (btns.some((b) => b.disabled)) return;
    btns.forEach((b, k) => { b.disabled = true; b.classList.toggle('picked', k === i); b.setAttribute('aria-checked', String(k === i)); });
    fill(status, h('span', { class: 'runningline' }, 'Running both versions…'));
    // let the browser paint "running" before the simulations block it
    timer = setTimeout(() => requestAnimationFrame(() => { timer = setTimeout(() => { if (!cancelled) runBoth(i); }, 0); }), 30);
  }

  function runBoth(i) {
    const right = i === exp.answer;
    let a, b;
    try { a = ctx.runTest(level, test, clone(level.reference)); } catch (e) { a = { result: null, readouts: [], fail: { text: e.message } }; }
    try { b = ctx.runTest(level, test, clone(exp.build)); } catch (e) { b = { result: null, readouts: [], fail: { text: e.message } }; }
    if (cancelled) return;
    btns.forEach((bt, k) => { bt.classList.toggle('right', k === exp.answer); bt.classList.toggle('wrong', k === i && !right); });
    // only an experiment that ran is an observation; otherwise offer to run it again
    const ran = !!(a.result && b.result);
    const saved = ran ? ctx.onRecord({ picked: i, right }) !== false : false;
    pa.run = a; pa.build = level.reference; pb.run = b; pb.build = exp.build;
    for (const p of [pa, pb]) {
      fill(p.readouts, ...(scope.readoutEls?.(readoutsFor(exp, p.run, level, test, p.build, ctx.m || {}, portsOf)) || []));
      fill(p.plot, p.run.result ? null : h('div', { class: 'empty' }, `This version did not run: ${p.run.fail?.text || 'no result'}`));
    }

    // the answered question shrinks to one line; the full text, the change and
    // the explanation sit under Details, which scrolls while the plots stay put
    const verdict = right ? h('span', { class: 'ok' }, `Your prediction was right: ${exp.options[i]}.`)
      : h('span', null, h('span', { class: 'bad' }, `You predicted “${exp.options[i]}”.`), ` In fact: ${exp.options[exp.answer]}.`);
    const savedNote = ran ? h('span', { class: `small ${saved ? 'muted' : 'bad'}` }, saved ? ' Saved to your notebook ✓' : ' Added to your notebook, but this browser would not save it.') : null;
    box.classList.add('answered');
    top.remove();
    const details = h('details', { class: 'exp-details' },
      h('summary', null, verdict, savedNote, h('span', { class: 'more' }, 'Details')),
      h('div', { class: 'exp-after' },
        h('p', null, exp.question.replace(/…$/, ''), ' ', h('b', null, exp.options[exp.answer]), '.'),
        h('p', { class: 'muted' }, 'Changed: ', changed),
        ran && exp.after ? h('p', null, exp.after) : null));
    // open by default where there is room for it beside the plots
    if (window.innerHeight >= 620) details.open = true;
    details.addEventListener('toggle', () => schedule());
    fill(notes, details,
      ran ? null : h('p', { class: 'exp-retry' }, h('span', { class: 'bad' }, 'The experiment did not run, so it is not in your notebook yet. '), retryBtn(i)));
    schedule();
    if (!ro && typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => schedule()); ro.observe(stage); }
    go.disabled = false; go.focus();
  }

  function retryBtn(i) {
    const b = h('button', { class: 'btn small', type: 'button' }, 'Run it again');
    b.addEventListener('click', () => {
      b.disabled = true; fill(b, 'Running both versions…');
      timer = setTimeout(() => requestAnimationFrame(() => { timer = setTimeout(() => { if (!cancelled) runBoth(i); }, 0); }), 30);
    });
    return b;
  }

  function schedule() { cancelAnimationFrame(frame); frame = requestAnimationFrame(drawPair); }

  /** Draw both plots in the room the sheet gives them, with the same label
   *  width and rate scale, so they compare by eye. One legend serves both. */
  function drawPair() {
    if (cancelled || !scope.plotResult) return;
    const live = [pa, pb].filter((p) => p.run?.result);
    const size = (p) => [Math.max(240, Math.floor(p.plot.clientWidth)), Math.max(90, Math.floor(p.plot.clientHeight))];
    const draw = (p, o = {}) => { const [W, H] = size(p); return scope.plotResult({ W, H, result: p.run.result, test, level, build: p.build, parts, ids: scope.resolveShow?.(p.build, test.scope?.show), ...o }); };
    try {
      const first = live.map((p) => draw(p));
      const L = Math.max(...first.map((q) => q.L)), his = first.map((q) => q.hi).filter((x) => x != null);
      const hi = his.length ? Math.max(...his) : undefined;
      if (first.length && scope.legendEls) fill(pa.legend, ...scope.legendEls(first[first.length - 1]));
      live.forEach((p) => fill(p.plot, draw(p, { L, hi }).svg));
    } catch (e) { console.error(e); for (const p of live) fill(p.plot, h('div', { class: 'empty' }, `Could not draw: ${e.message}`)); }
  }

  function stop() { cancelled = true; clearTimeout(timer); cancelAnimationFrame(frame); ro?.disconnect(); ro = null; }
  return { cancel: stop };
}
