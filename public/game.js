// Shared game rules: used by the server (online rooms) and the browser (pass & play).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Game = factory();
})(this, function () {
  const TARGETS = [0, 5, 10, 15, 20];
  // Card modes. 'custom' = the group's own cards; the rest are built-in categories.
  const MODES = ['picture', 'object', 'fact', 'action', 'about', 'wyr', 'custom'];
  const NO_CARDS = 'No cards in the chosen modes yet. Add your own cards or pick another mode.';

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 8;
  const ARM_MS = 4000; // an armed button disarms itself after this long
  const MIN_GAP_MS = 150; // the committing tap must come at least this long after the arming tap

  function newState() {
    return {
      players: [], // [{name}], in seat order
      scores: [],
      round: 0,
      teller: 0,
      starter: 0,
      phase: 'lobby', // lobby | choose | guess | reveal
      card: null,
      choice: null, // 'truth' | 'lie'
      guesses: {}, // seat -> 'truth' | 'lie', filled during the guess phase
      history: [], // {round, teller, card, choice, guesses, gains}
      target: 10, // 0 = endless
      winner: null, // seat that won the game
      modes: MODES.slice(), // which kinds of cards to draw
    };
  }

  // Bring any older saved state (two fixed seats, a single `guess`) up to the current shape.
  function migrate(st) {
    if (!st || typeof st !== 'object') return newState();
    const base = newState();
    st.players = (Array.isArray(st.players) ? st.players : []).filter((p) => p && typeof p === 'object')
      .slice(0, MAX_PLAYERS).map((p) => ({ name: String(p.name || 'Player').slice(0, 20) }));
    const n = st.players.length;
    st.scores = st.players.map((_, i) => (Array.isArray(st.scores) && Number.isFinite(st.scores[i]) ? st.scores[i] : 0));
    const seatOk = (x) => (Number.isInteger(x) && x >= 0 && x < n ? x : 0);
    st.starter = seatOk(st.starter);
    st.teller = seatOk(st.teller);
    st.round = Number.isInteger(st.round) && st.round >= 0 ? st.round : 0;
    if (!['lobby', 'choose', 'guess', 'reveal'].includes(st.phase)) st.phase = 'lobby';
    if (st.phase !== 'lobby' && n < MIN_PLAYERS) st.phase = 'lobby';
    st.choice = st.choice === 'truth' || st.choice === 'lie' ? st.choice : null;
    st.card = st.card || null;
    if (!st.guesses || typeof st.guesses !== 'object') {
      st.guesses = {};
      if (st.phase === 'reveal' && (st.guess === 'truth' || st.guess === 'lie') && n === 2) st.guesses[1 - st.teller] = st.guess;
    }
    delete st.guess;
    st.history = (Array.isArray(st.history) ? st.history : []).filter((h) => h && h.card).map((h) => {
      if (!h.guesses) h.guesses = Number.isInteger(h.teller) && h.guess ? { [1 - h.teller]: h.guess } : {};
      if (!Array.isArray(h.gains)) h.gains = st.players.map((_, i) => (i === h.point ? 1 : 0));
      return h;
    });
    st.target = TARGETS.includes(st.target) ? st.target : base.target;
    st.winner = Number.isInteger(st.winner) && st.winner < n ? st.winner : null;
    st.modes = Array.isArray(st.modes) && st.modes.length ? st.modes.filter((m) => MODES.includes(m)) : base.modes;
    if (!st.modes.length) st.modes = base.modes;
    return st;
  }

  const guessersOf = (st) => st.players.map((_, i) => i).filter((i) => i !== st.teller);
  // Guessers who have not committed yet, in seat order after the teller.
  function pending(st) {
    return guessersOf(st).filter((i) => !(i in st.guesses));
  }
  // The single seat holding the top score once someone has reached the target; null on a tie or no target.
  function leader(st) {
    if (!st.target || !st.scores.length) return null;
    const top = Math.max(...st.scores);
    if (top < st.target) return null;
    const seats = st.scores.map((s, i) => (s === top ? i : -1)).filter((i) => i >= 0);
    return seats.length === 1 ? seats[0] : null;
  }
  const tied = (st) => !!st.target && st.winner === null && st.scores.length > 0 && Math.max(...st.scores) >= st.target && leader(st) === null;

  function beginRound(st, card) {
    st.card = card;
    st.choice = null;
    st.guesses = {};
    st.phase = 'choose';
  }

  function resolve(st) {
    const gains = st.players.map(() => 0);
    for (const g of guessersOf(st)) gains[st.guesses[g] === st.choice ? g : st.teller]++;
    gains.forEach((n, i) => { st.scores[i] += n; });
    st.history.push({ round: st.round, teller: st.teller, card: st.card, choice: st.choice, guesses: { ...st.guesses }, gains });
    if (st.history.length > 200) st.history.shift();
    st.phase = 'reveal';
    st.winner = leader(st);
  }

  // Returns an error string, or null on success. `seat` is the acting player.
  // `draw(modes)` returns a card or null when no card matches.
  function apply(st, seat, a, draw) {
    const isTeller = seat === st.teller;
    if (!Array.isArray(st.modes) || !st.modes.length) st.modes = MODES.slice();
    const pick = () => draw(st.modes);
    let card;
    switch (a && a.type) {
      case 'start':
        if (st.phase !== 'lobby') return 'The game has already started';
        if (st.players.length < MIN_PLAYERS) return 'Waiting for more players';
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
        st.guesses = {};
        st.phase = 'guess';
        return null;
      case 'guess':
        if (st.phase !== 'guess' || isTeller || seat < 0 || seat >= st.players.length) return 'Only a Guesser can guess now';
        if (a.guess !== 'truth' && a.guess !== 'lie') return 'Pick truth or lie';
        if (seat in st.guesses) return 'You already locked in your guess';
        st.guesses[seat] = a.guess;
        if (!pending(st).length) resolve(st);
        return null;
      case 'next':
        if (a.round !== undefined && a.round !== st.round) return null; // someone else already moved on
        if (st.phase !== 'reveal') return 'Finish this round first';
        if (st.winner !== null) return 'The game is over — start a rematch';
        card = pick();
        if (!card) return NO_CARDS;
        st.round++;
        st.teller = (st.teller + 1) % st.players.length;
        beginRound(st, card);
        return null;
      case 'rematch':
        if (st.phase === 'lobby') return 'The game has not started yet';
        card = pick();
        if (!card) return NO_CARDS;
        st.scores = st.players.map(() => 0);
        st.history = [];
        st.winner = null;
        st.starter = (st.starter + 1) % st.players.length;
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
        if (st.winner === null && st.phase === 'reveal') st.winner = leader(st);
        return null;
      }
      default:
        return 'Unknown action';
    }
  }

  // Double-tap commit. `arm` is null or {choice, at}; returns the new arm and whether this tap commits.
  // First tap arms; a second tap on the same choice (a distinct tap, >= MIN_GAP_MS later, before ARM_MS runs out)
  // commits; a tap on the other choice switches the armed one.
  function tap(arm, choice, now) {
    const live = arm && now - arm.at < ARM_MS && now >= arm.at;
    if (live && arm.choice === choice) {
      if (now - arm.at >= MIN_GAP_MS) return { arm: null, commit: true };
      return { arm, commit: false };
    }
    return { arm: { choice, at: now }, commit: false };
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

  // What a given seat is allowed to see.
  function view(st, seat) {
    const v = JSON.parse(JSON.stringify(st));
    const secret = st.phase === 'choose' || st.phase === 'guess';
    if (secret && seat !== st.teller) { v.card = null; v.choice = null; }
    if (st.phase === 'guess') {
      v.guessed = Object.keys(st.guesses).map(Number); // who has committed is public, what they chose is not
      v.guesses = seat in st.guesses ? { [seat]: st.guesses[seat] } : {};
    }
    return v;
  }

  return { newState, migrate, apply, view, tap, pending, leader, tied, allCards, drawFrom, TARGETS, MODES, MIN_PLAYERS, MAX_PLAYERS, ARM_MS, MIN_GAP_MS };
});
