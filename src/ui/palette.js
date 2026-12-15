// Left column: job card, house rules in force, parts palette and part cards.
// ctx: { parts, level, chapters, build(), onPlace(type, clientXY), onToggleDrug(id), canvas, testStatus() }
import { h, s, fill } from './dom.js';
import { C, glyphIcon, tauText, shortName, receptorColour } from './theme.js';
import { partCard, partColourClass } from './partcard.js';
import { ruleText } from './progress.js';
import { STP } from './inspector.js';
import { givenDrugs } from './drugs.js';

const PLACEABLE = new Set(['cell', 'population', 'modulator']);
const SECTION = { cells: 'Cells', receptors: 'Synapses', channels: 'Channels', rules: 'Plasticity rules', drugs: 'Drugs' };

export function renderLeft(col, ctx) {
  const { level, parts } = ctx;
  const jobTests = h('div', { class: 'tests-list' });
  const job = h('section', { class: 'panel' },
    h('h3', null, 'Job card', h('span', { class: 'sub' }, `· ${level.id} ${level.title}`)),
    h('div', { class: 'job' }, h('span', { class: 'client' }, level.client), level.job),
    jobTests);

  const rules = h('section', { class: 'panel' }, h('h3', null, 'House rules'), houseRules(ctx), levelRules(level));
  const cardSlot = h('div', { class: 'pcard' });
  const list = h('div', { class: 'list scroll' });
  const partsPanel = h('section', { class: 'panel parts' }, list);
  fill(col, job, rules, partsPanel);

  let shown = null;
  const setCard = (id) => {
    shown = id;
    for (const el of list.querySelectorAll('.part')) el.classList.toggle('sel', el.dataset.id === shown);
    fill(cardSlot, shown ? partCard(parts, shown) : null);
  };
  const showCard = (id) => setCard(shown === id ? null : id);

  function draw() {
    fill(list);
    const pal = level.palette || {};
    const keys = ['cells', 'receptors', 'channels', 'rules', ...Object.keys(pal).filter((k) => !['cells', 'receptors', 'channels', 'rules', 'drugs', 'max', 'stp', 'delays', 'maps', 'doses'].includes(k) && Array.isArray(pal[k])), 'drugs'];
    for (const k of keys) {
      const ids = (pal[k] || []).filter((id) => typeof id === 'string');
      if (!ids.length) continue;
      const head = h('div', { class: 'h3' }, SECTION[k] || k, k === 'receptors' ? h('span', { class: 'sub' }, '(decay over 250 ms)') : null,
        k === 'drugs' ? h('span', { class: 'sub' }, '(act everywhere)') : null);
      list.append(head);
      for (const id of ids) list.append(item(k, id));
      if (k === 'receptors' && pal.stp) {
        // short-term plasticity is a setting on a synapse, not a part: list what each choice does
        const kinds = STP.filter(([v]) => v !== 'none' && (pal.stp === true || (Array.isArray(pal.stp) && pal.stp.includes(v))));
        list.append(h('div', { class: 'h3' }, 'Short-term change', h('span', { class: 'sub' }, '(set on a synapse)')),
          ...kinds.map(([v, label, , text, blurb]) => h('div', { class: 'part stp', 'data-stp': v, title: text },
            h('div', { class: 't' }, h('b', null, label), h('span', null, blurb)))));
      }
    }
    list.append(cardSlot);
    list.append(h('div', { class: 'help' }, 'Drag a part onto the canvas. Drag from a cell’s small handle to another cell to make a synapse. Click a part for its card.'));
    if (shown) setCard(shown);
  }

  function item(section, id) {
    const p = parts[id] || { name: id };
    const cls = partColourClass(parts, id);
    if (section === 'drugs') {
      const on = givenDrugs(ctx.build()).some((d) => d.id === id);
      const el = h('div', { class: `part toggle${on ? ' on' : ''}`, 'data-id': id, title: 'Click to give or withdraw' },
        h('span', { class: 'box' }), h('div', { class: 't' }, h('b', { class: 'mod' }, p.name), h('span', null, p.blurb || '')), h('span', { class: 'tau' }, tauText(p)));
      el.addEventListener('click', () => { ctx.onToggleDrug(id); setCard(id); });
      return el;
    }
    if (p.kind === 'receptor') {
      const el = h('div', { class: 'part rec', 'data-id': id },
        h('div', { class: 't' }, h('b', { class: `n ${cls}` }, `${shortName(p)} ${tauText(p)}`), h('span', null, p.blurb || '')),
        decayCurve(p));
      el.addEventListener('click', () => showCard(id));
      return el;
    }
    const placeable = PLACEABLE.has(p.kind) && section !== 'channels' && section !== 'rules';
    const el = h('div', { class: `part${placeable ? ' drag' : ''}`, 'data-id': id, 'data-part': id },
      placeable ? glyphIcon(parts, id, 24) : null,
      h('div', { class: 't' }, h('b', { class: cls }, p.name || id), h('span', null, p.blurb || '')),
      p.tau != null && !placeable ? h('span', { class: 'tau' }, tauText(p)) : null);
    if (placeable) dragToPlace(el, id, ctx, () => showCard(id));
    else el.addEventListener('click', () => showCard(id));
    return el;
  }

  draw();
  return {
    redraw: draw,
    /** Match the drug switches to the build (after undo, Clear, the bar above the canvas). */
    syncDrugs() {
      const given = new Set(givenDrugs(ctx.build()).map((d) => d.id));
      for (const el of list.querySelectorAll('.part.toggle')) el.classList.toggle('on', given.has(el.dataset.id));
    },
    showCard(id) { setCard(id); cardSlot.scrollIntoView?.({ block: 'nearest' }); },
    setTestStatus(statuses) {
      fill(jobTests, ...level.tests.map((t, i) => h('span', { class: statuses?.[i] ?? '' }, t.name)));
    },
  };
}

function houseRules(ctx) {
  const n = ctx.level.chapterN;
  const chs = ctx.chapters.filter((c) => c.chapter?.rule && (n == null || c.chapter.n <= n));
  if (!chs.length) return h('div', { class: 'dim', style: { fontSize: '12px' } }, 'None yet.');
  const lines = chs.map((c) => {
    const el = h('div', { class: `rule${c.chapter.n === n ? ' new' : ' old'}`, title: ruleText(c.chapter) }, h('span', { class: 'n' }, c.chapter.n), ruleText(c.chapter));
    el.addEventListener('click', () => el.classList.toggle('open'));
    return el;
  });
  const box = h('div', { class: 'rules' }, ...lines);
  // with the level's own rules as well, the earlier chapters' rules fold into
  // one line, so the parts list below keeps its room
  const old = chs.filter((c) => c.chapter.n !== n);
  if (old.length > 1 && old.length + 1 + levelRuleLines(ctx.level).length > 5) {
    const ns = old.map((c) => c.chapter.n);
    const fold = h('div', { class: 'rule fold', role: 'button', tabindex: 0, title: 'Show the earlier rules' });
    const set = (open) => { box.classList.toggle('folded', !open); fill(fold, h('span', { class: 'n' }, `${ns[0]}–${ns.at(-1)}`), open ? 'Hide the earlier rules ▴' : 'Earlier rules still apply ▾'); };
    fold.addEventListener('click', () => set(box.classList.contains('folded')));
    fold.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fold.click(); } });
    box.prepend(fold);
    set(false);
  }
  return box;
}

// The level's own rules (level.rules): named ones with their short text, a rule
// function by its `label` (else a plain fallback). One line each; click to open.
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
function levelRules(level) {
  const lines = levelRuleLines(level);
  if (!lines.length) return null;
  return h('div', { class: 'rules here' }, h('div', { class: 'here-h' }, 'This level'), ...lines.map(({ name, text }) => {
    const full = name ? `${name}. ${text}` : text;
    const el = h('div', { class: 'rule', title: full }, name ? h('b', null, `${name}. `) : null, text);
    el.addEventListener('click', () => el.classList.toggle('open'));
    return el;
  }));
}

/** Tiny decay curve exp(-t/tau) over a fixed 250 ms window. */
function decayCurve(p) {
  const w = 76, hh = 22, col = receptorColour(p);
  const svg = s('svg', { width: w, height: hh, class: 'icon' });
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

/** Pointer-drag a palette part onto the canvas; a plain click calls onClick. */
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
      ctx.canvas().showGhost(type, over ? { x: e.clientX, y: e.clientY } : null);
    };
    const end = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel);
      ctx.canvas().showGhost(null);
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
