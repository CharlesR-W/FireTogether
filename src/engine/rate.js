// Population-rate simulator (chapters 5-6). See docs/INTERFACES.md §4.
//
// ============================================================================
// MODEL (read this if you design a chapter 5 or 6 level)
// ============================================================================
// A node is a population of thousands of cells, described by one number: its
// mean firing rate r (Hz). Internally every population works in its own
// "reference units" u = r / ref, where `ref` is the rate the population reaches
// when strongly driven (part params). That makes strengths mean the same thing
// whatever the absolute rates of the two ends.
//
//   tau * du/dt = F( g * (b + I + shift + noise) ) - u
//   F(x)        = softmin( softplus(x), umax ),   umax = max / ref
//
// * b, the resting drive, is set so that F(b) is the part's tonic baseline
//   `base` (Hz): the rate with no input at all. Populations with base 0 sit
//   `thr` drive units below threshold (default 0.15: under 1 Hz at rest).
//   softplus has sharpness 12, so the curve is threshold-linear (slope 1 in
//   reference units) with a rounded corner, up to a rounded ceiling at `max` Hz.
// * I is the summed fast synaptic input (below); shift and g come from slow
//   modulatory receptors; noise from stimulus.noise.
// * Dale: a population's sign/transmitter come from its part. Glutamate
//   excites, GABA inhibits, modulatory transmitters (da, ne, 5ht, ach, ha, orx,
//   ado, opi) act only through modulatory receptors.
//
// Time: dt = 0.5 ms (opts.dt), exponential Euler throughout (stable for any
// tau). Every node and edge is deterministic; noise is seeded (opts.seed).
//
// ---------------------------------------------------------------------------
// FAST PROJECTIONS (receptor ampa, nmda, gabaa, gabab, or any non-modulatory
// receptor part). Sign from the source population. Each edge low-pass filters
// the source's output with the receptor's time constant (receptor part `tau`;
// fallback ampa 2, nmda 100, gabaa 8, gabab 200 ms) after `delay` ms (default
// 1). Contribution to the target, in drive units:
//     sign * W(strength) * (source rate / source ref)
//     W(1) = 0.6, W(2) = 1.2, W(3) = 2.4   (fractional strengths interpolate)
// Meaning, for a source firing at its reference rate:
//   - strength 2 excitation lifts a resting (near-silent) target to about 1.2x
//     its own reference rate (e.g. cortex at 20 Hz -> striatum ~ 20 Hz);
//   - strength 2 inhibition removes 1.2 reference-rates of drive: enough to
//     silence a tonically active target (GPi at 70 Hz, ref 100) outright;
//     strength 1 roughly halves it.
//   - an excitatory population exciting ITSELF at strength 2 or 3 has loop
//     gain > 1 and runs away to its ceiling unless inhibition holds it.
// No NMDA voltage dependence in this engine: nmda is just slow excitation.
//
// MODULATORY PROJECTIONS (receptor parts with params.mod, defined in
// parts/modulators.js: d1, d2, a1, a2a, ox, h1, alpha1, alpha2, m1, 5ht1a,
// 5ht2a, mu). The source releases transmitter into a pool with level c
// (1 = the level when the source fires at its baseline):
//     tau_c * dc/dt = P * (rate * (1-loss) / norm + R) - U * c,  tau_c = 100 ms
// norm = the source's base rate (inputs: opts.norm, default 5 Hz); P, U, R are
// 1, 1, 0 unless a drug changes them. Occupancy of the receptor:
//     occ = (c + A) / (1 + c + A + B)       (A agonist, B antagonist terms)
// so occ = 0.5 at the normal level. Stimulation s = M(strength) * occ * (1+PAM)
// with M(1) = 0.5, M(2) = 1, M(3) = 2, filtered with the receptor's tau
// (~0.5-1 s: modulators act over about a second, not milliseconds). The target
// then gets  shift += params.shift * (s - h)  and  g *= 1 + params.gain * (s - h)
// summed over its modulatory inputs. Example: d1 at strength 2 and normal
// dopamine adds +0.08 drive and multiplies gain by 1.4; with dopamine near
// zero both vanish. An autoreceptor is just a self-edge (raphe -> raphe 5ht1a).
// Receptors listed in a population's params.express (or node.opts.express) exist
// on it even with no projection (e.g. mu on VTA GABA cells), stimulated by the
// receptor's endogenous `tone` (default 0), so drugs can reach them.
//
// SLOW ADAPTATION (the second clock). Every modulatory receptor instance has a
// homeostatic variable h (the receptor's numbers and second messengers) that
// drifts to oppose any sustained change from the resting stimulation s0:
//     tauSlow * dh/dt = adapt * (s - s0) - h
// s0 is measured in a drug-free settling run. adapt (0..1) and tauSlow (days)
// are receptor params; `adaptAuto` replaces adapt when the receptor sits on a
// population releasing the same transmitter (an autoreceptor). Consequences:
// tolerance (effect fades under a sustained agonist), withdrawal (an opposite
// rebound when it stops, decaying over tauSlow), supersensitivity after an
// antagonist, and the delayed SSRI effect (autoreceptors desensitise over
// days). Edge override: edge.adapt.
//
// TWO CLOCKS. A normal run is on the fast clock (ms; tauSlow is days, so h
// barely moves). For days of game time set stimulus.days: the engine then takes
// quasi-static slow steps of stimulus.step days (default 0.25): at each step it
// runs the fast network for stimulus.duration ms (default 1000, continuing from
// the previous state), averages the second half, records ONE sample, then
// advances every h, and every population with tau > 1 minute, by the step
// size. Drug schedules in stimulus.drugs are then in days.
//
// DRUGS (parts of kind 'drug', parts/drugs.js; params { class, targets, dose,
// potency }). Listed in build.drugs (ids, or { id, dose }) they are in force for
// the whole run; stimulus.drugs schedules them instead (see below). A drug acts
// everywhere its target exists in the build. With d = dose * potency:
//   agonist     modulatory receptor: A += 3d.  fast receptor: every target of an
//               edge with that receptor gets sign*0.5d drive.
//   antagonist  modulatory: B += 6d.  fast: those edges' weights / (1 + 4d).
//   partial     partial agonist: modulatory: A += 2d and B += 3d together, so
//               occupancy is pulled towards a middling value from either side
//               (it lowers the effect where the transmitter is high and barely
//               changes it where the transmitter is normal). fast: a little
//               drive (0.25d) and weights / (1 + 2d).
//   pam         positive allosteric modulator: fast receptor weights * (1 + d);
//               modulatory stimulation * (1 + d). Needs the transmitter there.
//   reuptake    transmitter t: U / (1 + 3d)  (level rises ~4x at d = 1)
//   enzyme      transmitter t: U / (1 + 0.8d) (breakdown slowed: ~1.8x)
//   precursor   transmitter t: P * (1 + 2d)  (more released per spike)
//   releaser    transmitter t: R += 1.5d (release without firing), U / (1 + d)
//   channel     target 'nav': use-dependent sodium-channel block on every
//               population: rate / (1 + d * rate / 40 Hz). Cuts 100 Hz by ~70%
//               but 10 Hz by only ~20%.
// Drugs act at once (their effect still rises over the receptor's ~1 s).
//
// UNITS (patterns). node.opts.units = n (or part params.units) makes a node n
// parallel sub-populations ("units": channels, or the elements of a pattern).
// Its result has .rate (mean over units) and .units[k] (each unit's trace).
// An edge between nodes with nA and nB units maps by edge.map:
//   'topo'   unit k -> unit k (if counts differ, in blocks). Default when
//            nA == nB and the edge is not a self-loop.
//   'all'    each target unit gets the MEAN of all source units (a self-loop
//            leaves out the unit itself). Default otherwise (incl. 1 <-> n).
//   'random' each target unit gets the mean of a fixed random subset of
//            round(edge.p * nA) source units (edge.p default 0.3), fixed by
//            the from/to pair so the same wiring always gets the same map.
// Means, not sums, so strength means the same at any unit count.
// A population with params.basis { spacing, width } (granule cells) turns a
// step of input into a time basis: unit k responds from k*spacing to
// k*spacing+width ms after the input starts (a stand-in for the varied delays of
// the granule layer).
// A population with params.sparse = f (dentate gyrus) keeps only the most
// driven round(f * n) units firing: the drive of the next unit down is taken
// off all of them (a stand-in for strong local inhibition). Ties all fire.
//
// PLASTICITY (edge.rule; fast edges). Weights are in strength units, start at
// the edge's strength (or edge.w0), bounded [0, 3]; edge.eta scales the rate.
// pre/post are source/target activity in reference units, capped at 2.
//   hebb      with a, b = how active pre and post are (0 below 1/4 of the
//             reference rate, 1 above 3/4, linear between):
//             dW/dt = 0.03 (a b (3 - W) - (a + b - 2ab) W)/3. Both sides
//             active: W -> 3; only one side active: W -> 0; both silent: kept.
//             One exposure of ~200 ms is enough (fast, as in CA3); storing an
//             overlapping pattern later overwrites the links it contradicts.
//   antihebb  co-activity weakens an excitatory / strengthens an inhibitory
//             synapse (0.01 pre post), slowly relaxing back to its start.
//   gated     dopamine-gated: an eligibility tag (pre*post, fades over 1 s) is
//             turned into change by dopamine above (LTP) or below (LTD) its
//             normal level, read from da projections onto the target (else
//             the build's mean dopamine).
//   cf        climbing-fibre rule (cerebellum): the synapse weakens when its
//             input is active (above its resting rate) together with excess
//             activity of a "teacher" (params.teacher: io) projecting to the
//             same target; with input alone it slowly strengthens back.
//             Weakening reads a trace of the input that lags it by ~tauTrace
//             (50 ms), so input just before the teacher's signal counts most.
// Plasticity is on during stimulus.train and the recorded run (or only inside
// stimulus.learn windows [[t0, t1], ...]); never while settling.
//
// ---------------------------------------------------------------------------
// STIMULUS (fields this engine reads)
//   duration      ms (default 1000)
//   inputs        by port (or node id) of an `input` node:
//     { kind: 'rate', points: [[t, hz], ...] }  piecewise-linear, held at ends
//     { kind: 'regular' | 'poisson' | 'const', hz, start, end }  constant hz
//     { kind: 'pattern', hz: 20, steps: [{ start, end, on: [unit idx] , hz? }] }
//     { kind: 'spikes', times }  each time = a 5 ms pulse of 200 Hz
//     any kind may add  on: [unit idx]  or  mask: [per-unit factor]
//   noise         0..1, seeded fluctuations in every population's drive
//                 (Ornstein-Uhlenbeck, 50 ms; noise 1 = SD 0.4 drive units)
//   settle        ms run before t = 0 with inputs at their t = 0 values and no
//                 plasticity (default 1500). It is run drug-free first (to find
//                 resting stimulations), then again with the t = 0 drugs if any.
//   init          { portOrId: hz or [hz per unit] } starting rates (before settle)
//   drugs         { drugId: [[t0, t1], ...] | { on: [[t0, t1]], dose } } windows
//                 in ms (days when `days` is set); overrides build.drugs for it
//   learn         [[t0, t1], ...] plasticity windows (default: whole run)
//   train         { trials, duration, inputs, gap } run before the recorded
//                 test with plasticity on (weights are kept; edges[id].w has one
//                 sample per trial at negative times)
//   days, step    slow-clock protocol (see TWO CLOCKS)
// OPTS: { seed = 1, dt = 0.5, sample = 1 (ms between recorded samples) }
// NODE OPTS: units, loss (0..1 fraction of the population lost: output and
//   release scale by 1-loss; .rate still shows the survivors), express,
//   ref/norm/transmitter (input nodes), base (override tonic rate, Hz).
// EDGE FIELDS: receptor, strength, delay, map, p, rule, w0, eta, adapt.
//
// RESULT (INTERFACES §4) plus: nodes[id].units (per-unit Float32Arrays),
// nodes[id].level (transmitter level c of a releasing node), mods[tx] (mean
// level of each modulatory transmitter), edges[id] = { w, wt, final, pairs } for
// plastic edges, tDays (slow clock), flags:
//   runaway / runawayNodes  a population at >= 90% of its ceiling for a quarter
//                           of the run or at the end
//   silent / silentNodes    every population (resp. this one) under 1 Hz throughout
//   unstable                a NaN was caught (should never happen)
// energy = sum over populations of the integral of rate (Hz s).
// ============================================================================

import { parts } from './parts/index.js';
import { rngFor } from './rng.js';

export const DT = 0.5;
const FAST_TAU = { ampa: 2, nmda: 100, gabaa: 8, gabab: 200 };
export const W_FAST = [0, 0.6, 1.2, 2.4];
export const W_MOD = [0, 0.5, 1, 2];
const MOD_TX = new Set(['da', 'ne', '5ht', 'ach', 'ha', 'orx', 'ado', 'opi']);
const SHARP = 12;
const TAU_C = 100;
const DAY = 86400000;
const NOISE_TAU = 50, NOISE_SD = 0.4;
const NAV_HZ = 40;
export const RULES = {
  hebb: { eta: 0.03 },
  antihebb: { eta: 0.01, relax: 1e-4 },
  gated: { eta: 0.01, tauElig: 1000 },
  cf: { eta: 0.004, ltp: 0.0003, w0: 3, tauTrace: 50 },
};
const DRUG_K = { agonist: 3, antagonist: 6, antagonistFast: 4, reuptake: 3, enzyme: 0.8, precursor: 2, releaser: 1.5, partialAg: 2, partialAnt: 3 };

const interp = (tab, w) => {
  if (w <= 0) return 0;
  if (w >= 3) return tab[3] * w / 3;
  const i = Math.floor(w), f = w - i;
  return tab[i] + f * (tab[Math.min(3, i + 1)] - tab[i]);
};
const sp = (x) => { const y = SHARP * x; return y > 30 ? x : Math.log1p(Math.exp(y)) / SHARP; };
const spInv = (y) => { const z = SHARP * y; return z > 30 ? y : Math.log(Math.expm1(Math.max(z, 1e-9))) / SHARP; };
const TOP = 4; // sharpness of the ceiling's rounding
const spT = (x) => { const y = TOP * x; return y > 30 ? x : Math.log1p(Math.exp(y)) / TOP; };
const spTInv = (y) => { const z = TOP * y; return z > 30 ? y : Math.log(Math.expm1(Math.max(z, 1e-9))) / TOP; };
const curve = (x, umax) => Math.max(0, umax - spT(umax - sp(x)));
const curveInv = (u, umax) => spInv(umax - spTInv(umax - Math.min(u, 0.98 * umax)));
const clip2 = (x) => (x < 0 ? 0 : x > 2 ? 2 : x);

function partOf(type) {
  const p = parts[type];
  if (!p) throw new Error(`rate engine: unknown part ${type}`);
  return p;
}
const txSign = (tx) => (tx === 'glu' ? 1 : tx === 'gaba' ? -1 : 0);

// Local winner-take-most (params.sparse): the drive of the (k+1)-th most driven
// unit, k = round(sparse * n), is taken off every unit, so at most k fire.
// Units tied with the leaders all fire (the cut drops to the next lower level).
function sparseCut(drive, sparse) {
  const d = Array.from(drive).sort((x, y) => y - x);
  const k = Math.max(1, Math.round(sparse * d.length));
  if (k >= d.length) return 0;
  let c = d[k];
  if (c >= d[0] - 1e-9) { c = 0; for (const x of d) if (x < d[0] - 1e-9) { c = x; break; } }
  return Math.max(0, c);
}

// ---------------------------------------------------------------- compile
function compile(build, dt) {
  const nodes = [], byId = {};
  for (const nd of build.nodes || []) {
    const p = partOf(nd.type), pr = p.params || {}, o = nd.opts || {};
    const src = pr.special === 'input';
    if (!src && p.kind !== 'population') throw new Error(`rate engine: ${nd.type} is not a population`);
    const n = Math.max(1, o.units ?? pr.units ?? 1);
    const tx = src ? (o.transmitter || p.transmitter || 'glu') : p.transmitter;
    const ref = o.ref ?? pr.ref ?? 20;
    const max = pr.max ?? ref * 5;
    const umax = max / ref;
    const base = o.base ?? pr.base ?? 0;
    const b = base > 0 ? curveInv(base / ref, umax) : -(pr.thr ?? 0.15);
    const N = {
      id: nd.id, port: nd.port, src, n, tx, ref, max, umax, b, base,
      sign: src ? txSign(tx) : (p.sign ?? txSign(tx)),
      tau: pr.tau ?? p.tau ?? 10,
      loss: Math.min(1, Math.max(0, o.loss ?? 0)),
      norm: src ? (o.norm ?? 5) : Math.max(base, 0.1 * ref),
      teacher: !!pr.teacher, basis: n > 1 ? pr.basis || null : null,
      sparse: n > 1 ? pr.sparse || 0 : 0,
      metabolic: !!pr.metabolic,
      express: [...(pr.express || []), ...(o.express || [])],
      u: new Float64Array(n), drive: new Float64Array(n), z: new Float64Array(n),
      shift: 0, gainAdd: 0, fastAg: 0, targetAcc: new Float64Array(n),
      releases: false, c: 1, teach: null, daLocal: 1, daIn: [],
    };
    N.u0 = src ? 0 : curve(b, umax);
    N.u.fill(N.u0);
    N.slow = !src && N.tau > 60000;
    nodes.push(N);
    byId[nd.id] = N;
  }
  const edges = [], modEdges = [];
  let maxDelay = 1;
  for (const ed of build.edges || []) {
    const A = byId[ed.from], B = byId[ed.to];
    if (!A || !B) throw new Error(`rate engine: edge ${ed.id} has a missing end`);
    if (B.src) continue; // nothing drives an input node
    const rp = partOf(ed.receptor || 'ampa');
    const rpar = rp.params || {};
    const strength = ed.strength ?? 2;
    if (rpar.mod) {
      const E = modEdge(ed.id, A, B, ed.receptor, rp, strength, ed.adapt, dt);
      modEdges.push(E);
      A.releases = true;
      continue;
    }
    if (ed.receptor === 'inject' || ed.receptor === 'gap') continue;
    const sign = A.sign || rp.sign || 1;
    const tau = rp.tau ?? rpar.tau ?? FAST_TAU[ed.receptor] ?? 5;
    const d = Math.max(1, Math.round((ed.delay ?? 1) / dt));
    const map = ed.map || (A.n === 1 || B.n === 1 ? 'all' : A.n === B.n && A !== B ? 'topo' : 'all');
    const tj = [], si = [], m = [];
    if (map === 'topo') {
      if (A.n >= B.n) for (let i = 0; i < A.n; i++) { tj.push(Math.floor(i * B.n / A.n)); si.push(i); m.push(B.n / A.n); }
      else for (let j = 0; j < B.n; j++) { tj.push(j); si.push(Math.floor(j * A.n / B.n)); m.push(1); }
    } else if (map === 'random') {
      const rng = rngFor(0, 'map:' + ed.from + '>' + ed.to);
      const k = Math.max(1, Math.min(A.n, Math.round((ed.p ?? 0.3) * A.n)));
      for (let j = 0; j < B.n; j++) {
        const pool = [...Array(A.n).keys()].filter((i) => !(A === B && i === j));
        for (let q = 0; q < k && pool.length; q++) {
          const i = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
          tj.push(j); si.push(i); m.push(1 / Math.min(k, A.n));
        }
      }
    } else {
      for (let j = 0; j < B.n; j++) {
        const cnt = A === B && A.n > 1 ? A.n - 1 : A.n;
        for (let i = 0; i < A.n; i++) if (!(A === B && A.n > 1 && i === j)) { tj.push(j); si.push(i); m.push(1 / cnt); }
      }
    }
    const np = tj.length;
    const ex = new Int32Array(np);
    let width = 0;
    if (B.basis) {
      width = Math.round(B.basis.width / dt);
      for (let q = 0; q < np; q++) ex[q] = Math.round(tj[q] * B.basis.spacing / dt);
    }
    for (let q = 0; q < np; q++) maxDelay = Math.max(maxDelay, d + ex[q] + width);
    const rule = ed.rule && ed.rule !== 'none' ? ed.rule : null;
    if (rule && !RULES[rule]) throw new Error(`rate engine: rule ${rule} is not available in the rate engine`);
    const w0 = ed.w0 ?? (rule ? RULES[rule].w0 ?? strength : strength);
    const E = {
      id: ed.id, A, B, rid: ed.receptor, sign, d, alpha: 1 - Math.exp(-dt / tau),
      tj: Int32Array.from(tj), si: Int32Array.from(si), m: Float64Array.from(m), ex, width, np,
      s: new Float64Array(np), x: new Float64Array(np),
      wfix: interp(W_FAST, strength), rule, w0,
      W: rule ? new Float64Array(np).fill(w0) : null,
      elig: rule === 'gated' ? new Float64Array(np) : null,
      tr: rule === 'cf' && RULES.cf.tauTrace ? new Float64Array(np) : null,
      eta: (ed.eta ?? 1) * (rule ? RULES[rule].eta : 0),
    };
    edges.push(E);
  }
  // receptors expressed with no projection: virtual edges at endogenous tone
  for (const N of nodes) for (const rid of N.express) {
    if (modEdges.some((E) => E.B === N && E.rid === rid)) continue;
    const rp = partOf(rid);
    const E = modEdge('express:' + N.id + ':' + rid, null, N, rid, rp, 2, undefined, dt);
    E.tone = rp.params.tone ?? 0;
    modEdges.push(E);
  }
  for (const N of nodes) if (MOD_TX.has(N.tx)) N.releases = true;
  for (const E of modEdges) if (E.A && E.A.tx === 'da') E.B.daIn.push(E.A);
  for (const E of edges) if (E.A.teacher) E.B.teach = E.B.teach || new Float64Array(E.B.n);
  const H = maxDelay + 2;
  for (const N of nodes) N.hist = new Float64Array(N.n * H);
  return { nodes, edges, modEdges, byId, H, dt };
}

function modEdge(id, A, B, rid, rp, strength, adaptOverride, dt) {
  const pr = rp.params;
  const auto = !!(rp.transmitter && B.tx === rp.transmitter);
  const tau = rp.tau ?? pr.tau ?? 500;
  return {
    id, A, B, rid, M: interp(W_MOD, strength), sh: pr.shift ?? 0, gn: pr.gain ?? 0,
    alpha: 1 - Math.exp(-dt / tau), tone: 0,
    adapt: adaptOverride ?? (auto && pr.adaptAuto != null ? pr.adaptAuto : pr.adapt ?? 0),
    tauSlow: (pr.tauSlow ?? 3) * DAY, e: 0, h: 0, e0: 0, acc: 0,
  };
}

// ---------------------------------------------------------------- drugs
function normDrugList(list) {
  return (list || []).map((x) => (typeof x === 'string' ? { id: x, dose: undefined } : x));
}
function drugSchedule(build, stimulus) {
  const sched = stimulus.drugs || {};
  const items = [];
  for (const { id, dose } of normDrugList(build.drugs)) if (!(id in sched)) items.push({ id, dose, on: null });
  for (const [id, s] of Object.entries(sched)) {
    const on = Array.isArray(s) ? s : s.on || [];
    items.push({ id, dose: Array.isArray(s) ? undefined : s.dose, on });
  }
  for (const it of items) {
    const p = partOf(it.id);
    if (p.kind !== 'drug') throw new Error(`rate engine: ${it.id} is not a drug`);
    it.part = p;
    it.d = (it.dose ?? p.params.dose ?? 1) * (p.params.potency ?? 1);
  }
  return (t) => items.filter((it) => !it.on || it.on.some(([a, b]) => t >= a && t < b));
}

function drugState(active) {
  const S = { key: active.map((a) => a.id).join(','), recScale: {}, fastAg: {}, A: {}, B: {}, PAM: {}, P: {}, U: {}, R: {}, nav: 0 };
  const mul = (o, k, v) => { o[k] = (o[k] ?? 1) * v; };
  const add = (o, k, v) => { o[k] = (o[k] ?? 0) + v; };
  for (const it of active) {
    const { class: cls, targets = [] } = it.part.params, d = it.d;
    for (const t of targets) {
      const rp = parts[t];
      const isMod = rp && rp.kind === 'receptor' && rp.params && rp.params.mod;
      if (cls === 'agonist') isMod ? add(S.A, t, DRUG_K.agonist * d) : add(S.fastAg, t, 0.5 * d);
      else if (cls === 'antagonist') isMod ? add(S.B, t, DRUG_K.antagonist * d) : mul(S.recScale, t, 1 / (1 + DRUG_K.antagonistFast * d));
      else if (cls === 'partial') {
        if (isMod) { add(S.A, t, DRUG_K.partialAg * d); add(S.B, t, DRUG_K.partialAnt * d); }
        else { add(S.fastAg, t, 0.25 * d); mul(S.recScale, t, 1 / (1 + 2 * d)); }
      } else if (cls === 'pam') isMod ? add(S.PAM, t, d) : mul(S.recScale, t, 1 + d);
      else if (cls === 'reuptake') mul(S.U, t, 1 / (1 + DRUG_K.reuptake * d));
      else if (cls === 'enzyme') mul(S.U, t, 1 / (1 + DRUG_K.enzyme * d));
      else if (cls === 'precursor') mul(S.P, t, 1 + DRUG_K.precursor * d);
      else if (cls === 'releaser') { add(S.R, t, DRUG_K.releaser * d); mul(S.U, t, 1 / (1 + d)); }
      else if (cls === 'channel') { if (t === 'nav') S.nav += d; }
      else throw new Error(`rate engine: unknown drug class ${cls}`);
    }
  }
  return S;
}

// ---------------------------------------------------------------- inputs
function inputFn(spec, n) {
  if (!spec) return null;
  let mask = null;
  if (spec.mask) mask = Float64Array.from({ length: n }, (_, k) => spec.mask[k] ?? 0);
  else if (spec.on) { mask = new Float64Array(n); for (const k of spec.on) mask[k] = 1; }
  const out = new Float64Array(n);
  const fill = (hz) => { for (let k = 0; k < n; k++) out[k] = hz * (mask ? mask[k] : 1); return out; };
  switch (spec.kind) {
    case 'rate': {
      const pts = spec.points || [[0, 0]];
      return (t) => {
        if (t <= pts[0][0]) return fill(pts[0][1]);
        for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) {
          const [t0, a] = pts[i - 1], [t1, b] = pts[i];
          return fill(a + (b - a) * (t - t0) / (t1 - t0));
        }
        return fill(pts[pts.length - 1][1]);
      };
    }
    case 'regular': case 'poisson': case 'const': case 'drive':
      return (t) => fill(t >= (spec.start ?? 0) && t < (spec.end ?? Infinity) ? spec.hz : 0);
    case 'pattern': {
      const steps = spec.steps || [];
      return (t) => {
        out.fill(0);
        for (const s of steps) if (t >= s.start && t < s.end) for (const k of s.on) if (k < n) out[k] = s.hz ?? spec.hz ?? 20;
        return out;
      };
    }
    case 'spikes': {
      const times = spec.times || [];
      return (t) => fill(times.some((s) => t >= s && t < s + 5) ? 200 : 0);
    }
    default: return null;
  }
}

function bindInputs(net, inputs) {
  const fns = new Map();
  for (const N of net.nodes) if (N.src) {
    const spec = inputs ? inputs[N.port] ?? inputs[N.id] : null;
    const f = inputFn(spec, N.n);
    if (f) fns.set(N, f);
  }
  return fns;
}

// ---------------------------------------------------------------- core loop
function makeSim(build, stimulus, opts) {
  const dt = opts.dt ?? DT;
  const seed = opts.seed ?? 1;
  const net = compile(build, dt);
  const { nodes, edges, modEdges, H } = net;
  const pops = nodes.filter((N) => !N.src);
  const releasers = nodes.filter((N) => N.releases);
  const gluPops = pops.filter((N) => N.tx === 'glu' && !N.metabolic);
  // One noise stream per population, keyed by its own id, so that the order in
  // which the player placed cells cannot change anybody's noise.
  const noiseRng = new Map();
  for (const N of pops) noiseRng.set(N, rngFor(seed, 'rate-noise:' + N.id));
  const noise = stimulus.noise ?? 0;
  const nA = Math.exp(-dt / NOISE_TAU), nB = NOISE_SD * noise * Math.sqrt(1 - nA * nA);
  let step = 0;
  let drugs = drugState([]);
  let unstable = false;

  // initial rates
  for (const [k, v] of Object.entries(stimulus.init || {})) {
    const N = nodes.find((x) => x.port === k) || net.byId[k];
    if (N) for (let i = 0; i < N.n; i++) N.u[i] = (Array.isArray(v) ? v[i] ?? 0 : v) / N.ref;
  }
  for (const N of nodes) {
    for (let s = 0; s < H; s++) for (let i = 0; i < N.n; i++) N.hist[s * N.n + i] = N.u[i] * (1 - N.loss);
    if (N.releases) N.c = meanU(N) * N.ref * (1 - N.loss) / N.norm;
  }
  for (const E of modEdges) { E.e = E.M * occ(E, cOf(E)); E.e0 = E.e; }

  function meanU(N) { let s = 0; for (let i = 0; i < N.n; i++) s += N.u[i]; return s / N.n; }
  function cOf(E) { return E.A ? E.A.c : E.tone; }
  function occ(E, c) {
    const a = drugs.A[E.rid] ?? 0, b = drugs.B[E.rid] ?? 0;
    return (c + a) / (1 + c + a + b);
  }

  // advance from time t for nSteps; ctx: { input: Map, learn(t)->bool, adaptH: bool, acc: bool, onSample(t) }
  function run(t0, nSteps, ctx) {
    for (let k = 0; k < nSteps; k++) {
      const t = t0 + k * dt;
      if (ctx.drugsAt) { const ds = ctx.drugsAt(t); const key = ds.map((a) => a.id).join(','); if (key !== drugs.key) drugs = drugState(ds); }
      const slot = step % H;
      // sources
      for (const N of nodes) if (N.src) {
        const f = ctx.input.get(N);
        if (f) { const hz = f(t); for (let i = 0; i < N.n; i++) N.u[i] = Math.max(0, hz[i]) / N.ref; }
        else N.u.fill(0);
      }
      // fast edges
      for (const N of pops) { N.drive.fill(0); if (N.teach) N.teach.fill(0); N.fastAg = 0; }
      for (const E of edges) {
        const A = E.A, B = E.B, hist = A.hist, n = A.n;
        const scale = drugs.recScale[E.rid] ?? 1;
        const ag = drugs.fastAg[E.rid];
        if (ag) B.fastAg += (E.sign > 0 ? 1 : -1) * ag;
        for (let q = 0; q < E.np; q++) {
          const i = E.si[q], j = E.tj[q];
          const ds = E.d + E.ex[q];
          let x = hist[((step - ds) % H + H) % H * n + i];
          if (B.basis) x = Math.max(0, x - hist[((step - ds - E.width) % H + H) % H * n + i]);
          E.x[q] = x;
          E.s[q] += (x - E.s[q]) * E.alpha;
          const w = E.W ? interp(W_FAST, E.W[q]) : E.wfix;
          B.drive[j] += E.sign * w * scale * E.m[q] * E.s[q];
          if (A.teacher && B.teach) B.teach[j] += E.m[q] * Math.max(0, E.s[q] - A.u0);
        }
      }
      // transmitter levels
      for (const N of releasers) {
        const P = drugs.P[N.tx] ?? 1, U = drugs.U[N.tx] ?? 1, R = drugs.R[N.tx] ?? 0;
        const rel = meanU(N) * N.ref * (1 - N.loss) / N.norm + R;
        const target = P * rel / U;
        N.c += (target - N.c) * (1 - Math.exp(-dt * U / TAU_C));
      }
      // modulatory receptors
      for (const N of pops) { N.shift = 0; N.gainAdd = 0; }
      for (const E of modEdges) {
        const sTarget = E.M * occ(E, cOf(E)) * (1 + (drugs.PAM[E.rid] ?? 0));
        E.e += (sTarget - E.e) * E.alpha;
        if (ctx.adaptH) E.h += (E.adapt * (E.e - E.e0) - E.h) * (dt / E.tauSlow);
        if (ctx.acc) E.acc += E.e;
        const net_ = E.e - E.h;
        E.B.shift += E.sh * net_;
        E.B.gainAdd += E.gn * net_;
      }
      // populations
      let gluMean = 0;
      if (gluPops.length) { for (const N of gluPops) gluMean += meanU(N); gluMean /= gluPops.length; }
      for (const N of pops) {
        const g = Math.max(0.05, 1 + N.gainAdd);
        const a = 1 - Math.exp(-dt / N.tau);
        const cut = N.sparse ? sparseCut(N.drive, N.sparse) : 0;
        const rng = nB ? noiseRng.get(N) : null;
        for (let i = 0; i < N.n; i++) {
          if (nB) N.z[i] = N.z[i] * nA + nB * rng.normal();
          const I = N.metabolic ? gluMean : N.drive[i] - cut;
          let target = curve(g * (N.b + I + N.shift + N.fastAg + N.z[i]), N.umax);
          if (drugs.nav) target /= 1 + drugs.nav * target * N.ref / NAV_HZ;
          if (ctx.acc) N.targetAcc[i] += target;
          if (!N.slow) N.u[i] += (target - N.u[i]) * a;
          if (!(N.u[i] >= 0)) { N.u[i] = 0; unstable = true; }
        }
      }
      // dopamine at each target, for the gated rule
      // plasticity
      if (ctx.learn && ctx.learn(t)) learnStep();
      // history
      const nslot = (step + 1) % H;
      for (const N of nodes) for (let i = 0; i < N.n; i++) N.hist[nslot * N.n + i] = N.u[i] * (1 - N.loss);
      step++;
      if (ctx.onSample) ctx.onSample(t + dt, k + 1);
    }
  }

  function daAt(N) {
    if (N.daIn.length) { let s = 0; for (const A of N.daIn) s += A.c; return s / N.daIn.length; }
    let s = 0, c = 0;
    for (const R of releasers) if (R.tx === 'da') { s += R.c; c++; }
    return c ? s / c : 1;
  }

  // "active": 0 below a quarter of the reference rate, 1 above three quarters
  const act = (u) => Math.min(1, Math.max(0, (u - 0.25) * 2));
  function learnStep() {
    for (const E of edges) if (E.W) {
      const R = RULES[E.rule], B = E.B, W = E.W;
      const da = E.rule === 'gated' ? daAt(B) : 0;
      for (let q = 0; q < E.np; q++) {
        const pre = clip2(E.x[q]), post = clip2(B.u[E.tj[q]]);
        let dW = 0;
        if (E.rule === 'hebb') {
          const a = act(pre), b = act(post);
          dW = E.eta * (a * b * (3 - W[q]) - (a + b - 2 * a * b) * W[q]) / 3;
        }
        else if (E.rule === 'antihebb') {
          dW = E.sign > 0 ? -E.eta * pre * post * W[q] / 3 : E.eta * pre * post * (3 - W[q]) / 3;
          dW += R.relax * (E.w0 - W[q]);
        } else if (E.rule === 'gated') {
          E.elig[q] += (pre * post - E.elig[q]) * dt / R.tauElig;
          const g = da - 1;
          dW = E.eta * E.elig[q] * g * (g > 0 ? (3 - W[q]) / 3 : W[q] / 3);
        } else if (E.rule === 'cf') {
          const teach = B.teach ? clip2(B.teach[E.tj[q]]) : 0;
          const ex = clip2(E.x[q] - E.A.u0 * (1 - E.A.loss));
          let exT = ex; // a lagging trace: input just before the teacher counts most
          if (E.tr) { E.tr[q] += (ex - E.tr[q]) * dt / R.tauTrace; exT = E.tr[q]; }
          dW = -E.eta * exT * teach * W[q] + R.ltp * (E.eta / R.eta) * ex * (3 - W[q]);
        }
        W[q] = Math.min(3, Math.max(0, W[q] + dW * dt));
      }
    }
  }

  return { net, nodes, pops, edges, modEdges, releasers, run, dt, get unstable() { return unstable; },
    captureE0() { for (const E of modEdges) E.e0 = E.e; } };
}

// ---------------------------------------------------------------- public
export function simulateRate(build, stimulus = {}, opts = {}) {
  const sim = makeSim(build, stimulus, opts);
  const { nodes, pops, edges, modEdges, releasers, dt } = sim;
  const drugsAt = drugSchedule(build, stimulus);
  const slowMode = stimulus.days > 0;
  const dur = stimulus.duration ?? 1000;
  const inputs = bindInputs(sim.net, stimulus.inputs);
  const at0 = new Map([...inputs].map(([N, f]) => { const v = Float64Array.from(f(0)); return [N, () => v]; }));
  const settle = Math.max(0, stimulus.settle ?? 1500);
  const nSettle = Math.round(settle / dt);

  // settle drug-free, record resting stimulations, then settle with t=0 drugs
  sim.run(-settle, nSettle, { input: at0 });
  sim.captureE0();
  const d0 = drugsAt(0);
  if (d0.length) sim.run(-settle, nSettle, { input: at0, drugsAt: () => d0 });

  const plastic = edges.filter((E) => E.W);
  const wLog = new Map(plastic.map((E) => [E, { w: [], wt: [] }]));
  const meanW = (E) => { let s = 0; for (let q = 0; q < E.np; q++) s += E.W[q]; return s / E.np; };

  if (stimulus.train && !slowMode) {
    const tr = stimulus.train;
    const trIn = bindInputs(sim.net, tr.inputs);
    const tdur = tr.duration ?? dur, gap = tr.gap ?? 0, trials = tr.trials ?? 1;
    const tdrugs = drugSchedule(build, { drugs: tr.drugs || stimulus.drugs });
    for (let k = 0; k < trials; k++) {
      sim.run(0, Math.round(tdur / dt), { input: trIn, learn: () => true, drugsAt: () => tdrugs(0) });
      if (gap) sim.run(0, Math.round(gap / dt), { input: new Map(), drugsAt: () => tdrugs(0) });
      for (const E of plastic) { const L = wLog.get(E); L.w.push(meanW(E)); L.wt.push(-(trials - k) * (tdur + gap)); }
    }
  }

  const rec = {};
  for (const N of nodes) rec[N.id] = { rate: [], units: N.n > 1 ? Array.from({ length: N.n }, () => []) : null, level: N.releases ? [] : null };
  const tArr = [];
  const pushSample = (t, rates) => {
    tArr.push(t);
    for (const N of nodes) {
      const r = rec[N.id], src = rates ? rates.get(N) : N.u;
      let s = 0;
      for (let i = 0; i < N.n; i++) { s += src[i]; if (r.units) r.units[i].push(src[i] * N.ref); }
      r.rate.push(s / N.n * N.ref);
      if (r.level) r.level.push(rates ? N.cMean : N.c);
    }
  };

  if (!slowMode) {
    const sample = Math.max(dt, opts.sample ?? 1);
    const every = Math.max(1, Math.round(sample / dt));
    const learnWin = stimulus.learn;
    const learn = learnWin ? (t) => learnWin.some(([a, b]) => t >= a && t < b) : () => true;
    pushSample(0, null);
    let wNext = 0;
    sim.run(0, Math.round(dur / dt), {
      input: inputs, drugsAt, learn, adaptH: true,
      onSample(t, k) {
        if (k % every === 0) pushSample(t, null);
        if (plastic.length && t >= wNext) { for (const E of plastic) { const L = wLog.get(E); L.w.push(meanW(E)); L.wt.push(t); } wNext = t + 10; }
      },
    });
  } else {
    const stepD = stimulus.step ?? 0.25;
    const nSteps = Math.round(stimulus.days / stepD);
    const nFast = Math.round(dur / dt), half = Math.floor(nFast / 2);
    for (let s = 0; s <= nSteps; s++) {
      const day = s * stepD;
      const ds = drugsAt(day);
      sim.run(0, nFast - half, { input: inputs, drugsAt: () => ds });
      for (const E of modEdges) E.acc = 0;
      for (const N of pops) N.targetAcc.fill(0);
      const acc = new Map(nodes.map((N) => [N, new Float64Array(N.n)]));
      const cAcc = new Map(releasers.map((N) => [N, 0]));
      sim.run(0, half, {
        input: inputs, drugsAt: () => ds, acc: true,
        onSample() { for (const N of nodes) { const a = acc.get(N); for (let i = 0; i < N.n; i++) a[i] += N.u[i]; } for (const N of releasers) cAcc.set(N, cAcc.get(N) + N.c); },
      });
      for (const N of nodes) { const a = acc.get(N); for (let i = 0; i < N.n; i++) a[i] /= half; }
      for (const N of releasers) N.cMean = cAcc.get(N) / half;
      pushSample(day * DAY, acc);
      if (s === nSteps) break;
      // slow clock: receptor adaptation and slow populations
      for (const E of modEdges) {
        const eBar = E.acc / half;
        E.h += (E.adapt * (eBar - E.e0) - E.h) * (1 - Math.exp(-stepD * DAY / E.tauSlow));
      }
      for (const N of pops) if (N.slow) {
        const f = 1 - Math.exp(-stepD * DAY / N.tau);
        for (let i = 0; i < N.n; i++) N.u[i] += (N.targetAcc[i] / half - N.u[i]) * f;
      }
    }
  }

  // assemble
  const t = Float32Array.from(tArr);
  const out = { engine: 'rate', dt: slowMode ? (stimulus.step ?? 0.25) * DAY : dt, duration: slowMode ? stimulus.days * DAY : dur, t, nodes: {}, edges: {}, mods: {}, flags: {}, energy: 0 };
  if (slowMode) out.tDays = Float32Array.from(tArr, (x) => x / DAY);
  const runawayNodes = [], silentNodes = [];
  for (const N of nodes) {
    const r = rec[N.id];
    const o = { rate: Float32Array.from(r.rate), spikes: [] };
    if (r.units) o.units = r.units.map((a) => Float32Array.from(a));
    if (r.level) o.level = Float32Array.from(r.level);
    out.nodes[N.id] = o;
    if (N.src) continue;
    const rate = o.rate, L = rate.length;
    let hi = 0, maxR = 0, integ = 0;
    const lim = 0.9 * N.max;
    const unitsArr = o.units || [rate];
    for (let k = 0; k < L; k++) {
      let top = 0;
      for (const ua of unitsArr) top = Math.max(top, ua[k]);
      if (top >= lim) hi++;
      maxR = Math.max(maxR, top);
      if (k) integ += 0.5 * (rate[k] + rate[k - 1]) * (t[k] - t[k - 1]) / 1000;
    }
    let endHi = false;
    for (const ua of unitsArr) if (ua[L - 1] >= lim) endHi = true;
    if (!N.slow && (hi >= 0.25 * L || endHi)) runawayNodes.push(N.id);
    if (maxR < 1) silentNodes.push(N.id);
    out.energy += integ;
  }
  const byTx = {};
  for (const N of releasers) if (MOD_TX.has(N.tx)) (byTx[N.tx] = byTx[N.tx] || []).push(out.nodes[N.id].level);
  for (const [tx, arrs] of Object.entries(byTx)) {
    const a = new Float32Array(t.length);
    for (const x of arrs) for (let k = 0; k < a.length; k++) a[k] += x[k] / arrs.length;
    out.mods[tx] = a;
  }
  for (const E of plastic) {
    const L = wLog.get(E);
    out.edges[E.id] = { w: Float32Array.from(L.w), wt: Float32Array.from(L.wt), final: Float32Array.from(E.W),
      pairs: Array.from({ length: E.np }, (_, q) => [E.tj[q], E.si[q]]) };
  }
  out.flags = {
    runaway: runawayNodes.length > 0, runawayNodes,
    silent: pops.length > 0 && silentNodes.length === pops.length, silentNodes,
    unstable: sim.unstable,
  };
  return out;
}

// Baseline (no-input) rate of a population part, in Hz. Handy for the interface.
export function baselineOf(type) {
  const pr = partOf(type).params || {};
  const ref = pr.ref ?? 20, umax = (pr.max ?? ref * 5) / ref;
  const base = pr.base ?? 0;
  return base > 0 ? base : curve(-(pr.thr ?? 0.15), umax) * ref;
}
