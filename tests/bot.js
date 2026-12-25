// Scripted bot used by simulation tests to play GameRoom through real inputs.
// It is an autopilot for testing only: it predicts jumps with the shared
// deterministic physics, runs right while shooting, and fights bosses from a
// safe distance with straight or diagonal-up fire.

import { DT, PHYS, VIEW_W, WEAPONS } from '../shared/constants.js';
import { findSupport } from '../shared/stages.js';
import { applyPlayerInput, getAim, getMuzzle, circleRect } from '../shared/physics.js';

/** Mirrors GameRoom._weaponStats so the bot can predict its bullet pattern. */
function weaponStats(weapon, level) {
  const base = WEAPONS[weapon] || WEAPONS.rifle;
  const lv = level >= 2 ? 2 : 1;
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

const RUN_HORIZON = 55;   // ticks of pure running to look ahead
const JUMP_HORIZON = 95;  // ticks of a jump to look ahead (more than one full jump)

function cloneBody(b) {
  return {
    x: b.x, y: b.y, h: b.h, vx: b.vx, vy: b.vy,
    onGround: b.onGround, facing: 1, prone: false, dropTimer: b.dropTimer || 0,
  };
}

/** One simulated tick of "hold right" (optionally pressing jump) + camera scroll. */
function simTick(body, cam, stage, jump) {
  const world = {
    platforms: stage.platforms,
    minX: cam + 4,
    maxX: cam + VIEW_W - PHYS.W - 4,
    slippery: stage.slippery,
  };
  const input = jump
    ? { right: true, left: false, up: false, down: false, jump: true, jumpPressed: true }
    : { right: true, left: false, up: false, down: false, jump: false, jumpPressed: false };
  applyPlayerInput(body, input, DT, world);
  // Mirror GameRoom._updateCamera for a single active player.
  if (body.x > cam + VIEW_W * 0.58) {
    const desired = Math.min(stage.arenaX, body.x - VIEW_W * 0.58);
    const prev = cam;
    cam = Math.min(desired, cam + 94 * DT);
    if (cam > prev && body.x < cam + 6) body.x = cam + 6;
  }
  if (body.x < cam + 4) body.x = cam + 4;
  if (body.x > cam + VIEW_W - PHYS.W - 4) body.x = cam + VIEW_W - PHYS.W - 4;
  return cam;
}

export class Bot {
  /**
   * @param {object} room  GameRoom under test
   * @param {object} player player object from room.players
   * @param {object} [opts] assist=true keeps the bot invulnerable (lifecycle tests),
   *                        assist=false plays with real damage (difficulty probes)
   */
  constructor(room, player, opts = {}) {
    this.room = room;
    this.player = player;
    this.assist = opts.assist !== false;
    this.standoff = opts.standoff ?? 74;
    this.bombs = opts.bombs !== false;
    this.seq = 0;
    this.diag = false;
    this.stats = { jumps: 0 };
  }

  nextInput() {
    const { room, player: p } = this;
    if (this.assist && p.alive) p.invuln = Math.max(p.invuln, 0.5);
    const inp = {
      seq: ++this.seq,
      l: false, r: false, u: false, d: false, j: false, jp: false, s: false, sp: false,
    };
    if (p.alive && room.state === 'playing' && room.phase === 'playing') {
      const b = p.body;
      const boss = room.boss;
      if (boss && boss.state === 'fight') { this.diag = false; this._boss(inp, boss, p); }
      else { this.diag = false; this._traverse(inp, b, room.stage); }
    }
    room.queueInput(p, inp);
    return inp;
  }

  // ---------------------------------------------------------------- traversal
  _simRun(b, stage, cam0, ticks) {
    const body = cloneBody(b);
    let cam = cam0;
    let still = 0;
    let prevX = body.x;
    for (let t = 0; t < ticks; t++) {
      cam = simTick(body, cam, stage, false);
      if (body.y > stage.deathY) return { dead: true, blocked: false, blockedAt: -1, x: body.x, cam, body };
      if (!body.onGround) { still = 0; prevX = body.x; continue; }
      if (Math.abs(body.x - prevX) < 0.05) still++; else still = 0;
      prevX = body.x;
      if (still >= 7) return { dead: false, blocked: true, blockedAt: t - 6, x: body.x, cam, body };
    }
    return { dead: false, blocked: false, blockedAt: -1, x: body.x, cam, body };
  }

  _simJump(b, stage, cam0, afterRun = 0) {
    const body = cloneBody(b);
    let cam = cam0;
    for (let t = 0; t < afterRun; t++) {
      cam = simTick(body, cam, stage, false);
      if (body.y > stage.deathY) return { landed: false, dead: true };
      if (!body.onGround && t > 0) return { landed: false, dead: false }; // walked off an edge: not a clean jump setup
    }
    if (!body.onGround) return { landed: false, dead: false };
    for (let t = 0; t < JUMP_HORIZON; t++) {
      cam = simTick(body, cam, stage, t === 0);
      if (body.y > stage.deathY) return { landed: false, dead: true };
      if (body.onGround && t > 1) return { landed: true, dead: false };
    }
    return { landed: false, dead: false };
  }

  _traverse(inp, b, stage) {
    inp.r = true;
    inp.s = true;
    const room = this.room;
    const p = this.player;
    const cam = room.cameraX;

    // Collect dropped weapons: walk to a pickup resting on our own footing
    // when the path to it is solid ground.
    if (b.onGround) {
      const feet = b.y + b.h;
      for (const k of room.pickups) {
        if (!k.onGround || k.age < 0.3) continue;
        if (Math.abs((k.y + k.h) - feet) > 8) continue;
        const dx = (k.x + 9) - (b.x + 6);
        if (dx < -160 || dx > 190) continue;
        let solid = true;
        const from = Math.min(b.x, k.x + 2);
        const to = Math.max(b.x + PHYS.W, k.x + k.w - 2);
        for (let x = from; x <= to; x += 8) {
          if (findSupport(stage, x, null, feet - 2) === null) { solid = false; break; }
        }
        if (!solid) continue;
        inp.s = true;
        if (dx > 4) inp.r = true;
        else if (dx < -4) { inp.r = false; inp.l = true; }
        else { inp.r = false; }
        this.stats.pickupChases = (this.stats.pickupChases || 0) + 1;
        return;
      }
    }

    // Incoming weapon pods: stand on safe ground, aim straight up, and fire
    // only when the predicted shot will actually meet the pod so it drops a
    // pickup. (Fire Ball wobbles and is skipped.)
    let pod = null;
    if (p.weapon !== 'fire') {
      for (const e of room.enemies) {
        if (e.dead || e.type !== 'pod') continue;
        if (e.x + e.w < b.x - 2) continue; // already passed behind us
        if (e.x > cam + VIEW_W + 24) continue;
        if (!pod || e.x < pod.x) pod = e;
      }
    }
    if (pod && b.onGround && findSupport(stage, b.x + PHYS.W + 24, null, b.y + b.h - 2) !== null) {
      inp.r = false;
      inp.u = true;
      inp.s = false;
      if (p.fireCooldown <= 0 && this._wouldHitPod(b, stage, pod)) {
        inp.s = true;
        this.stats.podShots = (this.stats.podShots || 0) + 1;
      }
      return;
    }

    if (b.onGround) {
      const feet = b.y + b.h;

      // Gap right at our feet: jump immediately (always better than walking in).
      const ahead = findSupport(stage, b.x + PHYS.W + 6, null, feet - 2);
      let jump = ahead === null;
      if (!jump) {
        // A wall or solid block is coming up: jump at the latest safe moment.
        const run = this._simRun(b, stage, cam, RUN_HORIZON);
        if (run.blocked) {
          let wait = -1;
          const maxWait = Math.max(0, run.blockedAt);
          for (let m = 0; m <= maxWait; m++) {
            if (this._simJump(b, stage, cam, m).landed) { wait = m; break; }
          }
          if (wait === 0) jump = true;
          // wait > 0: keep running; next tick the safe moment gets closer.
          // wait < 0: no clean jump exists from here; keep running and re-evaluate.
        }
      }
      if (jump) {
        inp.j = true;
        inp.jp = true;
        this.stats.jumps++;
      }
    }
  }

  /** True if a straight-up burst fired from this standing position hits `pod`. */
  _wouldHitPod(b, stage, pod) {
    const room = this.room;
    const p = this.player;
    const w = weaponStats(p.weapon, p.weaponLevel);
    const cam = room.cameraX;
    const body = cloneBody(b);
    body.facing = b.facing;
    applyPlayerInput(body, { right: false, left: false, up: true, down: false, jump: false, jumpPressed: false }, DT, {
      platforms: stage.platforms, minX: cam + 4, maxX: cam + VIEW_W - PHYS.W - 4, slippery: stage.slippery,
    });
    const aim = getAim(body, { left: false, right: false, up: true, down: false });
    const muzzle = getMuzzle(body, aim);
    const baseAngle = Math.atan2(aim.ay, aim.ax);
    const count = w.shots;
    const step = count > 1 ? (w.spread * 2) / (count - 1) : 0;
    const bullets = [];
    for (let i = 0; i < count; i++) {
      let angle = baseAngle + (count > 1 ? (i - (count - 1) / 2) * step : 0);
      if (w.id === 'machine') angle += (((room.nextBulletId % 3) - 1) * w.spread);
      bullets.push({ x: muzzle.x, y: muzzle.y, vx: Math.cos(angle) * w.speed, vy: Math.sin(angle) * w.speed, r: w.radius });
    }
    const stepDt = 1 / 120;
    // Leave a margin at the end of the bullet's lifetime (the server removes
    // bullets whose life runs out before moving them).
    for (let t = 0; t <= w.life - DT; t += stepDt) {
      for (const bl of bullets) {
        const bx = bl.x + bl.vx * t;
        const by = bl.y + bl.vy * t;
        const px = pod.x - 35 * t;
        const py = pod.baseY + Math.sin((pod.age + t) * 2.2 + pod.phase) * 16;
        if (circleRect(bx, by, bl.r, px + 2, py + 2, pod.w - 4, pod.h - 4)) return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------- combat
  _boss(inp, boss, p) {
    const b = p.body;
    inp.s = true;
    const px = b.x;
    const muzzleY = b.y + 11; // standing straight-shot height
    const straight = muzzleY >= boss.y + 6 && muzzleY <= boss.y + boss.h - 8;
    if (straight) {
      this.diag = false;
      const targetX = boss.x - this.standoff;
      if (px < targetX - 2) inp.r = true;
      else if (px > targetX + 12 || px > boss.x - 36) inp.l = true;
      else if (b.facing < 0) inp.r = true; // turn around to face the boss
    } else {
      this.diag = true;
      inp.u = true;
      const targetX = boss.x - 52;
      if (px < targetX) inp.r = true;
      else if (px > targetX + 30 || px > boss.x - 14) inp.l = true;
      else inp.r = true; // keep facing right so the diagonal shot goes up-right
    }
    // Smart bomb when close enough to reach the boss, as an emergency nuke.
    if (this.bombs && p.specialCharges > 0 && p.specialCooldown <= 0) {
      const cx = px + 6;
      const cy = b.y + b.h / 2;
      const nx = Math.max(boss.x, Math.min(boss.x + boss.w, cx));
      const ny = Math.max(boss.y, Math.min(boss.y + boss.h, cy));
      if (Math.hypot(nx - cx, ny - cy) <= 160) inp.sp = true;
    }
  }
}

/**
 * Advance the room with the given bots until it ends, a predicate fires, or
 * maxTicks is reached. Returns the number of ticks simulated.
 */
export function runBots(room, bots, opts = {}) {
  const maxTicks = opts.maxTicks ?? 200000;
  const stopWhen = opts.stopWhen || (() => false);
  let ticks = 0;
  for (; ticks < maxTicks; ticks++) {
    if (room.state === 'gameover' || room.state === 'victory') break;
    if (stopWhen(ticks, room)) break;
    for (const bot of bots) bot.nextInput();
    room.tick(DT);
    if (opts.onTick) opts.onTick(ticks, room);
  }
  return ticks;
}
