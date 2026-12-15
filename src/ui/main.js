// Entry point: loads data, reads URL parameters, switches screens, exposes window.FT.
//   ?level=3-4   open a level      &unlock  open every level
//   &ref         load the reference build (tools only)      &reset  wipe the save
//   &mock        use the development mock instead of the real modules
import { h, fill } from './dom.js';
import { loadSource } from './source.js';
import { state, initSave, openLevel, persist, emit } from './store.js';
import { mountLevel } from './level.js';
import { mountMap } from './map.js';
import { mountNotebook } from './notebook.js';
import { levelStatus } from './progress.js';

const params = new URLSearchParams(location.search);
const root = document.getElementById('app');
const top = h('header', { class: 'topbar' });
const screen = h('div', { class: 'screen' });
let current = null;

const app = {
  state, persist,
  show(name) {
    current?.destroy?.(); current = null;
    state.screen = name;
    if (name === 'map') mountMap(screen, app);
    if (name === 'notebook') mountNotebook(screen, app);
    if (name === 'level') current = mountLevel(screen, app);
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
    const nb = Object.keys(state.save.notebook).length;
    const link = (label, fn) => { const b = h('button', { class: 'link', type: 'button' }, label); b.addEventListener('click', fn); return b; };
    const brand = h('span', { class: 'brand' }, 'FIRE TOGETHER');
    brand.addEventListener('click', () => app.show('map'));
    fill(top, brand,
      h('span', { class: 'where' }, state.screen === 'level' ? ['· ', h('b', null, `${state.level.id} ${state.level.title}`), ` · ${state.level.client}`] : state.screen === 'notebook' ? '· Notebook' : ''),
      h('span', { class: 'spacer' }),
      state.src.mock ? h('span', { class: 'mockflag', title: 'Some modules are not ready; showing development stand-ins' }, 'mock data') : null,
      link('Map', () => app.show('map')),
      link(`Notebook (${nb})`, () => app.show('notebook')));
  },
};

function syncUrl() {
  const p = new URLSearchParams();
  if (state.screen === 'level') p.set('level', state.level.id);
  if (state.screen === 'notebook') p.set('notebook', '');
  for (const k of ['unlock', 'mock', 'dev']) if (params.has(k)) p.set(k, '');
  const q = p.toString().replace(/=(&|$)/g, '$1');
  history.replaceState(null, '', q ? `?${q}` : location.pathname);
}

async function boot() {
  fill(root, top, screen);
  state.src = await loadSource({ forceMock: params.has('mock'), dev: params.has('dev') });
  state.unlockAll = params.has('unlock');
  initSave(params.has('reset'));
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
  state: () => ({ screen: state.screen, level: state.level?.id ?? null, build: state.build, out: state.out, selection: state.selection, save: state.save, mock: state.src?.mock }),
  show: (name) => app.show(name),
  level: () => state.level,
  levels: () => state.src.levels.map((l) => ({ id: l.id, title: l.title, engine: l.engine || 'spiking', chapter: l.chapterN, view: l.view || null })),
};

// write any pending save when the tab goes away
addEventListener('pagehide', () => persist(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(true); });

boot().catch((e) => { console.error(e); fill(root, h('pre', { style: { padding: '20px', color: '#ff5c5c' } }, `Failed to start: ${e.stack || e.message}`)); });
