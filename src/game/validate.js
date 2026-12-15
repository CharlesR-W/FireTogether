// validate(level, build) -> [{ rule, text, node?, edge? }]  (empty when the build is legal)
// House rules and palette limits. See docs/INTERFACES.md §6.
//
// Rule ids (the interface names them in its house-rules panel):
//   'wiring'        structural sanity: edges between existing nodes, no self-synapse,
//                   one synapse per pair and receptor (self-synapses: populations always, cells if palette.self), nothing wired into an input or electrode,
//                   strength 1-3, delays > 0
//   'palette'       only parts in level.palette (cells, receptors, channels, stp, rules, delays, drugs)
//   'limit'         level.palette.max.cells / .edges, counting player-placed parts only
//   'fixed'         level-placed nodes (start nodes with fixed: true) and start edges with fixed: true
//                   are present and unchanged; nodes with sealed: true take no new synapses
//                   (sealed: 'in' | 'out' | true seals incoming, outgoing, or both)
//   'dale'          a synapse's receptor must match its sender's transmitter (Dale's principle);
//                   electrodes connect only with 'inject'; gap junctions only between real cells
//   'spikes'        (always on) a cell cannot be given a negative strength or weight
//   per-level, listed in level.rules:
//   'inputs-excite' input lines may only make excitatory synapses (long wires excite)
//   'weights'       every player synapse has the level's fixed strength (level.palette.strength,
//                   default 1): no one sets the weights; plasticity rules do
//   a function      (level, build) => error | error[] | null, for a one-off rule
//
// Rate-engine levels (populations) pass through the same checks; anything the
// registry does not know about is reported under 'palette'.

import { parts } from '../engine/parts/index.js';

const startIds = (level) => new Set((level.start?.nodes || []).map((n) => n.id));
const startEdgeIds = (level) => new Set((level.start?.edges || []).map((e) => e.id));

export function playerNodes(level, build) {
  const s = startIds(level);
  return (build.nodes || []).filter((n) => !s.has(n.id) && !n.fixed);
}
export function playerEdges(level, build) {
  const s = startEdgeIds(level);
  return (build.edges || []).filter((e) => !s.has(e.id));
}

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
  const nodes = build.nodes || [], edges = build.edges || [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const sNodes = new Map((level.start?.nodes || []).map((n) => [n.id, n]));
  const sEdges = new Map((level.start?.edges || []).map((e) => [e.id, e]));
  const label = (n) => n.label || n.port || nameOf(n.type);

  // ---- nodes
  const seen = new Set();
  for (const n of nodes) {
    if (seen.has(n.id)) add('wiring', `Two parts share the id ${n.id}.`, { node: n.id });
    seen.add(n.id);
    const p = parts[n.type];
    if (!p) { add('palette', `Unknown part: ${n.type}.`, { node: n.id }); continue; }
    const placed = sNodes.has(n.id);
    if (!placed && !(pal.cells || []).includes(n.type)) add('palette', `${p.name} is not available in this level.`, { node: n.id });
    const preset = p.params?.channels || [];
    if (n.channels && !sameList(n.channels, preset)) {
      const editable = n.opts?.editable || sNodes.get(n.id)?.opts?.editable;
      if (!(pal.channels || []).length || (placed && !editable)) add('palette', `The channels of ${label(n)} cannot be changed here.`, { node: n.id });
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
    if (!e || e.from !== s.from || e.to !== s.to || e.receptor !== s.receptor || (e.strength ?? 1) !== (s.strength ?? 1)
      || (e.stp || 'none') !== (s.stp || 'none') || (e.rule || 'none') !== (s.rule || 'none'))
      add('fixed', 'A synapse placed by the level cannot be removed or changed.', { edge: id });
  }

  // ---- edges
  const pairs = new Set();
  for (const e of edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) { add('wiring', 'A synapse is connected to a missing part.', { edge: e.id }); continue; }
    const fromStart = sEdges.has(e.id);
    // self-connections: populations may (their cells synapse on one another); single cells only if palette.self
    if (e.from === e.to && !(pal.self || parts[a.type]?.kind === 'population'))
      add('wiring', 'A cell cannot synapse onto itself here.', { edge: e.id });
    const key = `${e.from}>${e.to}>${e.receptor}`;
    if (pairs.has(key)) add('wiring', `There is already ${/^([AEIOU]|NMDA)/.test(nameOf(e.receptor)) ? 'an' : 'a'} ${nameOf(e.receptor)} synapse from ${label(a)} to ${label(b)}.`, { edge: e.id });
    pairs.add(key);
    const pa = parts[a.type], pb = parts[b.type], pr = parts[e.receptor];
    if (pb?.params?.special) add('wiring', `Nothing can be wired into ${label(b)}.`, { edge: e.id });
    if (!pr) { add('palette', `Unknown synapse type: ${e.receptor}.`, { edge: e.id }); continue; }
    if (!fromStart && !(pal.receptors || []).includes(e.receptor)) add('palette', `${pr.name} synapses are not available in this level.`, { edge: e.id });
    const s = e.strength ?? 1;
    if (![1, 2, 3].includes(s)) add(s < 0 ? 'spikes' : 'wiring', 'Synapse strength must be 1, 2 or 3.', { edge: e.id });
    if (e.delay != null && !(e.delay > 0)) add('wiring', 'A synaptic delay must be positive.', { edge: e.id });
    // sealed nodes
    if (!fromStart) {
      const sa = a.sealed ?? sNodes.get(a.id)?.sealed, sb = b.sealed ?? sNodes.get(b.id)?.sealed;
      if (sa === true || sa === 'out') add('fixed', `${label(a)} cannot make new synapses in this level.`, { edge: e.id });
      if (sb === true || sb === 'in') add('fixed', `${label(b)} cannot receive new synapses in this level.`, { edge: e.id });
    }
    // palette options
    if (!fromStart) {
      const stp = e.stp || 'none';
      if (stp !== 'none') {
        const ok = pal.stp === true || (Array.isArray(pal.stp) && pal.stp.includes(stp));
        if (!ok) add('palette', 'Short-term plasticity is not available in this level.', { edge: e.id });
      }
      const rule = e.rule || 'none';
      if (rule !== 'none' && !(pal.rules || []).includes(rule)) add('palette', `The ${nameOf(rule)} rule is not available in this level.`, { edge: e.id });
      if (e.delay != null && e.delay !== 1 && !(pal.delays || []).includes(e.delay)) add('palette', `A ${e.delay} ms delay is not available in this level.`, { edge: e.id });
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

  // ---- drugs
  for (const d0 of build.drugs || []) {
    const d = typeof d0 === 'string' ? d0 : d0?.id;
    if (!(pal.drugs || []).includes(d)) add('palette', `${nameOf(d)} is not available in this level.`);
  }

  // ---- limits
  const max = pal.max || {};
  const nc = playerNodes(level, build).length, ne = playerEdges(level, build).length;
  if (max.cells != null && nc > max.cells) add('limit', `At most ${max.cells} cells may be added here.`);
  if (max.edges != null && ne > max.edges) add('limit', `At most ${max.edges} synapses may be added here.`);

  // ---- per-level rules
  for (const r of level.rules || []) {
    if (typeof r === 'function') {
      const out = r(level, build);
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
      const want = pal.strength ?? 1;
      for (const e of playerEdges(level, build)) if ((e.strength ?? 1) !== want)
        add('weights', `No one sets the weights: every new synapse starts at strength ${want}. Choose a rule instead.`, { edge: e.id });
    }
  }
  return errs;
}

export default validate;
