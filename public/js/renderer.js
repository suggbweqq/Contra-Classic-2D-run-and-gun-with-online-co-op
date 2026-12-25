// Canvas 2D renderer: parallax pixel-art world, entities, FX, HUD and banners.
// Logical resolution 480x270 (16:9), nearest-neighbour scaling, no smoothing.

import {
  VIEW_W, VIEW_H, PHYS, WEAPONS, WEAPON_KEYS, WEAPON_INDEX, PICKUP_INFO, ENEMY_TYPE_KEYS,
  ENEMY_BULLET_STYLES, STAGE_NAMES, CHARACTERS, SPECIAL_MAX_CHARGES,
} from '../shared/constants.js';
import { getStage } from '../shared/stages.js';
import { makeCanvas, drawPixelText, textWidth, buildPlayerSprites, buildEnemySprites, makeFlashCanvas, rect } from './art-sprites.js';
import { getBackgrounds, drawBackgroundFx, drawTitleScene } from './art-backgrounds.js';
import { createTerrainCache, drawTerrain, drawGaps, drawHazards, drawPickup } from './art-world.js';
import { drawBoss } from './art-bosses.js';

const ENEMY_INFO_KEYS = ENEMY_TYPE_KEYS;
const MAX_PARTICLES = 220;
const MAX_FLOATERS = 24;

function pad(n, len, ch = '0') {
  let s = String(Math.max(0, Math.floor(n)));
  while (s.length < len) s = ch + s;
  return s;
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function rnd(a, b) { return a + Math.random() * (b - a); }

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.ctx.imageSmoothingEnabled = false;

    this.terrain = createTerrainCache();
    this.flashCache = new WeakMap();
    this.playerSprites = {
      bill: buildPlayerSprites(CHARACTERS.p1.colors),
      lance: buildPlayerSprites(CHARACTERS.p2.colors),
    };
    this.enemySprites = buildEnemySprites();
    this.titleBg = null;

    this.stageIndex = -1;
    this.stage = null;
    this.particles = [];
    this.floaters = [];
    this.rings = [];
    this.shake = 0;
    this.shakeEnabled = true;
    this.flash = { a: 0, color: '#ffffff' };
    this.banner = null;
    this.bossBar = null;
    this.fps = 60;
    this.showFps = false;
    this.paused = false;
    this.clearBonus = 0;
    this.clearStageShown = -1;
    this.fireworkTimer = 0;
    this.fxTime = 0;
  }

  flashOf(img) {
    let f = this.flashCache.get(img);
    if (!f) { f = makeFlashCanvas(img); this.flashCache.set(img, f); }
    return f;
  }

  // ------------------------------------------------------------- lifecycle
  setStage(index, { banner = true } = {}) {
    const idx = Math.max(0, Math.min(7, index | 0));
    if (this.stageIndex !== idx || !this.stage) {
      this.stageIndex = idx;
      this.stage = getStage(idx);
      this.terrain.reset();
    }
    this.particles.length = 0;
    this.floaters.length = 0;
    this.rings.length = 0;
    this.shake = 0;
    this.flash.a = 0;
    this.bossBar = null;
    this.fireworkTimer = 0;
    if (banner) {
      const meta = STAGE_NAMES[idx];
      this.banner = { kind: 'intro', t0: this.nowSec(), dur: 2.35, code: meta.code, title: meta.label };
    }
  }

  showBossWarning(name) {
    this.banner = { kind: 'boss', t0: this.nowSec(), dur: 2.6, title: name || 'BOSS' };
  }

  nowSec() { return performance.now() / 1000; }

  resetEffects() {
    this.particles.length = 0;
    this.floaters.length = 0;
    this.rings.length = 0;
    this.shake = 0;
    this.flash.a = 0;
    this.banner = null;
  }

  addShake(amount) {
    if (!this.shakeEnabled) return;
    this.shake = Math.min(11, Math.max(this.shake, amount));
  }

  addFlash(alpha, color = '#ffffff') {
    if (alpha >= this.flash.a) this.flash = { a: Math.min(0.9, alpha), color };
  }

  addParticle(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push(p);
  }

  addFloater(x, y, text, color = '#ffffff') {
    if (this.floaters.length >= MAX_FLOATERS) this.floaters.shift();
    this.floaters.push({ x, y, text, color, life: 0.9, maxLife: 0.9, vy: -26 });
  }

  addRing(x, y, opts = {}) {
    this.rings.push({
      x, y, r: opts.r0 ?? 4, vr: opts.vr ?? 140, life: opts.life ?? 0.35, maxLife: opts.life ?? 0.35,
      color: opts.color || '#ffffff', width: opts.width ?? 2, fill: opts.fill || null,
    });
  }

  burst(x, y, count, colors, opts = {}) {
    for (let i = 0; i < count; i++) {
      const cone = opts.cone ?? Math.PI;
      const a = opts.angle !== undefined ? opts.angle + rnd(-cone, cone) : rnd(0, Math.PI * 2);
      const sp = rnd(opts.minSpeed ?? 30, opts.maxSpeed ?? 150);
      this.addParticle({
        x: x + rnd(-2, 2), y: y + rnd(-2, 2),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + (opts.up ?? 0),
        life: rnd(opts.minLife ?? 0.25, opts.maxLife ?? 0.65), maxLife: 0.65,
        size: rnd(opts.minSize ?? 1, opts.maxSize ?? 3), color: colors[(Math.random() * colors.length) | 0],
        gravity: opts.gravity ?? 260, drag: opts.drag ?? 0.98, shape: opts.shape || 'rect', world: true,
      });
    }
  }

  // ----------------------------------------------------- gameplay events -> FX
  handleEvent(ev, view) {
    if (!ev || !ev.e) return;
    const cam = view.camX || 0;
    switch (ev.e) {
      case 'shoot': {
        const w = WEAPONS[ev.w] || WEAPONS.rifle;
        const wx = ev.x;
        for (let i = 0; i < 3; i++) {
          this.addParticle({
            x: wx, y: ev.y, vx: ev.ax * rnd(30, 90) + rnd(-20, 20), vy: ev.ay * rnd(30, 90) + rnd(-20, 20),
            life: 0.07, maxLife: 0.07, size: w.id === 'fire' ? 4 : 2, color: w.color, gravity: 0, drag: 0.9, world: true,
          });
        }
        break;
      }
      case 'ehit': {
        this.burst(ev.x, ev.y, 3, ['#ffe36a', '#ffffff', '#ffb347'], { minSpeed: 20, maxSpeed: 70, minLife: 0.08, maxLife: 0.18, minSize: 1, maxSize: 2, gravity: 60 });
        break;
      }
      case 'bossHit': {
        this.burst(ev.x, ev.y, 4, ['#ffffff', '#ffe36a', '#ff9a52'], { minSpeed: 25, maxSpeed: 90, minLife: 0.1, maxLife: 0.24, minSize: 1, maxSize: 2, gravity: 80 });
        break;
      }
      case 'kill': {
        const c = ev.type === 'alien' ? ['#b64bd0', '#d7ff4f', '#5b1f6e'] : ev.type === 'flyer' || ev.type === 'pod' ? ['#ff8b3a', '#ffd35c', '#9aa4b8'] : ['#ff8b3a', '#ffe36a', '#e33b2e', '#3a3f4c'];
        this.burst(ev.x, ev.y, ev.type === 'commando' || ev.type === 'turret' ? 12 : 7, c, { minSpeed: 30, maxSpeed: 140, minSize: 1, maxSize: 3, gravity: 260 });
        this.addRing(ev.x, ev.y, { r0: 3, vr: 90, life: 0.22, color: '#ffd35c', width: 2 });
        if (ev.score > 0) this.addFloater(ev.x, ev.y - 8, '+' + ev.score, '#ffe36a');
        this.addShake(ev.type === 'turret' || ev.type === 'commando' ? 2.6 : 1.2);
        break;
      }
      case 'explode': {
        const big = ev.size === 'big';
        this.burst(ev.x, ev.y, big ? 14 : 8, ['#ffffff', '#ffe36a', '#ffb347', '#ff5a2e', '#6b7280'], { minSpeed: 25, maxSpeed: big ? 185 : 125, minSize: big ? 2 : 1, maxSize: big ? 5 : 3, gravity: 180, maxLife: 0.6 });
        this.addRing(ev.x, ev.y, { r0: 4, vr: big ? 150 : 95, life: big ? 0.36 : 0.25, color: big ? '#ffd35c' : '#ffb347', width: big ? 3 : 2 });
        if (big) this.addFlash(0.12, '#ffcf7a');
        this.addShake(big ? 4.2 : 2.2);
        break;
      }
      case 'hurt': {
        this.addRing(ev.x, ev.y, { r0: 4, vr: 90, life: 0.28, color: '#7dff9a', width: 2 });
        this.burst(ev.x, ev.y, 8, ['#7dff9a', '#ffffff', '#ffe36a'], { minSpeed: 25, maxSpeed: 95, gravity: 100, minLife: 0.15, maxLife: 0.35, minSize: 1, maxSize: 2 });
        this.addFloater(ev.x, ev.y - 12, 'SHIELD!', '#7dff9a');
        this.addShake(2.2);
        break;
      }
      case 'death': {
        this.burst(ev.x, ev.y, 18, ['#ffffff', '#ff7a5c', '#ffe36a', '#e33b2e', '#2f7bff'], { minSpeed: 40, maxSpeed: 190, minSize: 1, maxSize: 3, gravity: 180, maxLife: 0.7 });
        this.addRing(ev.x, ev.y, { r0: 5, vr: 160, life: 0.4, color: '#ffffff', width: 2 });
        this.addFloater(ev.x, ev.y - 12, ev.cause === 'fall' ? 'FELL!' : 'DOWN!', ev.slot === 2 ? '#79b6ff' : '#ff7a5c');
        this.addShake(4);
        break;
      }
      case 'respawn': {
        this.addRing(ev.x, ev.y, { r0: 2, vr: 70, life: 0.35, color: '#7df9ff', width: 2 });
        this.burst(ev.x, ev.y, 8, ['#7df9ff', '#ffffff'], { minSpeed: 20, maxSpeed: 70, gravity: -40, minLife: 0.2, maxLife: 0.45, minSize: 1, maxSize: 2 });
        break;
      }
      case 'pickup':
      case 'podDrop': {
        const info = PICKUP_INFO[ev.key] || PICKUP_INFO.R;
        this.burst(ev.x, ev.y, 10, [info.color, '#ffffff', '#ffe36a'], { minSpeed: 20, maxSpeed: 100, gravity: 40, minLife: 0.25, maxLife: 0.55, minSize: 1, maxSize: 3 });
        this.addRing(ev.x, ev.y, { r0: 4, vr: 110, life: 0.3, color: info.color, width: 2 });
        if (ev.e === 'pickup') this.addFloater(ev.x, ev.y - 12, info.label, info.color);
        break;
      }
      case 'bomb': {
        this.addFlash(0.72, '#ffffff');
        this.addRing(ev.x, ev.y, { r0: 10, vr: 420, life: 0.5, color: '#9ff6ff', width: 4 });
        this.addRing(ev.x, ev.y, { r0: 4, vr: 260, life: 0.42, color: '#ffe36a', width: 3 });
        this.burst(ev.x, ev.y, 26, ['#ffffff', '#9ff6ff', '#ffe36a', '#7df9ff'], { minSpeed: 60, maxSpeed: 280, gravity: 0, maxLife: 0.55, minSize: 1, maxSize: 3 });
        this.addFloater(ev.x, ev.y - 16, 'SMART BOMB!', '#9ff6ff');
        this.addShake(9);
        break;
      }
      case 'bossSpawn': {
        this.addRing(ev.x, ev.y, { r0: 8, vr: 180, life: 0.6, color: '#ffcf5a', width: 3 });
        break;
      }
      case 'bossDown': {
        this.addFlash(0.5, '#fff2c8');
        this.addShake(10);
        this.addFloater(ev.x, ev.y - 30, 'TARGET DESTROYED', '#ffe36a');
        this.burst(ev.x, ev.y, 30, ['#ffffff', '#ffe36a', '#ff9a2e', '#ff4f3a'], { minSpeed: 40, maxSpeed: 250, minSize: 2, maxSize: 5, gravity: 100, maxLife: 0.9 });
        this.addRing(ev.x, ev.y, { r0: 10, vr: 320, life: 0.7, color: '#ffffff', width: 4 });
        break;
      }
      case 'bossEnraged': {
        this.addFlash(0.28, '#ff3030');
        this.addShake(6);
        this.addFloater(view.camX + VIEW_W - 120, 86, 'ENRAGED!', '#ff5a4a');
        break;
      }
      case 'stageClear': {
        this.clearBonus = ev.bonus || 0;
        this.addFlash(0.3, '#ffffff');
        this.addFloater(view.camX + VIEW_W / 2, 120, '+' + (ev.bonus || 0), '#ffe36a');
        break;
      }
      case 'extraLife': {
        this.addFloater(view.camX + VIEW_W / 2, 96, '1UP!', '#7dff9a');
        this.addFlash(0.18, '#7dff9a');
        break;
      }
      case 'reconnected': {
        this.addFloater(view.camX + VIEW_W / 2, 110, 'P' + ev.slot + ' RECONNECTED', ev.slot === 2 ? '#79b6ff' : '#ff7a5c');
        break;
      }
      case 'playerDisconnected':
      case 'playerLeft': {
        this.addFloater(view.camX + VIEW_W / 2, 120, ev.e === 'playerLeft' ? 'P' + ev.slot + ' LEFT THE FIGHT' : 'P' + ev.slot + ' SIGNAL LOST...', '#ffcf5a');
        break;
      }
      case 'iceRain': {
        this.addFlash(0.10, '#bfefff');
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------- particles
  update(dt, view) {
    this.fxTime += dt;
    const d = Math.min(dt, 0.05);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= d;
      if (p.life <= 0) {
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }
      p.x += p.vx * d; p.y += p.vy * d;
      p.vy += (p.gravity || 0) * d;
      const drag = Math.pow(p.drag ?? 0.98, d * 60);
      p.vx *= drag; p.vy *= drag;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= d; f.y += f.vy * d; f.vy *= 0.96;
      if (f.life <= 0) {
        const last = this.floaters.length - 1;
        if (i !== last) this.floaters[i] = this.floaters[last];
        this.floaters.pop();
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= d; r.r += r.vr * d; r.vr *= Math.pow(0.96, d * 60);
      if (r.life <= 0) {
        const last = this.rings.length - 1;
        if (i !== last) this.rings[i] = this.rings[last];
        this.rings.pop();
      }
    }
    this.shake = Math.max(0, this.shake - d * 26);
    this.flash.a = Math.max(0, this.flash.a - d * 2.4);
    if (view && view.phase === 'stageclear') {
      this.fireworkTimer -= d;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 0.16;
        const x = view.camX + rnd(50, VIEW_W - 50);
        const y = rnd(46, 150);
        const cols = [['#ffe36a', '#ffffff'], ['#ff7a5c', '#ffe36a'], ['#7df9ff', '#ffffff'], ['#b64bd0', '#ff7af5']][(Math.random() * 4) | 0];
        this.burst(x, y, 16, cols, { minSpeed: 30, maxSpeed: 110, gravity: 60, minLife: 0.35, maxLife: 0.75, minSize: 1, maxSize: 2 });
        this.addRing(x, y, { r0: 2, vr: 90, life: 0.35, color: cols[0], width: 2 });
      }
    }
  }

  // ------------------------------------------------------------------ draw
  drawTitle(ctx, time) {
    drawTitleScene(ctx, time);
  }

  render(view) {
    const ctx = this.ctx;
    const fxTime = this.fxTime;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    const stageIndex = view.stageIndex ?? 0;
    const snap = view.snap;
    const camX = view.camX;
    const gameTime = view.gameTime ?? 0;

    // ---------------- background (unshaken) ----------------
    const bg = getBackgrounds(stageIndex);
    const farOff = (camX * 0.12) % VIEW_W;
    const nearOff = (camX * 0.3) % VIEW_W;
    ctx.drawImage(bg.far, -Math.round(farOff), 0);
    if (farOff > 0.5) ctx.drawImage(bg.far, VIEW_W - Math.round(farOff), 0);
    drawBackgroundFx(ctx, stageIndex, camX, fxTime, 'far');
    ctx.drawImage(bg.near, -Math.round(nearOff), 0);
    if (nearOff > 0.5) ctx.drawImage(bg.near, VIEW_W - Math.round(nearOff), 0);
    drawBackgroundFx(ctx, stageIndex, camX, fxTime, 'near');

    // ---------------- world (shaken) ----------------
    ctx.save();
    if (this.shake > 0.2) {
      ctx.translate(Math.round(rnd(-this.shake, this.shake)), Math.round(rnd(-this.shake, this.shake)));
    }
    const stage = this.stage || getStage(stageIndex);
    drawGaps(ctx, stage, camX, fxTime);
    drawTerrain(ctx, stage, camX, this.terrain);
    drawHazards(ctx, stage, camX, gameTime);

    if (snap) {
      // pickups behind entities
      for (let i = 0; i < (snap.pk?.length || 0); i++) drawPickup(ctx, snap.pk[i], fxTime, camX);

      // boss
      if (snap.boss) drawBoss(ctx, snap.boss, camX, snap.boss.age ?? fxTime);

      // enemies
      for (let i = 0; i < (snap.enemies?.length || 0); i++) this.drawEnemy(ctx, snap.enemies[i], camX, fxTime, gameTime, stage);

      // players
      for (let i = 0; i < (snap.players?.length || 0); i++) this.drawPlayer(ctx, snap.players[i], view, fxTime, gameTime);

      // bullets
      this.drawPlayerBullets(ctx, snap.pb || [], camX, fxTime);
      this.drawEnemyBullets(ctx, snap.eb || [], camX, fxTime);
    }

    // rings + particles + floaters in world space
    for (const r of this.rings) {
      const a = clamp(r.life / r.maxLife, 0, 1);
      ctx.globalAlpha = a * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width;
      ctx.beginPath(); ctx.arc(Math.round(r.x - camX), Math.round(r.y), Math.max(1, r.r), 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of this.particles) {
      const a = clamp(p.life / Math.max(0.001, p.maxLife), 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      const s = Math.max(1, Math.round(p.size * (0.5 + a * 0.5)));
      ctx.fillRect(Math.round(p.x - camX - s / 2), Math.round(p.y - s / 2), s, s);
    }
    ctx.globalAlpha = 1;
    for (const f of this.floaters) {
      const a = clamp(f.life / f.maxLife, 0, 1);
      ctx.globalAlpha = Math.min(1, a * 1.6);
      drawPixelText(ctx, f.text, Math.round(f.x - camX), Math.round(f.y), { color: f.color, align: 'center', shadow: true });
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // ---------------- full-screen flash ----------------
    if (this.flash.a > 0.01) {
      ctx.globalAlpha = this.flash.a;
      ctx.fillStyle = this.flash.color;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.globalAlpha = 1;
    }

    // ---------------- HUD & banners ----------------
    if (snap) {
      this.drawHud(ctx, view);
      this.drawBanners(ctx, view, fxTime);
      this.drawRespawnNotice(ctx, view);
    }
    if (this.paused) {
      ctx.fillStyle = 'rgba(4,6,14,0.35)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (this.showFps) {
      drawPixelText(ctx, Math.round(this.fps) + ' FPS', 4, VIEW_H - 9, { color: '#9ff6ff', shadow: true });
    }
  }

  // ------------------------------------------------------------- entity draw
  drawShadow(ctx, sx, groundY, w = 9) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(Math.round(sx), Math.round(groundY), w, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  drawPlayer(ctx, p, view, fxTime, gameTime) {
    if (!p) return;
    const camX = view.camX;
    const isLocal = view.localSlot === p.slot;
    const alive = isLocal && view.localAlive !== undefined ? view.localAlive : !!p.alive;
    const body = isLocal && view.localBody ? view.localBody : null;
    if (!alive) return;

    const bx = body ? body.x : p.x;
    const by = body ? body.y : p.y;
    const bh = body ? body.h : p.h;
    const bvx = body ? body.vx : p.vx;
    const onGround = body ? body.onGround : !!p.onGround;
    const prone = body ? body.prone : !!p.prone;
    const facing = (isLocal && view.localFacing) ? view.localFacing : p.facing;
    const aim = (isLocal && view.localAim) ? view.localAim : { ax: p.ax, ay: p.ay };
    const invuln = isLocal && view.localInvuln !== undefined ? view.localInvuln : p.invuln;

    const centerX = bx + PHYS.W / 2 - camX;
    const feet = by + bh;
    const pal = this.playerSprites[p.char === 'lance' ? 'lance' : 'bill'];
    const flip = facing < 0;

    // invulnerability flicker
    if (invuln > 0) {
      const phase = Math.floor(fxTime * 22 + p.slot * 2) % 4;
      if (phase === 0) { /* still draw */ } else if (phase === 2) return;
      ctx.globalAlpha = 0.72;
    }

    // marker arrow above the hero
    const accent = p.char === 'lance' ? '#5aa0ff' : '#ff5b4a';
    const bounce = Math.round(Math.sin(fxTime * 6 + p.slot) * 1.6);
    const topY = feet - (prone ? 18 : 30);
    drawPixelText(ctx, p.slot === 2 ? 'P2' : 'P1', Math.round(centerX), Math.round(topY - 12 + bounce), { color: accent, align: 'center', shadow: true });
    rect(ctx, Math.round(centerX) - 2, topY - 5 + bounce, 5, 2, accent);
    rect(ctx, Math.round(centerX) - 1, topY - 3 + bounce, 3, 1, accent);
    rect(ctx, Math.round(centerX), topY - 2 + bounce, 1, 1, accent);

    if (onGround) this.drawShadow(ctx, centerX, feet - 1, 8);

    if (prone) {
      const img = pal.prone;
      const drawY = Math.round(feet - 20);
      this.drawAnchored(ctx, img, Math.round(centerX), drawY, 18, flip);
    } else if (!onGround) {
      // Somersault jump: the tucked sprite is 20x20 and rotates through 4 frames.
      const frame = Math.floor((gameTime * 15 + p.slot * 1.3) % 4);
      const img = pal.jump[frame];
      this.drawAnchored(ctx, img, Math.round(centerX), Math.round(by + bh / 2 - 10), 10, flip);
      // small motion puffs while airborne and rising/falling fast
      if (Math.abs(p.vy || 0) > 60 && Math.random() < 0.15) {
        this.addParticle({ x: camX + centerX + rnd(-4, 4), y: feet, vx: rnd(-8, 8), vy: rnd(10, 40), life: 0.18, maxLife: 0.18, size: 1, color: 'rgba(255,255,255,0.5)', gravity: 0, world: true });
      }
    } else {
      const moving = Math.abs(bvx) > 10;
      const upAim = aim.ay < -0.3 && Math.abs(aim.ax) < 0.35;
      const diagAim = Math.abs(aim.ay) > 0.3 && Math.abs(aim.ax) > 0.3;
      let img;
      if (moving) {
        const set = upAim ? pal.runUp : diagAim ? pal.runDiag : pal.run;
        const f = Math.floor(gameTime * 13 + p.slot) % 4;
        img = set[f];
      } else {
        img = upAim ? pal.aimUp : diagAim ? pal.aimDiag : pal.idle;
      }
      this.drawAnchored(ctx, img, Math.round(centerX), Math.round(feet - 31), 16, flip);
    }
    ctx.globalAlpha = 1;
  }

  drawAnchored(ctx, img, cx, y, halfW, flip) {
    if (halfW === 10 && img.width !== 20) halfW = img.width / 2;
    if (flip) {
      ctx.save();
      ctx.translate(cx, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, -Math.round(halfW), Math.round(y));
      ctx.restore();
    } else {
      ctx.drawImage(img, Math.round(cx - halfW), Math.round(y));
    }
  }

  drawEnemy(ctx, e, camX, fxTime, gameTime, stage) {
    // [id,typeIdx,x,y,w,h,hp,maxHp,facing,aim,hitFlash,weaponKey]
    const id = e[0], typeIdx = e[1], wx = e[2], wy = e[3], w = e[4], h = e[5], hp = e[6], maxHp = e[7];
    const facing = e[8], aim = e[9], hitFlash = e[10], weaponKey = e[11];
    const type = ENEMY_TYPE_KEYS[typeIdx] || 'soldier';
    const sx = wx - camX;
    if (sx < -60 || sx > VIEW_W + 70) return;
    const cx = Math.round(sx + w / 2);
    const bottom = wy + h;
    const cy = Math.round(wy + h / 2);
    const es = this.enemySprites;
    let flip = facing < 0;

    let variant = null;
    if (stage) {
      if (stage.id === 'base1' || stage.id === 'base2') variant = 'base';
      else if (['snow', 'energy', 'alien', 'hangar'].includes(stage.id)) variant = stage.id;
    }

    let img = null;
    let drawCx = cx, drawTop = null, drawBottom = bottom;
    const phase = (fxTime * 0.85 + id * 0.37) % 2.6;

    if (type === 'soldier' || type === 'commando' || type === 'gunner') {
      const set = variant ? es.variants[variant] : es[type];
      const frames = set || es.soldier;
      let fr = frames.run0;
      if (type === 'gunner' || phase < 0.42) fr = frames.shoot;
      else {
        const cyc = Math.floor(fxTime * 8 + id) % 4;
        fr = cyc === 0 || cyc === 2 ? frames.run0 : cyc === 1 ? frames.run1 : frames.idle;
      }
      img = fr;
      drawCx = cx;
      drawBottom = bottom + 3;
    } else if (type === 'hopper') {
      const frames = es.hopper;
      img = frames[Math.floor(fxTime * 7 + id) % 2];
      drawBottom = bottom + 1;
    } else if (type === 'alien') {
      const frames = es.alien;
      img = frames[Math.floor(fxTime * 8 + id) % 2];
      drawBottom = bottom + 2;
      drawCx = cx;
    } else if (type === 'flyer') {
      flip = facing > 0;
      img = es.flyer[Math.floor(fxTime * 16 + id) % 2];
      drawCx = cx; drawBottom = cy + 11;
    } else if (type === 'pod') {
      flip = false;
      img = es.pod[Math.floor(fxTime * 8 + id) % 2];
      drawCx = cx; drawBottom = cy + 11;
    } else if (type === 'turret') {
      flip = false;
      let a = aim;
      let idx = Math.round((a / (Math.PI * 2)) * 16) % 16;
      if (idx < 0) idx += 16;
      img = es.turret[idx];
      drawCx = cx; drawBottom = bottom + 3;
    } else {
      // ceiling / mine placeholder orb
      ctx.fillStyle = 'rgba(255,90,70,0.25)';
      ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hitFlash ? '#ffffff' : '#ff5a4a';
      ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe36a';
      ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fill();
    }

    if (img) {
      const render = hitFlash ? this.flashOf(img) : img;
      const drawX = Math.round(drawCx - img.width / 2);
      const drawY = Math.round(drawBottom - img.height);
      if (flip) {
        ctx.save();
        ctx.translate(drawCx, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(render, -Math.round(img.width / 2), drawY);
        ctx.restore();
      } else {
        ctx.drawImage(render, drawX, drawY);
      }
    }

    // pod label
    if (type === 'pod' && weaponKey) {
      const info = PICKUP_INFO[weaponKey] || PICKUP_INFO.R;
      const bx = cx, by = Math.round(wy) - 9;
      rect(ctx, bx - 6, by - 1, 12, 9, 'rgba(8,12,20,0.85)');
      rect(ctx, bx - 6, by - 1, 12, 1, info.color);
      drawPixelText(ctx, weaponKey, bx, by, { color: info.color, align: 'center' });
    }

    // health bar for tougher enemies
    if (maxHp > 1 && hp < maxHp && type !== 'pod') {
      const bw = Math.min(22, Math.max(12, w));
      const bx = Math.round(cx - bw / 2);
      const by = Math.round(wy) - 5;
      rect(ctx, bx - 1, by - 1, bw + 2, 4, 'rgba(5,8,14,0.85)');
      rect(ctx, bx, by, Math.max(0, Math.round((bw * hp) / maxHp)), 2, '#ff5a4a');
    }
  }

  drawPlayerBullets(ctx, list, camX, fxTime) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      // [id,slot,x,y,vx,vy,radius,weaponIdx,level]
      const x = b[2] - camX, y = b[3];
      if (x < -24 || x > VIEW_W + 24) continue;
      const vx = b[4], vy = b[5], r = b[6], wi = b[7], level = b[8];
      const key = WEAPON_KEYS[wi] || 'rifle';
      const sp = Math.hypot(vx, vy) || 1;
      const nx = vx / sp, ny = vy / sp;
      const w = WEAPONS[key] || WEAPONS.rifle;

      if (key === 'laser') {
        const len = level >= 2 ? 22 : 18;
        const ang = Math.atan2(vy, vx);
        ctx.save();
        ctx.translate(x, y); ctx.rotate(ang);
        ctx.fillStyle = 'rgba(80,230,255,0.22)';
        ctx.fillRect(-len - 4, -r - 2, len + 8, (r + 2) * 2);
        ctx.fillStyle = '#3fd6ff';
        ctx.fillRect(-len, -r, len + r, r * 2);
        ctx.fillStyle = '#b8fdff';
        ctx.fillRect(-len + 2, -1, len + 1, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-len + 4, -0.5, len - 4, 1);
        ctx.restore();
      } else if (key === 'fire') {
        const wob = Math.sin(fxTime * 24 + b[0]) * 2;
        // fiery trail
        for (let k = 4; k >= 1; k--) {
          const tr = Math.max(1, r - k * 0.9);
          ctx.fillStyle = k <= 2 ? 'rgba(255,120,30,0.22)' : 'rgba(255,70,20,0.14)';
          ctx.beginPath(); ctx.arc(Math.round(x - nx * k * 5 + wob * k * 0.3), Math.round(y - ny * k * 5 + wob * k * 0.3), tr + 1, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#d6320f'; ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y), r + 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd35c'; ctx.beginPath(); ctx.arc(Math.round(x + nx), Math.round(y + ny), r * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(Math.round(x + nx * 1.5), Math.round(y + ny * 1.5), Math.max(1, r * 0.25), 0, Math.PI * 2); ctx.fill();
      } else {
        const col = w.color;
        // trail
        const tl = key === 'machine' ? 7 : 5;
        ctx.strokeStyle = 'rgba(255,227,106,0.35)';
        ctx.lineWidth = Math.max(1, r);
        ctx.beginPath(); ctx.moveTo(Math.round(x - nx * tl), Math.round(y - ny * tl)); ctx.lineTo(Math.round(x), Math.round(y)); ctx.stroke();
        ctx.fillStyle = key === 'spread' ? 'rgba(255,150,50,0.28)' : 'rgba(255,227,106,0.25)';
        ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y), r + 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y), r + 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(Math.round(x + nx * 0.6), Math.round(y + ny * 0.6), Math.max(1, r * 0.48), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  drawEnemyBullets(ctx, list, camX, fxTime) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      // [id,x,y,vx,vy,radius,styleIdx]
      const x = Math.round(b[1] - camX), y = Math.round(b[2]);
      if (x < -16 || x > VIEW_W + 16) continue;
      const r = b[5], style = ENEMY_BULLET_STYLES[b[6]] || 'orb';
      const pulse = 0.85 + 0.15 * Math.sin(fxTime * 16 + b[0] * 1.7);
      if (style === 'ice') {
        ctx.fillStyle = 'rgba(130,225,255,0.28)';
        ctx.beginPath(); ctx.arc(x, y, (r + 3) * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#7de3ff'; ctx.fillRect(-r, -r, r * 2, r * 2);
        ctx.fillStyle = '#dffaff'; ctx.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(-2, -2, 4, 4);
        ctx.restore();
      } else if (style === 'plasma') {
        ctx.fillStyle = 'rgba(255,80,240,0.22)';
        ctx.beginPath(); ctx.arc(x, y, (r + 3.5) * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff4fe8'; ctx.beginPath(); ctx.arc(x, y, r + 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd6ff'; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - 1, 2, 2);
      } else if (style === 'acid') {
        ctx.fillStyle = 'rgba(160,255,70,0.24)';
        ctx.beginPath(); ctx.arc(x, y, (r + 3.5) * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6fd62a'; ctx.beginPath(); ctx.arc(x, y, r + 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#d7ff4f'; ctx.beginPath(); ctx.arc(x - 0.6, y - 0.6, r * 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f8ffd6'; ctx.fillRect(x - 1, y - 1, 2, 2);
      } else if (style === 'spore') {
        ctx.fillStyle = 'rgba(240,255,140,0.25)';
        ctx.beginPath(); ctx.arc(x, y, (r + 3) * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e9ff8a'; ctx.fillRect(x - r, y - 1, r * 2, 2); ctx.fillRect(x - 1, y - r, 2, r * 2);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - 1, 3, 3);
      } else {
        // orb
        ctx.fillStyle = 'rgba(255,90,60,0.24)';
        ctx.beginPath(); ctx.arc(x, y, (r + 3.5) * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e8352a'; ctx.beginPath(); ctx.arc(x, y, r + 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(x - 0.5, y - 0.5, r * 0.62, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(x - 0.5, y - 0.5, Math.max(0.9, r * 0.28), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // ------------------------------------------------------------------- HUD
  drawHud(ctx, view) {
    const snap = view.snap;
    if (!snap) return;
    // Top bar
    ctx.fillStyle = 'rgba(5,8,18,0.74)';
    ctx.fillRect(0, 0, VIEW_W, 26);
    rect(ctx, 0, 25, VIEW_W, 1, 'rgba(255,255,255,0.16)');

    const p1 = snap.players?.find((p) => p.slot === 1);
    const p2 = snap.players?.find((p) => p.slot === 2);
    const gameOver = view.phase === 'gameover' || view.phase === 'victory';

    // ---- P1 block ----
    drawPixelText(ctx, 'P1', 6, 4, { color: '#ff7a5c', shadow: true });
    if (p1) {
      const w = WEAPONS[p1.weapon] || WEAPONS.rifle;
      drawPixelText(ctx, w.short, 23, 4, { color: p1.alive || gameOver ? '#ffffff' : '#8a93a8', shadow: true });
      if (p1.weaponLevel >= 2) drawPixelText(ctx, 'LV2', 23 + w.short.length * 6 + 3, 4, { color: '#ffe36a', shadow: true });
      const bx = 23 + w.short.length * 6 + (p1.weaponLevel >= 2 ? 23 : 0);
      drawPixelText(ctx, 'B', bx + 3, 4, { color: '#9ff6ff', shadow: true });
      for (let i = 0; i < SPECIAL_MAX_CHARGES; i++) {
        const on = i < p1.bombs;
        rect(ctx, bx + 11 + i * 5, 4, 4, 2, on ? '#9ff6ff' : 'rgba(159,246,255,0.2)');
        rect(ctx, bx + 11 + i * 5, 7, 4, 3, on ? '#3bc7de' : 'rgba(159,246,255,0.12)');
      }
    } else {
      drawPixelText(ctx, '- - -', 23, 4, { color: '#576078' });
    }

    // ---- P2 block (only when a second slot exists) ----
    if (p2) {
      const x0 = 148;
      drawPixelText(ctx, 'P2', x0, 4, { color: '#79b6ff', shadow: true });
      const w = WEAPONS[p2.weapon] || WEAPONS.rifle;
      drawPixelText(ctx, w.short, x0 + 17, 4, { color: p2.alive || gameOver ? '#ffffff' : '#8a93a8', shadow: true });
      if (p2.weaponLevel >= 2) drawPixelText(ctx, 'LV2', x0 + 17 + w.short.length * 6 + 3, 4, { color: '#ffe36a', shadow: true });
      const bx = x0 + 17 + w.short.length * 6 + (p2.weaponLevel >= 2 ? 23 : 0);
      drawPixelText(ctx, 'B', bx + 3, 4, { color: '#9ff6ff', shadow: true });
      for (let i = 0; i < SPECIAL_MAX_CHARGES; i++) {
        const on = i < p2.bombs;
        rect(ctx, bx + 11 + i * 5, 4, 4, 2, on ? '#9ff6ff' : 'rgba(159,246,255,0.2)');
        rect(ctx, bx + 11 + i * 5, 7, 4, 3, on ? '#3bc7de' : 'rgba(159,246,255,0.12)');
      }
    }

    // ---- Score (top right) ----
    drawPixelText(ctx, 'SCORE', 408, 4, { color: '#8fa2c4', align: 'right', shadow: true });
    drawPixelText(ctx, pad(snap.score, 7), 474, 4, { color: '#ffe36a', align: 'right', shadow: true });

    // ---- Second row: stage + diff + room + lives ----
    const stageMeta = STAGE_NAMES[Math.max(0, Math.min(7, view.stageIndex ?? snap.st ?? 0))];
    drawPixelText(ctx, stageMeta.code + ' ' + stageMeta.name, 6, 14, { color: '#c9d4ea', shadow: true });
    if (snap.diff && snap.diff !== 'medium') {
      const dc = snap.diff === 'easy' ? '#7dff9a' : '#ff6a56';
      drawPixelText(ctx, snap.diff.toUpperCase(), 118, 14, { color: dc, shadow: true });
    } else if (view.online && view.roomCode) {
      drawPixelText(ctx, 'ROOM ' + view.roomCode, 118, 14, { color: '#7df9ff', shadow: true });
    }
    if (p1 && (p1.armor || 1) > 1) {
      drawPixelText(ctx, 'SHD', 330, 14, { color: '#7dff9a', align: 'right', shadow: true });
    }
    drawPixelText(ctx, 'LIVES', 388, 14, { color: '#8fa2c4', align: 'right', shadow: true });
    // mini hero head icon
    const ix = 394, iy = 13;
    rect(ctx, ix, iy + 1, 8, 6, '#f0b27a');
    rect(ctx, ix, iy, 8, 2, '#e33b2e');
    rect(ctx, ix - 2, iy, 3, 1, '#9b1b1b');
    rect(ctx, ix + 5, iy + 3, 1, 2, '#2b1710');
    rect(ctx, ix + 2, iy + 6, 4, 2, '#c88552');
    drawPixelText(ctx, 'x' + snap.lives, 406, 14, { color: snap.lives <= 1 ? '#ff5a4a' : '#ffffff', shadow: true });

    // ---- Boss health bar ----
    const boss = snap.boss;
    if (boss) {
      const name = (this.stage && this.stage.id === snap.stageId ? this.stage.boss?.name : null) || getStage(view.stageIndex ?? snap.st ?? 0).boss.name;
      const barW = 224, barX = Math.round((VIEW_W - barW) / 2), barY = 38;
      drawPixelText(ctx, name, VIEW_W / 2, 29, { color: boss.phase >= 2 ? '#ff8a6a' : '#ffe9c0', align: 'center', shadow: true });
      rect(ctx, barX - 2, barY - 2, barW + 4, 10, 'rgba(4,6,12,0.85)');
      rect(ctx, barX - 1, barY - 1, barW + 2, 8, '#d8e2f2');
      rect(ctx, barX, barY, barW, 6, '#2a1118');
      const ratio = boss.state === 'dying' ? 0 : Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
      const fillW = Math.round(barW * ratio);
      if (fillW > 0) {
        const flash = boss.phase >= 2 && Math.floor(this.fxTime * 10) % 2 === 0;
        rect(ctx, barX, barY, fillW, 3, flash ? '#ffd35c' : boss.phase >= 2 ? '#ff4f5a' : '#ff8b3a');
        rect(ctx, barX, barY + 3, fillW, 3, flash ? '#ff8b3a' : boss.phase >= 2 ? '#c9263d' : '#d95b24');
        rect(ctx, barX, barY, fillW, 1, 'rgba(255,255,255,0.4)');
      }
      // tick marks every 25%
      for (let i = 1; i < 4; i++) rect(ctx, barX + Math.round((barW * i) / 4), barY, 1, 6, 'rgba(0,0,0,0.45)');
      drawPixelText(ctx, boss.phase >= 2 ? 'ENRAGED' : 'BOSS', barX - 8, barY + 1, { color: boss.phase >= 2 ? '#ff8a6a' : '#ffcf8a', align: 'right', shadow: true });
    }
  }

  drawBanners(ctx, view, fxTime) {
    const snap = view.snap;
    const now = this.nowSec();
    const banner = this.banner;

    if (banner) {
      const t = now - banner.t0;
      if (t > banner.dur) {
        this.banner = null;
      } else if (t >= 0) {
        if (banner.kind === 'intro') {
          const fadeIn = Math.min(1, t / 0.16);
          const fadeOut = Math.min(1, Math.max(0, (banner.dur - t) / 0.28));
          const a = Math.min(fadeIn, fadeOut);
          ctx.globalAlpha = a;
          rect(ctx, 0, 98, VIEW_W, 50, 'rgba(4,7,15,0.84)');
          rect(ctx, 0, 98, VIEW_W, 2, '#ffb347');
          rect(ctx, 0, 146, VIEW_W, 2, '#ffb347');
          for (let i = 0; i < 24; i++) {
            if (i % 2 === 0) rect(ctx, i * 20 + ((t * 30) % 20), 100, 10, 1, '#ffe36a');
            else rect(ctx, i * 20 + ((t * 30) % 20), 145, 10, 1, '#ffe36a');
          }
          drawPixelText(ctx, banner.code, VIEW_W / 2, 105, { color: '#ffe36a', align: 'center', shadow: true });
          const sc = t < 0.25 ? 1 : 2;
          drawPixelText(ctx, banner.title, VIEW_W / 2, 117, { color: '#ffffff', align: 'center', shadow: true, scale: sc });
          drawPixelText(ctx, 'GET READY', VIEW_W / 2, 135, { color: '#9ff6ff', align: 'center', shadow: true });
          ctx.globalAlpha = 1;
        } else if (banner.kind === 'boss') {
          const blinky = Math.floor(t * 7) % 2 === 0;
          const a = Math.min(1, t / 0.12, Math.max(0, (banner.dur - t) / 0.25));
          ctx.globalAlpha = a;
          rect(ctx, 0, 88, VIEW_W, 46, 'rgba(12,3,5,0.86)');
          for (let i = 0; i < 48; i++) {
            const off = Math.floor((t * 46) % 16);
            const x = i * 10 - off;
            rect(ctx, x, 88, 5, 3, i % 2 ? '#1a1a1a' : '#ffb347');
            rect(ctx, x, 131, 5, 3, i % 2 ? '#1a1a1a' : '#ffb347');
          }
          drawPixelText(ctx, 'WARNING', VIEW_W / 2, 94, { color: blinky ? '#ff4f3a' : '#ffe36a', align: 'center', shadow: true, scale: 2 });
          drawPixelText(ctx, banner.title, VIEW_W / 2, 112, { color: '#ffffff', align: 'center', shadow: true });
          drawPixelText(ctx, 'BOSS APPROACHING', VIEW_W / 2, 122, { color: '#ffb347', align: 'center', shadow: true });
          ctx.globalAlpha = 1;
        }
      }
    }

    // Stage clear banner driven by snapshot phase
    if (snap.ph === 'stageclear') {
      const inFinal = (view.stageIndex ?? snap.st ?? 0) >= 7;
      rect(ctx, 0, 100, VIEW_W, 50, 'rgba(4,7,15,0.84)');
      rect(ctx, 0, 100, VIEW_W, 2, '#7df9ff');
      rect(ctx, 0, 148, VIEW_W, 2, '#7df9ff');
      drawPixelText(ctx, inFinal ? 'ALIEN LAIR CLEARED' : 'STAGE CLEAR', VIEW_W / 2, 108, { color: '#ffe36a', align: 'center', shadow: true, scale: 2 });
      drawPixelText(ctx, 'BONUS +' + pad(this.clearBonus, 5), VIEW_W / 2, 126, { color: '#ffffff', align: 'center', shadow: true });
      drawPixelText(ctx, inFinal ? 'THE WORLD IS SAFE... FOR NOW' : 'NEXT AREA LOADING...', VIEW_W / 2, 137, { color: '#9ff6ff', align: 'center', shadow: true });
    } else if (snap.ph === 'dying' && snap.boss) {
      const bl = Math.floor(fxTime * 6) % 2 === 0;
      drawPixelText(ctx, 'TARGET DESTROYED', VIEW_W / 2, 60, { color: bl ? '#ffe36a' : '#ffffff', align: 'center', shadow: true, scale: 2 });
    }
  }

  drawRespawnNotice(ctx, view) {
    const snap = view.snap;
    if (!snap) return;
    const local = snap.players?.find((p) => p.slot === view.localSlot);
    const alive = view.localAlive !== undefined ? view.localAlive : (local && local.alive);
    if (alive || !local) return;
    if (snap.lives <= 0) return;
    const secs = Math.max(0, local.respawnIn || 0);
    if (secs <= 0) return;
    const text = 'RESPAWN IN ' + secs.toFixed(1);
    const tw = textWidth(text, 1);
    rect(ctx, VIEW_W / 2 - tw / 2 - 7, 232, tw + 14, 15, 'rgba(4,7,15,0.8)');
    rect(ctx, VIEW_W / 2 - tw / 2 - 7, 232, tw + 14, 1, view.localSlot === 2 ? '#79b6ff' : '#ff7a5c');
    drawPixelText(ctx, text, VIEW_W / 2, 237, { color: '#ffffff', align: 'center', shadow: true });
  }
}

export function drawStageThumbnail(canvas, stageIndex) {
  if (!canvas) return;
  const w = 160, h = 90;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  try {
    const idx = Math.max(0, Math.min(7, stageIndex | 0));
    const stage = getStage(idx);
    const bg = getBackgrounds(idx);
    const terrain = createTerrainCache();
    ctx.save();
    ctx.scale(w / VIEW_W, h / VIEW_H);
    ctx.drawImage(bg.far, 0, 0);
    ctx.drawImage(bg.near, 0, 0);
    drawGaps(ctx, stage, 120, 0);
    drawTerrain(ctx, stage, 120, terrain);
    ctx.restore();
  } catch { /* ignore in headless stubs */ }
}
