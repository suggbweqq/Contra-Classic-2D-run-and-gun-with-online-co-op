// Stage bosses: geometry, attack patterns and phase logic.
// All damage and death handling lives in GameRoom; this module only drives AI.

import { ENEMY_BULLET_STYLE_INDEX, round2 } from '../shared/constants.js';

const PI = Math.PI;

function bossStyle(stageId) {
  switch (stageId) {
    case 'snow': return 'ice';
    case 'base1':
    case 'base2':
    case 'energy':
    case 'hangar': return 'plasma';
    case 'alien': return 'acid';
    default: return 'orb';
  }
}

const GEOMETRY = {
  jungle_gate: { x: 350, y: 64, w: 120, h: 160 },
  base_wall: { x: 344, y: 58, w: 126, h: 166 },
  falls_warden: { x: 314, y: 62, w: 134, h: 98 },
  siege_tank: { x: 324, y: 112, w: 140, h: 112 },
  frost_walker: { x: 324, y: 70, w: 132, h: 152 },
  energy_core: { x: 352, y: 62, w: 106, h: 160 },
  hangar_gunship: { x: 300, y: 42, w: 152, h: 106 },
  alien_heart: { x: 340, y: 62, w: 124, h: 160 },
};

export function createBoss(room, def) {
  const g = GEOMETRY[def.type] || GEOMETRY.jungle_gate;
  const sx = room.stage.arenaX;
  const coOpScale = 1 + 0.35 * Math.max(0, (room.startPlayerCount || 1) - 1);
  const diffBossScale = (room.diffCfg && room.diffCfg.bossHpScale) || 1;
  const maxHp = Math.max(1, Math.round(def.hp * coOpScale * diffBossScale));
  const style = bossStyle(room.stage.id);
  const boss = {
    type: def.type,
    name: def.name,
    x: sx + g.x,
    y: g.y,
    w: g.w,
    h: g.h,
    baseX: sx + g.x,
    baseY: g.y,
    hp: maxHp,
    maxHp,
    age: 0,
    phase: 1,
    state: 'fight',
    aim: PI,
    hitFlash: 0,
    style,
    styleIdx: ENEMY_BULLET_STYLE_INDEX[style] || 0,
    shootTimer: 0.9,
    auxTimer: 1.8,
    ringTimer: 2.5,
    spawnTimer: 3.6,
    spiralAngle: 0,
    spiralDir: 1,
    minions: 0,
  };
  room.events.push({ e: 'bossSpawn', type: boss.type, x: round2(boss.x + boss.w / 2), y: round2(boss.y + boss.h / 2) });
  return boss;
}

function aimAngle(room, boss, ox, oy) {
  const t = room.pickTarget(ox, oy);
  if (!t) return PI;
  const tx = t.body.x + 6;
  const ty = t.body.y + t.body.h * 0.45;
  return Math.atan2(ty - oy, tx - ox);
}

function fire(room, boss, x, y, angle, speed, opts = {}) {
  room.fireEnemyBullet(x, y, angle, speed, opts.style || boss.style, opts.radius || 2.4);
}

function spread(room, boss, x, y, base, count, step, speed, opts = {}) {
  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * step;
    fire(room, boss, x, y, a, speed, opts);
  }
}

function ring(room, boss, x, y, count, speed, offset = 0, opts = {}) {
  for (let i = 0; i < count; i++) {
    fire(room, boss, x, y, offset + (i / count) * PI * 2, speed, opts);
  }
}

export function updateBoss(room, boss, dt) {
  boss.age += dt;
  if (boss.hitFlash > 0) boss.hitFlash = Math.max(0, boss.hitFlash - dt);
  if (boss.state !== 'fight') return;

  const en = boss.hp <= boss.maxHp * 0.5;
  if (en && boss.phase === 1) {
    boss.phase = 2;
    room.events.push({ e: 'bossEnraged', type: boss.type });
  }
  const diffRate = (room.diffCfg && room.diffCfg.bossAttackRate) || 1;
  const rate = (en ? 1.32 : 1) * diffRate;
  dt = dt * diffRate;
  const sx = room.stage.arenaX;
  const t = boss.age;

  switch (boss.type) {
    case 'jungle_gate': {
      const cx = boss.x + boss.w * 0.5;
      boss.aim = aimAngle(room, boss, boss.x + 18, boss.y + boss.h * 0.34);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = (en ? 1.0 : 1.35);
        spread(room, boss, boss.x + 18, boss.y + boss.h * 0.34, boss.aim, 3, 0.26, 150 * rate);
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.2 : 1.75;
        const a = aimAngle(room, boss, boss.x + 16, boss.y + boss.h * 0.64);
        fire(room, boss, boss.x + 16, boss.y + boss.h * 0.64, a - 0.08, 180 * rate);
        fire(room, boss, boss.x + 16, boss.y + boss.h * 0.64, a + 0.08, 180 * rate);
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.5 : 3.3;
        ring(room, boss, cx - 14, boss.y + boss.h * 0.46, en ? 8 : 6, 92, t * 0.7);
      }
      break;
    }
    case 'base_wall': {
      const cx = boss.x + boss.w * 0.5;
      boss.aim = aimAngle(room, boss, boss.x + 22, boss.y + 26);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 0.95 : 1.3;
        const muzzles = [
          [boss.x + 22, boss.y + 26],
          [boss.x + 22, boss.y + boss.h * 0.62],
        ];
        for (const [mx, my] of muzzles) {
          const a = aimAngle(room, boss, mx, my);
          spread(room, boss, mx, my, a, 3, 0.22, 155 * rate);
        }
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.9 : 2.6;
        ring(room, boss, cx - 12, boss.y + boss.h * 0.42, en ? 10 : 7, 88, t * 0.5);
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 1.8 : 2.5;
        const a = aimAngle(room, boss, boss.x + 14, boss.y + boss.h * 0.44);
        spread(room, boss, boss.x + 14, boss.y + boss.h * 0.44, a, 4, 0.16, 185 * rate);
      }
      break;
    }
    case 'falls_warden': {
      boss.x = boss.baseX + Math.sin(t * 0.8) * 20;
      boss.y = boss.baseY + Math.sin(t * 1.3) * 22;
      const c1x = boss.x + 24;
      const c2x = boss.x + boss.w - 30;
      const cy = boss.y + boss.h - 24;
      boss.aim = aimAngle(room, boss, (c1x + c2x) / 2, cy);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 0.9 : 1.2;
        const tgt = room.pickTarget(c1x, cy);
        if (tgt) {
          const tx = tgt.body.x + 6;
          const ty = tgt.body.y + tgt.body.h * 0.4;
          fire(room, boss, c1x, cy, Math.atan2(ty - cy, tx - c1x) - 0.08, 160 * rate);
          fire(room, boss, c2x, cy, Math.atan2(ty - cy, tx - c2x) + 0.08, 160 * rate);
        }
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.7 : 2.3;
        ring(room, boss, boss.x + boss.w * 0.5, boss.y + boss.h * 0.55, en ? 8 : 6, 86, -PI / 2 + t);
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.6 : 3.4;
        spread(room, boss, boss.x + boss.w * 0.35, boss.y + boss.h - 16, PI * 0.75, 3, 0.25, 120, { style: 'orb' });
      }
      break;
    }
    case 'siege_tank': {
      boss.x = boss.baseX + Math.sin(t * 0.55) * 26;
      boss.aim = aimAngle(room, boss, boss.x + 34, boss.y + 22);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 0.95 : 1.25;
        const a = aimAngle(room, boss, boss.x + 34, boss.y + 22);
        spread(room, boss, boss.x + 34, boss.y + 22, a, 3, 0.2, 165 * rate);
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.7 : 2.35;
        const a = aimAngle(room, boss, boss.x + 40, boss.y + 20);
        fire(room, boss, boss.x + 40, boss.y + 20, a, 122 * rate, { radius: 4.6 });
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.8 : 3.8;
        ring(room, boss, boss.x + boss.w * 0.4, boss.y + boss.h * 0.35, en ? 9 : 7, 90, t * 0.4);
      }
      break;
    }
    case 'frost_walker': {
      boss.x = boss.baseX + Math.sin(t * 0.45) * 24;
      boss.y = boss.baseY + Math.abs(Math.sin(t * 2.2)) * 3;
      boss.aim = aimAngle(room, boss, boss.x + 26, boss.y + boss.h * 0.42);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 0.95 : 1.25;
        spread(room, boss, boss.x + 26, boss.y + boss.h * 0.42, boss.aim, en ? 4 : 3, 0.2, 145 * rate);
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.6 : 2.2;
        // Ice shards rain from the top of the arena.
        const count = en ? 8 : 6;
        for (let i = 0; i < count; i++) {
          const x = sx + 48 + (i / (count - 1)) * 300;
          const a = PI / 2 + ((i % 2 ? 1 : -1) * 0.16);
          room.fireEnemyBullet(x, 14 + (i % 3) * 8, a, 128 * rate, 'ice', 2.5);
        }
        room.events.push({ e: 'iceRain' });
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.8 : 3.6;
        ring(room, boss, boss.x + boss.w * 0.46, boss.y + boss.h * 0.4, en ? 9 : 7, 86, t * 0.5, { style: 'ice' });
      }
      break;
    }
    case 'energy_core': {
      const cx = boss.x + boss.w * 0.5;
      const cy = boss.y + boss.h * 0.42;
      boss.aim = aimAngle(room, boss, cx, cy);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 0.13 : 0.165;
        boss.spiralAngle += (en ? 0.3 : 0.27) * boss.spiralDir;
        const arms = en ? 2 : 1;
        for (let k = 0; k < arms; k++) {
          fire(room, boss, cx, cy, boss.spiralAngle + k * PI, 104, { style: 'plasma', radius: 2.3 });
        }
        if (t % 7.5 < 0.14) boss.spiralDir *= -1;
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.25 : 1.65;
        const a = aimAngle(room, boss, boss.x + 18, cy);
        spread(room, boss, boss.x + 18, cy, a, en ? 4 : 3, 0.2, 175 * rate, { style: 'plasma' });
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.7 : 3.5;
        ring(room, boss, cx, cy, en ? 10 : 8, 92, t * 0.6, { style: 'plasma' });
      }
      break;
    }
    case 'hangar_gunship': {
      boss.x = boss.baseX + Math.sin(t * 0.85) * 36;
      boss.y = boss.baseY + Math.sin(t * 1.7) * 26;
      const cy = boss.y + boss.h * 0.42;
      boss.aim = aimAngle(room, boss, boss.x + 46, cy);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 0.8 : 1.1;
        const mx = boss.x + 44;
        const my = boss.y + boss.h - 14;
        const a = aimAngle(room, boss, mx, my);
        spread(room, boss, mx, my, a, en ? 4 : 3, 0.19, 165 * rate);
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.35 : 1.85;
        const count = en ? 6 : 5;
        for (let i = 0; i < count; i++) {
          const bx = boss.x + 18 + i * (boss.w - 36) / (count - 1);
          const a = PI / 2 + Math.sin(t * 2 + i) * 0.22;
          fire(room, boss, bx, boss.y + boss.h - 6, a, 112 * rate, { radius: 3 });
        }
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.3 : 3.1;
        ring(room, boss, boss.x + boss.w * 0.5, cy, en ? 10 : 8, 95, t * 0.8);
      }
      break;
    }
    case 'alien_heart': {
      boss.x = boss.baseX + Math.sin(t * 1.6) * 4;
      boss.y = boss.baseY + Math.sin(t * 2.1) * 3;
      const mx = boss.x + 12;
      const my = boss.y + boss.h * 0.5;
      boss.aim = aimAngle(room, boss, mx, my);
      boss.shootTimer -= dt;
      boss.auxTimer -= dt;
      boss.ringTimer -= dt;
      boss.spawnTimer -= dt;
      if (boss.shootTimer <= 0) {
        boss.shootTimer = en ? 1.05 : 1.45;
        spread(room, boss, mx, my, boss.aim, en ? 5 : 4, 0.17, 150 * rate, { style: 'acid' });
      }
      if (boss.auxTimer <= 0) {
        boss.auxTimer = en ? 1.8 : 2.4;
        ring(room, boss, boss.x + boss.w * 0.4, boss.y + boss.h * 0.44, en ? 14 : 10, 86, t * 0.7, { style: 'acid', radius: 2.6 });
      }
      if (boss.ringTimer <= 0) {
        boss.ringTimer = en ? 2.3 : 3.1;
        // Pulsing spore lines from the top and bottom of the heart.
        spread(room, boss, mx, my, boss.aim, 3, 0.32, 190 * rate, { style: 'spore', radius: 2.2 });
      }
      if (boss.spawnTimer <= 0) {
        boss.spawnTimer = en ? 4.0 : 5.6;
        if (room.countEnemiesOfType('alien') < 4) {
          room.spawnArenaMinion('alien');
          room.events.push({ e: 'spawnMinion' });
        }
      }
      break;
    }
    default:
      break;
  }
}

export function snapshotBoss(boss) {
  if (!boss) return null;
  return {
    type: boss.type,
    x: Math.round(boss.x),
    y: Math.round(boss.y),
    w: boss.w,
    h: boss.h,
    hp: Math.ceil(boss.hp),
    maxHp: boss.maxHp,
    phase: boss.phase,
    state: boss.state,
    aim: Math.round(boss.aim * 100) / 100,
    age: Math.round(boss.age * 20) / 20,
    style: boss.styleIdx,
    hitFlash: boss.hitFlash > 0 ? 1 : 0,
  };
}
