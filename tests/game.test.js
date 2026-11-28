const test = require('node:test');
const assert = require('node:assert');
const Game = require('../public/game.js');
const DECK = require('../public/deck.js');
const PICS = require('../public/pictures.js');

const all = Game.allCards(DECK, PICS, []);
const draw = (st, used = []) => (modes) => Game.drawFrom(all, modes, used, () => 0);

function started(modes) {
  const st = Game.newState();
  st.players = [{ name: 'A' }, { name: 'B' }];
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
