# Truth or Lie?

[![ci](https://github.com/jeffclimbsbikes/truthorlie/actions/workflows/ci.yml/badge.svg)](https://github.com/jeffclimbsbikes/truthorlie/actions/workflows/ci.yml)

A phone-first bluffing game for two. One player draws a secret card and
either tells the truth about it or lies; the other has to guess which. No
accounts, no database, no dependencies: one small Node server and a static
front end.

<p>
  <img src="docs/screenshots/lobby.png" width="190" alt="Lobby with room code and card modes">
  <img src="docs/screenshots/choose.png" width="190" alt="The Teller's secret card">
  <img src="docs/screenshots/guess.png" width="190" alt="The Guesser picks truth or lie">
  <img src="docs/screenshots/reveal.png" width="190" alt="Reveal and score">
</p>

## How a round works

1. The **Teller** sees a secret card (the Guesser sees nothing).
2. The Teller secretly picks **Truth** or **Lie**, then says it out loud: read or
   describe the card honestly, or bluff with something different.
3. The **Guesser** calls it: truth or lie?
4. The card is revealed. A right call scores a point for the Guesser, a fooled
   Guesser scores a point for the Teller.
5. Roles swap. First to the target score (5, 10, 15, 20, or endless) wins; a
   rematch swaps who starts.

The Teller can draw a different card before locking in. Cards don't repeat
until a whole pool has been used.

## Card types

| Type | What you do |
|---|---|
| Pictures | Describe a photo (97 bundled photos), or describe one that isn't there |
| Objects | Say "My card is..." or name a different object |
| Facts | Read a weird-but-true fact, or twist it |
| Actions | Do something silly, or invent a different silly thing |
| About me | Answer a question about yourself honestly, or fake it |
| Would you rather | Give your real pick, or claim the other one |
| Our cards | Cards you write yourselves (shared by everyone in the game, saved on the server) |

Mix and match any combination before a game or between rounds.

## Online rooms vs pass and play

- **Online room**: one player creates a room and shares the 4-letter code or
  invite link; the other joins from their own phone. State syncs over
  Server-Sent Events, and each player only ever receives what they are allowed
  to see. Rooms are kept on the server for 14 days after last use.
- **Pass and play**: both players share one phone. The game runs entirely in
  the browser, with a hand-over screen between Teller and Guesser.

## Run it locally

Requires Node 20 or newer. No `npm install` needed.

```sh
DATA_DIR=./.data PORT=8000 node server.js      # or: npm start
```

Open http://localhost:8000. To try online mode, open it in two browser windows
(or one normal and one private window) so they get different player ids.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8000` | Port to listen on (all interfaces) |
| `DATA_DIR` | `/data` | Where `rooms.json` and `custom.json` (your own cards) are written; must be writable |

```sh
npm test      # rules and deck tests (node:test)
```

## Docker

```sh
docker build -t truthorlie .
docker run --rm -p 8000:8000 -v truthorlie-data:/data truthorlie
```

The image is `node:22-alpine`, runs as an unprivileged user and expects a
writable `/data`. `compose.yaml` is written for the author's own container
host (it carries router labels for that host); for plain Docker Compose,
replace its `labels` with `ports: ["8000:8000"]`.

## Project layout

```
server.js          HTTP server: static files, JSON API, SSE rooms, persistence
public/game.js     shared rules (state machine, card drawing); used by server and browser
public/deck.js     built-in object / fact / action / about-me / would-you-rather cards
public/pictures.js picture deck metadata (points at public/pics/)
public/app.js      the whole client UI (online rooms, pass and play, card editor)
public/pics/       bundled photos (see CREDITS.md)
tests/             rules and deck tests
docs/screenshots/  the images above
```

API in brief: `POST /api/rooms`, `POST /api/rooms/:code/join`,
`GET /api/rooms/:code/events?pid=` (SSE), `POST /api/rooms/:code/action`,
`GET|POST|DELETE /api/custom`, `GET /api/health`.

## Deploying

Deploy from `main` only, with whatever infrastructure its owner runs; the app
is a single container with one writable data directory. Never copy files into a
live deployment by hand and never overwrite its data directory. Contributor
notes for coding agents are in [AGENTS.md](AGENTS.md).

## Credits and licence

Code: [MIT](LICENSE) (c) 2026 Jeff Aronhalt. Photos in `public/pics/` are from
[Unsplash](https://unsplash.com) via [Lorem Picsum](https://picsum.photos) under the
[Unsplash License](https://unsplash.com/license) and are not covered by the MIT
licence; photographers are listed in [CREDITS.md](CREDITS.md).
