// runLevel(level, build): validate, run every test, score. See docs/INTERFACES.md §6.
//
// out = { errors: [{ rule, text }],              // from validate(); if any, tests are not run
//         tests: [{ name, pass, readouts, fail, result, ms }],
//         pass: boolean,
//         score: { cells, edges, energy } }     // player-placed parts only; energy = their spikes
//                                               // (rate engine: their integrated rate, Hz*s)
// runTest(level, test, build) -> one entry of out.tests (for re-running a single test).
//
// A test's check(result, ctx) gets ctx = { m, ports, build, level, test }, where m is
// { ...measure, ...measureRate } and ports maps port name -> node id. A check may
// return pass without readouts/fail; missing fields are filled in. A check that
// throws fails the test with fail.id 'error'.
// test.seed (default 1) seeds the simulation; test.opts is passed to simulate().

import { simulate } from '../engine/index.js';
import * as measure from '../engine/measure.js';
import * as measureRate from '../engine/measure-rate.js';
import { validate, chargeable } from './validate.js';

export const m = { ...measure, ...measureRate };

export function portsOf(build) {
  const ports = {};
  for (const n of build.nodes || []) if (n.port) ports[n.port] = n.id;
  return ports;
}

function playerEnergy(result, ids) {
  let e = 0;
  for (const id of ids) {
    const n = result.nodes?.[id];
    if (!n) continue;
    if (result.engine !== 'rate' && n.spikes) e += n.spikes.length;
    else if (n.rate && result.tDays) {
      // slow clock: a run covers days, so count mean rate x days rather than every spike
      const t = result.tDays;
      for (let k = 1; k < n.rate.length; k++) e += n.rate[k] * (t[k] - t[k - 1]);
    } else if (n.rate && result.t) {
      const t = result.t;
      for (let k = 1; k < n.rate.length; k++) e += n.rate[k] * (t[k] - t[k - 1]) / 1000;
    }
  }
  return e;
}

export function runTest(level, test, build) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const ports = portsOf(build);
  let result = null, verdict;
  try {
    result = simulate(build, test.stimulus, { engine: level.engine || 'spiking', seed: test.seed ?? 1, ...(test.opts || {}) });
    verdict = test.check(result, { m, ports, build, level, test }) || {};
  } catch (err) {
    verdict = { pass: false, fail: { id: 'error', text: `The simulation failed: ${err.message}` } };
    if (typeof console !== 'undefined') console.error(err);
  }
  const pass = !!verdict.pass;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    name: test.name,
    pass,
    readouts: verdict.readouts || [],
    fail: pass ? null : verdict.fail || { id: 'fail', text: 'The test did not pass.' },
    result,
    ms: Math.round(t1 - t0),
  };
}

export function runLevel(level, build) {
  const errors = validate(level, build);
  // Scored parts: the chargeable ones, as the limits count them (validate.js chargeable()):
  // every part except the level's own fixed parts, so editable pre-placed parts count too.
  const { nodes: pNodes, edges: pEdges } = chargeable(level, build);
  const score = { cells: pNodes.length, edges: pEdges.length, energy: 0 };
  // On levels that offer channels, every channel fitted to any cell counts (fewer is better).
  if (level.palette?.channels?.length) score.channels = (build.nodes || []).reduce((k, n) => k + (n.channels?.length || 0), 0);
  if (errors.length) return { errors, tests: [], pass: false, score };
  const ids = pNodes.map((n) => n.id);
  const tests = (level.tests || []).map((t) => runTest(level, t, build));
  for (const t of tests) if (t.result) score.energy += playerEnergy(t.result, ids);
  score.energy = Math.round(score.energy);
  return { errors, tests, pass: tests.length > 0 && tests.every((t) => t.pass), score };
}

export default runLevel;
