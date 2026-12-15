// The level screen. One grid the height of the window: the brief on the left
// (with a rail slot that stands in for it: parts, synapse, inspector, drugs,
// hint, attempts, rules, timescales, full test), the bench top right and the
// instrument (scope) below it. Wires them to the store and the playback clock,
// and handles keyboard shortcuts.
import { h, fill, icon } from './dom.js';
import { state, on, edit, commit, undo, redo, select, run, newId, referenceScoreLater, countScore, ruleName, persist } from './store.js';
import { levelRec, completeStatement, recordExperiment } from '../game/save.js';
import { createCanvas } from './canvas.js';
import { renderBrief, partsPanel, drugsPanel, rulesPanel, fullTestPanel, placeableParts, hasInfoParts } from './palette.js';
import { synapsePopover, inspector, allowedReceptors, fixedStrength } from './inspector.js';
import { createScope, resolveShow } from './scope.js';
import { renderRuler } from './ruler.js';
import { attemptsPanel, hintsPanel } from './sidebar.js';
import { openDebrief } from './debrief.js';
import { nextLevel, levelStatus, lockReason } from './progress.js';
import * as theme from './theme.js';
import { givenDrugs, drugEntry } from './drugs.js';

// Pieces that may not exist yet in every checkout: feature-detected.
const playback = await import('./playback.js').catch(() => null);
const targets = await import('./targets.js').catch(() => null);

const views = {};
async function loadView(id) {
  if (!(id in views)) views[id] = import(`./views/${id}.js`).catch((e) => { console.error(`view ${id}:`, e); return null; });
  return views[id];
}

const RAIL_TITLE = { parts: 'Parts', synapse: 'New synapse', inspector: 'Selected', drugs: 'Drugs', hint: 'Hints',
  attempts: 'Attempts and score', rules: 'House rules', timescales: 'Timescales', fulltest: 'Full test' };

/** Toolbar button: icon plus a label that hides when the toolbar is narrow. */
function tb(ico, label, attrs = {}) {
  return h('button', { class: 'tbtn', type: 'button', title: label, ...attrs }, ico ? icon(ico) : null, h('span', { class: 'lbl' }, label));
}

export function mountLevel(root, app) {
  const lv = state.level, P = state.src.parts;
  const placeable = placeableParts(lv, P);
  const drugIds = (lv.palette?.drugs || []).filter((id) => P[id]);

  // ---------- DOM ----------
  const briefMain = h('div', { class: 'brief-main' });
  const railBack = h('button', { class: 'tbtn back', type: 'button', title: 'Back to the brief (Esc)' }, icon('back'), h('span', { class: 'lbl' }, 'Back'));
  const railTitle = h('h2');
  const railBody = h('div', { class: 'rail-body' });
  const rail = h('div', { class: 'rail', hidden: true, role: 'region', 'aria-label': 'Side panel' }, h('div', { class: 'rail-head' }, railBack, railTitle), railBody);
  const brief = h('aside', { class: 'brief' }, briefMain, rail);

  const status = h('div', { class: 'status', role: 'status', 'aria-live': 'polite', hidden: true });
  const canvasWrap = h('div', { class: 'canvas-wrap' });
  const countsTool = h('span', { class: 'counts' });
  const countsKey = h('span', { class: 'counts' });
  const keyRuler = h('button', { class: 'tbtn', type: 'button' }, icon('ruler'), 'Timescales');
  const benchKey = h('div', { class: 'bench-key' }, keyRuler, h('span', { class: 'spacer' }), countsKey);
  const drawing = h('div', { class: 'drawing' }, canvasWrap, benchKey);

  const wireBtn = tb('wire', 'Wire', { 'data-tool': 'wire', title: 'Wire: drag from one cell to another (W)' });
  const moveBtn = tb('move', 'Move', { 'data-tool': 'move', title: 'Move: drag cells to rearrange (M)' });
  const addBtn = placeable.length ? tb('plus', 'Add cell', { title: 'Add a cell from the parts list' }) : null;
  const drugBtn = drugIds.length ? tb('drug', 'Drugs', { title: 'Give or withdraw drugs' }) : null;
  const undoBtn = tb('undo', 'Undo', { title: 'Undo (Ctrl+Z)' });
  const redoBtn = tb('redo', 'Redo', { title: 'Redo (Ctrl+Shift+Z)' });
  const moreBtn = h('button', { class: 'tbtn square', type: 'button', title: 'More', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('more'));
  const menu = h('div', { class: 'menu', role: 'menu', hidden: true });
  const more = h('div', { class: 'more' }, moreBtn, menu);
  const runBtn = h('button', { class: 'tbtn primary', type: 'button', title: 'Run tests (Ctrl+Enter)', 'data-act': 'run' });
  const tally = h('span', { class: 'tally' });
  const debriefBtn = h('button', { class: 'tbtn primary', type: 'button', 'data-act': 'debrief', hidden: true }, 'Debrief', icon('arrow'));
  const action = h('div', { class: 'action' }, tally, runBtn, debriefBtn);
  const tools = h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'Bench tools' },
    wireBtn, moveBtn, addBtn || drugBtn ? h('span', { class: 'sep' }) : null, addBtn, drugBtn,
    h('span', { class: `sep${drugBtn ? '' : ' draw'}` }), undoBtn, redoBtn, more, countsTool, h('span', { class: 'spacer' }), action);
  // tools that only make sense with the drawing on screen (hidden while the scope is shown alone)
  for (const el of [wireBtn, moveBtn, addBtn, tools.querySelector('.sep')]) el?.classList.add('draw');
  const bench = h('section', { class: 'bench canvas-panel', 'aria-label': 'Bench' }, tools, status, drawing);
  const instrument = h('section', { class: 'instrument scope-panel', 'aria-label': 'Scope' });
  const main = h('main', { class: 'level' }, brief, bench, instrument);
  fill(root, main);

  let modal = null, running = false, runTimer = null, dead = false, refCancel = () => {};
  let railKind = null, railReturn = null, armed = null, expanded = false;
  const ports = () => Object.fromEntries(state.build.nodes.filter((n) => n.port).map((n) => [n.port, n.id]));
  const shown = (i) => (state.scopeShow[i] ??= resolveShow(state.build, lv.tests[i]?.scope?.show));
  // Cells the test itself puts on the scope (targets' `show`): the scope always draws these.
  function testShows(i) {
    try { return targets?.describeTargets?.(lv, i, state.build)?.show || []; } catch { return []; }
  }
  /** What the scope actually draws for test i: the player's list plus the test's own, cells that exist. */
  function onScope(i) {
    const ids = [...shown(i)];
    for (const id of testShows(i)) if (!ids.includes(id)) ids.push(id);
    const r = state.out?.tests?.[i]?.result;
    return ids.filter((id) => state.build.nodes.some((n) => n.id === id) || r?.nodes?.[id]);
  }
  const result = () => (state.out && !state.stale ? state.out.tests?.[state.viewTest]?.result : null);

  // ---------- status line (replaces toasts over the circuit) ----------
  function setStatus(text, kind = 'refuse') {
    status.hidden = !text;
    status.className = `status ${kind}`;
    fill(status, text ? [icon(kind === 'refuse' ? 'cross' : 'hint'), h('span', null, text)] : null);
    if (text && kind === 'refuse') { status.classList.remove('shake'); void status.offsetWidth; status.classList.add('shake'); }
    if (expanded) fitExpand();
  }
  function refuse(err) {
    if (!err) return false;
    const name = ruleName(err.rule);
    setStatus(name ? `Refused · ${name}: ${err.text}` : `Refused: ${err.text}`);
    canvas.render();
    return true;
  }

  // ---------- canvas ----------
  const canvas = createCanvas(canvasWrap, {
    parts: () => P,
    level: lv,
    build: () => state.build,
    selection: () => state.selection,
    isScoped: (id) => !!state.out && onScope(state.viewTest).includes(id),
    finalWeights: () => {
      const r = result(); const out = {};
      for (const [id, e] of Object.entries(r?.edges || {})) if (e?.w?.length) { const w0 = e.w[0] || 1; out[id] = e.w[e.w.length - 1] / w0; }
      return out;
    },
    onNodeClick: (id) => select({ kind: 'node', id }),
    onEdgeClick: (id) => select({ kind: 'edge', id }),
    onBlank: () => { if (railKind === 'inspector' || railKind === 'synapse') closeRail(); if (state.selection) select(null); },
    onMove: (id, x, y) => refuse(edit((b) => { const n = b.nodes.find((q) => q.id === id); n.x = x; n.y = y; })),
    onWire: (from, to, at) => openSynapse(from, to, at),
    canWire,
    onRefuse: (text) => setStatus(text),
    onTool: () => syncTool(),
    onGesture: () => { if (!status.hidden) setStatus(null); },
    steadySources,
  });

  /** Inputs the viewed test drives with independent trains (one per wire): lit steadily in playback. */
  function steadySources() {
    const ins = lv.tests[state.viewTest]?.stimulus?.inputs;
    if (!ins) return null;
    const drive = (v) => (Array.isArray(v) ? v : [v]).some((sp) => sp?.kind === 'drive');
    return new Set(state.build.nodes.filter((n) => drive(n.port && ins[n.port] != null ? ins[n.port] : ins[n.id])).map((n) => n.id));
  }

  /** Why a synapse from -> to would be refused, or null if some allowed receptor passes. */
  function canWire(fromId, toId) {
    const B = state.build, from = B.nodes.find((n) => n.id === fromId), to = B.nodes.find((n) => n.id === toId);
    if (!from || !to) return null;
    const allowed = allowedReceptors(P, lv, from);
    if (!allowed.length) return (lv.palette?.receptors || []).length ? `${from.label || P[from.type]?.name || 'This cell'} has no synapse it may make here.` : 'This job has no synapses to place.';
    const before = new Set(state.src.validate(lv, B).map((e) => e.text));
    let first = null;
    for (const receptor of allowed) {
      const probe = JSON.parse(JSON.stringify(B));
      probe.edges.push({ id: '__probe', from: fromId, to: toId, receptor, strength: fixedStrength(lv) ?? 2, delay: lv.palette?.delays?.[0] ?? 1, stp: 'none', rule: 'none' });
      const fresh = state.src.validate(lv, probe).filter((e) => !before.has(e.text));
      if (!fresh.length) return null;
      first ??= fresh[0];
    }
    const name = ruleName(first.rule);
    return name ? `${name}: ${first.text}` : first.text;
  }

  const hasTools = typeof canvas.setTool === 'function' && (lv.palette?.receptors || []).length > 0;
  wireBtn.hidden = moveBtn.hidden = !hasTools;
  if (!hasTools) tools.querySelector('.sep')?.remove();
  for (const b of [wireBtn, moveBtn]) b.addEventListener('click', () => { canvas.setTool?.(b.dataset.tool); syncTool(); });
  function syncTool() {
    const t = canvas.getTool?.();
    for (const b of [wireBtn, moveBtn]) { const on = b.dataset.tool === t; b.classList.toggle('chosen', on); b.setAttribute('aria-pressed', String(on)); }
  }

  function openSynapse(fromId, toId, at) {
    const from = state.build.nodes.find((n) => n.id === fromId), to = state.build.nodes.find((n) => n.id === toId);
    if (!allowedReceptors(P, lv, from).length && !(lv.palette?.receptors || []).length) { setStatus('This job has no synapses to place.'); return; }
    // the old popover positions itself in `host`; give it a scratch one and mount it in the rail
    const scratch = h('div');
    const el = synapsePopover({ parts: P, level: lv, from, to, host: scratch, at: at || { x: 0, y: 0 },
      onCancel: () => closeRail(),
      onCreate: (spec) => {
        const id = newId('e');
        const err = edit((b) => b.edges.push({ id, from: fromId, to: toId, ...spec }));
        railKind = null; closeRail();
        if (!refuse(err)) select({ kind: 'edge', id });
      } });
    if (!el) return;
    el.style.left = el.style.top = '';
    openRail('synapse', el, null);
    (el.querySelector('.chip') || el.querySelector('button'))?.focus();
  }

  // ---------- placing parts: drag from the parts list, or pick one and click the bench ----------
  function arm(type) { armed = armed === type ? null : type; canvasWrap.classList.toggle('placing', !!armed); if (!armed) canvas.showGhost?.(null); }
  function place(type, client) {
    const p = canvas.toCanvas(client);
    if (!p) return;
    const id = newId('n');
    const err = edit((b) => b.nodes.push({ id, type, x: Math.round(p.x), y: Math.round(p.y) }));
    // with the parts list open, stay in it for the next placement
    if (!refuse(err) && railKind !== 'parts') select({ kind: 'node', id });
  }
  canvasWrap.addEventListener('pointerdown', (e) => {
    if (!armed || e.button !== 0 || e.target.closest?.('g.node, g.edge') || nearNode(e)) return;
    e.preventDefault(); e.stopPropagation();
    place(armed, { x: e.clientX, y: e.clientY });
  }, true);
  // a press on or next to a cell is the canvas's own (select, wire, move), not a placement
  function nearNode(e) {
    return state.build.nodes.some((n) => { const c = canvas.toClient?.(n.x, n.y); return c && Math.hypot(c.x - e.clientX, c.y - e.clientY) < 30; });
  }
  canvasWrap.addEventListener('pointermove', (e) => { if (armed) canvas.showGhost?.(armed, { x: e.clientX, y: e.clientY }); });
  canvasWrap.addEventListener('pointerleave', () => { if (armed) canvas.showGhost?.(null); });

  function deleteSelection() {
    const sel = state.selection;
    if (!sel) return;
    if (sel.kind === 'node') {
      const n = state.build.nodes.find((q) => q.id === sel.id);
      if (n?.fixed) { setStatus('That part belongs to the job and cannot be removed.', 'info'); return; }
      if (refuse(edit((b) => { b.nodes = b.nodes.filter((q) => q.id !== sel.id); b.edges = b.edges.filter((e) => e.from !== sel.id && e.to !== sel.id); }))) return;
    } else {
      // only synapses the level marks fixed are the job's; other starting synapses are the player's to change
      if ((lv.start?.edges || []).some((e) => e.id === sel.id && e.fixed)) { setStatus('That synapse belongs to the job and cannot be removed.', 'info'); return; }
      if (refuse(edit((b) => { b.edges = b.edges.filter((e) => e.id !== sel.id); }))) return;
    }
    select(null);
  }

  function toggleScope(id) {
    const list = shown(state.viewTest);
    const k = list.indexOf(id);
    if (k >= 0) list.splice(k, 1); else list.push(id);
    scope.render(); canvas.render(); syncInspector();
  }

  // ---------- rail ----------
  const BUILDERS = {
    parts: () => partsPanel({ parts: P, level: lv, canvas: () => canvas, onPlace: place, armed: () => armed, onArm: arm }),
    drugs: () => drugsPanel({ parts: P, level: lv, build: () => state.build, onToggle: toggleDrug, onDose: setDose }),
    hint: () => hintsPanel({ level: lv, hints: () => state.hints, onHint: moreHint }),
    attempts: () => attemptsPanel(sideCtx),
    rules: () => rulesPanel({ level: lv, chapters: state.src.chapters }),
    timescales: () => h('div', { class: 'ruler-panel' }),
    fulltest: () => fullTestPanel({ level: lv, out: state.out, stale: state.stale, describe, viewTest: state.viewTest, onPickTest: pickTest }),
  };
  function openRail(kind, content, returnFocus) {
    if (railKind === 'parts' && kind !== 'parts' && armed) arm(null);
    const same = railKind === kind;
    const top = same ? railBody.scrollTop : 0;
    railKind = kind;
    if (!same) railReturn = returnFocus === undefined ? document.activeElement : returnFocus;
    fill(railTitle, RAIL_TITLE[kind] || kind);
    fill(railBody, content ?? BUILDERS[kind]?.() ?? null);
    rail.dataset.kind = kind;
    rail.hidden = false; briefMain.hidden = true;
    brief.classList.add('railed');
    if (kind === 'timescales') drawRuler();
    railBody.scrollTop = top;
    syncToolbar();
    if (!same && returnFocus !== null && !['inspector', 'synapse'].includes(kind)) railBack.focus({ preventScroll: true });
  }
  function closeRail() {
    if (!railKind) return;
    const kind = railKind;
    railKind = null;
    if (armed) arm(null);
    rail.hidden = true; briefMain.hidden = false; brief.classList.remove('railed');
    fill(railBody);
    delete rail.dataset.kind;
    if (kind === 'inspector' && state.selection) select(null);
    const back = railReturn; railReturn = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
    syncToolbar();
  }
  /** Open a builder kind, or close it if it is already open. */
  function toggleRail(kind, from) { if (railKind === kind) closeRail(); else openRail(kind, undefined, from ?? document.activeElement); }
  function refreshRail() { if (railKind && BUILDERS[railKind]) openRail(railKind); }
  function drawRuler() { const host = railBody.querySelector('.ruler-panel'); if (host) renderRuler(host, { parts: P, level: lv, build: state.build }); }
  railBack.addEventListener('click', closeRail);

  /** The inspector follows the selection, except while a new synapse is being set up. */
  function syncInspector() {
    if (railKind === 'synapse') return;
    const el = state.selection ? inspector({ parts: P, level: lv, build: state.build, sel: state.selection,
      canScope: !!state.out, scoped: (id) => onScope(state.viewTest).includes(id),
      pinned: (id) => !shown(state.viewTest).includes(id) && testShows(state.viewTest).includes(id),
      onEdit: (fn) => refuse(edit(fn)),
      onDelete: deleteSelection,
      onToggleScope: (id) => toggleScope(id),
      onClose: () => closeRail() }) : null;
    if (el) {
      el.style.left = el.style.top = '';
      // the inspector's own heading becomes the rail's title (Back closes it, so its × goes)
      const head = el.querySelector(':scope > .title');
      head?.querySelector('.x')?.remove();
      head?.remove();
      openRail('inspector', el, railKind === 'inspector' ? undefined : null);
      if (head) fill(railTitle, ...head.childNodes);
    }
    else if (railKind === 'inspector') closeRail();
  }

  // ---------- drugs ----------
  // build.drugs entries are 'id' (standard dose) or { id, dose }: see drugs.js
  function toggleDrug(id) {
    refuse(edit((b) => {
      const list = givenDrugs(b), k = list.findIndex((d) => d.id === id);
      if (k >= 0) list.splice(k, 1); else list.push({ id, dose: 1 });
      b.drugs = list.map((d) => drugEntry(d.id, d.dose));
    }));
  }
  function setDose(id, dose) {
    refuse(edit((b) => { b.drugs = givenDrugs(b).map((d) => drugEntry(d.id, d.id === id ? dose : d.dose)); }));
  }

  // ---------- brief, hints, attempts ----------
  function describe(i, before) {
    try { return targets?.describeTargets?.(lv, i, state.build, before ? undefined : state.out?.tests?.[i]) || null; } catch (e) { console.error('describeTargets:', e); return null; }
  }
  function pickTest(i) {
    state.viewTest = i; scope.render(); canvas.render(); briefView.render();
    if (railKind === 'fulltest') refreshRail();
  }
  function moreHint() {
    state.hints = Math.min((lv.hints || []).length, state.hints + 1);
    levelRec(state.save, lv.id).hints = state.hints; persist();
    briefView.render(); if (railKind === 'hint') refreshRail();
  }
  const briefView = renderBrief(briefMain, {
    parts: P, level: lv, chapters: state.src.chapters,
    out: () => state.out, stale: () => state.stale, running: () => running, viewTest: () => state.viewTest,
    describe, hints: () => state.hints, onPickTest: pickTest, onRail: toggleRail,
  });
  const sideCtx = {
    parts: P, level: lv, rec: () => levelRec(state.save, lv.id),
    score: () => (state.out?.score && !state.stale ? state.out.score : { ...countScore(lv, state.build), energy: null }),
    refScore: () => state.refScore[lv.id] ?? (lv.reference ? { ...countScore(lv, lv.reference), energy: null } : null),
    solved: () => levelRec(state.save, lv.id).solved,
    onReveal: () => debrief(),
  };

  // ---------- playback clock and scope ----------
  const clock = playback?.createPlayback?.() || null;
  const scope = createScope(instrument, {
    parts: P, level: lv, build: () => state.build, out: () => state.out, stale: () => state.stale,
    viewTest: () => state.viewTest, shown, running: () => running,
    clock,
    labels: () => theme.nodeLabels?.(state.build, P),
    onExpand: (on) => { expanded = !!on; fitExpand(); },
    onPickRow: (id) => { if (state.build.nodes.some((n) => n.id === id)) { state.selection = { kind: 'node', id }; canvas.render(); } },
    onPickTest: (i) => pickTest(i),
    view: (box, res) => loadView(lv.view).then((mod) => mod?.render(box, { level: lv, test: lv.tests[state.viewTest], result: state.stale ? null : res?.result, ports: ports() })),
  });
  const offClock = clock?.subscribe?.((frame) => { if (state.out && !state.stale) canvas.paintAt?.(result(), frame); }) || (() => {});

  // ---------- expanded scope ----------
  // Expanded, the scope takes most of the height but the drawing keeps DRAWING_MIN px.
  // Where that would leave the scope under half the height, Expand shows the scope alone:
  // the bench keeps its toolbar (Run, tally, Debrief) and the expand button reads Restore.
  const DRAWING_MIN = 216;
  function fitExpand() {
    main.classList.toggle('expanded', expanded);
    let only = false;
    if (expanded) {
      const top = bench.getBoundingClientRect().top;
      const chrome = Math.ceil((status.hidden ? tools : status).getBoundingClientRect().bottom - top) + 4;
      const avail = main.clientHeight, benchMin = chrome + DRAWING_MIN;
      only = avail - benchMin < avail / 2;
      main.style.setProperty('--bench-min', `${benchMin}px`);
    } else main.style.removeProperty('--bench-min');
    const was = main.classList.contains('scope-only');
    main.classList.toggle('scope-only', only);
    const b = instrument.querySelector('[data-act=expand]');
    if (b) {
      const title = !expanded ? 'Expand signals' : only ? 'Restore the circuit drawing' : 'Shrink signals';
      b.title = title; b.setAttribute('aria-label', title);
      b.classList.toggle('restore', only);
      b.querySelector('.lbl')?.remove();
      if (only) b.append(h('span', { class: 'lbl' }, 'Restore'));
    }
    // the drawing comes back at its new size
    if (was && !only) requestAnimationFrame(() => { if (!dead) canvas.render(); });
  }
  const roMain = new ResizeObserver(() => { if (expanded) fitExpand(); });
  roMain.observe(main);

  // ---------- debrief ----------
  function debrief() {
    if (dead) return;
    clock?.pause?.();
    modal?.close();
    const nx = nextLevel(state.src.levels, lv.id);
    const status = nx ? levelStatus(state.src.chapters, state.save, state.unlockAll) : {};
    // the score of the bench only if it has just passed; otherwise the saved best
    const fresh = !!(state.out?.pass && !state.stale && state.out.score);
    modal = openDebrief({ onClose: () => { modal = null; }, level: lv, parts: P, fresh,
      score: fresh ? state.out.score : levelRec(state.save, lv.id).best, ref: state.refScore[lv.id],
      done: (id) => !!state.save.notebook[id],
      onComplete: (id) => { completeStatement(state.save, id); const ok = persist(true); app.refreshTop(); return ok; },
      runTest: state.src.runTest, m: state.src.m,
      onExperiment: (r) => { recordExperiment(state.save, lv.id, lv.experiment.id, r); const ok = persist(true); app.refreshTop(); return ok; },
      next: nx, nextLocked: nx ? lockReason(state.src.chapters, status, nx.id) : null,
      onNext: () => app.openLevel(nx.id), onMap: () => app.show('map'), onNotebook: () => app.show('notebook') });
  }

  // ---------- running ----------
  // Runs block the page, so the button first shows "Running…" and the browser
  // paints it; FT.run() (tools) calls doRun directly and gets the output back.
  function startRun() {
    if (running || dead) return;
    setStatus(null);
    // the diagnosis shows in the brief: a parts list or inspector left open would hide it
    if (railKind && railKind !== 'fulltest') { railReturn = null; closeRail(); }
    running = true; clock?.pause?.();
    syncToolbar(); briefView.render(); scope.render();
    const go = () => { runTimer = null; if (!dead) doRun(true); };
    if (document.hidden) { runTimer = setTimeout(go, 0); return; }
    runTimer = setTimeout(() => requestAnimationFrame(() => { runTimer = setTimeout(go, 0); }), 0);
  }

  function doRun(fromPlayer = false) {
    running = true; syncToolbar();
    let out;
    try { ({ out } = run()); } finally { running = false; }
    renderAll();
    if (out.errors?.length) refuse(out.errors[0]);
    briefView.revealResults();
    if (fromPlayer && !out.errors?.length) scope.play?.();
    // the brain's score needs its own simulation: do it after this result is on screen
    if (out.pass && state.refScore[lv.id] === undefined) {
      refCancel();
      refCancel = referenceScoreLater(lv, () => { if (!dead && railKind === 'attempts') refreshRail(); });
    }
    return out;
  }

  // ---------- rendering ----------
  function syncToolbar() {
    const sc = countScore(lv, state.build), max = lv.palette?.max || {};
    const n = (k, cap, one, many) => `${k}${cap != null ? `/${cap}` : ''} ${(cap ?? k) === 1 ? one : many}`;
    const text = [placeable.length || sc.cells ? n(sc.cells, max.cells, 'cell', 'cells') : null,
      hasTools || sc.edges ? n(sc.edges, max.edges, 'synapse', 'synapses') : null].filter(Boolean).join(' · ');
    countsTool.textContent = countsKey.textContent = text;
    undoBtn.disabled = !state.past.length; redoBtn.disabled = !state.future.length;
    addBtn?.classList.toggle('chosen', railKind === 'parts');
    if (drugBtn) {
      drugBtn.classList.toggle('chosen', railKind === 'drugs');
      const n = givenDrugs(state.build).length;
      drugBtn.querySelector('.count')?.remove();
      if (n) drugBtn.append(h('span', { class: 'count' }, String(n)));
    }
    keyRuler.classList.toggle('chosen', railKind === 'timescales');
    const out = state.out, fresh = out && !state.stale && !out.errors?.length;
    const passN = fresh ? out.tests.filter((t) => t.pass).length : 0;
    const solved = !!(fresh && out.pass);
    debriefBtn.hidden = !solved;
    runBtn.disabled = running;
    runBtn.classList.toggle('primary', !solved);
    runBtn.classList.toggle('running', running);
    fill(runBtn, icon('play'), h('span', { class: 'lbl' }, running ? 'Running…' : solved ? 'Run again' : 'Run tests'));
    tally.className = `tally${solved ? ' ok' : fresh ? ' bad' : ''}`;
    fill(tally, solved ? [icon('check'), `${passN} passed`] : fresh ? `${passN} of ${out.tests.length} passed` : null);
  }

  function renderAll() {
    syncToolbar();
    canvas.render(); scope.render(); briefView.render();
    if (railKind === 'inspector' || railKind === 'synapse') syncInspector(); else refreshRail();
  }

  const off = on((what) => {
    if (state.screen !== 'level' || what === 'savefail' || dead) return;
    if (what === 'select') { canvas.render(); syncInspector(); return; }
    if (what === 'result' && running) return;     // doRun redraws once the run is done
    if (what === 'build') {
      setStatus(null);
      if (state.out && state.stale) { clock?.pause?.(); canvas.paintAt?.(null, null); }
    }
    renderAll();
  });

  // ---------- menu ----------
  function closeMenu() { menu.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); }
  function openMenu() {
    const item = (ico, label, fn, attrs = {}) => {
      const b = h('button', { class: 'mi', type: 'button', role: 'menuitem', ...attrs }, icon(ico), label);
      b.addEventListener('click', () => { closeMenu(); fn(b); });
      return b;
    };
    fill(menu,
      item('clear', 'Clear the bench', () => { commit(JSON.parse(JSON.stringify(lv.start)), { check: false }); state.selection = null; renderAll(); }, { title: 'Start again from the job’s parts' }),
      !placeable.length && hasInfoParts(lv, P) ? item('parts', 'Parts list', () => toggleRail('parts', moreBtn)) : null,
      item('ruler', 'Timescales', () => toggleRail('timescales', moreBtn)),
      item('check', 'Full test readouts', () => toggleRail('fulltest', moreBtn)),
      item('play', 'Run again', () => startRun(), { title: 'Ctrl+Enter' }));
    menu.hidden = false; moreBtn.setAttribute('aria-expanded', 'true');
    menu.querySelector('.mi')?.focus();
  }
  moreBtn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  const onDocDown = (e) => { if (!menu.hidden && !more.contains(e.target)) closeMenu(); };
  document.addEventListener('pointerdown', onDocDown);

  undoBtn.addEventListener('click', () => { undo(); });
  redoBtn.addEventListener('click', () => { redo(); });
  runBtn.addEventListener('click', startRun);
  debriefBtn.addEventListener('click', debrief);
  addBtn?.addEventListener('click', () => toggleRail('parts', addBtn));
  drugBtn?.addEventListener('click', () => toggleRail('drugs', drugBtn));
  keyRuler.addEventListener('click', () => toggleRail('timescales', keyRuler));

  const onKey = (e) => {
    if (state.screen !== 'level' || document.querySelector('.modal-back')) return;
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') { e.preventDefault(); startRun(); }
    else if (mod && (e.key === 'z' || e.key === 'Z') && e.shiftKey) { e.preventDefault(); redo(); }
    else if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
    else if (mod && e.key === 'y') { e.preventDefault(); redo(); }
    else if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteSelection(); }
    else if (e.key === 'Escape') {
      if (!menu.hidden) { closeMenu(); moreBtn.focus(); }
      else if (armed) { arm(null); refreshRail(); }
      else if (railKind) closeRail();
      else if (state.selection) select(null);
      else setStatus(null);
    }
  };
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => { if (railKind === 'timescales') drawRuler(); });
  ro.observe(railBody);

  syncTool();
  renderAll();
  return {
    run: () => doRun(false),
    openRail: (kind, content, returnFocus) => (content ? openRail(kind, content, returnFocus) : toggleRail(kind, returnFocus)),
    closeRail,
    pause: () => clock?.pause?.(),
    frame: () => clock?.frame?.() ?? null,
    destroy() {
      dead = true;
      off(); offClock(); document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDocDown); ro.disconnect(); roMain.disconnect();
      clearTimeout(runTimer); refCancel(); modal?.close(); scope.destroy?.(); clock?.destroy?.(); canvas.destroy?.();
    },
  };
}
