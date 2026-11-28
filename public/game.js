// Shared game rules: used by the server (online rooms) and the browser (pass & play).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Game = factory();
})(this, function () {
  const TARGETS = [0, 5, 10, 15, 20];
  // Card modes. 'custom' = the couple's own cards; the rest are built-in categories.
  const MODES = ['picture', 'object', 'fact', 'action', 'about', 'wyr', 'custom'];
  const NO_CARDS = 'No cards in the chosen modes yet. Add your own cards or pick another mode.';

  function newState() {
    return {
      players: [null, null], // {name}
      scores: [0, 0],
      round: 0,
      teller: 0,
      starter: 0,
      phase: 'lobby', // lobby | choose | guess | reveal
      card: null,
      choice: null, // 'truth' | 'lie'
      guess: null,
      history: [],
      target: 10, // 0 = endless
      winner: null, // seat that won the game
      modes: MODES.slice(), // which kinds of cards to draw
    };
  }

  function beginRound(st, card) {
    st.card = card;
    st.choice = null;
    st.guess = null;
    st.phase = 'choose';
  }

  // Returns an error string, or null on success. `seat` is the acting player (0/1).
  // `draw(modes)` returns a card or null when no card matches.
  function apply(st, seat, a, draw) {
    const isTeller = seat === st.teller;
    if (!Array.isArray(st.modes) || !st.modes.length) st.modes = MODES.slice();
    const pick = () => draw(st.modes);
    let card;
    switch (a && a.type) {
      case 'start':
        if (st.phase !== 'lobby') return 'The game has already started';
        if (!st.players[0] || !st.players[1]) return 'Waiting for the second player';
        card = pick();
        if (!card) return NO_CARDS;
        st.round = 1;
        st.teller = st.starter;
        beginRound(st, card);
        return null;
      case 'redraw':
        if (st.phase !== 'choose' || !isTeller) return 'Only the Teller can draw a new card now';
        card = pick();
        if (!card) return NO_CARDS;
        st.card = card;
        return null;
      case 'lock':
        if (st.phase !== 'choose' || !isTeller) return 'Only the Teller can lock a choice now';
        if (a.choice !== 'truth' && a.choice !== 'lie') return 'Pick truth or lie';
        st.choice = a.choice;
        st.phase = 'guess';
        return null;
      case 'guess': {
        if (st.phase !== 'guess' || isTeller) return 'Only the Guesser can guess now';
        if (a.guess !== 'truth' && a.guess !== 'lie') return 'Pick truth or lie';
        st.guess = a.guess;
        const guesser = 1 - st.teller;
        const pointTo = st.guess === st.choice ? guesser : st.teller;
        st.scores[pointTo]++;
        st.history.push({
          round: st.round, teller: st.teller, card: st.card,
          choice: st.choice, guess: st.guess, point: pointTo,
        });
        if (st.history.length > 200) st.history.shift();
        st.phase = 'reveal';
        if (st.target && st.scores[pointTo] >= st.target) st.winner = pointTo;
        return null;
      }
      case 'next':
        if (st.phase !== 'reveal') return 'Finish this round first';
        if (st.winner !== null) return 'The game is over — start a rematch';
        card = pick();
        if (!card) return NO_CARDS;
        st.round++;
        st.teller = 1 - st.teller;
        beginRound(st, card);
        return null;
      case 'rematch':
        if (st.phase === 'lobby') return 'The game has not started yet';
        card = pick();
        if (!card) return NO_CARDS;
        st.scores = [0, 0];
        st.history = [];
        st.winner = null;
        st.starter = 1 - st.starter;
        st.round = 1;
        st.teller = st.starter;
        beginRound(st, card);
        return null;
      case 'modes': {
        if (!Array.isArray(a.modes)) return 'Pick at least one mode';
        const m = MODES.filter((x) => a.modes.includes(x));
        if (!m.length) return 'Pick at least one mode';
        st.modes = m;
        return null;
      }
      case 'target': {
        const t = Number(a.target);
        if (!TARGETS.includes(t)) return 'Bad target';
        st.target = t;
        if (st.winner === null && t && st.phase === 'reveal') {
          const s = st.scores[0] >= t ? 0 : st.scores[1] >= t ? 1 : null;
          if (s !== null) st.winner = s;
        }
        return null;
      }
      default:
        return 'Unknown action';
    }
  }

  // Build the full card list (built-in + pictures + custom) with stable ids.
  function allCards(deck, pics, custom) {
    return deck.map((c, i) => ({ id: 'b' + i, ...c }))
      .concat(pics.map((c) => ({ id: 'p:' + c.img, ...c })))
      .concat((custom || []).map((c) => ({ ...c, id: 'c' + c.id, custom: true })));
  }
  // Pick a random card matching `modes`, avoiding repeats until that pool is used up.
  // `used` is an array of card ids that gets updated in place. Returns null if nothing matches.
  function drawFrom(all, modes, used, rand) {
    const pool = all.filter((c) => (c.custom ? modes.includes('custom') : modes.includes(c.c)));
    if (!pool.length) return null;
    let fresh = pool.filter((c) => !used.includes(c.id));
    if (!fresh.length) {
      const ids = new Set(pool.map((c) => c.id));
      for (let i = used.length - 1; i >= 0; i--) if (ids.has(used[i])) used.splice(i, 1);
      fresh = pool;
    }
    const card = fresh[rand(fresh.length)];
    used.push(card.id);
    if (used.length > 1000) used.splice(0, used.length - 1000);
    return card;
  }

  // What a given seat is allowed to see. seat = null means "everything" (reveal on a shared phone).
  function view(st, seat) {
    const v = JSON.parse(JSON.stringify(st));
    const hidden = (st.phase === 'choose' || st.phase === 'guess') && seat !== st.teller;
    if (hidden) { v.card = null; v.choice = null; }
    return v;
  }

  return { newState, apply, view, allCards, drawFrom, TARGETS, MODES };
});
