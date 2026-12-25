// Deterministic platformer physics shared by the authoritative server and
// the client-side prediction code. Both sides run the exact same function.

import { PHYS, clamp } from './constants.js';

export function makeBody(x, feetY, facing = 1) {
  return {
    x,
    y: feetY - PHYS.H,
    h: PHYS.H,
    vx: 0,
    vy: 0,
    onGround: false,
    facing,
    prone: false,
    dropTimer: 0,
  };
}

export function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

export function circleRect(cx, cy, r, rx, ry, rw, rh) {
  const nx = cx < rx ? rx : cx > rx + rw ? rx + rw : cx;
  const ny = cy < ry ? ry : cy > ry + rh ? ry + rh : cy;
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= r * r;
}

function overlapsSolid(x, y, w, h, platforms) {
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (p.oneway) continue;
    if (rectsOverlap(x, y, w, h, p.x, p.y, p.w, p.h)) return true;
  }
  return false;
}

function supportPlatforms(body, platforms) {
  const feet = body.y + body.h;
  const out = [];
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (body.x + PHYS.W <= p.x || body.x >= p.x + p.w) continue;
    if (feet >= p.y - 1.5 && feet <= p.y + 2.5) out.push(p);
  }
  return out;
}

/**
 * Advance one player body by dt using an input sample.
 * input: {left,right,up,down,jump,jumpPressed,shoot,special}
 * world: {platforms,minX,maxX,slippery}
 */
export function applyPlayerInput(body, input, dt, world) {
  const platforms = world.platforms || [];
  let dropped = false;

  if (body.dropTimer > 0) body.dropTimer = Math.max(0, body.dropTimer - dt);

  // Drop through a one-way platform by holding down and pressing jump.
  if (body.onGround && input.jumpPressed && input.down) {
    const under = supportPlatforms(body, platforms);
    if (under.length > 0 && under.every((p) => !!p.oneway)) {
      if (body.prone) {
        const feet = body.y + body.h;
        body.h = PHYS.H;
        body.y = feet - body.h;
        body.prone = false;
      }
      body.dropTimer = PHYS.DROP_TIME;
      body.onGround = false;
      body.y += 1;
      body.vy = 35;
      dropped = true;
    }
  }

  if (!dropped && input.jumpPressed && body.onGround && !input.down && !body.prone) {
    body.vy = PHYS.JUMP_VY;
    body.onGround = false;
  }

  // Crouch / stand. The hitbox shrinks while prone, keeping the feet planted.
  if (body.onGround && input.down) {
    if (!body.prone) {
      const feet = body.y + body.h;
      body.h = PHYS.PRONE_H;
      body.y = feet - body.h;
      body.prone = true;
    }
  } else if (body.prone) {
    const feet = body.y + body.h;
    const ny = feet - PHYS.H;
    if (body.onGround || !overlapsSolid(body.x, ny, PHYS.W, PHYS.H, platforms)) {
      if (body.onGround || !overlapsSolid(body.x, ny, PHYS.W, PHYS.H, platforms)) {
        body.y = ny;
        body.h = PHYS.H;
        body.prone = false;
      }
    }
  }

  // Horizontal control.
  let dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (body.prone) dir = 0;
  if (dir !== 0 && !body.prone) body.facing = dir;
  const target = dir * PHYS.RUN_SPEED;

  if (world.slippery && body.onGround) {
    if (dir === 0 || body.prone) {
      const dec = PHYS.ICE_FRICTION * dt;
      if (Math.abs(body.vx) <= dec) body.vx = 0;
      else body.vx -= Math.sign(body.vx) * dec;
    } else if (body.vx < target) {
      body.vx = Math.min(target, body.vx + PHYS.ICE_ACCEL * dt);
    } else if (body.vx > target) {
      body.vx = Math.max(target, body.vx - PHYS.ICE_ACCEL * dt);
    }
  } else {
    body.vx = target;
  }

  // --- Horizontal move + solid collision resolution ---
  body.x += body.vx * dt;
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (p.oneway) continue;
    if (!rectsOverlap(body.x, body.y, PHYS.W, body.h, p.x, p.y, p.w, p.h)) continue;
    if (body.vx > 0) body.x = p.x - PHYS.W;
    else if (body.vx < 0) body.x = p.x + p.w;
    else {
      // Pushed into a wall by a scrolling camera or spawn.
      const cx = body.x + PHYS.W / 2;
      if (cx < p.x + p.w / 2) body.x = p.x - PHYS.W;
      else body.x = p.x + p.w;
    }
    body.vx = 0;
  }
  const minX = world.minX === undefined ? -Infinity : world.minX;
  const maxX = world.maxX === undefined ? Infinity : world.maxX;
  if (body.x < minX) {
    body.x = minX;
    if (body.vx < 0) body.vx = 0;
  }
  if (body.x > maxX) {
    body.x = maxX;
    if (body.vx > 0) body.vx = 0;
  }

  // --- Vertical move + platform collision resolution ---
  const prevBottom = body.y + body.h;
  const prevTop = body.y;
  body.vy = Math.min(body.vy + PHYS.GRAVITY * dt, PHYS.MAX_FALL);
  body.y += body.vy * dt;
  let landed = false;

  if (body.vy >= 0) {
    let bestY = Infinity;
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      if (body.x + PHYS.W <= p.x + 0.01 || body.x >= p.x + p.w - 0.01) continue;
      if (prevBottom > p.y + 0.75) continue;
      if (body.y + body.h < p.y) continue;
      if (p.oneway && body.dropTimer > 0) continue;
      if (p.y < bestY) bestY = p.y;
    }
    if (bestY !== Infinity) {
      body.y = bestY - body.h;
      body.vy = 0;
      body.onGround = true;
      landed = true;
    }
  } else {
    let ceilingY = -Infinity;
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      if (p.oneway) continue;
      if (body.x + PHYS.W <= p.x + 0.01 || body.x >= p.x + p.w - 0.01) continue;
      if (prevTop < p.y + p.h - 0.75) continue;
      if (body.y > p.y + p.h) continue;
      if (p.y + p.h > ceilingY) ceilingY = p.y + p.h;
    }
    if (ceilingY !== -Infinity) {
      body.y = ceilingY;
      body.vy = 0;
    }
  }

  if (!landed) body.onGround = false;

  return body;
}

/** Unit aim vector for a player, following classic Contra 8-way aiming rules. */
export function getAim(body, input) {
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const facing = dir !== 0 && !body.prone ? dir : body.facing || 1;
  const D = Math.SQRT1_2;

  if (body.prone) return { ax: facing, ay: 0, facing };
  if (input.up) {
    if (dir !== 0) return { ax: facing * D, ay: -D, facing };
    return { ax: 0, ay: -1, facing };
  }
  if (!body.onGround && input.down) {
    if (dir !== 0) return { ax: facing * D, ay: D, facing };
    return { ax: 0, ay: 1, facing };
  }
  return { ax: facing, ay: 0, facing };
}

/** World-space muzzle position for a player body + aim vector. */
export function getMuzzle(body, aim) {
  const cx = body.x + PHYS.W / 2;
  const feet = body.y + body.h;
  if (aim.ax === 0 && aim.ay < 0) return { x: cx + aim.facing * 2, y: body.y - 6 };
  if (aim.ax === 0 && aim.ay > 0) return { x: cx, y: feet + 2 };
  if (aim.ay < 0) return { x: cx + aim.facing * 12, y: body.y + 1 };
  if (aim.ay > 0) return { x: cx + aim.facing * 11, y: feet + 1 };
  if (body.prone) return { x: cx + aim.facing * 17, y: feet - 6 };
  return { x: cx + aim.facing * 18, y: body.y + 11 };
}

export function clampToCamera(body, camX, levelWidth) {
  body.x = clamp(body.x, camX + 6, camX + 480 - 6 - PHYS.W);
  return body;
}
