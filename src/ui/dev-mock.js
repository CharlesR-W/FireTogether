// Development stand-in for the parts registry, levels and runLevel, so the
// interface can be built before the engines exist. Used only when the real
// modules are stubs, or with ?mock. Results are plausible, not physiological.

const P = (kind, o) => ({ kind, ...o });
export const mockParts = {
  input: P('cell', { name: 'Input line', blurb: 'spikes from elsewhere', card: 'A bundle of axons from another region. Its spikes are set by the test.', transmitter: 'glu', sign: 1 }),
  current: P('cell', { name: 'Electrode', blurb: 'injects current', card: 'A recording electrode that can push current into a cell.', transmitter: 'inject', sign: 1 }),
  pyr: P('cell', { name: 'Pyramidal', blurb: 'excites, regular-spiking, tires', card: 'The main excitatory cell of cortex. Fires regularly and slows down with use.', where: 'cortex, hippocampus', tau: 20, transmitter: 'glu', sign: 1, params: { channels: ['kca'] } }),
  pv: P('cell', { name: 'PV basket', blurb: 'inhibits, fast-spiking', card: 'A fast-spiking interneuron that wraps the cell bodies of pyramidal cells.', where: 'cortex', tau: 8, transmitter: 'gaba', sign: -1 }),
  som: P('cell', { name: 'SOM', blurb: 'inhibits, slow to start', card: 'An interneuron that targets dendrites and needs sustained drive.', where: 'cortex', tau: 30, transmitter: 'gaba', sign: -1, glyph: 'dot' }),
  ampa: P('receptor', { name: 'AMPA', blurb: 'excite, fast', card: 'Glutamate opens a cation channel for a couple of milliseconds.', tau: 2, transmitter: 'glu', sign: 1 }),
  nmda: P('receptor', { name: 'NMDA', blurb: 'excite, slow, needs depolarisation', card: 'A slow glutamate receptor blocked by magnesium at rest.', tau: 100, transmitter: 'glu', sign: 1 }),
  gabaa: P('receptor', { name: 'GABA-A', blurb: 'inhibit, fast', card: 'GABA opens a chloride channel.', tau: 8, transmitter: 'gaba', sign: -1 }),
  gabab: P('receptor', { name: 'GABA-B', blurb: 'inhibit, slow', card: 'A metabotropic GABA receptor that opens potassium channels.', tau: 200, transmitter: 'gaba', sign: -1 }),
  inject: P('receptor', { name: 'Current', blurb: 'electrode current', card: 'Current from the electrode.', transmitter: 'inject', sign: 1 }),
  kca: P('channel', { name: 'K(Ca)', blurb: 'adaptation', card: 'Calcium-activated potassium current.', tau: 150, sign: 0 }),
  hcn: P('channel', { name: 'HCN', blurb: 'pacemaker', card: 'Opens on hyperpolarisation.', tau: 300, sign: 0 }),
  hebb: P('rule', { name: 'Hebb', blurb: 'fire together, wire together', card: 'Strengthens when pre and post are active together.', tau: 60e3 }),
  ctx: P('population', { name: 'Cortex E', blurb: 'excitatory population', card: 'Thousands of pyramidal cells.', tau: 20, transmitter: 'glu', sign: 1 }),
  ctxi: P('population', { name: 'Cortex I', blurb: 'inhibitory population', card: 'Interneurons.', tau: 10, transmitter: 'gaba', sign: -1 }),
  vta: P('population', { name: 'VTA', blurb: 'dopamine cells', card: 'Dopamine.', tau: 50, transmitter: 'da', sign: 0, kind2: 'mod' }),
  d1: P('receptor', { name: 'D1', blurb: 'dopamine, slow', card: 'Dopamine D1 receptor.', tau: 2000, transmitter: 'da', sign: 1 }),
  ssri: P('drug', { name: 'SSRI', blurb: 'blocks serotonin reuptake', card: 'Blocks SERT.', tau: 14 * 86400e3, tauLabel: '2 weeks' }),
  caffeine: P('drug', { name: 'Caffeine', blurb: 'adenosine antagonist', card: 'Blocks adenosine receptors.', tau: 5 * 3600e3 }),
};

const fixedIn = (id, port, x, y, label) => ({ id, type: 'input', x, y, fixed: true, port, label });
const node = (id, type, x, y, extra = {}) => ({ id, type, x, y, ...extra });
const edge = (id, from, to, receptor, strength = 2, extra = {}) => ({ id, from, to, receptor, strength, stp: 'none', rule: 'none', delay: 1, ...extra });

const startA = {
  nodes: [fixedIn('in1', 'A', 150, 40, 'drive'), fixedIn('in2', 'B', 330, 40, 'drive'),
    node('p1', 'pyr', 150, 130, { fixed: true, port: 'out1', label: 'out 1' }), node('p2', 'pyr', 330, 130, { fixed: true, port: 'out2', label: 'out 2' })],
  edges: [edge('e1', 'in1', 'p1', 'ampa'), edge('e2', 'in2', 'p2', 'ampa')],
};
const refA = {
  nodes: [...startA.nodes, node('i1', 'pv', 240, 270)],
  edges: [...startA.edges, edge('e3', 'p1', 'i1', 'ampa'), edge('e4', 'p2', 'i1', 'ampa'), edge('e5', 'i1', 'p1', 'gabaa'), edge('e6', 'i1', 'p2', 'gabaa')],
};
const drive = (hz) => ({ duration: 300, inputs: { A: { kind: 'poisson', hz, start: 0, end: 300 }, B: { kind: 'poisson', hz, start: 0, end: 300 } } });
const hasInh = (b) => b.nodes.some((n) => mockParts[n.type]?.sign < 0) && b.edges.some((e) => mockParts[e.receptor]?.sign < 0);

const gammaCheck = (hz) => (r, { build }) => {
  const ok = hasInh(build);
  const fast = build.edges.some((e) => e.receptor === 'gabaa');
  const val = ok ? (fast ? 38 + hz / 20 : 6) : 0;
  const pass = ok && fast;
  return { pass, readouts: [{ label: 'volley rate', value: ok ? `${Math.round(val)} Hz` : 'runaway', ok: pass }, { label: 'target', value: '30–50 Hz' }],
    fail: pass ? null : ok ? { id: 'slow', text: 'A rhythm, but far too slow: something sets the period.' } : { id: 'runaway', text: 'Excitation with nothing to stop it: the cells run away.' } };
};

const levelA = {
  id: 'M-1', title: 'Keep time (mock)', engine: 'spiking', client: 'Neocortex, layer 2/3',
  job: 'A steady drive arrives. Make the pyramidal cells fire together in volleys at 30–50 Hz, at all three drive levels. No runaway.',
  palette: { cells: ['pyr', 'pv', 'som'], receptors: ['ampa', 'nmda', 'gabaa', 'gabab'], channels: ['kca', 'hcn'], stp: true, rules: ['hebb'], delays: [1, 2, 5], drugs: [], max: { cells: 8, edges: 24 } },
  start: startA,
  tests: [
    { name: 'drive low', stimulus: drive(20), check: gammaCheck(20), scope: { show: ['out1', 'out2'], mode: 'raster', window: [0, 200] } },
    { name: 'drive medium', stimulus: drive(40), check: gammaCheck(40), scope: { show: ['out1', 'out2'], mode: 'raster' } },
    { name: 'drive high', stimulus: drive(80), check: gammaCheck(80), scope: { show: ['out1'], mode: 'voltage', window: [0, 150] } },
  ],
  view: null,
  hints: ['Something has to stop the cells after each volley, and then let them go again.', 'Pyramidal–interneuron gamma: a fast inhibitory cell driven by the pyramidal cells.'],
  reveal: { title: 'How cortex does it: PING', text: 'Pyramidal cells excite PV basket cells, which inhibit them back. The volley repeats when GABA-A inhibition wears off, so its decay sets the period.' },
  unlocks: ['pv'],
  notebook: [
    { id: 'M-1-a', text: 'The period of gamma is set by the decay of {0} inhibition.', blanks: [{ answer: 'GABA-A', options: ['AMPA', 'NMDA', 'GABA-A', 'GABA-B'] }], card: { q: 'What sets the period of the gamma rhythm (PING)?', a: 'Decay of GABA-A inhibition' } },
    { id: 'M-1-b', text: 'PV cells are {0}-spiking and {1}.', blanks: [{ answer: 'fast', options: ['fast', 'slow', 'burst'] }, { answer: 'inhibit', options: ['excite', 'inhibit'] }], card: { q: 'PV interneurons: firing style and sign?', a: 'Fast-spiking, inhibitory' } },
  ],
  reference: refA,
  wrong: [],
  experiment: {
    id: 'M-1-x', question: "In the brain's version, the basket cell's synapses are swapped for slow GABA-B. The rhythm…",
    options: ['stops', 'slows', 'speeds up', 'is unchanged'], answer: 1,
    build: { ...refA, edges: refA.edges.map((e) => (e.receptor === 'gabaa' ? { ...e, receptor: 'gabab' } : e)) },
    label: 'GABA-A swapped for GABA-B', test: 1,
    after: 'The volleys still come, but each waits for the slow inhibition to wear off, so the rhythm drops far below gamma.',
    card: { q: 'What happens to a PING rhythm if its inhibition is slow (GABA-B)?', a: 'It slows' },
  },
};

const startS = {
  nodes: [fixedIn('in', 'D', 380, 30, 'drive'), node('l', 'pyr', 220, 170, { fixed: true, port: 'left', label: 'motor L' }), node('r', 'pyr', 540, 170, { fixed: true, port: 'right', label: 'motor R' })],
  edges: [edge('e1', 'in', 'l', 'ampa'), edge('e2', 'in', 'r', 'ampa')],
};
const refS = {
  nodes: [...startS.nodes, node('il', 'pv', 300, 290), node('ir', 'pv', 460, 290)],
  edges: [...startS.edges, edge('e3', 'l', 'il', 'ampa'), edge('e4', 'r', 'ir', 'ampa'), edge('e5', 'il', 'r', 'gabab', 3), edge('e6', 'ir', 'l', 'gabab', 3)],
};
const levelS = {
  id: 'M-2', title: 'Swim (mock)', engine: 'spiking', client: 'Lamprey spinal cord',
  job: 'One steady drive. Make the left and right motor cells take turns, so the body swims.',
  palette: { cells: ['pyr', 'pv'], receptors: ['ampa', 'gabaa', 'gabab'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 6, edges: 12 } },
  start: startS,
  tests: [{ name: 'alternate', stimulus: { duration: 1500, inputs: { D: { kind: 'poisson', hz: 60, start: 0, end: 1500 } } },
    check: (r, { build }) => { const pass = hasInh(build); return { pass, readouts: [{ label: 'alternation', value: pass ? '0.92' : '0.05', ok: pass }], fail: pass ? null : { id: 'sync', text: 'Both sides fire together: the body stiffens.' } }; },
    scope: { show: ['left', 'right'], mode: 'raster' } }],
  view: 'swim',
  hints: ['Each side must silence the other for a while.', 'A half-centre oscillator: crossed inhibition with something that tires.'],
  reveal: { title: 'Half-centre oscillator', text: 'Two halves inhibit each other; one fires until it tires, then the other takes over.' },
  unlocks: [], notebook: [], reference: refS, wrong: [],
};

const startR = {
  nodes: [fixedIn('in', 'R', 120, 180, 'thalamus'), node('e', 'ctx', 380, 120, { fixed: true, port: 'E', label: 'cortex E' })],
  edges: [edge('e1', 'in', 'e', 'ampa')],
};
const refR = { nodes: [...startR.nodes, node('i', 'ctxi', 380, 270)], edges: [...startR.edges, edge('e2', 'e', 'i', 'ampa'), edge('e3', 'i', 'e', 'gabaa', 3)], drugs: ['caffeine'] };
const levelR = {
  id: 'M-3', title: 'Balanced cortex (mock)', engine: 'rate', client: 'Neocortex', view: null,
  job: 'Stay responsive over a tenfold range of input without saturating.',
  palette: { cells: ['ctx', 'ctxi', 'vta'], receptors: ['ampa', 'gabaa', 'd1'], channels: [], stp: false, rules: [], delays: [], drugs: ['ssri', 'caffeine'], max: { cells: 6, edges: 12 } },
  start: startR,
  tests: [{ name: 'range', stimulus: { duration: 3000, inputs: { R: { kind: 'rate', points: [[0, 2], [1000, 2], [1000, 20], [3000, 20]] } } },
    check: (r, { build }) => { const pass = hasInh(build); return { pass, readouts: [{ label: 'gain', value: pass ? '0.8' : 'saturated', ok: pass }], fail: pass ? null : { id: 'sat', text: 'The population saturates at high input.' } }; },
    scope: { show: ['E'], mode: 'rate' } }],
  hints: ['a', 'b'], reveal: { title: 'Inhibition-stabilised network', text: 'Strong recurrent inhibition tracks excitation.' }, unlocks: [], notebook: [], reference: refR, wrong: [],
};

// A level that runs on the real engine (when it is loaded): a smoke test of the
// whole path with real part ids. Not a designed puzzle.
const levelReal = {
  id: 'R-1', title: 'Real engine smoke test', engine: 'spiking', realEngine: true,
  client: 'Development', job: 'Two pyramidal cells driven by one input line. Make them fire.',
  palette: { cells: ['pyr', 'pv'], receptors: ['ampa', 'gabaa'], channels: [], stp: false, rules: [], delays: [], drugs: [], max: { cells: 3, edges: 6 } },
  start: {
    nodes: [
      { id: 'in1', type: 'input', x: 110, y: 180, fixed: true, port: 'drive', label: 'drive' },
      { id: 'p1', type: 'pyr', x: 330, y: 110, fixed: true, port: 'a', label: 'out 1' },
      { id: 'p2', type: 'pyr', x: 330, y: 250, fixed: true, port: 'b', label: 'out 2' },
    ],
    edges: [
      { id: 's1', from: 'in1', to: 'p1', receptor: 'ampa', strength: 3, fixed: true },
      { id: 's2', from: 'in1', to: 'p2', receptor: 'ampa', strength: 3, fixed: true },
    ],
  },
  tests: [{
    name: 'fire', stimulus: { duration: 400, inputs: { drive: { kind: 'poisson', hz: 400, start: 0, end: 400 } } },
    scope: { mode: 'raster' },
    check: (r, { m, ports }) => {
      const n = m.count(r, [ports.a, ports.b]);
      const rh = m.rhythm(r, [ports.a, ports.b]);
      return { pass: n > 0, readouts: [{ label: 'spikes', value: String(n), ok: n > 0 }, { label: 'rhythm', value: rh?.hz ? `${Math.round(rh.hz)} Hz` : '—' }],
        fail: { id: 'silent', text: 'The cells never fired.' } };
    },
  }],
  hints: ['Nothing to add: the drive should be enough.', 'Add a PV cell for rhythm.'],
  reveal: { title: 'Smoke test', text: 'The real engine ran.' },
  unlocks: [], notebook: [],
  get reference() {
    const s = JSON.parse(JSON.stringify(this.start));
    return { nodes: [...s.nodes, { id: 'pv1', type: 'pv', x: 560, y: 180 }], drugs: [], edges: [...s.edges,
      { id: 'r1', from: 'p1', to: 'pv1', receptor: 'ampa', strength: 2 },
      { id: 'r2', from: 'p2', to: 'pv1', receptor: 'ampa', strength: 2 },
      { id: 'r3', from: 'pv1', to: 'p1', receptor: 'gabaa', strength: 2 },
      { id: 'r4', from: 'pv1', to: 'p2', receptor: 'gabaa', strength: 2 },
    ] };
  },
  experiment: {
    id: 'R-1-x', question: "Remove the basket cell from the brain's version. The two cells…",
    options: ['fall silent', 'fire more', 'fire less', 'are unchanged'], answer: 1,
    get build() { const r = levelReal.reference; return { ...r, nodes: r.nodes.filter((n) => n.id !== 'pv1'), edges: r.edges.filter((e) => e.from !== 'pv1' && e.to !== 'pv1') }; },
    test: 0,
    readout: (r, { m, ports }) => [{ label: 'spikes', value: String(m.count(r, [ports.a, ports.b])) }],
    after: 'Without the inhibitory loop nothing holds the cells back, so they fire more.',
  },
};

// The same for the rate engine, with a modulator and a drug.
const meanOf = (r, id) => { const v = r.nodes[id]?.rate; if (!v?.length) return 0; let s = 0; for (const x of v) s += x; return s / v.length; };
const levelRealRate = {
  id: 'R-2', title: 'Rate engine smoke test', engine: 'rate', realEngine: true,
  client: 'Development', job: 'Cortex driven by thalamus, tuned by noradrenaline.',
  palette: { cells: ['ctxE', 'ctxI', 'lc'], receptors: ['ampa', 'gabaa', 'alpha1'], channels: [], stp: false, rules: [], delays: [], drugs: ['benzo', 'caffeine'], max: { cells: 3, edges: 6 } },
  start: {
    nodes: [
      { id: 'th', type: 'input', x: 110, y: 180, fixed: true, port: 'thal', label: 'thalamus' },
      { id: 'E', type: 'ctxE', x: 360, y: 120, fixed: true, port: 'E', label: 'cortex E' },
    ],
    edges: [{ id: 's1', from: 'th', to: 'E', receptor: 'ampa', strength: 2, fixed: true }],
  },
  tests: [{
    name: 'drive', stimulus: { duration: 3000, inputs: { thal: { kind: 'rate', points: [[0, 5], [1000, 5], [1000, 20], [3000, 20]] } } },
    scope: { mode: 'rate' },
    check: (r, { ports }) => {
      const e = meanOf(r, ports.E);
      return { pass: e > 0, readouts: [{ label: 'mean E rate', value: `${e.toFixed(1)} Hz`, ok: e > 0 }], fail: { id: 'silent', text: 'Cortex stayed silent.' } };
    },
  }],
  hints: ['Add inhibition.', 'Add the locus coeruleus.'],
  reveal: { title: 'Smoke test', text: 'The rate engine ran.' },
  unlocks: [], notebook: [],
  get reference() {
    const s = JSON.parse(JSON.stringify(this.start));
    return { drugs: ['benzo'], nodes: [...s.nodes, { id: 'I', type: 'ctxI', x: 360, y: 280 }, { id: 'lc', type: 'lc', x: 600, y: 200 }], edges: [...s.edges,
      { id: 'r1', from: 'E', to: 'I', receptor: 'ampa', strength: 2 },
      { id: 'r2', from: 'I', to: 'E', receptor: 'gabaa', strength: 2 },
      { id: 'r3', from: 'lc', to: 'E', receptor: 'alpha1', strength: 2 },
    ] };
  },
  experiment: {
    id: 'R-2-x', question: "Take the inhibitory population out of the brain's version. When the thalamus steps up, cortex…",
    options: ['runs higher', 'goes quiet', 'is unchanged'], answer: 0,
    get build() { const r = levelRealRate.reference; return { ...r, nodes: r.nodes.filter((n) => n.id !== 'I'), edges: r.edges.filter((e) => e.from !== 'I' && e.to !== 'I') }; },
    after: 'With no inhibition to track it, cortex follows its input much higher.',
  },
};

export const mockChapters = [
  { chapter: { n: 0, title: 'Mock chapter', intro: 'Development levels.', rule: "Dale's principle: a cell releases the same transmitter at all its synapses." }, levels: [levelA, levelS, levelR, levelReal, levelRealRate] },
];

// ---------- fake simulation ----------

function rng(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }

function inputSpikes(st, dur, rnd) {
  if (!st) return [];
  if (st.kind === 'spikes') return st.times.slice();
  const out = []; const a = st.start ?? 0, b = st.end ?? dur;
  if (st.kind === 'regular') for (let t = a; t < b; t += 1000 / st.hz) out.push(t);
  if (st.kind === 'poisson') for (let t = a; t < b; t += -Math.log(1 - rnd()) * 1000 / st.hz) out.push(t);
  return out;
}

function fakeSim(level, build, stim, parts) {
  const dur = stim.duration, dt = level.engine === 'rate' ? 2 : 0.5, n = Math.round(dur / dt);
  const t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = i * dt;
  const rnd = rng(7);
  const nodes = {};
  const inh = hasInh(build);
  const per = build.edges.some((e) => e.receptor === 'gabab') ? 220 : 24;
  const sides = { left: 0, right: per / 2 };
  for (const nd of build.nodes) {
    const p = parts[nd.type] || {};
    let spikes = [];
    if (nd.type === 'input') spikes = inputSpikes(stim.inputs[nd.port], dur, rnd);
    else if (level.view === 'swim' && inh) {
      const off = sides[nd.port] ?? per / 4;
      for (let c = off; c < dur; c += per) for (let k = 0; k < 5; k++) spikes.push(c + k * 9 + rnd() * 3);
    } else if (inh) for (let c = 8 + (p.sign < 0 ? 3 : 0); c < dur; c += per) { if (rnd() < 0.9) spikes.push(c + rnd() * 2); }
    else for (let c = 3; c < dur; c += 4 + rnd() * 3) spikes.push(c);
    const v = new Float32Array(n), rate = new Float32Array(n);
    let si = 0;
    for (let i = 0; i < n; i++) {
      while (si < spikes.length && spikes[si] < t[i] - 4) si++;
      const last = spikes[si] != null && spikes[si] <= t[i] ? t[i] - spikes[si] : 99;
      v[i] = last < 1 ? 30 : -65 + 12 * (1 - Math.exp(-((t[i] % per) / 10))) - (last < 6 ? 8 : 0);
      rate[i] = level.engine === 'rate' ? (inh ? 8 + 6 * Math.min(1, t[i] / 1000) : Math.min(120, 5 + t[i] / 20)) * (p.sign < 0 ? 1.6 : 1) + 2 * Math.sin(t[i] / 80) : 0;
    }
    nodes[nd.id] = level.engine === 'rate' ? { rate } : { spikes, v };
  }
  const edges = {};
  for (const e of build.edges) if (e.rule && e.rule !== 'none') {
    const wt = new Float32Array(50), w = new Float32Array(50);
    for (let i = 0; i < 50; i++) { wt[i] = (i / 49) * dur; w[i] = 1 + 0.8 * (1 - Math.exp(-i / 12)); }
    edges[e.id] = { w, wt };
  }
  const energy = Object.values(nodes).reduce((a, x) => a + (x.spikes?.length || 0), 0);
  return { engine: level.engine, dt, duration: dur, t, nodes, edges, mods: {}, flags: { runaway: !inh }, energy };
}

export function mockValidate(level, build, parts = mockParts) {
  const errors = [];
  const pal = level.palette;
  const byId = Object.fromEntries(build.nodes.map((n) => [n.id, n]));
  for (const n of build.nodes) if (!n.fixed && !pal.cells.includes(n.type)) errors.push({ rule: 'palette', text: `${parts[n.type]?.name || n.type} is not in this level's parts.` });
  for (const f of level.start.nodes) if (!byId[f.id]) errors.push({ rule: 'fixed', text: `${f.label || f.id} is part of the job and cannot be removed.` });
  const placed = build.nodes.filter((n) => !n.fixed).length;
  if (placed > pal.max.cells) errors.push({ rule: 'limit', text: `This job allows at most ${pal.max.cells} cells.` });
  if (build.edges.length > pal.max.edges) errors.push({ rule: 'limit', text: `This job allows at most ${pal.max.edges} synapses.` });
  for (const e of build.edges) {
    const from = byId[e.from], r = parts[e.receptor];
    if (!from || !byId[e.to]) { errors.push({ rule: 'wiring', text: 'A synapse has lost one of its ends.' }); continue; }
    const tx = from.opts?.transmitter || parts[from.type]?.transmitter;
    if (r && r.transmitter !== tx) errors.push({ rule: 'dale', text: `Dale's principle: ${parts[from.type]?.name} releases ${tx}, so it cannot drive a ${r.name} receptor.` });
  }
  return errors;
}

export function mockRunTest(level, tst, build, parts = mockParts) {
  const ports = Object.fromEntries(build.nodes.filter((n) => n.port).map((n) => [n.port, n.id]));
  const result = fakeSim(level, build, tst.stimulus, parts);
  const v = tst.check(result, { m: {}, ports, build, level, test: tst }) || {};
  return { name: tst.name, pass: !!v.pass, readouts: v.readouts || [], fail: v.pass ? null : v.fail || { id: 'fail', text: 'The test did not pass.' }, result, ms: 1 };
}

export function mockRunLevel(level, build, parts = mockParts) {
  const errors = mockValidate(level, build, parts);
  if (errors.length) return { errors, tests: [], pass: false, score: null };
  const ports = Object.fromEntries(build.nodes.filter((n) => n.port).map((n) => [n.port, n.id]));
  const tests = level.tests.map((tst) => {
    const result = fakeSim(level, build, tst.stimulus, parts);
    const v = tst.check(result, { m: {}, ports, build });
    return { name: tst.name, pass: v.pass, readouts: v.readouts || [], fail: v.fail || null, result };
  });
  const energy = tests.reduce((a, x) => a + x.result.energy, 0);
  return { errors: [], tests, pass: tests.every((x) => x.pass),
    score: { cells: build.nodes.filter((n) => !n.fixed).length, edges: build.edges.filter((e) => !level.start.edges.some((s) => s.id === e.id)).length, energy: Math.round(energy) } };
}
