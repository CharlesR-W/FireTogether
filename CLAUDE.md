# Fire Together

A neuroscience circuit-building puzzle game. Read `DESIGN.md` (what and why)
and `docs/INTERFACES.md` (contracts) before changing anything.

- Static site: plain ES modules, no build step, no framework, no dependencies
  at run time. An always-on local server serves this folder at
  `http://firetogether-495004.localhost:8771/index.html` (ES modules need http,
  so use that URL, never `file://`, and never start a server).
- Tests: `npm test` (`node --test test/`). Keep them fast (whole suite under a
  minute). Pipe noisy output through `squeeze`.
- Screenshots: `node scripts/shot.mjs <url> <out.png> [js] [waitMs]` (env `W`,
  `H` set the viewport). Write shots to `shots/` (git-ignored).
- Screen sizes: 960x470 CSS px is the primary size (the author's laptop);
  1366x768 and 1920x1080 must also work. The page never scrolls at any of them.
- Interface check: `node scripts/ui-check.mjs` (960x470 and 1366x768; `--big`
  adds 1920x1080; `--only 3-4`, `--size WxH` for a quick look). It needs the
  local server above. The DOM hooks it relies on are listed in
  `docs/INTERFACES.md` section 7; keep them when changing the interface.
- Several agents work in this tree at once. Stay inside the files your brief
  gives you. In shared files make additive edits only, and never change an
  existing default or the meaning of an existing field. Do not run `git`
  commands that change state (no commit, stash, checkout, reset); the
  coordinator commits.
- Simulation must be deterministic and run in both Node and the browser.
- Player-facing text: plain words, British spelling, short sentences.
- Spoilers: `reference` builds, `test/` and `scripts/` hold solutions.
