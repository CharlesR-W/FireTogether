// Behaviour tests for the spiking engine: the specification of what each part
// does. Numbers here are the contract level designers rely on (see the header
// of src/engine/spiking.js). Run: node --test test/spiking.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateSpiking as sim } from '../src/engine/spiking.js';
import * as m from '../src/engine/measure.js';

// ---- tiny build helpers
const node = (id, type, extra = {}) => ({ id, type, port: id, ...extra });
const edge = (from, to, receptor, strength = 1, extra = {}) => ({ id: extra.id ?? `${from}-${to}-${receptor}`, from, to, receptor, strength, ...extra });
const run = (nodes, edges, stimulus, opts = {}) => sim({ nodes, edges }, stimulus, opts);
const ok = (cond, msg, info) => assert.ok(cond, `${msg} :: ${JSON.stringify(info)}`);

// one input onto one cell, single spike at 50 ms; returns the result
function onePulse(type, receptor, strength, extra = {}) {
  return run([node('in', 'input'), node('c', type, extra.node)], [edge('in', 'c', receptor, strength)],
    { duration: 200, inputs: { in: { kind: 'spikes', times: [50] } } }, extra.opts);
}
const depol = (r, id = 'c') => m.peakV(r, id, 0, 200) - m.meanV(r, id, 0, 40);

test('strength semantics: AMPA 1 ~40 %, 2 ~70 % of the way to threshold, 3 fires', () => {
  const gap = 15; // rest -65, threshold -50
  const d1 = depol(onePulse('pyr', 'ampa', 1)) / gap;
  const d2 = depol(onePulse('pyr', 'ampa', 2)) / gap;
  ok(d1 > 0.3 && d1 < 0.5, 'AMPA 1', { d1 });
  ok(d2 > 0.6 && d2 < 0.85, 'AMPA 2', { d2 });
  for (const type of ['pyr', 'pv', 'bare', 'relay', 'vip'])
    ok(onePulse(type, 'ampa', 3).nodes.c.spikes.length === 1, `AMPA 3 fires ${type}`, {});
});

test('GABA-A 2 arriving with AMPA 3 vetoes it; GABA-A 1 or a late GABA-A 2 does not', () => {
  const veto = (gs, tInh) => run([node('e', 'input'), node('i', 'input'), node('c', 'pyr')],
    [edge('e', 'c', 'ampa', 3), edge('i', 'c', 'gabaa', gs)],
    { duration: 200, inputs: { e: { kind: 'spikes', times: [50] }, i: { kind: 'spikes', times: [tInh] } } }).nodes.c.spikes.length;
  assert.equal(veto(2, 50), 0, 'coincident GABA-A 2 vetoes');
  assert.equal(veto(2, 49), 0, 'GABA-A 2 just before vetoes');
  assert.equal(veto(1, 50), 1, 'GABA-A 1 is too weak');
  assert.equal(veto(2, 70), 1, 'GABA-A after the AMPA does nothing');
});

test('GABA-A near rest mostly shunts; GABA-B pulls well below rest, slowly', () => {
  const a = onePulse('pyr', 'gabaa', 3), b = onePulse('pyr', 'gabab', 3);
  const hypA = m.meanV(a, 'c', 0, 40) - m.minV(a, 'c', 40, 200);
  const hypB = m.meanV(b, 'c', 0, 40) - m.minV(b, 'c', 40, 200);
  ok(hypA < 5, 'GABA-A hyperpolarises little at rest', { hypA });
  ok(hypB > 5, 'GABA-B hyperpolarises', { hypB });
  // GABA-B is slow: little at 55 ms, strong at 120 ms
  const v = (r, t) => r.nodes.c.v[Math.round(t / (r.t[1] - r.t[0]))];
  ok(v(b, 55) > -66.5 && v(b, 120) < -69, 'GABA-B slow onset and long', { v55: v(b, 55), v120: v(b, 120) });
});

test('temporal summation depends on the membrane time constant', () => {
  // two AMPA 1 spikes 10 ms apart: the slow pyramidal cell sums them, the fast PV cell much less
  const ratio = (type) => {
    const one = depol(onePulse(type, 'ampa', 1));
    const two = run([node('in', 'input'), node('c', type)], [edge('in', 'c', 'ampa', 1)],
      { duration: 200, inputs: { in: { kind: 'spikes', times: [50, 60] } } });
    return depol(two) / one;
  };
  const rp = ratio('pyr'), rf = ratio('pv');
  ok(rp > 1.4 && rp - rf > 0.25, 'pyr sums more than pv', { rp, rf });
});

test('Ca-activated K: the pyramidal rate falls to under half over a 500 ms step', () => {
  const r = run([node('c', 'pyr')], [], { duration: 600, inputs: { c: { kind: 'current', amp: 2, start: 50, end: 550 } } });
  const early = m.rate(r, 'c', 50, 150), late = m.rate(r, 'c', 450, 550);
  ok(early > 20 && late < early / 2, 'adapts', { early, late });
  const b = run([node('c', 'bare')], [], { duration: 600, inputs: { c: { kind: 'current', amp: 2, start: 50, end: 550 } } });
  ok(m.rate(b, 'c', 450, 550) > 0.8 * m.rate(b, 'c', 50, 150), 'bare cell does not adapt', {});
});

test('Kv3: PV follows 200 Hz one-for-one, pyramidal cannot', () => {
  const f = (type) => {
    const r = run([node('in', 'input'), node('c', type)], [edge('in', 'c', 'ampa', 3)],
      { duration: 300, inputs: { in: { kind: 'regular', hz: 200, start: 50, end: 250 } } });
    return m.followRatio(r, 'c', 'in', 50, 260, 3);
  };
  const pv = f('pv'), pyr = f('pyr');
  ok(pv > 0.95 && pyr < 0.75, 'following', { pv, pyr });
});

test('T-type Ca: relay cell bursts (>= 3 spikes) after 200 ms of hyperpolarisation, not after 20 ms', () => {
  const after = (len) => {
    const r = run([node('c', 'relay')], [], { duration: 500, inputs: { c: { kind: 'current', amp: -1, start: 100, end: 100 + len } } });
    return { n: m.count(r, 'c', 100 + len, 100 + len + 60), b: m.bursts(r, 'c', 100 + len, 100 + len + 60) };
  };
  const long = after(200), short = after(20);
  ok(long.n >= 3 && long.b.length >= 1, 'long hyperpolarisation -> burst', long);
  ok(short.n === 0, 'short hyperpolarisation -> nothing', short);
});

test('pacemaker fires rhythmically with no input', () => {
  const r = run([node('c', 'pace')], [], { duration: 3000 });
  const hz = m.rate(r, 'c', 500, 3000), cv = m.cv(r, 'c', 500, 3000);
  ok(hz >= 1 && hz <= 12 && cv < 0.2, 'rhythmic', { hz, cv });
});

test('NMDA: alone barely moves a resting cell; with AMPA or prior depolarisation it adds a long tail', () => {
  const n2 = depol(onePulse('pyr', 'nmda', 2)), n3 = depol(onePulse('pyr', 'nmda', 3));
  ok(n2 < 2.5 && n3 < 4, 'NMDA alone at rest', { n2, n3 });
  const tail = (edges, opts) => {
    const r = run([node('in', 'input'), node('c', 'pyr', { opts })], edges.map(([rec, s]) => edge('in', 'c', rec, s)),
      { duration: 300, inputs: { in: { kind: 'spikes', times: [50] } } });
    return m.meanV(r, 'c', 70, 150) - m.meanV(r, 'c', 0, 40);
  };
  const ampa = tail([['ampa', 2]]), both = tail([['ampa', 2], ['nmda', 3]]);
  ok(both - ampa > 1, 'NMDA with AMPA adds a tail', { ampa, both });
  const restNm = tail([['nmda', 3]]), depNm = tail([['nmda', 3]], { bias: 0.6 });
  ok(depNm > 2 * restNm, 'NMDA on a depolarised cell', { restNm, depNm });
});

test('feedforward inhibition narrows the coincidence window to a few ms', () => {
  // two inputs, AMPA 2 each onto a pyramidal cell; together they fire it.
  const fires = (dt, ffi, delay = 2) => {
    const nodes = [node('a', 'input'), node('b', 'input'), node('c', 'pyr')];
    const edges = [edge('a', 'c', 'ampa', 2), edge('b', 'c', 'ampa', 2)];
    if (ffi) {
      nodes.push(node('i', 'pv'));
      edges.push(edge('a', 'i', 'ampa', 3), edge('b', 'i', 'ampa', 3), edge('i', 'c', 'gabaa', 3, { delay }));
    }
    const r = run(nodes, edges, { duration: 150, inputs: { a: { kind: 'spikes', times: [50] }, b: { kind: 'spikes', times: [50 + dt] } } });
    return r.nodes.c.spikes.length > 0;
  };
  // The inhibitory synapse gets delay 2 (the extra synapse of the disynaptic path); with
  // the default 1 ms the PV cell is so quick that it vetoes even exactly coincident input.
  const width = (ffi, delay) => { let w = -1; for (let d = 0; d <= 20; d += 0.5) if (fires(d, ffi, delay)) w = d; return w; };
  const wOpen = width(false), w2 = width(true, 2), w3 = width(true, 3), w1 = width(true, 1);
  ok(wOpen >= 8 && w2 >= 0 && w2 <= 4 && w3 > w2 && w3 <= 5 && w1 === -1, 'window', { wOpen, w1, w2, w3 });
});

test('short-term plasticity: dep weakens and fac strengthens over a 50 Hz train', () => {
  const amps = (stp) => {
    const r = run([node('in', 'input'), node('c', 'pyr')], [edge('in', 'c', 'ampa', 1, { stp })],
      { duration: 300, inputs: { in: { kind: 'regular', hz: 50, start: 50, end: 150 } } });
    return [50, 70, 90, 110, 130].map((t) => m.peakV(r, 'c', t, t + 15) - m.meanV(r, 'c', t - 0.5, t + 0.5));
  };
  const d = amps('dep'), f = amps('fac'), n = amps('none');
  ok(d[4] < 0.6 * d[0], 'depressing', d);
  ok(f[4] > 1.5 * f[0], 'facilitating', f);
  ok(Math.abs(n[4] / n[0] - 1) < 0.3, 'static', n);
});

test('recurrent excitation runs away; weak recurrence does not', () => {
  const net = (s) => {
    const nodes = [node('in', 'input')], edges = [];
    for (let a = 0; a < 4; a++) {
      nodes.push(node(`p${a}`, 'pyr'));
      edges.push(edge('in', `p${a}`, 'ampa', 1));
      for (let b = 0; b < 4; b++) if (a !== b) edges.push(edge(`p${a}`, `p${b}`, 'ampa', s));
    }
    return run(nodes, edges, { duration: 1000, inputs: { in: { kind: 'drive', hz: 400 } } });
  };
  const strong = net(3), weak = net(1);
  ok(strong.flags.runaway, 'strong recurrence runs away', strong.flags);
  ok(!weak.flags.runaway, 'weak recurrence stays put', weak.flags);
});

// The PING loop used by level 3-4: 3 pyramidal cells with independent drive, one PV.
function ping(inh, hz, seed = 1) {
  const nodes = [node('in', 'input'), node('v', 'pv')], edges = [];
  for (const p of ['p1', 'p2', 'p3']) {
    nodes.push(node(p, 'pyr'));
    edges.push(edge('in', p, 'ampa', 1), edge(p, 'v', 'ampa', 3), edge('v', p, inh, 3));
  }
  return run(nodes, edges, { duration: 1000, inputs: { in: { kind: 'drive', hz } } }, { seed });
}

test('PING: pyramidal-PV loop keeps a gamma beat over a threefold drive range; GABA-B is far too slow', () => {
  for (const hz of [450, 800, 1350]) {
    const r = ping('gabaa', hz), q = m.rhythm(r, ['p1', 'p2', 'p3'], 200, 1000);
    ok(q.hz >= 25 && q.hz <= 60 && q.cv < 0.4 && !r.flags.runaway, `GABA-A gamma at drive ${hz}`, q);
    const b = ping('gabab', hz), qb = m.rhythm(b, ['p1', 'p2', 'p3'], 200, 1000);
    ok(qb.perSec < 25 && m.meanRate(b, ['p1', 'p2', 'p3'], 200, 1000) < 10, `GABA-B slow at drive ${hz}`, qb);
  }
});

test('mutual inhibition plus adaptation alternates', () => {
  const nodes = [node('a', 'pyr'), node('b', 'pyr'), node('ia', 'pv'), node('ib', 'pv')];
  const edges = [edge('a', 'ia', 'ampa', 3), edge('ia', 'b', 'gabaa', 3), edge('b', 'ib', 'ampa', 3), edge('ib', 'a', 'gabaa', 3)];
  const r = run(nodes, edges, { duration: 3000, inputs: { a: { kind: 'current', amp: 1.6 }, b: { kind: 'current', amp: 1.5 } } });
  const alt = m.alternation(r, 'a', 'b', 500, 3000, 50);
  ok(alt.switches >= 4 && alt.overlap < 0.25, 'alternates', alt);
});

test('NMDA recurrent excitation holds a 100 ms cue for over 1 s; a pulse of inhibition clears it', () => {
  const nodes = [node('cue', 'input'), node('stop', 'input'), node('i', 'pv')], edges = [];
  const P = ['p0', 'p1', 'p2', 'p3'];
  for (const p of P) {
    nodes.push(node(p, 'pyr'));
    edges.push(edge('cue', p, 'ampa', 2), edge('i', p, 'gabaa', 3));
    for (const q of P) if (p !== q) edges.push(edge(p, q, 'nmda', 3));
  }
  edges.push(edge('stop', 'i', 'ampa', 3));
  const r = run(nodes, edges, { duration: 2500, inputs: { cue: { kind: 'poisson', hz: 100, start: 100, end: 200 }, stop: { kind: 'regular', hz: 200, start: 1600, end: 1650 } } });
  const held = m.meanRate(r, P, 1100, 1550), after = m.meanRate(r, P, 1800, 2500), before = m.meanRate(r, P, 0, 100);
  ok(held > 5 && after < 1 && before === 0 && !r.flags.runaway, 'persistent', { held, after });
});

// ---- long-term plasticity

test('hebb strengthens only the paired input', () => {
  const nodes = [node('a', 'input'), node('b', 'input'), node('t', 'input'), node('c', 'pyr')];
  const edges = [edge('a', 'c', 'ampa', 1, { rule: 'hebb', id: 'A' }), edge('b', 'c', 'ampa', 1, { rule: 'hebb', id: 'B' }), edge('t', 'c', 'ampa', 3)];
  const train = { duration: 6000, inputs: { a: { kind: 'regular', hz: 5 }, t: { kind: 'regular', hz: 5, phase: 3 }, b: { kind: 'regular', hz: 5, phase: 100 } } };
  const r = run(nodes, edges, { duration: 200, train });
  const dA = m.weightChange(r, 'A'), dB = m.weightChange(r, 'B');
  ok(dA > 0.5 && Math.abs(dB) < 0.1 * dA, 'paired only', { dA, dB });
});

test('unopposed hebb saturates; synaptic scaling (homeo) or stdp prevents it', () => {
  const mk = (rule, homeo) => {
    const nodes = [node('c', 'pyr', { opts: { homeo } })], edges = [], inputs = {};
    for (let k = 0; k < 8; k++) {
      nodes.push(node(`i${k}`, 'input'));
      edges.push(edge(`i${k}`, 'c', 'ampa', 1, { rule, id: `e${k}` }));
      inputs[`i${k}`] = { kind: 'poisson', hz: 20 };
    }
    const r = run(nodes, edges, { duration: 1000, inputs, train: { duration: 15000, inputs } });
    const ws = edges.map((e) => r.edges[e.id].wEnd);
    return { sat: r.flags.saturated, mean: ws.reduce((a, b) => a + b) / ws.length, hz: m.rate(r, 'c', 0, 1000) };
  };
  const h = mk('hebb', false), hh = mk('hebb', true), s = mk('stdp', false);
  ok(h.sat && h.mean > 2.9, 'hebb alone saturates', h);
  ok(!hh.sat && hh.mean < 2 && hh.hz < h.hz / 2, 'homeo holds it', hh);
  ok(s.mean < 2 && s.hz < h.hz / 2, 'stdp holds it (weights spread out, some may reach the ceiling)', s);
});

test('stdp: pre before post strengthens, post before pre weakens', () => {
  const pair = (lag) => {
    const r = run([node('a', 'input'), node('c', 'pyr')], [edge('a', 'c', 'ampa', 1, { rule: 'stdp', id: 'A' })],
      { duration: 100, train: { duration: 3000, inputs: { a: { kind: 'regular', hz: 5, phase: 50 }, c: { kind: 'regular', hz: 5, phase: 50 + lag } } } });
    return m.weightChange(r, 'A');
  };
  const ltp = pair(10), ltd = pair(-10), far = pair(100);
  ok(ltp > 0.2 && ltd < -0.2 && Math.abs(far) < 0.05, 'stdp', { ltp, ltd, far });
});

test('gated (three-factor): only the dopamine-paired cue is learned', () => {
  // cues A and B each fire the cell (strength 3, no learning ceiling); dopamine follows A only
  const nodes = [node('a', 'input'), node('b', 'input'), node('c', 'pyr'), node('d', 'da')];
  const edges = [edge('a', 'c', 'ampa', 1, { rule: 'gated', id: 'A' }), edge('b', 'c', 'ampa', 1, { rule: 'gated', id: 'B' }),
    edge('a', 'c', 'ampa', 3, { id: 'a3' }), edge('b', 'c', 'ampa', 3, { id: 'b3' })];
  // trials 4 s apart so that dopamine (decay ~0.5 s) and eligibility (~1 s) from one cue do not reach the other
  const train = { duration: 4000, repeat: 8, inputs: { a: { kind: 'spikes', times: [100] }, b: { kind: 'spikes', times: [2000] }, d: { kind: 'bursts', every: 4000, n: 4, hz: 50, start: 300, end: 400 } } };
  const r = run(nodes, edges, { duration: 100, train });
  const dA = m.weightChange(r, 'A'), dB = m.weightChange(r, 'B');
  ok(dA > 0.3 && dB < 0.25 * dA, 'gated', { dA, dB });
});

test('istdp brings an over-excited cell to its target rate', () => {
  const nodes = [node('e', 'input'), node('i', 'input'), node('c', 'pyr', { opts: { targetHz: 10 } })];
  const edges = [edge('e', 'c', 'ampa', 1), edge('i', 'c', 'gabaa', 0.2, { rule: 'istdp', id: 'I' })];
  const inputs = { e: { kind: 'drive', hz: 2000 }, i: { kind: 'poisson', hz: 400 } };
  const before = run(nodes, edges, { duration: 2000, inputs, learn: false });
  const after = run(nodes, edges, { duration: 2000, inputs, train: { duration: 10000, inputs } });
  const h0 = m.rate(before, 'c', 0, 2000), h1 = m.rate(after, 'c', 0, 2000);
  ok(h0 > 25 && h1 > 5 && h1 < 16, 'istdp', { h0, h1, w: m.weight(after, 'I') });
});

test('deterministic for a seed; seeds differ', () => {
  const a = ping('gabaa', 800, 7), b = ping('gabaa', 800, 7), c = ping('gabaa', 800, 8);
  assert.deepEqual(a.nodes.p1.spikes, b.nodes.p1.spikes);
  assert.deepEqual(Array.from(a.nodes.v.v), Array.from(b.nodes.v.v));
  assert.notDeepEqual(a.nodes.p1.spikes, c.nodes.p1.spikes);
});

test('speed: 1 s of 10 cells well under 50 ms', () => {
  const nodes = [node('in', 'input')], edges = [];
  for (let k = 0; k < 8; k++) { nodes.push(node(`p${k}`, 'pyr')); edges.push(edge('in', `p${k}`, 'ampa', 1)); }
  nodes.push(node('v', 'pv'));
  for (let k = 0; k < 8; k++) edges.push(edge(`p${k}`, 'v', 'ampa', 2), edge('v', `p${k}`, 'gabaa', 2));
  const go = () => run(nodes, edges, { duration: 1000, inputs: { in: { kind: 'drive', hz: 800 } } });
  go(); go();
  const t0 = performance.now();
  for (let k = 0; k < 5; k++) go();
  const ms = (performance.now() - t0) / 5;
  ok(ms < 50, 'fast enough', { ms });
});

test('SOM inhibition (ipscTau 40) lasts longer than PV inhibition', () => {
  // force one spike in the interneuron at 50 ms; compare the GABA-A response at 90 ms in a pyr
  // held depolarised so the inhibition shows as a dip
  const dip = (type) => {
    const r = run([node('x', type), node('c', 'pyr', { opts: { bias: 0.8 } })], [edge('x', 'c', 'gabaa', 2)],
      { duration: 200, inputs: { x: { kind: 'spikes', times: [50] } } });
    const base = m.meanV(r, 'c', 30, 50);
    return { early: base - m.minV(r, 'c', 50, 60), late: base - m.meanV(r, 'c', 88, 92) };
  };
  const pv = dip('pv'), som = dip('som');
  ok(pv.early > 1 && som.early > 1, 'both inhibit', { pv, som });
  ok(som.late > 2 * pv.late + 0.5, 'SOM still inhibits 40 ms later', { pv, som });
});

test('regular trains: times from an integer index, the end is exclusive (300 Hz over 100 ms = 30)', () => {
  // (repeated addition of 10/3 ms used to land a 31st spike on the excluded end)
  const r = run([node('in', 'input')], [], { duration: 400, inputs: { in: { kind: 'regular', hz: 300, start: 200, end: 300 } } });
  const s = r.nodes.in.spikes;
  assert.equal(s.length, 30);
  ok(s.at(-1) < 300 - 1e-3, 'last spike before the end', { last: s.at(-1) });
  assert.equal(run([node('in', 'input')], [], { duration: 100, inputs: { in: { kind: 'regular', hz: 50, start: 0, end: 100 } } }).nodes.in.spikes.length, 5);
});

test('drive: parallel edges to one cell get independent trains; the first keeps its seed', () => {
  const nodes = [node('in', 'input'), node('c', 'pyr')];
  const stim = { duration: 500, inputs: { in: { kind: 'drive', hz: 200 } } };
  const one = run(nodes, [edge('in', 'c', 'ampa')], stim).nodes.in.spikes;
  const two = run(nodes, [edge('in', 'c', 'ampa'), edge('in', 'c', 'nmda')], stim).nodes.in.spikes;
  ok(one.length > 50, 'drive produced spikes', { n: one.length });
  const set2 = new Set(two);
  ok(one.every((t) => set2.has(t)), 'first edge keeps its train', {});
  ok(new Set(two).size > one.length * 1.8, 'second train is not a copy of the first', { one: one.length, uniq: new Set(two).size });
});
