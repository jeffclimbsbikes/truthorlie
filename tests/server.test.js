const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function boot(rooms) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tol-test-'));
  if (rooms !== undefined) fs.writeFileSync(path.join(dir, 'rooms.json'), typeof rooms === 'string' ? rooms : JSON.stringify(rooms));
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/api/health')).ok) break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  // First SSE payload for a seat: its private view of the room.
  const snapshot = async (code, pid) => {
    const ctl = new AbortController();
    const r = await fetch(`${base}/api/rooms/${code}/events?pid=${pid}`, { signal: ctl.signal });
    const reader = r.body.getReader();
    let text = '';
    for (;;) {
      const { value } = await reader.read();
      text += Buffer.from(value).toString();
      const m = text.match(/data: (.*)\n\n/);
      if (m) { ctl.abort(); return JSON.parse(m[1]); }
    }
  };
  return { base, dir, call, snapshot, stop: () => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const pids = Array.from({ length: 9 }, (_, i) => `player-id-${i}-abcdefgh`);

test('a 3-player online round: join, start, double-committed guesses, reveal', async (t) => {
  const s = await boot();
  t.after(s.stop);
  const { code } = (await s.call('POST', '/api/rooms', { pid: pids[0], name: 'Ann' })).body;
  assert.strictEqual((await s.call('POST', `/api/rooms/${code}/join`, { pid: pids[1], name: 'Bo' })).body.seat, 1);
  assert.strictEqual((await s.call('POST', `/api/rooms/${code}/join`, { pid: pids[2], name: 'Cy' })).body.seat, 2);
  assert.strictEqual((await s.call('POST', `/api/rooms/${code}/join`, { pid: pids[1], name: 'Bo2' })).body.seat, 1, 'rejoin keeps the seat');

  assert.strictEqual((await s.call('POST', `/api/rooms/${code}/action`, { pid: pids[0], type: 'start' })).status, 200);
  const act = (i, a) => s.call('POST', `/api/rooms/${code}/action`, { pid: pids[i], ...a });
  assert.strictEqual((await act(1, { type: 'lock', choice: 'lie' })).status, 409, 'only the teller locks');
  assert.strictEqual((await act(0, { type: 'lock', choice: 'lie' })).status, 200);

  assert.strictEqual((await act(1, { type: 'guess', guess: 'lie' })).status, 200);
  assert.strictEqual((await act(1, { type: 'guess', guess: 'truth' })).status, 409, 'cannot change a locked guess');
  const mid = await s.snapshot(code, pids[2]);
  assert.strictEqual(mid.view.card, null);
  assert.deepStrictEqual(mid.view.guesses, {}, 'other guessers cannot see Bo’s guess');
  assert.deepStrictEqual(mid.view.guessed, [1]);

  assert.strictEqual((await act(2, { type: 'guess', guess: 'truth' })).status, 200);
  const end = await s.snapshot(code, pids[2]);
  assert.strictEqual(end.view.phase, 'reveal');
  assert.deepStrictEqual(end.view.scores, [1, 1, 0]);
  assert.ok(end.view.card);
  assert.strictEqual(end.you, 2);
});

test('rooms hold at most 8 players and refuse newcomers once the game has started', async (t) => {
  const s = await boot();
  t.after(s.stop);
  const { code } = (await s.call('POST', '/api/rooms', { pid: pids[0], name: 'P0' })).body;
  for (let i = 1; i < 8; i++) assert.strictEqual((await s.call('POST', `/api/rooms/${code}/join`, { pid: pids[i], name: 'P' + i })).status, 200);
  const full = await s.call('POST', `/api/rooms/${code}/join`, { pid: pids[8], name: 'late' });
  assert.strictEqual(full.status, 409);
  assert.match(full.body.error, /full/);

  const { code: c2 } = (await s.call('POST', '/api/rooms', { pid: pids[0], name: 'A' })).body;
  assert.strictEqual((await s.call('POST', `/api/rooms/${c2}/action`, { pid: pids[0], type: 'start' })).status, 409, 'cannot start alone');
  await s.call('POST', `/api/rooms/${c2}/join`, { pid: pids[1], name: 'B' });
  await s.call('POST', `/api/rooms/${c2}/action`, { pid: pids[0], type: 'start' });
  const late = await s.call('POST', `/api/rooms/${c2}/join`, { pid: pids[2], name: 'C' });
  assert.strictEqual(late.status, 409);
  assert.strictEqual((await s.call('POST', `/api/rooms/${c2}/join`, { pid: pids[1], name: 'B' })).status, 200, 'seated players can reconnect');
});

test('old two-seat rooms in rooms.json load and keep playing', async (t) => {
  const card = { id: 'b1', c: 'fact', e: '💡', t: 'A test fact' };
  const old = {
    GUESS: {
      code: 'GUESS', seats: ['old-pid-guesser1', 'old-pid-teller-01'], used: ['b1'], touched: Date.now(),
      state: {
        players: [{ name: 'Jeff' }, { name: 'Diana' }], scores: [3, 4], round: 8, teller: 1, starter: 0, phase: 'guess',
        card, choice: 'lie', guess: null, history: [{ round: 7, teller: 0, card, choice: 'truth', guess: 'lie', point: 0 }], target: 10, winner: null, modes: ['fact'],
      },
    },
    LOBBY: { code: 'LOBBY', seats: ['old-pid-lobby-01', null], used: [], touched: Date.now(), state: { players: [{ name: 'Solo' }, null], scores: [0, 0], round: 0, teller: 0, starter: 0, phase: 'lobby', card: null, choice: null, guess: null, history: [], target: 10, winner: null, modes: ['fact'] } },
    BROKEN: { code: 'BROKEN', state: 42 },
    NULLY: null,
  };
  const s = await boot(old);
  t.after(s.stop);
  assert.strictEqual((await s.call('GET', '/api/health')).body.rooms, 2);

  const snap = await s.snapshot('GUESS', 'old-pid-guesser1');
  assert.strictEqual(snap.you, 0);
  assert.deepStrictEqual(snap.view.history[0].guesses, { 1: 'lie' });
  const g = await s.call('POST', '/api/rooms/GUESS/action', { pid: 'old-pid-guesser1', type: 'guess', guess: 'lie' });
  assert.strictEqual(g.status, 200);
  const after = await s.snapshot('GUESS', 'old-pid-teller-01');
  assert.strictEqual(after.view.phase, 'reveal');
  assert.deepStrictEqual(after.view.scores, [4, 4]);

  const j = await s.call('POST', '/api/rooms/LOBBY/join', { pid: 'someone-new-0001', name: 'Friend' });
  assert.strictEqual(j.body.seat, 1);
  const third = await s.call('POST', '/api/rooms/LOBBY/join', { pid: 'someone-new-0002', name: 'Third' });
  assert.strictEqual(third.body.seat, 2);
});

test('garbage rooms.json does not stop the server from starting', async (t) => {
  for (const content of ['{not json', '[]', '"x"', 'null']) {
    const s = await boot(content);
    const health = await s.call('GET', '/api/health');
    s.stop();
    assert.strictEqual(health.status, 200);
  }
});
