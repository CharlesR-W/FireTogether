# Fire Together

A browser puzzle game about how brains compute. Each level is a job card ("make
this cell fire only when both inputs arrive together", "keep this network from
running away") and a canvas. You build the circuit from cells, synapses,
channels, learning rules and, in the last chapter, drugs; a simulator runs the
tests; then the game tells you which real circuit you just built.

**Play:** https://charlesr-w.github.io/FireTogether/

## What is in it

38 levels in six chapters:

1. **One cell**: integration, thresholds, ion channels, bursting.
2. **One synapse**: fast and slow receptors, short-term depression and facilitation.
3. **Motifs**: feedforward and feedback inhibition, winner-take-all, gamma, a swimming rhythm, disinhibition, persistent activity.
4. **Learning**: Hebbian and spike-timing rules, three-factor rules, homeostasis, critical periods.
5. **Canonical circuits**: cortical balance, basal ganglia, thalamus, cerebellum, hippocampus.
6. **Modulators and drugs**: sleep switches, dopamine, tolerance and withdrawal, drug mechanism by class.

The design constraint throughout is the brain's own: spikes only, one
transmitter per cell, inhibition stays local, nobody sets the weights by hand,
and the genome cannot name every synapse. Each chapter adds one such house rule.

After a level you can run an experiment on your circuit (predict, then see the
traces) and fill in a few statements about what you saw. Those go to a notebook
that exports as Anki flashcards.

The models are simplified on purpose. It is a game: treat it as a map of the
ideas, and check anything that matters against a textbook.

## Running it locally

No build step. Serve the folder with any static server and open `index.html`.

```sh
npm test                           # engine, level and interface-logic tests
node scripts/ui-check.mjs --big    # plays every level in headless Chromium
node scripts/play.mjs --list       # play in the terminal
```

Useful URL parameters: `?unlock` (all levels open), `?level=3-4`, `?reset`.

## Layout

- `src/engine/`: two simulators behind one `simulate()` call (spiking cells for chapters 1 to 4, firing-rate populations for 5 and 6) and the parts catalogue.
- `src/levels/`: one file per chapter.
- `src/game/`: validation, scoring, saves, flashcards.
- `src/ui/`, `styles/`: the interface.
- `docs/`: the interface contract and the brief the level authors worked from.
