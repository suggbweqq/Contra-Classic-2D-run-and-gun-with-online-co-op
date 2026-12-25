// Procedural pixel-art backgrounds for all 8 stages + the title scene.
// Static parallax layers are rendered once per stage; animated accents are
// drawn each frame by drawBackgroundFx.

import { makeCanvas, rect, linePx, drawPixelText } from './art-sprites.js';
import { mulberry32 } from '../shared/constants.js';

const BG_W = 480;
const BG_H = 270;

function bands(ctx, colors, y0 = 0, y1 = BG_H) {
  const h = (y1 - y0) / colors.length;
  for (let i = 0; i < colors.length; i++) rect(ctx, 0, Math.floor(y0 + i * h), BG_W, Math.ceil(h) + 1, colors[i]);
}

function stars(ctx, seed, count, maxY, colors = ['#ffffff', '#b9c7ff', '#ffe9b0']) {
  const r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = Math.floor(r() * BG_W);
    const y = Math.floor(r() * maxY);
    const c = colors[Math.floor(r() * colors.length)];
    ctx.fillStyle = c;
    const s = r() < 0.18 ? 2 : 1;
    ctx.fillRect(x, y, s, s);
    if (s === 2) { ctx.fillRect(x - 1, y + 1, 1, 1); ctx.fillRect(x + 2, y + 1, 1, 1); }
  }
}

function ridge(ctx, seed, baseY, amp, color, step = 8, detail = 0) {
  const r = mulberry32(seed);
  const pts = [];
  let y = baseY;
  for (let x = -step; x <= BG_W + step; x += step) {
    y += (r() - 0.5) * amp;
    y = Math.max(baseY - amp * 2.2, Math.min(baseY + amp * 1.3, y));
    pts.push([x, Math.round(y)]);
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-step, BG_H);
  for (const [px, py] of pts) ctx.lineTo(px, py);
  ctx.lineTo(BG_W + step, BG_H);
  ctx.closePath();
  ctx.fill();
  if (detail) {
    // Light faces on the right side of peaks.
    ctx.fillStyle = detail;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i];
      if (py < pts[i - 1][1] && py <= pts[i + 1][1]) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + step * 1.4, py + step * 2.2);
        ctx.lineTo(px + 2, py + step * 1.6);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  return pts;
}

function palm(ctx, x, baseY, h, color, leaf = '#1c8a4a', lean = 1) {
  const topX = Math.round(x + lean * h * 0.22);
  const topY = baseY - h;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.quadraticCurveTo(x + lean * 4, baseY - h * 0.5, topX, topY);
  ctx.stroke();
  // trunk rings
  ctx.fillStyle = '#5a3d24';
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    ctx.fillRect(Math.round(x + (topX - x) * t * t + lean * 2), Math.round(baseY - h * t), 4, 2);
  }
  // fronds as pixel arcs
  const fr = [[-1, -0.2], [-0.8, -0.7], [-0.2, -0.95], [0.4, -0.85], [0.95, -0.45], [1.1, 0.05], [-1.15, 0.12], [0.3, 0.25]];
  for (const [dx, dy] of fr) {
    const ex = Math.round(topX + dx * 26);
    const ey = Math.round(topY + dy * 19 + 5);
    const mx = Math.round(topX + dx * 12);
    const my = Math.round(topY + dy * 8 - 6);
    ctx.fillStyle = leaf;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.quadraticCurveTo(mx, my + 5, topX, topY + 2);
    ctx.fill();
    ctx.fillStyle = '#0d5c33';
    ctx.fillRect(ex - 2, ey, 3, 2);
  }
  // coconuts
  rect(ctx, topX - 5, topY + 1, 3, 3, '#4b2d18');
  rect(ctx, topX + 2, topY + 2, 3, 3, '#4b2d18');
}

function leafClump(ctx, x, y, w, h, c1, c2) {
  ctx.fillStyle = c1;
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c2;
  ctx.beginPath();
  ctx.ellipse(x - w * 0.25, y - h * 0.3, w * 0.55, h * 0.5, -0.4, 0, Math.PI * 2);
  ctx.fill();
}

function clouds(ctx, seed, count, yMin, yMax, c1, c2) {
  const r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = r() * BG_W;
    const y = yMin + r() * (yMax - yMin);
    const w = 26 + r() * 44;
    rect(ctx, Math.round(x), Math.round(y + 5), Math.round(w), 4, c1);
    rect(ctx, Math.round(x + w * 0.15), Math.round(y), Math.round(w * 0.55), 5, c2);
    rect(ctx, Math.round(x + w * 0.45), Math.round(y + 3), Math.round(w * 0.4), 4, c1);
  }
}

function tower(ctx, x, baseY, w, h, c, win, seed) {
  rect(ctx, x, baseY - h, w, h, c);
  rect(ctx, x, baseY - h, w, 3, '#8a94aa');
  rect(ctx, x - 2, baseY - h - 4, w + 4, 4, '#3a4152');
  const r = mulberry32(seed);
  ctx.fillStyle = win;
  for (let wy = baseY - h + 8; wy < baseY - 8; wy += 9) {
    for (let wx = x + 4; wx < x + w - 5; wx += 8) {
      if (r() < 0.42) ctx.fillRect(wx, wy, 3, 4);
    }
  }
}

function water(ctx, x, y, w, h, c1, c2, c3) {
  rect(ctx, x, y, w, h, c1);
  const r = mulberry32(x * 13 + y * 7 + w);
  for (let i = 0; i < Math.floor(w * h / 60); i++) {
    const sx = x + Math.floor(r() * w);
    const sy = y + Math.floor(r() * h);
    const len = 3 + Math.floor(r() * 14);
    rect(ctx, sx, sy, Math.min(len, x + w - sx), 1, r() < 0.5 ? c2 : c3);
  }
  // vertical streaks
  ctx.globalAlpha = 0.35;
  for (let sx = x + 4; sx < x + w; sx += 9) rect(ctx, sx, y, 2, h, c2);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------
// Per-stage far + near static layers
// ---------------------------------------------------------------------------

function jungleFar(c) {
  bands(c, ['#0d1b4b', '#182a6b', '#2c3f8f', '#5b4b9c', '#a8578b', '#e0786a', '#f6a65a', '#f9cf75'], 0, 210);
  // retro sun
  const cx = 340, cy = 150;
  for (let r = 62; r > 0; r -= 2) {
    const t = 1 - r / 62;
    c.fillStyle = t < 0.35 ? '#fff3a8' : t < 0.68 ? '#ffd06a' : '#ff8b57';
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
  }
  // horizontal stripe cuts in the sun
  for (let i = 0; i < 5; i++) rect(c, cx - 66, cy + 18 + i * 9, 132, 2 + i, '#e0786a');
  clouds(c, 12, 7, 28, 96, '#ffb07a', '#ffd59a');
  // distant purple mountains
  ridge(c, 31, 168, 18, '#3c2b72', 10, '#6b4a9e');
  // nearer blue-green mountains
  ridge(c, 44, 194, 13, '#1c3a5e', 8, '#2a5a7a');
  // jungle canopy strip
  const r = mulberry32(77);
  for (let x = 0; x < BG_W; x += 8) {
    const h = 10 + r() * 20;
    leafClump(c, x, 214 - h * 0.5, 8, h * 0.7, '#123d2e', '#1c5c3d');
  }
  // river glimpse
  rect(c, 0, 234, BG_W, 36, '#173c5c');
  for (let i = 0; i < 16; i++) rect(c, Math.floor(r() * 470), 240 + Math.floor(r() * 24), 10 + Math.floor(r() * 22), 1, '#3f7da1');
}

function jungleNear(c) {
  const r = mulberry32(101);
  // big foreground trees + palms at edges of tiles
  for (let i = 0; i < 9; i++) {
    const x = 20 + i * 56 + Math.floor(r() * 20);
    if (i % 2 === 0) palm(c, x, 270, 120 + r() * 60, '#1c3a2c', i % 4 === 0 ? '#1f8f4d' : '#187a43', i % 3 === 0 ? -1 : 1);
    else {
      rect(c, x, 120, 10, 150, '#1a2c23');
      rect(c, x + 2, 120, 4, 150, '#233b2e');
      leafClump(c, x + 5, 108, 42, 24, '#12402d', '#1b5e3f');
    }
  }
  for (let x = 0; x < BG_W; x += 14) {
    const h = 24 + r() * 26;
    leafClump(c, x, 270 - h * 0.5, 18, h * 0.7, '#0e2f24', '#164a33');
  }
}

function base1Far(c) {
  bands(c, ['#050a1c', '#08132e', '#0d2145', '#15345e', '#224b70', '#3d6a86'], 0, 220);
  stars(c, 8, 70, 150);
  // moon
  for (let rad = 26; rad > 0; rad--) {
    c.fillStyle = rad > 22 ? '#c9d7ef' : rad > 12 ? '#e8f0ff' : '#ffffff';
    c.beginPath(); c.arc(92, 58, rad, 0, Math.PI * 2); c.fill();
  }
  rect(c, 80, 48, 7, 6, '#b6c5e0'); rect(c, 97, 64, 5, 5, '#b6c5e0'); rect(c, 86, 68, 3, 3, '#b6c5e0');
  clouds(c, 21, 5, 80, 130, '#132746', '#1b355c');
  // searchlight beams
  c.save(); c.globalAlpha = 0.16; c.fillStyle = '#cfe6ff';
  c.beginPath(); c.moveTo(390, 224); c.lineTo(300, 20); c.lineTo(356, 14); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(430, 224); c.lineTo(470, 40); c.lineTo(496, 56); c.closePath(); c.fill();
  c.restore();
  // distant base wall
  rect(c, 0, 196, BG_W, 40, '#0b1a30');
  rect(c, 0, 192, BG_W, 5, '#21395a');
  for (let x = 14; x < BG_W; x += 46) {
    rect(c, x, 182, 30, 14, '#152a47');
    rect(c, x + 4, 186, 22, 2, '#34557d');
    c.fillStyle = '#ffd35c'; c.fillRect(x + 12, 178, 2, 1); c.fillRect(x + 28, 170, 2, 2);
  }
  // big dish tower right
  rect(c, 420, 104, 12, 100, '#12253f'); rect(c, 416, 100, 20, 6, '#223c60');
  c.save(); c.translate(426, 98); c.rotate(-0.5); c.fillStyle = '#9fb4d4'; c.beginPath(); c.ellipse(0, -6, 20, 9, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = '#12253f'; c.beginPath(); c.ellipse(0, -5, 15, 6, 0, 0, Math.PI * 2); c.fill(); rect(c, -1, -7, 2, 12, '#cfe0ff'); c.restore();
}

function base1Near(c) {
  const r = mulberry32(202);
  // radar tower / bunker
  tower(c, 58, 270, 46, 100, '#13263f', '#ffd76a', 5);
  tower(c, 300, 270, 34, 78, '#102139', '#ffb54a', 9);
  rect(c, 0, 236, BG_W, 34, '#0b1729');
  for (let x = 8; x < BG_W; x += 32) {
    rect(c, x, 240, 20, 22, '#13263f');
    rect(c, x + 2, 242, 16, 2, '#28486f');
    c.fillStyle = r() < 0.4 ? '#ffcf5a' : '#3a5f8e'; c.fillRect(x + 8, 250, 3, 3);
  }
  // fencing / barbed wire line
  linePx(c, 0, 228, BG_W, 228, 1, '#2b4668');
  for (let x = 0; x < BG_W; x += 24) { linePx(c, x, 222, x, 240, 1, '#233c5c'); linePx(c, x + 2, 226, x + 12, 224, 1, '#47678f'); }
}

function fallFar(c) {
  bands(c, ['#0b2a3d', '#103a50', '#165069', '#1e6a80', '#368e98', '#68b7ad'], 0, 214);
  // misty sun
  for (let r = 44; r > 0; r -= 2) { c.fillStyle = r > 34 ? 'rgba(255,240,190,0.25)' : r > 20 ? 'rgba(255,238,180,0.6)' : '#fff6cf'; c.beginPath(); c.arc(120, 52, r, 0, Math.PI * 2); c.fill(); }
  clouds(c, 33, 8, 20, 100, '#2d6c80', '#4f97a3');
  // layered karst cliffs with waterfall ribbons
  const cliffs = [
    [40, 160, 120, '#24566b', '#2f7287'], [150, 130, 150, '#1c455c', '#27627a'], [260, 170, 110, '#24566b', '#2f7287'],
    [330, 140, 150, '#173b52', '#235a72'], [420, 120, 170, '#1c455c', '#27627a'],
  ];
  for (const [x, y, w, c1, c2] of cliffs) {
    c.fillStyle = c1; c.fillRect(x, y, w, 230 - y);
    c.fillStyle = c2; c.fillRect(x, y, w, 5); c.fillRect(x, y, 4, 230 - y);
    for (let yy = y + 10; yy < 226; yy += 14) c.fillRect(x + 8, yy, w - 16, 2);
  }
  // tall waterfall ribbons
  for (const [x, y, w] of [[86, 140, 10], [104, 152, 6], [186, 128, 12], [310, 170, 8], [376, 136, 11], [458, 126, 8]]) {
    water(c, x, y, w, 240 - y, '#8fd8e0', '#d6f7f7', '#5db6c9');
    // splash foam at base
    for (let i = 0; i < 6; i++) rect(c, x - 6 + i * 4, 232 - (i % 2) * 3, 4, 3, '#dffafa');
  }
  // pool
  water(c, 0, 232, BG_W, 38, '#195a74', '#4a9fb0', '#8fd8e0');
}

function fallNear(c) {
  const r = mulberry32(303);
  // big foreground rock columns and tropical foliage
  for (let i = 0; i < 5; i++) {
    const x = 30 + i * 104 + Math.floor(r() * 26);
    const w = 22 + Math.floor(r() * 16);
    c.fillStyle = '#122f3f'; c.fillRect(x, 60, w, 210);
    c.fillStyle = '#1b4557'; c.fillRect(x + 3, 60, 4, 210);
    c.fillStyle = '#0b222e'; c.fillRect(x + w - 5, 60, 5, 210);
    leafClump(c, x + w / 2, 64, w * 1.4, 15, '#14513f', '#1d7355');
  }
  for (let x = 0; x < BG_W; x += 36) {
    palm(c, x + 10, 270, 84 + r() * 50, '#0f2d36', '#1a7045', x % 72 === 0 ? 1 : -1);
  }
  water(c, 0, 258, BG_W, 12, '#123f52', '#3a8c9f', '#86ced8');
}

function base2Far(c) {
  bands(c, ['#1a0b1e', '#341226', '#5a1c2a', '#8a3229', '#c4592e', '#e98a3c', '#f7bc5a'], 0, 208);
  // setting sun
  for (let r = 58; r > 0; r -= 2) { c.fillStyle = r > 40 ? '#ffe38e' : r > 20 ? '#ffc064' : '#ff9446'; c.beginPath(); c.arc(368, 150, r, 0, Math.PI * 2); c.fill(); }
  // smog bands
  for (let i = 0; i < 7; i++) rect(c, 0, 120 + i * 12, BG_W, 2 + (i % 2), 'rgba(70,20,40,0.35)');
  clouds(c, 51, 6, 26, 96, '#7a2b36', '#b0493c');
  // smoke stacks and distant fortress
  for (const [x, h, w] of [[30, 90, 14], [120, 130, 18], [250, 76, 12], [440, 110, 16]]) {
    rect(c, x, 220 - h, w, h, '#2b1728'); rect(c, x - 2, 220 - h, w + 4, 5, '#4a2634');
    rect(c, x + 1, 220 - h - 2, w - 2, 2, '#a54c33');
    // smoke
    for (let i = 0; i < 5; i++) leafClump(c, x + w / 2 + i * 7, 220 - h - 12 - i * 9, 10 + i * 3, 6 + i * 2, 'rgba(54,30,44,0.7)', 'rgba(86,44,52,0.6)');
  }
  ridge(c, 61, 206, 6, '#3b1c2c', 10);
  // fortress silhouette
  c.fillStyle = '#2a1626'; c.fillRect(0, 170, BG_W, 60);
  c.fillRect(140, 142, 60, 88); c.fillRect(146, 132, 12, 12); c.fillRect(160, 132, 12, 12); c.fillRect(174, 132, 12, 12); c.fillRect(188, 132, 12, 12);
  c.fillStyle = '#4d2733';
  for (let x = 150; x < 200; x += 10) c.fillRect(x, 154, 4, 5);
  for (let x = 12; x < BG_W; x += 38) { c.fillStyle = '#ffca5c'; c.fillRect(x, 186, 2, 2); c.fillStyle = '#3d202d'; c.fillRect(x, 196, 14, 20); }
  // searchlight
  c.save(); c.globalAlpha = 0.14; c.fillStyle = '#ffd27a'; c.beginPath(); c.moveTo(180, 132); c.lineTo(70, 6); c.lineTo(140, 2); c.closePath(); c.fill(); c.restore();
}

function base2Near(c) {
  const r = mulberry32(404);
  // pipes & girders
  rect(c, 0, 246, BG_W, 24, '#1c101c');
  for (let x = 0; x < BG_W; x += 40) {
    rect(c, x + 6, 190, 6, 80, '#2e1a28'); rect(c, x + 6, 190, 2, 80, '#5a3040');
    rect(c, x + 6, 198, 34, 5, '#3a1f2e'); rect(c, x + 6, 198, 34, 1, '#6b3a4a');
  }
  for (let x = 20; x < BG_W; x += 64) {
    rect(c, x, 222, 30, 48, '#241521'); rect(c, x + 2, 224, 26, 3, '#4f2a3a');
    c.fillStyle = r() < 0.5 ? '#ffb347' : '#742f2f'; c.fillRect(x + 5, 232, 4, 4);
    linePx(c, x + 22, 236, x + 22, 260, 2, '#3e2230');
  }
  // chain links
  for (let x = 0; x < BG_W; x += 8) rect(c, x, 182 + Math.round(Math.sin(x * 0.4) * 1.5), 4, 2, '#462839');
}

function snowFar(c) {
  bands(c, ['#071125', '#0c1d3b', '#132f57', '#1f4773', '#3a6a92', '#7aa3c2', '#c6dcec'], 0, 214);
  stars(c, 71, 64, 140, ['#ffffff', '#bfe0ff', '#ffe9c8']);
  // aurora ribbons
  const aur = [['#5bffc8', 'rgba(91,255,200,0.18)'], ['#8b7dff', 'rgba(139,125,255,0.16)'], ['#ff7ad9', 'rgba(255,122,217,0.10)']];
  for (let k = 0; k < 3; k++) {
    c.strokeStyle = aur[k][1]; c.lineWidth = 9 - k * 2;
    c.beginPath();
    for (let x = 0; x <= BG_W; x += 12) {
      const y = 44 + k * 16 + Math.sin(x * 0.018 + k * 1.7) * 18 + Math.sin(x * 0.05 + k) * 5;
      if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  // moon
  for (let r = 22; r > 0; r--) { c.fillStyle = r > 18 ? '#bcd6f2' : '#eef7ff'; c.beginPath(); c.arc(392, 52, r, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = '#cfe3f7'; c.beginPath(); c.arc(384, 46, 5, 0, Math.PI * 2); c.arc(400, 60, 4, 0, Math.PI * 2); c.fill();
  clouds(c, 81, 5, 86, 132, '#1a3557', '#2e5379');
  // snow mountains
  ridge(c, 91, 174, 22, '#33557a', 10, '#d7e9fb');
  ridge(c, 93, 200, 16, '#416a90', 8, '#e8f4ff');
  ridge(c, 97, 224, 10, '#5d86a8', 8, '#f4faff');
  // frozen lake
  rect(c, 0, 236, BG_W, 34, '#173a5c');
  for (let i = 0; i < 22; i++) { c.fillStyle = i % 2 ? '#2a5a80' : '#3a7096'; const x = (i * 53) % 470; c.fillRect(x, 242 + (i * 7) % 22, 18 + (i % 5) * 8, 1); }
}

function snowNear(c) {
  const r = mulberry32(505);
  // pine forest
  function pine(x, baseY, h, shade) {
    rect(c, x - 2, baseY - 10, 5, 12, '#2a1d1d');
    for (let i = 0; i < 4; i++) {
      const yy = baseY - 10 - i * (h / 5);
      const ww = (h * 0.35) * (1 - i * 0.17);
      c.fillStyle = shade; c.beginPath(); c.moveTo(x, yy - h * 0.32); c.lineTo(x - ww, yy + 4); c.lineTo(x + ww, yy + 4); c.closePath(); c.fill();
      c.fillStyle = '#e9f4ff'; c.beginPath(); c.moveTo(x, yy - h * 0.32); c.lineTo(x - ww * 0.62, yy - h * 0.08); c.lineTo(x + ww * 0.3, yy - h * 0.02); c.closePath(); c.fill();
    }
  }
  for (let i = 0; i < 14; i++) {
    const x = 14 + i * 35 + Math.floor(r() * 16);
    pine(x, 270, 64 + r() * 52, i % 3 === 0 ? '#123a44' : '#174c56');
  }
  // snow banks
  for (let x = 0; x < BG_W; x += 24) leafClump(c, x, 264, 22, 10, '#dbeaf8', '#f6fbff');
}

function energyFar(c) {
  rect(c, 0, 0, BG_W, BG_H, '#040d14');
  bands(c, ['#061019', '#081826', '#0b2230', '#0e2c3a'], 0, 220);
  // reactor chamber perspective grid
  c.strokeStyle = '#123c4a'; c.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    const x = i * 36;
    c.beginPath(); c.moveTo(x, 0); c.lineTo(240 + (x - 240) * 0.35, 190); c.stroke();
  }
  for (let y = 20; y < 190; y += 18) { c.beginPath(); c.moveTo(0, y); c.lineTo(BG_W, y); c.stroke(); }
  // giant reactor column center
  rect(c, 204, 24, 72, 196, '#0c2633'); rect(c, 212, 16, 56, 12, '#173f50'); rect(c, 212, 204, 56, 16, '#173f50');
  rect(c, 222, 42, 36, 162, '#0a1b25'); rect(c, 226, 48, 28, 150, '#0f3342');
  for (let y = 64; y < 190; y += 26) {
    for (let r = 12; r > 0; r -= 2) { c.fillStyle = r > 8 ? '#0c5d6e' : r > 4 ? '#19a6b5' : '#7df9ff'; c.beginPath(); c.arc(240, y, r, 0, Math.PI * 2); c.fill(); }
    // coil rings
    rect(c, 218, y - 9, 6, 18, '#2b6675'); rect(c, 256, y - 9, 6, 18, '#2b6675');
  }
  // side tubes
  for (const x of [70, 130, 310, 390]) {
    rect(c, x, 0, 16, 210, '#0b202b'); rect(c, x + 3, 0, 4, 210, '#155063'); rect(c, x + 10, 0, 2, 210, '#0a1720');
    for (let y = 20; y < 200; y += 44) rect(c, x - 2, y, 20, 5, '#1d4b59');
  }
  // floor glow
  rect(c, 0, 212, BG_W, 58, '#06161f');
  for (let i = 0; i < 9; i++) rect(c, 26 + i * 52, 228, 26, 2, '#19a6b5');
  for (let i = 0; i < 4; i++) rect(c, 120 + i * 60, 248, 40, 1, '#0f5f6e');
}

function energyNear(c) {
  // hanging cables + lamps
  for (let x = 10; x < BG_W; x += 46) {
    linePx(c, x, 0, x + 6, 20 + (x % 5) * 4, 2, '#0c2530');
    rect(c, x + 4, 22 + (x % 5) * 4, 8, 5, '#1d4b59');
    rect(c, x + 6, 27 + (x % 5) * 4, 4, 2, x % 3 === 0 ? '#7df9ff' : '#ffbb4a');
  }
  // warning stripes on rails
  for (let x = 0; x < BG_W; x += 28) { rect(c, x, 252, 16, 4, '#c9992e'); rect(c, x + 16, 252, 12, 4, '#1a1a1a'); }
  // foreground conduits
  rect(c, 0, 260, BG_W, 10, '#081a23');
  for (let x = 6; x < BG_W; x += 34) rect(c, x, 262, 16, 2, '#1e7080');
}

function hangarFar(c) {
  rect(c, 0, 0, BG_W, BG_H, '#141a20');
  // corrugated back wall
  for (let x = 0; x < BG_W; x += 16) { rect(c, x, 0, 8, 220, '#1a222b'); rect(c, x + 8, 0, 2, 220, '#0f151b'); }
  // roof trusses
  rect(c, 0, 0, BG_W, 28, '#0d1217'); rect(c, 0, 28, BG_W, 5, '#2a333d');
  for (let x = 0; x < BG_W; x += 40) { linePx(c, x, 0, x + 20, 28, 2, '#28323c'); linePx(c, x + 20, 28, x + 40, 0, 2, '#2c3742'); }
  // big open hangar door with dawn sky
  rect(c, 150, 56, 200, 152, '#0d1116');
  rect(c, 158, 62, 184, 140, '#1c3a58');
  bands(c, ['#254d70', '#3b6d8e', '#6b9cae', '#c9b27a', '#e8c684'], 100, 196);
  rect(c, 158, 62, 184, 4, '#4a5a6a');
  // door slats at top
  for (let y = 66; y < 84; y += 5) rect(c, 158, y, 184, 2, '#2b3f55');
  // tiny distant jet silhouette
  rect(c, 250, 174, 44, 4, '#334b62'); rect(c, 268, 168, 8, 8, '#334b62'); linePx(c, 252, 176, 238, 164, 3, '#334b62');
  // hazard floor strip background
  rect(c, 0, 212, BG_W, 58, '#1b2229');
  for (let i = 0; i < 16; i++) { rect(c, 10 + i * 31, 216, 16, 3, '#c99b2e'); rect(c, 26 + i * 31, 216, 15, 3, '#23282e'); }
  // side banners
  rect(c, 42, 48, 34, 92, '#5c2622'); rect(c, 46, 52, 26, 60, '#8a352c'); rect(c, 56, 78, 6, 32, '#e0b04a'); rect(c, 50, 86, 18, 6, '#e0b04a');
  drawPixelText(c, '07', 59, 116, { color: '#f3d27a', align: 'center' });
  rect(c, 404, 48, 34, 92, '#22384a'); rect(c, 408, 52, 26, 60, '#31526a'); drawPixelText(c, 'A', 421, 72, { color: '#cfe6f7', align: 'center', scale: 2 });
}

function hangarNear(c) {
  const r = mulberry32(606);
  // parked bomber silhouettes on sides
  function jet(x, y, flip) {
    c.save(); c.translate(x, y); if (flip) c.scale(-1, 1);
    c.fillStyle = '#2a333b';
    c.beginPath(); c.moveTo(-46, 8); c.lineTo(-20, 0); c.lineTo(30, 0); c.lineTo(46, 8); c.lineTo(28, 12); c.lineTo(20, 26); c.lineTo(6, 26); c.lineTo(2, 12); c.lineTo(-26, 12); c.closePath(); c.fill();
    c.fillStyle = '#3d4954'; c.beginPath(); c.moveTo(-6, 0); c.lineTo(12, -20); c.lineTo(22, -20); c.lineTo(18, 0); c.closePath(); c.fill();
    c.fillStyle = '#5fd0e8'; c.beginPath(); c.moveTo(10, 2); c.lineTo(20, -10); c.lineTo(26, -10); c.lineTo(26, 2); c.closePath(); c.fill();
    c.fillStyle = '#f0b23c'; c.fillRect(-12, 20, 5, 3);
    linePx(c, -8, 26, -14, 38, 3, '#1a2026'); linePx(c, 20, 26, 24, 38, 3, '#1a2026'); rect(c, -20, 37, 12, 4, '#0f1317'); rect(c, 18, 37, 12, 4, '#0f1317');
    c.restore();
  }
  jet(70, 228, false);
  jet(452, 226, true);
  // crates & tow tractor silhouettes
  for (let i = 0; i < 6; i++) {
    const x = 130 + i * 44 + Math.floor(r() * 16);
    if (i === 2 || i === 3) continue;
    rect(c, x, 244, 22, 22, '#28313a'); rect(c, x + 2, 246, 18, 3, '#3e4b56'); rect(c, x + 9, 252, 4, 8, '#c9992e');
  }
  // floor cable coils
  c.strokeStyle = '#0c1014'; c.lineWidth = 2; c.beginPath(); c.ellipse(240, 266, 26, 5, 0, 0, Math.PI * 2); c.stroke();
}

function alienFar(c) {
  bands(c, ['#0a0414', '#150a26', '#24103c', '#3a1450', '#5c1a5e', '#7a2266'], 0, 224);
  // fleshy organic arches & glowing sacs
  const r = mulberry32(707);
  for (let i = 0; i < 8; i++) {
    const x = 10 + i * 64 + Math.floor(r() * 20);
    const len = 50 + Math.floor(r() * 60);
    c.strokeStyle = '#43174f'; c.lineWidth = 6; c.beginPath(); c.moveTo(x, 0); c.quadraticCurveTo(x + 24, len, x + 8, len + 40); c.stroke();
    c.strokeStyle = '#6b2478'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 1, 0); c.quadraticCurveTo(x + 23, len, x + 7, len + 40); c.stroke();
    leafClump(c, x + 8, len + 44, 14, 16, '#5e1d6b', '#a23cb8');
    rect(c, x + 5, len + 46, 4, 4, '#e17cf5');
  }
  // giant background heart
  for (let k = 0; k < 3; k++) {
    const rr = 46 - k * 12;
    c.fillStyle = k === 0 ? '#4d1457' : k === 1 ? '#792585' : '#b23fc0';
    c.beginPath(); c.arc(240, 116, rr, 0, Math.PI * 2); c.fill();
  }
  // veins radiating
  c.strokeStyle = 'rgba(180,70,200,0.35)'; c.lineWidth = 2;
  for (const a of [-2.6, -2.0, -1.2, -0.5, 0.4, 1.3, 2.1, 2.8]) {
    c.beginPath(); c.moveTo(240 + Math.cos(a) * 30, 116 + Math.sin(a) * 30); c.quadraticCurveTo(240 + Math.cos(a) * 80, 116 + Math.sin(a) * 70, 240 + Math.cos(a) * 140, 116 + Math.sin(a) * 110); c.stroke();
  }
  // egg clusters along ground
  for (let i = 0; i < 15; i++) {
    const x = 12 + i * 32 + Math.floor(r() * 10);
    const h = 12 + Math.floor(r() * 14);
    leafClump(c, x, 232 - h * 0.4, 9, h * 0.6, '#3d1150', '#6d2580');
    rect(c, x - 2, 228 - h * 0.6, 4, 3, '#d7ff4f');
  }
  rect(c, 0, 232, BG_W, 38, '#12061e');
  for (let i = 0; i < 25; i++) rect(c, Math.floor(r() * 470), 236 + Math.floor(r() * 30), 2 + Math.floor(r() * 6), 2, i % 3 === 0 ? '#d7ff4f' : '#5c1a6b');
}

function alienNear(c) {
  const r = mulberry32(808);
  // foreground tendrils
  for (let i = 0; i < 7; i++) {
    const x = 24 + i * 72 + Math.floor(r() * 20);
    const h = 90 + Math.floor(r() * 70);
    c.strokeStyle = '#1c0829'; c.lineWidth = 8; c.beginPath(); c.moveTo(x, 270); c.quadraticCurveTo(x - 18, 270 - h * 0.6, x + 12, 270 - h); c.stroke();
    c.strokeStyle = '#3b1250'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 2, 270); c.quadraticCurveTo(x - 20, 270 - h * 0.6, x + 10, 270 - h); c.stroke();
    for (let k = 0; k < 4; k++) {
      const ty = 270 - h * (0.2 + k * 0.2);
      rect(c, x + (k % 2 ? 4 : -8), ty, 5, 4, '#8b2f9e');
    }
  }
  // bones at bottom
  for (let i = 0; i < 10; i++) {
    const x = 30 + i * 48 + Math.floor(r() * 14);
    linePx(c, x, 266, x + 14, 258, 3, '#8e7f9e'); rect(c, x - 2, 264, 4, 5, '#b7a8c7'); rect(c, x + 13, 255, 4, 5, '#b7a8c7');
  }
}

export const BG_BUILDERS = [
  [jungleFar, jungleNear],
  [base1Far, base1Near],
  [fallFar, fallNear],
  [base2Far, base2Near],
  [snowFar, snowNear],
  [energyFar, energyNear],
  [hangarFar, hangarNear],
  [alienFar, alienNear],
];

const bgCache = new Map();

export function getBackgrounds(stageIndex) {
  if (bgCache.has(stageIndex)) return bgCache.get(stageIndex);
  const idx = Math.max(0, Math.min(BG_BUILDERS.length - 1, stageIndex | 0));
  const far = makeCanvas(BG_W, BG_H);
  const near = makeCanvas(BG_W, BG_H);
  BG_BUILDERS[idx][0](far.getContext('2d'));
  BG_BUILDERS[idx][1](near.getContext('2d'));
  const entry = { far, near };
  bgCache.set(stageIndex, entry);
  return entry;
}

// Animated accents layered between/over the static parallax layers.
export function drawBackgroundFx(ctx, stageIndex, camX, time, layer) {
  const idx = Math.max(0, Math.min(7, stageIndex | 0));
  const farOff = (camX * 0.12) % BG_W;
  const nearOff = (camX * 0.3) % BG_W;

  if (layer === 'far') {
    if (idx === 0) {
      // birds crossing sunset
      for (let i = 0; i < 5; i++) {
        const bx = ((time * (9 + i * 2) + i * 73) % 560) - 40;
        const by = 62 + i * 9 + Math.sin(time * 2 + i) * 4;
        const flap = Math.sin(time * 10 + i * 1.4) > 0 ? 1 : 0;
        rect(ctx, bx, by, 2, 1, '#2a1c4a'); rect(ctx, bx - 2, by - 1 - flap, 2, 1, '#2a1c4a'); rect(ctx, bx + 2, by - 1 - flap, 2, 1, '#2a1c4a');
      }
    } else if (idx === 2) {
      // shifting waterfall highlights (parallax canyon layer)
      for (const [x, y, w] of [[86, 140, 10], [104, 152, 6], [186, 128, 12], [310, 170, 8], [376, 136, 11], [458, 126, 8]]) {
        for (let k = 0; k < 5; k++) {
          const yy = y + ((time * 70 + k * 29) % (240 - y));
          rect(ctx, Math.floor(x - farOff * 0.6 + ((x - farOff * 0.6 + BG_W) % BG_W)) % BG_W, Math.floor(yy), 2, 5, 'rgba(235,253,255,0.55)');
        }
      }
    } else if (idx === 4) {
      // far snow flurries
      for (let i = 0; i < 34; i++) {
        const px = (i * 97.3 + time * (8 + (i % 4) * 3)) % BG_W;
        const py = (i * 53.7 + time * (16 + (i % 5) * 4)) % 230;
        rect(ctx, Math.round(px), Math.round(py), 1, 1, 'rgba(230,245,255,0.65)');
      }
    } else if (idx === 5) {
      // drifting energy sparks near reactor
      for (let i = 0; i < 16; i++) {
        const px = 240 + Math.sin(time * (0.7 + (i % 3) * 0.2) + i * 2.1) * (34 + (i % 4) * 12);
        const py = 48 + ((i * 37 + time * (18 + i % 4 * 6)) % 150);
        rect(ctx, Math.round(px), Math.round(py), 2, 2, i % 3 === 0 ? '#b8fdff' : '#27c4d4');
      }
    } else if (idx === 7) {
      // drifting spores
      for (let i = 0; i < 20; i++) {
        const px = (i * 83 + Math.sin(time * 0.5 + i) * 18 + time * 5) % BG_W;
        const py = (i * 47 + time * (7 + (i % 4) * 3)) % 230;
        rect(ctx, Math.round(px), Math.round(py), 2, 2, i % 4 === 0 ? '#d7ff4f' : '#a34bc0');
        if (i % 5 === 0) { ctx.fillStyle = 'rgba(215,255,79,0.25)'; ctx.fillRect(Math.round(px) - 2, Math.round(py) - 2, 6, 6); }
      }
    } else if (idx === 1) {
      // blinking aircraft lights
      for (const [x, y, ph] of [[150, 140, 0], [156, 150, 1.2], [286, 158, 2.2]]) {
        if (Math.sin(time * 3 + ph) > 0.4) rect(ctx, x, y, 2, 2, '#ff5b4a');
      }
    } else if (idx === 3) {
      // embers from stacks
      for (let i = 0; i < 14; i++) {
        const px = [37, 129, 256, 448][i % 4] + Math.sin(time * 2 + i) * 8 + ((time * 8 + i * 5) % 20);
        const py = 120 - ((time * (14 + i % 4 * 4) + i * 17) % 110);
        rect(ctx, Math.round(px), Math.round(py), 1, 2, i % 2 ? '#ffb347' : '#ff6a3a');
      }
    } else if (idx === 6) {
      // warning beacons along top truss
      for (let i = 0; i < 8; i++) {
        if (Math.sin(time * 4 + i * 0.9) > 0.2) {
          const x = 20 + i * 62;
          rect(ctx, x, 32, 3, 2, '#ff4f3c');
          ctx.fillStyle = 'rgba(255,79,60,0.18)'; ctx.beginPath(); ctx.arc(x + 1, 34, 9, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  } else if (layer === 'near') {
    if (idx === 0) {
      // fireflies
      for (let i = 0; i < 10; i++) {
        const px = (i * 67 + Math.sin(time * 0.8 + i * 1.7) * 24 + 20) % BG_W;
        const py = 178 + Math.sin(time * 1.3 + i * 2.2) * 22;
        const on = Math.sin(time * 3.2 + i * 2) > 0.1;
        if (on) { rect(ctx, Math.round(px), Math.round(py), 2, 2, '#f6f27a'); ctx.fillStyle = 'rgba(246,242,122,0.2)'; ctx.fillRect(Math.round(px) - 2, Math.round(py) - 2, 6, 6); }
      }
    } else if (idx === 2) {
      // spray mist sparkles moving with near plants
      for (let i = 0; i < 8; i++) {
        const px = (i * 71 + time * 6) % 500 - 10;
        rect(ctx, Math.round(px), 238 + Math.floor(Math.sin(time * 2.5 + i) * 4), 3, 1, 'rgba(220,250,252,0.6)');
      }
    } else if (idx === 4) {
      // near heavy snowflakes
      for (let i = 0; i < 16; i++) {
        const px = (i * 113 + time * (14 + (i % 3) * 5) + Math.sin(time * 1.5 + i) * 10) % (BG_W + 20) - 10;
        const py = (i * 61 + time * (32 + (i % 4) * 8)) % 280 - 8;
        rect(ctx, Math.round(px), Math.round(py), 2, 2, 'rgba(245,252,255,0.85)');
      }
    } else if (idx === 5) {
      // moving pulse along floor conduit
      for (let i = 0; i < 5; i++) {
        const px = (time * 60 + i * 104) % (BG_W + 30) - 10;
        rect(ctx, Math.round(px), 262, 18, 2, 'rgba(125,249,255,0.85)');
      }
    } else if (idx === 7) {
      // pulsing glow near bones / tendrils
      for (let i = 0; i < 5; i++) {
        const px = (44 + i * 96 + Math.sin(time * 0.7 + i) * 10) % BG_W;
        ctx.fillStyle = `rgba(215,255,79,${0.08 + 0.06 * Math.sin(time * 2.4 + i)})`;
        ctx.beginPath(); ctx.arc(px, 250, 14, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  void farOff; void nearOff;
}

// ---------------------------------------------------------------------------
// Title scene
// ---------------------------------------------------------------------------

let titleLayers = null;

function buildTitleLayers() {
  const far = makeCanvas(BG_W, BG_H);
  const c = far.getContext('2d');
  bands(c, ['#070a24', '#10143f', '#221a5a', '#4a236f', '#8f2f6e', '#d94a55', '#f78a4b', '#ffce63'], 0, 206);
  // giant setting sun with retro stripes
  const cx = 240, cy = 142;
  for (let r = 94; r > 0; r -= 2) {
    const t = 1 - r / 94;
    c.fillStyle = t < 0.3 ? '#fff1a6' : t < 0.56 ? '#ffd166' : t < 0.78 ? '#ff8b52' : '#f2455a';
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
  }
  for (let i = 0; i < 7; i++) rect(c, cx - 98, cy + 16 + i * 10, 196, 2 + i, i < 4 ? '#f07858' : '#d94a55');
  clouds(c, 404, 9, 36, 110, '#ff9d70', '#ffd08c');
  // mountains
  ridge(c, 11, 184, 24, '#3b2264', 12, '#74439c');
  ridge(c, 17, 204, 16, '#1f1747', 8, '#352a6c');
  // sea / valley haze
  bands(c, ['#2a1a56', '#1c1342', '#110c2c'], 206, 270);
  for (let i = 0; i < 20; i++) rect(c, (i * 47 + 12) % 470, 214 + (i * 7) % 40, 20 + (i % 4) * 9, 1, i % 2 ? '#5a3a8a' : '#3f2a72');
  const near = makeCanvas(BG_W, BG_H);
  const n = near.getContext('2d');
  // distant jungle silhouettes
  for (let i = 0; i < 14; i++) {
    const x = 10 + i * 36;
    palm(n, x, 246, 54 + (i % 4) * 12, '#160f2e', '#1f1740', i % 2 ? 1 : -1);
  }
  // foreground cliff
  n.fillStyle = '#0c091c';
  n.beginPath(); n.moveTo(0, 200); n.lineTo(48, 194); n.lineTo(86, 202); n.lineTo(108, 216); n.lineTo(372, 216); n.lineTo(396, 202); n.lineTo(436, 194); n.lineTo(480, 200); n.lineTo(480, 270); n.lineTo(0, 270); n.closePath(); n.fill();
  n.fillStyle = '#15102c'; n.fillRect(0, 200, 480, 3);
  // cliff edge highlights
  for (let i = 0; i < 20; i++) rect(n, (i * 29 + 8) % 470, 224 + (i * 11) % 36, 12, 2, '#211a3e');
  // foliage corners
  for (let x = 0; x < 480; x += 22) {
    leafClump(n, x, 270 - (x % 18), 26, 12, '#0a1a1c', '#122a25');
  }
  for (const [x, y, w, h] of [[0, 0, 190, 54], [480, 0, 190, 54]]) {
    n.save();
    const g = n.createLinearGradient(x === 0 ? 0 : 480, 0, x === 0 ? 190 : 290, 0);
    g.addColorStop(0, '#0a1218'); g.addColorStop(1, 'rgba(10,18,24,0)');
    n.fillStyle = g; n.fillRect(x === 0 ? 0 : 290, 0, 190, h);
    n.restore();
  }
  return { far, near };
}

export function drawTitleScene(ctx, time) {
  if (!titleLayers) titleLayers = buildTitleLayers();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(titleLayers.far, 0, 0);
  // slow cloud wisps across the sun
  for (let k = 0; k < 3; k++) {
    const w = 90 + k * 34;
    const x = ((time * (5 + k * 2) + k * 190) % (BG_W + w)) - w;
    const y = 92 + k * 15;
    ctx.fillStyle = k === 1 ? 'rgba(255,170,110,0.22)' : 'rgba(255,205,140,0.18)';
    ctx.fillRect(Math.round(x), y, w, 3);
    ctx.fillRect(Math.round(x + w * 0.2), y - 2, Math.round(w * 0.5), 2);
    ctx.fillRect(Math.round(x + w * 0.55), y + 3, Math.round(w * 0.35), 2);
  }
  // embers
  for (let i = 0; i < 26; i++) {
    const px = (i * 53 + Math.sin(time * 0.8 + i * 1.9) * 28 + 20) % BG_W;
    const py = 260 - ((time * (14 + (i % 5) * 6) + i * 37) % 250);
    const col = i % 3 === 0 ? '#ffe38a' : i % 3 === 1 ? '#ff9a52' : '#ff5f4a';
    rect(ctx, Math.round(px), Math.round(py), i % 4 === 0 ? 2 : 1, i % 4 === 0 ? 2 : 1, col);
  }
  ctx.drawImage(titleLayers.near, 0, 0);
  // silhouette duo on the cliff (classic two heroes facing the sunset)
  const bob = Math.sin(time * 2.2) * 1;
  drawTitleHero(ctx, 152, 198 + bob, 1, '#e33b2e', '#9b1b1b', '#ff7a5c');
  drawTitleHero(ctx, 170, 198 + bob, 1, '#2f7bff', '#173f9c', '#79b6ff');
  // helicopter silhouette crossing sky
  const hx = 350 - ((time * 14) % 560) + 180;
  const hy = 58 + Math.sin(time * 1.4) * 5;
  if (hx > -40 && hx < 520) drawTitleHeli(ctx, hx, hy, time);
  // subtle scanline darkening + vignette
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  for (let y = 0; y < BG_H; y += 3) ctx.fillRect(0, y, BG_W, 1);
}

function drawTitleHero(ctx, x, feetY, facing, accent, dark, light) {
  // 16x26 silhouette with colored bandana
  ctx.save();
  ctx.translate(x, feetY);
  rect(ctx, -2, -9, 4, 9, '#0c091c'); rect(ctx, 2, -7, 4, 2, '#0c091c'); rect(ctx, 2, -3, 4, 3, '#0c091c');
  rect(ctx, -4, -21, 8, 12, '#17122e'); rect(ctx, -5, -22, 9, 4, '#201a3c');
  rect(ctx, -2, -26, 6, 5, '#c98f5e');
  rect(ctx, -3, -27, 8, 2, accent); rect(ctx, 1, -27, 5, 1, light);
  // bandana tails
  for (let i = 0; i < 5; i++) rect(ctx, -4 - i * 2, -27 + Math.round(Math.sin(i * 0.9 + 1) * 1.5) + Math.floor(i / 2), 3, 2, i % 2 ? accent : dark);
  // rifle held low
  rect(ctx, 2, -18, 13, 2, '#2b3350'); rect(ctx, 14, -18, 3, 1, '#9fb3d8'); rect(ctx, 5, -16, 2, 3, '#2b3350');
  rect(ctx, 3, -16, 4, 2, '#c98f5e');
  ctx.restore();
  void facing;
}

function drawTitleHeli(ctx, x, y, time) {
  const v = Math.round(y);
  rect(ctx, x, v + 5, 24, 6, '#0c091c'); rect(ctx, x + 4, v + 3, 12, 2, '#1c1838'); rect(ctx, x + 22, v + 4, 12, 2, '#0c091c');
  rect(ctx, x + 33, v + 1, 2, 5, '#0c091c');
  const blade = Math.sin(time * 30) > 0 ? 26 : 12;
  rect(ctx, x + 12 - blade / 2, v, blade, 2, '#1c1838');
  rect(ctx, x + 4, v + 8, 12, 1, '#0c091c'); rect(ctx, x + 6, v + 11, 2, 3, '#0c091c'); rect(ctx, x + 16, v + 11, 2, 3, '#0c091c');
  rect(ctx, x + 2, v + 6, 4, 3, '#ffce63');
}
