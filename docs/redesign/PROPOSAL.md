# Fire Together · the bench and the signal

Make the experiment legible on the author's laptop. I would ship **three regions**. The brief tells you what counts. The bench lets you make a change. The instrument shows what happened. Everything that the player sees move shares one clock.

[Try wiring 1-1](level-start.html) · [Play the passing 3-4 circuit](level.html) · [Chapter map](map.html)

Open these pages over HTTP on the project's existing origin. The three HTML files contain their own CSS, drawings and scripts. They share two local fonts. They never read a save or import the game.

![Keep time on a 960 × 470 screen](level-960x470.png)

## What costs the most

Ranked by interruption to play, based on the author's report and inspection of the running game and screenshots. These are design judgements, with no timing study.

1. **Some of the evidence disappears.** In [3-4 at 960 × 470](before.png) the centre column is about 440 px wide. Only Pyramidal 1 and 3 have readable row names. The drive tabs clip, the player sees just one of four measurements, and the synapse palette all but disappears. The third column still gets 236 px. Fitting the page into the window has hidden the puzzle. Remove that column and budget fixed minimum space per trace.
2. **The most frequent gesture demands the most precision.** The 4.5-unit radius in `canvas.js` is in the scaled SVG. At laptop size the handle can be just a few screen pixels across. A near miss moves the cell. A click after running can also change the plot while opening the inspector. Give each intent its own action and make the entire cell a terminal.
3. **The player has to reconstruct the order of events.** The plot arrives complete. A static circuit and the separate, looping swim animation do little to explain which cell fired first. A first success or an unfinished debrief actually opens the reveal about 350 ms later in `level.js`. A repeat success can give only a toast. Both interrupt investigation. Let the player step through the result and decide when to leave.
4. **Reading the circuit is work.** Labels repeat on parallel paths, names can sit on wires, locks sit on glyphs, the same cell has different names on board and scope. In 5-3 a tonic rate can matter more than the receptor printed on every edge. Use consistent names, ordered terminals and a deliberate label priority.
5. **The interface gives history as much emphasis as the current problem.** Attempts, score, hints, the timescale ruler, parts, rules and unlocks each get a heading and a border. Important text ends in ellipses. The tiny, tracked headings and font fallbacks amplify the problem. Keep the active rule and targets in view. Restore the full supporting text on demand.
6. **Progress is harder to find than it needs to be.** The map already has a Continue button. It sits apart from the job it opens, with all six chapters and several paragraphs of rules competing for attention. Put the action on the job itself. Make the reason for a lock visible.

## Layout contract

Use one window-height grid. The navigation strip is shared chrome. It holds no level content. There are **three persistent content regions, one temporary surface at most**, zero floating status messages over the circuit. No outer gutters, panel headers or repeated card borders.

| CSS viewport | Navigation | Brief | Bench including tools | Drawing area | Instrument including controls | Actual plot |
|---|---:|---:|---:|---:|---:|---:|
| 960 × 470 | 44 | 258 × 426 | 702 × 260 | 702 × 216 | 702 × 166 | 538 × 94 |
| 1366 × 768 | 52 | 314 × 716 | 1052 × 463 | 1052 × 401 | 1052 × 253 | 857 × 155 |
| 1920 × 1080 | 64 | 403 × 1016 | 1517 × 660 | 1517 × 587 | 1517 × 356 | 1294 × 242 |

Dimensions rounded from Chromium. The brief spans both rows. The stacked right side gets the remaining width. A full-width bottom scope would squeeze the job and separate the test readouts from it. A side-by-side board and scope would halve the useful time axis.

- Set `html, body, #app` to the available height. Use `100dvh`, `minmax(0,1fr)` for flexible tracks, and `min-width:0; min-height:0` on children. Change tiers only when **both** thresholds below are met. Recompute SVG geometry on ResizeObserver, including after fonts load. Never scale a whole desktop page.
- At compact size the bench tools use 44 px including top space, scope controls 40 px plus a 1 px seam. Allow 7 px above traces and 24 below for time. At larger tiers tools use 62/73 px, scope controls 54/64 px. Keep Wire, Move, contextual Add cell or Drugs, Undo, Redo, More and the primary action in that order. Hide inapplicable tools. More carries Clear with undo, Timescales, Counts, Fit circuit, Signals and Run again. Show counts and a Timescales shortcut along the lower bench edge where space permits. Never occupy the drawing area with permanently open drawers.
- **Brief.** Chapter and level, title, client, a short job, the operative restriction, then the selected test's targets and results. The title area opens the original job in full. Use an explicit **Full job** link when abridged. Preserve all acceptance conditions in the brief plus target rows. The short 3-4 copy here moves its numbers into the table. Use authored summaries keyed by level ID. If no summary exists, wrap the original. Never cut a sentence at a character limit. Anchor House rules and Hint at the foot. For long jobs such as 6-7 give only the inner copy/results area vertical scrolling, a visible scrollbar and a jump between Job and Results. Keep title and footer fixed. Jump to the first failed condition on run. If the table itself needs more room, **Full test** switches the rail to the complete readouts and time windows with a Back control. Nothing scrolls the page.
- **One temporary surface.** Add cell, cell/edge inspector, synapse editor, Drugs, Hint, Attempts, House rules and Timescales replace brief content, with header Back and a bounded scroll body. Compact synapse editors can replace just Results, as in 1-1. Keep the originating object in view. Escape closes one active interaction and returns focus. Switching tools dismisses uncommitted previews. Help, notebook and debrief pause playback. Only one full-screen sheet or dialog can be active. Save errors have a persistent inline status with detail, independent of transient hints.
- **Parts.** Add cell opens the appropriate list, with glyph, name, one-line effect and decay time. Drag to place or select then click an empty point. Keep it open for repeated placements. Receptors, timing, short-term plasticity and learning rules are offered where the synapse is made. Channels live on editable cells. Drugs shows global effects, fixed treatments and allowed dose steps. Keep the active drug count on its button. A palette with no placeable cells gets no Add cell button. Ruler opens directly from a part's time, or from More. Keep the existing logarithmic scale and comparison with equipped parts.
- **Instrument.** Use 17 px minimum per raster row, 36 per continuous signal, 40 for a weight strip. At 960, four rasters and one 26 px summary fit. Drop the optional summary first. For more rows use a vertically scrolling lane list with pinned transport, time axis and scored row. Expand swaps bench space into the instrument, leaving the same toolbar and a Restore control. Never silently drop a named trace. If test names and transport will collide, replace the tabs with a test selector showing index, pass count and full, wrapping menu names. Long channel names can wrap over two lines with a correspondingly taller row. Keep transport and current time visible.

## Wiring and drawing

**Wire is the default** on wiring levels. The entire shape and surrounding ring start a wire. Either click source then destination, or press and drag straight across. This preserves drag speed and works without hover. I rejected a larger invisible dot next to a draggable body because they would still fight for space on the smaller board.

1. Measure hit geometry in **CSS pixels** after transformation. Give every visible node at least a 48 px diameter target, even when the outline is 40 px. Extend the destination snap radius by 12 px. A direct body hit wins, then nearest centre, then stable ID. Use a transparent path at least 14 px wide for edges, below node hits. In a dense knot offer a chooser by endpoint name. Never shrink hit areas with zoom.
2. On primary down capture the pointer on the stable SVG. Below 5 px motion treat release as a click. A first click arms that source, rings legal targets and draws a dashed lead to the pointer. The next click completes the same operation as a drag release. A drag released over empty space cancels. Blank click, Escape, pointer cancellation, lost capture, unmount or changing tool clears the gesture. Never commit on pointerdown.
3. Use the current validation and receptor filters. Respect seals on the original level, permitted self-connections including population loops, and distinct receptors between the same pair. If a destination is illegal, say why in the rail, for example “Nothing can be wired into an input.” Keep the rejected build out of undo. Do not grey out a legal but unhelpful design. Select a sole allowed receptor. Strength starts at the current default 2 when offered. Under the weights rule show the fixed value. Add synapse commits exactly one edit. Cancel changes nothing. Keep source and target names in the editor.
4. **Move** makes a body drag reposition the cell. Shift-drag temporarily does the same in Wire. Dragging the name can also be a permanent move affordance, with a move cursor. A stationary name click, or a body click in Move, inspects. The inspector has **Show on scope** and **Remove from scope**. No click silently reconfigures the plot. Fixed means supplied, usually still movable. Only offer edits allowed by the level. After a move return to the prior tool if Shift was used.
5. Use real buttons for tools and a focusable SVG group per node. Enter on source then destination follows click wiring. I opens Inspect, W/M select tools, arrows in Move nudge a focused node, Escape cancels. Ignore shortcuts in editable fields. Preserve Ctrl/Cmd+Enter, undo/redo and deletion protections. On touch use click-click and explicit Move. Limit `touch-action:none` to the actual gesture surfaces.

**Geometry.** Keep builds in the 760 × 360 model coordinate system. Fit the view into the available rectangle with separate x/y scales, a margin for glyphs and names, and screen-space rendering of symbols, text and hit pads. Use the inverse transform for input. Never stretch circles. Reserve sufficient perimeter for the longest label before placing. Keep a stable transform during each drag. The demo illustrates a manually arranged legal layout of the passing circuit. Do not silently rearrange a saved build. For dense templates allow hand-tuned starting positions, backed by a Fit circuit command and an expanded bench view. At compact size allow panning and zoom rather than shrinking labels below 12 px.

- Use a grey input arrow, orange triangle, blue circle and purple diamond, preserving existing variants and tiled populations. Fixed parts have a thin solid outline and “Supplied” in the inspector. Show a lock beside the name on focus if needed. Keep tonic rates visible above population names. Assign ordinal names once in build order, shared with scope, inspector, editor and accessible labels. Pinning or hiding a trace must not renumber cells.
- Route cubic curves behind nodes. Sort incident paths by neighbour position then direction and ID. Allocate separate terminals around the facing arc. In 3-4 the six basket terminals occupy angles −72°, −44°, −14°, +14°, +44°, +72° from the left, so opposed paths stay in order. Use a pointed arrow for excitation, a transverse bar for inhibition, a diamond for modulation. The receptor determines effect. Use a loop with separate entry/exit for recurrence.
- Reserve node and tonic name boxes first. Try positions along the incoming straight, below, above and outside the fan. Keep 4 px clearance and a bench-colour text halo. Route around these rectangles or break the stroke behind them. Suppress edge tags first. At rest label at most one clear example per identical receptor/strength group on larger screens. On hover or keyboard focus isolate that path and show full details in free space or the inspector. No mesh of duplicate receptor tags. On compact screens show tags only on focus or selection, except a lone connection.

## Run once, inspect freely

Borrow the shared clock and stacked signal rows from a logic analyser. Some neuroscience tests permit many different traces. Drawing the reference as an expected waveform would mark valid solutions wrong and leak the solution. Draw a target only at the resolution the check supports.

**State and clock.** Keep `FT.run()` synchronous. Paint Running… before the existing user-initiated call. Let the store validate, simulate, score, persist and choose the first failure or the previously selected passing test. A replay, scrub or change of tab must never call `runLevel`, record an attempt or touch the save. All playback state lives on the mounted level, separate from scoring. Supply one controller with this interface.

```js
// The host calls load once per selected result. Times are simulator ms.
load({ result, test, build, window: [lo, hi], autoplay })
seek(t)        // clamp, pause and emit immediately
step(dir)      // -1 or +1
play()
pause()
setSpeed(factor)
subscribe(fn)  // fn({ t, lo, hi, playing, speed, sampleIndex }), returns unsubscribe
destroy()
```

- Start at `scope.window` intersected with the run, else the whole run. Invalid or empty window falls back to the whole run. Indicate **Excerpt** and provide Full run and Fit selection in the time menu. A clicked failure outside the excerpt opens a window around it. Same x scale for all displayed signals. The numbers in the brief cover the **full test** even during replay.
- One sweep over an authored window takes `clamp(3.6, (hi-lo)/50, 8)` wall seconds at 1×. Thus 400 ms plays in eight seconds. Rates, days and long runs get the same wall-time cap. Name the control “Replay speed” with the simulated span in the tooltip. Offer ¼×, 1×, 2×, 4×. Use a single requestAnimationFrame and elapsed wall time. Pause on a hidden tab. End paused at the right edge with the complete plot retained. Play at the end starts over. Never force the player to wait. **End** instantly shows the full plot. Reduced motion starts paused at the end with no flashing.
- Back to start, previous event, Play/Pause, next event, speed, time readout, Expand. Scrub anywhere on the traces with pointer capture. Dragging pauses and seeks, including backwards. Home/End jump, Space toggles, Left/Right step with plot focus. For spike rows use sorted unique exact spike times of visible cells, grouping equal timestamps. With no events, step on adjacent samples of `result.t`. Use `wt` on a focused weight lane. Between events show the nearest value at or before t. Pointer hover gives a separate thin guide and row values. It never seeks. Switching test resets to its authored span. Preserve paused vs playing and speed. Select a lane to highlight its cell and vice versa.
- Build all paths once per result, window or resize. Reveal actual traces with a common clip. Leave the full stimulus plan, targets and grid visible. Use independent spike marks, preserve extrema for downsampled voltages, give comparable rates a shared labelled scale. Keep the scale constant across a replay. Use a labelled, smoothed pyramidal rate only as a visual summary. Never score it. Use `tDays` for slow axes, with correct day units and dose boundaries. If `wt` precedes zero, show a separate hatched Experience strip with its own scale and a zero seam. Step through recorded weights there. Leave unavailable voltages and spikes blank.
- On the board render a fading ring and a brighter outgoing path for a spike. At normal 3-4 speed a 6 ms tail lasts 120 ms. Recompute from the last event at or before t on **every** seek. Bound the effect on rapid bursts, with no screen flash. For slow rates use a continuous fill tied to the same Hz scale as the scope. Show population channels individually, modulator level on its own scale, and the current recorded weight on selected plastic paths. Do not animate a travelling packet unless delay and source timing are actually known. The independent drive in 3-4 cannot be reconstructed per outgoing edge from one pooled input train. Keep it steady. A highlight means the sender fired. Causality still needs the experiment.
- Let `views/swim.js` accept the same t and render a deterministic pose at that point, using precomputed motion if necessary. Use a Behaviour toggle within the bench. Retire its independent loop. Pause before editing. When `state.stale` is true, stop, clear active lights, remove current pass indicators and show “Circuit changed. Run again.” Reapply that rule to undo and redo. Discard obsolete callbacks on tab change, navigation and teardown. Keep a single rendering subscription, with no store writes per frame.

### What to draw against each signal

`check` is executable code, with no machine-readable target in the current contract. A readout's `ok` may even be true for a purely descriptive measurement. Use the original test verdict and diagnosis as the sole authority. No parsing English strings or rounded numbers. A missing target displays the actual trace, unmodified readouts and diagnosis, with no fabricated expected line.

Add a small presentation registry in `src/ui/targets.js`, keyed by level ID and test index. Return the following shape from `describeTargets(level, index, build, output?)`. Before running, omit observations. Use port resolution from the build. For each hand-authored overlay add fixtures against actual reference and wrong results. If a check changes, ship its presentation change together. Author target metadata alongside checks later if preferred.

```js
{
  rows: [{ label, target, value, ok, detail }], // ok may be absent
  marks: [{ nodeId, unit, from, to, kind, label, low, high, status }],
  // kind: 'reply' | 'silent' | 'window' | 'bound' | 'stimulus'
  // status: 'planned' | 'met' | 'miss' | 'extra' | 'context'
  focus: { nodeId, from, to } // optional, only when the cause is localised
}
```

Use time windows [from, to) unless the check specifies otherwise. Pale dashed mint spans indicate acceptable reply windows. Outline a missed window in coral with a cross at its end, an extra spike with a cross at its actual time. Hatch prescribed silence. For a genuine instantaneous bound shade the acceptable side and label the units. For a mean, count or relationship bracket the measured interval and show the computed scalar beside its target. Do not colour an individual sample wrong because a mean failed.

| Check in the game | Honest comparison |
|---|---|
| 1-1, Threshold | Input times 30 ms or 30, 110, 190 ms. One reply in each following 10 ms window and exactly as many total spikes as inputs. Plot voltage, spike marks and those windows. The −50 mV guide is explanatory. The check counts spikes. [Missed reply](weak.png) · [Three replies](strong.png). |
| 3-4, Keep time | Raster of the three named pyramidal cells. Include the player's inhibitory cells for order. Bracket 200–1000 ms in Full run. The default 200–600 ms view is an excerpt. Pool pyramidal spikes into volleys using the check's 8 ms gap. Score rounded volleys per second, 30–80, and a defined interval CV ≤0.42. At least 70% of inhibitory spikes must have a strictly earlier pyramidal spike at most 8 ms away when there are inhibitory spikes. Display “—” for a missing share. No ideal beat grid or mandatory synchrony at each tick. |
| 4-1, Ring a bell | Bracket tone [150,270) and light [550,670) on Alarm. “Fires” means ≥2 spikes, so a negative trial allows one. Swap expectations with the training condition. Pair weight histories with the experience strip. |
| 5-3, Pick one | Show three thalamic unit rows on a shared Hz scale. Label the required channel set and the observed set using mean rates above 5 Hz in [500,800). A brief excursion does not count as release. Keep the GPi traces available as context. |
| 6-3, A storm in the cortex | The focus must peak below 75 Hz over [0,3000). A threshold and a peak marker make sense. The nearby response must average at least 8 Hz over [700,1200). Give that one a bracket and an average. |
| 6-4, The dose that stops working | Draw the supplied treatment schedule over day axes. Compare VTA means over [0,2), [2,2.6), [14,16), [16,17), [26,30) in the first protocol. Label the rise, tolerance, dip and recovery relative to baseline. Do not draw a guessed withdrawal curve. Other protocols have different schedules. |
| Remaining checks | For bursts, alternation, follow ratio, similarity, output sets and weight changes use the authored count, interval, pattern or before/after statistic. Only add event markers when the check identifies such events. Preserve any cross-trial condition, missing measurement or engine error. |

**A scoring discrepancy worth fixing in copy.** The current 3-4 job says “no cell above 75 spikes a second”. The check actually consults the runaway flag and `flags.maxExcHz`, the rounded peak **mean across excitatory cells** over 200 ms windows stepped by 25 ms across the run. This differs from both the fastest individual cell and the smoothed orange scope curve. The mockup says “Peak mean rate”. Give the readout its definition in Full test, retain the separate runaway veto and change no simulation or scoring. Low, medium and high in the supplied passing build give 34, 46 and 53 volleys/s, with peak means 18, 28 and 32 Hz.

## Finishing the job

- **Before the first run** show the actual planned stimulus where known, response windows and empty output lanes. Never draw an invented flat zero. For stochastic stimuli show the prescribed drive interval and rate until samples exist. In 1-1 replace the compulsory tour with one inline instruction and a dashed guide that vanishes when connected. Teach strength by letting the first attempt fail.
- **Rejected build** shows the validation reason next to the action in the brief, with focus on the object concerned. No pretend failed tests. **Failed run** selects the first failing test, marks each tab with text or a named tick/cross, puts the supplied `fail.text` first in Results and keeps Run tests prominent. If a localised failure exists add “Show miss” to pause there. Give an aggregate failure its full window. Hint reveals one saved hint at a time, numbered accurately. History remains accessible after an edit.
- **Passed run** immediately records the solve. In the Run position show “✓ 3 passed” and **Debrief →**. Leave the sweep running until the player pauses it, reaches the end or opens Debrief. Remove the success toast and automatic 350 ms dialog. More → Run again and Ctrl+Enter are still available. A previous solve remains accessible through Attempts after editing. There is no replay of past builds from the current summary-only history. The Attempts rail carries the existing now/best/brain comparison, costs and unlocks. Keep the brain score hidden until solved and compute it lazily.
- **Debrief** opens a centred sheet up to 760 px wide and `calc(100dvh - 32px)` high. Use fixed heading and action row with an internally scrollable reading column of 58–68 characters. First show the observed result, then the real circuit's name, short explanation, score and new parts. Preserve the rest of the reveal under “Read more”. Show the saved best when the board is stale. Offer **Experiment →** or **Notebook →**, plus Back to circuit and a visible Skip to next job. Solve status is already earned. Skipping never completes a statement.
- **Experiment** asks for a prediction before revealing either trace. Name the two builds explicitly, generally “Brain's version” and the authored change. Do not substitute the player's version. Preserve the existing prediction, answer, readouts, `after` and experiment save timing. Give both plots the same x and y scales and one transport. At 960 use a near-full-window sheet, compress the answered question to one line plus Details and stack the focus rows of both SVGs. An optional row picker shows the same additional signal in each. Keep the comparison visible while the explanation scrolls. Missing data gets a labelled empty row.
- **Notebook** gives one statement at a time in the debrief, with labelled blanks, retry, Later and saved confirmation. Last action is **Next · 3-5 Swim →** in this example. Use existing progression and check availability, otherwise return to Map. At the end offer Map and Notebook. The notebook screen switches between Statements and Parts, with a chapter filter, an internally scrolling list and sticky Export flashcards. Preserve exclusions, told tags with opt-in, recorded experiments and the existing TSV format.
- **Map** puts six chapter choices on the left and one chapter's jobs on the right. Current job gets the only filled action. Show a reason for the next lock using `ceil(previous.length / 2) - solved`. In the mock save 6 + 5 + 3 jobs are solved. One more opens Learning while Swim opens by sequence. Use `levelStatus`, including unlock-all. Default to the first open unsolved job. Allow all solved jobs to reopen. After all 38 are solved offer Notebook and Revisit instead of Continue pointing at 1-1. Expose titles of upcoming jobs within the visible chapter to give a sense of direction. Keep locked chapters closed. House rules opens only previously revealed rules. On a fresh save the first action reads Begin and the title area introduces the premise. Retain the decorative raster of spikes gradually falling into step.

## Visual tokens

Use one dark instrument surface with flat seams. Mint is for controls, the playhead and favourable outcomes. Coral plus a cross signals a miss. Neither colour denotes a biological role. Text and terminal shapes carry the meaning without colour. Keep prose in sentence case. The largest type belongs to the job.

```css
@font-face {
  font-family: Adwaita;
  src: url("../assets/AdwaitaSans.woff2") format("woff2");
  font-weight: 100 900;
  font-display: swap;
}
@font-face {
  font-family: AdwaitaMono;
  src: url("../assets/AdwaitaMono.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
}
:root {
  color-scheme: dark;
  --base: #10151b; --bench: #151c24; --scope: #0c1117; --raised: #202a34;
  --hair: #2a343e; --line: #384653; --grid: #27323c;
  --ink: #eff3f6; --sub: #b6c2cc; --muted: #91a2b2;
  --mint: #84efd0; --tint: #1e3b38; --dark: #0b2722; --fail: #ff9385;
  --exc: #ffa558; --inh: #65b6ff; --mod: #c59aff; --input: #c0ccda;
  --sans: Adwaita, system-ui, sans-serif; --mono: AdwaitaMono, monospace;
  --tiny: 12px; --sm: 13px; --body: 14px; --title: 28px; --leading: 1.45;
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s6: 24px; --s8: 32px;
  --radius: 6px; --sheet-radius: 12px; --seam: 1px solid var(--hair);
  --focus: 2px solid var(--mint); --sheet-shadow: 0 16px 52px #0008;
  --g: 18px; --nav: 44px; --rail: 258px; --hit: 32px; --signals: 166px;
  --h: 40px; --circle: 40px;
}
@media (min-width: 1150px) and (min-height: 620px) {
  :root {
    --g: 24px; --nav: 52px; --rail: clamp(300px, 23vw, 352px);
    --body: 16px; --sm: 14px; --tiny: 13px; --title: 36px;
    --hit: 36px; --h: 54px; --signals: 33vh; --circle: 50px;
  }
}
@media (min-width: 1600px) and (min-height: 900px) {
  :root {
    --g: 34px; --nav: 64px; --rail: clamp(366px, 21vw, 434px);
    --body: 18px; --sm: 16px; --tiny: 15px; --title: 44px;
    --hit: 42px; --h: 64px; --circle: 62px;
  }
}
```

Use 400 body, 530 controls, 675 title, tabular numerals. Compact job copy can use 1.36 line height. The 12 px size is for scales, numbers and secondary notes. Give focused controls a 2 px offset. Only a sheet gets elevation. The drawing field uses subpixel dots at 22 px spacing. Keep SVG axes, icons and menus on the same tokens. Copy [Adwaita Sans](AdwaitaSans.woff2), [Adwaita Mono](AdwaitaMono.woff2) and [the packaged SIL OFL 1.1 notice](OFL.txt) into `assets/` together at implementation. The notice shipped locally with adwaita-fonts covers both. No external font request.

## Build in four pieces

| Owner | Files and boundary |
|---|---|
| 1. Shell and integration | `src/ui/level.js`, `palette.js`, `sidebar.js`, `ruler.js`, `styles/base.css`, `styles/level.css`, fonts, integration tests. Own the grid, single rail slot, selected job/test, save and action routing. Keep existing store actions. Create the clock once per mount. Own changes to `scripts/ui-check.mjs`. |
| 2. Bench | `src/ui/canvas.js`, `inspector.js`, `theme.js`, scoped `styles/bench.css`. Keep `createCanvas(host,ctx)`, existing edit callbacks, `render`, `toCanvas`, `toClient`, ghost and cancel methods. Add `setTool('wire'|'move')` and `paintAt(result,frame)`. Deliver inspector and synapse editor as mountable content for the rail. Export stable labels by node ID. |
| 3. Instrument | `src/ui/scope.js`, new `playback.js` and `targets.js`, `views/swim.js`, scoped `styles/signals.css`. Own the controller above, overlay registry and `createScope(host,ctx)`. Keep `plotResult` callable without a clock for static callers. Expose `paintAt(frame)` on live plots. Supply target and transport unit tests. |
| 4. Progression | `src/ui/map.js`, `debrief.js`, `experiment.js`, `notebook.js`, `help.js`, `styles/screens.css`. Use current progress helpers and callbacks. Own first-use instructions and the copy for Wire, Move and replay. Use one new clock for both experiment plots, destroyed on close. |

Integration details to agree before splitting work

- Owner 1 imports the two scoped files from `level.css`. Keep legacy class names as hooks even when the visual panel disappears. Give the level host `openRail(kind, content, returnFocus)` and `closeRail()`. The host alone owns the active rail and focus. The inspector and palette receive their existing callbacks. Owner 2 supplies `nodeLabels(build, parts)` from `theme.js` as a Map. Owner 3 resolves test ports before looking up names. The level calls `scope.render()` for structural changes and sends each frame directly to scope and canvas. The host calls `describeTargets` on test changes and gives its rows to the brief. Keep test selection in `state.viewTest` and pins in `scopeShow`.
- Preserve `window.FT`, sync run return, `[data-act=begin]`, `[data-act=run]`, `svg.canvas`, `g.node[data-id]`, `.hit`, `.part.drag[data-part]`, `.popover .btn.go`, `.inspector`, `.attempts .att`, `.modal`, experiment SVGs, `.exp-opt`, `select.blank` and the export label. Keep a single real Run action when solved by moving it into More. No fake invisible controls.
- Update the mouse test to open Add cell before dragging, start from `.hit` instead of the obsolete `.handle`, explicitly inspect with Move, open Attempts before counting, and check the inline refusal. Replace compulsory tour assertions with the inline cue and Help. Click a new `[data-act=debrief]` to enter the modal instead of waiting for automatic opening. These are intentional changes to user behaviour. Leave save schema, scoring, simulation, seeds, validation and unlock rules alone.

## Review and acceptance

| State | Laptop | Standard | Large |
|---|---|---|---|
| [1-1 start](level-start.html) | [960](level-start-960x470.png) | [1366](level-start-1366x768.png) | [1920](level-start-1920x1080.png) |
| [3-4 replay](level.html) | [960](level-960x470.png) | [1366](level-1366x768.png) | [1920](level-1920x1080.png) |
| [Map](map.html) | [960](map-960x470.png) | [1366](map-1366x768.png) | [1920](map-1920x1080.png) |

The 1-1 prototype supports wiring, Move, changing strength, running both tests and replaying recorded results. Click the line to edit it. The 3-4 prototype replays actual extracted spike times on all three tabs. Scrub or pause it, use the step controls or run `freeze(457.8)` to match the shots. Its smooth summary is a 2.5 ms Gaussian display estimate. The 1-1 voltages are stored to 0.1 mV precision. The map represents an illustrative save before solving 3-4, and Continue links to the demonstration after solving it. General menus, full editors, chapter switching and the learning flow are design samples. These are standalone mockups, with no changes to the playable game.

Checked all nine viewport/page pairs for document overflow, both wiring gestures, movement, missed and successful replies, drive selection, event stepping, seeking and change of speed in headless Chromium. For implementation, add the laptop viewport to the real suite. Include 1-1, 3-4, 3-5, 4-2, 5-3, 6-4 and 6-7 before running all 38. Verify no overlapping node/edge text, no missing channels, full rules, keyboard-only operation, reduced motion, a resize while paused, repeated scrubs without extra attempts, no stale playback after undo, and experiment predictions saved only once. The first playtest question is whether people reach for Move or try to drag a cell while Wire is active. If repeated moves misfire, test a visible name grip before making the body target smaller.
