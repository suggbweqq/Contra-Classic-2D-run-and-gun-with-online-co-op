// Enemy spawning and per-type AI for the authoritative simulation.

import { ENEMY_INFO, PHYS, VIEW_W, round2 } from '../shared/constants.js';
import { findGroundSpawnY } from '../shared/stages.js';

const PI = Math.PI;

function rnd01(e, salt = 0) {
  // Deterministic pseudo-random value in [0,1) from an enemy id.
  const x = Math.sin(e.id * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function fireRateOf(room) {
  return (room.diffCfg && room.diffCfg.enemyFireRate) || 1;
}

function bulletSpeedOf(room) {
  return room.enemyBulletSpeed || 1;
}

export function spawnEnemy(room, type, x, y, opts = {}) {
  const info = ENEMY_INFO[type] || ENEMY_INFO.soldier;
  const scale = info.hp >= 2 ? room.hpScale : 1;
  const hp = Math.max(1, Math.round(info.hp * scale));
  const e = {
    id: room.nextEnemyId++,
    type,
    x,
    y,
    w: info.w,
    h: info.h,
    vx: 0,
    vy: 0,
    onGround: false,
    facing: -1,
    hp,
    maxHp: hp,
    state: type === 'hopper' ? 'wait' : 'run',
    timer: 0.55 + rnd01({ id: room.nextEnemyId }, 1) * 0.7,
    shootTimer: 0.65 + rnd01({ id: room.nextEnemyId }, 2) * 0.6,
    jumpTimer: 0.9 + rnd01({ id: room.nextEnemyId }, 3) * 0.9,
    burst: 0,
    burstTimer: 0,
    anim: 0,
    age: 0,
    aim: PI,
    score: info.score,
    weaponKey: opts.weaponKey || null,
    baseY: y,
    phase: rnd01({ id: room.nextEnemyId }, 4) * PI * 2,
    fromBoss: !!opts.fromBoss,
    fixed: !!opts.fixed,
    dead: false,
    hitFlash: 0,
  };
  room.enemies.push(e);
  return e;
}

export function spawnGroundEnemy(room, type, x, opts = {}) {
  const info = ENEMY_INFO[type] || ENEMY_INFO.soldier;
  const pos = findGroundSpawnY(room.stage, x, info.h);
  return spawnEnemy(room, type, pos.x, pos.y, opts);
}

function center(e) {
  return { x: e.x + e.w / 2, y: e.y + e.h / 2 };
}

function moveGround(room, e, dt, edgeStop = false) {
  const plats = room.stage.platforms;
  let vx = e.vx;

  if (edgeStop && e.onGround && vx !== 0) {
    const footX = vx > 0 ? e.x + e.w + 3 : e.x - 3;
    const footY = e.y + e.h + 4;
    let hasGround = false;
    for (let i = 0; i < plats.length; i++) {
      const p = plats[i];
      if (footX >= p.x && footX <= p.x + p.w && footY >= p.y - 1 && footY <= p.y + 14) {
        hasGround = true;
        break;
      }
    }
    if (!hasGround) vx = 0;
  }

  // Horizontal movement against solid blocks only.
  e.x += vx * dt;
  for (let i = 0; i < plats.length; i++) {
    const p = plats[i];
    if (p.oneway) continue;
    if (e.x < p.x + p.w && e.x + e.w > p.x && e.y < p.y + p.h && e.y + e.h > p.y) {
      if (vx > 0) e.x = p.x - e.w;
      else if (vx < 0) e.x = p.x + p.w;
      vx = 0;
    }
  }
  e.vx = vx;

  // Vertical movement.
  const prevBottom = e.y + e.h;
  e.vy = Math.min(e.vy + PHYS.GRAVITY * dt, PHYS.MAX_FALL);
  e.y += e.vy * dt;
  if (e.vy >= 0) {
    let best = null;
    for (let i = 0; i < plats.length; i++) {
      const p = plats[i];
      if (e.x + e.w <= p.x + 1 || e.x >= p.x + p.w - 1) continue;
      if (prevBottom > p.y + 0.9) continue;
      if (e.y + e.h < p.y) continue;
      if (best === null || p.y < best) best = p.y;
    }
    if (best !== null) {
      e.y = best - e.h;
      e.vy = 0;
      e.onGround = true;
    } else {
      e.onGround = false;
    }
  } else {
    e.onGround = false;
  }
}

function targetFor(room, e) {
  return room.pickTarget(e.x + e.w / 2, e.y + e.h / 2);
}

function fireAt(room, e, tx, ty, speed, style, radius = 2.2) {
  const mx = e.x + e.w / 2 + e.facing * 9;
  const my = e.y + e.h * 0.38;
  const a = Math.atan2(ty - my, tx - mx);
  e.aim = a;
  room.fireEnemyBullet(mx, my, a, speed, style, radius);
  room.events.push({ e: 'eshoot', x: Math.round(mx), y: Math.round(my) });
}

function updateSoldier(room, e, dt) {
  e.timer -= dt;
  if (e.state === 'shoot') {
    e.vx = 0;
    if (e.timer <= 0) {
      e.state = 'run';
      e.vx = -64;
      e.timer = 0.9 + rnd01(e, 5) * 0.9;
    }
  } else {
    e.vx = -64;
    e.facing = -1;
    e.onGroundFacing = -1;
    if (e.timer <= 0) {
      const t = targetFor(room, e);
      if (t) {
        const tx = t.body.x + 6;
        const ty = t.body.y + t.body.h * 0.45;
        if (tx < e.x && e.x - tx < 185 && Math.abs(ty - (e.y + e.h * 0.4)) < 56) {
          e.state = 'shoot';
          e.timer = 0.5;
          e.vx = 0;
          fireAt(room, e, tx, ty, 156 * bulletSpeedOf(room), room.enemyStyle, 2.2);
        } else {
          e.timer = 0.35;
        }
      } else {
        e.timer = 0.4;
      }
    }
  }
  moveGround(room, e, dt, false);
}

function updateCommando(room, e, dt) {
  const t = targetFor(room, e);
  e.timer -= dt;
  e.jumpTimer -= dt;
  if (!t) {
    e.vx = -46;
    e.facing = -1;
    moveGround(room, e, dt, true);
    return;
  }
  const cx = e.x + e.w / 2;
  const tx = t.body.x + 6;
  const ty = t.body.y + t.body.h * 0.45;
  const dist = Math.abs(tx - cx);
  const dir = tx < cx ? -1 : 1;
  e.facing = dir;

  if (e.state === 'combat') {
    e.vx = 0;
    if (e.burst > 0) {
      e.burstTimer -= dt;
      if (e.burstTimer <= 0) {
        e.burst--;
        e.burstTimer = 0.25 / fireRateOf(room);
        fireAt(room, e, tx, ty, 172 * bulletSpeedOf(room), room.enemyStyle, 2.2);
      }
    } else {
      e.timer -= dt;
      if (e.timer <= 0) {
        e.burst = 3;
        e.burstTimer = 0.2 / fireRateOf(room);
        e.timer = 1.0 / fireRateOf(room);
      }
    }
    if (dist > 205) {
      e.state = 'run';
      e.burst = 0;
    }
  } else {
    e.vx = dir * 58;
    if (dist < 132 && e.onGround) {
      e.state = 'combat';
      e.vx = 0;
      e.burst = 3;
      e.burstTimer = 0.28;
      e.timer = 1.0;
    }
  }

  if (e.jumpTimer <= 0 && e.onGround) {
    e.vy = -305;
    e.vx = dir * 55;
    e.onGround = false;
    e.jumpTimer = 1.5 + rnd01(e, 6) * 0.8;
  }
  moveGround(room, e, dt, true);
}

function updateGunner(room, e, dt) {
  e.vx = 0;
  e.age += dt;
  e.shootTimer -= dt;
  const t = targetFor(room, e);
  if (t) {
    const mx = e.x + e.w / 2 + e.facing * 8;
    const my = e.y + e.h * 0.4;
    const tx = t.body.x + 6;
    const ty = t.body.y + t.body.h * 0.45;
    e.aim = Math.atan2(ty - my, tx - mx);
    e.facing = tx < e.x + e.w / 2 ? -1 : 1;
    if (e.burst > 0) {
      e.burstTimer -= dt;
      if (e.burstTimer <= 0) {
        e.burst--;
        e.burstTimer = 0.2 / fireRateOf(room);
        fireAt(room, e, tx, ty, 168 * bulletSpeedOf(room), room.enemyStyle, 2.2);
      }
    } else if (e.shootTimer <= 0 && dist2(e, t) < 340 * 340) {
      e.burst = 2 + (e.id % 2);
      e.burstTimer = 0.12 / fireRateOf(room);
      e.shootTimer = (1.55 + rnd01(e, 7) * 0.55) / fireRateOf(room);
    }
  }
  moveGround(room, e, dt, true);
}

function dist2(e, t) {
  const dx = e.x + e.w / 2 - (t.body.x + 6);
  const dy = e.y + e.h / 2 - (t.body.y + t.body.h / 2);
  return dx * dx + dy * dy;
}

function updateTurret(room, e, dt) {
  e.age += dt;
  e.shootTimer -= dt;
  const t = targetFor(room, e);
  if (!t) return;
  const mx = e.x + e.w / 2;
  const my = e.y + e.h / 2;
  const tx = t.body.x + 6;
  const ty = t.body.y + t.body.h * 0.45;
  const want = Math.atan2(ty - my, tx - mx);
  e.aim = want;
  if (e.burst > 0) {
    e.burstTimer -= dt;
    if (e.burstTimer <= 0) {
      e.burst--;
      e.burstTimer = 0.16 / fireRateOf(room);
      room.fireEnemyBullet(mx + Math.cos(e.aim) * 9, my + Math.sin(e.aim) * 9, e.aim, 172 * bulletSpeedOf(room), room.enemyStyle, 2.3);
      room.events.push({ e: 'eshoot', x: Math.round(mx + Math.cos(e.aim) * 9), y: Math.round(my + Math.sin(e.aim) * 9) });
    }
  } else if (e.shootTimer <= 0 && dist2(e, t) < 330 * 330) {
    e.burst = 3;
    e.burstTimer = 0.18 / fireRateOf(room);
    e.shootTimer = (2.05 + rnd01(e, 8) * 0.5) / fireRateOf(room);
  }
}

function updateHopper(room, e, dt) {
  if (e.state === 'hop') {
    if (e.onGround) {
      e.state = 'wait';
      e.timer = 0.3 + rnd01(e, 9) * 0.25;
      e.vx = 0;
    }
  } else {
    e.timer -= dt;
    if (e.timer <= 0) {
      const t = targetFor(room, e);
      const cx = e.x + e.w / 2;
      const dir = t ? (t.body.x + 6 < cx ? -1 : 1) : -1;
      e.facing = dir;
      e.vy = -298;
      e.vx = dir * 86;
      e.onGround = false;
      e.state = 'hop';
    } else {
      e.vx = 0;
    }
  }
  moveGround(room, e, dt, false);
}

function updateAlien(room, e, dt) {
  e.shootTimer -= dt;
  e.jumpTimer -= dt;
  const t = targetFor(room, e);
  const cx = e.x + e.w / 2;
  if (t) {
    const tx = t.body.x + 6;
    const ty = t.body.y + t.body.h * 0.5;
    const dir = tx < cx ? -1 : 1;
    e.facing = dir;
    e.vx = dir * 38;
    if (e.jumpTimer <= 0 && e.onGround) {
      e.vy = -252;
      e.vx = dir * 68;
      e.jumpTimer = 1.3 + rnd01(e, 10) * 0.7;
      e.onGround = false;
    }
    if (e.shootTimer <= 0) {
      e.shootTimer = (1.8 + rnd01(e, 11) * 0.6) / fireRateOf(room);
      const mx = e.x + e.w / 2 + dir * 6;
      const my = e.y + e.h * 0.4;
      const a = Math.atan2(ty - my, tx - mx);
      for (let i = -1; i <= 1; i++) {
        room.fireEnemyBullet(mx, my, a + i * 0.25, 122 * bulletSpeedOf(room), 'acid', 2.8);
      }
      room.events.push({ e: 'eshoot', x: Math.round(mx), y: Math.round(my) });
    }
  } else {
    e.vx = -38;
    e.facing = -1;
  }
  moveGround(room, e, dt, false);
}

function updateFlyer(room, e, dt) {
  e.age += dt;
  e.x -= 54 * dt;
  e.y = e.baseY + Math.sin(e.age * 2.5 + e.phase) * 10;
  const t = targetFor(room, e);
  e.shootTimer -= dt;
  if (t) {
    const cx = e.x + e.w / 2;
    const tx = t.body.x + 6;
    const ty = t.body.y + t.body.h * 0.45;
    e.facing = tx < cx ? -1 : 1;
    const a = Math.atan2(ty - (e.y + e.h), tx - cx);
    e.aim = a;
    if (e.shootTimer <= 0) {
      e.shootTimer = (1.25 + rnd01(e, 12) * 0.5) / fireRateOf(room);
      room.fireEnemyBullet(cx, e.y + e.h, a, 156 * bulletSpeedOf(room), room.enemyStyle, 2.3);
      room.events.push({ e: 'eshoot', x: Math.round(cx), y: Math.round(e.y + e.h) });
    }
  }
}

function updatePod(room, e, dt) {
  e.age += dt;
  e.x -= 35 * dt;
  e.y = e.baseY + Math.sin(e.age * 2.2 + e.phase) * 16;
  e.facing = -1;
}

export function updateEnemy(room, e, dt) {
  e.age += dt;
  if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
  switch (e.type) {
    case 'soldier': updateSoldier(room, e, dt); break;
    case 'commando': updateCommando(room, e, dt); break;
    case 'gunner': updateGunner(room, e, dt); break;
    case 'turret': updateTurret(room, e, dt); break;
    case 'hopper': updateHopper(room, e, dt); break;
    case 'alien': updateAlien(room, e, dt); break;
    case 'flyer': updateFlyer(room, e, dt); break;
    case 'pod': updatePod(room, e, dt); break;
    default: break;
  }
}

export function enemyOffscreen(room, e) {
  return (
    e.x < room.cameraX - 90 ||
    e.x > room.cameraX + VIEW_W + 280 ||
    e.y > room.stage.deathY + 30 ||
    e.y < -220
  );
}

export function sweepEnemies(room) {
  const out = [];
  for (let i = 0; i < room.enemies.length; i++) {
    const e = room.enemies[i];
    if (e.dead || enemyOffscreen(room, e)) continue;
    out.push(e);
  }
  room.enemies = out;
}

export function enemyCenter(e) {
  return center(e);
}

export function makeEnemySnapshot(e) {
  return {
    id: e.id,
    x: Math.round(e.x),
    y: Math.round(e.y),
    w: e.w,
    h: e.h,
    hp: Math.ceil(e.hp),
    maxHp: e.maxHp,
    f: e.facing,
    a: round2(e.aim),
    st: e.type === 'hopper' ? (e.state === 'hop' ? 1 : 0) : e.type === 'commando' ? (e.state === 'combat' ? 1 : 0) : 0,
    wk: e.weaponKey || '',
  };
}
