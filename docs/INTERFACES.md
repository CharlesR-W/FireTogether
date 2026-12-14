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
src/engine/rng.js          seeded random numbers
src/engine/index.js        simulate(build, stimulus, opts): dispatches on opts.engine
src/game/validate.js       house rules and palette limits: validate(level, build)
src/game/run.js            runLevel(level, build)
src/game/save.js           localStorage save
src/game/cards.js          notebook -> Anki TSV
src/levels/chN.js          one file per chapter: { chapter, levels }
src/ui/*.js                interface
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
  sign: +1 | -1 | 0,                 // cells/populations: transmitter sign (Dale). receptors: effect sign
  transmitter: 'glu' | 'gaba' | 'ach' | 'da' | 'ne' | '5ht' | ...,  // cells, populations, receptors
  params: { ... }                    // engine-specific numbers
}
```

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
      label: 'motor L' }          // optional canvas label
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n3', receptor: 'ampa', strength: 2,   // 1 | 2 | 3
      stp: 'none' | 'dep' | 'fac',   // short-term plasticity, default 'none'
      rule: 'none' | 'hebb' | ...,   // long-term plasticity rule id, default 'none'
      delay: 1 }                     // ms, default 1
  ],
  drugs: ['ssri'],                // chapter 6: systemic drugs in force
}
```

Special node types (kind `cell` in the registry so the canvas can draw them):
- `input`: a source with no dynamics; the test's stimulus defines its output.
  Has `transmitter: 'glu'` unless the level overrides the node with `opts.transmitter`.
- `current`: an electrode injecting current into the node it is wired to (edge
  `receptor: 'inject'`). Used in chapter 1.

Coordinates are canvas pixels in a 760 × 360 logical space.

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
    R: { kind: 'rate', points: [[0, 0], [100, 20], [400, 20]] }  // rate engine: piecewise-linear Hz
  },
  noise: 0,                            // optional seeded background noise, 0..1
  train: { ... }                       // optional, engine-specific (plasticity phases); see spiking.js header
}

result = {
  engine, dt, duration,
  t: Float32Array,                     // sample times for traces (ms)
  nodes: { [id]: {
      spikes: number[],                // spiking engine: spike times (ms)
      v: Float32Array,                 // spiking: membrane potential (mV) sampled on t
      rate: Float32Array } },          // rate engine: Hz on t (spiking engine may also fill a smoothed rate)
  edges: { [id]: { w: Float32Array, wt: Float32Array } },  // plastic edges: weight over time (wt = its sample times)
  mods: { [name]: Float32Array },      // broadcast modulator levels on t
  flags: { runaway: boolean, ... },    // engine-detected pathologies
  energy: number                       // total spikes (spiking) or integrated rate (rate engine)
}
```

Each engine file starts with a header comment documenting its model, units,
defaults, and every optional field it reads. Level authors rely on that header.

`src/engine/measure.js` holds pure helpers used by level checks, for example
`count(result, id, t0, t1)`, `rate(...)`, `firstSpike(...)`, `dominantHz(...)`,
`bursts(...)`, `synchrony(...)`, `alternation(...)`, `meanRate(...)`. Add what
you need; keep them general and tested.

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
    stp: false, rules: [], delays: [], drugs: [],
    max: { cells: 8, edges: 24 }
  },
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
      card: { q: 'What sets the period of the gamma rhythm (PING)?', a: 'Decay time of GABA-A inhibition (~10-25 ms)' } }
  ],
  // Used by tests and tools, never shown to the player:
  reference: build,                  // a full passing build (the canonical answer)
  wrong: [ { name: 'excitation only', build, failId: 'runaway' } ]   // the telling failures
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
//   tests: [{ name, pass, readouts, fail, result }],
//   pass: boolean,
//   score: { cells, edges, energy } }     // player-placed parts only
```

`validate(level, build)` enforces: only palette parts, limits, fixed nodes
intact, Dale's principle, and any per-level rule in `level.rules` (array of
rule ids implemented in validate.js, e.g. `'inputs-excite'`).

## 7. Interface hooks

For tools and tests the page exposes `window.FT`:
`FT.open(levelId)`, `FT.setBuild(build)`, `FT.getBuild()`, `FT.run()` (returns
the `runLevel` output), `FT.state()`.

URL parameters: `?level=3-4` opens a level, `&unlock` opens every level,
`&ref` loads the level's reference build (spoiler; for tools), `&reset` wipes
the save.

Save: `localStorage['firetogether.v1']` =
`{ levels: { [id]: { solved, best: {cells, edges, energy}, build, attempts: [] } }, notebook: { [stmtId]: true }, settings: {} }`.

## 8. Tests every level must have

`test/levels.test.js` runs over all levels generically: the palette ids exist,
`reference` validates and passes every test, each `wrong[i]` validates and
fails with `failId`, notebook answers are among their options, and `start` is
contained in `reference`. Authors only need to fill in the level data.
