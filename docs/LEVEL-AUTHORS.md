# Writing a chapter

For the six chapter authors. Read `CLAUDE.md`, `DESIGN.md`, `docs/INTERFACES.md`
and the header comment of your engine (`src/engine/spiking.js` or `rate.js`)
first. The three proof levels (`3-4` in `ch3.js`, `5-3` in `ch5.js`, `6-2` in
`ch6.js`) show the format in use.

## Who this is for

One player: a physicist/ML researcher who knows neuroscience vocabulary but
wants working intuition, and who will turn the notebook into Anki cards. They
asked for the functional view (what a circuit is *for*), the constraints under
which brains organise themselves, a feel for timescales and orders of
magnitude, and no calculations. Accuracy target is the 80/20: mechanisms
qualitatively right, numbers right to the order of magnitude, simplifications
allowed but never a false statement on a card. It is meant to be a charming
game, so keep the text dry, short and a little wry; clients are brain regions
sending terse job requests.

## What makes a level good

1. **One idea.** If you cannot say what the player will know afterwards in one
   sentence, split or cut the level.
2. **The job says what, never how.** Behaviour and tests only.
3. **A telling failure.** The first thing a sensible player tries should fail
   in a way that shows what is missing, and `fail.text` should describe what
   happened and point at the gap without naming the answer. List these builds
   in `wrong` with their `failId`.
4. **Not multiple choice in disguise.** A palette with one plausible part gives
   the answer away. Prefer discrimination problems: the same build must do two
   or three different things under different stimuli (burst after long
   inhibition, nothing after brief inhibition, ordinary firing to drive), so
   the player has to understand the part and not just find it. Reusing one
   palette across neighbouring levels helps.
5. **Robust, not fiddly.** The reference must pass with clear margins, and a
   build with the right idea and neighbouring strengths should usually pass
   too. Where strength matters, the failure text says "right idea, too weak"
   (or strong). Run `node scripts/enumerate.mjs <id>` where it applies: no
   cheap build that skips the idea may pass, and more than one sensible build
   should. The interface's default strength for a new synapse is 2.
6. **Fast.** All tests of a level run synchronously in the browser on every
   click of Run: keep a level's total under about 1.5 s (learning levels 3 s).
7. **Learning levels (chapter 4, and any level with plasticity).** Use the
   `weights` rule so no strength can be chosen. Test the same build after two
   *different* experiences that demand different outcomes (cue A paired in one
   test, cue B in the other), and include a probe the training never showed,
   so nothing hard-wired passes. Show the weight traces in the scope.
8. **Self-organisation is a theme the player cares about.** Where a level can
   make the point that the circuit found its own settings from local signals
   (balance, scaling, maps, decorrelation), say so in the reveal.

## Text

- `job`: two or three sentences. `hints`: a nudge, then the concept by name.
- `reveal`: three or four sentences naming the real circuit, where it lives,
  what it is for, and, where there is a good one, the classic experiment or
  person in a clause (Hodgkin and Huxley's squid axon, Loewi's two hearts,
  Bliss and Lømo, Hubel and Wiesel, Schultz's dopamine recordings, Marr and
  Albus, patient H.M., Sherrington, Eccles, Katz...). Say plainly where the
  game simplifies ("real cells can co-release...").
- `notebook`: 2–4 statements per level, each one plain sentence with one or
  two blanks and 3–4 options. Only what this level actually showed on the
  scope or stated in its reveal. The `card` is a short question with an answer
  of a few words; a timescale or order of magnitude makes a good card ("How
  long does a GABA-A current last? ~10 ms"). No card may depend on game-only
  details (strength numbers, part names invented for the game).
- `experiment` (INTERFACES §5): one per level where there is a good one. Alter
  the reference by removing or swapping one part; the player predicts, then
  sees both traces. Choose experiments whose result is a fact about brains
  ("without the inhibitory cell the window widens to ~20 ms").
- Part cards (in `src/engine/parts/*.js`) are read in the encyclopaedia: check
  those your chapter introduces, and fix or fill them.
- British spelling. No arithmetic asked of the player.

## Science notes that apply to several chapters

- Dale's principle in the game means one transmitter per cell; say "in this
  game" when it matters. The receptor, not the transmitter, sets the effect.
- "Long wires excite, inhibition is local" is a cortical rule of thumb. The
  basal ganglia and cerebellum (Purkinje cells) break it, and say so.
- Gamma (PING): pyramidal volley first, inhibitory volley a few ms later; the
  duration of inhibition mostly sets the period, and drive moves it too.
- Dopamine is "broadcast" compared with a point-to-point synapse, but do not
  say it is uniform or imprecise in time.
- Do not claim that autoreceptor adaptation explains why antidepressants take
  weeks; the level shows the acute fall in firing and its recovery, no more.
- Game time is compressed for learning and adaptation; the card always gives
  the real timescale.

## Working in a shared tree

- You own `src/levels/ch<N>.js` (and may add `src/levels/lib/ch<N>-*.js`, and
  new view files `src/ui/views/<id>.js` following `views/swim.js`).
- Other authors are tuning levels against the same engine right now. In engine
  and parts files make **additive, opt-in** changes only: a new option, a new
  part, a new measure. Never change an existing default, constant, or the
  meaning of a field; if a default is wrong for you, override it per node or
  edge in your level. Use small `Edit`s, never rewrite a shared file, and run
  the whole of `npm test` after any engine edit.
- Other chapters may import your exports; keep existing export names working.
- No state-changing `git`. No subagents: do the work yourself.
- Check: `npm test 2>&1 | squeeze` (the generic test runs every level's
  reference and wrong builds), then look at each of your levels in the real
  page: `node scripts/ui-check.mjs --only <id>` if that flag exists, otherwise
  `node scripts/shot.mjs "http://firetogether-495004.localhost:8771/index.html?level=<id>&unlock&ref" shots/<id>.png`
  and read the screenshot. Fix layouts where nodes or labels collide.

## Report when done

The list of levels (id, title, idea, one line each); what each telling failure
is; enumerator findings; anything you changed in shared files; any level you
are not happy with and why; and any claim on a card you are less than sure of.
