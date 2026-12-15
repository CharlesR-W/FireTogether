// The brief (left column of the level screen): chapter and level, title, client,
// the full job, the rule in force, the tests with their targets and results, and
// House rules and Hint at the foot. Also the content of the rail kinds that come
// from the level's data: the parts list, drugs, house rules in full and the full
// test readouts. level.js mounts those in its rail.
import { h, s, fill, icon } from './dom.js';
import { C, glyphIcon, tauText, shortName, receptorColour } from './theme.js';
import { partCard, partColourClass } from './partcard.js';
import { ruleText } from './progress.js';
import { STP } from './inspector.js';
import { givenDrugs, levelDoses, doseLabel, drugText } from './drugs.js';

const PLACEABLE = new Set(['cell', 'population', 'modulator']);
const SECTION = { cells: 'Cells', receptors: 'Synapses', channels: 'Channels', rules: 'Plasticity rules', drugs: 'Drugs', maps: 'Maps' };
const NOT_PARTS = ['cells', 'receptors', 'channels', 'rules', 'drugs', 'max', 'stp', 'delays', 'maps', 'doses'];

/** Palette sections in display order, as [key, ids]. */
function sections(level) {
  const pal = level.palette || {};
  const keys = ['cells', 'receptors', 'channels', 'rules', ...Object.keys(pal).filter((k) => !NOT_PARTS.includes(k) && Array.isArray(pal[k]))];
  return keys.map((k) => [k, (pal[k] || []).filter((id) => typeof id === 'string')]).filter(([, ids]) => ids.length);
}
/** Part ids the player can place on the bench. */
export function placeableParts(level, parts) {
  return sections(level).filter(([k]) => k !== 'channels' && k !== 'rules')
    .flatMap(([, ids]) => ids).filter((id) => PLACEABLE.has(parts[id]?.kind));
}
/** True when the level lists parts that are not placed (channels, receptors, rules). */
export function hasInfoParts(level, parts) {
  return sections(level).some(([, ids]) => ids.some((id) => !PLACEABLE.has(parts[id]?.kind)));
}

// ---------- the brief ----------

/**
 * ctx: { parts, level, chapters, out(), stale(), running(), viewTest(), describe(i) -> {rows}|null,
 *        hints(), onPickTest(i), onRail(kind, from) }
 * Returns { render(), revealResults() }.
 */
export function renderBrief(col, ctx) {
  const { level, chapters } = ctx;
  const chapter = chapters.find((c) => c.chapter?.n === level.chapterN)?.chapter;
  const head = h('div', { class: 'brief-head' },
    h('div', { class: 'kicker' }, h('span', { class: 'id' }, level.id), chapter?.title ? [h('i'), chapter.title] : null),
    h('h1', null, level.title),
    level.client ? h('div', { class: 'client' }, level.client) : null);
  const results = h('section', { class: 'results', 'aria-live': 'polite' });
  // once there are results the job and rule fold to a short summary; Full job opens them
  const job = h('p', { class: 'job' }, level.job);
  const rule = operativeRule(level, chapters);
  const jobToggle = h('button', { class: 'link jobmore', type: 'button', hidden: true, 'aria-expanded': 'false' }, 'Full job');
  const jobBox = h('div', { class: 'jobbox' }, job, h('div', { class: 'rule-row' }, rule, jobToggle));
  let jobOpen = false;
  jobToggle.addEventListener('click', () => { jobOpen = !jobOpen; foldJob(); edges(); });
  const body = h('div', { class: 'brief-body' }, jobBox, results);
  // an edge fades only when there is more beyond it, so nothing looks cut at rest
  const edges = () => {
    body.classList.toggle('scrolled', body.scrollTop > 2);
    body.classList.toggle('more-below', body.scrollHeight - body.clientHeight - body.scrollTop > 2);
  };
  body.addEventListener('scroll', edges, { passive: true });
  new ResizeObserver(edges).observe(body);
  const rulesBtn = h('button', { class: 'tbtn', type: 'button' }, icon('rules'), 'House rules');
  rulesBtn.addEventListener('click', () => ctx.onRail('rules', rulesBtn));
  const hintBtn = h('button', { class: 'tbtn', type: 'button' });
  hintBtn.addEventListener('click', () => ctx.onRail('hint', hintBtn));
  const foot = h('div', { class: 'brief-foot' }, rulesBtn, hintBtn);
  fill(col, head, body, foot);

  // which result row is open: reset to the first failing row for each new run or test
  let openKey = null, openRow = null;

  function render() {
    const n = (level.hints || []).length, shown = ctx.hints();
    hintBtn.hidden = !n;
    fill(hintBtn, icon('hint'), 'Hint', shown ? h('span', { class: 'count' }, `${shown}/${n}`) : null);
    drawResults();
    foldJob();
    edges();
  }

  function foldJob() {
    const folded = !!(ctx.out() || ctx.running()) && !jobOpen;
    jobBox.classList.toggle('folded', folded);
    jobToggle.textContent = jobOpen ? 'Less' : 'Full job';
    jobToggle.setAttribute('aria-expanded', String(jobOpen));
    // the link only shows when folding actually hides something
    jobToggle.hidden = !jobOpen && !(folded && [job, rule].some((el) => el && el.scrollHeight > el.clientHeight + 2));
  }

  function drawResults() {
    const out = ctx.out(), stale = ctx.stale();
    if (ctx.running()) { fill(results, h('h2', null, 'Tests'), h('p', { class: 'note running' }, 'Running the tests…')); return; }
    if (!out || (stale && !out.errors?.length)) {
      // before a run (or after an edit): the tests, each with its target when there is one,
      // and the selected test's targets when there are several
      const sel = ctx.viewTest();
      const targetsOf = (i) => (ctx.describe(i, true)?.rows || []).filter((r) => r.target != null && r.target !== '');
      const many = targetsOf(sel);
      fill(results, h('h2', null, 'Tests'),
        stale ? h('p', { class: 'stale' }, 'Circuit changed. Run again.') : null,
        h('div', { class: 'tlist' }, ...level.tests.map((t, i) => {
          const rows = targetsOf(i);
          const one = rows.length === 1 ? rows[0] : null;
          const b = h('button', { class: `trow${i === sel ? ' on' : ''}`, type: 'button', title: 'Show this test on the scope', 'aria-pressed': String(i === sel) },
            h('span', { class: 'tn' }, cap(t.name)),
            one ? h('span', { class: 'tt', title: `${cap(one.label)}: ${one.target}` }, keepUnits(compactTarget(one.target))) : null);
          b.addEventListener('click', () => ctx.onPickTest(i));
          return b;
        })),
        many.length > 1 ? readings(many, { key: `pre|${sel}`, results: false }) : null);
      return;
    }
    if (out.errors?.length) {
      fill(results, h('h2', null, 'Tests'), h('p', { class: 'verdict fail' }, icon('cross'), h('span', null, 'Not run. ', out.errors[0].text)));
      return;
    }
    const i = ctx.viewTest(), t = level.tests[i], res = out.tests?.[i];
    if (!res) { fill(results); return; }
    const full = h('button', { class: 'link', type: 'button' }, 'Full test');
    full.addEventListener('click', () => ctx.onRail('fulltest', full));
    const passN = out.tests.filter((x) => x.pass).length;
    fill(results,
      h('div', { class: 'rhead' }, h('h2', null, h('span', { class: res.pass ? 'ok' : 'bad' }, icon(res.pass ? 'check' : 'cross')), cap(t?.name ?? res.name)), full),
      out.tests.length > 1 ? h('div', { class: 'tally' }, `Test ${i + 1} of ${out.tests.length} · ${passN} passed`) : null,
      res.fail ? h('p', { class: 'verdict fail' }, res.fail.text) : null,
      readings(rowsFor(ctx, i, res), { key: res, results: true }));
  }

  /** Compact result rows; one may be open to show its explanation. */
  function readings(rows, { key, results: withResults }) {
    if (key !== openKey) {
      openKey = key;
      const bad = rows.find((r) => r.ok === false && hasMore(r, withResults));
      openRow = bad ? bad.label : null;
    }
    return table(rows, { results: withResults, open: openRow, onToggle: (label) => {
      openRow = openRow === label ? null : label;
      drawResults();
      const btn = [...results.querySelectorAll('.rd.more')].find((b) => b.dataset.label === label);
      btn?.focus({ preventScroll: true });
      // an opened row shows its explanation whole
      if (btn && openRow === label) bringIntoView(btn.closest('.rdw'), [btn.closest('.rdw')]);
      edges();
    } });
  }

  /**
   * Scroll the brief (never the page) so that `el` shows whole, and the stretch from
   * the first of `froms` that fits down to it, starting at that element's top so no
   * half-cut line shows above; if `el` is taller than the view, its top shows.
   */
  function bringIntoView(el, froms = []) {
    if (!el) return;
    const b = body.getBoundingClientRect(), cs = getComputedStyle(body);
    const v0 = b.top + (parseFloat(cs.paddingTop) || 0), v1 = b.bottom - (parseFloat(cs.paddingBottom) || 0);
    const r = el.getBoundingClientRect();
    let d = Math.max(0, r.bottom - v1);          // the end of the row's explanation shows
    d = Math.min(d, r.top - v0);                 // without pushing the row's own top out
    let cut = false;   // an earlier (higher) element would show cut off at the top
    for (const from of froms) {
      if (!from) continue;
      const top = from.getBoundingClientRect().top;
      if (top - d >= v0) { if (cut) d = top - v0; break; }       // in view: start cleanly at it
      if (r.bottom - (top - v0) <= v1) { d = top - v0; break; }   // the stretch fits: start at its top
      cut = true;
    }
    if (Math.abs(d) < 1) return;
    // land on the top of a block, so the brief never opens on a half-cut line
    if (d > 0) {
      const tops = [...body.querySelectorAll(':scope > *, .results > *, .rdw')]
        .map((x) => x.getBoundingClientRect().top - v0).filter((t) => t >= d - 1 && t <= r.top - v0 + 1);
      if (tops.length) d = Math.min(...tops);
    }
    body.scrollTop += d;
    edges();
  }

  /** Bring the results, down to the first miss and its explanation, into view inside the brief. */
  function revealResults() {
    const bad = results.querySelector('.rd.bad')?.closest('.rdw') || results.querySelector('.verdict.fail') || results;
    bringIntoView(bad, [results, results.querySelector('.verdict.fail'), bad]);
  }

  render();
  return { render, revealResults };
}

const cap = (x) => (x ? String(x)[0].toUpperCase() + String(x).slice(1) : '');

/** Rows for test i: from describeTargets when available, else the test's own readouts. */
function rowsFor(ctx, i, res) {
  const d = ctx.describe(i);
  if (d?.rows?.length) return d.rows;
  return (res?.readouts || []).map((r) => ({ label: r.label, value: r.value, ok: r.ok }));
}

// ---------- result rows ----------

/** Keep a number and its unit together ("18 Hz" never splits across lines). */
const keepUnits = (x) => String(x ?? '').replace(/(\d)\s+(Hz|ms|mV|s|%|×|days?|spikes?)(?![\w])/g, '$1 $2');

/** A target in a few characters for the one-line row: "75 Hz or less" becomes "≤75 Hz". The full text shows when the row opens. */
export function compactTarget(t) {
  let x = String(t ?? '').replace(/\s*\([^)]*\)\s*$/, '');
  const num = String.raw`(\d[\d.,]*(?:\s?(?:Hz|ms|mV|%|s))?)`;
  x = x.replace(new RegExp(`${num} or less`, 'g'), '≤$1').replace(new RegExp(`${num} or more`, 'g'), '≥$1')
    .replace(new RegExp(String.raw`\b(?:below|under) ${num}`, 'g'), '<$1').replace(new RegExp(String.raw`\b(?:above|over) ${num}`, 'g'), '>$1');
  return x;
}

const shown = (r) => r.short || cap(r.label);
/** Whether opening a row shows anything the one-line form does not. */
function hasMore(r, withResults) {
  return !!(r.detail || (r.short && r.short.toLowerCase() !== String(r.label).toLowerCase()) || (r.target && compactTarget(r.target) !== r.target) || (withResults && r.shortValue && r.shortValue !== r.value));
}

/**
 * The measure, target and result of each row on one line, with a pass or fail mark.
 * A row with more to say (its explanation, its full name or target) opens on click;
 * one at a time. opts: { results, open: label|null, onToggle(label) }
 */
function table(rows, opts = {}) {
  if (!rows.length) return null;
  const withResults = opts.results !== false;
  const hasTarget = rows.some((r) => r.target != null && r.target !== '');
  const cols = `${hasTarget ? ' has-target' : ''}${withResults ? ' has-result' : ''}`;
  const list = h('div', { class: `readings${cols}`, role: 'list' },
    h('div', { class: 'rd rd-head', 'aria-hidden': 'true' },
      h('span', { class: 'm' }, 'Measure'), hasTarget ? h('span', { class: 't' }, 'Target') : null, withResults ? h('span', { class: 'v' }, 'Result') : null));
  for (const r of rows) {
    const state = !withResults ? '' : r.ok === false ? ' bad' : r.ok === true ? ' good' : '';
    const all = opts.open === '*';
    const more = hasMore(r, withResults), open = more && (all || opts.open === r.label);
    const btn = more && !all;
    const val = r.value == null || r.value === '' ? '—' : String(r.shortValue ?? r.value);
    // a long result (or a long target and result together) takes its own line under the measure
    const tgt = compactTarget(r.target ?? '');
    const long = tgt.length > 13 || (withResults && (val.length > 14 || tgt.length + val.length > 17));
    const line = h(btn ? 'button' : 'div', { class: `rd${state}${open ? ' open' : ''}${long ? ' long' : ''}${btn ? ' more' : ''}`,
      type: btn ? 'button' : null, 'aria-expanded': btn ? String(open) : null, 'data-label': r.label, title: btn && !open ? 'Show what this measures' : null },
      h('span', { class: 'm' }, r.colour ? h('i', { class: 'rd-key', 'aria-hidden': 'true', style: { background: r.colour } }) : null, shown(r)),
      hasTarget ? h('span', { class: 't' }, keepUnits(tgt)) : null,
      withResults ? h('span', { class: 'v' }, keepUnits(val)) : null,
      withResults ? h('span', { class: 'mk', 'aria-label': r.ok === false ? 'missed' : r.ok === true ? 'met' : '' }, r.ok === false ? icon('cross') : r.ok === true ? icon('check') : null) : null);
    if (btn) line.addEventListener('click', () => opts.onToggle?.(r.label));
    const detail = open ? h('div', { class: 'rd-detail' },
      r.short && r.short.toLowerCase() !== String(r.label).toLowerCase() ? h('p', { class: 'full' }, cap(r.label)) : null,
      r.target && compactTarget(r.target) !== r.target ? h('p', null, h('span', { class: 'k' }, 'Target '), r.target) : null,
      withResults && r.shortValue && r.shortValue !== r.value ? h('p', null, h('span', { class: 'k' }, 'Result '), String(r.value)) : null,
      r.detail ? h('p', null, r.detail) : null) : null;
    list.append(h('div', { class: 'rdw', role: 'listitem' }, line, detail));
  }
  return list;
}

/** The rule that matters on this level: its own rules, else its chapter's. In full. */
function operativeRule(level, chapters) {
  const own = levelRuleLines(level);
  if (own.length) return h('div', { class: 'rule' }, ...own.map(({ name, text }) => h('p', null, name ? h('b', null, `${name}. `) : null, text)));
  const ch = chapters.find((c) => c.chapter?.n === level.chapterN)?.chapter;
  if (!ch?.rule) return null;
  const text = ruleText(ch), k = text.indexOf('. ');
  return h('div', { class: 'rule' }, h('p', null, k > 0 ? [h('b', null, text.slice(0, k + 1)), text.slice(k + 1)] : text));
}

// The level's own rules (level.rules): named ones with their short text, a rule
// function by its `label` (else a plain fallback).
const LEVEL_RULE = {
  'inputs-excite': ['Long wires excite', () => 'Input lines may only excite. To inhibit, excite a local interneuron.'],
  weights: ['No one sets the weights', (lv) => `Every new synapse starts at strength ${lv.palette?.strength ?? 1}. Learning rules change it.`],
};
export function levelRuleLines(level) {
  return (level.rules || []).map((r) => {
    if (typeof r === 'function') return { name: null, text: r.label || 'This level allows only some connections; a refused one says why.' };
    const [name, text] = LEVEL_RULE[r] || [String(r), () => ''];
    return { name, text: text(level) };
  });
}

// ---------- rail: house rules ----------

/** Every chapter rule so far, then this level's own, all in full. ctx: { level, chapters } */
export function rulesPanel({ level, chapters }) {
  const n = level.chapterN;
  const chs = chapters.filter((c) => c.chapter?.rule && (n == null || c.chapter.n <= n));
  const own = levelRuleLines(level);
  return h('div', { class: 'rules-panel' },
    chs.length ? null : h('p', { class: 'note' }, 'No house rules yet.'),
    ...chs.map((c) => h('div', { class: `hrule${c.chapter.n === n ? ' new' : ''}` },
      h('div', { class: 'k' }, `Chapter ${c.chapter.n}`, c.chapter.title ? ` · ${c.chapter.title}` : ''), h('p', null, ruleText(c.chapter)))),
    own.length ? h('h3', null, 'This level') : null,
    ...own.map(({ name, text }) => h('div', { class: 'hrule new' }, h('p', null, name ? h('b', null, `${name}. `) : null, text))));
}

// ---------- rail: full test ----------

/** All tests with every readout, the verdict and the window drawn. ctx: { level, out, stale, describe(i), viewTest, onPickTest(i) } */
export function fullTestPanel(ctx) {
  const { level, out } = ctx;
  const el = h('div', { class: 'fulltest' });
  if (!out || out.errors?.length) el.append(h('p', { class: 'note' }, out ? `Not run: ${out.errors[0].text}` : 'Not run yet. Press Run tests (Ctrl+Enter).'));
  if (ctx.stale) el.append(h('p', { class: 'stale' }, 'Circuit changed since this run. Run again.'));
  level.tests.forEach((t, i) => {
    const res = out?.tests?.[i];
    const win = t.scope?.window;
    const dur = res?.result?.duration ?? t.stimulus?.duration;
    const head = h('button', { class: `trow${i === ctx.viewTest ? ' on' : ''}`, type: 'button', title: 'Show this test on the scope' },
      res ? h('span', { class: res.pass ? 'ok' : 'bad' }, icon(res.pass ? 'check' : 'cross')) : null, h('span', { class: 'tn' }, cap(t.name)));
    head.addEventListener('click', () => ctx.onPickTest(i));
    el.append(h('section', { class: 'ft' }, head,
      dur ? h('div', { class: 'tally' }, win && win[1] > win[0] ? `Runs ${fmtMs(dur)}. The scope opens on ${fmtMs(win[0], true)}–${fmtMs(win[1])}.` : `Runs ${fmtMs(dur)}.`) : null,
      res?.fail ? h('p', { class: 'verdict fail' }, res.fail.text) : null,
      res ? table(rowsFor({ describe: ctx.describe }, i, res), { open: '*' }) : null,
      res?.pass && !(res.readouts || []).length ? h('p', { class: 'note' }, 'Passed.') : null));
  });
  return el;
}
function fmtMs(ms, bare) {
  if (!Number.isFinite(ms)) return '';
  if (ms >= 86400e3) return `${+(ms / 86400e3).toFixed(1)}${bare ? '' : ' days'}`;
  if (ms >= 2000) return `${+(ms / 1000).toFixed(1)}${bare ? '' : ' s'}`;
  return `${Math.round(ms)}${bare ? '' : ' ms'}`;
}

// ---------- rail: parts ----------

/**
 * The parts list. Placeable parts: drag onto the bench, or click to pick one and
 * then click an empty point. Others (receptors, channels, rules) show their card.
 * ctx: { parts, level, canvas(), onPlace(type, clientXY), armed(), onArm(type) }
 */
export function partsPanel(ctx) {
  const { level, parts } = ctx;
  const cardSlot = h('div', { class: 'pcard' });
  const list = h('div', { class: 'plist' });
  let shown = null;
  const setCard = (id) => {
    shown = shown === id ? null : id;
    for (const el of list.querySelectorAll('.part')) el.classList.toggle('sel', el.dataset.id === shown || el.dataset.part === ctx.armed?.());
    fill(cardSlot, shown ? partCard(parts, shown) : null);
  };
  const pal = level.palette || {};
  const secs = sections(level);
  const place = secs.filter(([k]) => k !== 'channels' && k !== 'rules').flatMap(([, ids]) => ids).filter((id) => PLACEABLE.has(parts[id]?.kind));
  if (place.length) {
    list.append(h('p', { class: 'note' }, 'Drag a cell onto the bench, or click one and then click where it goes.'));
    for (const id of place) list.append(item(id, true));
  }
  for (const [k, ids] of secs) {
    const info = ids.filter((id) => !PLACEABLE.has(parts[id]?.kind) || k === 'channels' || k === 'rules');
    if (!info.length) continue;
    list.append(h('h3', null, SECTION[k] || k, k === 'receptors' ? h('span', { class: 'sub' }, 'decay over 250 ms') : null,
      k === 'receptors' ? h('span', { class: 'sub' }, '· chosen when you make a synapse') : k === 'channels' ? h('span', { class: 'sub' }, '· fitted to a cell: select it') : null));
    for (const id of info) list.append(item(id, false));
    if (k === 'receptors' && pal.stp) {
      const kinds = STP.filter(([v]) => v !== 'none' && (pal.stp === true || (Array.isArray(pal.stp) && pal.stp.includes(v))));
      list.append(h('h3', null, 'Short-term change', h('span', { class: 'sub' }, '· set on a synapse')),
        ...kinds.map(([v, label, , text, blurb]) => h('div', { class: 'part stp', 'data-stp': v, title: text },
          h('div', { class: 't' }, h('b', null, label), h('span', null, blurb)))));
    }
  }
  list.append(cardSlot);

  function item(id, placeable) {
    const p = parts[id] || { name: id };
    const cls = partColourClass(parts, id);
    if (p.kind === 'receptor') {
      const el = h('button', { class: 'part rec', type: 'button', 'data-id': id },
        h('div', { class: 't' }, h('b', { class: `n ${cls}` }, `${shortName(p)} `, h('span', { class: 'tau' }, tauText(p))), h('span', null, p.blurb || '')),
        decayCurve(p));
      el.addEventListener('click', () => setCard(id));
      return el;
    }
    const el = h(placeable ? 'div' : 'button', { class: `part${placeable ? ' drag' : ''}`, 'data-id': id, 'data-part': placeable ? id : null,
      type: placeable ? null : 'button', role: placeable ? 'button' : null, tabindex: placeable ? 0 : null,
      'aria-pressed': placeable ? String(ctx.armed?.() === id) : null },
      placeable ? glyphIcon(parts, id, 26) : null,
      h('div', { class: 't' }, h('b', { class: cls }, p.name || id), h('span', null, p.blurb || '')),
      p.tau != null ? h('span', { class: 'tau' }, tauText(p)) : null);
    if (placeable) {
      const pick = () => { ctx.onArm(id); for (const x of list.querySelectorAll('.part.drag')) { const on = ctx.armed() === x.dataset.part; x.classList.toggle('sel', on); x.setAttribute('aria-pressed', String(on)); } fill(cardSlot, partCard(parts, id)); };
      dragToPlace(el, id, ctx, pick);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      if (ctx.armed?.() === id) el.classList.add('sel');
    } else el.addEventListener('click', () => setCard(id));
    return el;
  }
  return list;
}

/** Tiny decay curve exp(-t/tau) over a fixed 250 ms window. */
function decayCurve(p) {
  const w = 64, hh = 20, col = receptorColour(p);
  const svg = s('svg', { width: w, height: hh, class: 'icon curve' });
  svg.append(s('line', { x1: 0, y1: hh - 1, x2: w, y2: hh - 1, stroke: C.line }));
  if (p.tau == null) return svg;
  const pts = [`0,${hh - 1}`];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * 250;
    pts.push(`${((i / 40) * w).toFixed(1)},${(hh - 1 - (hh - 3) * Math.exp(-t / p.tau)).toFixed(1)}`);
  }
  svg.append(s('polyline', { points: pts.join(' '), fill: 'none', stroke: col, 'stroke-width': 1.6 }));
  return svg;
}

/** Pointer-drag a palette part onto the bench; a plain click calls onClick. */
function dragToPlace(el, type, ctx, onClick) {
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const x0 = ev.clientX, y0 = ev.clientY;
    let floating = null;
    const move = (e) => {
      if (!floating && Math.hypot(e.clientX - x0, e.clientY - y0) < 4) return;
      if (!floating) { floating = glyphIcon(ctx.parts, type, 26); Object.assign(floating.style, { position: 'fixed', pointerEvents: 'none', zIndex: 40, opacity: 0.85 }); document.body.append(floating); }
      floating.style.left = `${e.clientX - 13}px`; floating.style.top = `${e.clientY - 13}px`;
      const over = ctx.canvas().toCanvas({ x: e.clientX, y: e.clientY });
      floating.style.visibility = over ? 'hidden' : 'visible';
      ctx.canvas().showGhost?.(type, over ? { x: e.clientX, y: e.clientY } : null);
    };
    const end = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel);
      ctx.canvas().showGhost?.(null);
      floating?.remove();
    };
    const up = (e) => {
      if (e.pointerId !== ev.pointerId) return;
      end();
      if (!floating) { onClick(); return; }
      ctx.onPlace(type, { x: e.clientX, y: e.clientY });
    };
    // a cancelled gesture places nothing
    const cancel = (e) => { if (e.pointerId === ev.pointerId) end(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
  });
}

// ---------- rail: drugs ----------

/** "antagonist · D2": what a drug does and where, from its params. */
function drugWhat(P, p) {
  const tx = { da: 'dopamine', ne: 'noradrenaline', '5ht': 'serotonin', ach: 'acetylcholine', glu: 'glutamate', gaba: 'GABA', nav: 'sodium channels' };
  const cls = p.params?.class === 'pam' ? 'booster' : p.params?.class || '';
  const onReceptor = ['agonist', 'antagonist', 'pam'].includes(p.params?.class);
  const tg = (p.params?.targets || []).map((t) => (onReceptor && P[t] ? shortName(P[t]) : tx[t] || (P[t] ? shortName(P[t]) : t))).join(', ');
  return [cls, tg].filter(Boolean).join(' · ');
}

/** Drugs on offer: switches, with dose choices for a given drug. ctx: { parts, level, build(), onToggle(id), onDose(id, dose) } */
export function drugsPanel(ctx) {
  const { parts: P, level: lv } = ctx;
  const ids = (lv.palette?.drugs || []).filter((id) => P[id]);
  const given = new Map(givenDrugs(ctx.build()).map((d) => [d.id, d.dose]));
  const doses = levelDoses(lv);
  return h('div', { class: 'drugs-panel' },
    h('p', { class: 'note' }, 'A drug acts everywhere it finds its target, for the whole of every test.'),
    ...ids.map((id) => {
      const p = P[id], on = given.has(id), dose = given.get(id);
      const b = h('button', { class: `drug${on ? ' on' : ''}`, type: 'button', 'data-drug': id, 'aria-pressed': String(on),
        title: `Click to ${on ? 'withdraw' : 'give'}` },
        h('span', { class: 'box' }), h('span', { class: 't' }, h('b', null, on ? drugText(p.name, dose, doses) : p.name),
          h('span', { class: 'cls' }, drugWhat(P, p)), p.blurb ? h('span', { class: 'bl' }, p.blurb) : null),
        p.tau != null || p.tauLabel ? h('span', { class: 'tau' }, tauText(p)) : null);
      b.addEventListener('click', () => ctx.onToggle(id));
      const chips = on && doses ? h('div', { class: 'doses', role: 'radiogroup', 'aria-label': `${p.name} dose` }, ...doses.map((x) => {
        const c = h('button', { class: `dose${x === dose ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(x === dose), 'data-dose': x,
          title: `${p.name} at ${x === 1 ? 'the standard dose' : `${x} times the standard dose`}` }, doseLabel(x, doses));
        c.addEventListener('click', () => ctx.onDose(id, x));
        return c;
      })) : null;
      return h('div', { class: 'drug-group' }, b, chips, p.card ? h('details', null, h('summary', null, 'More about it'), h('p', null, p.card)) : null);
    }));
}
