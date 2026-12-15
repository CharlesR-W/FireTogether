// Behaviour tests for the rate engine: the specification of what populations,
// modulators and drugs do. Numbers here are the contract level designers rely on
// (see the header of src/engine/rate.js). Run: node --test test/rate.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateRate as sim } from '../src/engine/rate.js';
import * as m from '../src/engine/measure-rate.js';

// ---- tiny build helpers
const node = (id, type, opts = {}) => ({ id, type, port: id, opts });
const edge = (from, to, receptor, strength = 1, extra = {}) => ({ id: extra.id ?? `${from}-${to}-${receptor}`, from, to, receptor, strength, ...extra });
const build = (nodes, edges, drugs = []) => ({ nodes, edges, drugs });
const C = (hz, start = 0, end = 1e12) => ({ kind: 'const', hz, start, end });
// RATE_VERBOSE=1 prints every checked value (to see the margins)
const ok = (cond, msg, info) => {
  if (process.env.RATE_VERBOSE) console.log(cond ? 'ok  ' : 'FAIL', msg, JSON.stringify(info, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));
  assert.ok(cond, `${msg} :: ${JSON.stringify(info)}`);
};
const r1 = (x) => Math.round(x * 10) / 10;

// ============================================================ E/I
const eOnly = (s) => build([node('in', 'input'), node('E', 'ctxE')], [edge('in', 'E', 'ampa', 2), edge('E', 'E', 'ampa', s)]);
const eAndI = () => build([node('in', 'input'), node('inI', 'input'), node('E', 'ctxE'), node('I', 'ctxI')],
  [edge('in', 'E', 'ampa', 2), edge('E', 'E', 'ampa', 3), edge('E', 'I', 'ampa', 3), edge('I', 'E', 'gabaa', 3), edge('inI', 'I', 'ampa', 1)]);
const drive = (hz, hzI = 0) => ({ duration: 1000, inputs: { in: C(hz), inI: C(hzI) } });

test('E/I: recurrent excitation alone runs away; weak recurrence does not', () => {
  const r = sim(eOnly(2), drive(5));
  ok(r.flags.runaway && r.flags.runawayNodes.includes('E'), 'E-only at strength 2 runs away', r.flags);
  ok(m.hz(r, 'E', 500, 1000) > 140, 'at its ceiling', { E: m.hz(r, 'E', 500, 1000) });
  const w = sim(eOnly(1), drive(5));
  ok(!w.flags.runaway && m.hz(w, 'E', 500, 1000) < 20, 'strength 1 settles', { E: m.hz(w, 'E', 500, 1000) });
});

test('E/I: inhibition keeps it stable and graded over a tenfold input range', () => {
  const out = [4, 10, 20, 40].map((hz) => { const r = sim(eAndI(), drive(hz)); return { hz, E: m.hz(r, 'E', 500, 1000), I: m.hz(r, 'I', 500, 1000), run: r.flags.runaway }; });
  for (const o of out) ok(!o.run && o.E < 50, 'no runaway', out);
  for (let k = 1; k < out.length; k++) ok(out[k].E > out[k - 1].E * 1.3, 'E follows its input', out);
  ok(out[3].E > 8 && out[0].E < 4, 'graded, not all-or-none', out);
});

test('E/I: paradoxical response: driving the inhibitory cells lowers their rate', () => {
  const a = sim(eAndI(), drive(20)), b = sim(eAndI(), drive(20, 10));
  const Ia = m.hz(a, 'I', 500, 1000), Ib = m.hz(b, 'I', 500, 1000);
  ok(Ib < Ia * 0.8, 'I falls by more than 20 %', { Ia, Ib });
  ok(m.hz(b, 'E', 500, 1000) < m.hz(a, 'E', 500, 1000) * 0.8, 'and E falls too', {});
});

// ============================================================ basal ganglia
// Three channels; cortex bids per channel; one thalamic unit per channel.
export function bgBuild({ indirect = true, hyperdirect = true, dopamine = true, loss = 0 } = {}) {
  const U3 = { units: 3 };
  const nodes = [node('ctx', 'input', U3), node('d1', 'd1msn', U3), node('d2', 'd2msn', U3), node('gpe', 'gpe', U3), node('stn', 'stn'),
    node('gpi', 'gpi', U3), node('thal', 'thal', U3), node('snc', 'snc', { loss })];
  const edges = [edge('ctx', 'd1', 'ampa', 2), edge('d1', 'gpi', 'gabaa', 3), edge('gpi', 'thal', 'gabaa', 3),
    edge('stn', 'gpi', 'ampa', 3), edge('gpe', 'stn', 'gabaa', 1), edge('gpe', 'gpi', 'gabaa', 1)];
  if (indirect) edges.push(edge('ctx', 'd2', 'ampa', 2), edge('d2', 'gpe', 'gabaa', 3));
  if (hyperdirect) edges.push(edge('ctx', 'stn', 'ampa', 1));
  if (dopamine) edges.push(edge('snc', 'd1', 'd1', 2), edge('snc', 'd2', 'd2', 2));
  return build(nodes, edges);
}
const bids = (a, extra = {}) => ({ duration: 800, settle: 800, inputs: { ctx: { kind: 'const', hz: 1, mask: a } }, ...extra });
const thal = (r) => m.unitHz(r, 'thal', 500, 800);
const gpi = (r) => m.unitHz(r, 'gpi', 500, 800);
const releasedOf = (r) => m.activeUnits(thal(r), 5);

test('BG: at rest GPi fires fast and holds the thalamus down', () => {
  const r = sim(bgBuild(), bids([0, 0, 0]));
  for (const g of gpi(r)) ok(g > 50, 'GPi tonic', gpi(r));
  for (const t of thal(r)) ok(t < 1, 'thalamus held', thal(r));
});

test('BG: the direct route releases by a double negative (cortex -> D1 -| GPi -| thalamus)', () => {
  const r = sim(bgBuild(), bids([20, 0, 0]));
  ok(gpi(r)[0] < 10 && thal(r)[0] > 10, 'bid channel: GPi silenced, thalamus released', { gpi: gpi(r), thal: thal(r) });
  ok(thal(r)[1] < 1 && thal(r)[2] < 1, 'other channels stay held', thal(r));
});

test('BG: indirect and hyperdirect routes strengthen the brake on the other channels', () => {
  const full = sim(bgBuild(), bids([20, 0, 0]));
  const noInd = sim(bgBuild({ indirect: false }), bids([20, 0, 0]));
  ok(gpi(full)[1] > gpi(noInd)[1] + 15, 'indirect raises GPi on losing channels', { full: gpi(full), noInd: gpi(noInd) });
  const noHyp = sim(bgBuild({ hyperdirect: false }), bids([20, 0, 0]));
  ok(gpi(full)[1] > gpi(noHyp)[1] + 15, 'hyperdirect raises GPi on losing channels', { full: gpi(full), noHyp: gpi(noHyp) });
});

test('BG: three unequal bids release exactly one channel, the strongest', () => {
  for (const a of [[10, 15, 20], [5, 10, 15], [20, 15, 10], [15, 20, 5]]) {
    const r = sim(bgBuild(), bids(a));
    const win = a.indexOf(Math.max(...a));
    ok(releasedOf(r).length === 1 && releasedOf(r)[0] === win, `bids ${a}`, thal(r).map(r1));
    ok(thal(r)[win] > 10, 'clearly released', thal(r).map(r1));
  }
  // without the brake on the others, two get through
  for (const opt of [{ indirect: false }, { hyperdirect: false }]) {
    const r = sim(bgBuild(opt), bids([10, 15, 20]));
    ok(releasedOf(r).length >= 2, `without ${Object.keys(opt)[0]} more than one releases`, thal(r).map(r1));
  }
});

test('BG: dopamine tilts toward release; low dopamine jams it', () => {
  const lo = (opt) => sim(bgBuild(opt), bids([0, 0, 12]));
  ok(thal(lo({}))[2] > 5, 'normal dopamine: a modest bid is released', thal(lo({})));
  ok(thal(lo({ dopamine: false }))[2] < thal(lo({}))[2] - 5, 'no dopamine input: the same bid is held back more', { with: thal(lo({})), without: thal(lo({ dopamine: false })) });
  const sick = sim(bgBuild({ loss: 0.85 }), bids([10, 15, 20]));
  ok(releasedOf(sick).length === 0, 'with 85 % of dopamine cells lost nothing is released', thal(sick).map(r1));
  ok(m.modMean(sick, 'da', 500, 800) < 0.3, 'dopamine low', { da: m.modMean(sick, 'da', 500, 800) });
  const treated = sim({ ...bgBuild({ loss: 0.85 }), drugs: ['levodopa'] }, bids([10, 15, 20]));
  ok(releasedOf(treated).length === 1 && releasedOf(treated)[0] === 2, 'levodopa restores selection', thal(treated).map(r1));
});

// ============================================================ thalamus
const thalBuild = (gate) => build([node('sens', 'input'), node('thal', 'thal'), node('ctx', 'ctxE'), ...(gate ? [node('att', 'input'), node('trn', 'trn')] : [])],
  [edge('sens', 'thal', 'ampa', 2), edge('thal', 'ctx', 'ampa', 2), ...(gate ? [edge('att', 'trn', 'ampa', 2), edge('trn', 'thal', 'gabaa', 2)] : [])]);

test('thalamus: the relay passes its input to cortex; the reticular nucleus gates it', () => {
  const st = (att) => ({ duration: 1000, inputs: { sens: C(30, 300, 700), att: C(att) } });
  const open = sim(thalBuild(true), st(0));
  ok(m.hz(open, 'ctx', 400, 700) > 20 && m.hz(open, 'ctx', 0, 300) < 5, 'relay passes the stimulus', { before: m.hz(open, 'ctx', 0, 300), during: m.hz(open, 'ctx', 400, 700) });
  const shut = sim(thalBuild(true), st(30));
  ok(m.hz(shut, 'ctx', 400, 700) < 3, 'with the TRN driven the relay is shut', { during: m.hz(shut, 'ctx', 400, 700), trn: m.hz(shut, 'trn', 400, 700) });
});

// ============================================================ cerebellum
const cbBuild = () => build([node('cs', 'input'), node('us', 'input'), node('gr', 'granule'), node('mli', 'mli'), node('pc', 'purkinje'), node('io', 'io'), node('dcn', 'dcn')],
  [edge('cs', 'gr', 'ampa', 2), edge('gr', 'pc', 'ampa', 3, { id: 'pf', rule: 'cf' }), edge('gr', 'mli', 'ampa', 2), edge('mli', 'pc', 'gabaa', 2),
    edge('us', 'io', 'ampa', 3), edge('io', 'pc', 'ampa', 1), edge('pc', 'dcn', 'gabaa', 2)]);
const CS = C(20, 100, 700), US = C(20, 400, 450);

test('cerebellum: after pairing, a timed Purkinje dip releases the nuclei; not before', () => {
  const st = (n) => ({ duration: 900, inputs: { cs: CS }, ...(n ? { train: { trials: n, duration: 900, inputs: { cs: CS, us: US } } } : {}) });
  const naive = sim(cbBuild(), st(0)), trained = sim(cbBuild(), st(10));
  const pcN = m.hz(naive, 'pc', 400, 500), pcT = m.hz(trained, 'pc', 400, 500), pcEarly = m.hz(trained, 'pc', 200, 300);
  ok(pcN > 45, 'naive: no dip', { pcN });
  ok(pcT < pcN * 0.6 && pcT < pcEarly * 0.6, 'trained: Purkinje dips at the expected time', { pcN, pcT, pcEarly });
  const dN = m.hz(naive, 'dcn', 400, 500), dT = m.hz(trained, 'dcn', 400, 500);
  ok(dT > dN + 10 && dT > m.hz(trained, 'dcn', 200, 300) + 10, 'trained: the nuclei fire at that time', { dN, dT });
  // US alone (no CS) changes nothing
  const usOnly = sim(cbBuild(), { duration: 900, inputs: { cs: CS }, train: { trials: 10, duration: 900, inputs: { us: US } } });
  ok(Math.abs(m.hz(usOnly, 'pc', 400, 500) - pcN) < 3, 'unpaired teacher alone: no learning', { pc: m.hz(usOnly, 'pc', 400, 500) });
});

// ============================================================ hippocampus
const PA = [0, 1, 2, 3], PB = [0, 1, 2, 4];
const ca3Build = () => build([node('ec', 'input', { units: 8 }), node('ca3', 'ca3', { units: 8 }), node('inh', 'ctxI')],
  [edge('ec', 'ca3', 'ampa', 3), edge('ca3', 'ca3', 'ampa', 1, { id: 'rec', rule: 'hebb' }), edge('ca3', 'inh', 'ampa', 1), edge('inh', 'ca3', 'gabaa', 2)]);
const dgBuild = () => build([node('ec', 'input', { units: 8 }), node('dg', 'dg', { units: 32 }), node('ca3', 'ca3', { units: 32 }), node('inh', 'ctxI')],
  [edge('ec', 'dg', 'ampa', 3, { map: 'random', p: 0.375 }), edge('dg', 'ca3', 'ampa', 3), edge('ca3', 'ca3', 'ampa', 1, { rule: 'hebb' }),
    edge('ca3', 'inh', 'ampa', 1), edge('inh', 'ca3', 'gabaa', 2)]);
const storeThenCue = (pats, cue) => ({ duration: 1800, learn: [[0, 1000]], inputs: { ec: { kind: 'pattern', hz: 20,
  steps: [...pats.map((on, i) => ({ start: 100 + 400 * i, end: 300 + 400 * i, on })), { start: 1400, end: 1800, on: cue }] } } });

test('hippocampus: one exposure stores a pattern in CA3; half of it recalls the rest', () => {
  const stored = m.unitHz(sim(ca3Build(), storeThenCue([PA], [0, 1])), 'ca3', 1600, 1800);
  const control = m.unitHz(sim(ca3Build(), storeThenCue([], [0, 1])), 'ca3', 1600, 1800);
  ok(stored[2] > 10 && stored[3] > 10, 'the missing half comes back', stored.map(r1));
  ok(control[2] < 2 && control[3] < 2, 'not without storage', control.map(r1));
  ok(Math.max(...stored.slice(4)) < 2, 'units outside the pattern stay quiet', stored.map(r1));
});

test('hippocampus: similar patterns interfere without the dentate gyrus and separate with it', () => {
  // without DG: after storing A then B, A's half brings back B's own unit
  const after = m.unitHz(sim(ca3Build(), storeThenCue([PA, PB], [0, 1])), 'ca3', 1600, 1800);
  const onlyA = m.unitHz(sim(ca3Build(), storeThenCue([PA], [0, 1])), 'ca3', 1600, 1800);
  ok(after[4] > 5 && onlyA[4] < 2, 'interference: B intrudes on the recall of A', { after: after.map(r1), onlyA: onlyA.map(r1) });
  // overlap of the CA3 codes for A and B
  const code = (b, on) => m.unitHz(sim(b, { duration: 400, inputs: { ec: { kind: 'pattern', hz: 20, steps: [{ start: 100, end: 400, on }] } } }), 'ca3', 200, 400);
  for (const hz of [20]) {
    const without = m.cosine(code(ca3Build(), PA), code(ca3Build(), PB));
    const withDG = m.cosine(code(dgBuild(), PA), code(dgBuild(), PB));
    ok(without > 0.7, 'without DG the codes overlap as much as the inputs', { without, hz });
    ok(withDG < 0.35, 'with DG they are far apart', { withDG, hz });
    ok(m.activeUnits(code(dgBuild(), PA)).length >= 1, 'and the DG code is not empty', {});
  }
});

// ============================================================ sleep switch
const sleepBuild = (orexin = 0) => build([node('lc', 'lc'), node('vlpo', 'vlpo'), ...(orexin ? [node('orx', 'orexin')] : [])],
  [edge('vlpo', 'lc', 'gabaa', 3), edge('lc', 'vlpo', 'alpha2', 3), ...(orexin ? [edge('orx', 'lc', 'ox', orexin)] : [])]);

test('sleep switch: two stable states', () => {
  const wake = sim(sleepBuild(), { duration: 3000, init: { lc: 25, vlpo: 0 } });
  const sleep = sim(sleepBuild(), { duration: 3000, init: { lc: 0, vlpo: 50 } });
  const w = { lc: m.hz(wake, 'lc', 2000, 3000), vlpo: m.hz(wake, 'vlpo', 2000, 3000) };
  const s = { lc: m.hz(sleep, 'lc', 2000, 3000), vlpo: m.hz(sleep, 'vlpo', 2000, 3000) };
  ok(w.lc > 1.5 && w.vlpo < 0.5, 'started awake, stays awake', w);
  ok(s.vlpo > 3 && s.lc < 0.3, 'started asleep, stays asleep', s);
});

test('sleep switch: noise makes it flicker; orexin stabilises wake', () => {
  const D = 30000;
  for (const seed of [1, 2, 3]) {
    const bare = sim(sleepBuild(), { duration: D, noise: 0.8, init: { lc: 25 } }, { seed, sample: 10 });
    const orx = sim(sleepBuild(2), { duration: D, noise: 0.8, init: { lc: 25 } }, { seed, sample: 10 });
    const fb = m.flips(bare, 'lc', 'vlpo', 0, D, { bin: 500, margin: 1 }), fo = m.flips(orx, 'lc', 'vlpo', 0, D, { bin: 500, margin: 1 });
    ok(fb >= 4, 'without orexin it flips back and forth', { seed, fb });
    ok(fo <= 1, 'with orexin it stays awake', { seed, fo });
  }
});

// ============================================================ drugs
const daLevel = (b, st = {}) => m.modMean(sim(b, { duration: 1000, ...st }), 'da', 500, 1000);
const sncOnly = (drugs, opts = {}) => build([node('snc', 'snc', opts), node('d1', 'd1msn')], [edge('snc', 'd1', 'd1', 2)], drugs);

test('drugs: transmitter classes (precursor, enzyme, reuptake, releaser)', () => {
  const base = daLevel(sncOnly([]));
  ok(Math.abs(base - 1) < 0.05, 'normal level is 1', { base });
  ok(daLevel(sncOnly(['levodopa'])) > 2, 'precursor raises dopamine', {});
  const maob = daLevel(sncOnly(['maob']));
  ok(maob > 1.4 && maob < 2.2, 'enzyme inhibitor raises it modestly', { maob });
  ok(daLevel(sncOnly(['cocaine'])) > 3, 'reuptake blocker raises it a lot', {});
  // releaser works even when the dopamine cells are silenced
  const silenced = (drugs) => build([node('snc', 'snc'), node('d1', 'd1msn'), node('in', 'input'), node('inh', 'ctxI')],
    [edge('snc', 'd1', 'd1', 2), edge('in', 'inh', 'ampa', 3), edge('inh', 'snc', 'gabaa', 3)], drugs);
  const quiet = daLevel(silenced([]), { inputs: { in: C(40) } }), amph = daLevel(silenced(['amphetamine']), { inputs: { in: C(40) } });
  const levo = daLevel(silenced(['levodopa']), { inputs: { in: C(40) } });
  ok(quiet < 0.1 && amph > 0.8 && levo < 0.2, 'releaser needs no firing; precursor does', { quiet, amph, levo });
});

test('drugs: receptor classes (agonist, antagonist, PAM, channel block)', () => {
  // D2 agonist inhibits D2 cells even with no dopamine
  const d2 = (drugs, loss = 0) => build([node('in', 'input'), node('snc', 'snc', { loss }), node('d2', 'd2msn')], [edge('in', 'd2', 'ampa', 2), edge('snc', 'd2', 'd2', 2)], drugs);
  const st = { duration: 1000, inputs: { in: C(20) } };
  const none = m.hz(sim(d2([], 1), st), 'd2', 500, 1000), ag = m.hz(sim(d2(['daagonist'], 1), st), 'd2', 500, 1000);
  ok(ag < none * 0.8, 'agonist acts without the transmitter', { none, ag });
  // antagonist: removes dopamine's brake
  const norm = m.hz(sim(d2([]), st), 'd2', 500, 1000), blk = m.hz(sim(d2(['d2block']), st), 'd2', 500, 1000);
  ok(blk > norm * 1.15, 'antagonist removes the normal D2 effect', { norm, blk });
  // naloxone reverses morphine
  const mo = (drugs) => m.hz(sim(build([node('vg', 'vtagaba'), node('vta', 'vta')], [edge('vg', 'vta', 'gabaa', 1)], drugs), { duration: 3000 }), 'vta', 2000, 3000);
  const mB = mo([]), mM = mo(['morphine']), mN = mo(['morphine', 'naloxone']);
  ok(mM > mB * 2, 'morphine disinhibits VTA', { mM, mB });
  ok(mN - mB < 0.3 * (mM - mB), 'naloxone takes most of that away', { mN, mM, mB });
  // benzodiazepine PAM: existing inhibition gets stronger; none to enhance, no effect
  const inhB = (drugs, s = 1) => m.hz(sim(build([node('in', 'input'), node('E', 'ctxE'), node('I', 'ctxI')], [edge('in', 'E', 'ampa', 3), edge('in', 'I', 'ampa', 1), edge('I', 'E', 'gabaa', s)], drugs), { duration: 1000, inputs: { in: C(20) } }), 'E', 500, 1000);
  ok(inhB(['benzo']) < inhB([]) * 0.85, 'benzodiazepine deepens inhibition', { b: inhB(['benzo']), n: inhB([]) });
  // Na channel block: use-dependent
  const na = (hz, drugs) => m.hz(sim(build([node('in', 'input'), node('E', 'ctxE')], [edge('in', 'E', 'ampa', 3)], drugs), { duration: 1000, inputs: { in: C(hz) } }), 'E', 500, 1000);
  const lowCut = 1 - na(5, ['nablock']) / na(5, []), highCut = 1 - na(60, ['nablock']) / na(60, []);
  ok(na(60, []) > 80 && na(5, []) < 15, 'low and high rates', { lo: na(5, []), hi: na(60, []) });
  ok(highCut > 2 * lowCut && highCut > 0.5, 'sodium-channel block cuts high rates much more', { lowCut, highCut });
});

test('drugs: a D2 antagonist acts at every D2 receptor (two targets)', () => {
  const b = (drugs) => build([node('in', 'input'), node('snc', 'snc'), node('vta', 'vta'), node('d2', 'd2msn'), node('nac', 'nac')],
    [edge('in', 'd2', 'ampa', 2), edge('in', 'nac', 'ampa', 2), edge('snc', 'd2', 'd2', 2), edge('vta', 'nac', 'd2', 2)], drugs);
  const st = { duration: 1000, inputs: { in: C(20) } };
  const a = sim(b([]), st), d = sim(b(['d2block']), st);
  for (const id of ['d2', 'nac']) ok(m.hz(d, id, 500, 1000) > m.hz(a, id, 500, 1000) * 1.15, `${id} changes`, { before: m.hz(a, id, 500, 1000), after: m.hz(d, id, 500, 1000) });
});

test('drugs: SSRI: level up at once, raphe slows, the target effect grows over weeks', () => {
  const b = build([node('raphe', 'raphe'), node('in', 'input'), node('ctx', 'ctxE')],
    [edge('raphe', 'raphe', '5ht1a', 3), edge('in', 'ctx', 'ampa', 1), edge('raphe', 'ctx', '5ht1a', 2)]);
  const r = sim(b, { days: 42, step: 0.5, duration: 1000, inputs: { in: C(20) }, drugs: { ssri: [[7, 42]] } });
  const L = (a, z) => m.levelDays(r, 'raphe', a, z), R = (a, z) => m.hzDays(r, 'raphe', a, z), T = (a, z) => m.hzDays(r, 'ctx', a, z);
  const L0 = L(3, 7), L1 = L(7.4, 8.1), Lw = L(35, 42);
  ok(L1 > L0 * 1.4, 'serotonin rises at once', { L0, L1 });
  ok(R(7.4, 8.1) < R(3, 7) * 0.7, 'raphe firing drops (autoreceptors)', { before: R(3, 7), day1: R(7.4, 8.1) });
  ok(Lw > L1 * 1.4 && R(35, 42) > R(7.4, 8.1) * 1.3, 'over weeks the autoreceptors give way: raphe recovers, level climbs', { L1, Lw });
  const early = T(3, 7) - T(7.4, 8.1), late = T(3, 7) - T(35, 42);
  ok(early > 0 && late > 1.5 * early, 'the effect on the target is delayed', { early, late });
});

test('drugs: morphine: effect, tolerance, then withdrawal below baseline', () => {
  const b = build([node('vg', 'vtagaba'), node('vta', 'vta')], [edge('vg', 'vta', 'gabaa', 1)]);
  const r = sim(b, { days: 30, step: 0.5, duration: 1000, drugs: { morphine: [[2, 16]] } });
  const V = (a, z) => m.hzDays(r, 'vta', a, z);
  const base = V(0, 2), first = V(2, 2.6), onDrug = V(14, 16), off = V(16, 17.6), later = V(26, 30);
  ok(first > base * 2, 'first dose: VTA fires much more', { base, first });
  ok(onDrug < first - 0.5 * (first - base), 'tolerance: more than half the effect gone', { first, onDrug });
  ok(off < base * 0.5, 'stopping: VTA falls below its baseline', { base, off });
  ok(Math.abs(later - base) < 0.3 * base, 'and recovers over the next fortnight', { base, later });
});

test('drugs: schedules switch drugs on and off within a run', () => {
  const r = sim(sncOnly([]), { duration: 3000, drugs: { cocaine: [[1000, 2000]] } });
  ok(m.modMean(r, 'da', 1500, 2000) > 2 * m.modMean(r, 'da', 500, 1000), 'on in the window', {});
  ok(m.modMean(r, 'da', 2600, 3000) < 1.2, 'off after it', { after: m.modMean(r, 'da', 2600, 3000) });
});

// ============================================================ determinism
test('determinism: same build, stimulus and seed give identical results', () => {
  const st = { duration: 2000, noise: 0.8, init: { lc: 25 } };
  const a = sim(sleepBuild(), st, { seed: 7 }), b = sim(sleepBuild(), st, { seed: 7 }), c = sim(sleepBuild(), st, { seed: 8 });
  assert.deepEqual(Array.from(a.nodes.lc.rate), Array.from(b.nodes.lc.rate));
  ok(Array.from(a.nodes.lc.rate).some((x, k) => x !== c.nodes.lc.rate[k]), 'a different seed differs', {});
  const h1 = sim(dgBuild(), storeThenCue([PA], [0, 1])), h2 = sim(dgBuild(), storeThenCue([PA], [0, 1]));
  assert.deepEqual(Array.from(h1.nodes.ca3.rate), Array.from(h2.nodes.ca3.rate));
});
