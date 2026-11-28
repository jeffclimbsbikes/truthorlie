# AGENTS.md

Instructions for coding agents working in this repository. `CLAUDE.md` is a
symlink to this file.

## What this is

Truth or Lie?, a phone-first bluffing game for 2 to 8 players. A dependency-free Node
server (`server.js`) serves the static client in `public/` and runs online
rooms over Server-Sent Events. `public/game.js` holds the rules and is shared
by the server and the browser (pass and play). `README.md` has the full picture.

## Working rules

- Run locally: `DATA_DIR=./.data node server.js` (port 8000, or set `PORT`). Never
  point `DATA_DIR` at a real deployment's data.
- Before declaring work done: `npm test`, and `node --check` on `server.js` and
  every `public/*.js` (CI does both, then starts the server and hits `/api/health`).
- Keep it dependency-free (no npm packages, no build step). Game rules belong in
  `public/game.js` and need a test in `tests/`.
- Changes go through a branch and a PR to `main`. Actions in
  `.github/workflows` are pinned to commit SHAs.
- Deploy only from `main`, with the owner's deployment tooling. Never copy files
  into a live deployment by hand, and never touch its `data/` directory
  (`rooms.json`, `custom.json`) or `.env`.
- Never commit `data/`, `.data/`, `.env` or secrets. Photos in `public/pics/` are
  Unsplash-licensed: keep `CREDITS.md` in step when adding or removing any.
