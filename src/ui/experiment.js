// The experiment step of the debrief (DESIGN.md §5): predict, then see.
// The player picks an answer; both the brain's version (level.reference) and the
// altered build (experiment.build) are run on one of the level's tests and shown
// one above the other. Right or wrong, the observation goes into the notebook.
import { h, fill } from './dom.js';
import { plotResult, readoutEls, legendEls, resolveShow } from './scope.js';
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
 * Show the experiment in `box` (the modal). ctx: { level, parts, runTest, m, onRecord({picked, right}), onDone(), doneLabel, onLater() }
 * Returns { cancel } so a closed modal stops a pending run.
 */
export function experimentStep(box, ctx) {
  const { level, parts } = ctx;
  const exp = level.experiment;
  const test = level.tests?.[exp.test ?? 0] || level.tests?.[0];
  let cancelled = false, timer = null;
  const changed = exp.label || describeChange(level.reference, exp.build, parts, level.palette?.doses);

  const opts = h('div', { class: 'exp-opts', role: 'radiogroup' });
  const status = h('div', { class: 'exp-status dim' }, 'Pick what you think will happen. Then the experiment runs.');
  const stage = h('div', { class: 'exp-stage' });
  const later = h('button', { class: 'btn', type: 'button' }, 'Later');
  later.addEventListener('click', () => ctx.onLater());
  const go = h('button', { class: 'btn go', type: 'button', disabled: true }, ctx.doneLabel);
  go.addEventListener('click', () => ctx.onDone());
  const btns = (exp.options || []).map((o, i) => {
    const b = h('button', { class: 'exp-opt', type: 'button', role: 'radio', 'data-opt': i }, o);
    b.addEventListener('click', () => pick(i));
    return b;
  });
  opts.append(...btns);

  fill(box,
    h('div', { class: 'kicker' }, 'Experiment · predict, then look'),
    h('h2', null, exp.question),
    h('div', { class: 'exp-change' }, h('span', { class: 'kicker' }, 'Changed'), ' ', changed),
    opts, status, stage,
    h('div', { class: 'actions' }, later, go));
  box.classList.add('wide');
  btns[0]?.focus();

  function pick(i) {
    if (btns.some((b) => b.disabled)) return;
    btns.forEach((b, k) => { b.disabled = true; b.classList.toggle('picked', k === i); b.setAttribute('aria-checked', k === i); });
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
    // room for the rows the test shows; drawPair trims this if the modal would scroll
    const nShow = resolveShow(level.reference, test.scope?.show).length;
    const learns = (level.reference.edges || []).some((e) => e.rule && e.rule !== 'none');
    const need = 110 + nShow * 12 + (learns ? 60 : 0);
    const H = Math.round(Math.max(need, Math.min(260, (window.innerHeight - 470) / 2)));
    const pa = panel("The brain's version", a, level.reference, H, 'ref'), pb = panel(`Changed: ${changed}`, b, exp.build, H, 'alt');
    fill(stage, pa.el, pb.el);
    drawPair(pa, pb);
    fill(status,
      right ? h('span', { class: 'ok' }, `Your prediction was right: ${exp.options[i]}.`)
        : h('span', null, h('span', { class: 'bad' }, `You predicted “${exp.options[i]}”.`), ` In fact: ${exp.options[exp.answer]}.`),
      ran ? h('span', { class: `small ${saved ? 'dim' : 'bad'}` }, saved ? ' Saved to your notebook ✓' : ' Added to your notebook, but this browser would not save it.') : null,
      ran && exp.after ? h('p', { class: 'exp-after' }, exp.after) : null,
      ran ? null : h('p', { class: 'exp-after' }, h('span', { class: 'bad' }, 'The experiment did not run, so it is not in your notebook yet. '), retryBtn(i)));
    go.disabled = false; go.focus();
  }

  function retryBtn(i) {
    const b = h('button', { class: 'btn small', type: 'button' }, 'Run it again');
    b.addEventListener('click', () => {
      fill(stage); fill(status, h('span', { class: 'runningline' }, 'Running both versions…'));
      timer = setTimeout(() => requestAnimationFrame(() => { timer = setTimeout(() => { if (!cancelled) runBoth(i); }, 0); }), 30);
    });
    return b;
  }

  function panel(title, run, build, H, cls) {
    const box2 = h('div', { class: `exp-panel ${cls}` });
    const head = h('div', { class: 'exp-head' }, title);
    const plot = h('div', { class: 'exp-plot', style: { height: `${H}px` } });
    // every readout, scrolling beside the plot if there are more than fit
    const ro = h('div', { class: 'readouts', style: { maxHeight: `${H}px` } }, ...readoutEls(readoutsFor(exp, run, level, test, build, ctx.m || {}, portsOf)));
    const leg = h('div', { class: 'legend' });
    box2.append(head, h('div', { class: 'exp-body' }, plot, ro), leg);
    if (!run.result) plot.append(h('div', { class: 'empty' }, `This version did not run: ${run.fail?.text || 'no result'}`));
    return { el: box2, plot, ro, leg, run, build, H };
  }

  /** Draw both plots with the same label width and scale, so they compare by eye.
   *  One legend serves both. If the modal would scroll, the plots give up height
   *  (down to about three quarters of what they asked for) so it fits. */
  function drawPair(pa, pb) {
    requestAnimationFrame(() => {
      if (cancelled) return;
      const live = [pa, pb].filter((p) => p.run.result);
      const draw = (p, o = {}) => plotResult({ W: p.plot.clientWidth || 600, H: p.H, result: p.run.result, test, level, build: p.build, parts, ids: resolveShow(p.build, test.scope?.show), ...o });
      try {
        const first = live.map((p) => draw(p));
        const L = Math.max(...first.map((q) => q.L)), his = first.map((q) => q.hi).filter((x) => x != null);
        const hi = his.length ? Math.max(...his) : undefined;
        if (first.length) fill(pb.leg, ...legendEls(first[first.length - 1]));
        const over = box.scrollHeight - box.clientHeight;
        if (over > 0) for (const p of [pa, pb]) {
          p.H = Math.max(Math.min(p.H, 120), Math.round(p.H * 0.74), p.H - Math.ceil(over / 2));
          p.plot.style.height = `${p.H}px`; p.ro.style.maxHeight = `${p.H}px`;
        }
        live.forEach((p) => p.plot.append(draw(p, { L, hi }).svg));
      } catch (e) { console.error(e); for (const p of live) p.plot.append(h('div', { class: 'empty' }, `Could not draw: ${e.message}`)); }
    });
  }

  return { cancel() { cancelled = true; clearTimeout(timer); } };
}
