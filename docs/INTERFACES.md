# Interfaces

The contracts between the engines, the levels, and the interface. If you need
to change one, change this file in the same edit and say so in your report.
Additive changes (new optional fields, new parts, new measures) are fine;
never change the meaning or default of something that exists, because other
people's levels are tuned against it.

## 1. Files and ownership

```
index.html                 the game page
styles/                    css
src/engine/parts/*.js      part definitions (data + display text), merged by parts/index.js
src/engine/spiking.js      spiking simulator (chapters 1-4)
src/engine/rate.js         population-rate simulator (chapters 5-6)
src/engine/measure.js      pure functions over results (rates, frequency, bursts...)
src/engine/measure-rate.js pure functions over rate-engine results (merged into `m` by run.js)
src/engine/rng.js          seeded random numbers
src/engine/index.js        simulate(build, stimulus, opts): dispatches on opts.engine
src/game/validate.js       house rules and palette limits: validate(level, build)
src/game/run.js            runLevel(level, build)
src/game/save.js           localStorage save
src/game/cards.js          notebook -> Anki TSV
src/levels/chN.js          one file per chapter: { chapter, levels }
src/ui/*.js                interface; the level screen (level.js) is three regions:
                             the brief with one rail slot (palette.js, sidebar.js,
                             inspector.js), the bench (canvas.js, benchgeo.js) and
                             the instrument (scope.js, lanes.js, plotkit.js,
                             targets.js), on one playback clock (playback.js)
test/*.test.js             node --test
scripts/                   shot.mjs (screenshot), enumerate.mjs, ui checks
```

Engine and game code must run in both the browser and Node: no DOM, no Node
built-ins, no dependencies. Everything is deterministic.

## 2. Parts registry

`parts[id]` (from `src/engine/parts/index.js`) is the single source for a
part's parameters and its player-facing text. Common fields:

```js
{
  kind: 'cell' | 'channel' | 'receptor' | 'rule' | 'population' | 'modulator' | 'drug',
  name: 'PV basket cell',            // palette label
  blurb: 'inhibits, fast-spiking',   // one line, <= 40 chars
  card: 'Two or three sentences for the inspector.',
  where: 'cortex, hippocampus',      // optional: where it is found
  tau: 8,                            // optional: characteristic time in ms, for the timescale ruler
  tauLabel: '8 ms',                  // optional display string for it
  tauSlow: 3 * 86400e3,              // optional: a second, slow time in ms (e.g. days-scale adaptation);
  tauSlowLabel: '~3 days',           //   the ruler draws a second, dashed tick "<name> adapts". Without it,
                                     //   params.tauSlow (days) is used when params.adapt > 0
  sign: +1 | -1 | 0,                 // cells/populations: transmitter sign (Dale). receptors: effect sign
  transmitter: 'glu' | 'gaba' | 'ach' | 'da' | 'ne' | '5ht' | ...,  // cells, populations, receptors
  params: { ... }                    // engine-specific numbers
}
```

Populations (`kind: 'population'`) and drugs (`kind: 'drug'`, `params: {
class, targets, potency }`) document their params at the top of
`parts/populations.js` and `parts/drugs.js`.

Cells are presets: base membrane parameters plus a list of channels
(`params.channels: ['kca']`). A level can allow the player to edit a cell's
channel list (chapter 1). A receptor can be used on an edge only if its
`transmitter` equals the sending cell's `transmitter` (Dale's principle).

## 3. Build

What the player makes; plain JSON, also the save format.

```js
build = {
  nodes: [
    { id: 'n3', type: 'pyr', x: 420, y: 180,
      channels: ['kca'],          // optional override of the preset's channels
      opts: {},                   // optional, part-specific (e.g. { homeo: true })
      fixed: true, port: 'out',   // level-placed nodes: cannot be deleted; tests address them by port
      sealed: 'out',              // optional on level-placed nodes: true | 'in' | 'out' - takes no new
                                  // synapses (both / incoming / outgoing)
      label: 'motor L' }          // optional canvas label
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n3', receptor: 'ampa', strength: 2,   // 1 | 2 | 3
      stp: 'none' | 'dep' | 'fac',   // short-term plasticity, default 'none'
      rule: 'none' | 'hebb' | ...,   // long-term plasticity rule id, default 'none'
      delay: 1,                      // ms, default 1
      fixed: true }                  // optional on level-placed edges: cannot be removed or changed
  ],
  drugs: ['ssri'],                // chapter 6: systemic drugs in force
}
```

Special node types (kind `cell` in the registry so the canvas can draw them):
- `input`: a source with no dynamics; the test's stimulus defines its output.
  Has `transmitter: 'glu'` unless the level overrides the node with `opts.transmitter`.
- `current`: an electrode injecting current into the node it is wired to (edge
  `receptor: 'inject'`). Used in chapter 1.

Spiking node `opts` (all optional): `bias` (constant current, rheobase units), `noise`
(0..1), `homeo: true` and `targetHz` (homeostatic scaling), `editable` (player may edit
channels), `transmitter` (input nodes), `tauM` (membrane time constant override, ms).
See the spiking.js header.

Coordinates are canvas pixels in a 760 × 360 logical space.

Rate engine (chapters 5-6) extras, all optional (full list in the header of
`src/engine/rate.js`):
- `node.opts`: `units` (n parallel channels or pattern elements), `loss`
  (0..1 of the population lost), `express` (extra modulatory receptors),
  `base` (tonic Hz override); for `input` nodes `ref`, `norm`, `transmitter`.
- edge fields: `map` (`'topo' | 'all' | 'random'`, how units connect; default
  topo between equal unit counts, else all), `p` (random map density), `w0`,
  `eta` (multiplier on the rule's rate), `adapt`.
- `build.drugs` entries are drug part ids (dose 1) or `{ id, dose }`, each drug at most once.
  A level may set `palette.doses`, a short ascending list of multipliers containing 1
  (e.g. `[0.3, 1, 3]`); the dose must then be one of them. Without it, dose is absent or 1.
- Player synapses carry only `id, from, to, receptor, strength, stp, rule, delay, map, label`
  (`map` only from `palette.maps`); `w0`, `eta`, `adapt`, `p` only as the level's own start
  edge sets them. A missing `strength` means 1 in the spiking engine and 2 in the rate engine.

## 4. Engine

```js
import { simulate } from './src/engine/index.js';
const result = simulate(build, stimulus, { engine: 'spiking' | 'rate', seed: 1 });
```

```js
stimulus = {
  duration: 500,                       // ms
  inputs: {                            // by port name of an input/current node
    A: { kind: 'spikes', times: [10, 20, 30] },
    B: { kind: 'poisson', hz: 40, start: 0, end: 500 },      // seeded
    C: { kind: 'regular', hz: 100, start: 50, end: 250 },
    I: { kind: 'current', amp: 1.5, start: 100, end: 400 },  // for 'current' nodes; amp in rheobase units
    R: { kind: 'rate', points: [[0, 0], [100, 20], [400, 20]] }, // rate engine: piecewise-linear Hz
    // spiking engine also (see its header):
    D: { kind: 'drive', hz: 800 },                    // independent Poisson train per outgoing edge
    E: { kind: 'bursts', every: 100, n: 3, hz: 200 }, // n spikes at hz, every `every` ms
    S: { kind: 'steps', steps: [[0, 100, 1.2], [200, 300, -1]] },  // currents, rheobase units
    Q: { kind: 'ramp', start: 0, end: 1000, from: 0, to: 3 },
    M: [spec, spec],                                  // an array adds its specs
    // spike kinds addressed to a real cell (by port or id) force it to spike then;
    // current kinds addressed to a real cell inject directly
  },
  noise: 0,                            // optional seeded background noise, 0..1
  train: { ... },                      // optional, engine-specific (plasticity phases); see spiking.js header
  learn: true                          // optional (spiking): plasticity during the test phase. Default:
                                       // true without train, false with train
}

result = {
  engine, dt, duration,
  t: Float32Array,                     // sample times for traces (ms)
  nodes: { [id]: {
      spikes: number[],                // spiking engine: spike times (ms)
      v: Float32Array,                 // spiking: membrane potential (mV) sampled on t
      rate: Float32Array } },          // rate engine: Hz on t (spiking engine may also fill a smoothed rate)
  edges: { [id]: { w: Float32Array, wt: Float32Array } },  // plastic edges: weight over time (wt = its sample times)
                                       // spiking: every edge also has w0 (start) and wEnd (end weight)
  mods: { [name]: Float32Array },      // broadcast modulator levels on t
  flags: { runaway: boolean, ... },    // engine-detected pathologies; spiking also: runawayAt,
                                       // silent, saturated, maxExcHz (see its header)
  energy: number                       // total spikes (spiking) or integrated rate (rate engine)
}
```

Rate engine extras (header of `src/engine/rate.js`): input kinds `'const'`
and `'pattern'`, and `on: [unit]` / `mask: [factor per unit]` on any input;
stimulus `settle` (ms run before t = 0, default 1500), `init`, `drugs`
(schedules, overriding `build.drugs`), `learn` (plasticity windows), `train`,
and `days` / `step` for the slow clock (multi-day protocols; times then in ms
of simulated days, `result.tDays` in days). Result extras: `nodes[id].units`
(per-unit rate), `nodes[id].level` (transmitter level of a releasing nucleus),
`edges[id].final` and `.pairs` (plastic edges), `flags.runaway`,
`runawayNodes`, `silent`, `silentNodes`, `unstable`.

`src/engine/measure-rate.js` adds rate helpers: `hz`, `unitHz`, `peakHz`,
`level`, `modMean`, `hzDays`, `levelDays`, `cosine`, `activeUnits`, `flips`,
`released`, `finalWeights`, `runaway`, `silent`. Its names must not clash with
`measure.js`, since run.js merges the two.

Each engine file starts with a header comment documenting its model, units,
defaults, and every optional field it reads. Level authors rely on that header.

`src/engine/measure.js` holds pure helpers used by level checks, for example
`count(result, id, t0, t1)`, `rate(...)`, `firstSpike(...)`, `dominantHz(...)`,
`bursts(...)`, `synchrony(...)`, `alternation(...)`, `meanRate(...)`. Add what
you need; keep them general and tested. For rhythms in short runs prefer
`rhythm(result, ids, t0, t1)` -> `{ hz, cv, volleys, perSec }` (volley intervals) over
`dominantHz`, which is unreliable on 1 s runs.

## 5. Level

```js
{
  id: '3-4',                         // chapter-number
  title: 'Keep time',
  engine: 'spiking',
  client: 'Neocortex, layer 2/3',
  job: 'A steady drive arrives. Make the pyramidal cells fire together in volleys at 30–50 Hz, at all three drive levels. No runaway.',
  palette: {
    cells: ['pyr', 'pv', 'som'],     // part ids the player may place
    receptors: ['ampa', 'nmda', 'gabaa', 'gabab'],
    channels: [],                    // if non-empty, the player may edit channels on cells where node.opts.editable
    stp: false, rules: [], delays: [], drugs: [],    // stp: false | true | ['dep', 'fac']
    max: { cells: 8, edges: 24 },
    strength: 1,                     // optional: the fixed strength under the 'weights' rule
    maps: ['topo', 'all', 'random']  // optional (rate): the synapse popover offers edge.map on projections
                                     // between populations with several units; absent = the engine default
  },
  rules: ['inputs-excite'],          // optional per-level house rules (see §6)
                                     // listed under the house rules as "This level"; a rule function
                                     // may carry an optional `label` (one line, the job text's wording),
                                     // e.g. bgWiring.label = 'Build only connections the basal ganglia have.'
  start: build,                      // fixed nodes (inputs, outputs) and anything pre-wired
  tests: [
    { name: 'drive low',
      stimulus: { ... },
      // result -> verdict. `m` is the measure module, `ports` maps port name -> node id.
      check(result, { m, ports, build }) {
        return { pass: true,
                 readouts: [{ label: 'volley rate', value: '41 Hz', ok: true }],
                 fail: null };       // or { id: 'runaway', text: 'Excitation with nothing to stop it: the cells run away.' }
      },
      scope: { show: ['out1', 'pv'], mode: 'raster' | 'voltage' | 'rate', window: [0, 200] } }  // what the scope shows by default
  ],
  view: null,                        // optional behaviour view id, e.g. 'swim'
  hints: ['a nudge', 'the concept by name'],
  reveal: { title: 'How cortex does it: PING',
            text: 'Three or four sentences naming the real circuit, where it is, and one historical note if apt.' },
  unlocks: ['pv'],                   // part ids added to the encyclopaedia / later palettes (informational)
  notebook: [
    { id: '3-4-a',
      text: 'The period of gamma is set by the decay of {0} inhibition.',
      blanks: [{ answer: 'GABA-A', options: ['AMPA', 'NMDA', 'GABA-A', 'GABA-B'] }],
      card: { q: 'What sets the period of the gamma rhythm (PING)?', a: 'Decay time of GABA-A inhibition (~10-25 ms)' } },
    // optional told: true -- a fact the reveal told, which the player did not see happen.
    // The debrief and notebook mark it quietly ("told"); the Anki export leaves it out
    // unless the player ticks "include told" (makeCards(..., { includeTold: true })).
  ],
  // Optional. Shown in the debrief before the statements: predict, then see.
  experiment: {
    id: '3-4-x',
    question: 'In the brain\'s version, the basket cell\'s synapses are made five times slower. The rhythm…',
    options: ['stops', 'slows', 'speeds up', 'is unchanged'], answer: 1,   // index into options
    build,                           // the altered build (usually the reference with one part removed or swapped);
                                     // it is simulated directly and need not pass validate()
    test: 0,                         // index of the level test whose stimulus and scope are used; the interface shows
                                     // the reference's result and the altered build's result one above the other
    readout(result, ctx) { return [{ label, value }]; },   // optional: readouts for either result (same ctx as check)
    after: 'One or two sentences: what happened and why.',
    card: { q: 'What happens to gamma if GABA-A inhibition lasts longer?', a: 'It slows' },
                                     // optional; default { q: question, a: options[answer] }
    label: 'GABA-A made slower' },   // optional: names the change over the second plot; default is
                                     // worked out from the two builds (e.g. 'without PV basket cell')
  // Used by tests and tools, never shown to the player:
  reference: build,                  // a full passing build (the canonical answer)
  wrong: [ { name: 'excitation only', build, failId: 'runaway' } ]   // the telling failures:
                                     // each must validate, and at least one test must fail with failId
}
```

Rules for level text: plain words, British spelling, no jargon before the
level that introduces it, no arithmetic asked of the player. A `fail.text` says
what happened and points at the missing idea without naming the answer.

## 6. Running a level

```js
import { runLevel } from './src/game/run.js';
const out = runLevel(level, build);
// { errors: [{ rule: 'dale', text }],     // from validate(); if any, tests are not run
//   tests: [{ name, pass, readouts, fail, result, ms }],
//   pass: boolean,
//   score: { cells, edges, energy } }     // player-placed parts only; plus channels (all channels
//                                         // fitted to any cell) on levels whose palette offers channels.
//                                         // The interface shows it in the score, attempts and debrief, and
//                                         // keeps the best of it like the other fields.
```

`validate(level, build)` enforces: only palette parts, limits, fixed nodes
intact, Dale's principle, and any per-level rule in `level.rules` (array of
rule ids implemented in validate.js, e.g. `'inputs-excite'`). Fixed status and
seals come from `level.start`, never from the build. Limits and score count the
same parts, `chargeable(level, build)` in validate.js: everything except the level's
own fixed parts, so editable start parts count towards `palette.max`. Function rules
are skipped while the build has `wiring`, `palette` or `fixed` errors.

Also in run.js: `runTest(level, test, build)` runs one test (same shape as an entry of
`out.tests`), `portsOf(build)`, and `m` (= `{ ...measure, ...measureRate }`, the object
checks receive). A check gets `{ m, ports, build, level, test }`; a check that throws fails
with `fail.id: 'error'`. `test.seed` (default 1) and `test.opts` pass to `simulate`.
Per-level rule ids: `'inputs-excite'` (input lines only excite), `'weights'` (every new
synapse has `palette.strength`; plasticity sets the weights), or a function
`(level, build) => error | error[] | null`. `scripts/enumerate.mjs <id>` brute-forces small
builds to show how many pass and the cheapest.

## 7. Interface hooks

For tools and tests the page exposes `window.FT`:
`FT.open(levelId)`, `FT.setBuild(build)`, `FT.getBuild()`, `FT.run()` (returns
the `runLevel` output), `FT.state()`. Also `FT.levels()` (id, title, engine,
chapter, view of each level), `FT.level()` (the open level) and
`FT.levelEntries()` (every statement and experiment id of the current levels),
`FT.toldEntries()` (the statement ids marked `told`), `FT.frame()` (the playback
clock's frame `{ t, lo, hi, playing, speed, sampleIndex }` on a level, else null).
`FT.run()` runs at once and leaves the scope at the end of the result without
playing; clicking Run plays it back. Replaying, scrubbing and stepping never run
the simulation again or record an attempt.

Interface modules: `playback.js` (the clock shared by scope, bench and behaviour
views; pure, tested in Node), `targets.js` (`describeTargets`: what each test
measures, for the brief's rows and the scope's marks), `lanes.js` and `plotkit.js`
(the scope's lanes and plotting helpers), `benchgeo.js` (bench geometry: fit,
hit picking, edge paths; pure). `level.js` owns one rail slot in the brief:
`openRail(kind, content, returnFocus)` / `closeRail()` for parts, synapse,
inspector, drugs, hint, attempts, rules, timescales and full test.

DOM hooks the checks rely on (keep them): `[data-act=begin]`, `[data-act=run]`,
`[data-act=debrief]` (shown after a pass; the debrief never opens by itself),
`[data-tool=wire]` / `[data-tool=move]` (`aria-pressed`), `svg.canvas`,
`g.node[data-id]` with its `.hit` pad (the whole cell is the wiring target, at
least 44 CSS px across; there is no `.handle`), `.rail` (the open panel),
`.part.drag[data-part]` (in the parts rail, opened by Add cell), `.popover .btn.go`
(the synapse editor), `.inspector` with `.scope-toggle`, `.bench .status` (the
inline line that says why a wire or edit was refused; no toast),
`.attempts .att` (in the Attempts rail), `.sig-area` and `.sig [data-act=rewind|prev|toggle|next]`
(scope transport), `.sig-lanes [data-id]` (one per node lane), `.modal`,
`.modal .exp-opt`, `.modal select.blank`, `.next-lock` (why the next job is still
locked), the "Export flashcards" label.

URL parameters: `?level=3-4` opens a level, `&unlock` opens every level,
`&ref` loads the level's reference build (spoiler; for tools), `&reset` wipes
the save.

Save: `localStorage['firetogether.v1']` =
`{ levels: { [id]: { solved, best: {cells, edges, energy}, build, attempts: [] } }, notebook: { [stmtId]: true }, settings: {} }`.
Additions: `notebook[experimentId] = true` once an experiment has been seen,
`levels[id].experiment = { id, picked, right }` (the prediction made), and
`settings.tourDone` (the retired first-level pointer was shown; no longer written), `settings.exportTold`
(include told statements in the flashcard export). Saved builds are
repaired on load against the current level (unknown parts, missing fixed nodes
and dangling synapses are dropped or restored), so levels may change freely.
Fixed nodes are rebuilt from the level (only the player's x/y, and channels where
`opts.editable`, are kept); saved drug doses snap to the nearest of `palette.doses`.
The save is written only when something changed (and on leaving the page). When another
tab writes it, this tab adopts the newer save, keeping solved levels, best scores and
notebook entries from both. If storage refuses, a banner says progress is not being saved.

Population nodes whose `opts.base` or part `params.base` is above 0 are marked
"tonic N Hz" on the canvas before any run. `palette.drugs` also appear as a
row of switches in the Drugs panel (bench toolbar), labelled with `params.class` and `targets`.
With `palette.doses`, a given drug shows one chip per dose: "low / standard / high"
when there are three, otherwise "×0.3" and so on. Experiment labels name dose changes.

## 8. Tests every level must have

`test/levels.test.js` runs over all levels generically: the palette ids exist,
`reference` validates and passes every test, each `wrong[i]` validates and
fails with `failId` (some test fails with that id), notebook answers are among their options, and `start` is
contained in `reference`. Authors only need to fill in the level data.
It also checks: required fields, `start` validates, notebook `{n}` holes match
`blanks`, `scope.show` names real nodes or ports, and common American spellings
in player text.
