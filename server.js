// Truth or Lie — tiny dependency-free Node server. Rooms sync over Server-Sent Events.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Game = require('./public/game.js');
const DECK = require('./public/deck.js');
const PICS = require('./public/pictures.js');

const PORT = Number(process.env.PORT) || 8000;
const PUBLIC = path.join(__dirname, 'public');
const DATA = process.env.DATA_DIR || '/data';
const ROOMS_FILE = path.join(DATA, 'rooms.json');
const CUSTOM_FILE = path.join(DATA, 'custom.json');
const ROOM_TTL = 14 * 24 * 3600 * 1000;
const CATS = ['object', 'fact', 'action', 'about', 'wyr'];

// ---------- persistence ----------
function load(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
// Bring a saved room (any older shape: two fixed seats, a single guess) up to date, or null if it is unusable.
function migrateRoom(code, r) {
  try {
    if (!r || typeof r !== 'object' || !r.state) return null;
    const rawPlayers = Array.isArray(r.state.players) ? r.state.players : [];
    const rawSeats = Array.isArray(r.seats) ? r.seats : [];
    const keep = rawPlayers.map((p, i) => i).filter((i) => rawPlayers[i] && typeof rawSeats[i] === 'string');
    if (!keep.length) return null;
    r.state.players = keep.map((i) => rawPlayers[i]);
    r.state.scores = keep.map((i) => (Array.isArray(r.state.scores) ? r.state.scores[i] : 0));
    r.seats = keep.map((i) => rawSeats[i]);
    const remap = (x) => (Number.isInteger(x) ? keep.indexOf(x) : x);
    r.state.teller = Math.max(remap(r.state.teller), 0);
    r.state.starter = Math.max(remap(r.state.starter), 0);
    r.state = Game.migrate(r.state);
    r.code = code;
    r.used = Array.isArray(r.used) ? r.used : [];
    r.touched = Number(r.touched) || Date.now();
    return r;
  } catch (e) { console.error('dropping unreadable room', code, e.message); return null; }
}
function loadRooms() {
  const raw = load(ROOMS_FILE, {});
  const out = {};
  if (raw && typeof raw === 'object') for (const [code, r] of Object.entries(raw)) { const m = migrateRoom(code, r); if (m) out[code] = m; }
  return out;
}
let rooms = loadRooms(); // code -> {code, state, seats:[pid] (parallel to state.players), used:[], touched}
let custom = load(CUSTOM_FILE, []); // [{id, c, e, t}]
const saveTimers = {};
function save(file, getData) {
  clearTimeout(saveTimers[file]);
  saveTimers[file] = setTimeout(() => {
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify(getData()));
      fs.renameSync(file + '.tmp', file);
    } catch (e) { console.error('save failed', file, e.message); }
  }, 500);
}
const saveRooms = () => save(ROOMS_FILE, () => rooms);
const saveCustom = () => save(CUSTOM_FILE, () => custom);

setInterval(() => {
  const now = Date.now();
  for (const code of Object.keys(rooms)) {
    if (now - rooms[code].touched > ROOM_TTL && !(clients[code] && clients[code].size)) delete rooms[code];
  }
  saveRooms();
}, 3600 * 1000).unref();

// ---------- deck ----------
function drawFor(room) {
  return (modes) => Game.drawFrom(Game.allCards(DECK, PICS, custom), modes, room.used, (n) => crypto.randomInt(n));
}

// ---------- rooms & live clients ----------
const clients = {}; // code -> Set<{res, pid}>
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms[c]) return c;
  }
}
function seatOf(room, pid) { return room.seats.indexOf(pid); }
function online(code) {
  const room = rooms[code];
  const on = room.seats.map(() => false);
  for (const c of clients[code] || []) { const s = seatOf(room, c.pid); if (s >= 0) on[s] = true; }
  return on;
}
function payload(code, pid) {
  const room = rooms[code];
  const you = seatOf(room, pid);
  return JSON.stringify({ code, you, online: online(code), view: Game.view(room.state, you) });
}
function broadcast(code) {
  for (const c of clients[code] || []) c.res.write(`data: ${payload(code, c.pid)}\n\n`);
}

// ---------- http helpers ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (d) => { data += d; if (data.length > 10000) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player';
const validPid = (p) => typeof p === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(p);

function serveStatic(req, res, urlPath) {
  let p = decodeURIComponent(urlPath);
  if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, { error: 'not found' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p.startsWith('/pics/') ? 'public, max-age=2592000, immutable' : 'no-cache' });
    res.end(buf);
  });
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api') return serveStatic(req, res, url.pathname);

  // GET /api/health
  if (parts[1] === 'health') return send(res, 200, { ok: true, rooms: Object.keys(rooms).length });

  // Custom cards
  if (parts[1] === 'custom') {
    if (req.method === 'GET') return send(res, 200, { cards: custom, builtin: DECK.length + PICS.length });
    if (req.method === 'POST') {
      const b = await readBody(req);
      const t = String(b.t || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      if (!t) return send(res, 400, { error: 'Write something on the card' });
      if (!CATS.includes(b.c)) return send(res, 400, { error: 'Pick a category' });
      if (custom.length >= 500) return send(res, 400, { error: 'That’s a lot of cards! Delete some first.' });
      const e = [...String(b.e || '').trim()].slice(0, 4).join('') || ({ object: '🎁', fact: '💡', action: '🎬', about: '💬', wyr: '🤔' })[b.c];
      const card = { id: crypto.randomBytes(5).toString('hex'), c: b.c, e, t };
      custom.push(card);
      saveCustom();
      return send(res, 200, { card });
    }
    if (req.method === 'DELETE' && parts[2]) {
      custom = custom.filter((c) => c.id !== parts[2]);
      saveCustom();
      return send(res, 200, { ok: true });
    }
  }

  if (parts[1] !== 'rooms') return send(res, 404, { error: 'not found' });

  // POST /api/rooms  -> create
  if (parts.length === 2 && req.method === 'POST') {
    const b = await readBody(req);
    if (!validPid(b.pid)) return send(res, 400, { error: 'bad player id' });
    const code = newCode();
    const state = Game.newState();
    state.players.push({ name: cleanName(b.name) });
    state.scores.push(0);
    rooms[code] = { code, state, seats: [b.pid], used: [], touched: Date.now() };
    saveRooms();
    return send(res, 200, { code });
  }

  const code = String(parts[2] || '').toUpperCase();
  const room = rooms[code];
  if (!room) return send(res, 404, { error: `No room called ${code}. Check the code?` });

  // POST /api/rooms/:code/join
  if (parts[3] === 'join' && req.method === 'POST') {
    const b = await readBody(req);
    if (!validPid(b.pid)) return send(res, 400, { error: 'bad player id' });
    let seat = seatOf(room, b.pid);
    if (seat < 0) {
      if (room.state.phase !== 'lobby') return send(res, 409, { error: 'That game has already started.' });
      if (room.seats.length >= Game.MAX_PLAYERS) return send(res, 409, { error: `This room is full (${Game.MAX_PLAYERS} players).` });
      seat = room.seats.length;
      room.seats.push(b.pid);
      room.state.scores.push(0);
    }
    room.state.players[seat] = { name: cleanName(b.name || (room.state.players[seat] || {}).name) };
    room.touched = Date.now();
    saveRooms();
    broadcast(code);
    return send(res, 200, { code, seat });
  }

  // GET /api/rooms/:code/events?pid=
  if (parts[3] === 'events' && req.method === 'GET') {
    const pid = url.searchParams.get('pid');
    if (seatOf(room, pid) < 0) return send(res, 403, { error: 'Join the room first' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write('retry: 1500\n\n');
    const c = { res, pid };
    (clients[code] ||= new Set()).add(c);
    broadcast(code);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); clients[code].delete(c); broadcast(code); });
    return;
  }

  // POST /api/rooms/:code/action
  if (parts[3] === 'action' && req.method === 'POST') {
    const b = await readBody(req);
    const seat = seatOf(room, b.pid);
    if (seat < 0) return send(res, 403, { error: 'You are not in this room' });
    const err = Game.apply(room.state, seat, b, drawFor(room));
    if (err) return send(res, 409, { error: err });
    room.touched = Date.now();
    saveRooms();
    broadcast(code);
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'not found' });
}

http.createServer((req, res) => {
  handle(req, res).catch((e) => { if (!res.headersSent) send(res, 400, { error: e.message }); });
}).listen(PORT, '0.0.0.0', () => console.log(`Truth or Lie listening on :${PORT}`));
