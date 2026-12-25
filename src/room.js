// Authoritative game room: lobby, match lifecycle, snapshots and all combat logic.

import crypto from 'node:crypto';
import {
  VIEW_W, VIEW_H, PHYS, TILE, DT, SNAPSHOT_EVERY,
  WEAPONS, WEAPON_INDEX, WEAPON_KEYS, PICKUP_INFO, CHARACTERS, ENEMY_INFO, ENEMY_TYPE_INDEX,
  ENEMY_BULLET_STYLE_INDEX, STAGE_NAMES,
  DISCONNECT_GRACE_MS, LOBBY_GRACE_MS, LOBBY_COUNTDOWN_MS, BOSS_CLEAR_DELAY, RESPAWN_DELAY, INVULN_TIME,
  START_LIVES_PER_PLAYER, SPECIAL_COOLDOWN, SPECIAL_RADIUS, SPECIAL_DAMAGE,
  DIFFICULTIES, DIFFICULTY_KEYS, normalizeDifficulty, normalizeStageIndex,
  clamp, round2,
} from '../shared/constants.js';
import { applyPlayerInput, getAim, getMuzzle, makeBody, rectsOverlap, circleRect } from '../shared/physics.js';
import { getStage, findSupport, findGroundSpawnY, isHazardActive } from '../shared/stages.js';
import { STAGE_DEFS } from '../shared/stage-data.js';
import { spawnEnemy, spawnGroundEnemy, updateEnemy, sweepEnemies } from './enemies.js';
import { createBoss, updateBoss, snapshotBoss } from './bosses.js';

const STAGE_COUNT = STAGE_DEFS.length;
const NEUTRAL = Object.freeze({ seq: 0, left: false, right: false, up: false, down: false, jump: false, jumpPressed: false, shoot: false, special: false });

const STAGE_BULLET_STYLES = {
  jungle: 'orb', base1: 'plasma', waterfall: 'orb', base2: 'plasma',
  snow: 'ice', energy: 'plasma', hangar: 'plasma', alien: 'acid',
};

function normInput(packet) {
  return {
    seq: Number.isFinite(packet.seq) ? packet.seq | 0 : 0,
    left: !!packet.l,
    right: !!packet.r,
    up: !!packet.u,
    down: !!packet.d,
    jump: !!packet.j,
    jumpPressed: !!packet.jp,
    shoot: !!packet.s,
    special: !!packet.sp,
  };
}

export class GameRoom {
  constructor(io, manager, code, opts = {}) {
    this.io = io;
    this.manager = manager;
    this.code = code;
    this.isPublic = opts.isPublic !== false;
    this.state = 'lobby';           // lobby | playing | gameover | victory
    this.phase = 'lobby';           // playing | dying | stageclear | gameover | victory
    this.players = new Map();       // playerId -> player
    this.hostId = null;
    this.startAt = 0;               // epoch ms when lobby auto-start fires
    this.startTimer = null;
    this.startReason = '';
    this.createdAt = Date.now();
    this.lastActivity = Date.now();
    this._destroyed = false;
    this.paused = false;

    // Simulation state
    this.simTime = 0;
    this.stageTime = 0;
    this.tickCount = 0;
    this.stageIndex = 0;
    this.stage = getStage(0);
    this.cameraX = 0;
    this.lives = 0;
    this.score = 0;
    this.nextExtraLife = 30000;
    this.startPlayerCount = 0;
    this.hpScale = 1;
    this.boss = null;
    this.bossTriggered = false;
    this.enemies = [];
    this.pbullets = [];
    this.ebullets = [];
    this.pickups = [];
    this.pending = [];
    this.events = [];
    this.nextEnemyId = 1;
    this.nextBulletId = 1;
    this.nextPickupId = 1;
    this.triggeredWaves = new Set();
    this.triggeredPods = new Set();
    this.triggeredEmplacements = new Set();
    this.enemyStyle = 'orb';
    this.selectedStage = normalizeStageIndex(opts.stageIndex || 0);
    this.difficulty = normalizeDifficulty(opts.difficulty || 'medium');
    this.diffCfg = DIFFICULTIES[this.difficulty];
    this.enemyBulletSpeed = this.diffCfg.enemyBulletSpeed;
    this.clearTimer = 0;
    this.deathFxTimer = 0;
    this._snapshotNow = false;
  }

  // ------------------------------------------------------------------
  // Lobby and membership
  // ------------------------------------------------------------------

  connectedPlayers() {
    const out = [];
    for (const p of this.players.values()) if (p.connected) out.push(p);
    return out.sort((a, b) => a.slot - b.slot);
  }

  allPlayers() {
    return [...this.players.values()].sort((a, b) => a.slot - b.slot);
  }

  _ensureHost() {
    const cur = this.players.get(this.hostId);
    if (!cur || (!cur.connected && this.connectedPlayers().length > 0)) {
      const cp = this.connectedPlayers()[0];
      this.hostId = cp ? cp.id : (cur ? cur.id : null);
    }
  }

  hostPlayer() {
    this._ensureHost();
    return this.players.get(this.hostId) || null;
  }

  canJoin() {
    if (this.state !== 'lobby' || this.players.size >= 2) return false;
    for (const p of this.players.values()) if (!p.connected) return false;
    return true;
  }

  joinablePublic() {
    return this.isPublic && this.canJoin();
  }

  addPlayer(socket, opts = {}) {
    if (this.players.size >= 2) return { error: 'ROOM_FULL', message: 'That room is already full.' };
    if (this.state !== 'lobby') return { error: 'GAME_IN_PROGRESS', message: 'That game is already in progress.' };
    const used = new Set(this.allPlayers().map((p) => p.slot));
    const slot = used.has(1) ? 2 : 1;
    if (used.has(slot)) return { error: 'ROOM_FULL', message: 'That room is already full.' };
    const char = CHARACTERS['p' + slot];
    const id = 'p_' + crypto.randomBytes(5).toString('hex');
    const token = crypto.randomBytes(18).toString('hex');
    const p = {
      id, slot, token, socketId: socket.id, connected: true,
      char: char.id, name: char.name,
      disconnectTimer: null, disconnectedAt: 0,
      body: makeBody(48, 224, 1), alive: false, weapon: 'rifle', weaponLevel: 1,
      fireCooldown: 0, invuln: 0, armor: 1, respawnAt: 0, ack: 0, inputQueue: [],
      lastInput: { ...NEUTRAL }, lastInputAt: -1, specialCharges: 1, specialCooldown: 0,
      aim: { ax: 1, ay: 0, facing: 1 }, joinedAt: Date.now(),
    };
    this.players.set(id, p);
    if (!this.hostId) this.hostId = id;
    socket.join(this.code);
    socket.data.roomCode = this.code;
    socket.data.playerId = id;
    this.touch();
    if (this.state === 'lobby') this._autoCountdownIfNeeded();
    this.broadcastRoom();
    return { player: p };
  }

  attachSocket(player, socket) {
    if (this._destroyed) return;
    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }
    // Replace any older socket still attached to this player.
    if (player.socketId && player.socketId !== socket.id) {
      const old = this.io.sockets.sockets.get(player.socketId);
      if (old) {
        old.emit('session:replaced', { message: 'This squad slot was resumed from another window.' });
        old.leave(this.code);
        old.data.roomCode = null;
        old.data.playerId = null;
      }
    }
    player.socketId = socket.id;
    player.connected = true;
    player.disconnectedAt = 0;
    this.paused = false;
    player.ack = 0;
    player.inputQueue = [];
    player.lastInput = { ...NEUTRAL };
    player.lastInputAt = -1;
    socket.join(this.code);
    socket.data.roomCode = this.code;
    socket.data.playerId = player.id;
    this.touch();
    if (this.state === 'playing') {
      if (player.alive) player.invuln = Math.max(player.invuln, 1.5);
      this.events.push({ e: 'reconnected', slot: player.slot });
      this._snapshotNow = true;
    } else if (this.state === 'lobby') {
      this._autoCountdownIfNeeded();
    }
    this.broadcastRoom();
    if (this.state !== 'lobby') this.broadcastState();
  }

  handleDisconnect(player) {
    if (this._destroyed || !this.players.has(player.id) || !player.connected) return;
    player.connected = false;
    player.disconnectedAt = Date.now();
    player.inputQueue = [];
    player.lastInput = { ...NEUTRAL };
    player.lastInputAt = -1;
    const grace = this.state === 'lobby' ? LOBBY_GRACE_MS : DISCONNECT_GRACE_MS;
    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    player.disconnectTimer = setTimeout(() => this.expireDisconnected(player.id), grace);
    if (this.state === 'lobby') {
      if (this.startReason === 'two' && this.connectedPlayers().length < 2) this.cancelAutoStart(false);
      if (this.connectedPlayers().length === 0) this.cancelAutoStart(false);
    } else if (this.state === 'playing') {
      this.events.push({ e: 'playerDisconnected', slot: player.slot });
      if (this.connectedPlayers().length === 0) {
        // Nobody is connected: freeze the simulation until someone reconnects.
        this.cancelAutoStart(false);
      }
      this._snapshotNow = true;
    }
    this._ensureHost();
    this.broadcastRoom();
    if (this.state !== 'lobby') this.broadcastState();
  }

  expireDisconnected(playerId) {
    if (this._destroyed) return;
    const p = this.players.get(playerId);
    if (!p || p.connected) return;
    this._removePlayer(p, false);
  }

  leave(player, opts = {}) {
    if (this._destroyed) return;
    this._removePlayer(player, true);
  }

  _removePlayer(player, explicit) {
    if (!this.players.has(player.id)) return;
    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }
    this.players.delete(player.id);
    const sock = this.io.sockets.sockets.get(player.socketId);
    if (sock) {
      sock.leave(this.code);
      sock.data.roomCode = null;
      sock.data.playerId = null;
    }
    if (this.hostId === player.id) this.hostId = null;
    this._ensureHost();
    this.touch();
    const connected = this.connectedPlayers();

    if (this.players.size === 0) {
      this.manager.destroyRoom(this, 'empty');
      return;
    }

    if (this.state === 'lobby') {
      if (this.startReason === 'two' && connected.length < 2) this.cancelAutoStart(false);
      if (connected.length === 0) this.cancelAutoStart(false);
      this.broadcastRoom();
    } else if (this.state === 'playing') {
      this.events.push({ e: 'playerLeft', slot: player.slot, name: player.name });
      if (this.phase === 'playing') {
        // If the room is now empty of respawn-capable players, end the run.
        if (this.lives === 0 && !connected.some((p) => p.alive)) {
          this.gameOver();
          return;
        }
      }
      this._snapshotNow = true;
      this.broadcastState();
      this.broadcastRoom();
    } else {
      this.broadcastRoom();
    }
  }

  _autoCountdownIfNeeded() {
    if (this.state !== 'lobby') return;
    const n = this.connectedPlayers().length;
    if (n >= 2 && !this.startTimer) this.scheduleAutoStart(LOBBY_COUNTDOWN_MS, 'two');
  }

  scheduleAutoStart(ms, reason = 'host') {
    this.cancelAutoStart(false);
    this.startReason = reason;
    this.startAt = Date.now() + ms;
    this.broadcastRoom();
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      this.startAt = 0;
      if (this._destroyed || this.state !== 'lobby') return;
      if (this.connectedPlayers().length >= 1) this.startRun();
    }, ms);
  }

  cancelAutoStart(broadcast = true) {
    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    this.startAt = 0;
    this.startReason = '';
    if (broadcast && this.state === 'lobby') this.broadcastRoom();
  }

  requestStart() {
    if (this.state !== 'lobby' || this._destroyed) return { ok: false, error: 'NOT_IN_LOBBY', message: 'The game is not in the lobby.' };
    if (this.connectedPlayers().length < 1) return { ok: false, error: 'NO_PLAYERS', message: 'No connected players.' };
    this.cancelAutoStart(false);
    this.paused = false;
    this.startRun();
    return { ok: true };
  }

  /** Solo runs can be frozen server-side; online co-op stays real-time. */
  requestPause(paused) {
    if (this.state !== 'playing') return { ok: false, error: 'NOT_PLAYING', message: 'The mission is not running.' };
    if (this.players.size > 1 || this.connectedPlayers().length > 1) {
      return { ok: false, error: 'MULTIPLAYER', message: 'Online missions cannot be paused.' };
    }
    this.paused = !!paused;
    for (const p of this.players.values()) {
      p.inputQueue = [];
      p.lastInput = { ...NEUTRAL };
      p.lastInputAt = -1;
    }
    this._snapshotNow = true;
    this.touch();
    this.broadcastState();
    return { ok: true, paused: this.paused };
  }

  requestRematch() {
    if (this.state !== 'gameover' && this.state !== 'victory') return { ok: false, error: 'NOT_FINISHED', message: 'The current run is still in progress.' };
    if (this.connectedPlayers().length < 1) return { ok: false, error: 'NO_PLAYERS', message: 'No connected players.' };
    this.paused = false;
    this.state = 'lobby';
    this.phase = 'lobby';
    this.boss = null;
    this.enemies = [];
    this.pbullets = [];
    this.ebullets = [];
    this.pickups = [];
    this.events = [];
    this._ensureHost();
    this.scheduleAutoStart(1600, 'rematch');
    return { ok: true };
  }

  touch() {
    this.lastActivity = Date.now();
  }

  applySettings(payload, requester) {
    if (this._destroyed) return { ok: false, error: 'ROOM_CLOSED', message: 'Room is closed.' };
    if (this.state !== 'lobby') {
      return { ok: false, error: 'GAME_IN_PROGRESS', message: 'Cannot change stage or difficulty during an active match.' };
    }
    this._ensureHost();
    if (!requester || requester.id !== this.hostId) {
      return { ok: false, error: 'NOT_HOST', message: 'Only the host can change stage or difficulty.' };
    }
    if (payload && payload.stageIndex !== undefined) {
      const idx = Number(payload.stageIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= STAGE_COUNT) {
        return { ok: false, error: 'INVALID_STAGE', message: 'Invalid stage selection.' };
      }
      this.selectedStage = idx;
    }
    if (payload && payload.difficulty !== undefined) {
      const key = String(payload.difficulty || '').toLowerCase();
      if (!DIFFICULTY_KEYS.includes(key)) {
        return { ok: false, error: 'INVALID_DIFFICULTY', message: 'Invalid difficulty selection.' };
      }
      this.difficulty = key;
      this.diffCfg = DIFFICULTIES[key];
      this.enemyBulletSpeed = this.diffCfg.enemyBulletSpeed;
    }
    this.touch();
    this.broadcastRoom();
    return {
      ok: true,
      selectedStage: this.selectedStage,
      difficulty: this.difficulty,
    };
  }

  roomSummary() {
    this._ensureHost();
    const host = this.players.get(this.hostId);
    return {
      code: this.code,
      public: this.isPublic,
      state: this.state,
      hostSlot: host ? host.slot : 0,
      stageIndex: this.stageIndex,
      selectedStage: this.selectedStage,
      difficulty: this.difficulty,
      startAt: this.startAt,
      serverNow: Date.now(),
      players: this.allPlayers().map((p) => ({
        slot: p.slot, name: p.name, char: p.char, connected: p.connected, host: p.id === this.hostId,
      })),
    };
  }

  broadcastRoom() {
    if (this._destroyed) return;
    this.io.to(this.code).emit('room:update', this.roomSummary());
  }

  // ------------------------------------------------------------------
  // Run / stage lifecycle
  // ------------------------------------------------------------------

  startRun() {
    if (this._destroyed) return;
    this.cancelAutoStart(false);
    if (this.manager && this.manager.stats) this.manager.stats.gamesStarted++;
    this.paused = false;
    this.state = 'playing';
    this.phase = 'playing';
    this.tickCount = 0;
    this.diffCfg = DIFFICULTIES[this.difficulty] || DIFFICULTIES.medium;
    this.enemyBulletSpeed = this.diffCfg.enemyBulletSpeed;
    this.score = 0;
    this.nextExtraLife = this.diffCfg.extraLifeAt;
    this.startPlayerCount = Math.max(1, this.players.size);
    this.hpScale = (1 + 0.35 * Math.max(0, this.startPlayerCount - 1)) * this.diffCfg.enemyHpScale;
    this.lives = this.diffCfg.livesPerPlayer * this.startPlayerCount;
    this.stageIndex = normalizeStageIndex(this.selectedStage);
    for (const p of this.players.values()) {
      if (p.disconnectTimer) { clearTimeout(p.disconnectTimer); p.disconnectTimer = null; }
    }
    this.loadStage(this.stageIndex);
    this.io.to(this.code).emit('game:start', {
      code: this.code, stageIndex: this.stageIndex, lives: this.lives, difficulty: this.difficulty,
    });
    this.broadcastRoom();
    this.broadcastState();
  }

  loadStage(index) {
    const stage = getStage(index);
    this.stageIndex = index;
    this.stage = stage;
    this.cameraX = 0;
    this.stageTime = 0;
    this.phase = 'playing';
    this.clearTimer = 0;
    this.boss = null;
    this.bossTriggered = false;
    this.enemies = [];
    this.pbullets = [];
    this.ebullets = [];
    this.pickups = [];
    this.pending = [];
    this.events = [];
    this.triggeredWaves.clear();
    this.triggeredPods.clear();
    this.triggeredEmplacements.clear();
    this.nextEnemyId = 1;
    this.nextBulletId = 1;
    this.nextPickupId = 1;
    this.enemyStyle = STAGE_BULLET_STYLES[stage.id] || 'orb';
    this._snapshotNow = true;

    for (const p of this.players.values()) {
      const x = 42 + (p.slot - 1) * 38;
      const top = findSupport(stage, x + 6, null, 40) ?? 224;
      p.body = makeBody(x, top, 1);
      p.alive = true;
      p.weapon = 'rifle';
      p.weaponLevel = 1;
      p.fireCooldown = 0;
      p.invuln = Math.min(2.0, this.diffCfg.invulnTime);
      p.armor = this.diffCfg.playerArmor;
      p.respawnAt = 0;
      p.ack = 0;
      p.inputQueue = [];
      p.lastInput = { ...NEUTRAL };
      p.lastInputAt = -1;
      p.specialCharges = this.diffCfg.startBombs;
      p.specialCooldown = 0;
      p.aim = { ax: 1, ay: 0, facing: 1 };
    }

    this.io.to(this.code).emit('stage:start', {
      stageIndex: index,
      code: stage.code,
      name: stage.name,
      label: stage.label,
      lives: this.lives,
      score: this.score,
      difficulty: this.difficulty,
    });
  }

  gameOver() {
    if (this.state !== 'playing') return;
    this.state = 'gameover';
    this.phase = 'gameover';
    this.clearTimer = 0;
    this.events.push({ e: 'gameover', score: this.score, stageIndex: this.stageIndex });
    this.broadcastRoom();
    this.broadcastState();
  }

  victory() {
    this.state = 'victory';
    this.phase = 'victory';
    this.events.push({ e: 'victory', score: this.score });
    this.broadcastRoom();
    this.broadcastState();
    this.io.to(this.code).emit('game:victory', { code: this.code, score: this.score });
  }

  queueInput(player, packet) {
    if (this._destroyed || this.state !== 'playing' || !player.connected) return;
    if (!packet || typeof packet !== 'object') return;
    const inp = normInput(packet);
    if (player.inputQueue.length >= 8) player.inputQueue.shift();
    player.inputQueue.push(inp);
  }

  // ------------------------------------------------------------------
  // Shared query helpers used by enemies and bosses
  // ------------------------------------------------------------------

  getTargets() {
    return this.connectedPlayers().filter((p) => p.alive);
  }

  pickTarget(fromX, fromY) {
    let best = null;
    let bestD = Infinity;
    for (const p of this.players.values()) {
      if (!p.connected || !p.alive) continue;
      const dx = p.body.x + 6 - fromX;
      const dy = p.body.y + p.body.h / 2 - fromY;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  addScore(points) {
    this.score += points;
    while (this.score >= this.nextExtraLife) {
      this.lives += 1;
      this.nextExtraLife += this.diffCfg.extraLifeAt;
      this.events.push({ e: 'extraLife', lives: this.lives });
    }
  }

  fireEnemyBullet(x, y, angle, speed, style = null, radius = 2.4) {
    if (this.ebullets.length >= 230) return;
    const st = style || this.enemyStyle;
    this.ebullets.push({
      id: this.nextBulletId++,
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      life: 6.5,
      style: st,
      remove: false,
    });
  }

  spawnArenaMinion(type) {
    const x = this.stage.arenaX + 286;
    const info = ENEMY_INFO[type] || ENEMY_INFO.alien;
    const pos = findGroundSpawnY(this.stage, x, info.h);
    spawnEnemy(this, type, Math.min(pos.x, this.stage.arenaX + 310), pos.y, { fromBoss: true });
  }

  countEnemiesOfType(type) {
    let n = 0;
    for (const e of this.enemies) if (!e.dead && e.type === type) n++;
    return n;
  }

  // ------------------------------------------------------------------
  // Snapshot
  // ------------------------------------------------------------------

  playerSnapshot(p) {
    const b = p.body;
    return {
      slot: p.slot, char: p.char, name: p.name,
      connected: p.connected ? 1 : 0,
      x: round2(b.x), y: round2(b.y), h: b.h,
      vx: Math.round(b.vx), vy: Math.round(b.vy),
      onGround: b.onGround ? 1 : 0,
      facing: b.facing,
      prone: b.prone ? 1 : 0,
      alive: p.alive ? 1 : 0,
      weapon: p.weapon, weaponLevel: p.weaponLevel,
      invuln: round2(p.invuln),
      armor: p.armor ?? 1,
      ack: p.ack,
      bombs: p.specialCharges,
      bombCd: round2(p.specialCooldown),
      respawnIn: p.alive ? 0 : round2(Math.max(0, p.respawnAt - this.stageTime)),
      ax: round2(p.aim?.ax ?? 1), ay: round2(p.aim?.ay ?? 0),
    };
  }

  buildSnapshot(includeEvents = true) {
    const out = {
      t: round2(this.stageTime),
      st: this.stageIndex,
      ph: this.state === 'playing' ? this.phase : this.state,
      diff: this.difficulty,
      cx: round2(this.cameraX),
      lives: this.lives,
      score: this.score,
      cdy: this.phase === 'stageclear' || this.phase === 'dying' ? round2(this.clearTimer) : 0,
      players: this.allPlayers().map((p) => this.playerSnapshot(p)),
      enemies: this.enemies.map((e) => [
        e.id, ENEMY_TYPE_INDEX[e.type] ?? 0, Math.round(e.x), Math.round(e.y), e.w, e.h,
        Math.max(0, Math.ceil(e.hp)), e.maxHp, e.facing, round2(e.aim), e.hitFlash > 0 ? 1 : 0, e.weaponKey || '',
      ]),
      pb: this.pbullets.map((b) => [
        b.id, b.ownerSlot, Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy),
        b.radius, WEAPON_INDEX[b.weapon] ?? 0, b.level,
      ]),
      eb: this.ebullets.map((b) => [
        b.id, Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.radius,
        ENEMY_BULLET_STYLE_INDEX[b.style] ?? 0,
      ]),
      pk: this.pickups.map((k) => [k.id, k.key, Math.round(k.x), Math.round(k.y), Math.round(k.vy)]),
      boss: snapshotBoss(this.boss),
    };
    if (includeEvents) out.events = this.events.splice(0, this.events.length);
    return out;
  }

  broadcastState() {
    if (this._destroyed) return;
    if (this.connectedPlayers().length === 0) return;
    if (this.manager && this.manager.stats) this.manager.stats.snapshots++;
    const snap = this.buildSnapshot(true);
    snap.tick = this.tickCount;
    this.io.to(this.code).emit('game:state', snap);
  }

  // ------------------------------------------------------------------
  // Simulation: one authoritative 60 Hz step
  // ------------------------------------------------------------------

  tick(dt = DT) {
    if (this._destroyed || this.state !== 'playing') return;
    if (this.connectedPlayers().length === 0) return; // freeze while everyone is offline
    this.simTime += dt;
    this.tickCount++;
    if (this.phase === 'playing') this.updatePlaying(dt);
    else if (this.phase === 'dying') this.updateDying(dt);
    else if (this.phase === 'stageclear') this.updateStageClear(dt);
    if (this.state === 'playing' && (this._snapshotNow || this.tickCount % SNAPSHOT_EVERY === 0)) {
      this._snapshotNow = false;
      this.broadcastState();
    }
  }

  updatePlaying(dt) {
    this.stageTime += dt;
    this._updatePlayers(dt);
    if (this.state !== 'playing' || this.phase !== 'playing') return;

    this._updateCamera(dt);
    this._updateTriggers();
    if (this.phase !== 'playing') return;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.dead) updateEnemy(this, e, dt);
    }
    this._updateBoss(dt);
    if (this.state !== 'playing' || this.phase !== 'playing') return;

    this._updatePlayerBullets(dt);
    if (this.state !== 'playing' || this.phase !== 'playing') return;
    this._updateEnemyBullets(dt);
    if (this.state !== 'playing') return;

    this._updatePickups(dt);
    this._updateHazardsAndContacts();
    if (this.state !== 'playing') return;

    this._cleanupEntities();
    this._checkGameOver();
  }

  _nextInput(p) {
    let inp;
    if (p.inputQueue.length > 0) {
      inp = p.inputQueue.shift();
      p.ack = inp.seq;
      p.lastInput = inp;
      p.lastInputAt = this.simTime;
    } else if (p.lastInputAt >= 0 && this.simTime - p.lastInputAt < 0.12) {
      // Short network hiccup: keep held keys, but never re-fire edge actions.
      inp = { ...p.lastInput, jumpPressed: false, special: false };
    } else {
      inp = { ...NEUTRAL, seq: p.ack };
    }
    return inp;
  }

  _updatePlayers(dt) {
    const stage = this.stage;
    for (const p of this.connectedPlayers()) {
      if (!p.alive) {
        // Drain and acknowledge inputs while dead so the client queue stays clean.
        while (p.inputQueue.length > 0) p.ack = p.inputQueue.shift().seq;
        if (p.respawnAt > 0 && this.stageTime >= p.respawnAt) {
          p.respawnAt = 0;
          if (this.lives > 0 && this.phase === 'playing') this._respawnPlayer(p);
        }
        continue;
      }

      const inp = this._nextInput(p);
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      if (p.specialCooldown > 0) p.specialCooldown = Math.max(0, p.specialCooldown - dt);

      const world = {
        platforms: stage.platforms,
        minX: this.cameraX + 4,
        maxX: this.cameraX + VIEW_W - PHYS.W - 4,
        slippery: stage.slippery,
      };
      applyPlayerInput(p.body, inp, dt, world);
      const aim = getAim(p.body, inp);
      p.aim = { ax: round2(aim.ax), ay: round2(aim.ay), facing: aim.facing };

      if (inp.special) this._trySpecial(p);
      if (this.state !== 'playing' || this.phase !== 'playing') return;
      if (inp.shoot && p.fireCooldown <= 0) this._playerShoot(p, aim);

      if (p.body.y > stage.deathY) {
        this.killPlayer(p, 'fall');
        if (this.state !== 'playing') return;
      }
    }
  }

  _updateCamera(dt) {
    const actives = [];
    for (const p of this.players.values()) if (p.connected && p.alive) actives.push(p);
    if (actives.length === 0) return;
    let minX = Infinity;
    for (const p of actives) if (p.body.x < minX) minX = p.body.x;
    const lead = VIEW_W * 0.58;
    const threshold = this.cameraX + lead;
    if (minX > threshold) {
      const desired = Math.min(this.stage.arenaX, minX - lead);
      const prev = this.cameraX;
      this.cameraX = Math.min(desired, this.cameraX + 94 * dt);
      if (this.cameraX > prev) {
        for (const p of actives) {
          if (p.body.x < this.cameraX + 6) p.body.x = this.cameraX + 6;
        }
      }
    }
    const minBound = this.cameraX + 4;
    const maxBound = this.cameraX + VIEW_W - PHYS.W - 4;
    for (const p of actives) {
      if (p.body.x < minBound) p.body.x = minBound;
      if (p.body.x > maxBound) p.body.x = maxBound;
    }
  }

  _spawnWaveEntry(entry) {
    const x = this.cameraX + VIEW_W + 12 + (entry.dx || 0);
    if (entry.y !== undefined) {
      spawnEnemy(this, entry.type, x, entry.y);
    } else {
      spawnGroundEnemy(this, entry.type, x);
    }
  }

  _updateTriggers() {
    const cam = this.cameraX;
    const stage = this.stage;

    // Scripted enemy waves (scaled by difficulty waveDensity).
    const density = this.diffCfg.waveDensity;
    for (let i = 0; i < stage.waves.length; i++) {
      const w = stage.waves[i];
      if (this.triggeredWaves.has(w.id) || cam < w.trigger) continue;
      this.triggeredWaves.add(w.id);
      const entries = density < 0.9 && w.entries.length > 2
        ? w.entries.slice(0, w.entries.length - 1)
        : w.entries;
      for (const entry of entries) {
        this.pending.push({ at: this.stageTime + (entry.delay || 0), entry });
      }
      if (density > 1.1 && w.id % 2 === 0) {
        this.pending.push({
          at: this.stageTime + 0.65,
          entry: { type: w.id % 4 === 0 ? 'hopper' : 'soldier', dx: 18 },
        });
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.stageTime >= this.pending[i].at) {
        const entry = this.pending[i].entry;
        this.pending.splice(i, 1);
        this._spawnWaveEntry(entry);
      }
    }

    // Flying weapon pods.
    for (const pod of stage.pods) {
      if (this.triggeredPods.has(pod.id) || cam < pod.trigger) continue;
      this.triggeredPods.add(pod.id);
      const y = 58 + ((pod.id * 31) % 56);
      spawnEnemy(this, 'pod', cam + VIEW_W + 14, y, { weaponKey: pod.weapon });
      this.events.push({ e: 'podIncoming' });
    }

    // Fixed turrets / bunker gunners.
    for (let i = 0; i < stage.emplacements.length; i++) {
      if (this.triggeredEmplacements.has(i)) continue;
      const emp = stage.emplacements[i];
      if (emp.x > cam + VIEW_W + 28) continue;
      this.triggeredEmplacements.add(i);
      if (emp.x < cam - 40) continue;
      const info = ENEMY_INFO[emp.type];
      const support = findSupport(stage, emp.x + info.w / 2, null, 20);
      if (support === null) continue;
      spawnEnemy(this, emp.type, emp.x, support - info.h);
    }

    // Boss arena trigger: camera locked at the end of the stage.
    if (!this.bossTriggered && cam >= stage.arenaX - 0.01) {
      this._triggerBoss();
    }
  }

  _triggerBoss() {
    this.bossTriggered = true;
    this.pending = [];
    // Make sure nobody is standing inside the arriving boss.
    const safeX = this.stage.arenaX + 228;
    for (const p of this.players.values()) {
      if (p.body && p.body.x > safeX) {
        p.body.x = safeX - (p.slot - 1) * 18;
        p.body.vx = 0;
      }
    }
    this.boss = createBoss(this, this.stage.boss);
    this.events.push({ e: 'bossWarning', name: this.stage.boss.name });
    this.io.to(this.code).emit('boss:warning', { name: this.stage.boss.name, stageIndex: this.stageIndex });
    this._snapshotNow = true;
  }

  // ------------------------------------------------------------------
  // Player weapons, special bomb, damage and respawn
  // ------------------------------------------------------------------

  _weaponStats(p) {
    const base = WEAPONS[p.weapon] || WEAPONS.rifle;
    const lv = p.weaponLevel >= 2 ? 2 : 1;
    const w = { ...base, level: lv };
    if (lv === 2) {
      w.cooldown = base.cooldown * 0.8;
      if (base.id === 'rifle' || base.id === 'machine') w.damage = base.damage + 1;
      else if (base.id === 'spread') w.shots = base.shots + 2;
      else if (base.id === 'laser') { w.damage = base.damage + 1; w.pierce = base.pierce + 1; }
      else if (base.id === 'fire') { w.damage = base.damage + 2; w.radius = base.radius + 2; }
    }
    return w;
  }

  _playerShoot(p, aim) {
    if (this.pbullets.length >= 170) return;
    const w = this._weaponStats(p);
    const muzzle = getMuzzle(p.body, aim);
    const baseAngle = Math.atan2(aim.ay, aim.ax);
    const count = w.shots;
    const step = count > 1 ? (w.spread * 2) / (count - 1) : 0;
    for (let i = 0; i < count; i++) {
      let angle = baseAngle + (count > 1 ? (i - (count - 1) / 2) * step : 0);
      if (w.id === 'machine') angle += (((this.nextBulletId % 3) - 1) * w.spread);
      const id = this.nextBulletId++;
      this.pbullets.push({
        id, ownerSlot: p.slot,
        x: muzzle.x, y: muzzle.y,
        vx: Math.cos(angle) * w.speed, vy: Math.sin(angle) * w.speed,
        damage: w.damage, radius: w.radius, pierce: w.pierce, life: w.life,
        weapon: w.id, level: w.level, age: 0, phase: (id * 0.73) % 6.283,
        hit: null, hitBoss: false, remove: false,
      });
    }
    p.fireCooldown = w.cooldown;
    this.events.push({
      e: 'shoot', x: round2(muzzle.x), y: round2(muzzle.y), w: w.id, level: w.level,
      slot: p.slot, ax: round2(aim.ax), ay: round2(aim.ay),
    });
  }

  _trySpecial(p) {
    if (!p.alive || p.specialCharges <= 0 || p.specialCooldown > 0) return;
    p.specialCharges--;
    p.specialCooldown = SPECIAL_COOLDOWN;
    const cx = p.body.x + 6;
    const cy = p.body.y + p.body.h / 2;
    this.events.push({ e: 'bomb', x: Math.round(cx), y: Math.round(cy), slot: p.slot });
    this.ebullets.length = 0; // clear every enemy bullet on screen

    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x + e.w / 2 - cx;
      const dy = e.y + e.h / 2 - cy;
      const reach = SPECIAL_RADIUS + Math.max(e.w, e.h) / 2;
      if (dx * dx + dy * dy <= reach * reach) this._damageEnemy(e, SPECIAL_DAMAGE);
    }
    if (this.boss && this.boss.state === 'fight') {
      const bx = clamp(cx, this.boss.x, this.boss.x + this.boss.w);
      const by = clamp(cy, this.boss.y, this.boss.y + this.boss.h);
      if (Math.hypot(bx - cx, by - cy) <= SPECIAL_RADIUS + 70) {
        this._damageBoss(SPECIAL_DAMAGE * 2, bx, by);
      }
    }
  }

  killPlayer(p, cause) {
    if (!p.alive || this.state !== 'playing') return;
    if (p.invuln > 0 && cause !== 'fall') return;
    if (cause !== 'fall' && cause !== 'test' && p.armor > 1) {
      p.armor -= 1;
      p.invuln = Math.max(1.2, this.diffCfg.invulnTime * 0.6);
      this.events.push({
        e: 'hurt', x: round2(p.body.x + 6), y: round2(p.body.y + p.body.h / 2),
        slot: p.slot, armor: p.armor,
      });
      return;
    }
    p.alive = false;
    p.body.vx = 0;
    p.body.vy = 0;
    p.inputQueue = [];
    p.lastInput = { ...NEUTRAL };
    p.lastInputAt = -1;
    p.weapon = 'rifle';
    p.weaponLevel = 1;
    p.fireCooldown = 0;
    p.respawnAt = this.stageTime + RESPAWN_DELAY;
    p.aim = { ax: 1, ay: 0, facing: p.body.facing || 1 };
    this.lives = Math.max(0, this.lives - 1);
    this.events.push({
      e: 'death', x: round2(p.body.x + 6), y: round2(p.body.y + p.body.h / 2),
      slot: p.slot, cause,
    });
    if (this.lives === 0 && !this.connectedPlayers().some((q) => q.alive)) {
      this.gameOver();
    }
  }

  _respawnPlayer(p) {
    const x = this.cameraX + 74 + (p.slot - 1) * 22;
    const top = findSupport(this.stage, x + 6, null, 40) ?? 224;
    p.body = makeBody(x, top, 1);
    p.alive = true;
    p.invuln = this.diffCfg.invulnTime;
    p.armor = this.diffCfg.playerArmor;
    p.respawnAt = 0;
    p.ack = 0;
    p.inputQueue = [];
    p.lastInput = { ...NEUTRAL };
    p.lastInputAt = -1;
    p.weapon = 'rifle';
    p.weaponLevel = 1;
    p.fireCooldown = 0;
    p.specialCharges = this.diffCfg.startBombs;
    p.specialCooldown = 0;
    p.aim = { ax: 1, ay: 0, facing: 1 };
    this.events.push({ e: 'respawn', x: round2(x + 6), y: round2(top - 12), slot: p.slot });
  }

  _damageEnemy(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg;
    e.hitFlash = 0.09;
    if (e.hp <= 0) {
      e.dead = true;
      const cx = Math.round(e.x + e.w / 2);
      const cy = Math.round(e.y + e.h / 2);
      this.addScore(e.score);
      this.events.push({ e: 'kill', x: cx, y: cy, type: e.type, score: e.score });
      if (e.type === 'pod' && e.weaponKey) this._spawnPickup(e.weaponKey, cx, cy);
    }
  }

  _damageBoss(dmg, x, y) {
    const boss = this.boss;
    if (!boss || boss.state !== 'fight') return;
    boss.hp = Math.max(0, boss.hp - dmg);
    boss.hitFlash = 0.08;
    this.events.push({ e: 'bossHit', x: Math.round(x ?? boss.x), y: Math.round(y ?? boss.y) });
    if (boss.hp > 0) return;

    boss.state = 'dying';
    this.phase = 'dying';
    this.clearTimer = 1.8;
    this.deathFxTimer = 0;
    this.ebullets = [];
    this.pbullets = [];
    this.pending = [];
    const bonus = 8000 + this.stageIndex * 1500;
    this.addScore(bonus);
    this.events.push({
      e: 'bossDown', x: Math.round(boss.x + boss.w / 2), y: Math.round(boss.y + boss.h / 2),
      bonus, type: boss.type,
    });
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.dead = true;
      this.events.push({ e: 'kill', x: Math.round(e.x + e.w / 2), y: Math.round(e.y + e.h / 2), type: e.type, score: 0 });
    }
    this.enemies = [];
    this._snapshotNow = true;
  }

  // ------------------------------------------------------------------
  // Bullets and pickups
  // ------------------------------------------------------------------

  _updateBoss(dt) {
    if (this.boss && this.boss.state === 'fight') updateBoss(this, this.boss, dt);
  }

  _updatePlayerBullets(dt) {
    const cam = this.cameraX;
    const list = this.pbullets;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.remove) continue;
      b.age += dt;
      b.life -= dt;
      if (b.weapon === 'fire') {
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const nx = -b.vy / sp;
        const ny = b.vx / sp;
        const wob = Math.cos(b.age * 22 + b.phase) * 95 * dt;
        b.x += b.vx * dt + nx * wob;
        b.y += b.vy * dt + ny * wob;
      } else {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      if (b.life <= 0 || b.x < cam - 30 || b.x > cam + VIEW_W + 90 || b.y < -30 || b.y > VIEW_H + 44) {
        b.remove = true;
        continue;
      }

      // Enemies
      for (let j = 0; j < this.enemies.length; j++) {
        const e = this.enemies[j];
        if (e.dead) continue;
        if (b.hit && b.hit.has(e.id)) continue;
        if (circleRect(b.x, b.y, b.radius, e.x + 2, e.y + 2, e.w - 4, e.h - 4)) {
          if (b.pierce > 0) {
            if (!b.hit) b.hit = new Set();
            b.hit.add(e.id);
          }
          this._damageEnemy(e, b.damage);
          this.events.push({ e: 'ehit', x: Math.round(b.x), y: Math.round(b.y), type: e.type });
          b.pierce--;
          if (b.pierce < 0) { b.remove = true; break; }
        }
      }
      if (b.remove) continue;

      // Boss
      const boss = this.boss;
      if (boss && boss.state === 'fight' && !b.hitBoss) {
        if (circleRect(b.x, b.y, b.radius, boss.x + 6, boss.y + 4, boss.w - 12, boss.h - 8)) {
          b.hitBoss = true;
          this._damageBoss(b.damage, b.x, b.y);
          b.pierce--;
          if (b.pierce < 0) b.remove = true;
          if (this.phase !== 'playing') return;
        }
      }
    }
    this.pbullets = list.filter((b) => !b.remove);
  }

  _updateEnemyBullets(dt) {
    const cam = this.cameraX;
    const list = this.ebullets;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.remove) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < cam - 40 || b.x > cam + VIEW_W + 60 || b.y < -32 || b.y > VIEW_H + 30) {
        b.remove = true;
        continue;
      }
      for (const p of this.connectedPlayers()) {
        if (!p.alive || p.invuln > 0) continue;
        if (circleRect(b.x, b.y, b.radius + 0.6, p.body.x + 1, p.body.y + 1, PHYS.W - 2, p.body.h - 2)) {
          b.remove = true;
          this.killPlayer(p, 'bullet');
          if (this.state !== 'playing') break;
        }
      }
      if (this.state !== 'playing') break;
    }
    this.ebullets = list.filter((b) => !b.remove);
  }

  _spawnPickup(key, x, y) {
    const info = PICKUP_INFO[key];
    if (!info) return;
    if (this.pickups.length >= 8) this.pickups.shift();
    const id = this.nextPickupId++;
    const vx = ((id % 3) - 1) * 22;
    this.pickups.push({
      id, key, x: x - 9, y: y - 9, w: 18, h: 18, vx, vy: -140, age: 0, onGround: false, remove: false,
    });
    this.events.push({ e: 'podDrop', x: Math.round(x), y: Math.round(y), key });
  }

  _collectPickup(p, pk) {
    const info = PICKUP_INFO[pk.key];
    if (!info) return;
    if (info.kind === 'upgrade') {
      p.weaponLevel = 2;
      p.specialCharges = Math.min(2, p.specialCharges + 1);
      this.addScore(500);
    } else {
      if (p.weapon === info.weapon) p.weaponLevel = 2;
      else { p.weapon = info.weapon; p.weaponLevel = 1; }
      p.fireCooldown = 0;
      this.addScore(300);
    }
    this.events.push({
      e: 'pickup', key: pk.key, slot: p.slot, label: info.label,
      x: Math.round(pk.x + 9), y: Math.round(pk.y + 9),
    });
  }

  _updatePickups(dt) {
    const stage = this.stage;
    const plats = stage.platforms;
    for (const pk of this.pickups) {
      if (pk.remove) continue;
      pk.age += dt;
      if (pk.age > 32) { pk.remove = true; continue; }

      pk.x += pk.vx * dt;
      pk.vy = Math.min(pk.vy + 720 * dt, 420);
      const prevBottom = pk.y + pk.h;
      pk.y += pk.vy * dt;
      if (pk.vy >= 0) {
        let best = null;
        for (let i = 0; i < plats.length; i++) {
          const p = plats[i];
          if (pk.x + pk.w <= p.x + 1 || pk.x >= p.x + p.w - 1) continue;
          if (prevBottom > p.y + 0.9) continue;
          if (pk.y + pk.h < p.y) continue;
          if (best === null || p.y < best) best = p.y;
        }
        if (best !== null) {
          pk.y = best - pk.h;
          pk.vy = 0;
          pk.vx = 0;
          pk.onGround = true;
        } else {
          pk.onGround = false;
        }
      }
      if (pk.y > stage.deathY + 20) { pk.remove = true; continue; }
      if (pk.age < 0.25) continue;

      for (const p of this.connectedPlayers()) {
        if (!p.alive) continue;
        if (rectsOverlap(p.body.x - 2, p.body.y - 2, PHYS.W + 4, p.body.h + 4, pk.x, pk.y, pk.w, pk.h)) {
          this._collectPickup(p, pk);
          pk.remove = true;
          break;
        }
      }
    }
    this.pickups = this.pickups.filter((k) => !k.remove);
  }

  // ------------------------------------------------------------------
  // Hazards, contact damage and bookkeeping
  // ------------------------------------------------------------------

  _updateHazardsAndContacts() {
    const stage = this.stage;
    const t = this.stageTime;

    // Environmental hazards.
    for (const h of stage.hazards) {
      if (!isHazardActive(h, t)) continue;
      for (const p of this.connectedPlayers()) {
        if (!p.alive || p.invuln > 0) continue;
        if (rectsOverlap(p.body.x + 1, p.body.y + 1, PHYS.W - 2, p.body.h - 2, h.x, h.y, h.w, h.h)) {
          this.killPlayer(p, 'hazard');
          if (this.state !== 'playing') return;
        }
      }
    }

    // Enemy contact.
    for (const p of this.connectedPlayers()) {
      if (!p.alive || p.invuln > 0) continue;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        if (rectsOverlap(p.body.x + 2, p.body.y + 2, PHYS.W - 4, p.body.h - 4, e.x + 3, e.y + 3, e.w - 6, e.h - 5)) {
          this.killPlayer(p, 'enemy');
          if (this.state !== 'playing') return;
          break;
        }
      }
    }

    // Touching the boss is lethal while it is alive.
    const boss = this.boss;
    if (boss && boss.state === 'fight') {
      for (const p of this.connectedPlayers()) {
        if (!p.alive || p.invuln > 0) continue;
        if (rectsOverlap(p.body.x + 2, p.body.y + 2, PHYS.W - 4, p.body.h - 4, boss.x + 8, boss.y + 8, boss.w - 16, boss.h - 16)) {
          this.killPlayer(p, 'boss');
          if (this.state !== 'playing') return;
        }
      }
    }
  }

  _cleanupEntities() {
    sweepEnemies(this);
  }

  _checkGameOver() {
    if (this.state !== 'playing') return;
    if (this.lives <= 0 && !this.connectedPlayers().some((p) => p.alive)) this.gameOver();
  }

  // ------------------------------------------------------------------
  // Boss death sequence, stage clear and victory
  // ------------------------------------------------------------------

  updateDying(dt) {
    this.clearTimer -= dt;
    const boss = this.boss;
    if (boss) {
      boss.age += dt;
      this.deathFxTimer -= dt;
      if (this.deathFxTimer <= 0) {
        this.deathFxTimer = 0.17;
        const ex = boss.x + 10 + Math.random() * (boss.w - 20);
        const ey = boss.y + 10 + Math.random() * (boss.h - 20);
        this.events.push({
          e: 'explode', x: Math.round(ex), y: Math.round(ey),
          size: Math.random() < 0.35 ? 'big' : 'small', boss: 1,
        });
      }
    }
    if (this.clearTimer <= 0) this._stageCleared();
  }

  _stageCleared() {
    this.phase = 'stageclear';
    this.clearTimer = BOSS_CLEAR_DELAY;
    this.pbullets = [];
    this.ebullets = [];
    const bonus = 5000 + this.stageIndex * 1000;
    this.addScore(bonus);
    this.events.push({ e: 'stageClear', stageIndex: this.stageIndex, bonus, score: this.score });
    this._snapshotNow = true;
  }

  updateStageClear(dt) {
    this.clearTimer -= dt;
    if (this.clearTimer > 0) return;
    if (this.stageIndex + 1 < STAGE_COUNT) {
      this.loadStage(this.stageIndex + 1);
    } else {
      this.victory();
    }
  }
}
