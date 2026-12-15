// What each test asks for, drawn against the signals. Presentation only: the
// checks in src/levels/ decide pass and fail; this file says what they measure
// so the scope can mark it and the brief can list it.
//
//   describeTargets(level, index, build, output?) -> { rows, marks, focus, show? }
//     rows:  [{ label, target, value, ok, detail, short?, shortValue?, colour? }]  from the test's own readouts after a
//            run (target only where one is authored); before a run, the authored rows
//            with no value. `colour` keys a row to its trace (a learning synapse's weight).
//     marks: [{ nodeId, unit, from, to, kind, label, low, high, status, value, at, crit, name, rows }]
//            kind:   'reply' | 'silent' | 'window' | 'bound' | 'stimulus'
//            status: 'planned' | 'met' | 'miss' | 'extra' | 'context'
//            nodeId null means the mark spans every lane (a drug, a measured stretch).
//            `value` / `at` (optional) carry a measured scalar and where it happened.
//            `crit` (optional) is what the check really asks of this stretch, in a few
//            words ("≥2 spikes", "Mean ≤5 Hz"); `name` names a window on the scope;
//            `rows` lists the labels of the result rows this mark belongs to.
//     focus: { nodeId, from, to } when the cause of a failure is localised, else null.
//     show:  extra node ids worth a lane for this check (3-4: the player's inhibitory cells).
//   `output` is one entry of runLevel(...).tests: { pass, readouts, result }.
//
// Times are simulator ms; slow-clock levels (stimulus.days) are converted from days.
// Each hand-authored entry mirrors one check; test/targets.test.js runs the reference
// and wrong builds through the real checks to keep the two in step.

import { count, spikesOf } from '../engine/measure.js';
import { unitHz, hz, peakHz } from '../engine/measure-rate.js';
import { weightColours } from './plotkit.js';

const DAY = 86400e3;

export function portsOf(build) {
  const ports = {};
  for (const n of build?.nodes || []) if (n.port) ports[n.port] = n.id;
  return ports;
}

/** Marks for the planned stimulus: input spikes, input spans and drug schedules. */
export function stimulusMarks(stimulus, ports) {
  const st = stimulus || {};
  const unit = st.days ? DAY : 1;
  const dur = st.days ? st.days * DAY : (st.duration ?? 0);
  const marks = [];
  for (const [key, spec] of Object.entries(st.inputs || {})) {
    const nodeId = ports[key] ?? key;
    if (!spec) continue;
    if (spec.kind === 'spikes') {
      for (const t of (spec.times || []).slice(0, 400)) if (t >= 0 && t < dur) marks.push({ nodeId, from: t, to: t, kind: 'stimulus', status: 'planned', label: 'input spike' });
    } else if (spec.kind === 'rate' && spec.points?.length) {
      const on = spec.points.filter(([, v]) => v > 0);
      if (on.length) marks.push({ nodeId, from: on[0][0], to: Math.min(dur, spec.points[spec.points.length - 1][0]), kind: 'stimulus', status: 'planned', label: 'input on' });
    } else if (spec.kind === 'steps') {
      for (const [a, b] of spec.steps || []) marks.push({ nodeId, from: a, to: Math.min(dur, b), kind: 'stimulus', status: 'planned', label: 'current on' });
    } else {
      const from = Math.max(0, spec.start ?? 0), to = Math.min(dur, spec.end ?? dur);
      if (to > from && !(spec.kind === 'const' && !spec.hz && !spec.mask?.some((x) => x > 0)))
        marks.push({ nodeId, from, to, kind: 'stimulus', status: 'planned', label: spec.kind === 'current' || spec.kind === 'ramp' ? 'current on' : 'input on' });
    }
  }
  for (const [drug, spans] of Object.entries(st.drugs || {})) {
    for (const [a, b] of spans || []) marks.push({ nodeId: null, from: a * unit, to: Math.min(dur, b * unit), kind: 'stimulus', status: 'planned', label: drug });
  }
  return marks;
}

// ---- hand-authored targets, one entry per level --------------------------------

const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x);
const verdict = (output, met) => (output?.result ? (met ? 'met' : 'miss') : 'planned');

const REG = {
  // 1-1 Threshold: one reply in each 10 ms after an input spike, and as many spikes as inputs.
  '1-1': {
    rows: (test) => [
      { label: 'spikes out', target: `${test.stimulus.inputs.in.times.length} of ${test.stimulus.inputs.in.times.length}`, detail: 'One spike within 10 ms of each input spike, and no others.' },
    ],
    marks(test, { ports, output }) {
      const times = test.stimulus.inputs.in.times, cell = ports.cell ?? 'cell', r = output?.result;
      const dur = test.stimulus.duration;
      const marks = [{ nodeId: cell, from: 0, to: dur, kind: 'bound', low: -50, status: 'context', label: 'threshold, about −50 mV' }];
      const used = new Set();
      for (const t of times) {
        const got = r ? spikesOf(r, cell, t, t + 10) : [];
        if (got.length) used.add(got[0]);
        marks.push({ nodeId: cell, from: t, to: t + 10, kind: 'reply', label: 'reply window · 10 ms', crit: 'Spike within 10 ms', rows: ['spikes out'], status: verdict(output, got.length > 0) });
      }
      if (r) for (const t of spikesOf(r, cell)) if (!used.has(t)) marks.push({ nodeId: cell, from: t, to: t, kind: 'reply', label: 'extra spike', rows: ['spikes out'], status: 'extra' });
      return marks;
    },
  },

  // 3-4 Keep time: volleys of the three pyramidal cells from 200 to 1000 ms.
  '3-4': {
    rows: () => [
      { label: 'volleys per second', short: 'Volleys/s', target: '30–80', detail: 'Pyramidal spikes less than 8 ms apart count as one volley. Counted from 200 to 1000 ms.' },
      { label: 'beat', short: 'Beat', target: 'steady', detail: 'The gaps between volleys may vary by at most 42% of their average (coefficient of variation 0.42 or less).' },
      { label: 'busiest moment', short: 'Peak mean rate', brief: (v) => String(v).replace(/ per cell$/, ''), target: '75 Hz or less', detail: 'The highest mean rate of all excitatory cells together in any 200 ms stretch of the run. The cells must also not run away.' },
      { label: 'inhibitory spikes just after a pyramidal spike', short: 'Pyramidal first', target: '70% or more', detail: 'Share of your inhibitory cells\' spikes that come at most 8 ms after a pyramidal spike. Not checked if they never fire.' },
    ],
    missing: { 'inhibitory spikes just after a pyramidal spike': '—' },
    marks: () => [{ nodeId: null, from: 200, to: 1000, kind: 'window', status: 'context', label: 'measured 200–1000 ms', crit: 'Measured 200–1000 ms', rows: ['volleys per second', 'beat'] }],
    show: (build) => (build?.nodes || []).filter((n) => !n.fixed && INHIBITORY.has(n.type)).map((n) => n.id),
  },

  // 4-1 Ring a bell: alarm spikes after each cue; "fires" means 2 or more.
  '4-1': {
    rows: (test, index) => {
      const w = WANT41[index] || {};
      const t = (k) => (w[k] ? 'fires (2 or more spikes)' : 'stays quiet (1 spike or none)');
      return [
        { label: 'tone alone', target: t('tone'), detail: 'Alarm cell spikes from 150 to 270 ms, after training.' },
        { label: 'light alone', target: t('light'), detail: 'Alarm cell spikes from 550 to 670 ms, after training.' },
      ];
    },
    marks(test, { ports, output, index }) {
      const w = WANT41[index] || {}, alarm = ports.alarm ?? 'alarm', r = output?.result;
      return [['tone', 150, 270], ['light', 550, 670]].map(([k, a, b]) => {
        const n = r ? count(r, alarm, a, b) : 0;
        const crit = w[k] ? '≥2 spikes' : '≤1 spike';
        return { nodeId: alarm, from: a, to: b, kind: w[k] ? 'reply' : 'silent', label: `${k}: ${w[k] ? 'fire, 2 or more spikes' : 'stay quiet, 1 spike or none'}`, crit, name: cap(k), rows: [`${k} alone`], status: verdict(output, (n >= 2) === !!w[k]), value: r ? n : undefined };
      });
    },
  },

  // 5-3 Pick one: thalamic units with mean rate above 5 Hz in [500, 800) are released.
  '5-3': {
    rows: (test) => {
      const want = argmax(test.stimulus.inputs.ctx.mask);
      return [
        { label: 'released', target: want < 0 ? 'none' : `${want + 1} only`, detail: 'A channel counts as released when its thalamus unit averages above 5 Hz from 500 to 800 ms.' },
        { label: 'thalamus', target: want < 0 ? 'all 5 Hz or less' : `only channel ${want + 1} above 5 Hz` },
      ];
    },
    marks(test, { ports, output }) {
      const want = argmax(test.stimulus.inputs.ctx.mask), thal = ports.thal ?? 'thal', r = output?.result;
      const rates = r ? unitHz(r, thal, 500, 800) : [];
      return [0, 1, 2].map((u) => ({
        nodeId: thal, unit: u, from: 500, to: 800, kind: u === want ? 'reply' : 'silent',
        label: u === want ? 'released: mean above 5 Hz' : 'held: mean 5 Hz or less', crit: u === want ? 'Mean >5 Hz' : 'Mean ≤5 Hz', rows: ['released', 'thalamus'], ...(u === want ? { low: 5 } : { high: 5 }),
        status: verdict(output, (rates[u] > 5) === (u === want)), value: r ? rates[u] : undefined,
      }));
    },
  },

  // 6-3 A storm: the focus peaks below 75 Hz; nearby cortex averages 8 Hz or more.
  '6-3': {
    rows: (test, index) => (index === 0
      ? [{ label: 'the focus, at its worst', target: 'below 75 Hz', detail: 'Highest rate of the focus over the whole run, 0 to 3000 ms.' }]
      : [{ label: 'cortex nearby', target: '8 Hz or more', detail: 'Mean rate of the nearby cortex from 700 to 1200 ms.' }]),
    marks(test, { ports, output, index }) {
      const r = output?.result;
      if (index === 0) {
        const id = ports.ctxA ?? 'ctxA', p = r ? peakAt(r, id, 0, 3000) : null;
        return [{ nodeId: id, from: 0, to: 3000, kind: 'bound', high: 75, label: 'peak below 75 Hz', crit: 'Peak <75 Hz', rows: ['the focus, at its worst'], status: verdict(output, p && p.value < 75), value: p?.value, at: p?.at }];
      }
      const id = ports.ctxB ?? 'ctxB', v = r ? hz(r, id, 700, 1200) : undefined;
      return [{ nodeId: id, from: 700, to: 1200, kind: 'window', low: 8, label: 'mean 8 Hz or more', crit: 'Mean ≥8 Hz', rows: ['cortex nearby'], status: verdict(output, v >= 8), value: v }];
    },
  },

  // 6-4 The dose that stops working: VTA means over day windows, compared with the days before.
  // Short names (brief rows and scope windows) follow what each comparison tests.
  '6-4': {
    rows: (test, index) => (index === 0 ? [
      { label: 'dopamine cells, before the drug', short: 'Baseline', target: 'above 1 Hz', detail: 'Mean over days 0 to 2, before the drug.' },
      { label: 'the first days on it', short: 'Early rise', target: 'over 1.8 × before', detail: 'Mean over days 2 to 2.6, the first days on the drug.' },
      { label: 'after a fortnight on it', short: 'Tolerance', target: 'under halfway back up', detail: 'Mean over days 14 to 16, still on the drug. It must be below the midpoint of before and the first days.' },
      { label: 'the day after stopping', short: 'Withdrawal', target: 'under 0.7 × before', detail: 'Mean over days 16 to 17, the day after the drug stops.' },
      { label: 'a fortnight after that', short: 'Recovery', target: 'within 30% of before', detail: 'Mean over days 26 to 30.' },
      { label: 'the brake cells, before the drug', short: 'Brake: baseline', detail: 'Mean of your brake cells over days 0 to 2. Shown for comparison, not judged.' },
      { label: 'the brake, first days on it', short: 'Brake: early', detail: 'Mean of your brake cells over days 2 to 2.6. Shown for comparison, not judged.' },
      { label: 'the brake, after a fortnight', short: 'Brake: tolerance', detail: 'Mean of your brake cells over days 14 to 16. Shown for comparison, not judged.' },
      { label: 'the brake, the day after stopping', short: 'Brake: withdrawal', detail: 'Mean of your brake cells over days 16 to 17. Shown for comparison, not judged.' },
    ] : [
      { label: 'before any drug', short: 'Baseline', detail: 'Mean over days 0 to 2.' },
      { label: 'the day before the blocker', short: 'Day before', detail: index === 1 ? 'Mean over day 7 to 8.' : 'Mean over day 3 to 4.' },
      { label: 'on the blocker', short: 'On the blocker', target: index === 1 ? 'under 0.7 × before any drug' : 'about the same as the day before', detail: index === 1 ? 'Mean over day 8 to 9.' : 'Mean over day 4 to 5, against day 3 to 4. The gap may be at most a fifth of the first two days\' mean, plus 0.1 Hz.' },
    ]),
    marks(test, { ports, output, index }) {
      const vta = ports.vta ?? 'vta';
      const rows = REG['6-4'].rows(test, index);
      const spans = index === 0 ? [[0, 2], [2, 2.6], [14, 16], [16, 17], [26, 30]] : index === 1 ? [[0, 2], [7, 8], [8, 9]] : [[0, 2], [3, 4], [4, 5]];
      const ro = output?.readouts || [];
      return spans.map(([a, b], k) => {
        const judged = index === 0 || k === 2;          // the other blocker windows are context
        const ok = ro.find((x) => x.label === rows[k].label)?.ok;
        return { nodeId: vta, from: a * DAY, to: b * DAY, kind: 'window', label: `${rows[k].short}: ${rows[k].label}`, name: rows[k].short, crit: judged ? rows[k].target : undefined, rows: [rows[k].label],
          status: !judged ? 'context' : output?.result ? (ok ? 'met' : 'miss') : 'planned' };
      });
    },
  },
};

// Mirrors check41 wants in src/levels/ch4.js, by test index.
const WANT41 = [{ tone: true, light: false }, { tone: false, light: true }, { tone: false, light: false }];
// Mirrors INHIBITORY in src/levels/ch3.js.
const INHIBITORY = new Set(['pv', 'som', 'vip', 'cin']);

function argmax(a) {
  let best = -1, v = 0;
  (a || []).forEach((x, i) => { if (x > v) { v = x; best = i; } });
  return best;
}

function peakAt(r, id, t0, t1) {
  const x = r.nodes?.[id]?.rate, t = r.t;
  if (!x || !t) return null;
  let best = -Infinity, at = t0;
  for (let k = 0; k < t.length; k++) if (t[k] >= t0 && t[k] < t1 && x[k] > best) { best = x[k]; at = t[k]; }
  return { value: Number.isFinite(best) ? best : peakHz(r, id, t0, t1), at };
}

// A row about one learning synapse ("tone synapse") carries the colour of its weight
// trace on the scope: the synapse from the cell of that name.
function keyWeightRows(rows, build) {
  const cols = weightColours(build);
  if (!cols.size) return;
  const name = (id) => { const n = build.nodes.find((z) => z.id === id); return String(n?.label || n?.port || id).toLowerCase(); };
  for (const r of rows) {
    const m = /^(.+?) synapses?$/i.exec(String(r.label));
    if (!m) continue;
    const ed = build.edges.find((e) => cols.has(e.id) && name(e.from) === m[1].toLowerCase());
    if (ed) r.colour = cols.get(ed.id);
  }
}

// optional display forms for the brief's one-line rows: a shorter name and a
// shorter value (the full ones show when the row is opened)
function display(a, value) {
  const o = {};
  if (a?.short) o.short = a.short;
  if (a?.brief && value != null) o.shortValue = a.brief(value);
  return o;
}

// ---- public ----------------------------------------------------------------------

export function describeTargets(level, index, build, output) {
  const test = level?.tests?.[index];
  if (!test) return { rows: [], marks: [], focus: null };
  const ports = portsOf(build);
  const reg = REG[level.id];
  const ctx = { ports, output, index, build };
  const authored = reg?.rows ? reg.rows(test, index) : [];
  const byLabel = new Map(authored.map((r) => [r.label, r]));

  let rows;
  if (output?.readouts) {
    rows = output.readouts.map((ro) => {
      const a = byLabel.get(ro.label);
      return { label: ro.label, value: ro.value, ...('ok' in ro ? { ok: ro.ok } : {}), ...(a?.target ? { target: a.target } : {}), ...(a?.detail ? { detail: a.detail } : {}), ...display(a, ro.value) };
    });
    for (const [label, value] of Object.entries(reg?.missing || {})) {
      if (!rows.some((r) => r.label === label)) {
        const a = byLabel.get(label);
        rows.push({ label, value, target: a?.target, detail: 'Your inhibitory cells never fired, so this is not checked.', ...display(a) });
      }
    }
  } else {
    rows = authored.map((a) => ({ label: a.label, ...(a.target ? { target: a.target } : {}), ...(a.detail ? { detail: a.detail } : {}), ...display(a) }));
  }

  keyWeightRows(rows, build);

  const marks = stimulusMarks(test.stimulus, ports);
  if (reg?.marks) marks.push(...reg.marks(test, ctx));

  let focus = null;
  if (output?.result && !output.pass) {
    const bad = marks.find((m) => (m.status === 'miss' || m.status === 'extra') && m.nodeId != null);
    if (bad) focus = { nodeId: bad.nodeId, from: bad.from, to: bad.to };
  }
  const out = { rows, marks, focus };
  if (reg?.show) out.show = reg.show(build);
  return out;
}
