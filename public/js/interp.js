// Snapshot buffering + entity interpolation for 20 Hz server snapshots rendered
// at display refresh rate. Positions are lerped; discrete state comes from the
// newer snapshot so weapons, HP and deaths update immediately.

function byId(rows) {
  const m = new Map();
  if (!rows) return m;
  for (const r of rows) m.set(r[0], r);
  return m;
}

function lerpRows(olderRows, baseRows, frac, fields) {
  if (!baseRows) return [];
  if (!olderRows) return baseRows;
  const old = byId(olderRows);
  const out = new Array(baseRows.length);
  for (let i = 0; i < baseRows.length; i++) {
    const b = baseRows[i];
    const a = old.get(b[0]);
    if (!a) { out[i] = b; continue; }
    const row = b.slice();
    for (const k of fields) row[k] = a[k] + (b[k] - a[k]) * frac;
    out[i] = row;
  }
  return out;
}

/**
 * Core interpolation. `clamp` keeps the blend factor within [0, 1] (public
 * callers); SnapshotBuffer passes false to allow a few ms of bounded
 * extrapolation beyond the newest snapshot.
 */
function blendSnapshots(a, b, frac, clamp) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const f = clamp ? Math.max(0, Math.min(1, frac)) : Math.max(0, frac);
  const out = { ...b };
  out.t = a.t + (b.t - a.t) * f;
  out.cx = a.cx + (b.cx - a.cx) * f;
  out.cdy = (a.cdy || 0) + ((b.cdy || 0) - (a.cdy || 0)) * f;

  // Players (objects keyed by slot)
  if (b.players) {
    const oldP = new Map();
    for (const p of a.players || []) oldP.set(p.slot, p);
    out.players = b.players.map((pb) => {
      const pa = oldP.get(pb.slot);
      if (!pa || !pa.alive || !pb.alive) return pb;
      const sameLife = pb.respawnIn === 0 && pa.respawnIn === 0;
      if (!sameLife) return pb;
      // Do not lerp across a respawn / teleport jump.
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      if (Math.abs(dx) > 70 || Math.abs(dy) > 90) return pb;
      return {
        ...pb,
        x: pa.x + dx * f,
        y: pa.y + dy * f,
        vx: pa.vx + (pb.vx - pa.vx) * f,
        vy: pa.vy + (pb.vy - pa.vy) * f,
      };
    });
  }

  // Rows: enemies [id,type,x,y,w,h,hp,maxHp,facing,aim,hit,weapon]
  out.enemies = lerpRows(a.enemies, b.enemies, f, [2, 3]);

  // Player bullets [id,slot,x,y,vx,vy,radius,weaponIdx,level]
  out.pb = lerpRows(a.pb, b.pb, f, [2, 3]);

  // Enemy bullets [id,x,y,vx,vy,radius,style]
  out.eb = lerpRows(a.eb, b.eb, f, [1, 2]);

  // Pickups [id,key,x,y,vy]
  out.pk = lerpRows(a.pk, b.pk, f, [2, 3]);

  // Boss
  if (b.boss && a.boss && a.boss.type === b.boss.type) {
    const ab = a.boss, bb = b.boss;
    out.boss = {
      ...bb,
      x: ab.x + (bb.x - ab.x) * f,
      y: ab.y + (bb.y - ab.y) * f,
      age: (ab.age || 0) + ((bb.age || 0) - (ab.age || 0)) * f,
    };
  }
  out.events = b.events || [];
  return out;
}

/** Blend two snapshots (0 = older `a`, 1 = newer `b`); positions lerp, state comes from `b`. */
export function interpolateSnapshot(a, b, frac) {
  return blendSnapshots(a, b, frac, true);
}

export class SnapshotBuffer {
  constructor(maxAgeMs = 1400) {
    this.items = [];
    this.maxAgeMs = maxAgeMs;
  }

  clear() { this.items.length = 0; }

  push(snap, at) {
    this.items.push({ snap, at });
    const cutoff = at - this.maxAgeMs;
    while (this.items.length > 2 && this.items[0].at < cutoff) this.items.shift();
    if (this.items.length > 60) this.items.splice(0, this.items.length - 60);
  }

  get latest() {
    return this.items.length ? this.items[this.items.length - 1].snap : null;
  }

  // Returns the interpolated snapshot at render target time `targetMs` (same
  // clock as `at` passed to push). Interpolates between the two snapshots that
  // bracket targetMs. If the target is just beyond the newest snapshot, a
  // small bounded extrapolation hides network jitter; older/later targets
  // clamp so we never overshoot authoritative state by more than a few ms.
  sample(targetMs) {
    const n = this.items.length;
    if (n === 0) return null;
    if (n === 1) return this.items[0].snap;
    const newest = this.items[n - 1];
    if (targetMs >= newest.at) {
      const prev = this.items[n - 2];
      const span = Math.max(1, newest.at - prev.at);
      // Allow a little extrapolation (max 40% of the gap) to hide jitter, but
      // never more than 30 ms so state stays authoritative.
      const ahead = Math.min(Math.min(targetMs - newest.at, span * 0.4), 30);
      if (ahead <= 0.01) return newest.snap;
      return blendSnapshots(prev.snap, newest.snap, 1 + ahead / span, false);
    }
    const oldest = this.items[0];
    if (targetMs <= oldest.at) return oldest.snap;
    for (let i = n - 1; i >= 1; i--) {
      const b = this.items[i];
      const a = this.items[i - 1];
      if (targetMs >= a.at && targetMs <= b.at) {
        const span = Math.max(1, b.at - a.at);
        return interpolateSnapshot(a.snap, b.snap, (targetMs - a.at) / span);
      }
    }
    return newest.snap;
  }
}
