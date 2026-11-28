const test = require('node:test');
const assert = require('node:assert');
const Game = require('../public/game.js');
const DECK = require('../public/deck.js');
const PICS = require('../public/pictures.js');

const all = Game.allCards(DECK, PICS, []);
const draw = (st, used = []) => (modes) => Game.drawFrom(all, modes, used, () => 0);

function started(modes, n = 2) {
  const st = Game.newState();
  st.players = Array.from({ length: n }, (_, i) => ({ name: 'ABCDEFGH'[i] }));
  st.scores = st.players.map(() => 0);
  if (modes) st.modes = modes;
  assert.strictEqual(Game.apply(st, 0, { type: 'start' }, draw(st)), null);
  return st;
}

test('deck: every card has a known category, text and unique id', () => {
  const ids = new Set();
  for (const c of all) {
    assert.ok(Game.MODES.includes(c.c), `category ${c.c}`);
    assert.ok(c.t && c.e, 'text and emoji');
    assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
    ids.add(c.id);
  }
});

test('a round: teller locks, guesser guesses, correct guess scores the guesser', () => {
  const st = started();
  assert.strictEqual(st.phase, 'choose');
  assert.ok(Game.apply(st, 1, { type: 'lock', choice: 'lie' }, draw(st)), 'guesser cannot lock');
  assert.strictEqual(Game.apply(st, 0, { type: 'lock', choice: 'lie' }, draw(st)), null);
  assert.strictEqual(st.phase, 'guess');
  assert.strictEqual(Game.apply(st, 1, { type: 'guess', guess: 'lie' }, draw(st)), null);
  assert.deepStrictEqual(st.scores, [0, 1]);
  assert.strictEqual(st.phase, 'reveal');
});

test('a wrong guess scores the teller, and the next round swaps roles', () => {
  const st = started();
  Game.apply(st, 0, { type: 'lock', choice: 'truth' }, draw(st));
  Game.apply(st, 1, { type: 'guess', guess: 'lie' }, draw(st));
  assert.deepStrictEqual(st.scores, [1, 0]);
  assert.strictEqual(Game.apply(st, 0, { type: 'next' }, draw(st)), null);
  assert.strictEqual(st.teller, 1);
  assert.strictEqual(st.round, 2);
});

test('reaching the target ends the game', () => {
  const st = started();
  st.target = 1;
  Game.apply(st, 0, { type: 'lock', choice: 'truth' }, draw(st));
  Game.apply(st, 1, { type: 'guess', guess: 'lie' }, draw(st));
  assert.strictEqual(st.winner, 0);
  assert.ok(Game.apply(st, 0, { type: 'next' }, draw(st)));
});

test('view hides the card and the choice from the guesser', () => {
  const st = started();
  Game.apply(st, 0, { type: 'lock', choice: 'lie' }, draw(st));
  const v = Game.view(st, 1);
  assert.strictEqual(v.card, null);
  assert.strictEqual(v.choice, null);
  assert.ok(Game.view(st, 0).card);
});

test('drawFrom respects modes and does not repeat until the pool is used up', () => {
  const used = [];
  const seen = new Set();
  const pool = all.filter((c) => c.c === 'wyr').length;
  let n = 0;
  const rand = (len) => (n++ * 7) % len;
  for (let i = 0; i < pool; i++) {
    const c = Game.drawFrom(all, ['wyr'], used, rand);
    assert.strictEqual(c.c, 'wyr');
    assert.ok(!seen.has(c.id));
    seen.add(c.id);
  }
  assert.ok(Game.drawFrom(all, ['wyr'], used, rand));
  assert.strictEqual(Game.drawFrom(all, ['custom'], [], () => 0), null);
});

const lock = (st, c) => assert.strictEqual(Game.apply(st, st.teller, { type: 'lock', choice: c }, draw(st)), null);
const guess = (st, seat, g) => Game.apply(st, seat, { type: 'guess', guess: g }, draw(st));
const next = (st) => assert.strictEqual(Game.apply(st, 0, { type: 'next' }, draw(st)), null);

test('players: 2 to 8 are required to start', () => {
  const st = Game.newState();
  st.players = [{ name: 'A' }];
  st.scores = [0];
  assert.ok(Game.apply(st, 0, { type: 'start' }, draw(st)));
  assert.strictEqual(Game.MIN_PLAYERS, 2);
  assert.strictEqual(Game.MAX_PLAYERS, 8);
});

test('teller rotates through every seat in order and wraps', () => {
  const st = started(null, 4);
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push(st.teller);
    lock(st, 'truth');
    for (const g of Game.pending(st)) guess(st, g, 'truth');
    next(st);
  }
  assert.deepStrictEqual(seen, [0, 1, 2, 3, 0, 1]);
  assert.strictEqual(st.round, 7);
});

test('guessers commit independently; the round resolves after the last one', () => {
  const st = started(null, 3);
  lock(st, 'lie');
  assert.deepStrictEqual(Game.pending(st), [1, 2]);
  assert.ok(guess(st, 0, 'lie'), 'teller cannot guess');
  assert.strictEqual(guess(st, 2, 'lie'), null);
  assert.strictEqual(st.phase, 'guess');
  assert.ok(guess(st, 2, 'truth'), 'a locked guess cannot be changed');
  assert.deepStrictEqual(Game.pending(st), [1]);
  assert.strictEqual(guess(st, 1, 'truth'), null);
  assert.strictEqual(st.phase, 'reveal');
});

test('scoring: each right guesser +1, the teller +1 per guesser fooled', () => {
  const st = started(null, 4);
  lock(st, 'lie');
  guess(st, 1, 'lie');
  guess(st, 2, 'truth');
  guess(st, 3, 'truth');
  assert.deepStrictEqual(st.scores, [2, 1, 0, 0]);
  assert.deepStrictEqual(st.history[0].gains, [2, 1, 0, 0]);
  assert.deepStrictEqual(st.history[0].guesses, { 1: 'lie', 2: 'truth', 3: 'truth' });
});

test('scoring: nobody fooled gives every guesser a point and the teller none', () => {
  const st = started(null, 3);
  lock(st, 'truth');
  guess(st, 1, 'truth');
  guess(st, 2, 'truth');
  assert.deepStrictEqual(st.scores, [0, 1, 1]);
});

test('target: the first unique leader at or above it wins; a tie plays on', () => {
  const st = started(null, 3);
  st.target = 2;
  lock(st, 'lie');
  guess(st, 1, 'truth');
  guess(st, 2, 'truth');
  assert.deepStrictEqual(st.scores, [2, 0, 0]);
  assert.strictEqual(st.winner, 0);
  assert.ok(Game.apply(st, 0, { type: 'next' }, draw(st)), 'game over');

  const t = started(null, 3);
  t.target = 2;
  t.scores = [1, 1, 0];
  lock(t, 'lie');
  guess(t, 1, 'truth');
  guess(t, 2, 'lie');
  assert.deepStrictEqual(t.scores, [2, 1, 1]);
  assert.strictEqual(t.winner, 0);

  const u = started(null, 3);
  u.target = 2;
  u.scores = [0, 2, 0];
  u.teller = 0;
  lock(u, 'lie');
  guess(u, 1, 'lie');
  guess(u, 2, 'truth');
  assert.deepStrictEqual(u.scores, [1, 3, 0]);
  assert.strictEqual(u.winner, 1);

  const v = started(null, 3);
  v.target = 2;
  v.scores = [1, 1, 0];
  lock(v, 'truth');
  guess(v, 1, 'truth');
  guess(v, 2, 'lie');
  assert.deepStrictEqual(v.scores, [2, 2, 0]);
  assert.strictEqual(v.winner, null);
  assert.ok(Game.tied(v));
  next(v);
  assert.strictEqual(v.teller, 1);
});

test('endless mode never produces a winner', () => {
  const st = started(null, 3);
  st.target = 0;
  st.scores = [50, 0, 0];
  lock(st, 'lie');
  guess(st, 1, 'truth');
  guess(st, 2, 'truth');
  assert.strictEqual(st.winner, null);
});

test('rematch resets scores and rotates the starter', () => {
  const st = started(null, 3);
  lock(st, 'truth');
  guess(st, 1, 'truth');
  guess(st, 2, 'lie');
  assert.strictEqual(Game.apply(st, 0, { type: 'rematch' }, draw(st)), null);
  assert.deepStrictEqual(st.scores, [0, 0, 0]);
  assert.strictEqual(st.teller, 1);
  assert.strictEqual(st.history.length, 0);
});

test('next with a stale round number is a harmless no-op', () => {
  const st = started(null, 2);
  lock(st, 'truth');
  guess(st, 1, 'truth');
  next(st);
  assert.strictEqual(Game.apply(st, 0, { type: 'next', round: 1 }, draw(st)), null);
  assert.strictEqual(st.round, 2);
  assert.strictEqual(st.phase, 'choose');
});

test('view hides the card, the choice and other players guesses until the reveal', () => {
  const st = started(null, 3);
  lock(st, 'lie');
  guess(st, 1, 'truth');
  const v2 = Game.view(st, 2);
  assert.strictEqual(v2.card, null);
  assert.strictEqual(v2.choice, null);
  assert.deepStrictEqual(v2.guesses, {});
  assert.deepStrictEqual(v2.guessed, [1]);
  assert.deepStrictEqual(Game.view(st, 1).guesses, { 1: 'truth' });
  assert.ok(Game.view(st, 0).card);
  assert.deepStrictEqual(Game.view(st, 0).guesses, {});
});

test('double tap: first tap arms, second distinct tap on the same choice commits', () => {
  let r = Game.tap(null, 'truth', 1000);
  assert.strictEqual(r.commit, false);
  assert.deepStrictEqual(r.arm, { choice: 'truth', at: 1000 });
  const same = Game.tap(r.arm, 'truth', 1000 + Game.MIN_GAP_MS);
  assert.strictEqual(same.commit, true);
  assert.strictEqual(same.arm, null);
});

test('double tap: a too-fast second tap (accidental double-click) does not commit', () => {
  const armed = Game.tap(null, 'lie', 1000).arm;
  const r = Game.tap(armed, 'lie', 1000 + Game.MIN_GAP_MS - 1);
  assert.strictEqual(r.commit, false);
  assert.strictEqual(r.arm, armed);
});

test('double tap: tapping the other button switches the armed choice', () => {
  const armed = Game.tap(null, 'truth', 1000).arm;
  const r = Game.tap(armed, 'lie', 1500);
  assert.strictEqual(r.commit, false);
  assert.deepStrictEqual(r.arm, { choice: 'lie', at: 1500 });
  assert.strictEqual(Game.tap(r.arm, 'lie', 2000).commit, true);
});

test('double tap: arming expires', () => {
  const armed = Game.tap(null, 'truth', 1000).arm;
  const r = Game.tap(armed, 'truth', 1000 + Game.ARM_MS);
  assert.strictEqual(r.commit, false);
  assert.deepStrictEqual(r.arm, { choice: 'truth', at: 1000 + Game.ARM_MS });
});

test('migrate: an old two-seat game in the guess phase keeps working', () => {
  const old = {
    players: [{ name: 'Jeff' }, { name: 'Diana' }], scores: [3, 4], round: 8, teller: 1, starter: 0, phase: 'guess',
    card: all[0], choice: 'lie', guess: null, target: 10, winner: null, modes: ['fact'],
    history: [{ round: 7, teller: 0, card: all[1], choice: 'truth', guess: 'lie', point: 0 }],
  };
  const st = Game.migrate(JSON.parse(JSON.stringify(old)));
  assert.deepStrictEqual(st.scores, [3, 4]);
  assert.deepStrictEqual(st.guesses, {});
  assert.strictEqual('guess' in st, false);
  assert.deepStrictEqual(st.history[0].guesses, { 1: 'lie' });
  assert.deepStrictEqual(st.history[0].gains, [1, 0]);
  assert.strictEqual(guess(st, 0, 'lie'), null);
  assert.strictEqual(st.phase, 'reveal');
  assert.deepStrictEqual(st.scores, [4, 4]);
});

test('migrate: an old lobby with an empty second seat, and junk, never throws', () => {
  const lobby = Game.migrate({ players: [{ name: 'A' }, null], scores: [0, 0], phase: 'lobby' });
  assert.strictEqual(lobby.players.length, 1);
  assert.deepStrictEqual(lobby.scores, [0]);
  for (const junk of [null, undefined, 5, 'x', [], {}, { players: 'no', phase: 'reveal' }, { players: [{}], phase: 'guess' }]) {
    const st = Game.migrate(junk);
    assert.ok(Array.isArray(st.players) && Array.isArray(st.scores) && st.scores.length === st.players.length);
  }
});

test('migrate: an old reveal keeps its single guess', () => {
  const st = Game.migrate({ players: [{ name: 'A' }, { name: 'B' }], scores: [0, 1], teller: 0, phase: 'reveal', guess: 'lie', choice: 'lie', card: all[0], history: [] });
  assert.deepStrictEqual(st.guesses, { 1: 'lie' });
});
