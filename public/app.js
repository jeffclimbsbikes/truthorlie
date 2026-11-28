/* Truth or Lie — client. Online rooms (SSE) + pass & play on one phone. */
(() => {
  const $app = document.getElementById('app');
  const ls = {
    get: (k, d) => { try { const v = localStorage.getItem('tol.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem('tol.' + k, JSON.stringify(v)); } catch {} },
  };
  const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  let pid = ls.get('pid');
  if (!pid) { pid = rid(); ls.set('pid', pid); }

  const S = {
    screen: 'home', // home | join | lobby/game (online) | local | deck
    name: ls.get('name', ''),
    code: null, data: null, es: null, connected: true,
    local: null, gate: null, // pass & play
    custom: null, newCat: 'object', err: '', joinCode: '',
    lastPhaseKey: null, lastScores: null,
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const CAT = {
    object: { label: 'Object', icon: '🎁', tell: 'Say “My card is…”', lie: 'Name a different object' },
    fact: { label: 'Fact', icon: '💡', tell: 'Read the fact out loud', lie: 'Twist it or invent a fake fact' },
    action: { label: 'Action', icon: '🎬', tell: 'Say what it is — and do it!', lie: 'Invent a different action — and do it!' },
    picture: { label: 'Picture', icon: '🖼️', tell: 'Describe what you see', lie: 'Describe a picture that isn’t there' },
    about: { label: 'About me', icon: '💬', tell: 'Read it out and answer honestly', lie: 'Read it out and give a fake answer' },
    wyr: { label: 'Would you rather', icon: '🤔', tell: 'Read it out and say your real pick', lie: 'Read it out and claim the other one' },
  };
  // Mode picker entries (order shown on screen).
  const MODE_INFO = {
    picture: { icon: '🖼️', label: 'Pictures', desc: 'Describe a photo' },
    object: { icon: '🎁', label: 'Objects', desc: 'Name a thing' },
    fact: { icon: '💡', label: 'Facts', desc: 'Weird but true' },
    action: { icon: '🎬', label: 'Actions', desc: 'Do something silly' },
    about: { icon: '💬', label: 'About me', desc: 'Questions about you' },
    wyr: { icon: '🤔', label: 'Would you rather', desc: 'Your real pick?' },
    custom: { icon: '⭐', label: 'Our cards', desc: 'Only your own' },
  };
  const WORD = { truth: 'Truth', lie: 'Lie' };
  const EMO = { truth: '😇', lie: '😈' };

  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
  }
  function confetti(chars) {
    const fx = document.getElementById('fx');
    for (let i = 0; i < 36; i++) {
      const s = document.createElement('span');
      s.textContent = chars[i % chars.length];
      s.style.left = Math.random() * 100 + 'vw';
      s.style.animationDuration = 1.8 + Math.random() * 1.8 + 's';
      s.style.animationDelay = Math.random() * 0.6 + 's';
      s.style.fontSize = 18 + Math.random() * 20 + 'px';
      fx.appendChild(s);
      setTimeout(() => s.remove(), 4500);
    }
  }
  const buzz = (ms = 30) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    return j;
  }

  // ---------------- online ----------------
  async function createRoom() {
    if (!saveName()) return;
    try {
      const { code } = await api('POST', '/api/rooms', { pid, name: S.name });
      connect(code);
    } catch (e) { S.err = e.message; render(); }
  }
  async function joinRoom(code) {
    code = String(code || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) { S.err = 'Room codes are 4 letters'; return render(); }
    if (!saveName()) return;
    try {
      await api('POST', `/api/rooms/${code}/join`, { pid, name: S.name });
      connect(code);
    } catch (e) { S.err = e.message; S.screen = 'home'; S.joinCode = code; render(); }
  }
  function connect(code) {
    disconnect();
    S.code = code; S.err = ''; S.data = null; S.lastPhaseKey = null; S.lastScores = null;
    ls.set('room', code);
    history.replaceState(null, '', '/?room=' + code);
    S.screen = 'online';
    render();
    const es = new EventSource(`/api/rooms/${code}/events?pid=${encodeURIComponent(pid)}`);
    S.es = es;
    es.onmessage = (ev) => {
      S.connected = true;
      const d = JSON.parse(ev.data);
      onState(d.view, d.you, d);
      S.data = d;
      render();
    };
    es.onerror = () => {
      S.connected = false; render();
      // If the room vanished or we lost our seat, the server answers 403/404 and EventSource gives up.
      if (es.readyState === EventSource.CLOSED) {
        setTimeout(async () => {
          if (S.es !== es) return;
          try { await api('POST', `/api/rooms/${code}/join`, { pid, name: S.name }); connect(code); }
          catch (e) { leave(); S.err = e.message; render(); }
        }, 1500);
      }
    };
  }
  function disconnect() { if (S.es) { S.es.close(); S.es = null; } }
  function leave() {
    disconnect(); S.code = null; S.data = null; S.local = null; S.screen = 'home';
    ls.set('room', null); history.replaceState(null, '', '/'); render();
  }
  async function act(type, extra = {}) {
    if (S.screen === 'local') return localAct(type, extra);
    try { await api('POST', `/api/rooms/${S.code}/action`, { pid, type, ...extra }); }
    catch (e) { toast(e.message); }
  }

  // Effects on state changes (sound-free: buzz + confetti).
  function onState(v, me) {
    const key = v.round + ':' + v.phase;
    if (key === S.lastPhaseKey) return;
    const first = S.lastPhaseKey === null;
    S.lastPhaseKey = key;
    if (first) return;
    if (v.phase === 'guess' && me !== v.teller) buzz([40, 60, 40]);
    if (v.phase === 'choose' && me === v.teller) buzz(40);
    if (v.phase === 'reveal') {
      const last = v.history[v.history.length - 1];
      if (last) {
        if (me === null || last.point === me) confetti(last.choice === last.guess ? ['🕵️', '✨', '🎉', '⭐'] : ['😈', '🎭', '✨', '🎉']);
        buzz(80);
      }
      if (v.winner !== null) setTimeout(() => confetti(['🏆', '👑', '🎉', '💖', '⭐']), 400);
    }
  }

  // ---------------- pass & play ----------------
  function localDraw(modes) {
    const all = Game.allCards(window.DECK, window.PICS, S.custom || ls.get('customCache', []));
    return Game.drawFrom(all, modes, S.local.used, (n) => Math.floor(Math.random() * n));
  }
  function startLocal(n0, n1, target, modes) {
    const st = Game.newState();
    st.players = [{ name: n0 || 'Player 1' }, { name: n1 || 'Player 2' }];
    st.target = target;
    st.modes = modes;
    S.local = { st, used: [] };
    const err = Game.apply(st, 0, { type: 'start' }, localDraw);
    if (err) { S.local = null; toast(err); return false; }
    S.gate = 'teller';
    S.lastPhaseKey = st.round + ':' + st.phase;
    saveLocal();
    return true;
  }
  function saveLocal() { ls.set('local', S.local ? { ...S.local, gate: S.gate } : null); }
  function localAct(type, extra) {
    const st = S.local.st;
    const seat = type === 'guess' ? 1 - st.teller : st.teller;
    const err = Game.apply(st, seat, { type, ...extra }, localDraw);
    if (err) return toast(err);
    if (type === 'next' || type === 'rematch') S.gate = 'teller';
    onState(st, null);
    saveLocal();
    render();
  }

  // ---------------- rendering ----------------
  function cardHTML(card, down, opts = {}) {
    const long = card && card.t.length > 60 ? ' long' : '';
    const front = card && card.img ? `
      <div class="face front pic cat-picture">
        <div class="chip">🖼️ Picture</div>
        <img src="${esc(card.img)}" alt="" draggable="false">
        <div class="caption">${esc(card.t)}</div>
      </div>` : card ? `
      <div class="face front cat-${card.c}">
        <div class="chip">${CAT[card.c].icon} ${CAT[card.c].label}</div>
        <div class="emoji">${esc(card.e)}</div>
        <div class="text${long}">${esc(card.t)}</div>
        ${card.custom ? '<div class="custom-tag">★ your card</div>' : ''}
      </div>` : '<div class="face front"></div>';
    return `<div class="stage${opts.wiggle ? ' wiggle' : ''}"><div class="card3d${down ? ' down' : ''}">
      ${front}
      <div class="face back"><div class="q">?</div><div class="lbl2">${esc(opts.backLabel || 'TOP SECRET')}</div></div>
    </div></div>`;
  }

  function scoreboard(v, me, online) {
    const tile = (i) => {
      const p = v.players[i];
      const teller = v.phase !== 'lobby' && v.teller === i;
      return `<div class="p${teller ? ' teller' : ''}">
        ${online ? `<span class="dot${online[i] ? ' on' : ''}" title="${online[i] ? 'online' : 'offline'}"></span>` : ''}
        <div class="name">${esc(p ? p.name : '…')}${me === i ? ' <span class="you">(you)</span>' : ''}</div>
        <div class="pts" data-pts="${i}">${v.scores[i]}</div>
        <div class="role">${v.phase === 'lobby' ? '' : teller ? '🗣️ Teller' : '🕵️ Guesser'}</div>
      </div>`;
    };
    return `<div class="scores">${tile(0)}<div class="vs"><span>ROUND</span><b>${v.round || '–'}</b><span>${v.target ? 'to ' + v.target : '∞'}</span></div>${tile(1)}</div>`;
  }

  function historyHTML(v) {
    if (!v.history.length) return '';
    const name = (i) => esc(v.players[i] ? v.players[i].name : '?');
    const rows = v.history.slice().reverse().map((h) => `
      <div class="h">
        ${h.card.img ? `<img class="thumb" src="${esc(h.card.img)}" alt="">` : `<div class="e">${esc(h.card.e)}</div>`}
        <div class="body">
          <div class="t">${esc(h.card.t)}</div>
          <div class="muted small">R${h.round} · ${name(h.teller)} ${EMO[h.choice]} ${h.choice === 'truth' ? 'told the truth' : 'lied'} · ${name(1 - h.teller)} said ${WORD[h.guess]}</div>
        </div>
        <div class="pt">+1 ${name(h.point)}</div>
      </div>`).join('');
    return `<details class="hist"><summary><span>📜 Round history</span><span class="muted">${v.history.length}</span></summary><div class="hist-list">${rows}</div></details>`;
  }

  function roundHTML(v, me, local) {
    const tN = esc(v.players[v.teller].name), gN = esc(v.players[1 - v.teller].name);
    const isTeller = me === v.teller;
    if (v.phase === 'choose') {
      if (isTeller) {
        return `
          <div class="say"><h3>Your secret card 🤫</h3><p>Only you can see this.</p></div>
          ${cardHTML(v.card, false)}
          <div class="say"><h3>Truth or lie?</h3><p>Pick secretly, then say it out loud.</p></div>
          <div class="big-choice">
            <button class="choice truth" data-act="lock" data-v="truth"><span class="em">😇</span>TRUTH<small>${CAT[v.card.c].tell}</small></button>
            <button class="choice lie" data-act="lock" data-v="lie"><span class="em">😈</span>LIE<small>${CAT[v.card.c].lie}</small></button>
          </div>
          <div class="center" style="margin-top:10px"><button class="link" data-act="redraw">↻ Draw a different card</button></div>`;
      }
      return `
        ${cardHTML(null, true, { wiggle: true, backLabel: tN.toUpperCase() + '’S CARD' })}
        <div class="say"><h3>${tN} is peeking at a secret card<span class="waiting-dots"></span></h3>
        <p>Get your lie detector ready 🕵️</p></div>`;
    }
    if (v.phase === 'guess') {
      if (me === v.teller) {
        const c = v.choice;
        return `
          <div class="say"><span class="badge ${c}">${EMO[c]} YOU CHOSE ${c.toUpperCase()}</span></div>
          ${cardHTML(v.card, false)}
          <div class="say"><h3>${c === 'truth' ? 'Now say it exactly as it is! 😇' : 'Now make something up! 😈'}</h3>
          <p>${c === 'truth' ? CAT[v.card.c].tell : CAT[v.card.c].lie}. Keep a straight face…</p></div>
          ${local
            ? `<button class="btn primary" data-act="gate-guesser">I said it — pass to ${gN} 📱</button>`
            : `<p class="center muted">Waiting for ${gN} to guess<span class="waiting-dots"></span></p>`}`;
      }
      return `
        ${cardHTML(null, true, { backLabel: 'LOCKED IN 🔒' })}
        <div class="say"><h3>${tN} has locked in! 🔒</h3><p>Listen to what ${tN} says… is it real?</p></div>
        <div class="big-choice">
          <button class="choice truth" data-act="guess" data-v="truth"><span class="em">😇</span>TRUTH</button>
          <button class="choice lie" data-act="guess" data-v="lie"><span class="em">😈</span>LIE</button>
        </div>`;
    }
    if (v.phase === 'reveal') {
      const last = v.history[v.history.length - 1];
      const caught = last.choice === last.guess;
      const winnerName = v.winner !== null ? esc(v.players[v.winner].name) : '';
      const nextTeller = esc(v.players[1 - v.teller].name);
      const banner = caught
        ? `<div class="result caught"><div class="em">🕵️</div><h2>${gN} saw right through it!</h2><p>+1 point for ${gN}</p></div>`
        : `<div class="result fooled"><div class="em">🎭</div><h2>${tN} fooled ${gN}!</h2><p>+1 point for ${tN}</p></div>`;
      return `
        ${v.winner !== null ? `<div class="winner"><div class="em">🏆</div><h2>${winnerName} wins!</h2><p class="muted">Final score ${v.scores[0]} – ${v.scores[1]}</p></div>` : banner}
        <div class="say">
          <span class="badge ${last.choice}">${EMO[last.choice]} ${tN} ${last.choice === 'truth' ? 'told the TRUTH' : 'LIED'}</span>
          <p>${gN} guessed <b>${WORD[last.guess]}</b>. Here’s the real card:</p>
        </div>
        ${cardHTML(v.card, false)}
        ${v.winner !== null
          ? `<div class="panel" style="margin-bottom:12px"><h2>🎴 Cards for the next game</h2>${modePicker(v.modes, 'mode')}</div>
             <button class="btn gold" data-act="rematch">🔁 Rematch!</button>`
          : `<button class="btn primary" data-act="next">Next round — ${nextTeller} tells ➜</button>`}`;
    }
    return '';
  }

  function topBar(extra = '') {
    return `<div class="mini-logo"><b>😇 <span class="t">Truth</span> or <span class="l">Lie</span> 😈</b>${extra}</div>`;
  }

  function modeCount(m) {
    if (m === 'custom') return (S.custom || ls.get('customCache', [])).length;
    if (m === 'picture') return window.PICS.length;
    return window.DECK.filter((c) => c.c === m).length;
  }
  // Multi-select chips. `act` is the click action: 'mode' (game state) or 'lmode' (pass & play setup).
  function modePicker(selected, act) {
    const all = Game.MODES.every((m) => selected.includes(m));
    return `<div class="modes">
      <button class="mode mixed${all ? ' on' : ''}" data-act="${act}" data-v="*"><span class="mi">🌈</span><span class="ml">Mixed<small>Everything at once</small></span></button>
      ${Game.MODES.map((m) => {
        const n = modeCount(m);
        return `<button class="mode${selected.includes(m) ? ' on' : ''}" data-act="${act}" data-v="${m}">
          <span class="mi">${MODE_INFO[m].icon}</span><span class="ml">${MODE_INFO[m].label}<small>${MODE_INFO[m].desc} · ${n}</small></span></button>`;
      }).join('')}
    </div>
    <p class="muted small center" style="margin:8px 0 0">Tap to mix and match. ${selected.length === 1 && selected[0] === 'custom' && !modeCount('custom') ? '⚠️ You have no cards of your own yet. Add some under 🃏 Cards.' : ''}</p>`;
  }
  function toggleMode(current, m) {
    if (m === '*') return Game.MODES.slice();
    // From "everything", tapping one mode means "just this one".
    if (Game.MODES.every((x) => current.includes(x))) return [m];
    const next = current.includes(m) ? current.filter((x) => x !== m) : current.concat(m);
    if (!next.length) { toast('Pick at least one kind of card'); return current; }
    return Game.MODES.filter((x) => next.includes(x));
  }

  function targetPicker(v) {
    return `<div class="targets">${Game.TARGETS.map((t) => `<button data-act="target" data-v="${t}" class="${v.target === t ? 'on' : ''}">${t || '∞'}</button>`).join('')}</div>`;
  }

  function viewHome() {
    const room = new URLSearchParams(location.search).get('room') || S.joinCode || '';
    return `
      <div class="logo"><div class="faces"><span>😇</span><span>😈</span></div>
        <h1><span class="t">Truth</span> or <span class="l">Lie</span>?</h1>
        <p>The bluffing game for two</p></div>
      <div class="panel stack">
        <div><label class="lbl" for="name">Your name</label>
        <input id="name" class="field" maxlength="20" placeholder="e.g. Alex" value="${esc(S.name)}" autocomplete="given-name"></div>
        ${room ? `
          <button class="btn primary" data-act="join-link" data-v="${esc(room)}">Join room ${esc(room)} ➜</button>
          <button class="link" data-act="clear-room" style="width:100%">or start a different game</button>` : `
          <button class="btn primary" data-act="create">✨ Create a room</button>
          <div class="row"><input id="code" class="field code-input" maxlength="4" placeholder="CODE" autocapitalize="characters" autocomplete="off">
          <button class="btn" data-act="join" style="flex:.7">Join</button></div>`}
        <div class="err">${esc(S.err)}</div>
      </div>
      <div class="stack" style="margin-top:14px">
        <button class="btn" data-act="local-setup">📱 Pass &amp; play on one phone</button>
        <button class="btn ghost" data-act="deck">🃏 Add your own cards</button>
      </div>
      <details class="hist"><summary><span>❓ How to play</span><span></span></summary>
        <div class="panel" style="border-radius:0 0 16px 16px;border-top:0">
          <p style="margin-top:0">Take turns being the <b>Teller</b>. The Teller secretly sees a card — an object, a fun fact or an action — and secretly picks <b>Truth</b> or <b>Lie</b>.</p>
          <p>Then they say the card out loud: the real thing if they picked Truth, or something made up if they picked Lie.</p>
          <p style="margin-bottom:0">The <b>Guesser</b> taps Truth or Lie. Guess right and you get the point; get fooled and the Teller gets it. First to the target wins!</p>
        </div></details>`;
  }

  function viewOnline() {
    const d = S.data;
    if (!d) return `${topBar()}<div class="panel center"><p>Connecting to room ${esc(S.code)}<span class="waiting-dots"></span></p></div>`;
    const v = d.view, me = d.you;
    const conn = S.connected ? '' : '<div class="conn">⚡ Reconnecting…</div>';
    if (v.phase === 'lobby') {
      const full = v.players[0] && v.players[1];
      return `${topBar(`<button class="link" data-act="leave">Leave</button>`)}${conn}
        <div class="panel stack center">
          <p class="muted" style="margin:0">Room code</p>
          <div class="room-code">${esc(d.code)}</div>
          <button class="btn slim" data-act="share">🔗 Share invite link</button>
          <div class="seats">${[0, 1].map((i) => `<div class="seat${v.players[i] ? ' filled' : ''}"><span class="em">${v.players[i] ? (i ? '🙋‍♂️' : '🙋‍♀️') : '⏳'}</span>${v.players[i] ? esc(v.players[i].name) + (me === i ? ' (you)' : '') : '<span class="muted">waiting<span class="waiting-dots"></span></span>'}</div>`).join('')}</div>
          <div><label class="lbl" style="text-align:left">Cards to play with</label>${modePicker(v.modes || Game.MODES, 'mode')}</div>
          <div><label class="lbl" style="text-align:left">First to… points</label>${targetPicker(v)}</div>
          <button class="btn primary" data-act="start" ${full ? '' : 'disabled'}>${full ? '🎲 Start the game!' : 'Waiting for your partner…'}</button>
        </div>`;
    }
    return `${topBar(`<button class="link" data-act="leave">Leave</button>`)}${conn}
      ${scoreboard(v, me, d.online)}
      ${modesBar(v)}
      ${roundHTML(v, me, false)}
      ${historyHTML(v)}
      ${footer(v)}`;
  }

  function modesBar(v) {
    const m = v.modes || Game.MODES;
    const label = Game.MODES.every((x) => m.includes(x)) ? '🌈 Mixed' : m.map((x) => MODE_INFO[x].icon + ' ' + MODE_INFO[x].label).join(' · ');
    return `<button class="modes-bar" data-act="toggle-modes"><span>${label}</span><span class="muted">${S.showModes ? 'Done ▲' : 'Change ▼'}</span></button>
      ${S.showModes ? `<div class="panel" style="margin-bottom:14px">${modePicker(m, 'mode')}<p class="muted small center" style="margin:6px 0 0">Changes apply from the next card.</p></div>` : ''}`;
  }

  function footer(v) {
    return `<div class="footer-actions">
      <button class="btn slim" data-act="rematch-confirm">🔁 New game</button>
      <button class="btn slim" data-act="target-cycle">🎯 To ${v.target || '∞'}</button>
      <button class="btn slim" data-act="deck">🃏 Cards</button>
    </div>`;
  }

  function viewLocalSetup() {
    const last = ls.get('localNames', ['', '']);
    return `${topBar(`<button class="link" data-act="home">Back</button>`)}
      <div class="panel stack">
        <h2>📱 Pass &amp; play</h2>
        <p class="muted" style="margin:0">One phone, passed back and forth. The app tells you when to hand it over — no peeking!</p>
        <div><label class="lbl">Player 1 (tells first)</label><input id="n0" class="field" maxlength="20" value="${esc(last[0] || S.name)}" placeholder="Alex"></div>
        <div><label class="lbl">Player 2</label><input id="n1" class="field" maxlength="20" value="${esc(last[1])}" placeholder="Sam"></div>
        <div><label class="lbl">Cards to play with</label>${modePicker(S.lmodes || Game.MODES, 'lmode')}</div>
        <div><label class="lbl">First to… points</label><div class="targets">${Game.TARGETS.map((t) => `<button data-act="ltarget" data-v="${t}" class="${(S.ltarget ?? 10) === t ? 'on' : ''}">${t || '∞'}</button>`).join('')}</div></div>
        <button class="btn primary" data-act="local-start">🎲 Start</button>
      </div>`;
  }

  function viewLocal() {
    if (!S.local) return viewLocalSetup();
    const v = S.local.st;
    const bar = topBar(`<button class="link" data-act="leave">Quit</button>`);
    if (S.gate) {
      const to = S.gate === 'teller' ? v.teller : 1 - v.teller;
      const from = 1 - to;
      return `${bar}${scoreboard(v, null)}
        <div class="panel gate">
          <div class="em">${S.gate === 'teller' ? '🤫' : '🕵️'}</div>
          <h2>Hand the phone to ${esc(v.players[to].name)}</h2>
          <p>${esc(v.players[from].name)}, no peeking! ${S.gate === 'teller' ? 'A secret card is waiting.' : 'Time to guess.'}</p>
          <button class="btn primary" data-act="ungate">I’m ${esc(v.players[to].name)} — show me</button>
        </div>`;
    }
    const me = v.phase === 'choose' ? v.teller : v.phase === 'guess' ? (S.localGuessing ? 1 - v.teller : v.teller) : null;
    return `${bar}${scoreboard(v, null)}${modesBar(v)}${roundHTML(v, me, true)}${historyHTML(v)}${footer(v)}`;
  }

  async function loadCustom() {
    try { const j = await api('GET', '/api/custom'); S.custom = j.cards; S.builtin = j.builtin; ls.set('customCache', j.cards); }
    catch { S.custom = ls.get('customCache', []); }
    render();
  }

  function viewDeck() {
    const list = S.custom;
    return `${topBar(`<button class="link" data-act="${S.code || S.local ? 'back-game' : 'home'}">Back</button>`)}
      <div class="panel stack">
        <h2>🃏 Add your own card</h2>
        <div class="cats">${['object', 'fact', 'action', 'about', 'wyr'].map((c) => `<button class="${c}${S.newCat === c ? ' on' : ''}" data-act="cat" data-v="${c}">${CAT[c].icon} ${CAT[c].label}</button>`).join('')}</div>
        <div class="row"><input id="ce" class="field" style="flex:0 0 70px;text-align:center;font-size:1.5rem" maxlength="8" placeholder="${CAT[S.newCat].icon}">
        <input id="ct" class="field" maxlength="140" placeholder="${({ object: 'A glow-in-the-dark toothbrush', fact: 'We met on a Tuesday', action: 'Do your best chicken dance', about: 'What was the name of your first pet?', wyr: 'Would you rather… or…?' })[S.newCat]}"></div>
        <button class="btn primary" data-act="add-card">➕ Add to deck</button>
        <div class="err">${esc(S.err)}</div>
      </div>
      <div class="panel" style="margin-top:14px">
        <h2>Your cards (${list ? list.length : '…'})</h2>
        <p class="muted small" style="margin-top:0">They show up when “⭐ Our cards” is picked as a mode (on its own or mixed with others). Shared by both of you.</p>
        <div class="clist">${list && list.length ? list.slice().reverse().map((c) => `
          <div class="ci"><span class="e">${esc(c.e)}</span><span class="t">${esc(c.t)}<br><span class="muted small">${CAT[c.c].label}</span></span>
          <button data-act="del-card" data-v="${esc(c.id)}">Delete</button></div>`).join('') : '<p class="muted">No custom cards yet. Inside jokes make the best ones! 😄</p>'}</div>
      </div>`;
  }

  function render() {
    const focusId = document.activeElement && document.activeElement.id;
    const vals = {};
    $app.querySelectorAll('input').forEach((i) => { vals[i.id] = i.value; });
    const prevScores = S.prevScoresShown;
    let html;
    switch (S.screen) {
      case 'online': html = viewOnline(); break;
      case 'local': html = viewLocal(); break;
      case 'deck': html = viewDeck(); break;
      default: html = viewHome();
    }
    $app.innerHTML = html;
    // keep typed text across re-renders
    for (const [id, val] of Object.entries(vals)) { const el = document.getElementById(id); if (el && val && !el.value) el.value = val; }
    if (focusId) { const el = document.getElementById(focusId); if (el) el.focus(); }
    // bump animation on score change
    const v = S.screen === 'online' ? S.data && S.data.view : S.local && S.local.st;
    if (v) {
      if (prevScores) [0, 1].forEach((i) => { if (v.scores[i] > prevScores[i]) { const el = $app.querySelector(`[data-pts="${i}"]`); el && el.classList.add('bump'); } });
      S.prevScoresShown = v.scores.slice();
    }
    // flip-in animation: show card back first, then flip to front
    $app.querySelectorAll('.card3d:not(.down)').forEach((c) => {
      const key = (S.screen === 'online' ? S.data.view : S.local ? S.local.st : {}).round + ':' + (S.screen === 'online' ? S.data.view.phase : S.local ? S.local.st.phase : '');
      if (S.flipped === key) return;
      S.flipped = key;
      c.classList.add('down'); requestAnimationFrame(() => requestAnimationFrame(() => c.classList.remove('down')));
    });
  }

  function saveName() {
    const el = document.getElementById('name');
    const n = (el ? el.value : S.name).trim();
    if (!n) { S.err = 'Type your name first 🙂'; render(); document.getElementById('name')?.focus(); return false; }
    S.name = n.slice(0, 20); ls.set('name', S.name); S.err = '';
    return true;
  }

  // ---------------- events ----------------
  $app.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act, val = b.dataset.v;
    switch (a) {
      case 'create': return createRoom();
      case 'join': return joinRoom(document.getElementById('code').value);
      case 'join-link': return joinRoom(val);
      case 'clear-room': S.joinCode = ''; history.replaceState(null, '', '/'); return render();
      case 'leave':
        if (S.screen === 'local' && !confirm('Quit this game?')) return;
        ls.set('local', null); return leave();
      case 'home': S.err = ''; S.screen = 'home'; return render();
      case 'share': {
        const url = `${location.origin}/?room=${S.code}`;
        if (navigator.share) { try { await navigator.share({ title: 'Truth or Lie?', text: `Play Truth or Lie with me! Room ${S.code}`, url }); } catch {} }
        else { try { await navigator.clipboard.writeText(url); toast('Link copied! 📋'); } catch { prompt('Copy this link:', url); } }
        return;
      }
      case 'start': return act('start');
      case 'lock': buzz(); return act('lock', { choice: val });
      case 'guess': buzz(); S.localGuessing = false; return act('guess', { guess: val });
      case 'redraw': return act('redraw');
      case 'next': return act('next');
      case 'rematch': return act('rematch');
      case 'rematch-confirm': if (confirm('Start a new game? Scores and history reset to 0–0.')) act('rematch'); return;
      case 'target': return act('target', { target: Number(val) });
      case 'mode': {
        const v = S.screen === 'local' ? S.local.st : S.data.view;
        return act('modes', { modes: toggleMode(v.modes || Game.MODES, val) });
      }
      case 'lmode': S.lmodes = toggleMode(S.lmodes || Game.MODES, val); return render();
      case 'toggle-modes': S.showModes = !S.showModes; return render();
      case 'target-cycle': {
        const v = S.screen === 'local' ? S.local.st : S.data.view;
        const i = Game.TARGETS.indexOf(v.target);
        return act('target', { target: Game.TARGETS[(i + 1) % Game.TARGETS.length] });
      }
      case 'local-setup': S.screen = 'local'; S.local = null; return render();
      case 'ltarget': S.ltarget = Number(val); return render();
      case 'local-start': {
        const n0 = document.getElementById('n0').value.trim().slice(0, 20), n1 = document.getElementById('n1').value.trim().slice(0, 20);
        ls.set('localNames', [n0, n1]);
        if (!S.custom) await loadCustom();
        S.screen = 'local';
        startLocal(n0, n1, S.ltarget ?? 10, S.lmodes || Game.MODES.slice());
        return render();
      }
      case 'gate-guesser': S.gate = 'guesser'; saveLocal(); return render();
      case 'ungate': if (S.gate === 'guesser') S.localGuessing = true; S.gate = null; S.flipped = null; saveLocal(); return render();
      case 'deck': S.err = ''; S.returnTo = S.screen; S.screen = 'deck'; render(); return loadCustom();
      case 'back-game': S.screen = S.returnTo || 'home'; return render();
      case 'cat': S.newCat = val; return render();
      case 'add-card': {
        const t = document.getElementById('ct').value, em = document.getElementById('ce').value;
        try {
          await api('POST', '/api/custom', { c: S.newCat, e: em, t });
          S.err = ''; document.getElementById('ct').value = ''; document.getElementById('ce').value = '';
          toast('Card added! 🎉'); await loadCustom();
        } catch (err) { S.err = err.message; render(); }
        return;
      }
      case 'del-card':
        try { await api('DELETE', '/api/custom/' + encodeURIComponent(val)); await loadCustom(); } catch (err) { toast(err.message); }
        return;
    }
  });
  $app.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'code') joinRoom(e.target.value);
    if (e.target.id === 'name' && !new URLSearchParams(location.search).get('room')) createRoom();
    if (e.target.id === 'ct') document.querySelector('[data-act="add-card"]').click();
  });

  // ---------------- boot ----------------
  const urlRoom = new URLSearchParams(location.search).get('room');
  const saved = ls.get('local');
  if (urlRoom && S.name) joinRoom(urlRoom);
  else if (!urlRoom && ls.get('room')) {
    const code = ls.get('room');
    api('POST', `/api/rooms/${code}/join`, { pid, name: S.name }).then(() => connect(code)).catch(() => { ls.set('room', null); render(); });
    render();
  } else if (saved && saved.st && saved.st.phase !== 'lobby') {
    S.local = { st: saved.st, used: saved.used || [] }; S.gate = saved.gate || 'teller'; S.screen = 'local';
    if (S.gate === null && saved.st.phase === 'guess') S.gate = 'guesser';
    render();
  } else render();
  loadCustom().then(() => { if (S.screen !== 'deck') render(); });
})();
