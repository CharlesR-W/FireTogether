#!/usr/bin/env node
// Brute force over small builds of a level: how many pass, and which are cheapest.
//
//   node scripts/enumerate.mjs 3-4 [--max-cells 1] [--max-edges 3] [--strengths 1,2,3]
//                                  [--budget 60] [--top 10] [--no-group]
//
// What it tries: the level's start build plus up to --max-cells added cells (palette cells,
// as a multiset), wired by up to --max-edges "class edges". Start nodes that look alike
// (same type, same start wiring) form one class, so "pyr -> PV" means every one of the
// three fixed pyramidal cells gets that synapse; each added cell is its own class.
// A class edge is a (receptor, strength) choice from the palette for one ordered pair of
// classes, or within a class of several cells (all-to-all, no self-synapses).
// Delays, short-term plasticity and rules stay at their defaults. Start nodes with
// opts.editable get every subset of palette.channels (chapter 1).
// Pruned: builds that fail validate(), and added cells with no input or no output.
// Builds are tried in order of increasing size and each stops at its first failing test,
// so a budget cut leaves the cheap end explored. Output: counts, first-failure histogram,
// the cheapest passing builds (cells, edges, energy).
// Caveats: --no-group treats every start node separately (much bigger search); added cells
// of the same type can give the same build twice.
import { levelById } from '../src/levels/index.js';
import { parts } from '../src/engine/parts/index.js';
import { validate } from '../src/game/validate.js';
import { runTest } from '../src/game/run.js';

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith('--') && /^\d-\d+$/.test(a));
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
if (!id) { console.error('usage: node scripts/enumerate.mjs <level-id> [--max-cells N] [--max-edges N] [--strengths 1,2,3] [--budget s] [--top K] [--no-group]'); process.exit(2); }
const level = levelById(id);
if (!level) { console.error(`no level ${id}`); process.exit(2); }
const MAX_CELLS = +opt('max-cells', 1), MAX_EDGES = +opt('max-edges', 3), TOP = +opt('top', 10);
const BUDGET = +opt('budget', 60) * 1000, GROUP = !args.includes('--no-group');
const pal = level.palette || {};
const STRENGTHS = (level.rules || []).includes('weights') ? [pal.strength ?? 1] : opt('strengths', '1,2,3').split(',').map(Number);

const start = level.start;
const tx = (n) => n.opts?.transmitter || parts[n.type]?.transmitter;
const special = (n) => parts[n.type]?.params?.special;

// ---- classes of start nodes
const sig = (n) => JSON.stringify([n.type, special(n) ? n.id : '',
  (start.edges || []).filter((e) => e.to === n.id).map((e) => [e.from, e.receptor, e.strength ?? 1]).sort(),
  (start.edges || []).filter((e) => e.from === n.id).map((e) => [e.to, e.receptor, e.strength ?? 1]).sort()]);
const startClasses = [];
for (const n of start.nodes) {
  const k = GROUP ? sig(n) : n.id;
  let c = startClasses.find((x) => x.key === k);
  if (!c) startClasses.push(c = { key: k, ids: [], type: n.type, node: n });
  c.ids.push(n.id);
}

// ---- multisets of added cell types
function multisets(types, k, from = 0) {
  if (k === 0) return [[]];
  const out = [];
  for (let i = from; i < types.length; i++) for (const rest of multisets(types, k - 1, i)) out.push([types[i], ...rest]);
  return out;
}
const cellSets = [];
for (let k = 0; k <= MAX_CELLS; k++) cellSets.push(...multisets(pal.cells || [], k));

function* combos(n, k, from = 0) {
  if (k === 0) { yield []; return; }
  for (let i = from; i <= n - k; i++) for (const rest of combos(n, k - 1, i + 1)) yield [i, ...rest];
}
function* product(lists, i = 0) {
  if (i === lists.length) { yield []; return; }
  for (const x of lists[i]) for (const rest of product(lists, i + 1)) yield [x, ...rest];
}

function slots(classes) {
  // ordered class pairs that may carry a new synapse, with their (receptor, strength) choices
  const out = [];
  for (const a of classes) for (const b of classes) {
    if (special(b.node)) continue;                       // nothing wired into inputs/electrodes
    if (a === b && a.ids.length < 2) continue;
    const choices = [];
    for (const r of pal.receptors || []) {
      const p = parts[r];
      if (!p) continue;
      if (r === 'gap' ? special(a.node) : p.transmitter !== tx(a.node)) continue;
      for (const s of STRENGTHS) choices.push([r, s]);
    }
    if (choices.length) out.push({ a, b, choices });
  }
  return out;
}

function makeBuild(classes, chosen) {
  const nodes = start.nodes.map((n) => ({ ...n }));
  for (const c of classes) if (c.added) nodes.push({ id: c.ids[0], type: c.type, x: 600, y: 60 + 80 * nodes.length % 300 });
  const edges = (start.edges || []).map((e) => ({ ...e }));
  for (const { slot, choice: [r, s] } of chosen) {
    for (const f of slot.a.ids) for (const t of slot.b.ids) {
      if (f === t) continue;
      edges.push({ id: `${f}>${t}:${r}`, from: f, to: t, receptor: r, strength: s });
    }
  }
  return { nodes, edges };
}

// ---- channel sets: every subset of palette.channels on each editable start node
// (opts.editable, chapter 1); one empty assignment when the level has none.
const subsets = (a) => a.reduce((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]]);
let CHAN_SETS = [[]];
if ((pal.channels || []).length) {
  for (const n of start.nodes.filter((x) => x.opts?.editable)) {
    CHAN_SETS = CHAN_SETS.flatMap((ca) => subsets(pal.channels).map((chs) => [...ca, [n.id, chs]]));
  }
}

// ---- search
const t0 = Date.now();
let tried = 0, invalid = 0, pruned = 0, passed = 0, cut = false;
const firstFail = {};
const winners = [];
const describe = (classes, chosen) => {
  const name = (c) => (c.added ? `${c.type}#${c.ids[0].slice(1)}` : c.ids.length > 1 ? `${c.ids.join('/')}` : c.ids[0]);
  return [classes.filter((c) => c.added).map(name).join(' + ') || '(no cells)',
    chosen.map(({ slot, choice }) => `${name(slot.a)}->${name(slot.b)} ${choice[0]} ${choice[1]}`).join(', ')].join(' | ');
};

outer:
for (let nE = 0; nE <= MAX_EDGES; nE++) {
  for (const set of cellSets) {
    const classes = [...startClasses.map((c) => ({ ...c })), ...set.map((type, i) => ({ key: `a${i}`, ids: [`a${i}`], type, node: { id: `a${i}`, type }, added: true }))];
    const sl = slots(classes);
    for (const pick of combos(sl.length, nE)) {
      // every added cell needs an input and an output among the chosen slots
      const ok = classes.filter((c) => c.added).every((c) => pick.some((i) => sl[i].b === c && sl[i].a !== c) && pick.some((i) => sl[i].a === c && sl[i].b !== c));
      if (!ok) { pruned++; continue; }
      for (const choice of product(pick.map((i) => sl[i].choices))) {
        if (Date.now() - t0 > BUDGET) { cut = true; break outer; }
        const chosen = pick.map((i, k) => ({ slot: sl[i], choice: choice[k] }));
        for (const ca of CHAN_SETS) {
        const build = makeBuild(classes, chosen);
        for (const [nid, chs] of ca) build.nodes.find((n) => n.id === nid).channels = chs;
        tried++;
        if (validate(level, build).length) { invalid++; continue; }
        let energy = 0, fail = null;
        for (const t of level.tests) {
          const r = runTest(level, t, build);
          if (!r.pass) { fail = r.fail?.id || 'fail'; break; }
          energy += r.result?.energy ?? 0;
        }
        if (fail) { firstFail[fail] = (firstFail[fail] || 0) + 1; continue; }
        passed++;
        const cells = set.length, edges = build.edges.length - (start.edges || []).length;
        const chText = ca.map(([nid, chs]) => ` | ${nid}: ${chs.join('+') || 'no channels'}`).join('');
        winners.push({ cells, edges, energy: Math.round(energy), text: describe(classes, chosen) + chText });
        }
      }
    }
  }
}

const s = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`level ${id}: tried ${tried} builds in ${s} s${cut ? ` (BUDGET HIT at ${MAX_EDGES} class edges max; raise --budget)` : ''}`);
console.log(`  invalid ${invalid}, pruned (dead cells) ${pruned} wirings, simulated ${tried - invalid}, passed ${passed}`);
console.log(`  first failing test id: ${Object.entries(firstFail).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || '-'}`);
winners.sort((a, b) => a.cells - b.cells || a.edges - b.edges || a.energy - b.energy);
if (winners.length) console.log(`cheapest passing (cells, synapses, energy):`);
for (const w of winners.slice(0, TOP)) console.log(`  ${w.cells} ${String(w.edges).padStart(2)} ${String(w.energy).padStart(5)}  ${w.text}`);
