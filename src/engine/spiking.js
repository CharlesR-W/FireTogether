// Spiking engine: simulateSpiking(build, stimulus, opts) -> result (chapters 1-4).
// Level designers: this header is the reference. Numbers live in src/engine/parts/*.js.
//
// MODEL
//   Conductance-based leaky integrate-and-fire, exponential-Euler, fixed dt = 0.1 ms.
//   Deterministic: same build + stimulus + seed -> identical result.
//   Units: ms, mV, Hz. Conductances are in "per ms" (leak gL = 1/tauM), so a conductance
//   g pulls V towards its reversal E at rate g; currents are in mV/ms.
//     dV/dt = gL(EL - V) + sum_pools g_p (E_p - V) + gK(Ekca - V) + gT(ET - V) + gH(EH - V)
//             + sum_gap g (V_other - V) + I
//   Spike when V >= Vth + thA. Then V -> Vreset, clamped for tref ms; thA += thJump and
//   decays with thTau (a dynamic threshold, so sustained drive gives finite rates).
//   For display V is drawn at +20 mV for spikeDur ms after each spike (gap junctions see
//   this too, so electrical coupling passes spikes).
//   Cell defaults (BASE below; presets in parts/cells.js override):
//     EL -65, Vth -50, Vreset -60, tauM 20, spikeDur 1, tref 2, thJump 10, thTau 15.
//   Presets (f-I over 1 s of current, "amp: spikes" for amp 1.2 / 1.5 / 2 / 3 rheobase):
//     bare   no channels                         26 / 38 / 54 / 76   (no adaptation)
//     pyr    kca (adapts)                        3 / 6 / 12 / 30    (onset burst, then slow)
//     pv     kv3, tauM 8 (fast-spiking)          72 / 116 / 175 / 270
//     som    kca weak, tauM 25, Vth -52; inputs facilitate (inputStp 'fac'); its GABA-A
//            synapses decay over 40 ms (ipscTau), not 10       5 / 11 / 21 / 39
//     vip    kca weak                            7 / 15 / 28 / 50
//     relay  t (rebound burst after >= ~100 ms of inhibition)   28 / 40 / 55 / 77
//     pace   h + kca: fires by itself at ~4 Hz   19 / 24 / 34 / 53
//     motor  kca (transmitter 'ach')             11 / 21 / 36 / 61
//     muscle no channels, EL -85, Vth -60 (driven by 'nach')    40 / 60 / 84 / 119
//     da     like pyr; each spike adds 0.25 to the broadcast dopamine level mods.da
//     input  special: no dynamics; emits the spikes the stimulus gives its port
//     current special: an electrode; wire it with receptor 'inject' to put current into a cell
//   Rheobase: amp 1 of current = the steady current that brings a bare leak just to Vth
//   ((Vth-EL)/tauM mV/ms for that cell). Kinds of 'current' and opts.bias use this unit.
//
// CHANNELS (parts/channels.js; a node's `channels` array overrides its preset's list)
//   kca  calcium-activated K: each spike adds gInc 0.01 (saturating at gMax 0.06), decays
//        tau 300 ms, E -90. Gives adaptation. Per-preset overrides via params.kca.
//   kv3  fast K: spikeDur 0.3, tref 1, thJump 1, thTau 2, Vreset -62. Lets a cell follow
//        input above 200 Hz.
//   t    low-threshold Ca (T-type): g 0.1, E +120; activation m(V) half -60; inactivation h
//        half -75, recovers with tau up to 100 ms when hyperpolarised. Rebound burst.
//   h    HCN: g 0.15, E -30, opens below Vhalf -75 (tau 150); `floor` 0.3 keeps 30 % open at
//        any voltage, which with kca makes pace fire on its own.
//
// RECEPTORS (edge.receptor; strength 1 | 2 | 3, fractions interpolate, above 3 extrapolates)
//   Strength is calibrated on a pyr at rest, one presynaptic spike:
//     AMPA 1 ~ 40 % of the way from rest to threshold, 2 ~ 70 %, 3 fires the cell
//     (also fires pv, bare, relay, vip). GABA-A 2 arriving with (or 1 ms before) AMPA 3
//     cancels it; GABA-A 1 does not.
//   ampa   tau 2 ms, E 0.                       g = [0.065, 0.12, 0.36]
//   nmda   tau 100 ms, E 0, Mg block 1/(1+exp(-0.062V)/3.57) (so little effect at rest,
//          large when depolarised); conductance saturates at cap 1.  g = [0.018, 0.036, 0.06]
//          NMDA 3 alone moves a resting pyr ~3.5 mV; with AMPA it prolongs the response.
//   gabaa  tau 10 ms, E -70 (just below rest: shunts more than it hyperpolarises).
//                                               g = [0.15, 0.45, 0.8]
//          A sender with cell param ipscTau (som: 40) gets that decay on its GABA-A
//          synapses instead (same peak), i.e. slow dendritic inhibition.
//   gabab  rise 40 ms, decay 200 ms, E -90 (deep, slow). g = [0.015, 0.03, 0.06]
//   nach   nicotinic ACh (motor -> muscle): tau 3 ms, E 0.  g = [0.06, 0.12, 0.4]
//   gap    electrical coupling, symmetric, no delay.  g = [0.004, 0.008, 0.016]
//   inject current electrode -> cell (strength ignored).
//   Pools sum linearly per cell; ampa/gabaa/nach jump by g on each arrival.
//
// EDGES
//   delay: ms from presynaptic spike to arrival, default 1, min 0.1. Note: an AMPA-3 driven
//     PV fires ~0.4 ms after its input, so a feedforward-inhibition triangle with the
//     default delay of 1 on both legs vetoes even simultaneous input. Use delay 2-3 on the
//     PV -> target edge to leave a short window.
//   stp: 'none' | 'dep' | 'fac' (Tsodyks-Markram; scaled so the first spike after rest is
//     nominal for dep and half nominal for fac):
//     dep  U 0.5, recovery 450 ms: 5th spike of a 50 Hz train gives ~1/3 of the first.
//     fac  U 0.1, inc 0.12, recovery 60 ms, facilitation decay 400 ms: grows ~3.5x over five spikes at 50 Hz.
//     An edge with stp unset onto a cell whose preset has inputStp (som) uses that.
//   rule: long-term plasticity (below). The edge's strength is then its starting weight.
//
// STIMULUS
//   stimulus = { duration (ms, default 500), inputs: { [port or node id]: spec | [spec...] },
//                noise, train, learn }
//   Specs (times in ms from the start of the phase; start default 0, end default duration):
//     { kind: 'spikes', times: [...] }
//     { kind: 'poisson', hz, start, end }        seeded; ONE train shared by all outgoing edges
//     { kind: 'drive', hz, start, end }          an independent Poisson train for EACH outgoing
//                                                edge of the input (background drive to many cells;
//                                                seeded by destination, plus edge id for a 2nd edge to it)
//     { kind: 'regular', hz, start, end, phase } evenly spaced, first at start + phase
//     { kind: 'bursts', every, n = 3, hz = 200, start, end }  n spikes at hz, every `every` ms
//     { kind: 'current', amp, start, end }       rheobase units (see above)
//     { kind: 'steps', steps: [[t0, t1, amp], ...] }
//     { kind: 'ramp', start, end, from = 0, to } linear current ramp
//   An array of specs adds them together. Current kinds go to 'current' nodes (and through
//   'inject' edges into cells) or directly into a real cell addressed by port/id. Spike kinds
//   addressed to a real cell force it to spike at those times (for plasticity experiments).
//   Ports are looked up first; a key that is not a port is taken as a node id.
//   noise: 0..1, seeded coloured (5 ms) noise in every real cell; 1 gives ~4.5 mV sd at rest, no spikes.
//
// TRAINING PHASES (plasticity)
//   stimulus.train = phase | [phase, ...], phase = { duration, inputs, repeat = 1 }.
//   Phases run before the test at negative times, in order (repeat runs it that many times,
//   each with fresh random draws). Weights carry over; everything else (voltages,
//   conductances, STP, traces) is reset before the test. With train present, learning is
//   frozen during the test unless stimulus.learn === true. Without train, learning runs
//   during the test unless stimulus.learn === false.
//
// PLASTICITY (edge.rule; weights are in strength units, clipped to [0, wmax])
//   LEARNING RATES ARE COMPRESSED: changes that take minutes to hours in a brain happen
//   here over 2-15 s of simulated training, so a level can show them in a few seconds.
//   Traces: pre x (per edge) and post y (per cell) jump by 1 per spike, decay tau 20 ms.
//   hebb     on pre: w += eta*y;  on post: w += eta*x.        eta 0.03, wmax 3
//   stdp     on post: w += aPlus*x;  on pre: w -= aMinus*y.   aPlus 0.03, aMinus 0.045, wmax 3
//            (pre-before-post strengthens, post-before-pre weakens; additive, so weights
//            drift to 0 or wmax over long training)
//   antihebb excitatory: w -= eta*(y - beta) on pre and w -= eta*x on post (inverted for
//            inhibitory edges).                             eta 0.03, beta 0.05
//   gated    three-factor: pre/post coincidences build an eligibility trace (decay 1 s);
//            w += eta * eligibility * da * dt while dopamine mods.da is present.
//            eta 0.0003, wmax 3. mods.da: each 'da' cell spike adds 0.25, decays 500 ms.
//   istdp    inhibitory (Vogels 2011): on pre w += eta*(y - 2*targetHz*tau/1000); on post
//            w += eta*x. Drives the target cell towards targetHz (node opts.targetHz,
//            default 10).                                   eta 0.01, wmax 6
//   homeo    not an edge rule: node opts { homeo: true } scales all of the cell's excitatory
//            input weights multiplicatively towards targetHz (rate estimated over ~1 s,
//            timescale ~3 s). Works alongside any edge rule.
//   hebbscale  (chapter 4) Hebbian as hebb, and the target cell also scales all of its
//            hebbscale synapses (only those) multiplicatively towards its targetHz (node
//            opts.targetHz, default 10): every 1 ms w *= 1 + (targetHz - rate)/targetHz/tauScale,
//            rate estimated over ~1 s.                     eta 0.03, wmax 3, tauScale 3000 ms
//
// NODE OPTS (build.nodes[i].opts)
//   bias: constant current in rheobase units (0.6 = sits depolarised, below threshold).
//   noise: per-cell noise, overrides stimulus.noise.   homeo, targetHz: see above.
//   tauM: membrane time constant in ms, overriding the preset's (a leakier or tighter
//     membrane; rheobase units follow it).
//   ipscTau: ms; the GABA-A synapses this cell makes decay with this time constant (same
//     peak) instead of the receptor's 10 ms or the preset's ipscTau. For experiments
//     ("make the basket cell's inhibition last longer").
//   (opts.transmitter on input nodes is read by validate.js, not by the engine.)
//
// OPTS: { seed = 1 }.
//
// RESULT
//   { engine: 'spiking', dt, duration, t,
//     nodes[id]: { spikes (ms, test phase only), v (mV on t), rate (Hz, 20 ms smoothed),
//                  i (current nodes: rheobase units on t) },
//     edges[id]: { w0 (start weight), wEnd (end weight), and for plastic edges
//                  w, wt (weight over training + test; wt <= 0 during training) },
//     mods: { da }, energy: spikes of real cells in the test,
//     flags: { runaway, runawayAt, silent, saturated, maxExcHz } }
//   t is sampled every max(dt, duration/10000) ms.
//   flags.runaway: in some 200 ms window (25 ms steps) the excitatory cells' mean rate
//     exceeds 100 Hz or any one excitatory cell exceeds 150 Hz; runawayAt = window start.
//   flags.maxExcHz: highest windowed mean rate of the excitatory cells (rounded).
//   flags.silent: no real cell spiked.  flags.saturated: some rule edge ends >= 0.95*wmax.
//
// PERFORMANCE: ~10-20 ms per simulated second for 10 cells; cost grows with cells,
//   edges and spike count. 40 cells, 160 edges x 60 s takes ~4 s; keep tests to ~1 s each.
import { parts } from './parts/index.js';
import { rngFor, poissonTimes } from './rng.js';

export const DT = 0.1;              // ms, fixed time step
const VPEAK = 20;                   // mV, drawn at spike times
const TRACE_TAU = 20;               // ms, default pre/post coincidence window

const BASE = {
  EL: -65, Vth: -50, Vreset: -60, tauM: 20,
  spikeDur: 1, tref: 2, thJump: 10, thTau: 15,
};

const POOLS = ['ampa', 'nmda', 'gabaa', 'gabab', 'nach'];

// ---------------------------------------------------------------------------
// stimulus helpers

const asList = (spec) => (spec == null ? [] : Array.isArray(spec) ? spec : [spec]);

function spikeTimesOf(spec, key, seed, dur) {
  const s0 = spec.start ?? 0, s1 = Math.min(spec.end ?? dur, dur);
  switch (spec.kind) {
    case 'spikes': return (spec.times || []).filter((t) => t >= 0 && t < dur).slice().sort((a, b) => a - b);
    case 'poisson':
    case 'drive': return poissonTimes(rngFor(seed, key), spec.hz, s0, s1);
    case 'regular': {
      const out = [];
      if (!(spec.hz > 0)) return out;
      // times from an integer index (no accumulated rounding); a spike within 1e-6 ms
      // of the exclusive end counts as on it, so it is dropped
      const isi = 1000 / spec.hz, first = s0 + (spec.phase ?? 0);
      for (let k = 0; ; k++) { const t = first + k * isi; if (t >= s1 - 1e-6) break; out.push(t); }
      return out;
    }
    case 'bursts': { // { every: ms, n: spikes, hz: within-burst rate, start, end }
      const out = [];
      const isi = 1000 / (spec.hz ?? 200);
      for (let b = s0; b < s1; b += spec.every) for (let k = 0; k < (spec.n ?? 3); k++) if (b + k * isi < s1) out.push(b + k * isi);
      return out;
    }
    default: return [];
  }
}

const isSpikeKind = (k) => k === 'spikes' || k === 'poisson' || k === 'regular' || k === 'drive' || k === 'bursts';
const isCurrentKind = (k) => k === 'current' || k === 'steps' || k === 'ramp';

function currentSegments(specs) {
  // -> array of [t0, t1, a0, a1] (linear from a0 at t0 to a1 at t1), in rheobase units
  const segs = [];
  for (const s of specs) {
    if (s.kind === 'current') segs.push([s.start ?? 0, s.end ?? Infinity, s.amp, s.amp]);
    else if (s.kind === 'steps') for (const [a, b, amp] of s.steps) segs.push([a, b, amp, amp]);
    else if (s.kind === 'ramp') segs.push([s.start ?? 0, s.end, s.from ?? 0, s.to]);
  }
  return segs;
}
function currentAt(segs, t) {
  let I = 0;
  for (const [a, b, a0, a1] of segs) if (t >= a && t < b) I += b === Infinity || a1 === a0 ? a0 : a0 + (a1 - a0) * (t - a) / (b - a);
  return I;
}

function gOf(tab, w) {
  if (w <= 0) return 0;
  if (w <= 1) return tab[0] * w;
  if (w <= 2) return tab[0] + (tab[1] - tab[0]) * (w - 1);
  if (w <= 3) return tab[1] + (tab[2] - tab[1]) * (w - 2);
  return tab[2] + (tab[2] - tab[1]) * (w - 3);
}

const STP = {
  dep: { U: 0.5, inc: 0, tauRec: 450, tauFac: 1, scale: 1 / 0.5 },          // first spike = nominal
  fac: { U: 0.1, inc: 0.12, tauRec: 60, tauFac: 400, scale: 0.5 / 0.1 },    // first spike = half nominal
};

// ---------------------------------------------------------------------------

export function simulateSpiking(build, stimulus = {}, opts = {}) {
  const seed = opts.seed ?? 1;
  const dt = DT;
  const duration = stimulus.duration ?? 500;
  const nodes = build.nodes || [];
  const N = nodes.length;
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  const portOf = new Map();
  nodes.forEach((n, i) => { if (n.port) portOf.set(n.port, i); });

  // ----- cells
  const P = nodes.map((n) => {
    const part = parts[n.type];
    if (!part || part.kind !== 'cell') throw new Error(`unknown cell type: ${n.type}`);
    const pp = part.params || {};
    const o = n.opts || {};
    const c = { ...BASE, ...pp, special: pp.special || null };
    c.channels = n.channels ?? pp.channels ?? [];
    for (const ch of c.channels) {
      const cp = parts[ch];
      if (!cp || cp.kind !== 'channel') throw new Error(`unknown channel: ${ch}`);
      if (cp.params.cell) Object.assign(c, cp.params.cell);
    }
    if (pp.tauM != null) c.tauM = pp.tauM; // preset membrane constant wins over channel defaults
    if (o.tauM != null) c.tauM = o.tauM;   // per-node override (opt-in; chapter 1 experiment)
    c.kca = c.channels.includes('kca') ? { ...parts.kca.params, ...(pp.kca || {}) } : null;
    c.t = c.channels.includes('t') ? { ...parts.t.params, ...(pp.t || {}) } : null;
    c.h = c.channels.includes('h') ? { ...parts.h.params, ...(pp.h || {}) } : null;
    c.gL = 1 / c.tauM;
    c.rheo = (c.Vth - c.EL) / c.tauM;           // mV/ms needed to just reach threshold (leak only)
    c.bias = (o.bias ?? 0) * c.rheo;
    c.noise = o.noise ?? stimulus.noise ?? 0;
    c.sign = part.sign ?? 0;
    c.homeo = !!o.homeo;
    c.targetHz = o.targetHz ?? 10;
    c.daInc = pp.da ?? 0;
    if (o.ipscTau > 0) c.ipscTau = o.ipscTau;   // opt-in: this cell's GABA-A synapses decay with this tau
    return c;
  });

  // ----- edges
  const edges = [];
  const gaps = [];
  const injects = [];   // { from, to }
  const extraPools = []; // sender-specific GABA-A decay (cell param ipscTau): { tau, index }
  for (const e of build.edges || []) {
    const i = idx.get(e.from), j = idx.get(e.to);
    if (i == null || j == null) throw new Error(`edge ${e.id}: unknown node`);
    const rp = parts[e.receptor];
    if (!rp || rp.kind !== 'receptor') throw new Error(`unknown receptor: ${e.receptor}`);
    const pool = rp.params.pool;
    const s = e.strength ?? 1;
    if (pool === 'gap') { gaps.push({ i, j, g: gOf(rp.params.g, s) }); continue; }
    if (pool === 'inject') { injects.push({ i, j }); continue; }
    const stpName = e.stp && e.stp !== 'none' ? e.stp : (P[j].inputStp || 'none');
    const stp = STP[stpName] || null;
    const ruleId = e.rule && e.rule !== 'none' ? e.rule : null;
    const rule = ruleId ? parts[ruleId] : null;
    if (ruleId && (!rule || rule.kind !== 'rule')) throw new Error(`unknown rule: ${ruleId}`);
    const rpar = rule ? rule.params : null;
    let poolIx = POOLS.indexOf(pool);
    if (pool === 'gabaa' && P[i].ipscTau) {
      let xp = extraPools.find((q) => q.tau === P[i].ipscTau);
      if (!xp) extraPools.push(xp = { tau: P[i].ipscTau, index: POOLS.length + extraPools.length });
      poolIx = xp.index;
    }
    edges.push({
      id: e.id, i, j, pool: poolIx, rp: rp.params, inh: (rp.sign ?? 0) < 0,
      w0: s, w: s, tab: rp.params.g, delay: Math.max(dt, e.delay ?? 1),
      stp, u: stp ? stp.U : 1, x: 1, lastT: -1e9,
      rule: ruleId, rpar, wmax: rpar ? (rpar.wmax ?? 3) : 3, tauTr: rpar ? (rpar.tau ?? TRACE_TAU) : TRACE_TAU,
      xPre: 0, xT: -1e9, el: 0, elT: -1e9,
      q: [], qh: 0,
      plastic: !!ruleId, trace: null,
    });
  }
  const outEdges = Array.from({ length: N }, () => []);
  const inEdges = Array.from({ length: N }, () => []);
  edges.forEach((e) => { outEdges[e.i].push(e); inEdges[e.j].push(e); });
  // 'drive' trains are keyed by destination; a second or later edge from the same input
  // to the same cell adds its own id, so parallel edges get independent trains
  for (const list of outEdges) {
    const seenTo = new Set();
    for (const e of list) {
      const to = nodes[e.j].id;
      e.driveTag = ':' + to + (seenTo.has(to) ? ':' + e.id : '');
      seenTo.add(to);
    }
  }
  for (let j = 0; j < N; j++) if (P[j].homeo) for (const e of inEdges[j]) if (!e.inh) e.plastic = true;
  const plasticEdges = edges.filter((e) => e.plastic);
  const gatedEdges = edges.filter((e) => e.rule === 'gated');
  const homeoCells = [];
  for (let j = 0; j < N; j++) if (P[j].homeo) homeoCells.push(j);
  const scaleCells = [];   // hebbscale: [cell, its hebbscale edges, tauScale]
  for (let j = 0; j < N; j++) {
    const es = inEdges[j].filter((e) => e.rule === 'hebbscale');
    if (es.length) scaleCells.push([j, es, es[0].rpar.tauScale ?? 3000]);
  }
  const daCells = P.some((c) => c.daInc > 0);

  // ----- state
  const lastSp = new Float64Array(N).fill(-1e9);
  const V = new Float64Array(N), thA = new Float64Array(N), refUntil = new Float64Array(N), spikeEnd = new Float64Array(N);
  const NP = POOLS.length + extraPools.length;
  const G = Array.from({ length: NP }, () => new Float64Array(N));
  const GR = Array.from({ length: NP }, () => new Float64Array(N));  // rise variable for pools with rise
  const gK = new Float64Array(N), hT = new Float64Array(N), mH = new Float64Array(N), In = new Float64Array(N);
  const y = new Float64Array(N), yT = new Float64Array(N), rEst = new Float64Array(N), rTr = new Float64Array(N);
  let da = 0;
  const poolPar = POOLS.map((p) => {
    const rp = Object.values(parts).find((x) => x.kind === 'receptor' && x.params.pool === p);
    const par = rp ? rp.params : { tau: 2, E: 0 };
    const out = { ...par, dec: Math.exp(-dt / par.tau), decR: par.rise ? Math.exp(-dt / par.rise) : 0, norm: 1 };
    if (par.rise) {
      const tp = (par.tau * par.rise) / (par.tau - par.rise) * Math.log(par.tau / par.rise);
      out.norm = 1 / (Math.exp(-tp / par.tau) - Math.exp(-tp / par.rise));
    }
    return out;
  });
  for (const xp of extraPools) {
    const base = poolPar[POOLS.indexOf('gabaa')];
    poolPar.push({ ...base, tau: xp.tau, dec: Math.exp(-dt / xp.tau) });
  }

  function resetState() {
    for (let i = 0; i < N; i++) {
      const c = P[i];
      V[i] = c.EL; thA[i] = 0; lastSp[i] = -1e9; refUntil[i] = -1e9; spikeEnd[i] = -1e9;
      gK[i] = 0; hT[i] = c.t ? 1 / (1 + Math.exp((c.EL - c.t.hVhalf) / c.t.hk)) : 0; In[i] = 0; y[i] = 0; yT[i] = -1e9; rTr[i] = 0;
      mH[i] = c.h ? c.h.floor + (1 - c.h.floor) / (1 + Math.exp((c.EL - c.h.Vhalf) / c.h.k)) : 0;
      rEst[i] = c.targetHz;
      for (let p = 0; p < NP; p++) { G[p][i] = 0; GR[p][i] = 0; }
    }
    for (const e of edges) { e.u = e.stp ? e.stp.U : 1; e.x = 1; e.lastT = -1e9; e.xPre = 0; e.xT = -1e9; e.el = 0; e.elT = -1e9; e.q.length = 0; e.qh = 0; }
    da = 0;
  }

  // ----- phases
  const phases = [];
  const train = stimulus.train ? asList(stimulus.train) : [];
  let tTrain = 0;
  for (const ph of train) for (let r = 0; r < (ph.repeat ?? 1); r++) tTrain += ph.duration;
  let t0 = -tTrain;
  train.forEach((ph, pi) => {
    for (let r = 0; r < (ph.repeat ?? 1); r++) {
      phases.push({ t0, dur: ph.duration, stim: ph, key: `train${pi}.${r}`, record: false, learn: true });
      t0 += ph.duration;
    }
  });
  const learnInTest = stimulus.learn ?? !stimulus.train;
  phases.push({ t0: 0, dur: duration, stim: stimulus, key: 'test', record: true, learn: learnInTest });

  // ----- recording
  let sdt = dt * Math.max(1, Math.round(Math.max(dt, duration / 10000) / dt));
  const nS = Math.floor(duration / sdt) + 1;
  const tArr = new Float32Array(nS);
  for (let k = 0; k < nS; k++) tArr[k] = k * sdt;
  const vRec = nodes.map(() => new Float32Array(nS));
  const rRec = nodes.map(() => new Float32Array(nS));
  const iRec = nodes.map((n, i) => (P[i].special === 'current' ? new Float32Array(nS) : null));
  const daRec = new Float32Array(nS);
  const spikes = nodes.map(() => []);
  const totalT = tTrain + duration;
  const wdt = Math.max(1, totalT / 2000);
  for (const e of plasticEdges) e.trace = { w: [], t: [] };
  let nextW = -tTrain;

  const decayTo = (val, tLast, t, tau) => val * Math.exp(-(t - tLast) / tau);

  // ----- events
  function arrive(e, t, learn) {
    let eff = 1;
    if (e.stp) {
      const s = e.stp, dtl = t - e.lastT;
      e.x = 1 - (1 - e.x) * Math.exp(-dtl / s.tauRec);
      e.u = s.U + (e.u - s.U) * Math.exp(-dtl / s.tauFac);
      const r = e.u * e.x;
      eff = r * s.scale;
      e.x -= r;
      e.u += s.inc * (1 - e.u);
      e.lastT = t;
    }
    const j = e.j, pp = poolPar[e.pool];
    const inc = gOf(e.tab, e.w) * eff;
    if (pp.rise) { G[e.pool][j] += inc * pp.norm; GR[e.pool][j] += inc * pp.norm; }
    else if (pp.cap) G[e.pool][j] += inc * Math.max(0, 1 - G[e.pool][j] / pp.cap);
    else G[e.pool][j] += inc;
    if (e.rule && learn) {
      const yp = decayTo(y[j], yT[j], t, e.tauTr);
      const r = e.rpar;
      switch (e.rule) {
        case 'hebb': case 'hebbscale': e.w += r.eta * yp; break;
        case 'stdp': e.w -= r.aMinus * yp; break;
        case 'antihebb': e.w += (e.inh ? 1 : -1) * r.eta * (yp - r.beta); break;
        case 'gated': e.el = decayTo(e.el, e.elT, t, r.tauElig) + yp; e.elT = t; break;
        case 'istdp': e.w += r.eta * (yp - 2 * (P[j].targetHz ?? r.targetHz) * e.tauTr / 1000); break;
      }
      if (e.w < 0) e.w = 0; else if (e.w > e.wmax) e.w = e.wmax;
    }
    e.xPre = decayTo(e.xPre, e.xT, t, e.tauTr) + 1; e.xT = t;
  }

  function spike(i, t, ph) {
    const c = P[i];
    if (ph.record) spikes[i].push(+t.toFixed(4));
    ph.count++;
    refUntil[i] = t + c.tref; spikeEnd[i] = t + c.spikeDur; lastSp[i] = t;
    V[i] = c.Vreset; thA[i] += c.thJump;
    if (c.kca) gK[i] += c.kca.gMax ? c.kca.gInc * Math.max(0, 1 - gK[i] / c.kca.gMax) : c.kca.gInc;
    rTr[i] += 1000 / 20;
    rEst[i] += 1000 / 1000;
    if (c.daInc) da += c.daInc;
    for (const e of outEdges[i]) e.q.push(t + e.delay);
    if (ph.learn) {
      for (const e of inEdges[i]) {
        if (!e.rule) continue;
        const xp = decayTo(e.xPre, e.xT, t, e.tauTr);
        const r = e.rpar;
        switch (e.rule) {
          case 'hebb': case 'hebbscale': e.w += r.eta * xp; break;
          case 'stdp': e.w += r.aPlus * xp; break;
          case 'antihebb': e.w += (e.inh ? 1 : -1) * r.eta * xp; break;
          case 'gated': e.el = decayTo(e.el, e.elT, t, r.tauElig) + xp; e.elT = t; break;
          case 'istdp': e.w += r.eta * xp; break;
        }
        if (e.w < 0) e.w = 0; else if (e.w > e.wmax) e.w = e.wmax;
      }
    }
    y[i] = decayTo(y[i], yT[i], t, TRACE_TAU) + 1; yT[i] = t;
  }

  // ----- run
  const decK = P.map((c) => (c.kca ? Math.exp(-dt / c.kca.tau) : 1));
  const decTh = P.map((c) => Math.exp(-dt / c.thTau));
  const decR = Math.exp(-dt / 20), decE = Math.exp(-dt / 1000), decDA = Math.exp(-dt / 500);
  const TAU_N = 5, decN = Math.exp(-dt / TAU_N), sqN = Math.sqrt(1 - decN * decN);
  const noiseAmp = P.map((c) => (c.noise > 0 ? (4 * c.noise) / (c.tauM * Math.sqrt(TAU_N / (TAU_N + c.tauM))) : 0));
  const realCells = [];
  for (let i = 0; i < N; i++) if (!P[i].special) realCells.push(i);
  const injectTo = Array.from({ length: N }, () => []);
  for (const g of injects) injectTo[g.j].push(g.i);
  const gapOf = Array.from({ length: N }, () => []);
  for (const g of gaps) { gapOf[g.i].push([g.j, g.g]); gapOf[g.j].push([g.i, g.g]); }
  const Veff = new Float64Array(N);
  const homeoEvery = Math.round(1 / dt);

  let firstPhase = true;
  for (const ph of phases) {
    if (ph.record && !firstPhase) resetState();
    if (firstPhase) { resetState(); firstPhase = false; }
    ph.count = 0;
    const T0 = ph.t0, dur = ph.dur, stim = ph.stim || {};
    const ins = stim.inputs || {};
    const specFor = (i) => {
      const n = nodes[i];
      if (n.port && ins[n.port] != null) return asList(ins[n.port]);
      if (ins[n.id] != null) return asList(ins[n.id]);
      return [];
    };
    // schedule input spikes and forced spikes; collect currents
    const segs = nodes.map(() => null);
    const forced = nodes.map(() => null);
    for (let i = 0; i < N; i++) {
      const specs = specFor(i);
      if (!specs.length) continue;
      const cur = specs.filter((s) => isCurrentKind(s.kind));
      if (cur.length) segs[i] = currentSegments(cur);
      const sp = specs.filter((s) => isSpikeKind(s.kind));
      if (!sp.length) continue;
      const key = (s, k, extra = '') => `${ph.key}:${nodes[i].port || nodes[i].id}:${k}${extra}`;
      if (P[i].special === 'input') {
        const shared = [];
        sp.forEach((s, k) => { if (s.kind !== 'drive') shared.push(...spikeTimesOf(s, key(s, k), seed, dur)); });
        shared.sort((a, b) => a - b);
        for (const e of outEdges[i]) {
          let times = shared;
          const drv = sp.map((s, k) => [s, k]).filter(([s]) => s.kind === 'drive');
          if (drv.length) {
            times = shared.slice();
            for (const [s, k] of drv) times.push(...spikeTimesOf(s, key(s, k, e.driveTag), seed, dur));
            times.sort((a, b) => a - b);
          }
          for (const t of times) e.q.push(T0 + t + e.delay);
          if (e.q.length - e.qh > 1) {
            const rest = e.q.slice(e.qh).sort((a, b) => a - b);
            e.q.length = 0; e.q.push(...rest); e.qh = 0;
          }
        }
        if (ph.record) {
          const all = shared.slice();
          for (const [s, k] of sp.map((s, k) => [s, k]).filter(([s]) => s.kind === 'drive')) {
            for (const e of outEdges[i]) all.push(...spikeTimesOf(s, key(s, k, e.driveTag), seed, dur));
            if (!outEdges[i].length) all.push(...spikeTimesOf(s, key(s, k), seed, dur));
          }
          all.sort((a, b) => a - b);
          spikes[i] = all.map((t) => +t.toFixed(4));
        }
      } else if (!P[i].special) {
        const f = [];
        sp.forEach((s, k) => f.push(...spikeTimesOf(s, key(s, k), seed, dur)));
        f.sort((a, b) => a - b);
        forced[i] = { times: f, k: 0 };
      }
    }
    const curNodes = [];
    for (let i = 0; i < N; i++) if (P[i].special === 'current' && segs[i]) curNodes.push(i);
    const Icur = new Float64Array(N);

    const nSteps = Math.round(dur / dt);
    let sIdx = 0;
    for (let k = 0; k < nSteps; k++) {
      const tl = k * dt, t = T0 + tl;
      // 1. arrivals
      for (let ei = 0; ei < edges.length; ei++) {
        const e = edges[ei];
        while (e.qh < e.q.length && e.q[e.qh] <= t + 1e-9) { arrive(e, e.q[e.qh], ph.learn); e.qh++; }
        if (e.qh > 256 && e.qh * 2 > e.q.length) { e.q.splice(0, e.qh); e.qh = 0; }
      }
      // currents from electrodes
      for (const i of curNodes) Icur[i] = currentAt(segs[i], tl);
      for (let i = 0; i < N; i++) Veff[i] = t < spikeEnd[i] ? VPEAK : V[i];
      // 2. membrane
      for (let ci = 0; ci < realCells.length; ci++) {
        const i = realCells[ci], c = P[i];
        let I = c.bias + In[i];
        if (segs[i]) I += currentAt(segs[i], tl) * c.rheo;
        const inj = injectTo[i];
        for (let q = 0; q < inj.length; q++) I += Icur[inj[q]] * c.rheo;
        const fz = forced[i];
        if (t >= refUntil[i]) {
          const v = V[i];
          let gs = c.gL, num = c.gL * c.EL + I;
          for (let p = 0; p < NP; p++) {
            let g = G[p][i];
            if (g === 0) continue;
            const pp = poolPar[p];
            if (pp.rise) g = g - GR[p][i];
            if (pp.mg) g *= 1 / (1 + Math.exp(-0.062 * v) / 3.57);
            gs += g; num += g * pp.E;
          }
          if (c.kca) { gs += gK[i]; num += gK[i] * c.kca.E; }
          if (c.t) {
            const m = 1 / (1 + Math.exp(-(v - c.t.mVhalf) / c.t.mk));
            const g = c.t.g * m * hT[i];
            gs += g; num += g * c.t.E;
          }
          if (c.h) { const g = c.h.g * mH[i]; gs += g; num += g * c.h.E; }
          const gp = gapOf[i];
          for (let q = 0; q < gp.length; q++) { gs += gp[q][1]; num += gp[q][1] * Veff[gp[q][0]]; }
          const vinf = num / gs;
          V[i] = vinf + (v - vinf) * Math.exp(-dt * gs);
          if (V[i] >= c.Vth + thA[i] || (fz && fz.k < fz.times.length && fz.times[fz.k] <= tl + 1e-9)) {
            if (fz) while (fz.k < fz.times.length && fz.times[fz.k] <= tl + 1e-9) fz.k++;
            spike(i, t, ph);
          }
        } else {
          V[i] = c.Vreset;
          if (fz) while (fz.k < fz.times.length && fz.times[fz.k] <= tl + 1e-9) fz.k++;
        }
        // slow channel states
        if (c.t) {
          const hinf = 1 / (1 + Math.exp((V[i] - c.t.hVhalf) / c.t.hk));
          const tau = c.t.tauIn + (c.t.tauDe - c.t.tauIn) * hinf;
          hT[i] = hinf + (hT[i] - hinf) * Math.exp(-dt / tau);
        }
        if (c.h) {
          const minf = c.h.floor + (1 - c.h.floor) / (1 + Math.exp((V[i] - c.h.Vhalf) / c.h.k));
          mH[i] = minf + (mH[i] - minf) * Math.exp(-dt / c.h.tau);
        }
        if (c.kca) gK[i] *= decK[i];
        thA[i] *= decTh[i];
        if (noiseAmp[i]) In[i] = In[i] * decN + noiseAmp[i] * sqN * nrm(i, ph);
      }
      // input-node spikes for traces (no dynamics)
      // 3. synaptic decay
      for (let p = 0; p < NP; p++) {
        const pp = poolPar[p], g = G[p], gr = GR[p];
        for (let ci = 0; ci < realCells.length; ci++) {
          const i = realCells[ci];
          g[i] *= pp.dec;
          if (pp.rise) gr[i] *= pp.decR;
        }
      }
      for (let i = 0; i < N; i++) { rTr[i] *= decR; rEst[i] *= decE; }
      // 4. slow plasticity
      if (ph.learn) {
        if (gatedEdges.length && da > 1e-4) {
          for (const e of gatedEdges) {
            const el = decayTo(e.el, e.elT, t, e.rpar.tauElig);
            e.w += e.rpar.eta * el * da * dt;
            if (e.w > e.wmax) e.w = e.wmax;
          }
        }
        if (homeoCells.length && k % homeoEvery === 0) {
          for (const j of homeoCells) {
            const f = 1 + (1 / 3000) * (P[j].targetHz - rEst[j]) / P[j].targetHz;
            for (const e of inEdges[j]) if (!e.inh) { e.w *= f; if (e.w > e.wmax) e.w = e.wmax; }
          }
        }
        if (scaleCells.length && k % homeoEvery === 0) {
          for (const [j, es, tauS] of scaleCells) {
            const f = 1 + (1 / tauS) * (P[j].targetHz - rEst[j]) / P[j].targetHz;
            for (const e of es) { e.w *= f; if (e.w > e.wmax) e.w = e.wmax; }
          }
        }
      }
      da *= decDA;
      // 5. record
      if (t >= nextW - 1e-9 && plasticEdges.length) {
        for (const e of plasticEdges) { e.trace.w.push(e.w); e.trace.t.push(t); }
        nextW += wdt;
      }
      if (ph.record) {
        while (sIdx < nS && tArr[sIdx] <= tl + 1e-9) {
          for (let i = 0; i < N; i++) {
            vRec[i][sIdx] = t < spikeEnd[i] || lastSp[i] > t - sdt ? VPEAK : V[i];
            rRec[i][sIdx] = rTr[i];
            if (iRec[i]) iRec[i][sIdx] = Icur[i];
          }
          daRec[sIdx] = da;
          sIdx++;
        }
      }
    }
    // fill remaining samples
    if (ph.record) {
      for (; sIdx < nS; sIdx++) for (let i = 0; i < N; i++) { vRec[i][sIdx] = V[i]; rRec[i][sIdx] = rTr[i]; }
    }
  }
  // record input spikes in rate trace (approximate: drawn from spike lists)
  for (let i = 0; i < N; i++) {
    if (P[i].special !== 'input') continue;
    vRec[i].fill(-65);
    for (const s of spikes[i]) { const k = Math.round(s / sdt); if (k < nS) vRec[i][k] = VPEAK; }
    const r = rRec[i]; r.fill(0);
    let acc = 0, si = 0;
    const dR = Math.exp(-sdt / 20);
    for (let k = 0; k < nS; k++) {
      acc *= dR;
      while (si < spikes[i].length && spikes[i][si] <= tArr[k]) { acc += 1000 / 20; si++; }
      r[k] = acc;
    }
  }
  if (plasticEdges.length) for (const e of plasticEdges) { e.trace.w.push(e.w); e.trace.t.push(duration); }

  // ----- result
  const result = {
    engine: 'spiking', dt, duration, t: tArr,
    nodes: {}, edges: {}, mods: { da: daRec }, flags: {}, energy: 0,
  };
  for (let i = 0; i < N; i++) {
    const out = { spikes: spikes[i], v: vRec[i], rate: rRec[i] };
    if (iRec[i]) out.i = iRec[i];
    result.nodes[nodes[i].id] = out;
    if (!P[i].special) result.energy += spikes[i].length;
  }
  for (const e of edges) {
    const out = { w0: e.w0, wEnd: e.w };
    if (e.trace) { out.w = Float32Array.from(e.trace.w); out.wt = Float32Array.from(e.trace.t); }
    result.edges[e.id] = out;
  }
  result.flags = computeFlags(P, spikes, duration, edges);
  return result;

  function nrm(i, ph) {
    if (!ph.rngs) ph.rngs = [];
    if (!ph.rngs[i]) ph.rngs[i] = rngFor(seed, `noise:${ph.key}:${nodes[i].id}`);
    return ph.rngs[i].normal();
  }
}

function computeFlags(P, spikes, duration, edges) {
  const exc = [];
  for (let i = 0; i < P.length; i++) if (!P[i].special && P[i].sign > 0) exc.push(i);
  const flags = { runaway: false, silent: true, saturated: false, maxExcHz: 0 };
  for (let i = 0; i < P.length; i++) if (!P[i].special && spikes[i].length) flags.silent = false;
  const win = 200, step = 25;
  if (exc.length && duration >= win) {
    for (let a = 0; a + win <= duration + 1e-9; a += step) {
      let n = 0, mx = 0;
      for (const i of exc) {
        let c = 0;
        for (const s of spikes[i]) if (s >= a && s < a + win) c++;
        n += c; if (c > mx) mx = c;
      }
      const hz = (n / exc.length) * 1000 / win;
      if (hz > flags.maxExcHz) flags.maxExcHz = Math.round(hz);
      if (!flags.runaway && (hz > RUNAWAY_HZ || (mx * 1000) / win > RUNAWAY_CELL_HZ)) { flags.runaway = true; flags.runawayAt = a; }
    }
  }
  for (const e of edges) if (e.rule && e.w >= 0.95 * e.wmax) flags.saturated = true;
  return flags;
}
const RUNAWAY_HZ = 100, RUNAWAY_CELL_HZ = 150;
