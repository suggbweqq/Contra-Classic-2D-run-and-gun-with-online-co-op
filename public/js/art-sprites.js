// Original pixel art, generated procedurally at runtime (no copyrighted assets).
// Font atlas + player/enemy sprite builders. Everything is rendered once to
// small offscreen canvases, then blitted with drawImage for speed.

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  return c;
}

export function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function linePx(ctx, x1, y1, x2, y2, thick, color) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  ctx.fillStyle = color;
  const off = Math.floor((thick - 1) / 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    ctx.fillRect(Math.round(x1 + dx * t) - off, Math.round(y1 + dy * t) - off, thick, thick);
  }
}

// ---------------------------------------------------------------------------
// 5x7 pixel font
// ---------------------------------------------------------------------------

const FONT_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?-+/%\'"()<>=_*#@';
const FONT_DATA = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11], B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e], D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f], F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f], H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e], J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11], L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11], N: [0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e], P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d], R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e], T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e], V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11], X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04], Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  0: [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e], 1: [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  2: [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f], 3: [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  4: [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02], 5: [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  6: [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e], 7: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  8: [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e], 9: [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  '.': [0, 0, 0, 0, 0, 0x0c, 0x0c], ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  ':': [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0], ';': [0, 0x0c, 0x0c, 0, 0x0c, 0x04, 0x08],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04], '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04],
  '-': [0, 0, 0, 0x1f, 0, 0, 0], '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10], '%': [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
  "'": [0x04, 0x04, 0x08, 0, 0, 0, 0], '"': [0x0a, 0x0a, 0, 0, 0, 0, 0],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02], ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02], '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
  '=': [0, 0, 0x1f, 0, 0x1f, 0, 0], '_': [0, 0, 0, 0, 0, 0, 0x1f],
  '*': [0, 0x04, 0x15, 0x0e, 0x15, 0x04, 0], '#': [0x0a, 0x0a, 0x1f, 0x0a, 0x1f, 0x0a, 0x0a],
  '@': [0x0e, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0e],
};

const atlasCache = new Map();
const ATLAS_COLS = 16;
const FONT_ROWS = 8;

function buildAtlas(color) {
  const rows = Math.ceil(FONT_CHARS.length / ATLAS_COLS);
  const c = makeCanvas(ATLAS_COLS * 6, rows * FONT_ROWS);
  const x = c.getContext('2d');
  x.fillStyle = color;
  for (let i = 0; i < FONT_CHARS.length; i++) {
    const data = FONT_DATA[FONT_CHARS[i]];
    if (!data) continue;
    const ox = (i % ATLAS_COLS) * 6;
    const oy = Math.floor(i / ATLAS_COLS) * FONT_ROWS;
    for (let r = 0; r < 7; r++) {
      const bits = data[r];
      for (let b = 0; b < 5; b++) {
        if (bits & (1 << (4 - b))) x.fillRect(ox + b, oy + r, 1, 1);
      }
    }
  }
  return c;
}

export function textWidth(text, scale = 1) {
  return Math.max(0, String(text).length * 6 * scale - scale);
}

export function drawPixelText(ctx, text, x, y, opts = {}) {
  const str = String(text == null ? '' : text).toUpperCase();
  const scale = opts.scale || 1;
  const color = opts.color || '#ffffff';
  let atlas = atlasCache.get(color);
  if (!atlas) { atlas = buildAtlas(color); atlasCache.set(color, atlas); }
  const align = opts.align || 'left';
  let sx = Math.round(x);
  if (align === 'center') sx = Math.round(x - textWidth(str, scale) / 2);
  else if (align === 'right') sx = Math.round(x - textWidth(str, scale));
  let sy = Math.round(y);
  if (opts.shadow) {
    drawRaw(ctx, atlas, str, sx + scale, sy + scale, scale, 0, 0, 0, 0.75);
  }
  drawRaw(ctx, atlas, str, sx, sy, scale);
}

function drawRaw(ctx, atlas, str, sx, sy, scale, ro = 0, go = 0, bo = 0, alpha = 1) {
  const prevAlpha = ctx.globalAlpha;
  if (alpha !== 1) ctx.globalAlpha = alpha;
  // Optional dark outline pass makes text readable over busy backgrounds.
  for (let i = 0; i < str.length; i++) {
    let ch = str[i];
    if (ch === 'X') ch = 'X';
    let idx = FONT_CHARS.indexOf(ch);
    if (idx < 0) idx = FONT_CHARS.indexOf('?');
    if (idx <= 0) continue;
    const col = idx % ATLAS_COLS;
    const row = Math.floor(idx / ATLAS_COLS);
    ctx.drawImage(
      atlas, col * 6, row * FONT_ROWS, 5, 7,
      Math.round(sx + i * 6 * scale), Math.round(sy), 5 * scale, 7 * scale,
    );
  }
  if (alpha !== 1) ctx.globalAlpha = prevAlpha;
}

// ---------------------------------------------------------------------------
// Palette helpers
// ---------------------------------------------------------------------------

const SKIN = '#f0b27a';
const SKIN_LIGHT = '#ffd29c';
const SKIN_SHADE = '#c88552';
const HAIR = '#2b1710';
const BOOT = '#4a2e1e';
const BOOT_LIGHT = '#7a4a2c';
const GUN = '#3a3f4c';
const GUN_LIGHT = '#a9b2c4';
const WHITE = '#f4f7ff';

// ---------------------------------------------------------------------------
// Player sprites (Bill & Lance)
// ---------------------------------------------------------------------------

function drawLeg(ctx, hipX, hipY, kneeX, kneeY, footX, footY, pal, toe = 3) {
  linePx(ctx, hipX, hipY, kneeX, kneeY, 4, pal.accent);
  linePx(ctx, hipX, hipY + 1, kneeX, kneeY, 2, pal.accentDark);
  linePx(ctx, kneeX, kneeY, footX, footY, 3, pal.accent);
  // boot
  rect(ctx, footX - 2, footY, 6 + toe, 4, BOOT);
  rect(ctx, footX - 2, footY, 4, 1, BOOT_LIGHT);
  rect(ctx, footX + 2, footY + 3, 2 + toe, 1, '#2a1810');
}

function drawPlayerHead(ctx, pal) {
  // Bandana tails streaming behind the head.
  linePx(ctx, 12, 6, 7, 4, 2, pal.accent);
  linePx(ctx, 12, 7, 8, 9, 2, pal.accentDark);
  rect(ctx, 7, 4, 3, 1, pal.accentLight);
  // hair & skull
  rect(ctx, 12, 4, 6, 2, HAIR);
  rect(ctx, 11, 5, 2, 5, HAIR);
  // face
  rect(ctx, 14, 8, 6, 4, SKIN);
  rect(ctx, 15, 11, 5, 1, SKIN_SHADE);
  rect(ctx, 19, 8, 1, 3, SKIN_LIGHT);
  rect(ctx, 17, 9, 2, 1, '#3a1c10');
  rect(ctx, 18, 9, 1, 2, '#24110a');
  rect(ctx, 20, 10, 1, 1, SKIN_SHADE);
  // bandana
  rect(ctx, 11, 6, 9, 2, pal.accent);
  rect(ctx, 13, 6, 3, 1, pal.accentLight);
  rect(ctx, 11, 7, 2, 2, pal.accentDark);
  rect(ctx, 11, 6, 2, 2, pal.accent);
}

function drawPlayerTorso(ctx, pal) {
  // neck & shoulders
  rect(ctx, 14, 12, 4, 2, SKIN_SHADE);
  rect(ctx, 11, 13, 10, 3, SKIN);
  rect(ctx, 12, 15, 9, 5, SKIN);
  rect(ctx, 13, 20, 7, 1, SKIN_SHADE);
  // shading and muscles
  rect(ctx, 11, 14, 2, 6, SKIN_SHADE);
  rect(ctx, 13, 16, 1, 3, SKIN_SHADE);
  rect(ctx, 16, 16, 1, 2, SKIN_SHADE);
  rect(ctx, 19, 15, 2, 3, SKIN_LIGHT);
  // cross strap
  linePx(ctx, 20, 13, 13, 20, 1, '#4b3222');
  // belt
  rect(ctx, 12, 20, 9, 2, pal.accentDark);
  rect(ctx, 15, 20, 2, 2, '#f2c14e');
}

function drawRifleH(ctx, pal, offsetY = 0) {
  const y = offsetY;
  rect(ctx, 16, 14 + y, 4, 3, '#6b4b2f');
  rect(ctx, 16, 14 + y, 4, 1, '#9a7245');
  rect(ctx, 20, 13 + y, 9, 3, GUN);
  rect(ctx, 21, 13 + y, 6, 1, GUN_LIGHT);
  rect(ctx, 29, 14 + y, 3, 2, '#727b8e');
  rect(ctx, 31, 13 + y, 1, 3, '#cdd6e6');
  rect(ctx, 24, 16 + y, 2, 2, GUN);
}

function buildUpper(pal, pose) {
  const c = makeCanvas(32, 32);
  const x = c.getContext('2d');
  if (pose === 'right') {
    // back arm
    linePx(x, 15, 15, 18, 17, 2, SKIN_SHADE);
    linePx(x, 18, 17, 22, 15, 2, SKIN);
    drawPlayerHead(x, pal);
    drawPlayerTorso(x, pal);
    drawRifleH(x, pal);
    // front arm over the rifle
    linePx(x, 20, 15, 23, 17, 2, SKIN);
    linePx(x, 23, 17, 26, 15, 2, SKIN);
    rect(x, 25, 14, 2, 2, pal.accent);
    rect(x, 17, 14, 2, 2, SKIN_LIGHT);
  } else if (pose === 'up') {
    linePx(x, 15, 15, 17, 12, 2, SKIN_SHADE);
    linePx(x, 17, 12, 19, 10, 2, SKIN);
    drawPlayerHead(x, pal);
    drawPlayerTorso(x, pal);
    // vertical rifle
    rect(x, 17, 11, 4, 4, '#6b4b2f');
    rect(x, 18, 4, 3, 8, GUN);
    rect(x, 18, 4, 1, 8, GUN_LIGHT);
    rect(x, 17, 0, 5, 3, '#7c8699');
    rect(x, 18, 0, 3, 1, '#d6deee');
    rect(x, 21, 8, 2, 3, GUN);
    linePx(x, 20, 15, 23, 12, 2, SKIN);
    linePx(x, 23, 12, 21, 9, 2, SKIN);
    rect(x, 20, 8, 2, 2, pal.accent);
  } else {
    // diagonal up (classic 45 degree aim)
    linePx(x, 15, 15, 18, 14, 2, SKIN_SHADE);
    linePx(x, 18, 14, 21, 13, 2, SKIN);
    drawPlayerHead(x, pal);
    drawPlayerTorso(x, pal);
    linePx(x, 18, 16, 31, 3, 3, GUN);
    linePx(x, 19, 14, 30, 4, 1, GUN_LIGHT);
    rect(x, 16, 15, 3, 4, '#6b4b2f');
    rect(x, 29, 2, 3, 3, '#d6deee');
    rect(x, 23, 13, 2, 3, GUN);
    linePx(x, 20, 15, 23, 13, 2, SKIN);
    linePx(x, 23, 13, 26, 10, 2, SKIN);
    rect(x, 25, 9, 2, 2, pal.accent);
  }
  return c;
}

function buildProne(pal) {
  const c = makeCanvas(36, 22);
  const x = c.getContext('2d');
  // bandana tails
  linePx(x, 25, 8, 21, 5, 2, pal.accent);
  linePx(x, 25, 9, 21, 10, 2, pal.accentDark);
  // legs stretched to the left
  linePx(x, 15, 15, 7, 16, 4, pal.accentDark);
  linePx(x, 15, 13, 8, 12, 4, pal.accent);
  rect(x, 2, 11, 7, 4, BOOT);
  rect(x, 2, 11, 5, 1, BOOT_LIGHT);
  rect(x, 1, 15, 7, 4, BOOT);
  rect(x, 1, 15, 5, 1, BOOT_LIGHT);
  // torso lying horizontally
  rect(x, 14, 10, 11, 8, SKIN);
  rect(x, 14, 16, 11, 2, SKIN_SHADE);
  rect(x, 17, 11, 5, 2, SKIN_LIGHT);
  rect(x, 15, 10, 2, 8, pal.accentDark);
  rect(x, 15, 10, 3, 3, pal.accent);
  // head
  rect(x, 25, 6, 7, 7, SKIN);
  rect(x, 25, 5, 6, 2, HAIR);
  rect(x, 25, 5, 7, 2, pal.accent);
  rect(x, 26, 5, 3, 1, pal.accentLight);
  rect(x, 25, 10, 6, 1, SKIN_SHADE);
  rect(x, 29, 8, 1, 2, '#24110a');
  rect(x, 31, 9, 1, 1, SKIN_SHADE);
  // rifle
  rect(x, 22, 9, 4, 3, '#6b4b2f');
  rect(x, 26, 8, 7, 3, GUN);
  rect(x, 27, 8, 5, 1, GUN_LIGHT);
  rect(x, 33, 9, 2, 2, '#cdd6e6');
  // supporting arm
  linePx(x, 21, 13, 26, 15, 2, SKIN);
  linePx(x, 26, 15, 29, 11, 2, SKIN);
  rect(x, 28, 10, 2, 2, pal.accent);
  return c;
}

function buildTucked(pal) {
  const c = makeCanvas(20, 20);
  const x = c.getContext('2d');
  // tails
  linePx(x, 8, 7, 2, 5, 2, pal.accent);
  linePx(x, 8, 8, 3, 11, 2, pal.accentDark);
  // tucked legs
  linePx(x, 9, 12, 4, 14, 3, pal.accent);
  linePx(x, 4, 14, 8, 17, 3, pal.accentDark);
  rect(x, 2, 15, 6, 3, BOOT);
  // torso
  rect(x, 7, 9, 8, 5, SKIN);
  rect(x, 7, 12, 8, 2, SKIN_SHADE);
  rect(x, 9, 10, 4, 2, SKIN_LIGHT);
  // head
  rect(x, 9, 4, 6, 5, SKIN);
  rect(x, 9, 3, 6, 2, HAIR);
  rect(x, 9, 4, 7, 2, pal.accent);
  rect(x, 10, 4, 2, 1, pal.accentLight);
  rect(x, 13, 6, 1, 2, '#24110a');
  rect(x, 8, 8, 2, 2, SKIN_SHADE);
  // rifle across the knees
  rect(x, 10, 12, 8, 2, GUN);
  rect(x, 11, 12, 5, 1, GUN_LIGHT);
  rect(x, 18, 12, 2, 2, '#cdd6e6');
  // arm
  linePx(x, 13, 11, 15, 14, 2, SKIN);
  return c;
}

function rotate90(src) {
  const w = src.width;
  const h = src.height;
  const out = makeCanvas(h, w);
  const sx = src.getContext('2d').getImageData(0, 0, w, h);
  const ox = out.getContext('2d');
  const img = ox.createImageData(h, w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const dx = h - 1 - y;
      const dy = x;
      const di = (dy * h + dx) * 4;
      img.data[di] = sx.data[si];
      img.data[di + 1] = sx.data[si + 1];
      img.data[di + 2] = sx.data[si + 2];
      img.data[di + 3] = sx.data[si + 3];
    }
  }
  ox.putImageData(img, 0, 0);
  return out;
}

export function buildPlayerSprites(colors) {
  const pal = colors;
  const upper = {
    right: buildUpper(pal, 'right'),
    up: buildUpper(pal, 'up'),
    diag: buildUpper(pal, 'diag'),
  };

  // Legs animated frames.
  const legFrames = [
    // idle
    [[14, 22, 13, 25, 13, 28, 3], [18, 22, 19, 25, 19, 28, 3]],
    // run 0 - full stride
    [[18, 22, 22, 25, 24, 27, 2], [14, 22, 10, 25, 8, 28, 3]],
    // run 1 - passing
    [[18, 22, 21, 25, 20, 26, 2], [14, 22, 13, 25, 14, 28, 3]],
    // run 2 - opposite stride
    [[14, 22, 10, 25, 7, 27, 2], [18, 22, 22, 25, 24, 28, 3]],
    // run 3 - passing
    [[14, 22, 12, 25, 11, 26, 2], [18, 22, 18, 25, 18, 28, 3]],
  ];

  function compose(legSpec, upCanvas) {
    const c = makeCanvas(32, 32);
    const x = c.getContext('2d');
    // Draw the leg further back first.
    const sorted = [...legSpec].sort((a, b) => a[4] - b[4]);
    for (const l of sorted) drawLeg(x, l[0], l[1], l[2], l[3], l[4], l[5], pal, l[6]);
    x.drawImage(upCanvas, 0, 0);
    return c;
  }

  const idle = compose(legFrames[0], upper.right);
  const run = [1, 2, 3, 4].map((i) => compose(legFrames[i], upper.right));
  const runUp = [1, 2, 3, 4].map((i) => compose(legFrames[i], upper.up));
  const runDiag = [1, 2, 3, 4].map((i) => compose(legFrames[i], upper.diag));
  const jump = [];
  let rot = buildTucked(pal);
  for (let i = 0; i < 4; i++) {
    jump.push(rot);
    rot = rotate90(rot);
  }
  return {
    idle,
    run,
    upper,
    runUp,
    runDiag,
    prone: buildProne(pal),
    jump,
    aimUp: compose(legFrames[0], upper.up),
    aimDiag: compose(legFrames[0], upper.diag),
  };
}

// ---------------------------------------------------------------------------
// Enemy humanoids & machines
// ---------------------------------------------------------------------------

function buildSoldierFrames(pal, opts = {}) {
  const W = 28;
  const H = 30;
  const cx = 14;
  const frames = {};

  function leg(x, hipX, hipY, kneeX, kneeY, footX, footY, color, dark) {
    linePx(x, hipX, hipY, kneeX, kneeY, 4, color);
    linePx(x, hipX, hipY + 1, kneeX, kneeY, 2, dark);
    linePx(x, kneeX, kneeY, footX, footY, 3, color);
    rect(x, footX - 2, footY, 7, 3, '#2b211c');
    rect(x, footX - 2, footY, 4, 1, '#574235');
  }

  function upper(x, gunPose) {
    // torso
    rect(x, cx - 5, 12, 10, 3, pal.uniform);
    rect(x, cx - 4, 15, 8, 6, pal.uniform);
    rect(x, cx - 5, 14, 2, 6, pal.dark);
    rect(x, cx - 4, 18, 8, 2, pal.dark);
    rect(x, cx - 1, 18, 2, 2, '#e6b84a');
    // backpack
    rect(x, cx - 8, 12, 3, 6, pal.pack || '#59452e');
    // head
    rect(x, cx - 3, 6, 7, 5, SKIN);
    rect(x, cx - 3, 5, 7, 3, pal.helmet || pal.dark);
    rect(x, cx - 4, 7, 2, 3, pal.helmet || pal.dark);
    rect(x, cx - 1, 5, 3, 1, pal.light || pal.uniform);
    rect(x, cx + 1, 8, 2, 1, '#2a140c');
    rect(x, cx + 2, 9, 1, 2, '#2a140c');
    rect(x, cx - 2, 10, 5, 1, SKIN_SHADE);
    // arms + rifle
    if (gunPose === 'shoot') {
      linePx(x, cx + 2, 14, cx + 6, 16, 2, pal.dark);
      linePx(x, cx + 6, 16, cx + 10, 15, 2, SKIN);
      rect(x, cx + 2, 13, 5, 2, '#6b4b2f');
      rect(x, cx + 6, 13, 8, 2, GUN);
      rect(x, cx + 7, 13, 5, 1, GUN_LIGHT);
      rect(x, cx + 14, 13, 2, 1, '#d6deee');
      linePx(x, cx + 1, 15, cx + 5, 17, 2, pal.uniform);
      linePx(x, cx + 5, 17, cx + 9, 15, 2, SKIN);
    } else {
      linePx(x, cx + 1, 14, cx + 5, 16, 2, pal.dark);
      linePx(x, cx + 5, 16, cx + 8, 14, 2, SKIN);
      linePx(x, cx + 9, 15, cx + 13, 12, 2, GUN);
      linePx(x, cx + 9, 14, cx + 13, 11, 1, GUN_LIGHT);
      rect(x, cx + 7, 14, 4, 2, '#6b4b2f');
      linePx(x, cx + 2, 15, cx + 6, 17, 2, pal.uniform);
    }
  }

  function make(legs, gunPose, bob = 0) {
    const c = makeCanvas(W, H);
    const x = c.getContext('2d');
    for (const l of legs) leg(x, l[0], l[1] + bob, l[2], l[3] + bob, l[4], l[5] + bob, pal.uniform, pal.dark);
    x.save();
    x.translate(0, bob);
    upper(x, gunPose);
    x.restore();
    return c;
  }

  frames.idle = make([
    [cx - 2, 21, cx - 3, 24, cx - 3, 27],
    [cx + 2, 21, cx + 3, 24, cx + 3, 27],
  ], 'run');
  frames.run0 = make([
    [cx + 2, 21, cx + 5, 24, cx + 8, 27],
    [cx - 2, 21, cx - 5, 24, cx - 8, 27],
  ], 'run');
  frames.run1 = make([
    [cx + 2, 21, cx + 4, 24, cx + 3, 25],
    [cx - 2, 21, cx - 3, 24, cx - 2, 27],
  ], 'run');
  frames.shoot = make([
    [cx - 2, 21, cx - 3, 24, cx - 4, 27],
    [cx + 2, 21, cx + 3, 24, cx + 4, 27],
  ], 'shoot');
  return frames;
}

function buildTurretFrames() {
  const frames = [];
  const W = 30;
  const H = 28;
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const c = makeCanvas(W, H);
    const x = c.getContext('2d');
    const cx = 15;
    const cy = 15;
    // base
    rect(x, cx - 10, 20, 20, 7, '#4a4f5c');
    rect(x, cx - 8, 18, 16, 3, '#70788c');
    rect(x, cx - 11, 25, 22, 3, '#2b2f3a');
    rect(x, cx - 6, 26, 12, 1, '#aab3c5');
    rect(x, cx - 3, 22, 6, 2, '#f2c14e');
    // dome
    rect(x, cx - 8, 12, 16, 7, '#5c6475');
    rect(x, cx - 6, 10, 12, 3, '#8e98ad');
    rect(x, cx - 3, 9, 6, 2, '#c3ccdd');
    rect(x, cx - 8, 16, 16, 2, '#363b47');
    // barrel
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const bx = cx + dx * 4;
    const by = cy + dy * 4;
    const ex = cx + dx * 15;
    const ey = cy + dy * 14;
    linePx(x, bx, by, ex, ey, 5, '#2f333d');
    linePx(x, bx, by - 1, ex, ey - 1, 2, '#9aa4b8');
    rect(x, Math.round(ex) - 2, Math.round(ey) - 2, 4, 4, '#d6deee');
    // pivot
    rect(x, cx - 4, cy - 4, 8, 8, '#70788c');
    rect(x, cx - 2, cy - 2, 4, 4, '#f2c14e');
    frames.push(c);
  }
  return frames;
}

function buildFlyerFrames() {
  const frames = [];
  for (let f = 0; f < 2; f++) {
    const c = makeCanvas(28, 22);
    const x = c.getContext('2d');
    // rotor blade
    const rw = f === 0 ? 22 : 12;
    rect(x, 14 - Math.floor(rw / 2), 1, rw, 2, '#aab3c5');
    rect(x, 13, 2, 2, 5, '#555c6c');
    // tail (facing left, so tail points right)
    rect(x, 20, 10, 7, 3, '#8c2c25');
    rect(x, 25, 6, 2, 5, '#c9463a');
    // body
    rect(x, 5, 7, 16, 8, '#c9463a');
    rect(x, 7, 6, 11, 2, '#f0785e');
    rect(x, 8, 14, 11, 2, '#7c1f19');
    // cockpit
    rect(x, 5, 9, 6, 4, '#7de3ff');
    rect(x, 6, 9, 3, 1, '#e8fbff');
    rect(x, 4, 10, 2, 2, '#3b6f96');
    // skids + gun
    rect(x, 8, 17, 12, 1, '#3a3f4c');
    rect(x, 10, 16, 1, 2, '#3a3f4c');
    rect(x, 18, 16, 1, 2, '#3a3f4c');
    rect(x, 5, 16, 3, 2, '#3a3f4c');
    // markings
    rect(x, 14, 10, 2, 2, '#ffe36a');
    frames.push(c);
  }
  return frames;
}

function buildPodFrames() {
  const frames = [];
  for (let f = 0; f < 2; f++) {
    const c = makeCanvas(22, 22);
    const x = c.getContext('2d');
    // fins
    rect(x, 0, 8, 4, 6, '#4a5568');
    rect(x, 18, 8, 4, 6, '#4a5568');
    rect(x, 3, 4, 3, 4, '#6f7d92');
    rect(x, 16, 14, 3, 4, '#6f7d92');
    // capsule body
    rect(x, 3, 5, 16, 12, '#7b879b');
    rect(x, 5, 3, 12, 2, '#c3ccdd');
    rect(x, 2, 8, 2, 6, '#3a4252');
    rect(x, 18, 8, 2, 6, '#3a4252');
    rect(x, 5, 15, 12, 3, '#3a4252');
    rect(x, 6, 6, 3, 2, '#e3e9f5');
    // eye / core
    rect(x, 8, 7, 6, 6, f === 0 ? '#ff5b4a' : '#ffd84a');
    rect(x, 9, 8, 4, 2, '#fff4c2');
    rect(x, 9, 11, 4, 1, '#a3261c');
    // rivets
    rect(x, 5, 13, 1, 1, '#d6deee');
    rect(x, 16, 13, 1, 1, '#d6deee');
    frames.push(c);
  }
  return frames;
}

function buildAlienFrames() {
  const frames = [];
  for (let f = 0; f < 2; f++) {
    const c = makeCanvas(28, 20);
    const x = c.getContext('2d');
    const lift = f * 1;
    // back legs
    linePx(x, 11, 11, 6, 15 - lift, 2, '#5b1f6e');
    linePx(x, 11, 11, 2, 17, 2, '#7a2b8f');
    linePx(x, 16, 11, 22, 14 + lift, 2, '#7a2b8f');
    linePx(x, 16, 12, 26, 17, 2, '#5b1f6e');
    // body
    rect(x, 7, 6, 13, 9, '#8b2f9e');
    rect(x, 9, 4, 9, 3, '#b64bd0');
    rect(x, 8, 13, 11, 3, '#541a63');
    rect(x, 11, 6, 4, 2, '#e17cf5');
    // head / maw
    rect(x, 17, 7, 8, 7, '#a238b8');
    rect(x, 21, 9, 4, 4, '#2d0d36');
    rect(x, 22, 10, 1, 2, '#f4f7ff');
    rect(x, 24, 10, 1, 2, '#f4f7ff');
    // glowing eye
    rect(x, 18, 6, 4, 3, '#d7ff4f');
    rect(x, 19, 6, 2, 2, '#f8ffd6');
    // spines
    rect(x, 9, 2, 2, 3, '#d7ff4f');
    rect(x, 13, 3, 2, 2, '#8fe02e');
    frames.push(c);
  }
  return frames;
}

function buildHopperFrames() {
  const frames = [];
  for (let f = 0; f < 2; f++) {
    const c = makeCanvas(22, 26);
    const x = c.getContext('2d');
    // spring / legs
    if (f === 0) {
      rect(x, 7, 18, 2, 5, '#3c8f5a');
      rect(x, 13, 18, 2, 5, '#3c8f5a');
      rect(x, 5, 22, 5, 2, '#3a3f4c');
      rect(x, 12, 22, 5, 2, '#3a3f4c');
    } else {
      linePx(x, 7, 16, 4, 22, 2, '#3c8f5a');
      linePx(x, 14, 16, 17, 23, 2, '#3c8f5a');
      rect(x, 2, 22, 5, 2, '#3a3f4c');
      rect(x, 16, 23, 5, 2, '#3a3f4c');
    }
    // body (facing right)
    rect(x, 5, 9, 12, 9, '#2f8f60');
    rect(x, 7, 7, 8, 3, '#5bcf8a');
    rect(x, 4, 13, 2, 4, '#1e5d3e');
    rect(x, 6, 16, 9, 2, '#1e5d3e');
    // head + visor
    rect(x, 12, 5, 7, 6, '#3caa74');
    rect(x, 14, 7, 5, 2, '#ffdf4f');
    rect(x, 16, 7, 2, 1, '#fffbdc');
    rect(x, 11, 4, 6, 2, '#7fe0a6');
    // gun
    rect(x, 17, 12, 5, 2, '#333846');
    rect(x, 20, 12, 2, 1, '#c8d1e2');
    frames.push(c);
  }
  return frames;
}

export function buildEnemySprites() {
  const soldierRed = { uniform: '#c23a2e', dark: '#7d1d1a', helmet: '#8e2a22', light: '#f0695a', pack: '#4f3a28' };
  const commandoDark = { uniform: '#3f4d63', dark: '#222b3b', helmet: '#252c3a', light: '#7a8aa6', pack: '#5a3b2a' };
  const gunnerBlue = { uniform: '#4c5f83', dark: '#2c3852', helmet: '#2f3c58', light: '#8ea5cf', pack: '#5a4632' };
  const hopperGreen = { uniform: '#2f8f60', dark: '#1e5d3e', helmet: '#5bcf8a', light: '#a5f2c4', pack: '#3a3f4c' };
  return {
    soldier: buildSoldierFrames(soldierRed),
    commando: buildSoldierFrames(commandoDark, { heavy: true }),
    gunner: buildSoldierFrames(gunnerBlue),
    hopper: buildHopperFrames(),
    alien: buildAlienFrames(),
    flyer: buildFlyerFrames(),
    pod: buildPodFrames(),
    turret: buildTurretFrames(),
    // palette variants used by stages for visual variety
    variants: {
      base: buildSoldierFrames({ uniform: '#56647d', dark: '#2d3648', helmet: '#343e52', light: '#9cb0d6', pack: '#4a3a2a' }),
      snow: buildSoldierFrames({ uniform: '#c9d6ea', dark: '#6a7fa0', helmet: '#eef4ff', light: '#ffffff', pack: '#5a6a86' }),
      energy: buildSoldierFrames({ uniform: '#2f8f8f', dark: '#164c54', helmet: '#3fc9c9', light: '#a5ffff', pack: '#3a3f4c' }),
      alien: buildSoldierFrames({ uniform: '#7b3d9c', dark: '#3f1c58', helmet: '#a56ac2', light: '#e0a2ff', pack: '#4f2a2a' }),
      hangar: buildSoldierFrames({ uniform: '#6a6f55', dark: '#34382b', helmet: '#4f5442', light: '#aab08c', pack: '#4a3a2a' }),
    },
    hopperGreen,
  };
}

export function makeFlashCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

export const COLORS = { SKIN, SKIN_LIGHT, SKIN_SHADE, HAIR, BOOT, BOOT_LIGHT, GUN, GUN_LIGHT, WHITE };
