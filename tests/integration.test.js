// Integration test: real Node server + real Socket.IO clients (no browser).
// Covers discovery/health, static hosting, solo run, pause, room codes, errors,
// matchmaking, two-client state sync, enemies/score/lives/pickups, disconnect/
// reconnect, rematch and leave.

import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { spawnEnemy } from '../src/enemies.js';
import { START_LIVES_PER_PLAYER, DISCONNECT_GRACE_MS } from '../shared/constants.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let failed = 0;
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    failed++;
    results.push({ name, ok: false, err });
    console.log(`  FAIL  ${name} (${Date.now() - t0} ms)\n        ${String(err && err.stack || err).split('\n').slice(0, 4).join('\n        ')}`);
  }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const s = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 5000 });
    const t = setTimeout(() => { s.close(); reject(new Error('connect timeout')); }, 6000);
    s.once('connect', () => { clearTimeout(t); resolve(s); });
    s.once('connect_error', (e) => { clearTimeout(t); reject(e); });
  });
}

function req(socket, event, payload = {}, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for reply to ${event}`)), timeoutMs);
    socket.emit(event, payload, (res) => { clearTimeout(t); resolve(res); });
  });
}

async function waitUntil(fn, timeoutMs = 5000, label = 'condition') {
  const start = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch { v = false; }
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(20);
  }
}

/** Record server events + snapshots for one client socket. */
function track(socket) {
  const rec = { events: [], snaps: [], rooms: [], closed: [], warnings: [], replaced: 0 };
  for (const ev of ['game:start', 'stage:start', 'room:closed', 'boss:warning', 'game:victory']) {
    socket.on(ev, (data) => {
      if (ev === 'room:closed') rec.closed.push(data);
      else if (ev === 'boss:warning') rec.warnings.push(data);
      else rec.events.push({ ev, data, at: Date.now() });
    });
  }
  socket.on('room:update', (r) => { rec.rooms.push(r); if (rec.rooms.length > 60) rec.rooms.shift(); });
  socket.on('game:state', (s) => {
    rec.snaps.push(s);
    if (rec.snaps.length > 400) rec.snaps.shift();
    if (s && Array.isArray(s.events)) for (const e of s.events) rec.events.push({ ev: 'snap:' + e.e, data: e, snap: s, tick: s.tick, at: Date.now() });
  });
  socket.on('session:replaced', () => { rec.replaced++; });
  rec.latest = () => rec.snaps[rec.snaps.length - 1] || null;
  rec.room = () => rec.rooms[rec.rooms.length - 1] || null;
  rec.hasSnapEvent = (name) => rec.snaps.some((s) => (s.events || []).some((e) => e.e === name));
  rec.findSnapEvent = (name) => {
    for (let i = rec.snaps.length - 1; i >= 0; i--) {
      const e = (rec.snaps[i].events || []).find((x) => x.e === name);
      if (e) return { e, snap: rec.snaps[i] };
    }
    return null;
  };
  return rec;
}

const NEUTRAL = { l: false, r: false, u: false, d: false, j: false, jp: false, s: false, sp: false };

/** Send a held input for `ms` at ~60 Hz. Returns the last seq used. */
async function hold(socket, flags, ms, seq0 = 0) {
  let seq = seq0;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    seq++;
    socket.emit('game:input', { seq, ...NEUTRAL, ...flags });
    await sleep(15);
  }
  return seq;
}

function pOf(snap, slot) { return snap && snap.players ? snap.players.find((p) => p.slot === slot) || null : null; }

// ============================================================================
const server = createGameServer({ quiet: true, corsOrigins: '*' });
const { port } = await server.listen(0, '127.0.0.1');
const URL = `http://127.0.0.1:${port}`;
const sockets = [];
const open = async () => { const s = await connect(URL); sockets.push(s); return s; };
const roomOfCode = (code) => server.manager.getRoom(code);
const roomCount = () => server.manager.rooms.size;

console.log(`\nCONTRA CLASSIC integration tests (${URL})\n`);

// ----------------------------------------------------------------------------
await test('health + static hosting (frontend, shared modules, socket client, font)', async () => {
  const h = await fetch(URL + '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.headers.get('access-control-allow-origin'), '*');
  const health = await h.json();
  assert.equal(health.ok, true);
  assert.equal(health.service, 'contra-classic-server');
  assert.equal(typeof health.rooms, 'number');
  const st = await (await fetch(URL + '/api/status')).json();
  assert.equal(st.ok, true);
  const checks = [
    ['/', 'CONTRA CLASSIC'], ['/index.html', 'scr-lobby'], ['/css/style.css', 'Press Start 2P'],
    ['/js/main.js', 'GameClient'], ['/js/net.js', 'backendCandidates'], ['/js/renderer.js', 'class Renderer'],
    ['/js/audio.js', 'class AudioEngine'], ['/js/input.js', 'class InputManager'], ['/js/interp.js', 'SnapshotBuffer'],
    ['/shared/physics.js', 'applyPlayerInput'], ['/shared/stages.js', 'getStage'], ['/shared/constants.js', 'WEAPONS'],
    ['/vendor/socket.io.min.js', 'socket'], ['/config.js', 'CONTRA_CONFIG'],
  ];
  for (const [path, needle] of checks) {
    const r = await fetch(URL + path);
    assert.equal(r.status, 200, path + ' status');
    const body = await r.text();
    assert.ok(body.includes(needle), `${path} should include ${needle}`);
  }
  const font = await fetch(URL + '/vendor/PressStart2P-Regular.ttf');
  assert.equal(font.status, 200);
  assert.ok((await font.arrayBuffer()).byteLength > 50000);
  const spa = await fetch(URL + '/some/deep/link');
  assert.equal(spa.status, 200);
  assert.ok((await spa.text()).includes('CONTRA CLASSIC'));
});

// ----------------------------------------------------------------------------
let soloCode = '';
await test('solo: create -> auto-start -> stage/game events -> snapshots', async () => {
  const s = await open();
  const rec = track(s);
  const res = await req(s, 'room:create', { mode: 'solo' });
  assert.equal(res.ok, true);
  assert.equal(res.slot, 1);
  assert.equal(res.char, 'bill');
  assert.match(res.code, /^[A-Z0-9]{4,6}$/);
  assert.equal(res.started, true);
  assert.equal(typeof res.token, 'string');
  soloCode = res.code;
  globalThis.__solo = s;

  await waitUntil(() => rec.events.some((e) => e.ev === 'game:start'), 3000, 'game:start');
  const stageEv = rec.events.find((e) => e.ev === 'stage:start');
  const gameEv = rec.events.find((e) => e.ev === 'game:start');
  assert.ok(stageEv && gameEv, 'both events arrived');
  assert.ok(stageEv.at <= gameEv.at, 'stage:start precedes game:start');
  assert.equal(stageEv.data.stageIndex, 0);
  assert.equal(stageEv.data.name, 'JUNGLE');
  assert.equal(gameEv.data.lives, START_LIVES_PER_PLAYER);

  await waitUntil(() => rec.latest() && rec.latest().ph === 'playing', 3000, 'first playing snapshot');
  const snap = rec.latest();
  const room = roomOfCode(soloCode);
  assert.equal(room.startPlayerCount, 1);
  assert.equal(room.hpScale, 1);
  assert.equal(snap.players.length, 1);
  assert.equal(snap.players[0].slot, 1);
  assert.equal(snap.players[0].alive, 1);
  assert.equal(snap.players[0].weapon, 'rifle');
  assert.equal(snap.players[0].bombs, 1);
  assert.equal(snap.lives, 3);
  assert.equal(snap.score, 0);
  assert.equal(snap.st, 0);
  assert.equal(snap.ph, 'playing');
  assert.ok(Array.isArray(snap.enemies) && Array.isArray(snap.pb) && Array.isArray(snap.eb));
});

await test('solo: inputs move/shoot, server acks sequence, a late joiner is rejected', async () => {
  const s = globalThis.__solo;
  const rec = track(s);
  await waitUntil(() => rec.latest() !== null, 1500, 'solo snapshot');
  const first = rec.latest();
  const x0 = pOf(first, 1).x;
  const lastSeq = await hold(s, { r: true, s: true }, 520, 0);
  await waitUntil(() => {
    const p = pOf(rec.latest(), 1);
    return p && p.x > x0 + 30 && p.ack >= lastSeq;
  }, 3000, 'player moved & ack caught up');
  const snap = rec.latest();
  const p = pOf(snap, 1);
  assert.ok(p.x > x0 + 30, `x moved (${x0} -> ${p.x})`);
  assert.ok(p.ack >= lastSeq, `ack ${p.ack} >= ${lastSeq}`);
  // Shooting produced bullets and/or shoot events.
  const shot = rec.snaps.some((ss) => (ss.pb || []).some((b) => b[1] === 1)) || rec.hasSnapEvent('shoot');
  assert.ok(shot, 'player bullets appeared / shoot event emitted');
  assert.ok(snap.t > 0.3, 'stage time advanced');

  // A second player cannot join an in-progress solo room.
  const other = await open();
  const j = await req(other, 'room:join', { code: soloCode });
  assert.equal(j.ok, false);
  assert.equal(j.error, 'GAME_IN_PROGRESS');
  other.close();
});

await test('solo: server pause freezes the simulation, resume continues, leave closes room', async () => {
  const s = globalThis.__solo;
  const rec = track(s);
  const room = roomOfCode(soloCode);
  const r1 = await req(s, 'room:pause', { paused: true });
  assert.deepEqual(r1, { ok: true, paused: true });
  assert.equal(room.paused, true);
  await sleep(120);
  const frozenTick = room.tickCount;
  const snapCount = rec.snaps.length;
  await sleep(320);
  assert.equal(room.tickCount, frozenTick, 'room tick count must not advance while paused');
  const newSnaps = rec.snaps.slice(snapCount);
  assert.ok(newSnaps.every((ss) => !(ss.tick > frozenTick)), 'no snapshot may advance past frozen tick');
  assert.equal(rec.latest().ph, 'playing');

  const r2 = await req(s, 'room:pause', { paused: false });
  assert.deepEqual(r2, { ok: true, paused: false });
  await waitUntil(() => rec.snaps.some((ss) => ss.tick > frozenTick + 5), 2000, 'simulation resumes');

  const waveBefore = room.enemies.length + room.pending.length;
  assert.ok(waveBefore >= 0);
  // Leave -> room is destroyed.
  const left = await req(s, 'room:leave');
  assert.equal(left.ok, true);
  await waitUntil(() => roomCount() === 0, 1500, 'room destroyed after solo leave');
  assert.ok(room._destroyed);
});

// ----------------------------------------------------------------------------
let privCode = '', tokenA = '', tokenB = '';
const A = await open();
const recA = track(A);
await test('private room: create, join by code (case-insensitive), capacity/not-found errors', async () => {
  const res = await req(A, 'room:create', { mode: 'private' });
  assert.equal(res.ok, true);
  assert.equal(res.slot, 1);
  assert.equal(res.room.public, false);
  privCode = res.code; tokenA = res.token;

  const B = await open();
  const jb = await req(B, 'room:join', { code: privCode.toLowerCase() });
  assert.equal(jb.ok, true);
  assert.equal(jb.slot, 2);
  assert.equal(jb.char, 'lance');
  tokenB = jb.token;
  globalThis.__B = B;
  globalThis.__recB = track(B);
  const room = roomOfCode(privCode);
  assert.equal(room.isPublic, false);
  room.cancelAutoStart(false); // we drive the start manually in this suite
  await waitUntil(() => recA.room() && recA.room().players.length === 2, 2000, 'room:update with 2 players');
  const upd = recA.room();
  assert.equal(upd.players[0].slot, 1);
  assert.equal(upd.players[0].host, true);
  assert.equal(upd.players[1].slot, 2);
  assert.equal(upd.players[1].name, 'LANCE');

  const C = await open();
  assert.equal((await req(C, 'room:join', { code: privCode })).error, 'ROOM_FULL');
  assert.equal((await req(C, 'room:join', { code: 'QQQQ' })).error, 'ROOM_NOT_FOUND');
  assert.equal((await req(C, 'room:join', {})).error, 'MISSING_CODE');
  globalThis.__C = C;
});

await test('online: host starts -> both get stage/game:start, shared 6 lives, 1.35x enemy HP', async () => {
  const B = globalThis.__B, recB = globalThis.__recB;
  const room = roomOfCode(privCode);
  const start = await req(A, 'room:start');
  assert.equal(start.ok, true);
  await waitUntil(() => recA.events.some((e) => e.ev === 'game:start') && recB.events.some((e) => e.ev === 'game:start'), 2500, 'game:start on both');
  for (const rec of [recA, recB]) {
    const se = rec.events.find((e) => e.ev === 'stage:start');
    const ge = rec.events.find((e) => e.ev === 'game:start');
    assert.ok(se && ge, 'stage:start and game:start received');
    assert.equal(se.data.stageIndex, 0);
    assert.equal(ge.data.lives, START_LIVES_PER_PLAYER * 2);
  }
  assert.equal(room.startPlayerCount, 2);
  assert.equal(room.hpScale, 1.35);
  await waitUntil(() => recA.latest() && recB.latest() && recA.latest().tick > 5 && recB.latest().tick > 5, 2500, 'snapshots on both');
  const a = recA.latest(), b = recB.latest();
  assert.equal(a.players.length, 2);
  assert.equal(a.lives, 6);
  assert.equal(b.lives, 6);
  assert.equal(pOf(a, 2).char, 'lance');

  // Third player is refused; online rooms cannot be paused.
  const C = globalThis.__C;
  assert.equal((await req(C, 'room:join', { code: privCode })).error, 'ROOM_FULL');
  const pause = await req(B, 'room:pause', { paused: true });
  assert.equal(pause.ok, false);
  assert.equal(pause.error, 'MULTIPLAYER');
  assert.equal(room.paused, false);
  const nonHostStart = await req(B, 'room:start');
  assert.equal(nonHostStart.ok, false);
});

await test('sync: P1 movement and P2 shooting are seen by the other client', async () => {
  const B = globalThis.__B, recB = globalThis.__recB;
  const room = roomOfCode(privCode);
  const room0 = recA.latest();
  const x0 = pOf(room0, 1).x;
  const x2 = pOf(room0, 2).x;
  await hold(A, { r: true }, 500, 0);
  await waitUntil(() => {
    const a = recA.latest(), b = recB.latest();
    if (!a || !b) return false;
    return pOf(a, 1).x > x0 + 28 && pOf(b, 1).x > x0 + 28 && pOf(a, 1).ack >= 20;
  }, 3000, 'P1 movement mirrored to client B');
  const a1 = recA.latest(), b1 = recB.latest();
  assert.ok(Math.abs(pOf(a1, 1).x - pOf(b1, 1).x) < 0.01, 'same authoritative position on both clients');
  assert.ok(pOf(a1, 2).x === x2, 'P2 did not move');

  // P2 fires straight right; bullets are tagged with ownerSlot 2 and visible on A.
  await hold(B, { s: true }, 420, 0);
  await waitUntil(() => recA.snaps.some((ss) => (ss.pb || []).some((bl) => bl[1] === 2)), 2000, 'P2 bullets on A');
  assert.ok(recB.snaps.some((ss) => (ss.pb || []).some((bl) => bl[1] === 2)), 'P2 bullets on B');
  const shootEv = recA.findSnapEvent('shoot');
  assert.ok(shootEv && shootEv.e.slot >= 1, 'shoot event received');
  // Facing / aim came from server input.
  const p2 = pOf(recA.latest(), 2);
  assert.equal(p2.facing, 1);
});

await test('sync: shared score via real bullet kill, shared lives via death, pickup changes weapon', async () => {
  const B = globalThis.__B, recB = globalThis.__recB;
  const room = roomOfCode(privCode);
  const p1 = room.players.values().next().value;
  const p2 = [...room.players.values()].find((p) => p.slot === 2);
  p1.invuln = 5; p2.invuln = 5;
  // Spawn a soldier right in front of P1 and shoot it with real bullets.
  room.pbullets.length = 0; room.ebullets.length = 0;
  const feet = p1.body.y + p1.body.h;
  const sx = Math.min(p1.body.x + 90, room.cameraX + 430);
  const before = room.score;
  spawnEnemy(room, 'soldier', sx, feet - 22);
  const target = room.enemies[room.enemies.length - 1];
  target.hp = 1; target.vx = 0; target.speed = 0;
  // Keep the soldier still by re-pinning it until a bullet connects.
  let seq = 5000;
  const end = Date.now() + 2500;
  let killed = false;
  while (Date.now() < end && !killed) {
    target.x = Math.min(p1.body.x + 80, room.cameraX + 440); target.vx = 0; target.y = feet - 22;
    // P1 is locked at the camera's left side; hold right so the camera keeps P1 inside the view.
    seq++;
    A.emit('game:input', { seq, ...NEUTRAL, s: true, r: p1.body.x < room.cameraX + 200 });
    await sleep(15);
    killed = room.score > before;
  }
  assert.ok(killed, 'soldier was killed by player bullets');
  await waitUntil(() => {
    const a = recA.latest(), b = recB.latest();
    return a && b && a.score >= before + 100 && b.score >= before + 100 && a.score === b.score && a.lives === b.lives;
  }, 2000, 'shared score on both clients');
  await waitUntil(() => recA.hasSnapEvent('kill') && recB.hasSnapEvent('kill'), 2000, 'kill event on both');

  // Shared lives pool: P2 dies once -> lives 6 -> 5 on both clients.
  room.ebullets.length = 0;
  p2.invuln = 0;
  const livesBefore = room.lives;
  room.killPlayer(p2, 'test');
  await waitUntil(() => {
    const a = recA.latest(), b = recB.latest();
    return a && b && a.lives === livesBefore - 1 && b.lives === livesBefore - 1 && pOf(b, 2).alive === 0;
  }, 2000, 'shared lives decremented');
  await waitUntil(() => recA.hasSnapEvent('death') && recB.hasSnapEvent('death'), 2000, 'death event');
  // P2 respawns after RESPAWN_DELAY with invulnerability.
  await waitUntil(() => {
    const a = recA.latest();
    return a && pOf(a, 2).alive === 1 && pOf(a, 2).respawnIn === 0;
  }, 3500, 'P2 respawn');
  await waitUntil(() => recA.hasSnapEvent('respawn'), 1000, 'respawn event');

  // Weapon pickup: drop a Machine Gun on P2; weapon + shared score update on both clients.
  p2.invuln = 5;
  room.ebullets.length = 0;
  const score0 = room.score;
  room._spawnPickup('M', p2.body.x + 6, p2.body.y + 12);
  await waitUntil(() => p2.weapon === 'machine', 2000, 'P2 collects machine gun');
  await waitUntil(() => {
    const a = recA.latest(), b = recB.latest();
    return a && b && pOf(a, 2).weapon === 'machine' && pOf(b, 2).weapon === 'machine' && a.score === score0 + 300 && b.score === a.score;
  }, 2000, 'weapon sync + shared pickup score');
  await waitUntil(() => recA.hasSnapEvent('pickup') && recB.hasSnapEvent('pickup'), 2000, 'pickup event');
});

let B = null;
await test('reconnect: abrupt disconnect keeps slot, room:reconnect restores player, bad token rejected', async () => {
  B = globalThis.__B;
  const recB = globalThis.__recB;
  const room = roomOfCode(privCode);
  const before = room.players.size;
  // Simulate a network drop (transport close).
  B.io.engine.close();
  await waitUntil(() => {
    const r = recA.room();
    return r && r.players.length === 2 && r.players[1].connected === false;
  }, 2000, 'room:update shows P2 offline');
  await waitUntil(() => recA.snaps.some((ss) => (ss.events || []).some((e) => e.e === 'playerDisconnected' && e.slot === 2)), 2000, 'playerDisconnected event');
  const offline = recA.latest();
  assert.equal(pOf(offline, 2).connected, 0);
  assert.equal(room.players.size, before, 'slot is held during the grace period');
  assert.equal(room.connectedPlayers().length, 1);

  // Bad token must be rejected.
  const bad = await open();
  const badRes = await req(bad, 'room:reconnect', { code: privCode, token: 'nope' });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.error, 'ROOM_EXPIRED');
  bad.close();

  // New socket with the saved session token resumes the same slot.
  const B2 = await open();
  const recB2 = track(B2);
  const res = await req(B2, 'room:reconnect', { code: privCode, token: tokenB });
  assert.equal(res.ok, true);
  assert.equal(res.slot, 2);
  assert.equal(res.token, tokenB);
  assert.equal(room.players.size, 2);
  assert.equal(room.connectedPlayers().length, 2);
  await waitUntil(() => recA.room() && recA.room().players.find((p) => p.slot === 2).connected === true, 2000, 'P2 back online in room:update');
  await waitUntil(() => recA.hasSnapEvent('reconnected') && recB2.hasSnapEvent('reconnected'), 2000, 'reconnected event');
  await waitUntil(() => recB2.latest() && recB2.latest().ph === 'playing' && recB2.latest().players.length === 2, 2000, 'B2 receives snapshots');
  assert.equal(pOf(recA.latest(), 2).connected, 1);
  globalThis.__B2 = B2; globalThis.__recB2 = recB2;

  // Resuming from a second window replaces the first socket.
  const B3 = await open();
  const recB3 = track(B3);
  const res3 = await req(B3, 'room:reconnect', { code: privCode, token: tokenB });
  assert.equal(res3.ok, true);
  await waitUntil(() => recB2.replaced >= 1, 2000, 'old socket told session:replaced');
  await waitUntil(() => recB3.latest() && recB3.latest().players.length === 2, 2000, 'B3 receives snapshots');
  assert.equal(room.connectedPlayers().length, 2);
  assert.equal(room.players.size, 2);
  globalThis.__B3 = B3; globalThis.__recB3 = recB3;
});

await test('result + rematch: forced game over syncs to both, rematch auto-starts a fresh 6-life run at stage 1', async () => {
  const B3 = globalThis.__B3, recB3 = globalThis.__recB3;
  const room = roomOfCode(privCode);
  const players = [...room.players.values()];
  room.ebullets.length = 0;
  room.lives = 1; // last life: losing both soldiers ends the run
  for (const p of players) { p.invuln = 0; room.killPlayer(p, 'test'); }
  assert.equal(room.state, 'gameover');
  await waitUntil(() => recA.latest().ph === 'gameover' && recB3.latest().ph === 'gameover', 2000, 'gameover snapshot on both');
  const sA = recA.latest(), sB = recB3.latest();
  assert.equal(sA.score, sB.score);
  assert.equal(sA.lives, 0);
  assert.ok(recA.hasSnapEvent('gameover') && recB3.hasSnapEvent('gameover'), 'gameover event');
  await waitUntil(() => recA.room().state === 'gameover' && recB3.room().state === 'gameover', 2000, 'room:update gameover');

  // Rematch -> back to lobby with auto-start, then new run.
  room.events.length = 0;
  const beforeStarts = recA.events.filter((e) => e.ev === 'game:start').length;
  const rem = await req(A, 'room:rematch');
  assert.equal(rem.ok, true);
  assert.equal(room.state, 'lobby');
  assert.ok(room.startAt > Date.now() - 50, 'auto-start scheduled');
  await waitUntil(() => recA.room() && recA.room().state === 'lobby' && recA.room().players.length === 2, 1500, 'lobby room:update');
  await waitUntil(() => recA.events.filter((e) => e.ev === 'game:start').length > beforeStarts
    && recB3.events.some((e) => e.ev === 'game:start' && e.data.lives === 6), 4000, 'rematch auto-start');
  assert.equal(room.state, 'playing');
  assert.equal(room.lives, 6);
  assert.equal(room.score, 0);
  assert.equal(room.stageIndex, 0);
  await waitUntil(() => {
    const a = recA.latest();
    return a && a.tick > 3 && a.ph === 'playing' && a.st === 0 && a.score === 0 && a.lives === 6 && a.players.length === 2 && a.players.every((p) => p.alive === 1);
  }, 2500, 'fresh run snapshot');
  // Rematch while playing is rejected.
  const early = await req(A, 'room:rematch');
  assert.equal(early.ok, false);
  assert.equal(early.error, 'NOT_FINISHED');
});

await test('leave: remaining player keeps playing, empty room is destroyed', async () => {
  const B3 = globalThis.__B3, recB3 = globalThis.__recB3;
  const room = roomOfCode(privCode);
  const left = await req(B3, 'room:leave');
  assert.equal(left.ok, true);
  await waitUntil(() => recA.room() && recA.room().players.length === 1, 2000, 'room:update with 1 player');
  await waitUntil(() => recA.snaps.some((ss) => (ss.events || []).some((e) => e.e === 'playerLeft' && e.slot === 2)), 2000, 'playerLeft event');
  assert.equal(room.players.size, 1);
  assert.equal(room.state, 'playing');
  assert.ok(pOf(recA.latest(), 1) !== null);
  const tickNow = room.tickCount;
  await waitUntil(() => room.tickCount > tickNow + 4, 1500, 'room keeps simulating');

  const l2 = await req(A, 'room:leave');
  assert.equal(l2.ok, true);
  await waitUntil(() => !roomOfCode(privCode) && room._destroyed, 2000, 'room destroyed when empty');
  B3.close();
});

// ----------------------------------------------------------------------------
await test('quickmatch: two clients are matched into one public room and auto-start after countdown', async () => {
  const Q1 = await open();
  const r1 = await req(Q1, 'room:quickmatch');
  assert.equal(r1.ok, true);
  assert.equal(r1.created, true);
  assert.equal(r1.room.public, true);
  assert.equal(r1.slot, 1);
  const recQ1 = track(Q1);
  const recQ2Holder = { rec: null };
  const Q2 = await open();
  const r2 = await req(Q2, 'room:quickmatch');
  assert.equal(r2.ok, true);
  assert.equal(r2.created, false);
  assert.equal(r2.code, r1.code);
  assert.equal(r2.slot, 2);
  const recQ2 = track(Q2);
  const room = roomOfCode(r1.code);
  assert.ok(room.startAt > Date.now(), 'auto-start countdown armed');
  await waitUntil(() => recQ1.room() && recQ1.room().players.length === 2 && recQ1.room().startAt > 0, 1500, 'Q1 sees 2 players + countdown');

  // A third player does not disturb the full room: matchmaking opens a fresh room.
  const Q3 = await open();
  const r3 = await req(Q3, 'room:quickmatch');
  assert.equal(r3.ok, true);
  assert.equal(r3.created, true);
  assert.notEqual(r3.code, r1.code);
  const room3 = roomOfCode(r3.code);
  room3.cancelAutoStart(false);
  await req(Q3, 'room:leave');

  const t0 = Date.now();
  await waitUntil(() => recQ1.events.some((e) => e.ev === 'game:start') && recQ2.events.some((e) => e.ev === 'game:start'), 4500, 'auto-start game:start');
  assert.ok(Date.now() - t0 < 4000, 'auto-start fired after the short countdown');
  await waitUntil(() => recQ1.latest() && recQ2.latest() && recQ1.latest().tick > 2 && recQ2.latest().tick > 2, 2000, 'quickmatch snapshots');
  const s1 = recQ1.latest(), s2 = recQ2.latest();
  assert.equal(s1.players.length, 2);
  assert.equal(s1.lives, 6);
  assert.equal(s2.lives, 6);
  assert.equal(room.hpScale, 1.35);
  assert.equal(room.stageIndex, 0);

  await req(Q1, 'room:leave'); await req(Q2, 'room:leave');
  await waitUntil(() => !roomOfCode(r1.code), 2000, 'quickmatch room cleaned up');
  Q1.close(); Q2.close(); Q3.close();
});

// ----------------------------------------------------------------------------
for (const s of sockets) { try { s.close(); } catch { /* ignore */ } }
await sleep(150);
await server.close();
const alive = roomCount();
console.log(`\nLeftover rooms: ${alive}`);
console.log(`Integration: ${results.filter((r) => r.ok).length}/${results.length} passed`);
if (failed || alive !== 0) {
  console.error('INTEGRATION TESTS FAILED');
  process.exit(1);
}
process.exit(0);
