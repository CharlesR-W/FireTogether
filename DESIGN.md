# FIRE TOGETHER — design

A circuit-building puzzle game that makes the player reinvent the brain's
standard circuits, under the brain's own constraints. Static web app, no build
step, no server. Audience: one technically strong adult (physics/ML background)
who knows neuroscience vocabulary but wants working intuition. Contracts for
code are in `docs/INTERFACES.md`; this file is the why and the what.

## 1. Pitch

A job card says what a circuit must do ("make these cells fire together at
30–50 Hz, at any drive, without runaway"). It never says how. The player drags
cells and synapses from a small palette onto a canvas, runs it in a simulator,
and reads the result on an oscilloscope. Tests and palettes are chosen so that
the obvious build fails in a way that shows what is missing: excitation alone
runs away, slow inhibition gives the wrong rhythm, a Hebbian synapse with
nothing to oppose it saturates.

Four ideas carry the game:

1. **The what, never the how.** The job states behaviour and acceptance tests.
   Solving it reveals "how the brain does it", naming the real circuit.
2. **The brain's house rules.** The player builds under the constraints
   evolution had, and each chapter adds one (§3). By chapter 4 the player may
   no longer set a weight by hand: they choose which *local rule* each synapse
   follows and what signals reach it, and the circuit has to organise itself.
3. **Everything has a timescale.** Every part carries a time constant, shown on
   a logarithmic ruler from 0.1 ms to days. Most puzzles are solved by choosing
   parts whose timescales combine correctly. No arithmetic is ever required.
4. **You only keep what you worked out.** After a solve, a short debrief asks
   the player to complete two or three statements about what they just saw.
   Completed statements go in the notebook and can be exported as flashcards.

Tone: an austere instrument panel (see `docs/mockups/a-builder.png`). Jobs come
from brain regions as dry client requests. Fidelity target is the 80/20:
qualitatively right mechanisms and right orders of magnitude, with simplified
models. It is a game first.

## 2. Play loop

1. Read the job card: client, required behaviour, the tests.
2. Build: drag cells onto the canvas; drag from one cell to another to make a
   synapse and pick its receptor, strength (1–3), and any options the level
   allows. Inputs and outputs are fixed nodes the level places.
3. Run tests. The scope shows spikes/voltages (or population rates), with a
   readout per test. A failed test gives a one-line, specific diagnosis.
4. On passing every test: score (cells, synapses, energy = spikes), the reveal
   card, newly unlocked parts, then the debrief statements.
5. Attempts are logged on the right, so the player sees their own path.

Two tiers of hint per level (a nudge, then the concept by name). Any part can
be inspected for its card: what it is, where it is found, its timescale.

## 3. House rules (the self-organisation constraints)

Shown in a panel; the editor enforces them and says which rule a refused action
broke. Each is introduced by the chapter in brackets. They are the working
assumptions of the preparation the player is in, good first approximations and
not laws: where the brain breaks one, a later level says so and makes a puzzle
of the exception (the basal ganglia's long-range inhibition in chapter 5 is
the main one).

- **Spikes only** (1). A cell's only output is all-or-none spikes; it can fire
  more or less often, never negatively.
- **Dale's principle** (2). A cell releases the same transmitter at all of its
  synapses, so in this game a cell is excitatory or inhibitory, never both.
  The sender chooses the chemical; the receptor decides what it does and how
  fast. (Real cells can co-release a second transmitter; the game gives each
  cell one.)
- **In cortex, long wires excite and inhibition is local** (3). Input lines
  from elsewhere are excitatory; to inhibit, excite a local interneuron.
  Spikes cost energy. (Mostly true of cortex. Subcortical nuclei break it.)
- **No one sets the weights** (4). A synapse can change only from what it can
  sense: its presynaptic activity, its postsynaptic activity, and broadcast
  chemicals. No error is delivered unless a real pathway carries it. Every new
  synapse starts at the same strength; the player chooses rules and routes
  signals, experience does the rest. Learning levels are tested with two
  different experiences on the same build, so nothing hard-wired can pass.
- **The genome cannot name every synapse** (5). The player wires populations by
  rule (who projects to whom), not cell by cell.
- **Modulators are broadcast and slow** (6). One small nucleus reaches
  widely, through slow receptors; drugs go everywhere too.

## 4. Chapters

About 30 levels. Level lists are starting points: chapter authors may change,
merge, reorder or replace levels if a better puzzle teaches the same idea. Each
level must have one main idea, a telling failure for the obvious build, and a
reveal that names the real thing. Chapters 1–2 are short on purpose; the weight
of the game is in 3–5.

**1. One cell** (spiking engine; rule: spikes only). A cell is a leaky bag with
a threshold; cell *types* are recipes of channels. The player adds channels to
a bare cell to get a required firing pattern, and each recipe becomes a palette
cell afterwards.
- Threshold and the all-or-none spike (tutorial for the interface).
- Temporal summation and the membrane time constant.
- Adaptation (Ca-activated K): the regular-spiking pyramidal cell.
- Keeping up with fast input (Kv3): the fast-spiking PV interneuron.
- Rebound burst on release from inhibition (T-type Ca): the thalamic relay cell.
- Firing with no input (HCN): a pacemaker.

**2. One synapse** (rule: Dale's principle). Receptors set speed and sign.
- Fast and slow excitation: AMPA versus NMDA.
- A veto: an excitatory line must silence a cell, so it needs an interneuron.
- NMDA as a coincidence detector (glutamate and depolarisation together).
- Synapses with short memory: depressing (signals a change) and facilitating
  (signals persistence).
- Slow inhibition: GABA-B.

**3. Motifs** (rule: long wires excite; energy). Small circuits of 3–10 cells.
- Feedforward inhibition: a narrow window for coincidence.
- Feedback inhibition: gain control, and the runaway without it.
- Lateral inhibition: winner-take-all.
- Gamma rhythm (PING): excitatory volley, then inhibitory volley; how long the
  inhibition lasts mostly sets the period (drive shifts it too).
- Half-centre oscillator: alternating left and right for swimming.
- Disinhibition: opening a gate with an inhibitory cell (VIP ⊣ SOM ⊣ pyramidal).
- Persistent activity: hold a cue for seconds and clear it on command.

**4. Learning** (rule: no one sets the weights). Weights start equal; the
player assigns plasticity rules and routes teaching signals; an "experience"
phase runs; tests run on what the circuit became.
- Hebb: pairing makes an association (and the LTP mechanism in the reveal:
  NMDA receptor, calcium, more AMPA receptors).
- Hebb alone runs away: add an opposing force (LTD, synaptic scaling).
- Spike-timing-dependent plasticity: order within ~20 ms matters.
- Hebbian feedforward plus anti-Hebbian lateral inhibition: two outputs learn
  different features instead of the same one (decorrelation).
- Three-factor learning: a dopamine burst decides which coincidences count.
- Inhibitory plasticity finds E/I balance without anyone tuning it.
- Wiring a map: a chemical gradient gives coarse order, correlated activity
  plus Hebb refines it; either alone fails.

**5. Canonical circuits** (rate engine; rule: wire populations by rule). Nodes
are now populations of thousands of cells, drawn as tiles; the scope shows
rates. Tonic baseline rates matter (some nuclei are always on).
- Balanced cortex: stay responsive over a tenfold range of input; the
  inhibition-stabilised network and its paradoxical response.
- Thalamus: relay when awake, gate during sleep (reticular nucleus).
- Basal ganglia: hold every action by default, release exactly one (direct
  pathway as a double negative; indirect and hyperdirect as brakes).
- Cerebellum: learn the timing of a response from an error signal (climbing
  fibre, LTD at parallel-fibre synapses, Purkinje cells inhibit the output).
- Hippocampus: store a pattern in one exposure and recall it from a fragment
  (recurrent CA3), and keep similar patterns apart (sparse dentate gyrus).

**6. Modulators and drugs** (rule: broadcast and slow). The circuit is mostly
given and something is wrong with it; the player's parts are modulatory
projections and drugs, by mechanism class (agonist, antagonist, reuptake
blocker, enzyme inhibitor, precursor, positive allosteric modulator, channel
blocker). A drug acts everywhere its target exists, so tests include side
effects.
- The sleep/wake switch: mutual inhibition flips; orexin stops it flickering.
- Dopamine and action: low dopamine jams the basal ganglia; routes to fix it.
- Runaway cortex: a GABA-A positive modulator versus a sodium-channel blocker.
- Serotonin reuptake blockade and the autoreceptor: serotonin rises at once,
  the cells that make it fall quiet, and firing recovers only as the
  autoreceptors adapt (what the player can see; no claim about mood).
- Opioids: disinhibition of dopamine cells, then tolerance and withdrawal as
  the system adapts.
- Adenosine, sleep pressure and caffeine.
- One target, four pathways: a D2 blocker helps one dopamine pathway and
  harms another.

## 5. Notebook and cards

Each level carries 2–4 statements, each one plain sentence with one or two
blanks and three or four options per blank. They must be things the level
actually showed. Before the statements, a level may run one **experiment**:
the player predicts what happens when one part of the brain's version is
removed or swapped, then sees the traces side by side; the observed dependency
is a card too. After a solve the player completes them; a wrong choice just
shakes and can be retried. The notebook screen lists completed statements by
chapter and exports them as a tab-separated file for Anki (question, answer,
tag `Biology::Neuro::FireTogether::ChN`). Card questions are short and
answerable in a few words. Nothing is exported that the player has not
completed.

## 6. Screens

- **Title / map**: chapters as rows of level chips (locked, open, solved),
  the house rules unlocked so far, notebook count.
- **Level**: three columns as in the mockup. Left: job card, house rules,
  parts. Centre: canvas above, scope below. Right: attempts, score, unlocked.
  A timescale ruler sits under the scope and marks the parts on the canvas.
- **Notebook**: statements by chapter, the parts encyclopaedia, export.

Some levels set a small behaviour view beside the scope (a swimming body
driven by left/right motor output, a withdrawal reflex) where it helps.

## 7. Technology

Plain ES modules, canvas/SVG, no framework, no bundler. `node --test` for the
engines and for every level (reference build passes, each listed wrong build
fails with its expected diagnosis). A small brute-force enumerator checks that
a level has no cheap solution that skips its idea. Headless Chromium for
screenshots and click-through checks. Saves in `localStorage`. Deterministic
simulation (seeded noise) so a build always scores the same.

## 8. Order of work

1. Engines, parts registry, level runner, and the interface shell (parallel).
2. Chapters 1–6 written and tuned against the real engines (parallel), with
   the interface gaining chapter-specific views.
3. Click-through of every level in the real page, accuracy review of all
   player-facing science, code review, fixes, publish.

If chapter 5 or 6 will not come good, the game ships without it.
