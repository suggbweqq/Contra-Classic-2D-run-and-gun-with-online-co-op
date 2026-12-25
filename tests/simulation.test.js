// Simulation + client-module tests. No network or browser required:
//   - shared physics, weapons, pickups, bomb, lives, game over, rematch
//   - full 8-stage runs (solo + 2-player co-op) driven by an input bot
//   - snapshot interpolation and backend candidate discovery helpers

import assert from 'node:assert/strict';
import {
  DT, PHYS, VIEW_W, START_LIVES_PER_PLAYER, WEAPONS, SPECIAL_COOLDOWN, SPECIAL_DAMAGE,
  BOSS_CLEAR_DELAY, RESPAWN_DELAY, INVULN_TIME, STAGE_NAMES, ENEMY_INFO,
} from '../shared/constants.js';
import { getAim } from '../shared/physics.js';
import { getStage, findSupport } from '../shared/stages.js';
import { STAGE_DEFS } from '../shared/stage-data.js';
import { spawnEnemy } from '../src/enemies.js';
import { createLocalRoom, joinLocal } from './helpers.js';
import { Bot, runBots } from './bot.js';
import { interpolateSnapshot, SnapshotBuffer } from '../public/js/interp.js';
import { backendCandidates } from '../public/js/net.js';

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
    console.log(`  FAIL  ${name} (${Date.now() - t0} ms)\n        ${String(err && err.stack || err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

const NEUTRAL = { l: false, r: false, u: false, d: false, j: false, jp: false, s: false, sp: false };

function startLocal(n, code = 'SIM1', opts = {}) {
  const ctx = createLocalRoom(code);
  ctx.players = [];
  for (let i = 0; i < n; i++) ctx.players.push(joinLocal(ctx.room, 'sock' + (i + 1)).player);
  if (opts.onBeforeStart) opts.onBeforeStart(ctx);
  ctx.room.requestStart();
  return ctx;
}

/** Queue `ticks` copies of the same input (jump/special edges only on the first). */
function press(room, player, flags, ticks, seqRef = { n: 0 }) {
  for (let i = 0; i < ticks; i++) {
    const seq = ++seqRef.n;
    const f = i === 0 ? flags : { ...flags, jp: false, sp: false };
    room.queueInput(player, { seq, ...NEUTRAL, ...f });
    room.tick(DT);
  }
  return seqRef.n;
}

/** Events logged in a drained snapshot plus any still pending on the room. */
function evs(room, log, mark = 0) { return [...log.events.slice(mark), ...room.events]; }

/** Hook a room to record every event broadcast to clients without storing snapshots. */
function instrument(room) {
  const log = {
    events: [], transport: [], bossMaxHp: {}, bossType: {}, bossRect: {}, snapCount: 0, lastSnap: null,
    maxCamByStage: {}, stageOrder: [], firstTickByStage: {}, lastTickByStage: {},
  };
  const origBuild = room.buildSnapshot.bind(room);
  room.buildSnapshot = (inc = true) => {
    const snap = origBuild(inc);
    log.lastSnap = snap;
    const st = snap.st;
    if (snap.boss && log.bossMaxHp[st] === undefined) {
      log.bossMaxHp[st] = snap.boss.maxHp;
      log.bossType[st] = snap.boss.type;
      log.bossRect[st] = { x: snap.boss.x, y: snap.boss.y, w: snap.boss.w, h: snap.boss.h };
    }
    if (snap.cx > (log.maxCamByStage[st] ?? -1)) log.maxCamByStage[st] = snap.cx;
    if (log.firstTickByStage[st] === undefined) { log.firstTickByStage[st] = room.tickCount; log.stageOrder.push(st); }
    log.lastTickByStage[st] = room.tickCount;
    if (inc && snap.events && snap.events.length) {
      for (const e of snap.events) log.events.push({ ...e, _st: st, _t: snap.t, _tick: room.tickCount });
    }
    log.snapCount++;
    return snap;
  };
  room.io.to = () => ({
    emit(event, payload) {
      if (event !== 'game:state') log.transport.push({ event, payload });
    },
  });
  return log;
}

const hasEv = (log, name, pred = () => true) => log.events.some((e) => e.e === name && pred(e));

console.log('\nCONTRA CLASSIC simulation + client module tests\n');

// ============================================================================
// 1. Movement, physics and camera
// ============================================================================
await test('physics: run speed, jump arc, crouch hitbox, prone lock, drop-through, 8-way aim', async () => {
  const { room, players, manager } = startLocal(1, 'PHYS');
  try {
    const p = players[0];
    p.invuln = 100;
    room.enemies.length = 0; room.pending.length = 0;
    press(room, p, {}, 2); // settle onto the ground
    const x0 = p.body.x;
    assert.equal(x0, 42);
    assert.equal(p.body.y, 200);
    assert.equal(p.body.onGround, true);
    press(room, p, { r: true }, 60);
    assert.ok(Math.abs((p.body.x - x0) - PHYS.RUN_SPEED * 1.0) < 1.5, `ran ~112px in 1s (got ${(p.body.x - x0).toFixed(1)})`);
    assert.equal(p.body.vx, PHYS.RUN_SPEED);
    assert.equal(p.body.facing, 1);

    // Jump: 1 tick of jump+jumpPressed, then keep holding jump for 48 ticks.
    // Move to a clear patch of ground (no overhead ledge) first.
    room.pending.length = 0; room.enemies.length = 0;
    p.body.x = 56; p.body.y = 200; p.body.vx = 0; p.body.vy = 0; p.body.onGround = true;
    const yGround = p.body.y;
    let peak = yGround;
    const seqRef = { n: 1000 };
    press(room, p, { j: true, jp: true }, 1, seqRef);
    assert.equal(p.body.onGround, false);
    assert.ok(p.body.vy < 0);
    for (let i = 0; i < 48; i++) {
      press(room, p, { j: true }, 1, seqRef);
      if (p.body.y < peak) peak = p.body.y;
    }
    assert.ok(yGround - peak > 44 && yGround - peak < 56, `jump apex ~49.7px (got ${(yGround - peak).toFixed(1)})`);
    assert.equal(p.body.onGround, true, 'landed again');
    assert.equal(p.body.y, yGround);

    // Crouch: hitbox shrinks to 14px, feet stay planted, cannot walk while prone.
    room.enemies.length = 0; room.pending.length = 0;
    const xBeforeCrouch = p.body.x;
    press(room, p, { d: true }, 4);
    assert.equal(p.body.prone, true);
    assert.equal(p.body.h, PHYS.PRONE_H);
    assert.equal(p.body.y + p.body.h, yGround + PHYS.H);
    press(room, p, { d: true, r: true }, 20);
    assert.ok(Math.abs(p.body.x - xBeforeCrouch) < 0.01, 'no horizontal movement while prone');
    assert.equal(p.body.prone, true);
    // Prone shot fires from the low muzzle (aim stays horizontal).
    const aimProne = getAim(p.body, { down: true, right: true, up: false });
    assert.deepEqual(aimProne, { ax: 1, ay: 0, facing: 1 });
    press(room, p, {}, 3);
    assert.equal(p.body.prone, false);
    assert.equal(p.body.h, PHYS.H);
    assert.equal(p.body.y, yGround);

    // One-way ledge: stand on it, then drop through with down+jump.
    const stage = room.stage;
    const ledge = stage.platforms.find((pl) => pl.kind === 'ledge');
    assert.ok(ledge, 'stage 1 has one-way ledges');
    p.body.x = ledge.x + 20; p.body.y = ledge.y - PHYS.H; p.body.vx = 0; p.body.vy = 0; p.body.onGround = true;
    room.cameraX = Math.max(0, p.body.x - 100);
    press(room, p, {}, 2);
    assert.equal(p.body.onGround, true);
    assert.equal(p.body.y, ledge.y - PHYS.H, 'stands on one-way ledge');
    const feetBefore = p.body.y + p.body.h;
    press(room, p, { d: true, j: true, jp: true }, 1);
    assert.equal(p.body.dropTimer > 0, true, 'drop timer armed');
    press(room, p, {}, 30);
    assert.ok(p.body.y + p.body.h > ledge.y + 8, 'fell through the one-way ledge');
    assert.ok(p.body.y + p.body.h >= feetBefore, 'landed below');
    assert.equal(p.body.onGround, true);

    // 8-way aim table.
    const groundBody = { x: 0, y: 0, h: 24, onGround: true, prone: false, facing: 1 };
    const D = Math.SQRT1_2;
    const aim = (body, inp) => getAim(body, { left: false, right: false, up: false, down: false, ...inp });
    let a = aim(groundBody, { right: true, up: true });
    assert.ok(Math.abs(a.ax - D) < 1e-9 && Math.abs(a.ay + D) < 1e-9 && a.facing === 1, 'up-right diagonal');
    a = aim(groundBody, { left: true, up: true });
    assert.ok(Math.abs(a.ax + D) < 1e-9 && Math.abs(a.ay + D) < 1e-9 && a.facing === -1, 'up-left diagonal');
    a = aim(groundBody, { up: true });
    assert.deepEqual(a, { ax: 0, ay: -1, facing: 1 }, 'straight up keeps facing');
    a = aim({ ...groundBody, onGround: false }, { left: true, down: true });
    assert.ok(Math.abs(a.ax + D) < 1e-9 && Math.abs(a.ay - D) < 1e-9, 'airborne down-left diagonal');
    a = aim({ ...groundBody, onGround: false }, { down: true });
    assert.deepEqual(a, { ax: 0, ay: 1, facing: 1 }, 'straight down in air');
    a = aim(groundBody, { left: true, down: true });
    assert.deepEqual(a, { ax: -1, ay: 0, facing: -1 }, 'down on the ground just faces left');
    a = aim({ ...groundBody, facing: -1 }, { right: true });
    assert.deepEqual(a, { ax: 1, ay: 0, facing: 1 }, 'running flips facing');
    a = aim({ ...groundBody, prone: true, onGround: true }, { left: true, up: true });
    assert.deepEqual(a, { ax: 1, ay: 0, facing: 1 }, 'prone aim is horizontal only and the prone body cannot turn');
    a = aim({ ...groundBody, prone: true, onGround: true, facing: -1 }, { right: true, up: true });
    assert.deepEqual(a, { ax: -1, ay: 0, facing: -1 }, 'prone keeps the facing it went down with');
  } finally { manager.destroyRoom(room); }
});

await test('physics: camera follows player, clamps to view bounds, locks at boss arena', async () => {
  const { room, players, manager } = startLocal(1, 'CAM');
  try {
    const p = players[0];
    p.invuln = 500;
    room.enemies.length = 0; room.pending.length = 0;
    // Let the real autopilot run right (jumping over blocks and gaps) and watch
    // the camera: it must never move backwards, never chase faster than 94 px/s
    // and always keep the player inside the view bounds.
    const bot = new Bot(room, p, { assist: true });
    let prevCam = room.cameraX;
    let movedTicks = 0;
    for (let i = 0; i < 900; i++) {
      bot.nextInput();
      room.tick(DT);
      const d = room.cameraX - prevCam;
      if (d > 1e-9) {
        movedTicks++;
        assert.ok(d <= 94 * DT + 0.01, `camera scroll rate <= 94 px/s (got ${(d / DT).toFixed(1)} px/s)`);
      } else {
        assert.ok(d >= -1e-9, 'camera never scrolls backwards');
      }
      assert.ok(p.body.x <= room.cameraX + VIEW_W - PHYS.W - 4 + 0.01, 'player stays inside camera right bound');
      assert.ok(p.body.x >= room.cameraX + 4 - 0.01, 'player stays inside camera left bound');
      // The camera never runs off ahead of the player: the lead stays near 58% of the view.
      assert.ok(room.cameraX === 0 || room.cameraX <= p.body.x - VIEW_W * 0.58 + 4.5, `camera lead bounded (cam ${room.cameraX.toFixed(1)}, player ${p.body.x.toFixed(1)})`);
      prevCam = room.cameraX;
    }
    assert.ok(movedTicks > 60, `camera followed the player for ${movedTicks} ticks`);
    assert.ok(room.cameraX > 300, `camera scrolled (${room.cameraX.toFixed(1)})`);
    assert.equal(room.bossTriggered, false);

    // Teleport to the end: scrolling locks at arenaX and the boss appears.
    room.enemies.length = 0; room.pending.length = 0; room.ebullets.length = 0;
    p.body.x = room.stage.arenaX + 120; p.body.y = 200; p.body.vx = 0; p.body.vy = 0;
    room.cameraX = room.stage.arenaX;
    for (let i = 0; i < 20; i++) { room.queueInput(p, { seq: 1000 + i, ...NEUTRAL, r: true }); room.tick(DT); }
    assert.equal(room.bossTriggered, true);
    assert.ok(room.boss && room.boss.state === 'fight');
    assert.equal(room.cameraX, room.stage.arenaX, 'camera locked at arena');
    assert.ok(p.body.x <= room.stage.arenaX + VIEW_W - PHYS.W - 4 + 0.01);
  } finally { manager.destroyRoom(room); }
});

// ============================================================================
// 2. Weapons, pickups, upgrades
// ============================================================================
await test('weapons: every gun fires its classic pattern, level 2 upgrades stats', async () => {
  const { room, players, manager } = startLocal(1, 'WEAP');
  try {
    const p = players[0];
    p.invuln = 500;
    room.enemies.length = 0; room.pending.length = 0; room.cameraX = 0; p.body.x = 100; p.body.y = 200; p.body.vy = 0; p.body.vx = 0;
    const shootOnce = (weapon, level) => {
      room.pbullets.length = 0; room.enemies.length = 0; room.pending.length = 0; room.ebullets.length = 0;
      p.weapon = weapon; p.weaponLevel = level; p.fireCooldown = 0;
      room.queueInput(p, { seq: 5000 + Math.floor(Math.random() * 1000), ...NEUTRAL, s: true });
      room.tick(DT);
      room.enemies.length = 0;
      return { bullets: room.pbullets.splice(0, room.pbullets.length), cooldown: p.fireCooldown };
    };
    const r1 = shootOnce('rifle', 1);
    assert.equal(r1.bullets.length, 1); assert.equal(r1.bullets[0].damage, 1); assert.ok(Math.abs(r1.bullets[0].vx - 440) < 1); assert.ok(Math.abs(r1.cooldown - WEAPONS.rifle.cooldown) < 1e-6);
    const r2 = shootOnce('rifle', 2);
    assert.equal(r2.bullets.length, 1); assert.equal(r2.bullets[0].damage, 2); assert.ok(Math.abs(r2.cooldown - WEAPONS.rifle.cooldown * 0.8) < 1e-6);
    const m1 = shootOnce('machine', 1);
    assert.equal(m1.bullets.length, 1); assert.equal(m1.bullets[0].damage, 1); assert.ok(Math.abs(m1.cooldown - 0.075) < 1e-6);
    const m2 = shootOnce('machine', 2);
    assert.equal(m2.bullets[0].damage, 2); assert.ok(Math.abs(m2.cooldown - 0.075 * 0.8) < 1e-6);
    const s1 = shootOnce('spread', 1);
    assert.equal(s1.bullets.length, 5); assert.equal(new Set(s1.bullets.map((b) => Math.round(Math.atan2(b.vy, b.vx) * 1000))).size, 5, '5 distinct fan angles');
    const s2 = shootOnce('spread', 2);
    assert.equal(s2.bullets.length, 7);
    const l1 = shootOnce('laser', 1);
    assert.equal(l1.bullets.length, 1); assert.equal(l1.bullets[0].damage, 2); assert.equal(l1.bullets[0].pierce, 3); assert.ok(Math.abs(l1.bullets[0].vx - 820) < 1);
    const l2 = shootOnce('laser', 2);
    assert.equal(l2.bullets[0].damage, 3); assert.equal(l2.bullets[0].pierce, 4);
    const f1 = shootOnce('fire', 1);
    assert.equal(f1.bullets[0].damage, 3); assert.equal(f1.bullets[0].radius, 6); assert.equal(f1.bullets[0].weapon, 'fire');
    const f2 = shootOnce('fire', 2);
    assert.equal(f2.bullets[0].damage, 5); assert.equal(f2.bullets[0].radius, 8);
    // Cooldown prevents firing every tick.
    room.pbullets.length = 0; p.weapon = 'rifle'; p.weaponLevel = 1; p.fireCooldown = 0;
    room.queueInput(p, { seq: 6001, ...NEUTRAL, s: true }); room.tick(DT);
    const n1 = room.pbullets.length;
    room.queueInput(p, { seq: 6002, ...NEUTRAL, s: true }); room.tick(DT);
    assert.ok(n1 >= 1 && room.pbullets.length <= n1 + 1, 'rate limited by cooldown');
    assert.ok(p.fireCooldown > 0);
  } finally { manager.destroyRoom(room); }
});

await test('pickups: same weapon upgrades, new weapon resets, U powers up + adds bomb, death resets rifle', async () => {
  const { room, players, manager } = startLocal(1, 'PICK');
  try {
    const log = instrument(room);
    const p = players[0];
    p.invuln = 500;
    room.enemies.length = 0; room.pending.length = 0; room.ebullets.length = 0;
    const collect = (key) => {
      room.enemies.length = 0; room.pending.length = 0; room.ebullets.length = 0;
      p.body.x = 100; p.body.y = 200; p.body.vx = 0; p.body.vy = 0; room.cameraX = 0;
      const mark = log.events.length;
      room._spawnPickup(key, p.body.x + 6, p.body.y + 12);
      let ev = null;
      for (let i = 0; i < 70 && !ev; i++) {
        room.queueInput(p, { seq: 7000 + i, ...NEUTRAL });
        room.tick(DT);
        ev = log.events.slice(mark).find((e) => e.e === 'pickup');
      }
      assert.ok(ev, `pickup ${key} was collected`);
      assert.ok(log.events.slice(mark).some((e) => e.e === 'podDrop' && e.key === key));
      return ev;
    };
    let score = room.score;
    let ev = collect('S');
    assert.equal(ev.key, 'S'); assert.equal(p.weapon, 'spread'); assert.equal(p.weaponLevel, 1); assert.equal(room.score, score + 300);
    score = room.score;
    collect('S');
    assert.equal(p.weapon, 'spread'); assert.equal(p.weaponLevel, 2); assert.equal(room.score, score + 300);
    score = room.score;
    collect('U');
    assert.equal(p.weapon, 'spread'); assert.equal(p.weaponLevel, 2); assert.equal(p.specialCharges, 2); assert.equal(room.score, score + 500);
    score = room.score;
    collect('U');
    assert.equal(p.specialCharges, 2, 'bomb charges capped at 2'); assert.equal(p.weaponLevel, 2); assert.equal(room.score, score + 500);
    collect('L');
    assert.equal(p.weapon, 'laser'); assert.equal(p.weaponLevel, 1, 'different weapon starts at level 1');
    // Level 2 of the new weapon after a second pickup.
    collect('L');
    assert.equal(p.weaponLevel, 2);
    // Death resets weapon + level.
    p.invuln = 0;
    room.killPlayer(p, 'test');
    assert.equal(p.weapon, 'rifle'); assert.equal(p.weaponLevel, 1);
    // Respawn after RESPAWN_DELAY with invulnerability and a fresh bomb.
    p.specialCharges = 0;
    press(room, p, {}, 95);
    assert.equal(p.alive, true);
    assert.equal(p.weapon, 'rifle'); assert.equal(p.weaponLevel, 1); assert.equal(p.specialCharges, 1);
    assert.ok(p.invuln > 1.5 && p.invuln <= INVULN_TIME);
  } finally { manager.destroyRoom(room); }
});

// ============================================================================
// 3. Smart bomb
// ============================================================================
await test('bomb: clears enemy bullets, hits enemies in radius, extends reach to bosses, has cooldown/charges', async () => {
  const { room, players, manager } = startLocal(1, 'BOMB');
  try {
    const log = instrument(room);
    const p = players[0];
    p.invuln = 500;
    const stage = room.stage;
    // Enter the boss arena.
    room.enemies.length = 0; room.pending.length = 0;
    room.cameraX = stage.arenaX;
    p.body.x = stage.arenaX + 120; p.body.y = 200; p.body.vx = 0; p.body.vy = 0;
    room.queueInput(p, { seq: 1, ...NEUTRAL });
    room.tick(DT);
    const boss = room.boss;
    assert.ok(boss && boss.state === 'fight', 'boss triggered in arena');
    const hp0 = boss.hp;
    room.ebullets.length = 0;

    // Player far left (boss 224+ px away): bomb hits nearby enemies + clears bullets, NOT the boss.
    p.body.x = stage.arenaX + 10; p.body.vx = 0; p.body.y = 200;
    const near = spawnEnemy(room, 'soldier', p.body.x + 50, 202); // soldier y: 224-22
    const far = spawnEnemy(room, 'soldier', p.body.x + 300, 202);
    room.fireEnemyBullet(p.body.x + 60, 180, 0, 100);
    room.fireEnemyBullet(p.body.x + 90, 150, 1.5, 120);
    room.fireEnemyBullet(p.body.x + 120, 140, 3.14, 110);
    assert.equal(room.ebullets.length, 3);
    const nearRef = room.enemies[room.enemies.length - 2];
    const farRef = room.enemies[room.enemies.length - 1];
    nearRef.hp = 12; // survives with 4 hp so we can read the exact damage
    farRef.hp = 5; farRef.vx = 0;
    room.queueInput(p, { seq: 2, ...NEUTRAL, sp: true });
    room.tick(DT);
    assert.equal(room.ebullets.length, 0, 'all enemy bullets cleared');
    assert.equal(nearRef.hp, 12 - SPECIAL_DAMAGE, 'enemy in radius took bomb damage');
    assert.equal(farRef.hp, 5, 'enemy outside radius untouched');
    assert.equal(boss.hp, hp0, 'boss out of extended reach untouched');
    assert.equal(p.specialCharges, 0);
    assert.ok(p.specialCooldown > SPECIAL_COOLDOWN - 0.05 && p.specialCooldown <= SPECIAL_COOLDOWN);
    assert.ok(hasEv({ events: evs(room, log) }, 'bomb'), 'bomb event emitted');
    // No charges / on cooldown: pressing again does nothing.
    const bombCount = () => evs(room, log).filter((e) => e.e === 'bomb').length;
    const b0 = bombCount();
    room.enemies.length = 0; room.ebullets.length = 0;
    room.queueInput(p, { seq: 3, ...NEUTRAL, sp: true });
    room.tick(DT);
    assert.equal(bombCount(), b0, 'cannot bomb with 0 charges');
    p.specialCharges = 1;
    room.queueInput(p, { seq: 4, ...NEUTRAL, sp: true });
    room.tick(DT);
    assert.equal(bombCount(), b0, 'cannot bomb during cooldown');
    assert.equal(p.specialCharges, 1);

    // Close to the boss (within radius + 70): bomb damages the boss for 16.
    room.ebullets.length = 0; room.enemies.length = 0;
    p.body.x = boss.x - 100; p.body.vx = 0; p.body.y = 200;
    p.specialCharges = 1; p.specialCooldown = 0;
    const hp1 = boss.hp;
    const mark1 = log.events.length;
    room.queueInput(p, { seq: 5, ...NEUTRAL, sp: true });
    room.tick(DT);
    assert.equal(boss.hp, hp1 - SPECIAL_DAMAGE * 2, 'boss took 16 bomb damage');
    assert.ok(evs(room, log, mark1).some((e) => e.e === 'bomb'), 'second bomb event');
    assert.ok(evs(room, log, mark1).some((e) => e.e === 'bossHit'), 'bossHit event');

    // Bomb damage can finish a boss: force low hp and confirm dying phase + bossDown.
    const mark2 = log.events.length;
    boss.hp = 5; p.specialCharges = 1; p.specialCooldown = 0;
    room.queueInput(p, { seq: 6, ...NEUTRAL, sp: true });
    room.tick(DT);
    assert.equal(boss.state, 'dying');
    assert.equal(room.phase, 'dying');
    const down = evs(room, log, mark2).find((e) => e.e === 'bossDown');
    assert.ok(down, 'bossDown event emitted');
    assert.equal(down.bonus, 8000);
    assert.equal(down.type, 'jungle_gate');
    assert.equal(room.score, 8000, 'only the boss bonus was scored so far');
  } finally { manager.destroyRoom(room); }
});

// ============================================================================
// 4. Lives, invulnerability, pits, extra life, game over, rematch
// ============================================================================
await test('lives: invulnerability blocks deaths but not pits, respawn, extra life, game over, rematch', async () => {
  const { room, players, manager } = startLocal(1, 'LIFE');
  try {
    const log = instrument(room);
    const p = players[0];
    // Events either still pending on the room or already drained into a broadcast snapshot.
    const drain = (mark) => [...room.events, ...log.events.slice(mark)];
    assert.equal(room.lives, START_LIVES_PER_PLAYER);
    assert.equal(p.invuln, 2);
    // Spawn invulnerability protects.
    let mark = log.events.length;
    room.killPlayer(p, 'bullet');
    assert.equal(p.alive, true); assert.equal(room.lives, 3);
    assert.ok(!drain(mark).some((e) => e.e === 'death'), 'no death while invulnerable');

    // Real death consumes a shared life and schedules a respawn.
    p.invuln = 0;
    room.killPlayer(p, 'bullet');
    assert.equal(p.alive, false); assert.equal(room.lives, 2);
    const death = room.events.find((e) => e.e === 'death');
    assert.ok(death && death.cause === 'bullet' && death.slot === 1);
    press(room, p, {}, 80);
    assert.equal(p.alive, false, 'still waiting to respawn at 1.33s');
    press(room, p, {}, 15);
    assert.equal(p.alive, true, 'respawned after RESPAWN_DELAY');
    assert.equal(room.lives, 2);
    assert.ok(p.invuln > 2.0, 'respawn invulnerability');
    assert.ok(log.events.slice(mark).some((e) => e.e === 'respawn'), 'respawn event broadcast');
    assert.equal(room.ebullets.length >= 0, true);

    // Falling into a pit kills even through invulnerability.
    const stage = room.stage;
    const gap = stage.gaps[0];
    assert.ok(gap && gap.w >= 32, 'stage 1 has a real pit');
    p.invuln = 50;
    room.cameraX = gap.x - 200;
    p.body.x = gap.x + 10; p.body.y = 80; p.body.vx = 0; p.body.vy = 0; p.body.onGround = false;
    p.body.prone = false; p.body.h = PHYS.H;
    room.enemies.length = 0; room.pending.length = 0; room.ebullets.length = 0;
    mark = log.events.length;
    let fellTicks = 0;
    let lastInvuln = 0;
    for (; fellTicks < 90 && p.alive; fellTicks++) {
      room.enemies.length = 0; room.pending.length = 0; room.ebullets.length = 0;
      lastInvuln = p.invuln;
      room.queueInput(p, { seq: 900 + fellTicks, ...NEUTRAL });
      room.tick(DT);
    }
    assert.equal(p.alive, false, 'fell to death');
    assert.equal(room.lives, 1);
    const fall = drain(mark).find((e) => e.e === 'death');
    assert.ok(fall && fall.cause === 'fall', 'death cause is fall');
    assert.ok(lastInvuln > 40, `invulnerability was active (${lastInvuln}) yet the pit still killed`);
    mark = log.events.length;
    press(room, p, {}, 95);
    assert.equal(p.alive, true, 'respawned after pit death');
    assert.equal(room.lives, 1);
    assert.ok(log.events.slice(mark).some((e) => e.e === 'respawn'));

    // Extra life every 30,000 points.
    mark = log.events.length;
    room.addScore(29999);
    assert.equal(room.lives, 1);
    room.addScore(1);
    assert.equal(room.lives, 2);
    assert.equal(room.nextExtraLife, 60000);
    assert.ok(drain(mark).some((e) => e.e === 'extraLife' && e.lives === 2));

    // Last life lost -> game over.
    mark = log.events.length;
    p.invuln = 0; room.lives = 1;
    room.killPlayer(p, 'bullet');
    assert.equal(room.lives, 0);
    assert.equal(room.state, 'gameover');
    assert.equal(room.phase, 'gameover');
    const go = drain(mark).find((e) => e.e === 'gameover');
    assert.ok(go && go.stageIndex === 0 && go.score === room.score);
    // gameOver() broadcasts immediately; that snapshot carries the final state + event.
    assert.equal(log.lastSnap.ph, 'gameover');
    assert.equal(log.lastSnap.lives, 0);
    assert.equal(log.lastSnap.players[0].alive, 0);
    assert.ok((log.lastSnap.events || []).some((e) => e.e === 'gameover'), 'gameover event inside the broadcast snapshot');
    // No respawn after game over, pause is refused.
    press(room, p, {}, 120);
    assert.equal(p.alive, false);
    assert.equal(room.requestPause(true).ok, false);
    assert.equal(room.requestPause(true).error, 'NOT_PLAYING');

    // Rematch resets to a lobby with a countdown and fresh run on start.
    const rm = room.requestRematch();
    assert.ok(rm.ok);
    assert.equal(room.state, 'lobby');
    assert.ok(room.startAt > 0);
    assert.equal(room.requestStart().ok, true);
    assert.equal(room.state, 'playing');
    assert.equal(room.lives, 3); assert.equal(room.score, 0); assert.equal(room.stageIndex, 0);
    assert.equal(p.alive, true); assert.equal(p.weapon, 'rifle');
  } finally { manager.destroyRoom(room); }
});

await test('pause + scaling rules: solo can pause, online refuses, co-op uses 6 lives and 1.35x boss HP', async () => {
  const solo = startLocal(1, 'SOLO');
  try {
    const r = solo.room.requestPause(true);
    assert.deepEqual(r, { ok: true, paused: true });
    assert.equal(solo.room.paused, true);
  } finally { solo.manager.destroyRoom(solo.room); }

  const duo = startLocal(2, 'DUO');
  try {
    duo.room.cancelAutoStart(false);
    const [p1, p2] = duo.players;
    assert.equal(duo.room.lives, 6);
    assert.equal(duo.room.hpScale, 1.35);
    assert.equal(p1.slot, 1); assert.equal(p2.slot, 2);
    assert.equal(p1.char, 'bill'); assert.equal(p2.char, 'lance');
    assert.equal(p1.body.x, 42); assert.equal(p2.body.x, 80);
    const r = duo.room.requestPause(true);
    assert.equal(r.ok, false); assert.equal(r.error, 'MULTIPLAYER');
    assert.equal(duo.room.paused, false);
    // Boss HP uses the co-op scale: round(92 * 1.35) = 124.
    duo.room.enemies.length = 0; duo.room.pending.length = 0; duo.room.ebullets.length = 0;
    duo.room.cameraX = duo.room.stage.arenaX;
    p1.body.x = duo.room.stage.arenaX + 80; p2.body.x = duo.room.stage.arenaX + 110;
    p1.invuln = 100; p2.invuln = 100;
    duo.room.queueInput(p1, { seq: 1, ...NEUTRAL }); duo.room.queueInput(p2, { seq: 1, ...NEUTRAL });
    duo.room.tick(DT);
    assert.ok(duo.room.boss);
    assert.equal(duo.room.boss.maxHp, Math.round(92 * 1.35));
    assert.equal(duo.room.boss.hp, Math.round(92 * 1.35));
  } finally { duo.manager.destroyRoom(duo.room); }
});

// ============================================================================
// 5. Full 8-stage runs (autopilot through real inputs)
// ============================================================================
await test('full run (solo): all 8 stages in order, 8 bosses, stage clear bonuses, final victory', async () => {
  const { room, players, manager } = startLocal(1, 'RUN1');
  try {
    const log = instrument(room);
    const bot = new Bot(room, players[0], { assist: true });
    const ticks = runBots(room, [bot], { maxTicks: 75000 });
    assert.equal(room.state, 'victory', `run must end in victory (ended ${room.state} in stage ${room.stageIndex + 1})`);
    assert.equal(room.phase, 'victory');
    assert.ok(ticks < 75000);
    assert.deepEqual(log.stageOrder, [0, 1, 2, 3, 4, 5, 6, 7], 'stages played in classic order 1-1 .. 1-8');

    for (let s = 0; s < 8; s++) {
      const def = STAGE_DEFS[s];
      const stage = getStage(s);
      const bossName = def.boss.name;
      // Boss announcement through socket + snapshot event.
      assert.ok(log.transport.some((m) => m.event === 'boss:warning' && m.payload.stageIndex === s && m.payload.name === bossName), `boss:warning for stage ${s + 1}`);
      assert.ok(hasEv(log, 'bossWarning', (e) => e._st === s && e.name === bossName), `bossWarning event on stage ${s + 1}`);
      // Boss stats from the snapshot stream.
      assert.equal(log.bossType[s], def.boss.type, `boss type on stage ${s + 1}`);
      assert.equal(log.bossMaxHp[s], Math.round(def.boss.hp * 1), `solo boss HP on stage ${s + 1}`);
      assert.ok(log.bossRect[s].w > 80 && log.bossRect[s].h > 80, 'boss geometry present');
      // Camera reached and locked at the arena.
      assert.equal(log.maxCamByStage[s], stage.arenaX, `camera reached arena on stage ${s + 1}`);
      // Boss defeat + bonus + clear.
      const down = log.events.find((e) => e.e === 'bossDown' && e._st === s);
      assert.ok(down, `bossDown on stage ${s + 1}`);
      assert.equal(down.type, def.boss.type);
      assert.equal(down.bonus, 8000 + s * 1500, `boss bonus on stage ${s + 1}`);
      const clear = log.events.find((e) => e.e === 'stageClear' && e.stageIndex === s);
      assert.ok(clear, `stageClear on stage ${s + 1}`);
      assert.equal(clear.bonus, 5000 + s * 1000, `clear bonus on stage ${s + 1}`);
      // Each stage took a sensible amount of simulated time.
      const durTicks = log.lastTickByStage[s] - log.firstTickByStage[s];
      assert.ok(durTicks > 60 * 15 && durTicks < 60 * 150, `stage ${s + 1} duration ${(durTicks / 60).toFixed(1)}s`);
    }
    assert.ok(hasEv(log, 'victory', (e) => e.score === room.score), 'victory event with final score');
    assert.ok(log.transport.some((m) => m.event === 'game:victory' && m.payload.score === room.score), 'game:victory emitted');
    assert.ok(hasEv(log, 'pickup'), 'at least one weapon pickup collected on the way');
    assert.ok(log.events.filter((e) => e.e === 'kill').length > 80, 'many enemies destroyed');
    const enraged = log.events.filter((e) => e.e === 'bossEnraged').length;
    const bombs = log.events.filter((e) => e.e === 'bomb').length;
    assert.ok(enraged >= 4, `bosses enrage below 50% HP (${enraged}/8 enrage events)`);
    assert.ok(bombs >= 1, `smart bombs used (${bombs})`);
    assert.ok(room.score > 100000, `final score ${room.score}`);
    assert.ok(room.lives >= 3, 'extra lives awarded along the way');
    assert.equal(room.stageIndex, 7);
    assert.equal(log.stageOrder.length, 8);
    // Stage 1..8 names are the classic set.
    assert.deepEqual(STAGE_NAMES.map((s) => s.name), ['JUNGLE', 'BASE 1', 'WATERFALL', 'BASE 2', 'SNOW FIELD', 'ENERGY ZONE', 'HANGAR', 'ALIEN LAIR']);
    console.log(`        solo run: ${ticks} ticks (${(ticks / 60).toFixed(0)}s simulated), score ${room.score}, lives ${room.lives}, kills ${log.events.filter((e) => e.e === 'kill').length}, bombs ${bombs}, enrages ${enraged}, jumps ${bot.stats.jumps}`);
  } finally { manager.destroyRoom(room); }
});

await test('full run (co-op): two bots share the run, 6 lives pool, 1.35x boss HP on every stage, victory', async () => {
  let log = null;
  const { room, players, manager } = startLocal(2, 'RUN2', { onBeforeStart: (ctx) => { log = instrument(ctx.room); } });
  try {
    const bots = players.map((p) => new Bot(room, p, { assist: true }));
    assert.equal(room.lives, START_LIVES_PER_PLAYER * 2);
    assert.equal(room.startPlayerCount, 2);
    assert.equal(room.hpScale, 1.35);
    const ticks = runBots(room, bots, { maxTicks: 75000 });
    assert.equal(room.state, 'victory', `co-op run must win (ended ${room.state} in stage ${room.stageIndex + 1})`);
    assert.deepEqual(log.stageOrder, [0, 1, 2, 3, 4, 5, 6, 7]);
    for (let s = 0; s < 8; s++) {
      const def = STAGE_DEFS[s];
      assert.equal(log.bossMaxHp[s], Math.round(def.boss.hp * 1.35), `co-op boss HP on stage ${s + 1}`);
      const down = log.events.find((e) => e.e === 'bossDown' && e._st === s);
      assert.ok(down && down.bonus === 8000 + s * 1500, `bossDown on stage ${s + 1}`);
      assert.ok(log.events.some((e) => e.e === 'stageClear' && e.stageIndex === s), `stageClear on stage ${s + 1}`);
      assert.equal(log.maxCamByStage[s], getStage(s).arenaX);
    }
    assert.ok(hasEv(log, 'victory'));
    // Both players actually participated (both jumped, both fired bullets at some point).
    assert.ok(bots[0].stats.jumps > 30 && bots[1].stats.jumps > 30, 'both bots navigated the stages');
    const startEvents = log.transport.filter((m) => m.event === 'stage:start');
    assert.equal(startEvents.length, 8, 'stage:start emitted for all 8 stages');
    assert.deepEqual(startEvents.map((m) => m.payload.stageIndex), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.ok(startEvents.every((m) => m.payload.lives >= 6), 'stage:start carries the shared lives pool');
    assert.ok(log.transport.some((m) => m.event === 'game:victory' && m.payload.score === room.score), 'game:victory emitted');
    assert.ok(log.events.some((e) => e.e === 'bossEnraged'), 'bosses enrage in co-op too');
    assert.ok(room.score > 100000, `co-op score ${room.score}`);
    console.log(`        co-op run: ${ticks} ticks (${(ticks / 60).toFixed(0)}s simulated), score ${room.score}, lives ${room.lives}, jumps ${bots[0].stats.jumps}/${bots[1].stats.jumps}, pickups ${log.events.filter((e) => e.e === 'pickup').length}, podDrops ${log.events.filter((e) => e.e === 'podDrop').length}`);
  } finally { manager.destroyRoom(room); }
});

// ============================================================================
// 6. Client-side modules (pure JS, run in Node)
// ============================================================================
await test('client interp: entity interpolation, discrete state from newer snapshot, no lerp across death/respawn', async () => {
  const mkSnap = (t, over = {}) => ({
    t, st: 0, ph: 'playing', cx: 10 * t, lives: 3, score: 0, cdy: 0,
    players: [{ slot: 1, char: 'bill', name: 'BILL', connected: 1, x: 100 + 10 * t, y: 200, h: 24, vx: 10, vy: 0, onGround: 1, facing: 1, prone: 0, alive: 1, weapon: 'rifle', weaponLevel: 1, invuln: 0, ack: 0, bombs: 1, bombCd: 0, respawnIn: 0, ax: 1, ay: 0 }],
    enemies: [[1, 0, 200 + 20 * t, 150 + 5 * t, 12, 22, 1, 1, 1, 0, 0, '']],
    pb: [[7, 1, 300 - 30 * t, 100, -30, 0, 2, 0, 1]],
    eb: [[9, 400 - 40 * t, 120 + 10 * t, -40, 10, 2.4, 0]],
    pk: [[3, 'M', 250 + 4 * t, 200, 0]],
    boss: { type: 'jungle_gate', x: 400 + 2 * t, y: 64, age: t, hp: 92 - t, maxHp: 92, state: 'fight' },
    ...over,
  });
  const a = mkSnap(1.0);
  const b = mkSnap(1.05);
  b.players[0].weapon = 'spread';
  b.events = [{ e: 'shoot', x: 1, y: 2 }];
  const m = interpolateSnapshot(a, b, 0.5);
  assert.ok(Math.abs(m.t - 1.025) < 1e-9);
  assert.ok(Math.abs(m.cx - 10.25) < 1e-9, 'camera interpolated');
  // player: a.x = 110, b.x = 110.5 -> 110.25; discrete weapon comes from the newer snapshot.
  assert.ok(Math.abs(m.players[0].x - 110.25) < 1e-9);
  assert.equal(m.players[0].weapon, 'spread');
  assert.equal(m.players[0].vx, 10, 'velocity is interpolated (10 -> 10 stays 10)');
  assert.ok(Math.abs(m.enemies[0][2] - (220 + 0.5)) < 1e-9, 'enemy x interpolated');
  assert.ok(Math.abs(m.enemies[0][3] - (155 + 0.125)) < 1e-9, 'enemy y interpolated');
  assert.ok(Math.abs(m.pb[0][2] - (270 - 0.75)) < 1e-9, 'player bullet x interpolated');
  assert.ok(Math.abs(m.eb[0][1] - (360 - 1)) < 1e-9, 'enemy bullet x interpolated');
  assert.ok(Math.abs(m.pk[0][2] - (254 + 0.1)) < 1e-9, 'pickup x interpolated');
  assert.ok(Math.abs(m.boss.x - 402.05) < 1e-9 && Math.abs(m.boss.age - 1.025) < 1e-9, 'boss interpolated');
  assert.equal(m.boss.hp, b.boss.hp, 'boss hp is authoritative (from newer snapshot)');
  assert.deepEqual(m.events, b.events, 'events from the newer snapshot');
  // Clamp frac.
  assert.equal(interpolateSnapshot(a, b, 5).players[0].x, b.players[0].x);
  assert.equal(interpolateSnapshot(a, b, -3).players[0].x, a.players[0].x);
  // Missing snapshots.
  assert.equal(interpolateSnapshot(null, b, 0.5), b);
  assert.equal(interpolateSnapshot(a, null, 0.5), a);
  assert.equal(interpolateSnapshot(null, null, 0.5), null);
  // Dead in the newer snapshot: no interpolation.
  const dead = mkSnap(1.05); dead.players[0].alive = 0;
  assert.equal(interpolateSnapshot(a, dead, 0.5).players[0].x, dead.players[0].x);
  // Respawn / teleport jump bigger than 70px: snap to newer snapshot.
  const jumped = mkSnap(1.05); jumped.players[0].x = 400;
  assert.equal(interpolateSnapshot(a, jumped, 0.5).players[0].x, 400);
  const respawning = mkSnap(1.05); respawning.players[0].respawnIn = 0.4;
  assert.equal(interpolateSnapshot(a, respawning, 0.5).players[0].x, respawning.players[0].x);
  // New entities absent from the older snapshot pass through unchanged.
  const extra = mkSnap(1.05); extra.enemies.push([2, 3, 500, 100, 20, 14, 2, 2, -1, 0, 0, '']);
  const me = interpolateSnapshot(a, extra, 0.5);
  assert.deepEqual(me.enemies[1], extra.enemies[1]);
  assert.equal(me.enemies.length, 2);
});

await test('client interp: SnapshotBuffer samples bracketing snapshots, clamps edges, bounds extrapolation', async () => {
  const mk = (t, x) => ({ t, cx: 0, players: [{ slot: 1, x, y: 0, vx: 0, vy: 0, alive: 1, respawnIn: 0 }], enemies: [], pb: [], eb: [], pk: [], events: [] });
  const buf = new SnapshotBuffer(1400);
  assert.equal(buf.sample(0), null);
  const s0 = mk(0, 0), s1 = mk(1, 10), s2 = mk(2, 20);
  buf.push(s0, 1000);
  assert.equal(buf.sample(1000), s0);
  assert.equal(buf.sample(5000), s0);
  assert.equal(buf.latest, s0);
  buf.push(s1, 1050);
  buf.push(s2, 1100);
  assert.equal(buf.latest, s2);
  // Before the oldest / at exact sample times.
  assert.equal(buf.sample(900), s0);
  let atS1 = buf.sample(1050);
  assert.ok(Math.abs(atS1.players[0].x - 10) < 1e-9 && Math.abs(atS1.t - 1) < 1e-9, 'exactly on a snapshot reproduces it');
  assert.equal(buf.sample(1100), s2);
  // Between snapshots: linear interpolation.
  let mid = buf.sample(1075);
  assert.ok(Math.abs(mid.players[0].x - 15) < 1e-9, `midpoint x=15 got ${mid.players[0].x}`);
  assert.ok(Math.abs(mid.t - 1.5) < 1e-9);
  // Beyond newest: limited extrapolation (<= 40% of span = 20ms, <= 30ms) -> frac 1.4.
  let ex = buf.sample(1300);
  assert.ok(Math.abs(ex.players[0].x - 24) < 1e-9, `bounded extrapolation x=24 got ${ex.players[0].x}`);
  let ex2 = buf.sample(1120);
  assert.ok(Math.abs(ex2.players[0].x - 24) < 1e-9, '20ms ahead = 40% of a 50ms span');
  // A 100ms gap permits at most 30ms of extrapolation (frac 1.3).
  const buf2 = new SnapshotBuffer(1400);
  buf2.push(mk(0, 0), 1000); buf2.push(mk(1, 20), 1100);
  const ex3 = buf2.sample(1150);
  assert.ok(Math.abs(ex3.players[0].x - 26) < 1e-9, `30ms cap on 100ms gap: x=26 got ${ex3.players[0].x}`);
  // Teleport-sized jumps are never extrapolated or lerped: newest value wins.
  const buf4 = new SnapshotBuffer(1400);
  buf4.push(mk(0, 0), 1000); buf4.push(mk(1, 100), 1100);
  assert.equal(buf4.sample(1075).players[0].x, 100, 'teleport jumps snap to the newer snapshot');
  assert.equal(buf4.sample(1150).players[0].x, 100, 'no extrapolation across a teleport-sized jump');
  // clear()
  buf.clear();
  assert.equal(buf.sample(1000), null);
  assert.equal(buf.latest, null);
  // Old snapshots are pruned by age and by a hard cap of 60 entries.
  const buf3 = new SnapshotBuffer(1000);
  for (let i = 0; i < 90; i++) buf3.push(mk(i * 0.05, i), 1000 + i * 100);
  assert.ok(buf3.items.length <= 60, `buffer bounded (${buf3.items.length} items)`);
  assert.ok(buf3.items[0].at >= 1000 + 89 * 100 - 1000, 'old entries pruned by maxAge');
});

await test('client discovery: backendCandidates order and automatic Render host rewrite', async () => {
  const savedWindow = globalThis.window;
  const savedLocation = globalThis.location;
  const withEnv = (cfg, loc) => {
    globalThis.window = { CONTRA_CONFIG: cfg };
    globalThis.location = { protocol: 'https:', port: '', origin: 'https://x', ...loc };
    return backendCandidates();
  };
  try {
    // Production static site with explicit BACKEND_URL from config.js.
    let c = withEnv({ backendUrl: 'https://my-server.onrender.com/' }, { hostname: 'contra-classic-web.onrender.com', origin: 'https://contra-classic-web.onrender.com' });
    assert.equal(c[0], 'https://my-server.onrender.com');
    assert.ok(c.includes('https://contra-classic-web.onrender.com'));
    // No explicit URL: origin + Render web->server rewrite (deduped with the default backend).
    c = withEnv({ backendUrl: '' }, { hostname: 'contra-classic-web.onrender.com', origin: 'https://contra-classic-web.onrender.com' });
    assert.equal(c[0], 'https://contra-classic-web.onrender.com');
    assert.ok(c.includes('https://contra-classic-server.onrender.com'));
    assert.equal(new Set(c).size, c.length, 'candidates deduplicated');
    // Local dev server (same-origin serving frontend+backend).
    c = withEnv({}, { protocol: 'http:', hostname: 'localhost', port: '3000', origin: 'http://localhost:3000' });
    assert.equal(c[0], 'http://localhost:3000');
    assert.ok(!c.includes('http://localhost:3000') === false);
    // Local dev on another port (e.g. static preview 5173): probes port 3000 too.
    c = withEnv({}, { protocol: 'http:', hostname: '127.0.0.1', port: '5173', origin: 'http://127.0.0.1:5173' });
    assert.ok(c.includes('http://127.0.0.1:5173'));
    assert.ok(c.includes('http://127.0.0.1:3000'));
    assert.ok(c.includes('https://contra-classic-server.onrender.com'));
    // Explicit opt-out of the default backend.
    c = withEnv({ backendUrl: false }, { hostname: 'example.com', origin: 'https://example.com' });
    assert.deepEqual(c, ['https://example.com']);
  } finally {
    if (savedWindow === undefined) delete globalThis.window; else globalThis.window = savedWindow;
    if (savedLocation === undefined) delete globalThis.location; else globalThis.location = savedLocation;
  }
});

// ============================================================================
const passed = results.filter((r) => r.ok).length;
console.log(`\nSimulation: ${passed}/${results.length} passed`);
if (failed) { console.error('SIMULATION TESTS FAILED'); process.exit(1); }
process.exit(0);
