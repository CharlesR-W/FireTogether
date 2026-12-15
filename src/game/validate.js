// validate(level, build) -> [{ rule, text, node?, edge? }]  (empty when the build is legal)
// House rules and palette limits. See docs/INTERFACES.md §6.
//
// Rule ids (the interface names them in its house-rules panel):
//   'wiring'        structural sanity: edges between existing nodes, no self-synapse,
//                   one synapse per pair and receptor (self-synapses: populations always, cells if palette.self), nothing wired into an input or electrode,
//                   strength 1-3, delays > 0, unique node and edge ids, unique ports
//   'palette'       only parts in level.palette (cells, receptors, channels, stp, rules, delays, maps, drugs
//                   and doses); player synapses carry only the fields the player can set (EDGE_KEYS), player
//                   cells no opts
//   'limit'         level.palette.max.cells / .edges, counting chargeable parts (see chargeable())
//   'fixed'         level-placed nodes (start nodes with fixed: true) and start edges with fixed: true
//                   are present and unchanged; nodes with sealed: true take no new synapses
//                   (sealed: 'in' | 'out' | true seals incoming, outgoing, or both). Fixed status and
//                   seals come from level.start, never from the build.
//   'dale'          a synapse's receptor must match its sender's transmitter (Dale's principle);
//                   electrodes connect only with 'inject'; gap junctions only between real cells
//   'spikes'        (always on) a cell cannot be given a negative strength or weight
//   per-level, listed in level.rules:
//   'inputs-excite' input lines may only make excitatory synapses (long wires excite)
//   'weights'       every player synapse has the level's fixed strength (level.palette.strength,
//                   default 1): no one sets the weights; plasticity rules do
//   a function      (level, build) => error | error[] | null, for a one-off rule. Skipped when
//                   the build already has 'wiring', 'palette' or 'fixed' errors, so a rule may
//                   assume known parts and existing endpoints.
//
// Rate-engine levels (populations) pass through the same checks; anything the
// registry does not know about is reported under 'palette'.

import { parts } from '../engine/parts/index.js';

// An edge without `strength` means this in each engine (spiking.js: 1, rate.js: 2).
// test/validate.test.js checks these against the engines.
export const DEFAULT_STRENGTH = { spiking: 1, rate: 2 };
export const strengthOf = (level, e) => e.strength ?? DEFAULT_STRENGTH[level?.engine || 'spiking'] ?? 1;

// Fields a player synapse may carry. Anything else (w0, eta, adapt, p, ...) only where the
// level's own start edge with that id carries the same value.
const EDGE_KEYS = new Set(['id', 'from', 'to', 'receptor', 'strength', 'stp', 'rule', 'delay', 'map', 'fixed', 'label']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const arr = (x) => (Array.isArray(x) ? x : []);
const isEmpty = (o) => o == null || (typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === 0);

// The level's start part a build part stands for: same id, first occurrence of that id in the
// build, and the same identity (node: type and port; edge: ends and receptor).
function startMatchers(level, build) {
  const sNodes = new Map((level.start?.nodes || []).map((n) => [n.id, n]));
  const sEdges = new Map((level.start?.edges || []).map((e) => [e.id, e]));
  const firstN = new Map(), firstE = new Map();
  for (const n of arr(build?.nodes)) if (n && !firstN.has(n.id)) firstN.set(n.id, n);
  for (const e of arr(build?.edges)) if (e && !firstE.has(e.id)) firstE.set(e.id, e);
  const nodeStart = (n) => {
    const s = sNodes.get(n.id);
    return s && firstN.get(n.id) === n && n.type === s.type && (n.port || null) === (s.port || null) ? s : null;
  };
  const edgeStart = (e) => {
    const s = sEdges.get(e.id);
    return s && firstE.get(e.id) === e && e.from === s.from && e.to === s.to && e.receptor === s.receptor ? s : null;
  };
  // every field the level set on a fixed edge, and every field the engines read, must match
  const edgeIntact = (e, s) => strengthOf(level, e) === strengthOf(level, s)
    && (e.stp || 'none') === (s.stp || 'none') && (e.rule || 'none') === (s.rule || 'none')
    && (e.delay ?? 1) === (s.delay ?? 1)
    && [...new Set([...Object.keys(e), ...Object.keys(s)])].every((k) => EDGE_KEYS.has(k) || same(e[k], s[k]))
    && (e.map ?? null) === (s.map ?? null);
  return { sNodes, sEdges, nodeStart, edgeStart, edgeIntact };
}

/**
 * Chargeable parts: what the limits count and what the score counts (run.js, the interface).
 * Every part except the level's own fixed parts, so editable parts the level pre-placed count
 * (swapping one costs what building it would). A build part is the level's fixed part only if
 * the level's start part with its id is fixed and it is unchanged; a `fixed` flag in the build
 * is ignored.
 */
export function chargeable(level, build) {
  const { nodeStart, edgeStart, edgeIntact } = startMatchers(level, build);
  const fixedNode = (n) => !!nodeStart(n)?.fixed;
  const fixedEdge = (e) => { const s = edgeStart(e); return !!(s?.fixed && edgeIntact(e, s)); };
  return {
    nodes: arr(build?.nodes).filter((n) => n && !fixedNode(n)),
    edges: arr(build?.edges).filter((e) => e && !fixedEdge(e)),
  };
}
export const playerNodes = (level, build) => chargeable(level, build).nodes;
export const playerEdges = (level, build) => chargeable(level, build).edges;

const sameList = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
const nameOf = (id) => parts[id]?.name || id;

function senderTransmitter(node) {
  if (node.opts && node.opts.transmitter) return node.opts.transmitter;
  return parts[node.type]?.transmitter ?? null;
}

export function validate(level, build) {
  const errs = [];
  const add = (rule, text, extra = {}) => errs.push({ rule, text, ...extra });
  const pal = level.palette || {};
  if (!build || typeof build !== 'object' || (build.nodes != null && !Array.isArray(build.nodes)) || (build.edges != null && !Array.isArray(build.edges))) {
    add('wiring', 'This circuit is malformed.');
    return errs;
  }
  const nodes = (build.nodes || []).filter(Boolean), edges = (build.edges || []).filter(Boolean);
  const byId = new Map();
  for (const n of nodes) if (!byId.has(n.id)) byId.set(n.id, n);
  const { sNodes, sEdges, nodeStart, edgeStart, edgeIntact } = startMatchers(level, build);
  const label = (n) => n.label || n.port || nameOf(n.type);
  const sealOf = (id) => sNodes.get(id)?.sealed; // seals come from the level only

  // ---- nodes
  const seen = new Set(), ports = new Set();
  for (const n of nodes) {
    if (seen.has(n.id)) add('wiring', `Two parts share the id ${n.id}.`, { node: n.id });
    seen.add(n.id);
    if (n.port != null) {
      if (ports.has(n.port)) add('wiring', `Two parts share the port ${n.port}.`, { node: n.id });
      ports.add(n.port);
    }
    const p = parts[n.type];
    if (!p) { add('palette', `Unknown part: ${n.type}.`, { node: n.id }); continue; }
    const s = nodeStart(n);
    if (!s && !(pal.cells || []).includes(n.type)) add('palette', `${p.name} is not available in this level.`, { node: n.id });
    if (s ? !same(s.opts || {}, n.opts || {}) : !isEmpty(n.opts))
      add(s ? 'fixed' : 'palette', `The settings of ${label(n)} ${s ? 'were set by the level and ' : ''}cannot be changed here.`, { node: n.id });
    const preset = p.params?.channels || [];
    if (n.channels != null && !Array.isArray(n.channels)) { add('palette', `The channels of ${label(n)} are malformed.`, { node: n.id }); continue; }
    if (n.channels && !sameList(n.channels, preset)) {
      const editable = s?.opts?.editable;
      if (!(pal.channels || []).length || (s && !editable)) add('palette', `The channels of ${label(n)} cannot be changed here.`, { node: n.id });
      for (const ch of n.channels) {
        if (parts[ch]?.kind !== 'channel') add('palette', `Unknown channel: ${ch}.`, { node: n.id });
        else if (!preset.includes(ch) && !(pal.channels || []).includes(ch)) add('palette', `The ${nameOf(ch)} is not available in this level.`, { node: n.id });
      }
    }
  }

  // ---- fixed parts
  for (const [id, s] of sNodes) {
    if (!s.fixed) continue;
    const n = byId.get(id);
    if (!n) { add('fixed', `${label(s)} was placed by the level and cannot be removed.`, { node: id }); continue; }
    if (n.type !== s.type || (n.port || null) !== (s.port || null)) add('fixed', `${label(s)} was placed by the level and cannot be changed.`, { node: id });
  }
  for (const [id, s] of sEdges) {
    if (!s.fixed) continue;
    const e = edges.find((x) => x.id === id);
    if (!e || edgeStart(e) !== s || !edgeIntact(e, s)) add('fixed', 'A synapse placed by the level cannot be removed or changed.', { edge: id });
  }

  // ---- edges
  const pairs = new Set(), edgeIds = new Set();
  for (const e of edges) {
    if (edgeIds.has(e.id)) add('wiring', `Two synapses share the id ${e.id}.`, { edge: e.id });
    edgeIds.add(e.id);
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) { add('wiring', 'A synapse is connected to a missing part.', { edge: e.id }); continue; }
    // exemptions below apply only to the level's own edge (same id, ends and receptor)
    const st = edgeStart(e);
    // self-connections: populations may (their cells synapse on one another); single cells only if palette.self
    if (e.from === e.to && !(pal.self || parts[a.type]?.kind === 'population'))
      add('wiring', 'A cell cannot synapse onto itself here.', { edge: e.id });
    const key = `${e.from}>${e.to}>${e.receptor}`;
    if (pairs.has(key)) add('wiring', `There is already ${/^([AEIOU]|NMDA)/.test(nameOf(e.receptor)) ? 'an' : 'a'} ${nameOf(e.receptor)} synapse from ${label(a)} to ${label(b)}.`, { edge: e.id });
    pairs.add(key);
    const pa = parts[a.type], pb = parts[b.type], pr = parts[e.receptor];
    if (pb?.params?.special) add('wiring', `Nothing can be wired into ${label(b)}.`, { edge: e.id });
    if (!pr) { add('palette', `Unknown synapse type: ${e.receptor}.`, { edge: e.id }); continue; }
    if (!st && !(pal.receptors || []).includes(e.receptor)) add('palette', `${pr.name} synapses are not available in this level.`, { edge: e.id });
    const s = strengthOf(level, e);
    if (![1, 2, 3].includes(s)) add(s < 0 ? 'spikes' : 'wiring', 'Synapse strength must be 1, 2 or 3.', { edge: e.id });
    if (e.delay != null && !(e.delay > 0)) add('wiring', 'A synaptic delay must be positive.', { edge: e.id });
    // sealed nodes
    if (!st) {
      const sa = sealOf(a.id), sb = sealOf(b.id);
      if (sa === true || sa === 'out') add('fixed', `${label(a)} cannot make new synapses in this level.`, { edge: e.id });
      if (sb === true || sb === 'in') add('fixed', `${label(b)} cannot receive new synapses in this level.`, { edge: e.id });
    }
    // palette options (on the level's own editable edges, only what the player changed)
    const changed = (k, dflt) => !st || (e[k] ?? dflt) !== (st[k] ?? dflt);
    const stp = e.stp || 'none';
    if (stp !== 'none' && changed('stp', 'none')) {
      const ok = pal.stp === true || (Array.isArray(pal.stp) && pal.stp.includes(stp));
      if (!ok) add('palette', 'Short-term plasticity is not available in this level.', { edge: e.id });
    }
    const ruleId = e.rule || 'none';
    if (ruleId !== 'none' && changed('rule', 'none') && !(pal.rules || []).includes(ruleId)) add('palette', `The ${nameOf(ruleId)} rule is not available in this level.`, { edge: e.id });
    if (e.delay != null && e.delay !== 1 && changed('delay', 1) && !(pal.delays || []).includes(e.delay)) add('palette', `A ${e.delay} ms delay is not available in this level.`, { edge: e.id });
    if (e.map != null && changed('map', null) && !(pal.maps || []).includes(e.map)) add('palette', 'That way of connecting units is not available in this level.', { edge: e.id });
    for (const k of Object.keys(e)) {
      if (!EDGE_KEYS.has(k) && !(st && same(e[k], st[k]))) add('palette', `A synapse's ${k} cannot be set here.`, { edge: e.id });
    }
    // rule compatibility
    const rule = e.rule && e.rule !== 'none' ? parts[e.rule] : null;
    if (e.rule && e.rule !== 'none' && rule?.kind !== 'rule') add('palette', `Unknown rule: ${e.rule}.`, { edge: e.id });
    if (rule && rule.params?.on && rule.params.on !== 'any') {
      const sign = pr.sign ?? 0;
      if (rule.params.on === 'exc' && sign <= 0) add('wiring', `The ${rule.name} rule works only on excitatory synapses.`, { edge: e.id });
      if (rule.params.on === 'inh' && sign >= 0) add('wiring', `The ${rule.name} rule works only on inhibitory synapses.`, { edge: e.id });
    }
    // Dale's principle and special nodes
    const tx = senderTransmitter(a);
    if (pa?.params?.special === 'current') {
      if (e.receptor !== 'inject') add('dale', 'An electrode can only inject current.', { edge: e.id });
    } else if (e.receptor === 'inject') {
      add('dale', 'Only an electrode can inject current.', { edge: e.id });
    } else if (e.receptor === 'gap') {
      if (pa?.params?.special) add('dale', 'Gap junctions join two cells; an input line cannot make one.', { edge: e.id });
    } else if (pr.transmitter && tx !== pr.transmitter) {
      const what = { glu: 'glutamate', gaba: 'GABA', ach: 'acetylcholine', da: 'dopamine' }[tx] || tx || 'no transmitter';
      add('dale', `${label(a)} releases ${what}; ${/^([AEIOU]|NMDA)/.test(pr.name) ? 'an' : 'a'} ${pr.name} synapse needs ${({ glu: 'glutamate', gaba: 'GABA', ach: 'acetylcholine' })[pr.transmitter] || pr.transmitter}.`, { edge: e.id });
    }
  }

  // ---- drugs: 'id' (dose 1) or { id, dose }; dose from palette.doses when the level offers doses
  if (build.drugs != null && !Array.isArray(build.drugs)) add('palette', 'The list of drugs is malformed.');
  else {
    const given = new Set();
    for (const d0 of build.drugs || []) {
      const d = typeof d0 === 'string' ? d0 : d0?.id;
      if (!(pal.drugs || []).includes(d)) { add('palette', `${nameOf(d)} is not available in this level.`); continue; }
      if (given.has(d)) add('palette', `${nameOf(d)} is given twice.`);
      given.add(d);
      const dose = typeof d0 === 'string' ? 1 : d0.dose ?? 1;
      const ok = Array.isArray(pal.doses) ? pal.doses.includes(dose) : dose === 1;
      if (!ok) add('palette', `That dose of ${nameOf(d)} is not available in this level.`);
    }
  }

  // ---- limits
  const max = pal.max || {};
  const ch = chargeable(level, build);
  const nc = ch.nodes.length, ne = ch.edges.length;
  if (max.cells != null && nc > max.cells) add('limit', `At most ${max.cells} cells may be added here.`);
  if (max.edges != null && ne > max.edges) add('limit', `At most ${max.edges} synapses may be added here.`);

  // ---- per-level rules
  const structural = errs.some((x) => x.rule === 'wiring' || x.rule === 'palette' || x.rule === 'fixed');
  for (const r of level.rules || []) {
    if (typeof r === 'function') {
      if (structural) continue; // a rule may index parts by type or endpoint; fix the structure first
      let out;
      try { out = r(level, build); } catch { out = { rule: 'wiring', text: 'This circuit has parts this level cannot check.' }; }
      if (out) errs.push(...(Array.isArray(out) ? out : [out]));
      continue;
    }
    if (r === 'inputs-excite') {
      for (const e of edges) {
        const a = byId.get(e.from);
        if (a && parts[a.type]?.params?.special === 'input' && (parts[e.receptor]?.sign ?? 0) < 0)
          add('inputs-excite', 'Long-range inputs are excitatory. To inhibit, excite a local interneuron.', { edge: e.id });
      }
    } else if (r === 'weights') {
      // new synapses start at the level's strength; the level's own synapses keep theirs
      for (const e of edges) {
        const st = edgeStart(e);
        const want = st ? strengthOf(level, st) : pal.strength ?? 1;
        if (strengthOf(level, e) !== want)
          add('weights', `No one sets the weights: every new synapse starts at strength ${want}. Choose a rule instead.`, { edge: e.id });
      }
    }
  }
  return errs;
}

export default validate;
