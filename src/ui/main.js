// Entry point: loads data, reads URL parameters, switches screens, exposes window.FT.
//   ?level=3-4   open a level      &unlock  open every level
//   &ref         load the reference build (tools only)      &reset  wipe the save
//   &mock        use the development mock instead of the real modules
import { h, s as svgEl, fill, icon } from './dom.js';
import { loadSource } from './source.js';
import { state, initSave, openLevel, persist, flush, adoptSave, SAVE_KEY, on, emit } from './store.js';
import { mountLevel } from './level.js';
import { mountMap } from './map.js';
import { mountNotebook } from './notebook.js';
import { levelStatus } from './progress.js';
import { entriesOf } from '../game/cards.js';
import { openHelp } from './help.js';

const params = new URLSearchParams(location.search);
const root = document.getElementById('app');
const top = h('header', { class: 'topbar' });
const screen = h('div', { class: 'screen' });
const saveWarn = h('div', { class: 'save-warn', role: 'alert' });
let current = null;

/** Notebook ids that belong to a level that still exists (a save may hold old ones). */
const knownEntries = () => new Set(state.src.levels.flatMap((l) => entriesOf(l).map((e) => e.id)));

const app = {
  state, persist,
  show(name) {
    try { current?.destroy?.(); } catch (e) { console.error(e); }
    current = null;
    document.querySelectorAll('.modal-back, .float').forEach((x) => x.remove());
    root.inert = false;
    state.screen = name;
    try {
      if (name === 'map') mountMap(screen, app);
      if (name === 'notebook') mountNotebook(screen, app);
      if (name === 'level') current = mountLevel(screen, app);
    } catch (e) {
      // a level whose data the interface cannot draw must not take the page with it
      console.error(e);
      current = null;
      const back = h('button', { class: 'btn go', type: 'button' }, 'Back to the map');
      back.addEventListener('click', () => app.show('map'));
      fill(screen, h('main', { class: 'screen-error panel' }, h('h3', null, 'This screen could not be drawn'),
        h('p', null, name === 'level' ? `Level ${state.level?.id} has something the interface cannot show. Your save is untouched.` : 'Your save is untouched.'),
        h('pre', null, String(e.stack || e.message).split('\n').slice(0, 6).join('\n')), back));
    }
    app.refreshTop();
    syncUrl();
  },
  openLevel(id, { ref = false } = {}) {
    const lv = state.src.levelById(id);
    if (!lv) { console.error(`no level ${id}`); return false; }
    const st = levelStatus(state.src.chapters, state.save, state.unlockAll)[id];
    if (st === 'locked' && !ref) { console.warn(`level ${id} is locked`); }
    openLevel(lv, { ref });
    app.show('level');
    return true;
  },
  refreshTop() {
    const known = knownEntries();
    const nb = Object.keys(state.save.notebook).filter((id) => known.has(id)).length;
    const btn = (name, label, fn, extra) => {
      const b = h('button', { class: 'tbtn', type: 'button' }, icon(name), label, extra);
      b.addEventListener('click', fn); return b;
    };
    const brand = h('button', { class: 'brand', type: 'button', title: 'Chapter map' }, logo(), 'Fire Together');
    brand.addEventListener('click', () => app.show('map'));
    const onLevel = state.screen === 'level' && current;
    fill(top, brand, h('span', { class: 'sep' }),
      btn('map', 'Map', () => app.show('map')),
      h('span', { class: 'spacer' }),
      state.src.mock ? h('span', { class: 'mockflag', title: 'Some modules are not ready; showing development stand-ins' }, 'mock data') : null,
      onLevel ? btn('attempts', 'Attempts', () => current?.openRail?.('attempts')) : null,
      btn('notebook', 'Notebook', () => app.show('notebook'), nb ? h('span', { class: 'n', title: `${nb} statements in your notebook` }, nb) : null),
      helpBtn());
  },
};

function help() { current?.pause?.(); openHelp(); }
function helpBtn() {
  const b = h('button', { class: 'tbtn help-btn', type: 'button', title: 'How to play (?)' }, icon('help'), 'Help');
  b.addEventListener('click', help);
  return b;
}
/** The brand mark: a few spikes falling into step. */
function logo() {
  const svg = svgEl('svg', { viewBox: '0 0 33 26', fill: 'none', 'stroke-width': 2.7, 'stroke-linecap': 'round', 'aria-hidden': 'true' });
  svg.append(svgEl('path', { d: 'M2 14v5m6-14v15m6-9v13m6-22v14m6-10v8m5-4v5', stroke: 'var(--mint)' }));
  return svg;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== '?' || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || document.querySelector('.modal-back')) return;
  e.preventDefault(); help();
});

function syncUrl() {
  const p = new URLSearchParams();
  if (state.screen === 'level') p.set('level', state.level.id);
  if (state.screen === 'notebook') p.set('notebook', '');
  for (const k of ['unlock', 'mock', 'dev']) if (params.has(k)) p.set(k, '');
  const q = p.toString().replace(/=(&|$)/g, '$1');
  history.replaceState(null, '', q ? `?${q}` : location.pathname);
}

// A save that cannot be written (storage blocked or full) is said once, and stays said.
function drawSaveWarn() {
  if (!state.saveFailed) { fill(saveWarn); return; }
  const retry = h('button', { class: 'link', type: 'button' }, 'Try again');
  retry.addEventListener('click', () => { persist(true); });
  fill(saveWarn, h('b', null, 'Your progress is not being saved. '),
    'This browser is refusing to store it (storage is blocked or full), so it will be lost when this tab closes. ', retry);
}
on((what) => {
  if (what === 'savefail') drawSaveWarn();
  if (what === 'save' && state.src) {
    // another tab saved: show its progress here too
    app.refreshTop();
    if (state.screen === 'map' || state.screen === 'notebook') app.show(state.screen);
  }
});

async function boot() {
  fill(root, top, saveWarn, screen);
  state.src = await loadSource({ forceMock: params.has('mock'), dev: params.has('dev') });
  state.unlockAll = params.has('unlock');
  initSave(params.has('reset'));
  drawSaveWarn();
  if (params.has('level') && state.src.levelById(params.get('level'))) app.openLevel(params.get('level'), { ref: params.has('ref') });
  else if (params.has('notebook')) app.show('notebook');
  else app.show('map');
  window.FT.ready = true;
}

window.FT = {
  ready: false,
  open: (id) => app.openLevel(id, { ref: params.has('ref') }),
  setBuild(build) { state.build = JSON.parse(JSON.stringify(build)); state.stale = !!state.out; emit('build'); return true; },
  getBuild: () => JSON.parse(JSON.stringify(state.build)),
  run: () => (state.screen === 'level' ? current.run() : null),
  frame: () => (state.screen === 'level' ? current?.frame?.() ?? null : null), // the playback clock's frame { t, lo, hi, playing, speed }
  state: () => ({ screen: state.screen, level: state.level?.id ?? null, build: state.build, out: state.out, selection: state.selection, save: state.save, mock: state.src?.mock }),
  show: (name) => app.show(name),
  level: () => state.level,
  levelEntries: () => [...knownEntries()],
  toldEntries: () => state.src.levels.flatMap((l) => entriesOf(l).filter((e) => e.told).map((e) => e.id)),
  levels: () => state.src.levels.map((l) => ({ id: l.id, title: l.title, engine: l.engine || 'spiking', chapter: l.chapterN, view: l.view || null })),
};

// write any unsaved changes when the tab goes away (nothing, if there are none:
// an idle tab must not overwrite what another tab saved)
addEventListener('pagehide', () => flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
// another tab saved: take its progress (solved levels and notebook entries are joined)
addEventListener('storage', (e) => { if (e.key === SAVE_KEY && e.newValue) adoptSave(e.newValue); });

boot().catch((e) => { console.error(e); fill(root, h('pre', { style: { padding: '20px', color: '#ff5c5c' } }, `Failed to start: ${e.stack || e.message}`)); });
