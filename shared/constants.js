// Shared constants used by both the authoritative server and the browser client.

export const VIEW_W = 480;
export const VIEW_H = 270;
export const TILE = 16;

export const PHYS = {
  W: 12,
  H: 24,
  PRONE_H: 14,
  RUN_SPEED: 112,
  GRAVITY: 980,
  JUMP_VY: -312,
  MAX_FALL: 430,
  DROP_TIME: 0.22,
  ICE_ACCEL: 520,
  ICE_FRICTION: 380,
  COYOTE: 0.06,
};

export const TICK_RATE = 60;
export const SNAPSHOT_EVERY = 3; // 20 Hz snapshots on top of a 60 Hz simulation
export const DT = 1 / TICK_RATE;

export const DISCONNECT_GRACE_MS = 45000;
export const LOBBY_GRACE_MS = 20000;
export const LOBBY_COUNTDOWN_MS = 2000;
export const BOSS_CLEAR_DELAY = 3.2;
export const RESPAWN_DELAY = 1.5;
export const INVULN_TIME = 2.4;
export const START_LIVES_PER_PLAYER = 3;

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'EASY',
    livesPerPlayer: 5,
    extraLifeAt: 20000,
    enemyHpScale: 0.75,
    enemyBulletSpeed: 0.78,
    enemyFireRate: 0.7,
    waveDensity: 0.7,
    bossHpScale: 0.75,
    bossAttackRate: 0.78,
    playerArmor: 2,
    startBombs: 2,
    invulnTime: 3.0,
    desc: '5 LIVES · 2-HIT ARMOR · SLOWER ENEMIES',
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    livesPerPlayer: 3,
    extraLifeAt: 30000,
    enemyHpScale: 1.0,
    enemyBulletSpeed: 1.0,
    enemyFireRate: 1.0,
    waveDensity: 1.0,
    bossHpScale: 1.0,
    bossAttackRate: 1.0,
    playerArmor: 1,
    startBombs: 1,
    invulnTime: 2.4,
    desc: '3 LIVES · CLASSIC ARCADE · BALANCED',
  },
  hard: {
    id: 'hard',
    label: 'HARD',
    livesPerPlayer: 2,
    extraLifeAt: 45000,
    enemyHpScale: 1.3,
    enemyBulletSpeed: 1.2,
    enemyFireRate: 1.28,
    waveDensity: 1.25,
    bossHpScale: 1.3,
    bossAttackRate: 1.22,
    playerArmor: 1,
    startBombs: 1,
    invulnTime: 1.8,
    desc: '2 LIVES · FASTER ENEMIES · TOUGH BOSSES',
  },
};

export const DIFFICULTY_KEYS = Object.keys(DIFFICULTIES);

export function normalizeDifficulty(raw) {
  const key = String(raw || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(DIFFICULTIES, key) ? key : 'medium';
}

export function normalizeStageIndex(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(STAGE_NAMES.length - 1, Math.floor(n)));
}

export const WEAPONS = {
  rifle: {
    id: 'rifle', key: 'R', name: 'RIFLE', short: 'RIFLE',
    cooldown: 0.16, speed: 440, damage: 1, shots: 1, spread: 0, life: 0.95,
    radius: 2, pierce: 0, color: '#ffe36a',
  },
  machine: {
    id: 'machine', key: 'M', name: 'MACHINE GUN', short: 'MACHINE',
    cooldown: 0.075, speed: 470, damage: 1, shots: 1, spread: 0.035, life: 0.8,
    radius: 2, pierce: 0, color: '#fff3a8',
  },
  spread: {
    id: 'spread', key: 'S', name: 'SPREAD GUN', short: 'SPREAD',
    cooldown: 0.27, speed: 390, damage: 1, shots: 5, spread: 0.21, life: 0.56,
    radius: 3, pierce: 0, color: '#ffb347',
  },
  laser: {
    id: 'laser', key: 'L', name: 'LASER GUN', short: 'LASER',
    cooldown: 0.2, speed: 820, damage: 2, shots: 1, spread: 0, life: 0.75,
    radius: 2, pierce: 3, color: '#7df9ff', long: true,
  },
  fire: {
    id: 'fire', key: 'F', name: 'FIRE BALL', short: 'FIRE',
    cooldown: 0.32, speed: 270, damage: 3, shots: 1, spread: 0, life: 1.25,
    radius: 6, pierce: 0, color: '#ff6a1a', wobble: true,
  },
};

export const WEAPON_PICKUPS = ['R', 'M', 'S', 'L', 'F', 'U'];

export const PICKUP_INFO = {
  R: { kind: 'weapon', weapon: 'rifle', label: 'RIFLE', color: '#ffe36a' },
  M: { kind: 'weapon', weapon: 'machine', label: 'MACHINE GUN', color: '#f5f5f5' },
  S: { kind: 'weapon', weapon: 'spread', label: 'SPREAD GUN', color: '#ffb347' },
  L: { kind: 'weapon', weapon: 'laser', label: 'LASER GUN', color: '#7df9ff' },
  F: { kind: 'weapon', weapon: 'fire', label: 'FIRE BALL', color: '#ff6a1a' },
  U: { kind: 'upgrade', weapon: null, label: 'POWER UP', color: '#ff4f8b' },
};

export const CHARACTERS = {
  p1: { id: 'bill', name: 'BILL', colors: { accent: '#e33b2e', accentDark: '#9b1b1b', accentLight: '#ff7a5c' } },
  p2: { id: 'lance', name: 'LANCE', colors: { accent: '#2f7bff', accentDark: '#173f9c', accentLight: '#79b6ff' } },
};

export const STAGE_NAMES = [
  { code: 'STAGE 1-1', name: 'JUNGLE', label: 'JUNGLE STAGE' },
  { code: 'STAGE 1-2', name: 'BASE 1', label: 'BASE 1' },
  { code: 'STAGE 1-3', name: 'WATERFALL', label: 'WATERFALL STAGE' },
  { code: 'STAGE 1-4', name: 'BASE 2', label: 'BASE 2' },
  { code: 'STAGE 1-5', name: 'SNOW FIELD', label: 'SNOW FIELD' },
  { code: 'STAGE 1-6', name: 'ENERGY ZONE', label: 'ENERGY ZONE' },
  { code: 'STAGE 1-7', name: 'HANGAR', label: 'HANGAR' },
  { code: 'STAGE 1-8', name: 'ALIEN LAIR', label: 'ALIEN LAIR' },
];

export const ENEMY_INFO = {
  soldier: { w: 12, h: 22, hp: 1, score: 100 },
  commando: { w: 12, h: 22, hp: 2, score: 200 },
  gunner: { w: 14, h: 24, hp: 2, score: 200 },
  turret: { w: 18, h: 18, hp: 5, score: 300 },
  ceiling: { w: 18, h: 16, hp: 4, score: 300 },
  flyer: { w: 20, h: 14, hp: 2, score: 300 },
  pod: { w: 16, h: 16, hp: 3, score: 100 },
  alien: { w: 18, h: 16, hp: 3, score: 300 },
  hopper: { w: 14, h: 18, hp: 2, score: 250 },
  mine: { w: 12, h: 12, hp: 1, score: 150 },
};

export const ENEMY_TYPE_KEYS = Object.keys(ENEMY_INFO);
export const ENEMY_TYPE_INDEX = Object.fromEntries(ENEMY_TYPE_KEYS.map((k, i) => [k, i]));
export const WEAPON_KEYS = Object.keys(WEAPONS);
export const WEAPON_INDEX = Object.fromEntries(WEAPON_KEYS.map((k, i) => [k, i]));
export const ENEMY_BULLET_STYLES = ['orb', 'ice', 'plasma', 'acid', 'spore'];
export const ENEMY_BULLET_STYLE_INDEX = Object.fromEntries(ENEMY_BULLET_STYLES.map((k, i) => [k, i]));

export const SPECIAL_COOLDOWN = 9; // seconds between smart bombs
export const SPECIAL_RADIUS = 105;
export const SPECIAL_DAMAGE = 8;
export const SPECIAL_START_CHARGES = 1;
export const SPECIAL_MAX_CHARGES = 3;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function round2(v) {
  return Math.round(v * 100) / 100;
}

// Deterministic PRNG (mulberry32) so server and client build the same world.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
