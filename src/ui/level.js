// The level screen: wires the palette, canvas, inspector, scope, ruler and
// sidebar to the store, and handles keyboard shortcuts.
import { h, fill, toast } from './dom.js';
import { state, on, edit, commit, undo, redo, select, run, newId, referenceScoreLater, countScore, ruleName, persist } from './store.js';
import { levelRec, completeStatement, recordExperiment } from '../game/save.js';
import { createCanvas } from './canvas.js';
import { renderLeft } from './palette.js';
import { synapsePopover, inspector, allowedReceptors } from './inspector.js';
import { createScope, resolveShow } from './scope.js';
import { renderRuler } from './ruler.js';
import { createSidebar } from './sidebar.js';
import { openDebrief } from './debrief.js';
import { nextLevel } from './progress.js';
import { shortName } from './theme.js';
import { givenDrugs, drugEntry, levelDoses, doseLabel, drugText } from './drugs.js';

const views = {};
async function loadView(id) {
  if (!(id in views)) views[id] = import(`./views/${id}.js`).catch((e) => { console.error(`view ${id}:`, e); return null; });
  return views[id];
}

/** "antagonist · D2": what a drug does and where, from its params. */
function drugWhat(P, p) {
  const tx = { da: 'dopamine', ne: 'noradrenaline', '5ht': 'serotonin', ach: 'acetylcholine', glu: 'glutamate', gaba: 'GABA', nav: 'sodium channels' };
  const cls = p.params?.class === 'pam' ? 'booster' : p.params?.class || '';
  const onReceptor = ['agonist', 'antagonist', 'pam'].includes(p.params?.class);
  const tg = (p.params?.targets || []).map((t) => (onReceptor && P[t] ? shortName(P[t]) : tx[t] || (P[t] ? shortName(P[t]) : t))).join(', ');
  return [cls, tg].filter(Boolean).join(' · ');
}

export function mountLevel(root, app) {
  const lv = state.level, P = state.src.parts;
  const left = h('div', { class: 'col left' });
  const right = h('div', { class: 'col right' });
  const canvasWrap = h('div', { class: 'canvas-wrap' });
  const counts = h('span', { class: 'sub' });
  const undoBtn = h('button', { class: 'btn small', type: 'button', title: 'Undo (Ctrl+Z)' }, 'Undo');
  const redoBtn = h('button', { class: 'btn small', type: 'button', title: 'Redo (Ctrl+Shift+Z)' }, 'Redo');
  const resetBtn = h('button', { class: 'btn small', type: 'button', title: 'Start again from the job’s parts' }, 'Clear');
  const runBtn = h('button', { class: 'btn go', type: 'button', title: 'Ctrl+Enter', 'data-act': 'run' }, '▶ Run tests');
  const drugBar = h('div', { class: 'drugbar' });
  const canvasPanel = h('section', { class: 'panel canvas-panel' },
    h('div', { class: 'panel-head' }, h('h3', null, 'Build canvas', counts), resetBtn, undoBtn, redoBtn, runBtn), drugBar, canvasWrap);
  const scopePanel = h('section', { class: 'panel scope-panel' });
  const rulerPanel = h('section', { class: 'panel ruler-panel' });
  const centre = h('div', { class: 'col centre' }, canvasPanel, scopePanel, rulerPanel);
  fill(root, h('main', { class: 'level' }, left, centre, right));

  const ports = () => Object.fromEntries(state.build.nodes.filter((n) => n.port).map((n) => [n.port, n.id]));
  const shown = (i) => (state.scopeShow[i] ??= resolveShow(state.build, lv.tests[i]?.scope?.show));
  const result = () => (state.out && !state.stale ? state.out.tests?.[state.viewTest]?.result : null);

  // ---------- canvas ----------
  let float = null;
  const closeFloat = () => { float?.remove(); float = null; };
  const canvas = createCanvas(canvasWrap, {
    parts: () => P,
    build: () => state.build,
    selection: () => state.selection,
    isScoped: (id) => !!state.out && shown(state.viewTest).includes(id),
    finalWeights: () => {
      const r = result(); const out = {};
      for (const [id, e] of Object.entries(r?.edges || {})) if (e?.w?.length) { const w0 = e.w[0] || 1; out[id] = e.w[e.w.length - 1] / w0; }
      return out;
    },
    onNodeClick: (id) => {
      if (state.out) toggleScope(id, true);
      select({ kind: 'node', id });
    },
    onEdgeClick: (id) => select({ kind: 'edge', id }),
    onBlank: () => { closeFloat(); if (state.selection) select(null); },
    onMove: (id, x, y) => refuse(edit((b) => { const n = b.nodes.find((q) => q.id === id); n.x = x; n.y = y; })),
    onWire: (from, to, at) => openPopover(from, to, at),
  });

  function refuse(err) {
    if (!err) return false;
    const name = ruleName(err.rule);
    toast(name ? `Refused · ${name}: ${err.text}` : `Refused: ${err.text}`);
    canvas.render();
    return true;
  }

  function openPopover(fromId, toId, at) {
    closeFloat();
    const from = state.build.nodes.find((n) => n.id === fromId), to = state.build.nodes.find((n) => n.id === toId);
    if (!allowedReceptors(P, lv, from).length && !(lv.palette?.receptors || []).length) { toast('This job has no synapses to place.'); return; }
    float = synapsePopover({ parts: P, level: lv, from, to, host: canvasWrap, at,
      onCancel: closeFloat,
      onCreate: (spec) => {
        const id = newId('e');
        const err = edit((b) => b.edges.push({ id, from: fromId, to: toId, ...spec }));
        closeFloat();
        if (!refuse(err)) select({ kind: 'edge', id });
      } });
    float.querySelector('.chip')?.focus();
  }

  function place(type, client) {
    const p = canvas.toCanvas(client);
    if (!p) return;
    const id = newId('n');
    const err = edit((b) => b.nodes.push({ id, type, x: Math.round(p.x), y: Math.round(p.y) }));
    if (!refuse(err)) select({ kind: 'node', id });
  }

  function deleteSelection() {
    const sel = state.selection;
    if (!sel) return;
    if (sel.kind === 'node') {
      const n = state.build.nodes.find((q) => q.id === sel.id);
      if (n?.fixed) { toast('That part belongs to the job and cannot be removed.', 'info'); return; }
      if (refuse(edit((b) => { b.nodes = b.nodes.filter((q) => q.id !== sel.id); b.edges = b.edges.filter((e) => e.from !== sel.id && e.to !== sel.id); }))) return;
    } else {
      // only synapses the level marks fixed are the job's; other starting synapses are the player's to change
      if ((lv.start?.edges || []).some((e) => e.id === sel.id && e.fixed)) { toast('That synapse belongs to the job and cannot be removed.', 'info'); return; }
      if (refuse(edit((b) => { b.edges = b.edges.filter((e) => e.id !== sel.id); }))) return;
    }
    state.selection = null; closeFloat(); emitLocal();
  }

  function toggleScope(id, quiet) {
    const list = shown(state.viewTest);
    const k = list.indexOf(id);
    if (k >= 0) list.splice(k, 1); else list.push(id);
    scope.render(); canvas.render();
    if (!quiet) drawInspector();
  }

  function drawInspector() {
    if (float && !float.classList.contains('inspector')) return;
    closeFloat();
    if (!state.selection) return;
    float = inspector({ parts: P, level: lv, build: state.build, sel: state.selection,
      canScope: !!state.out, scoped: (id) => shown(state.viewTest).includes(id),
      onEdit: (fn) => refuse(edit(fn)),
      onDelete: deleteSelection,
      onToggleScope: (id) => toggleScope(id),
      onClose: () => select(null) });
    if (!float) return;
    // keep the panel on the side away from what it describes
    const sel = state.selection, B = state.build, at = (id) => B.nodes.find((n) => n.id === id);
    const e = sel.kind === 'edge' && B.edges.find((x) => x.id === sel.id);
    const xs = sel.kind === 'node' ? [at(sel.id)?.x] : e ? [at(e.from)?.x, at(e.to)?.x] : [];
    const mx = xs.filter((v) => v != null).reduce((a, v, _, l) => a + v / l.length, 0);
    float.classList.toggle('left', mx > 430);
    canvasWrap.append(float);
  }

  // ---------- left, scope, ruler, sidebar ----------
  const leftView = renderLeft(left, {
    parts: P, level: lv, chapters: state.src.chapters, build: () => state.build,
    canvas: () => canvas, onPlace: place,
    onToggleDrug: toggleDrug,
  });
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
  // chapter 6: the drugs on offer, as a row of switches above the canvas; a
  // given drug shows its dose choices when the level offers doses
  function drawDrugs() {
    const ids = (lv.palette?.drugs || []).filter((id) => P[id]);
    drugBar.hidden = !ids.length;
    if (!ids.length) return;
    const given = new Map(givenDrugs(state.build).map((d) => [d.id, d.dose]));
    const doses = levelDoses(lv);
    fill(drugBar, h('span', { class: 'k' }, 'Drugs'), ...ids.map((id) => {
      const p = P[id], on = given.has(id), dose = given.get(id);
      const b = h('button', { class: `drug${on ? ' on' : ''}`, type: 'button', 'data-drug': id, 'aria-pressed': String(on),
        title: `${on ? drugText(p.name, dose, doses) : p.name}: ${p.card || p.blurb || ''}\n\nClick to ${on ? 'withdraw' : 'give'}.` },
        h('span', { class: 'box' }), h('b', null, p.name), h('span', { class: 'cls' }, drugWhat(P, p)));
      b.addEventListener('click', () => { toggleDrug(id); leftView.showCard?.(id); });
      if (!on || !doses) return b;
      const chips = doses.map((x) => {
        const c = h('button', { class: `dose${x === dose ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(x === dose), 'data-dose': x,
          title: `${p.name} at ${x === 1 ? 'the standard dose' : `${x} times the standard dose`}` }, doseLabel(x, doses));
        c.addEventListener('click', () => setDose(id, x));
        return c;
      });
      return h('span', { class: 'drug-group' }, b, h('span', { class: 'doses', role: 'radiogroup', 'aria-label': `${p.name} dose` }, ...chips));
    }));
    // one row only: drop the class · target notes if they do not fit (they stay in the tooltip)
    drugBar.classList.remove('compact');
    if (drugBar.scrollHeight > 34) drugBar.classList.add('compact');
  }

  const scope = createScope(scopePanel, {
    parts: P, level: lv, build: () => state.build, out: () => state.out, stale: () => state.stale,
    viewTest: () => state.viewTest, shown, running: () => running,
    onPickTest: (i) => { state.viewTest = i; scope.render(); canvas.render(); },
    view: (box, res) => loadView(lv.view).then((mod) => mod?.render(box, { level: lv, test: lv.tests[state.viewTest], result: state.stale ? null : res?.result, ports: ports() })),
  });

  const sidebar = createSidebar(right, {
    parts: P, level: lv, rec: () => levelRec(state.save, lv.id),
    score: () => (state.out?.score && !state.stale ? state.out.score : { ...countScore(lv, state.build), energy: null }),
    refScore: () => state.refScore[lv.id] ?? (lv.reference ? { ...countScore(lv, lv.reference), energy: null } : null),
    hints: () => state.hints,
    onHint: () => { state.hints = Math.min((lv.hints || []).length, state.hints + 1); levelRec(state.save, lv.id).hints = state.hints; persist(); sidebar.render(); },
    solved: () => levelRec(state.save, lv.id).solved,
    onReveal: () => debrief(),
  });

  let modal = null, running = false, runTimer = null, debriefTimer = null, dead = false, refCancel = () => {};
  function debrief() {
    if (dead) return;
    modal?.close();
    const nx = nextLevel(state.src.levels, lv.id);
    // the score of the canvas only if it has just passed; otherwise the saved best
    const fresh = !!(state.out?.pass && !state.stale && state.out.score);
    modal = openDebrief({ onClose: () => { modal = null; }, level: lv, parts: P, fresh,
      score: fresh ? state.out.score : levelRec(state.save, lv.id).best, ref: state.refScore[lv.id],
      done: (id) => !!state.save.notebook[id],
      onComplete: (id) => { completeStatement(state.save, id); const ok = persist(true); app.refreshTop(); return ok; },
      runTest: state.src.runTest, m: state.src.m,
      onExperiment: (r) => { recordExperiment(state.save, lv.id, lv.experiment.id, r); const ok = persist(true); app.refreshTop(); return ok; },
      next: nx, onNext: () => app.openLevel(nx.id), onMap: () => app.show('map') });
  }

  // Runs block the page, so the button first shows "Running…" and the browser
  // paints it; FT.run() (tools) calls doRun directly and gets the output back.
  function startRun() {
    if (running || dead) return;
    closeFloat();
    running = true; runBtn.disabled = true; runBtn.textContent = 'Running…'; runBtn.classList.add('running');
    scope.render();
    const go = () => { runTimer = null; if (!dead) doRun(); };
    if (document.hidden) { runTimer = setTimeout(go, 0); return; }
    runTimer = setTimeout(() => requestAnimationFrame(() => { runTimer = setTimeout(go, 0); }), 0);
  }

  function doRun() {
    closeFloat();
    running = true; runBtn.disabled = true;
    let out, newlySolved = false;
    try { ({ out, newlySolved } = run()); } finally {
      running = false; runBtn.disabled = false; runBtn.textContent = '▶ Run tests'; runBtn.classList.remove('running');
    }
    if (out.errors?.length) refuse(out.errors[0]);
    leftView.setTestStatus(out.tests.map((t) => (t.pass ? 'pass' : 'fail')));
    renderAll();
    // the brain's score needs its own simulation: do it after this result is on screen
    if (out.pass && state.refScore[lv.id] === undefined) {
      refCancel();
      refCancel = referenceScoreLater(lv, () => { if (!dead) sidebar.render(); });
    }
    const unfinished = (lv.notebook || []).some((st) => !state.save.notebook[st.id]) || (lv.experiment?.id && !state.save.notebook[lv.experiment.id]);
    clearTimeout(debriefTimer);
    if (out.pass && (newlySolved || unfinished)) debriefTimer = setTimeout(debrief, 350);
    else if (out.pass) toast('All tests pass.', 'info');
    return out;
  }

  // ---------- rendering ----------
  function renderAll() {
    const sc = countScore(lv, state.build);
    const max = lv.palette?.max || {};
    counts.textContent = `· ${sc.cells}${max.cells != null ? `/${max.cells}` : ''} cells · ${sc.edges}${max.edges != null ? `/${max.edges}` : ''} synapses`;
    undoBtn.disabled = !state.past.length; redoBtn.disabled = !state.future.length;
    canvas.render(); scope.render(); sidebar.render();
    renderRuler(rulerPanel, { parts: P, level: lv, build: state.build });
    drawInspector(); drawDrugs(); leftView.syncDrugs?.();
  }
  function emitLocal() { renderAll(); }

  const off = on((what) => {
    if (state.screen !== 'level' || what === 'savefail') return;
    if (what === 'select') { canvas.render(); drawInspector(); return; }
    renderAll();
  });

  undoBtn.addEventListener('click', () => { undo(); });
  redoBtn.addEventListener('click', () => { redo(); });
  runBtn.addEventListener('click', startRun);
  resetBtn.addEventListener('click', () => { commit(JSON.parse(JSON.stringify(lv.start)), { check: false }); state.selection = null; renderAll(); });

  const onKey = (e) => {
    if (state.screen !== 'level' || document.querySelector('.modal-back')) return;
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') { e.preventDefault(); startRun(); }
    else if (mod && (e.key === 'z' || e.key === 'Z') && e.shiftKey) { e.preventDefault(); redo(); }
    else if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
    else if (mod && e.key === 'y') { e.preventDefault(); redo(); }
    else if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteSelection(); }
    else if (e.key === 'Escape') { closeFloat(); select(null); }
  };
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => renderRuler(rulerPanel, { parts: P, level: lv, build: state.build }));
  ro.observe(rulerPanel);

  if (state.out) leftView.setTestStatus(state.out.tests.map((t) => (t.pass ? 'pass' : 'fail'))); else leftView.setTestStatus(null);
  renderAll();
  return {
    run: doRun,
    destroy() {
      dead = true;
      off(); document.removeEventListener('keydown', onKey); ro.disconnect(); closeFloat();
      clearTimeout(runTimer); clearTimeout(debriefTimer); refCancel(); modal?.close(); scope.destroy?.();
    },
  };
}
