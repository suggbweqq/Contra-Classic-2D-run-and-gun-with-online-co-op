// Builds playable worlds from the raw stage data. Shared by server and renderer.

import { VIEW_W, VIEW_H, TILE, ENEMY_INFO, STAGE_NAMES } from './constants.js';
import { STAGE_DEFS, PATTERNS } from './stage-data.js';

const WORLD_BOTTOM = 340;

function rowLookup(def) {
  const rows = [];
  for (const [count, row] of def.runs) {
    for (let i = 0; i < count; i++) rows.push(row);
  }
  return rows;
}

function groundTx(rows, tx) {
  const max = rows.length - 1;
  let t = Math.max(0, Math.min(max, Math.round(tx)));
  if (rows[t] > 0) return t;
  for (let d = 1; d <= 8; d++) {
    if (t + d <= max && rows[t + d] > 0) return t + d;
    if (t - d >= 0 && rows[t - d] > 0) return t - d;
  }
  return -1;
}

function buildWaves(def, arenaX) {
  const waves = [];
  const patterns = def.wavePatterns && def.wavePatterns.length ? def.wavePatterns : ['runners', 'gunners', 'flyers', 'mixed'];
  const start = def.waveStart || 420;
  const spacing = def.waveSpacing || 225;
  let i = 0;
  for (let trigger = start; trigger <= arenaX - 250; trigger += spacing) {
    const name = patterns[i % patterns.length];
    const entries = (PATTERNS[name] || PATTERNS.runners).map((e) => ({ ...e }));
    waves.push({ id: i, trigger, pattern: name, entries });
    i++;
  }
  return waves;
}

function buildStage(index) {
  const def = STAGE_DEFS[index];
  const meta = STAGE_NAMES[index];
  const rows = rowLookup(def);
  const tileCount = rows.length;
  const width = tileCount * TILE;
  const arenaX = width - VIEW_W;
  const platforms = [];
  const ground = [];
  const gaps = [];

  // --- Ground profile ---
  let tx = 0;
  let gapIndex = 0;
  for (let r = 0; r < def.runs.length; r++) {
    const [count, row] = def.runs[r];
    if (row > 0) {
      const x = tx * TILE;
      const y = row * TILE;
      const seg = { x, y, w: count * TILE, h: WORLD_BOTTOM - y, oneway: false, kind: 'ground', top: true };
      ground.push(seg);
      platforms.push(seg);
    } else {
      const leftRow = def.runs[r - 1] ? def.runs[r - 1][1] : 14;
      const rightRow = def.runs[r + 1] ? def.runs[r + 1][1] : 14;
      gaps.push({ index: gapIndex, x: tx * TILE, w: count * TILE, leftRow, rightRow });
      gapIndex++;
    }
    tx += count;
  }

  // --- Bridges over selected gaps (classic one-way plank bridges) ---
  const bridgeSet = new Set(def.bridgeGaps || []);
  for (const g of gaps) {
    if (!bridgeSet.has(g.index)) continue;
    const y = Math.max(g.leftRow, g.rightRow) * TILE;
    platforms.push({ x: g.x, y, w: g.w, h: 8, oneway: true, kind: 'bridge' });
  }

  // --- One-way ledges, exactly two tiles above the local ground ---
  for (const [ltx, tw] of def.ledges || []) {
    const t = groundTx(rows, ltx);
    if (t < 0) continue;
    const y = rows[t] * TILE - 32;
    platforms.push({ x: t * TILE, y, w: tw * TILE, h: 8, oneway: true, kind: 'ledge' });
  }

  // --- Solid obstacles sitting on the ground ---
  for (const [stx, tw, hTiles] of def.solids || []) {
    const t = groundTx(rows, stx);
    if (t < 0) continue;
    const gTop = rows[t] * TILE;
    const h = hTiles * TILE;
    platforms.push({ x: t * TILE, y: gTop - h, w: tw * TILE, h, oneway: false, kind: 'block' });
  }

  // --- Environmental hazards ---
  const hazards = [];
  for (const h of def.hazards || []) {
    const [type, htx, period, onTime, phase, visual] = h;
    const t = groundTx(rows, htx);
    if (t < 0) continue;
    const gTop = rows[t] * TILE;
    const cx = t * TILE + TILE / 2;
    const base = { type, visual: visual || type, phase: phase || 0 };
    if (type === 'flame') {
      hazards.push({ ...base, x: cx - 7, y: gTop - 34, w: 14, h: 34, period: period || 2.8, on: onTime || 1.1 });
    } else if (type === 'spike') {
      hazards.push({ ...base, x: cx - 12, y: gTop - 8, w: 24, h: 8, period: 1, on: 1 });
    } else if (type === 'shock') {
      hazards.push({ ...base, x: cx - 14, y: gTop - 12, w: 28, h: 12, period: period || 2.2, on: onTime || 0.9 });
    } else if (type === 'acid') {
      hazards.push({ ...base, x: cx - 16, y: gTop - 5, w: 32, h: 6, period: 1, on: 1 });
    } else if (type === 'laser') {
      hazards.push({ ...base, x: cx - 3, y: 24, w: 6, h: gTop - 44, period: period || 2.6, on: onTime || 0.7 });
    }
  }

  // --- Fixed emplacements (turrets / bunker gunners) ---
  const emplacements = [];
  for (const [type, etx] of def.emplacements || []) {
    const t = groundTx(rows, etx);
    if (t < 0) continue;
    emplacements.push({ type, x: t * TILE + (TILE - (ENEMY_INFO[type]?.w || 16)) / 2 });
  }

  // --- Weapon pods flying in from the right edge ---
  const pods = [];
  let pid = 0;
  for (const [frac, weapon] of def.pods || []) {
    pods.push({ id: pid++, trigger: Math.round(Math.max(180, arenaX * frac)), weapon });
  }

  const boss = { ...def.boss };

  return {
    index,
    id: def.id,
    code: meta.code,
    name: meta.name,
    label: meta.label,
    width,
    length: width,
    arenaX,
    deathY: 304,
    slippery: !!def.slippery,
    rows,
    tileCount,
    gaps,
    ground,
    platforms,
    hazards,
    waves: buildWaves(def, arenaX),
    emplacements,
    pods,
    boss,
  };
}

const cache = new Map();

export function getStage(index) {
  const i = Math.max(0, Math.min(STAGE_DEFS.length - 1, index | 0));
  if (!cache.has(i)) cache.set(i, buildStage(i));
  return cache.get(i);
}

export const STAGE_COUNT = STAGE_DEFS.length;

/** Highest platform top under world x (optionally filtering kinds). Returns null when over a pit. */
export function findSupport(stage, x, kinds = null, fromY = -Infinity) {
  let best = null;
  for (let i = 0; i < stage.platforms.length; i++) {
    const p = stage.platforms[i];
    if (x < p.x || x >= p.x + p.w) continue;
    if (kinds && !kinds.includes(p.kind)) continue;
    if (p.y < fromY) continue;
    if (best === null || p.y < best) best = p.y;
  }
  return best;
}

/** Find a y for a ground unit at the given x, nudging sideways if it landed over a pit. */
export function findGroundSpawnY(stage, x, h) {
  for (const off of [0, 16, -16, 32, -32, 48, -48, 64, -64]) {
    const y = findSupport(stage, x + off, null, 40);
    if (y !== null) return { x: x + off, y: y - h };
  }
  return { x, y: 200 - h };
}

export function defaultHazardPeriod(h) {
  return h.period || 1;
}

/** Shared hazard timing rule: spikes and acid pools are always active. */
export function isHazardActive(h, time) {
  if (h.type === 'spike' || h.type === 'acid') return true;
  const period = h.period || 1;
  let c = (time + (h.phase || 0)) % period;
  if (c < 0) c += period;
  return c < (h.on || 1);
}

export { VIEW_W, VIEW_H, TILE, PATTERNS };
