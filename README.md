# Truth or Lie?

[![ci](https://github.com/jeffclimbsbikes/truthorlie/actions/workflows/ci.yml/badge.svg)](https://github.com/jeffclimbsbikes/truthorlie/actions/workflows/ci.yml)

A phone-first bluffing game for 2 to 8 players. One player draws a secret card
and either tells the truth about it or lies; everyone else has to guess which.
No accounts, no database, no dependencies: one small Node server and a static
front end.

<p>
  <img src="docs/screenshots/lobby.png" width="150" alt="Online lobby with three players and card modes">
  <img src="docs/screenshots/handoff.png" width="150" alt="Pass and play handoff: just the next player's name">
  <img src="docs/screenshots/armed.png" width="150" alt="The Teller's card with the Lie button armed">
  <img src="docs/screenshots/guess.png" width="150" alt="A Guesser picks truth or lie">
  <img src="docs/screenshots/reveal.png" width="150" alt="Reveal with each guesser's result">
</p>

## How a round works

1. The **Teller** sees a secret card (everyone else sees nothing).
2. The Teller secretly picks **Truth** or **Lie**, then says it out loud: read or
   describe the card honestly, or bluff with something different.
3. Every other player is a **Guesser** and calls it: truth or lie?
4. The card is revealed. Each Guesser who called it right scores 1 point; the
   Teller scores 1 point for every Guesser they fooled.
5. The Teller role passes to the next seat, in order, and wraps around. A rematch
   starts with the next seat.

**Winning.** Pick a target score (5, 10, 15, 20, or endless). The first player to
reach it wins. A round can award several points at once, so if two or more players
share the top score at or above the target, nobody has won yet: keep playing rounds
until exactly one player is ahead.

The Teller can draw a different card before locking in. Cards don't repeat
until a whole pool has been used.

## Double-tap to lock in

Every Truth/Lie choice, for the Teller and for each Guesser, in every mode, works
the same way: tap a button to **arm** it (it grows and glows and says "Tap again
to lock in"), then tap the **same button again** to commit. Tapping the other
button switches the armed choice. An armed button disarms itself after 4 seconds
or when you do anything else. The committing tap has to come at least 150 ms
after the first, so an accidental double-click does nothing. The buttons use
`aria-pressed`, hold-to-repeat on the keyboard is ignored, and a screen reader
announces what is armed. There are no separate confirm screens.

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
  invite link; up to 7 more join from their own phones (the lobby shows who is in;
  anyone can start once there are at least two). Nobody can join after the game
  starts, but players can reconnect to their seat. State syncs over Server-Sent
  Events, and each player only ever receives what they are allowed to see:
  guessers never see the card, the Teller's choice, or each other's guesses until
  the reveal. Rooms are kept on the server for 14 days after last use. Rooms
  saved by older (two-player) versions are migrated when the server starts.
- **Pass and play**: everyone shares one phone. Add or remove names (2 to 8)
  before starting. Whenever the phone must change hands the whole screen goes
  blank except for one big button, "I'm Diana", with a small hint saying who to
  pass it to. Nothing secret is shown until that tap: not the card, not the
  Teller's choice, not the previous guesser's pick. The sequence is Teller, each
  Guesser in turn, then a "Show everyone" screen for the reveal.

## Run it locally

Requires Node 20 or newer. No `npm install` needed.

```sh
DATA_DIR=./.data PORT=8000 node server.js      # or: npm start
```

Open http://localhost:8000. To try online mode, open it in several browser
windows (or normal and private windows) so they get different player ids.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8000` | Port to listen on (all interfaces) |
| `DATA_DIR` | `/data` | Where `rooms.json` and `custom.json` (your own cards) are written; must be writable |

```sh
npm test      # rules, deck and server API tests (node:test)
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
public/game.js     shared rules (state machine, scoring, double-tap logic, old-state migration, card drawing); used by server and browser
public/deck.js     built-in object / fact / action / about-me / would-you-rather cards
public/pictures.js picture deck metadata (points at public/pics/)
public/app.js      the whole client UI (online rooms, pass and play, card editor)
public/pics/       bundled photos (see CREDITS.md)
tests/             rules, deck and server API tests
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
