// Procedural terrain, hazards and pickups. Terrain is baked into 480px-wide
// chunks on demand (see createTerrainCache) so each frame only blits 2 images.

import { makeCanvas, rect, linePx, drawPixelText, textWidth } from './art-sprites.js';
import { isHazardActive } from '../shared/stages.js';
import { PICKUP_INFO, mulberry32 } from '../shared/constants.js';

const CHUNK_W = 480;
const VIEW_H = 270;

const THEME = {
  jungle: {
    top: '#3f9e4c', topHi: '#8bdc6f', topDark: '#256b38', body: '#4b3423', body2: '#3b281b', line: '#2f1f15', deep: '#21150e',
    ledge: '#7c5a33', ledgeHi: '#b58d55', ledgeDark: '#4f3820', bridge: '#93602f', bridgeHi: '#c89251', block: '#6d6452', blockHi: '#9c9076', blockDark: '#3d372c', rivet: '#e0cf9f', gap: '#1d5670', gapHi: '#4d9cba',
  },
  base1: {
    top: '#8592a6', topHi: '#c5d0e0', topDark: '#4a5568', body: '#3c4759', body2: '#323b4b', line: '#232a37', deep: '#1a202b',
    ledge: '#56637a', ledgeHi: '#9fb0c9', ledgeDark: '#2f3848', bridge: '#6b778c', bridgeHi: '#a9b8cd', block: '#4c5a70', blockHi: '#8395b0', blockDark: '#283241', rivet: '#d7e2f2', gap: '#0b1830', gapHi: '#274b70',
  },
  waterfall: {
    top: '#3c8a58', topHi: '#7fce7c', topDark: '#225c3e', body: '#3d4b52', body2: '#334046', line: '#243035', deep: '#182226',
    ledge: '#4d6068', ledgeHi: '#8fb3b8', ledgeDark: '#2b3a41', bridge: '#8a6a42', bridgeHi: '#c8a36a', block: '#50626a', blockHi: '#8ba5ad', blockDark: '#2d3b42', rivet: '#c9dde0', gap: '#15506a', gapHi: '#66c5d2',
  },
  base2: {
    top: '#b9783f', topHi: '#efb96a', topDark: '#6e3f22', body: '#5b3a33', body2: '#4a2e29', line: '#33201c', deep: '#241614',
    ledge: '#70483a', ledgeHi: '#c08a62', ledgeDark: '#3e2620', bridge: '#8b5a3c', bridgeHi: '#cf996a', block: '#6c4a3c', blockHi: '#a87c5c', blockDark: '#3a2620', rivet: '#f0d09a', gap: '#2a1218', gapHi: '#a74a32',
  },
  snow: {
    top: '#eef6ff', topHi: '#ffffff', topDark: '#a9c5e2', body: '#5b7fa6', body2: '#4c6e94', line: '#375474', deep: '#243c58',
    ledge: '#8cb3d6', ledgeHi: '#e8f5ff', ledgeDark: '#4a6c8e', bridge: '#8a6a4a', bridgeHi: '#e8f0f7', block: '#6f93b6', blockHi: '#c9e2f7', blockDark: '#3d5a79', rivet: '#f0f8ff', gap: '#0f2a46', gapHi: '#5ea4cf',
  },
  energy: {
    top: '#2a8d94', topHi: '#8cf4f2', topDark: '#124f59', body: '#11313d', body2: '#0d2833', line: '#1f5361', deep: '#071820',
    ledge: '#1b4b59', ledgeHi: '#63dbe0', ledgeDark: '#0a252f', bridge: '#215a66', bridgeHi: '#7df9ff', block: '#1a4350', blockHi: '#3fa9b5', blockDark: '#0a232c', rivet: '#aefcff', gap: '#06141e', gapHi: '#22c7d6',
  },
  hangar: {
    top: '#8a8f78', topHi: '#c9cda9', topDark: '#4e5240', body: '#4a4f41', body2: '#3e4337', line: '#2a2e26', deep: '#1b1e19',
    ledge: '#5b6150', ledgeHi: '#a8ad8c', ledgeDark: '#33382c', bridge: '#7a6c4c', bridgeHi: '#bfb07a', block: '#6b6a4b', blockHi: '#a8a578', blockDark: '#3c3b28', rivet: '#e8dfa8', gap: '#151a1c', gapHi: '#b78a32',
  },
  alien: {
    top: '#8e339f', topHi: '#e07af0', topDark: '#4d155e', body: '#431a57', body2: '#371347', line: '#260b34', deep: '#170620',
    ledge: '#63257c', ledgeHi: '#c96ee0', ledgeDark: '#37134a', bridge: '#6f3c58', bridgeHi: '#c48ea9', block: '#5c2470', blockHi: '#a450bd', blockDark: '#32113f', rivet: '#d7ff4f', gap: '#0e0518', gapHi: '#9bf03f',
  },
};

export function themeFor(stage) { return THEME[stage.id] || THEME.jungle; }

// ---------------------------------------------------------------------------
// Chunk baking
// ---------------------------------------------------------------------------

function drawGround(ctx, p, th, theme, rng, sx) {
  // p: platform in world coords; we translate by -sx before calling.
  const top = p.y;
  rect(ctx, p.x, top, p.w, VIEW_H - top + 6, th.body);
  // lower strata
  rect(ctx, p.x, top + 18, p.w, VIEW_H, th.body2);
  rect(ctx, p.x, top + 48, p.w, VIEW_H, th.deep);
  // vertical tile seams and blocks
  for (let x = p.x; x < p.x + p.w; x += 32) {
    rect(ctx, x, top + 4, 2, VIEW_H, th.line);
    if (theme === 'snow') {
      rect(ctx, x + 3, top + 16, 14, 2, 'rgba(255,255,255,0.18)');
    } else if (theme === 'energy') {
      rect(ctx, x + 5, top + 22, 10, 2, '#1e5c69');
      rect(ctx, x + 13, top + 30, 8, 1, '#1a4f5a');
      rect(ctx, x + 21, top + 24, 2, 2, '#5fdbe0');
    } else if (theme === 'base1' || theme === 'base2' || theme === 'hangar') {
      rect(ctx, x + 4, top + 20, 24, 1, 'rgba(0,0,0,0.25)');
      rect(ctx, x + 5, top + 6, 2, 2, th.rivet);
      rect(ctx, x + 26, top + 6, 2, 2, th.rivet);
      rect(ctx, x + 5, top + 24, 2, 2, 'rgba(0,0,0,0.35)');
    } else if (theme === 'alien') {
      rect(ctx, x + 8, top + 20, 6, 3, '#6f2688');
      rect(ctx, x + 16, top + 34, 8, 2, '#5b1e70');
      if (((rng() * 10) | 0) < 5) rect(ctx, x + 5 + ((rng() * 18) | 0), top + 26 + ((rng() * 18) | 0), 2, 2, '#c9f04a');
    } else {
      rect(ctx, x + 6, top + 22, 5, 2, 'rgba(0,0,0,0.22)');
      rect(ctx, x + 18, top + 30, 7, 2, 'rgba(255,255,255,0.06)');
    }
  }
  // scattered stones / texture
  for (let i = 0; i < Math.floor(p.w / 22); i++) {
    const px = p.x + 4 + Math.floor(rng() * Math.max(1, p.w - 8));
    const py = top + 12 + Math.floor(rng() * 46);
    if (py > VIEW_H - 4) continue;
    if (theme === 'jungle' || theme === 'waterfall') rect(ctx, px, py, 3 + Math.floor(rng() * 3), 2, th.line);
    else if (theme === 'snow') rect(ctx, px, py, 2, 3, '#7fa3c9');
    else if (theme === 'base1' || theme === 'base2' || theme === 'hangar') rect(ctx, px, py, 4, 1, 'rgba(0,0,0,0.22)');
  }

  // ---- top surface cap ----
  const capH = theme === 'snow' ? 6 : theme === 'energy' ? 3 : 4;
  rect(ctx, p.x, top, p.w, capH, th.top);
  rect(ctx, p.x, top, p.w, 1, th.topHi);
  if (theme === 'jungle' || theme === 'waterfall') {
    // grass tufts
    for (let x = p.x + 2; x < p.x + p.w - 2; x += 6 + ((rng() * 5) | 0)) {
      const hgt = 2 + ((rng() * 3) | 0);
      rect(ctx, x, top - hgt, 1, hgt, th.topHi);
    }
    rect(ctx, p.x, top + capH, p.w, 2, th.topDark);
    // occasional hanging vine / moss
    for (let x = p.x + 10; x < p.x + p.w; x += 48) {
      const len = 5 + ((rng() * 10) | 0);
      if (top + len < VIEW_H) { rect(ctx, x, top + 4, 2, len, '#2b7a45'); rect(ctx, x, top + 4 + len, 1, 2, '#53b060'); }
    }
  } else if (theme === 'snow') {
    for (let x = p.x; x < p.x + p.w; x += 8) {
      const drop = 2 + ((rng() * 4) | 0);
      rect(ctx, x, top + 6, 4, drop, th.topDark);
    }
    rect(ctx, p.x, top + 8, p.w, 2, '#41648a');
    // icicles at edges of pits
    for (let x = p.x + 8; x < p.x + p.w; x += 60) {
      const len = 4 + ((rng() * 6) | 0);
      rect(ctx, x, top + 6, 2, len, '#bfe2fa'); rect(ctx, x, top + 6 + len, 1, 2, '#e9f7ff');
    }
  } else if (theme === 'energy') {
    rect(ctx, p.x, top + capH, p.w, 1, th.topDark);
    for (let x = p.x + 4; x < p.x + p.w; x += 24) rect(ctx, x, top + capH + 1, 10, 1, '#2bb7c2');
  } else if (theme === 'base1' || theme === 'hangar') {
    // hazard / panel trim
    for (let x = p.x; x < p.x + p.w; x += 32) {
      rect(ctx, x, top + capH, 1, 2, th.line);
      if (((x / 32) | 0) % 2 === 0) rect(ctx, x + 2, top + capH, 12, 1, 'rgba(255,255,255,0.16)');
    }
  } else if (theme === 'base2') {
    for (let x = p.x; x < p.x + p.w; x += 16) {
      rect(ctx, x, top + 1, 8, 2, '#d0a04a');
      rect(ctx, x + 8, top + 1, 8, 2, '#33221c');
    }
    rect(ctx, p.x, top + capH, p.w, 1, th.topDark);
  } else if (theme === 'alien') {
    for (let x = p.x + 2; x < p.x + p.w; x += 10) {
      const w = 4 + ((rng() * 4) | 0);
      rect(ctx, x, top + 3, w, 3, x % 20 < 10 ? th.topDark : '#b44bc7');
    }
    for (let x = p.x + 14; x < p.x + p.w; x += 44) rect(ctx, x, top + 8, 2, 3, '#c9f04a');
  }
}

function drawLedge(ctx, p, th, theme, rng) {
  const { x, y, w } = p;
  // support brackets / posts
  if (theme === 'energy' || theme === 'base1' || theme === 'hangar' || theme === 'base2') {
    for (const bx of [x + 5, x + w - 8, x + Math.floor(w / 2) - 1]) {
      rect(ctx, bx, y + 4, 3, 6, th.ledgeDark);
      rect(ctx, bx, y + 4, 1, 4, th.ledge);
    }
    if (theme === 'energy') {
      for (let sx = x + 6; sx < x + w - 6; sx += 10) rect(ctx, sx, y + 7, 5, 1, '#31d5de');
    }
  } else if (theme === 'snow') {
    for (let sx = x + 4; sx < x + w - 3; sx += 9 + ((rng() * 5) | 0)) {
      const len = 4 + ((rng() * 9) | 0);
      rect(ctx, sx, y + 6, 2, len, '#a7d2f2'); rect(ctx, sx + 1, y + 6, 1, len - 2, '#e8f7ff');
    }
  } else if (theme === 'alien') {
    for (let sx = x + 6; sx < x + w - 6; sx += 14) {
      linePx(ctx, sx, y + 7, sx - 3 - ((rng() * 3) | 0), y + 15 + ((rng() * 5) | 0), 2, th.ledgeDark);
    }
  } else {
    // moss / vine drips
    for (let sx = x + 3; sx < x + w - 3; sx += 9 + ((rng() * 7) | 0)) {
      const len = 2 + ((rng() * 5) | 0);
      rect(ctx, sx, y + 7, 2, len, theme === 'waterfall' ? '#2b6a52' : '#2b7a45');
    }
  }
  // deck
  rect(ctx, x, y, w, 8, th.ledge);
  rect(ctx, x, y, w, 2, th.ledgeHi);
  rect(ctx, x, y + 6, w, 2, th.ledgeDark);
  if (theme === 'snow') {
    rect(ctx, x, y, w, 3, '#f2f9ff'); rect(ctx, x, y, w, 1, '#ffffff');
    for (let sx = x + 5; sx < x + w - 4; sx += 16) rect(ctx, sx, y + 3, 8, 1, '#bcd9f0');
  }
  if (theme === 'jungle' || theme === 'waterfall') {
    rect(ctx, x, y, w, 2, theme === 'waterfall' ? '#66b56e' : '#57b85a');
  }
  // segment seams
  for (let sx = x + 8; sx < x + w; sx += 8) rect(ctx, sx, y + 2, 1, 6, th.ledgeDark);
  // end caps
  rect(ctx, x, y, 2, 8, th.ledgeDark); rect(ctx, x + w - 2, y, 2, 8, th.ledgeDark);
}

function drawBridge(ctx, p, th, theme) {
  const { x, y, w } = p;
  // rope rails
  rect(ctx, x, y - 3, w, 1, th.ledgeDark);
  for (let sx = x + 3; sx < x + w; sx += 8) rect(ctx, sx, y - 2, 1, 3, th.ledgeDark);
  // planks
  for (let sx = x; sx < x + w; sx += 8) {
    const pw = Math.min(7, x + w - sx);
    rect(ctx, sx, y, pw, 5, th.bridge);
    rect(ctx, sx, y, pw, 1, th.bridgeHi);
    rect(ctx, sx, y + 4, pw, 1, th.ledgeDark);
    rect(ctx, sx + 3, y + 1, 1, 1, th.rivet);
  }
  if (theme === 'snow') {
    for (let sx = x + 1; sx < x + w - 2; sx += 8) rect(ctx, sx, y, 5, 2, '#f4faff');
  }
  if (theme === 'energy') {
    for (let sx = x + 2; sx < x + w; sx += 12) rect(ctx, sx, y + 5, 6, 1, '#63f2ff');
  }
}

function drawBlock(ctx, p, th, theme, rng) {
  const { x, y, w, h } = p;
  rect(ctx, x, y, w, h, th.line);
  rect(ctx, x + 2, y + 2, w - 4, h - 4, th.block);
  rect(ctx, x + 2, y + 2, w - 4, 3, th.blockHi);
  rect(ctx, x + 2, y + h - 6, w - 4, 4, th.blockDark);
  // rivets
  for (const [rx, ry] of [[x + 4, y + 7], [x + w - 6, y + 7], [x + 4, y + h - 9], [x + w - 6, y + h - 9]]) rect(ctx, rx, ry, 2, 2, th.rivet);
  if (theme === 'jungle' || theme === 'waterfall' || theme === 'base2') {
    // crate X brace
    linePx(ctx, x + 6, y + 8, x + w - 7, y + h - 8, 2, th.blockDark);
    linePx(ctx, x + w - 7, y + 8, x + 6, y + h - 8, 2, th.blockDark);
    rect(ctx, x + 6, y + Math.floor(h / 2) - 1, w - 12, 2, th.blockHi);
  } else if (theme === 'base1' || theme === 'hangar') {
    rect(ctx, x + 6, y + 9, w - 12, h - 20, th.blockDark);
    rect(ctx, x + 8, y + 11, w - 16, h - 24, th.block);
    for (let sx = x + 10; sx < x + w - 10; sx += 8) rect(ctx, sx, y + 14, 4, 2, '#ffcf5a');
  } else if (theme === 'energy') {
    rect(ctx, x + 6, y + 8, w - 12, h - 18, th.blockDark);
    rect(ctx, x + w / 2 - 4, y + h / 2 - 5, 8, 8, '#2dd4de');
    rect(ctx, x + w / 2 - 2, y + h / 2 - 3, 4, 4, '#d6ffff');
  } else if (theme === 'snow') {
    rect(ctx, x + 2, y + 2, w - 4, 4, '#f4faff');
    linePx(ctx, x + 8, y + 10, x + w - 12, y + h - 10, 1, '#3d5a79');
    linePx(ctx, x + 12, y + 10, x + w - 8, y + h - 12, 1, '#3d5a79');
  } else if (theme === 'alien') {
    for (let i = 0; i < 4; i++) {
      const cx = x + 8 + ((rng() * (w - 16)) | 0);
      const cy = y + 8 + ((rng() * (h - 18)) | 0);
      rect(ctx, cx, cy, 3, 3, '#c9f04a');
    }
    linePx(ctx, x + 8, y + h - 10, x + w - 9, y + 12, 2, th.blockDark);
  }
  // top edge highlight
  rect(ctx, x, y, w, 2, th.line);
}

function paintChunk(stage, chunkIndex) {
  const th = themeFor(stage);
  const sx = chunkIndex * CHUNK_W;
  const c = makeCanvas(CHUNK_W, VIEW_H);
  const ctx = c.getContext('2d');
  const x0 = sx - 8;
  const x1 = sx + CHUNK_W + 8;
  for (const p of stage.platforms) {
    if (p.x + p.w < x0 || p.x > x1) continue;
    if (p.y >= VIEW_H + 12) continue;
    ctx.save();
    ctx.translate(-sx, 0);
    const rng = mulberry32((Math.floor(p.x) * 31 + Math.floor(p.y) * 17 + 7) >>> 0);
    if (p.kind === 'ground') drawGround(ctx, p, th, stage.id, rng, sx);
    else if (p.kind === 'ledge') drawLedge(ctx, p, th, stage.id, rng);
    else if (p.kind === 'bridge') drawBridge(ctx, p, th, stage.id);
    else if (p.kind === 'block') drawBlock(ctx, p, th, stage.id, rng);
    ctx.restore();
  }
  return c;
}

export function createTerrainCache() {
  let stageRef = null;
  const chunks = new Map();
  return {
    get(stage, chunkIndex) {
      if (stageRef !== stage) { stageRef = stage; chunks.clear(); }
      let c = chunks.get(chunkIndex);
      if (!c) {
        c = paintChunk(stage, chunkIndex);
        chunks.set(chunkIndex, c);
        if (chunks.size > 24) chunks.delete(chunks.keys().next().value);
      }
      return c;
    },
    reset() { stageRef = null; chunks.clear(); },
  };
}

export function drawTerrain(ctx, stage, cameraX, cache) {
  const first = Math.floor(cameraX / CHUNK_W);
  const last = Math.floor((cameraX + 480) / CHUNK_W);
  for (let ci = first; ci <= last; ci++) {
    if (ci < 0) continue;
    const img = cache.get(stage, ci);
    ctx.drawImage(img, Math.round(ci * CHUNK_W - cameraX), 0);
  }
}

// ---------------------------------------------------------------------------
// Pits / gaps between terrain chunks
// ---------------------------------------------------------------------------

export function drawGaps(ctx, stage, cameraX, time) {
  const th = themeFor(stage);
  const bridged = new Set();
  for (const p of stage.platforms) if (p.kind === 'bridge') bridged.add(p.x);
  for (const g of stage.gaps) {
    if (bridged.has(g.x)) continue;
    const sx = Math.round(g.x - cameraX);
    if (sx + g.w < -4 || sx > 484) continue;
    const top = Math.max(g.leftRow, g.rightRow) * 16 + 4;
    if (top >= VIEW_H) continue;
    rect(ctx, sx, top, g.w, VIEW_H - top, th.gap);
    // waves and glints
    const theme = stage.id;
    for (let y = top + 3; y < VIEW_H; y += 6) {
      const off = Math.sin(time * 2.2 + y * 0.25 + g.index) * 4;
      rect(ctx, sx + 3 + off, y, g.w - 8, 1, th.gapHi);
    }
    if (theme === 'waterfall' || theme === 'jungle') {
      for (let k = 0; k < 3; k++) {
        const fx = sx + 8 + k * 14 + Math.sin(time * 3 + k) * 2;
        rect(ctx, fx, top + 2, 3, VIEW_H - top, 'rgba(200,245,255,0.45)');
      }
    } else if (theme === 'alien' || theme === 'energy') {
      const glow = 0.35 + 0.25 * Math.sin(time * 4 + g.index);
      rect(ctx, sx, top, g.w, 2, `rgba(180,255,90,${glow})`);
      for (let k = 0; k < 5; k++) {
        const bx = sx + 6 + ((k * 11 + time * 9) % (g.w - 12));
        const by = top + 12 + ((k * 17 + time * 22) % Math.max(8, VIEW_H - top - 12));
        rect(ctx, bx, by, 2, 2, th.gapHi);
      }
    } else if (theme === 'snow') {
      for (let k = 0; k < 4; k++) {
        const fx = sx + 6 + k * 11;
        rect(ctx, fx, top + 2 + Math.sin(time * 2 + k) * 2, 3, 8, 'rgba(190,235,255,0.5)');
      }
    } else if (theme === 'base2' || theme === 'hangar') {
      // warning glow at the bottom of the pit
      rect(ctx, sx, VIEW_H - 8, g.w, 8, 'rgba(255,120,50,0.45)');
      rect(ctx, sx, VIEW_H - 4, g.w, 2, '#ffb347');
    }
  }
}

// ---------------------------------------------------------------------------
// Hazards
// ---------------------------------------------------------------------------

export function drawHazards(ctx, stage, cameraX, time) {
  for (const h of stage.hazards) {
    const sx = Math.round(h.x - cameraX);
    if (sx + h.w < -30 || sx > 510) continue;
    const active = isHazardActive(h, time);
    const cyc = (time + (h.phase || 0)) % (h.period || 1);
    const f = Math.sin(time * 18 + h.x) * 0.5 + 0.5;

    if (h.type === 'flame') {
      // vent base
      rect(ctx, sx + h.w / 2 - 8, h.y + h.h - 4, 16, 4, '#2b2b30');
      rect(ctx, sx + h.w / 2 - 5, h.y + h.h - 2, 10, 2, '#5a5a62');
      if (h.visual === 'geyser') rect(ctx, sx + h.w / 2 - 7, h.y + h.h - 3, 14, 3, '#3c5560');
      if (active) {
        // warn glow
        ctx.fillStyle = 'rgba(255,140,40,0.16)';
        ctx.beginPath(); ctx.arc(sx + h.w / 2, h.y + h.h, 22 + f * 5, 0, Math.PI * 2); ctx.fill();
        for (let k = 0; k < 4; k++) {
          const col = h.visual === 'geyser' ? ['#c8f7ff', '#8fe6ff', '#59c7ee', '#e8fdff'][k] : ['#ff6a1a', '#ff9b2e', '#ffd35c', '#fff4c2'][k];
          const phase = time * 11 + k * 1.7 + h.x;
          const hh = h.h * (1 - k * 0.2) * (0.82 + 0.18 * Math.sin(phase));
          const ww = (h.w + 2) * (1 - k * 0.22) + Math.sin(phase * 1.3) * 2;
          const xx = sx + h.w / 2 - ww / 2 + Math.sin(phase) * (k * 1.6);
          rect(ctx, xx, h.y + h.h - hh, ww, hh, col);
        }
        // embers / droplets
        for (let k = 0; k < 3; k++) {
          const py = h.y + ((time * 60 + k * 19 + h.x) % (h.h + 8));
          const px = sx + h.w / 2 + Math.sin(time * 7 + k * 2) * 8;
          rect(ctx, px, py - 4, 2, 2, h.visual === 'geyser' ? '#d6fbff' : '#ffe08a');
        }
      } else {
        // idle embers/smoke
        for (let k = 0; k < 2; k++) {
          const py = h.y + h.h - 8 - ((time * 16 + k * 12) % 18);
          rect(ctx, sx + h.w / 2 - 2 + Math.sin(time * 2 + k) * 3, py, 2, 2, 'rgba(150,150,160,0.35)');
        }
      }
    } else if (h.type === 'spike') {
      const icicle = h.visual === 'icicle';
      rect(ctx, sx, h.y + 5, h.w, 3, icicle ? '#7fa8c9' : '#4c505a');
      rect(ctx, sx, h.y + 5, h.w, 1, icicle ? '#e8f7ff' : '#8a919e');
      for (let k = 0; k < 4; k++) {
        const bx = sx + 2 + k * 5.5;
        ctx.fillStyle = icicle ? (k % 2 ? '#c9eaff' : '#eaf9ff') : '#cfd6e3';
        ctx.beginPath();
        ctx.moveTo(bx, h.y + 6);
        ctx.lineTo(bx + 2.6, h.y - 2 - (k % 2) * 2);
        ctx.lineTo(bx + 5, h.y + 6);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = icicle ? '#8ec7ee' : '#7a8392';
        ctx.fillRect(bx + 3, h.y + 2, 1, 4);
      }
    } else if (h.type === 'acid') {
      // bubbling acid pool
      ctx.fillStyle = 'rgba(170,255,60,0.16)';
      ctx.beginPath(); ctx.ellipse(sx + h.w / 2, h.y + 3, h.w / 2 + 8, 10, 0, 0, Math.PI * 2); ctx.fill();
      rect(ctx, sx, h.y + 1, h.w, h.h - 1, '#71d629');
      rect(ctx, sx, h.y + 1, h.w, 2, '#d7ff4f');
      rect(ctx, sx + 2, h.y + h.h - 2, h.w - 4, 2, '#3b8f1a');
      for (let k = 0; k < 4; k++) {
        const bx = sx + 4 + ((k * 9 + time * 6) % (h.w - 8));
        const by = h.y - 1 - Math.abs(Math.sin(time * 4 + k * 1.7)) * 4;
        rect(ctx, bx, by, 3, 3, '#e9ff8a');
        rect(ctx, bx + 1, by - 1, 1, 1, '#ffffff');
      }
    } else if (h.type === 'shock') {
      // two electrodes
      rect(ctx, sx, h.y + 2, 4, h.h + 4, '#3a4150'); rect(ctx, sx, h.y + 2, 2, 4, '#ffd35c');
      rect(ctx, sx + h.w - 4, h.y + 2, 4, h.h + 4, '#3a4150'); rect(ctx, sx + h.w - 2, h.y + 2, 2, 4, '#ffd35c');
      if (active) {
        ctx.fillStyle = 'rgba(110,220,255,0.14)';
        ctx.fillRect(sx - 4, h.y - 6, h.w + 8, h.h + 10);
        for (let k = 0; k < 2; k++) {
          ctx.strokeStyle = k === 0 ? '#bff6ff' : '#4dd6ff';
          ctx.lineWidth = k === 0 ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(sx + 3, h.y + 5);
          const steps = 5;
          for (let s = 1; s <= steps; s++) {
            const tx = sx + 3 + ((h.w - 6) * s) / steps;
            const ty = s === steps ? h.y + 5 : h.y + 5 + (Math.sin(time * 40 + s * 7 + k + h.x) > 0 ? -1 : 1) * (3 + (s % 2) * 2);
            ctx.lineTo(tx, ty);
          }
          ctx.stroke();
        }
      } else {
        rect(ctx, sx + h.w / 2, h.y + 5, 2, 2, 'rgba(120,220,255,0.4)');
      }
    } else if (h.type === 'laser') {
      const ice = h.visual === 'ice';
      const yTop = Math.round(h.y);
      const yBot = Math.round(h.y + h.h);
      // emitter pods top & bottom
      for (const yy of [yTop - 3, yBot - 3]) {
        rect(ctx, sx - 5, yy, 16, 6, '#2f3542');
        rect(ctx, sx - 3, yy + 1, 12, 2, ice ? '#9fe6ff' : '#ff9a8a');
        rect(ctx, sx - 1, yy + 2, 8, 2, active ? '#ffffff' : '#8c94a6');
      }
      if (active) {
        const glow = ice ? 'rgba(110,220,255,0.22)' : 'rgba(255,70,70,0.22)';
        const core = ice ? '#e8fbff' : '#fff2f2';
        const mid = ice ? '#7de3ff' : '#ff6b6b';
        const edge = ice ? '#2a9fdc' : '#c92626';
        ctx.fillStyle = glow; ctx.fillRect(sx - 6, yTop, 18, yBot - yTop);
        rect(ctx, sx - 3, yTop, 12, yBot - yTop, mid);
        rect(ctx, sx - 1, yTop, 8, yBot - yTop, edge);
        rect(ctx, sx, yTop, 6, yBot - yTop, mid);
        rect(ctx, sx + 1, yTop, 4, yBot - yTop, core);
        const flick = 1 + Math.sin(time * 34 + h.x) * 1.5;
        rect(ctx, sx - 3, yTop, 12, Math.max(2, 6 * flick), core);
        for (let k = 0; k < 3; k++) {
          const py = yTop + ((time * 90 + k * 40 + h.x) % (yBot - yTop));
          rect(ctx, sx - 5, py, 16, 2, mid);
        }
      } else {
        rect(ctx, sx + 2, yTop, 2, yBot - yTop, ice ? 'rgba(140,220,255,0.22)' : 'rgba(255,100,100,0.22)');
        for (let yy = yTop + 8; yy < yBot; yy += 14) rect(ctx, sx + 2, yy, 2, 3, ice ? 'rgba(160,230,255,0.5)' : 'rgba(255,120,110,0.5)');
      }
      // countdown pips above top emitter when about to fire
      if (!active && h.period > 2) {
        const remain = h.period - cyc;
        if (remain < 0.7) {
          const blink = Math.sin(time * 30) > 0;
          if (blink) rect(ctx, sx + 2, yTop - 10, 2, 5, ice ? '#9fe6ff' : '#ff5a4a');
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Pickups
// ---------------------------------------------------------------------------

export function drawPickup(ctx, pk, time, camX) {
  const id = pk[0], key = pk[1], wx = pk[2], wy = pk[3];
  const x = Math.round(wx - camX);
  if (x < -30 || x > 510) return;
  const info = PICKUP_INFO[key] || PICKUP_INFO.R;
  const y = Math.round(wy + Math.sin(time * 4 + id) * 1.5);
  const pulse = 0.5 + 0.5 * Math.sin(time * 7 + id);
  // halo
  ctx.fillStyle = info.color;
  ctx.globalAlpha = 0.10 + pulse * 0.10;
  ctx.beginPath(); ctx.arc(x + 9, y + 9, 15 + pulse * 2, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  // capsule
  rect(ctx, x - 1, y - 1, 20, 20, '#10131c');
  rect(ctx, x, y, 18, 18, info.color);
  rect(ctx, x + 1, y + 1, 16, 16, '#16202f');
  rect(ctx, x + 2, y + 2, 14, 3, info.color);
  rect(ctx, x + 2, y + 13, 14, 3, 'rgba(0,0,0,0.35)');
  // corner glints
  rect(ctx, x + 1, y + 1, 2, 2, '#ffffff');
  rect(ctx, x + 15, y + 15, 2, 2, '#ffffff');
  // letter
  const label = key === 'U' ? 'U' : key;
  drawPixelText(ctx, label, x + 9 - textWidth(label, 2) / 2, y + 5, { color: key === 'M' ? '#ffffff' : info.color, scale: 2, shadow: true });
  if (pulse > 0.7) rect(ctx, x + 14, y + 2, 1, 3, '#ffffff');
}
