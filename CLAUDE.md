# Fire Together

A neuroscience circuit-building puzzle game. Read `DESIGN.md` (what and why)
and `docs/INTERFACES.md` (contracts) before changing anything.

- Static site: plain ES modules, no build step, no framework, no dependencies
  at run time. It is served locally at `http://firetogether.localhost:8771/index.html`
  if that responds; otherwise use `file://` only for screenshots of static
  pages (ES modules need http: use the URL above).
- Tests: `npm test` (`node --test test/`). Keep them fast (whole suite under a
  minute). Pipe noisy output through `squeeze`.
- Screenshots: `node scripts/shot.mjs <url> <out.png> [js] [waitMs]` (env `W`,
  `H` set the viewport). Write shots to `shots/` (git-ignored).
- Several agents work in this tree at once. Stay inside the files your brief
  gives you. In shared files make additive edits only, and never change an
  existing default or the meaning of an existing field. Do not run `git`
  commands that change state (no commit, stash, checkout, reset); the
  coordinator commits.
- Simulation must be deterministic and run in both Node and the browser.
- Player-facing text: plain words, British spelling, short sentences.
- Spoilers: `reference` builds, `test/` and `scripts/` hold solutions.
