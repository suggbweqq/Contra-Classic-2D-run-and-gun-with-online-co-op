// Procedural pixel-art bosses. Each boss has a static base rendered once and
// animated details drawn per frame by drawBoss().

import { makeCanvas, rect, linePx } from './art-sprites.js';

const PI = Math.PI;
const BOSS_W = {
  jungle_gate: 120, base_wall: 126, falls_warden: 134, siege_tank: 140,
  frost_walker: 132, energy_core: 106, hangar_gunship: 152, alien_heart: 124,
};
const BOSS_H = {
  jungle_gate: 160, base_wall: 166, falls_warden: 98, siege_tank: 112,
  frost_walker: 152, energy_core: 160, hangar_gunship: 106, alien_heart: 160,
};

function disc(x, cx, cy, r, color) {
  x.fillStyle = color;
  x.beginPath();
  x.arc(cx, cy, r, 0, Math.PI * 2);
  x.fill();
}

function ellipse(x, cx, cy, rx, ry, color) {
  x.fillStyle = color;
  x.beginPath();
  x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  x.fill();
}

function poly(x, pts, color) {
  x.fillStyle = color;
  x.beginPath();
  x.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]);
  x.closePath();
  x.fill();
}

function flashOf(src) {
  const c = makeCanvas(src.width, src.height);
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

// ---------------------------------------------------------------------------
// Static bases
// ---------------------------------------------------------------------------

function baseJungleGate(x) {
  // outer temple frame
  rect(x, 10, 0, 120, 26, '#3a4138');
  rect(x, 10, 0, 120, 4, '#6a765c');
  rect(x, 14, 22, 112, 5, '#232a24');
  rect(x, 0, 24, 28, 132, '#333b32');
  rect(x, 92, 24, 28, 132, '#333b32');
  rect(x, 0, 24, 5, 132, '#5f6c55');
  rect(x, 115, 24, 5, 132, '#1f2620');
  rect(x, 92, 24, 5, 132, '#5f6c55');
  // brick seams
  for (let yy = 38; yy < 152; yy += 16) {
    rect(x, 0, yy, 28, 2, '#232a24'); rect(x, 92, yy, 28, 2, '#232a24');
    rect(x, 10, yy - 8, 2, 8, '#232a24'); rect(x, 106, yy - 8, 2, 8, '#232a24');
  }
  // stepped stone base
  rect(x, 0, 148, 120, 12, '#2b332c');
  rect(x, 0, 148, 120, 3, '#5a674f');
  rect(x, 8, 143, 104, 6, '#3b4539');
  for (let i = 0; i < 7; i++) rect(x, 10 + i * 16, 143, 2, 5, '#20261f');
  // top crown / spikes
  for (let i = 0; i < 6; i++) {
    const sx = 18 + i * 16;
    poly(x, [[sx - 6, 12], [sx, 0], [sx + 6, 12]], i % 2 ? '#55614d' : '#6d7a5f');
    rect(x, sx - 6, 11, 12, 2, '#2a322a');
  }
  // inner dark alcove
  rect(x, 28, 27, 64, 118, '#141a17');
  rect(x, 30, 27, 60, 4, '#0b0f0d');
  // giant carved tiki mask
  rect(x, 34, 36, 52, 92, '#55614c');
  rect(x, 34, 36, 52, 4, '#8a9874');
  rect(x, 36, 40, 4, 88, '#75845f');
  rect(x, 82, 40, 4, 88, '#354031');
  // brow
  rect(x, 38, 46, 44, 10, '#313b2d');
  poly(x, [[38, 56], [50, 50], [58, 58], [40, 62]], '#2a3328');
  poly(x, [[82, 56], [70, 50], [62, 58], [80, 62]], '#2a3328');
  // cheek carvings
  rect(x, 38, 72, 8, 30, '#414c3c'); rect(x, 74, 72, 8, 30, '#414c3c');
  for (let i = 0; i < 3; i++) { rect(x, 39, 76 + i * 8, 6, 2, '#2a3328'); rect(x, 75, 76 + i * 8, 6, 2, '#2a3328'); }
  // nose
  poly(x, [[55, 58], [65, 58], [69, 82], [51, 82]], '#6c7a5b');
  rect(x, 51, 80, 18, 4, '#3a4535');
  // mouth with fangs
  rect(x, 40, 96, 40, 22, '#1a211c');
  rect(x, 40, 96, 40, 3, '#3d4838');
  rect(x, 40, 116, 40, 3, '#3d4838');
  for (let i = 0; i < 5; i++) {
    poly(x, [[43 + i * 8, 99], [47 + i * 8, 109], [51 + i * 8, 99]], '#d9d6b8');
    poly(x, [[43 + i * 8, 115], [47 + i * 8, 106], [51 + i * 8, 115]], '#b9b695');
  }
  // chin
  rect(x, 46, 122, 28, 12, '#49553f');
  rect(x, 50, 126, 20, 3, '#2c362a');
  // side guardian faces
  for (const ox of [2, 94]) {
    rect(x, ox, 62, 24, 28, '#46513f');
    rect(x, ox + 3, 66, 7, 7, '#273128'); rect(x, ox + 14, 66, 7, 7, '#273128');
    rect(x, ox + 5, 84, 14, 3, '#20281f');
    for (let i = 0; i < 4; i++) rect(x, ox + 6 + i * 4, 84, 2, 4, '#c9c7a4');
  }
  // moss and vines
  for (let i = 0; i < 9; i++) {
    const vx = 4 + (i * 37) % 112;
    const vy = [0, 12, 140][i % 3];
    rect(x, vx, vy, 3, 8 + (i * 7) % 18, i % 2 ? '#3f7d45' : '#2e6238');
    rect(x, vx + 1, vy + 6, 1, 10 + (i * 5) % 12, '#66ad5e');
  }
  for (let i = 0; i < 14; i++) rect(x, (i * 29) % 116, 1 + (i % 3) * 3, 4, 2, '#4f8f50');
  // side gun housings
  rect(x, 0, 46, 10, 22, '#1d2422'); rect(x, 0, 50, 8, 14, '#76856a'); rect(x, 0, 52, 6, 10, '#111614');
  rect(x, 110, 92, 10, 22, '#1d2422'); rect(x, 112, 96, 8, 14, '#76856a'); rect(x, 112, 98, 6, 10, '#111614');
}

function baseBaseWall(x) {
  // full armored wall
  rect(x, 0, 0, 126, 166, '#1e2430');
  rect(x, 0, 0, 126, 8, '#56627a');
  rect(x, 0, 8, 126, 4, '#0f131b');
  rect(x, 2, 12, 122, 152, '#394356');
  // panel grid
  for (let yy = 12; yy < 164; yy += 38) {
    rect(x, 2, yy, 122, 3, '#232b3a');
    rect(x, 2, yy + 3, 122, 1, '#4e5c76');
  }
  for (let xx = 2; xx < 126; xx += 31) {
    rect(x, xx, 12, 3, 152, '#232b3a');
    rect(x, xx + 3, 12, 1, 152, '#4e5c76');
  }
  // rivets
  for (let yy = 18; yy < 160; yy += 38) {
    for (let xx = 8; xx < 122; xx += 31) { rect(x, xx, yy, 3, 3, '#9fb0c9'); rect(x, xx + 1, yy + 1, 1, 1, '#e6eefb'); }
  }
  // crenellations / top spikes
  for (let i = 0; i < 5; i++) {
    rect(x, 6 + i * 24, 0, 16, 8, '#46536b'); rect(x, 6 + i * 24, 0, 16, 2, '#9fb0c9');
  }
  // left facing heavy armor face plates
  poly(x, [[0, 14], [26, 22], [26, 60], [0, 70]], '#596780');
  poly(x, [[0, 14], [26, 22], [26, 27], [0, 20]], '#9fb0c9');
  rect(x, 4, 34, 16, 8, '#202838'); rect(x, 6, 36, 12, 3, '#ffcf5a');
  poly(x, [[0, 96], [28, 104], [28, 144], [0, 154]], '#596780');
  poly(x, [[0, 96], [28, 104], [28, 109], [0, 102]], '#9fb0c9');
  rect(x, 6, 118, 16, 8, '#202838'); rect(x, 8, 120, 12, 3, '#ffcf5a');
  // central blast door
  rect(x, 34, 46, 58, 96, '#151b26');
  rect(x, 38, 50, 50, 88, '#2e394c');
  rect(x, 38, 50, 50, 4, '#6d7f9d');
  for (let i = 0; i < 5; i++) {
    rect(x, 40, 58 + i * 16, 46, 3, '#151b26');
    rect(x, 42, 64 + i * 16, 42, 2, '#3d4a60');
  }
  // hazard chevrons bottom
  for (let i = 0; i < 7; i++) {
    poly(x, [[38 + i * 8, 138], [42 + i * 8, 138], [48 + i * 8, 132], [44 + i * 8, 132]], '#d9a531');
  }
  // central shield emblem
  poly(x, [[63, 82], [82, 88], [82, 110], [63, 124], [44, 110], [44, 88]], '#1d2738');
  poly(x, [[63, 86], [78, 91], [78, 108], [63, 119], [48, 108], [48, 91]], '#b9342d');
  rect(x, 61, 92, 4, 20, '#ffdc6a'); rect(x, 55, 97, 16, 4, '#ffdc6a');
  // gun ports left
  rect(x, 0, 30, 12, 18, '#0e131c'); rect(x, 0, 34, 10, 10, '#8394b0');
  rect(x, 0, 112, 12, 18, '#0e131c'); rect(x, 0, 116, 10, 10, '#8394b0');
  // right pipes
  rect(x, 106, 20, 8, 130, '#2a3445'); rect(x, 108, 20, 2, 130, '#5f7290');
  for (let yy = 30; yy < 150; yy += 28) rect(x, 104, yy, 12, 4, '#1a2230');
  // damage streaks
  for (let i = 0; i < 7; i++) rect(x, 18 + (i * 23) % 90, 22 + (i * 31) % 120, 1, 10 + (i % 4) * 5, 'rgba(0,0,0,0.28)');
}

function baseFallsWarden(x) {
  // water guardian serpent head facing left, mechanical/organic
  // coiled tail/body to the right
  ellipse(x, 104, 56, 26, 34, '#1f5b66');
  ellipse(x, 107, 53, 18, 25, '#2f7e86');
  ellipse(x, 101, 48, 8, 14, '#4aa7aa');
  // fins along back
  for (let i = 0; i < 4; i++) {
    poly(x, [[108 + i * 6, 30 - i * 3], [118 + i * 6, 12 - i * 2], [122 + i * 6, 34 - i * 3]], i % 2 ? '#2e9aa2' : '#1f7784');
  }
  // neck connecting head
  rect(x, 78, 38, 34, 38, '#1c5560');
  rect(x, 82, 42, 24, 30, '#2c7882');
  // main skull
  ellipse(x, 62, 50, 46, 30, '#1c505b');
  ellipse(x, 58, 46, 40, 24, '#2b7480');
  ellipse(x, 50, 40, 28, 12, '#3b929b');
  // brow ridge
  poly(x, [[16, 42], [42, 30], [74, 36], [86, 46], [60, 42], [34, 46]], '#17424d');
  // snout / upper jaw
  poly(x, [[8, 48], [40, 42], [72, 48], [82, 62], [36, 64], [10, 60]], '#286b77');
  rect(x, 10, 48, 30, 3, '#54aab0');
  // nostril
  rect(x, 16, 50, 4, 3, '#0e2b33');
  // lower jaw hanging open
  poly(x, [[16, 76], [56, 70], [86, 78], [78, 96], [40, 96], [14, 88]], '#173f4b');
  poly(x, [[22, 82], [56, 78], [80, 84], [74, 92], [42, 92], [20, 88]], '#2a6975');
  // teeth
  for (let i = 0; i < 5; i++) {
    poly(x, [[20 + i * 9, 62], [24 + i * 9, 71], [28 + i * 9, 63]], '#e2f4ef');
    poly(x, [[24 + i * 9, 78], [28 + i * 9, 70], [32 + i * 9, 78]], '#c6e4df');
  }
  // cheek armor plates
  poly(x, [[66, 54], [92, 48], [98, 68], [82, 78], [68, 70]], '#1a4a55');
  poly(x, [[70, 57], [88, 52], [92, 65], [80, 72], [71, 66]], '#3d838c');
  for (let i = 0; i < 3; i++) rect(x, 74 + i * 5, 60, 2, 8, '#173d47');
  // eye socket (glow drawn dynamically)
  ellipse(x, 42, 50, 11, 9, '#0d2b33');
  ellipse(x, 42, 50, 7, 5, '#132f36');
  // horn
  poly(x, [[54, 26], [62, 2], [76, 14], [72, 32]], '#2d8892');
  poly(x, [[58, 24], [63, 8], [70, 16], [68, 28]], '#66c4c6');
  // side cannon pods at lower corners
  rect(x, 4, 76, 20, 16, '#263a45'); rect(x, 8, 80, 12, 8, '#8498a5');
  ellipse(x, 12, 84, 5, 5, '#111b21');
  rect(x, 104, 72, 22, 18, '#263a45'); rect(x, 108, 76, 14, 10, '#8498a5');
  ellipse(x, 118, 81, 6, 6, '#111b21');
  // barnacles / moss
  for (let i = 0; i < 12; i++) {
    const bx = 24 + (i * 37) % 86, by = 30 + (i * 19) % 50;
    rect(x, bx, by, 3, 2, i % 3 === 0 ? '#1f8a57' : '#5fb3b2');
  }
}

function baseSiegeTank(x) {
  // tracks
  rect(x, 2, 84, 136, 28, '#1b2029');
  rect(x, 2, 84, 136, 5, '#4d5666');
  rect(x, 2, 106, 136, 6, '#2f3746');
  rect(x, 2, 84, 8, 28, '#394252'); rect(x, 130, 84, 8, 28, '#394252');
  for (let i = 0; i < 6; i++) {
    const wx = 18 + i * 21;
    disc(x, wx, 98, 11, '#394252'); disc(x, wx, 98, 8, '#5e6a7e'); disc(x, wx, 98, 3, '#1b2029');
    rect(x, wx - 7, 90, 14, 2, '#7d8aa0');
  }
  for (let i = 0; i < 14; i++) rect(x, 10 + i * 9, 85, 4, 3, '#6e7b90');
  // hull
  poly(x, [[8, 58], [130, 58], [138, 72], [132, 88], [6, 88], [0, 72]], '#4e5a49');
  rect(x, 10, 60, 118, 4, '#8a9a74');
  poly(x, [[2, 74], [136, 74], [132, 84], [6, 84]], '#394436');
  // side skirts
  rect(x, 4, 76, 132, 4, '#2a3329');
  rect(x, 12, 68, 30, 8, '#5c6b54');
  rect(x, 100, 68, 26, 8, '#5c6b54');
  // reactive armor blocks
  for (let i = 0; i < 4; i++) { rect(x, 22 + i * 24, 62, 16, 8, '#3e4a3b'); rect(x, 22 + i * 24, 62, 16, 2, '#7f906c'); }
  // red emblem
  rect(x, 100, 60, 16, 8, '#a8322c'); rect(x, 104, 62, 8, 4, '#f2d06b');
  // turret base
  poly(x, [[44, 58], [50, 34], [96, 30], [106, 58]], '#56634f');
  poly(x, [[48, 36], [94, 32], [98, 40], [44, 44]], '#7e8d6e');
  rect(x, 40, 52, 72, 6, '#2e372c');
  // hatch + periscope
  rect(x, 78, 24, 16, 8, '#3d4938'); rect(x, 80, 20, 10, 5, '#6f7e5e'); rect(x, 84, 16, 3, 6, '#22291f');
  // missile pod
  rect(x, 98, 22, 28, 14, '#3d4638'); rect(x, 100, 24, 24, 4, '#7c8b6b');
  for (let i = 0; i < 3; i++) { ellipse(x, 104 + i * 8, 33, 2.4, 2.4, '#161b13'); ellipse(x, 104 + i * 8, 33, 1.2, 1.2, '#ffcf5a'); }
  // smoke stack
  rect(x, 112, 34, 8, 18, '#2c3329'); rect(x, 110, 32, 12, 4, '#59654f');
  // antenna
  linePx(x, 88, 22, 88, 4, 2, '#3d4638'); rect(x, 86, 2, 6, 3, '#e0b84a');
  // bolts
  for (let i = 0; i < 6; i++) rect(x, 14 + i * 21, 64, 2, 2, '#d7d2a8');
  // armored front plow
  poly(x, [[0, 76], [12, 70], [12, 92], [0, 100]], '#333d30');
  poly(x, [[0, 76], [10, 72], [10, 76], [0, 82]], '#8b9a79');
  // turret pivot hidden under dynamic barrel
  disc(x, 56, 42, 8, '#2b3328');
}

function baseFrostWalker(x) {
  // huge ice golem / walker facing left
  const ice = '#7fb3dc', iceMid = '#5687b6', iceLt = '#c4e6fb', iceHi = '#f2fbff', deep = '#284b73', shade = '#3d6a98';
  // legs
  for (const [lx, lw] of [[24, 26], [78, 28]]) {
    poly(x, [[lx, 100], [lx + lw, 96], [lx + lw + 6, 146], [lx - 2, 150]], iceMid);
    poly(x, [[lx, 100], [lx + 8, 98], [lx + 6, 146], [lx - 2, 150]], ice);
    poly(x, [[lx - 8, 140], [lx + lw + 8, 136], [lx + lw + 10, 152], [lx - 10, 152]], deep);
    poly(x, [[lx - 6, 140], [lx + lw + 4, 137], [lx + lw + 5, 142], [lx - 5, 145]], iceLt);
    // cracks
    linePx(x, lx + 12, 112, lx + 8, 128, 2, deep); linePx(x, lx + 8, 128, lx + 16, 138, 2, shade);
    for (let k = 0; k < 6; k++) poly(x, [[lx + 2 + k * 4, 138], [lx + 4 + k * 4, 126 - (k % 3) * 3], [lx + 6 + k * 4, 138]], iceHi);
  }
  // pelvis
  poly(x, [[28, 86], [104, 82], [108, 110], [22, 112]], shade);
  poly(x, [[30, 88], [100, 84], [102, 96], [26, 98]], iceMid);
  // torso - massive crystalline
  poly(x, [[16, 44], [44, 22], [90, 20], [118, 42], [106, 92], [28, 94]], iceMid);
  poly(x, [[22, 44], [46, 26], [86, 24], [110, 44], [98, 78], [34, 80]], ice);
  poly(x, [[30, 42], [48, 30], [82, 28], [100, 44], [90, 58], [40, 60]], iceLt);
  // chest crack lines
  linePx(x, 44, 30, 52, 54, 2, iceHi); linePx(x, 52, 54, 42, 74, 2, shade);
  linePx(x, 84, 26, 78, 52, 2, iceHi); linePx(x, 78, 52, 88, 76, 2, deep);
  // shoulder pauldrons with crystal spikes
  poly(x, [[4, 52], [34, 34], [42, 56], [26, 74], [6, 70]], iceMid);
  poly(x, [[8, 52], [32, 38], [36, 54], [24, 68], [10, 64]], iceLt);
  for (let i = 0; i < 3; i++) poly(x, [[8 + i * 9, 44 - i * 2], [14 + i * 9, 22 - i * 3], [22 + i * 9, 40 - i * 2]], i % 2 ? iceHi : iceLt);
  poly(x, [[108, 38], [128, 44], [132, 72], [114, 86], [100, 66]], shade);
  poly(x, [[112, 42], [124, 48], [126, 68], [114, 78], [104, 64]], iceMid);
  for (let i = 0; i < 3; i++) poly(x, [[108 + i * 7, 44], [114 + i * 7, 18 + i * 3], [120 + i * 7, 46]], iceLt);
  // head/crown
  poly(x, [[42, 10], [56, 2], [78, 4], [86, 16], [78, 38], [48, 38]], ice);
  poly(x, [[46, 14], [58, 6], [76, 8], [82, 18], [74, 30], [50, 30]], iceLt);
  poly(x, [[48, 24], [60, 20], [82, 24], [76, 36], [52, 36]], deep);
  poly(x, [[52, 30], [60, 26], [68, 30], [74, 28], [70, 34], [56, 34]], '#e8fbff');
  // crown crystals
  poly(x, [[46, 10], [44, -2], [56, 6]], iceHi); poly(x, [[58, 4], [64, -6 + 2], [70, 4]], iceHi); poly(x, [[74, 6], [86, -2], [82, 14]], iceLt);
  // frost patches
  for (let i = 0; i < 12; i++) rect(x, 24 + (i * 37) % 80, 34 + (i * 23) % 70, 3, 2, 'rgba(240,251,255,0.65)');
}

function baseEnergyCore(x) {
  // reactor frame 106 x 160
  rect(x, 12, 0, 82, 10, '#1c3f4d'); rect(x, 12, 0, 82, 3, '#4f97a8');
  rect(x, 6, 10, 94, 8, '#0f2a35');
  rect(x, 12, 146, 82, 14, '#1c3f4d'); rect(x, 12, 148, 82, 3, '#4f97a8'); rect(x, 20, 154, 66, 4, '#0d222c');
  // side pylons
  for (const [px, flip] of [[0, 1], [84, 1]]) {
    rect(x, px, 16, 22, 132, '#102b36');
    rect(x, px + 2, 16, 4, 132, '#2a6070');
    rect(x, px + 14, 16, 4, 132, '#0a1c24');
    for (let yy = 24; yy < 144; yy += 24) {
      rect(x, px - 2, yy, 26, 5, '#1e4d5b'); rect(x, px - 2, yy, 26, 1, '#4c9aab');
      rect(x, px + 8, yy - 8, 6, 8, '#0a1b23'); rect(x, px + 9, yy - 6, 4, 4, yy % 3 ? '#2bd4de' : '#ffb347');
    }
  }
  // cable bundles top/bottom
  for (let i = 0; i < 6; i++) {
    const cx = 26 + i * 10;
    linePx(x, cx, 12, cx + (i - 2.5) * 2, 22, 2, i % 2 ? '#2a6070' : '#3c7f90');
    linePx(x, cx, 148, cx + (i - 2.5) * 2, 138, 2, i % 2 ? '#2a6070' : '#3c7f90');
  }
  // central chamber rings
  rect(x, 24, 22, 58, 116, '#07151c');
  rect(x, 26, 22, 54, 3, '#163c49'); rect(x, 26, 135, 54, 3, '#163c49');
  for (const cy of [46, 90]) {
    disc(x, 53, cy, 24, '#123f4c'); disc(x, 53, cy, 20, '#1a5c6c'); disc(x, 53, cy, 16, '#0a222b');
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * PI * 2;
      rect(x, Math.round(53 + Math.cos(a) * 21) - 2, Math.round(cy + Math.sin(a) * 21) - 2, 4, 4, '#45a5b5');
    }
  }
  // central column spine
  rect(x, 49, 22, 8, 116, '#163f4c'); rect(x, 51, 22, 4, 116, '#2a7284');
  // hazard stripes base
  for (let i = 0; i < 8; i++) poly(x, [[20 + i * 9, 158], [24 + i * 9, 158], [28 + i * 9, 152], [24 + i * 9, 152]], i % 2 ? '#161616' : '#e0b23c');
  // glass reflection
  rect(x, 30, 26, 2, 100, 'rgba(140,244,242,0.18)');
}

function baseHangarGunship(x) {
  // heavy attack helicopter facing left
  // tail boom
  poly(x, [[92, 44], [148, 28], [150, 42], [100, 64]], '#3f4a3d');
  poly(x, [[92, 44], [148, 28], [148, 32], [94, 50]], '#6f7c64');
  // tail fin
  poly(x, [[132, 30], [148, 6], [152, 28], [142, 46]], '#4b5746');
  poly(x, [[140, 18], [150, 4], [152, 24]], '#8a987c');
  // stabilizer
  poly(x, [[122, 50], [152, 50], [152, 58], [122, 60]], '#354032');
  // main fuselage
  ellipse(x, 68, 54, 46, 26, '#2f3a31');
  poly(x, [[18, 50], [36, 30], [78, 24], [110, 36], [116, 62], [98, 78], [34, 82], [16, 66]], '#47543f');
  poly(x, [[20, 50], [38, 32], [76, 26], [104, 36], [108, 42], [74, 34], [42, 40], [26, 54]], '#7c8a68');
  poly(x, [[18, 66], [36, 80], [96, 78], [112, 64], [112, 74], [96, 88], [34, 90], [14, 74]], '#2a342b');
  // cockpit glass canopy
  poly(x, [[16, 54], [30, 36], [52, 32], [54, 54]], '#173a4c');
  poly(x, [[20, 52], [31, 39], [47, 35], [48, 52]], '#3fa5c4');
  poly(x, [[23, 48], [31, 40], [40, 37], [32, 47]], '#a8ecf8');
  rect(x, 51, 32, 3, 22, '#243129');
  // side door + window
  rect(x, 64, 38, 20, 22, '#263128'); rect(x, 67, 41, 14, 10, '#2f6d84'); rect(x, 68, 42, 5, 4, '#7fd2e8');
  // stub wing + rocket pods
  poly(x, [[62, 62], [112, 62], [120, 72], [58, 74]], '#39453a');
  rect(x, 60, 70, 52, 5, '#1f2820');
  rect(x, 64, 74, 24, 11, '#2d382e'); rect(x, 66, 76, 20, 4, '#72815f');
  for (let i = 0; i < 3; i++) { disc(x, 69 + i * 7, 82, 2.6, '#0e130f'); disc(x, 69 + i * 7, 82, 1.2, '#ffb347'); }
  rect(x, 96, 74, 20, 9, '#3b4739'); rect(x, 98, 75, 16, 3, '#82916c');
  // engine housing
  rect(x, 82, 24, 34, 16, '#2b352c'); rect(x, 84, 22, 28, 5, '#5e6d54');
  for (let i = 0; i < 4; i++) rect(x, 88 + i * 6, 30, 3, 7, '#131a13');
  // exhaust
  rect(x, 112, 28, 10, 10, '#1c211b'); rect(x, 118, 30, 4, 6, '#4f5c49');
  // landing skids
  linePx(x, 44, 86, 42, 100, 3, '#1e2620'); linePx(x, 86, 86, 88, 100, 3, '#1e2620');
  rect(x, 26, 99, 44, 4, '#28322a'); rect(x, 26, 99, 44, 1, '#7b8868');
  rect(x, 74, 99, 30, 4, '#28322a'); rect(x, 74, 99, 30, 1, '#7b8868');
  // cockpit gun mount base
  rect(x, 14, 70, 16, 12, '#222b24'); rect(x, 16, 72, 10, 6, '#61705a');
  // markings
  rect(x, 72, 54, 4, 4, '#f0c24a'); rect(x, 78, 52, 2, 8, '#f0c24a');
  // armor rivets
  for (let i = 0; i < 10; i++) rect(x, 34 + i * 7, 70, 2, 2, '#b8c4a0');
  // nose sensor
  rect(x, 10, 60, 10, 6, '#1c241d'); rect(x, 10, 61, 7, 2, '#ffd35c');
}

function baseAlienHeart(x) {
  // giant pulsating alien heart with embedded face
  const flesh = '#5a1a6e', fleshDk = '#35104a', fleshMid = '#7b2a92', fleshLt = '#b344c7', hi = '#e07af0', green = '#c9f04a';
  // arteries/tentacles at bottom and sides
  poly(x, [[18, 118], [2, 140], [12, 150], [30, 132], [40, 150], [54, 158], [40, 116]], fleshDk);
  poly(x, [[80, 118], [90, 146], [104, 158], [112, 150], [98, 134], [118, 142], [106, 118]], fleshDk);
  poly(x, [[30, 10], [40, 0], [52, 12], [64, 2], [74, 14], [88, 4], [94, 20]], fleshMid);
  // heart top lobes
  ellipse(x, 40, 42, 28, 30, flesh);
  ellipse(x, 84, 42, 28, 30, flesh);
  ellipse(x, 38, 38, 21, 21, fleshMid);
  ellipse(x, 84, 38, 21, 21, fleshMid);
  ellipse(x, 34, 32, 11, 9, fleshLt);
  ellipse(x, 82, 30, 12, 9, fleshLt);
  ellipse(x, 32, 28, 5, 4, hi);
  ellipse(x, 80, 26, 5, 4, hi);
  // main ventricle
  ellipse(x, 62, 92, 48, 46, flesh);
  ellipse(x, 62, 92, 40, 38, fleshMid);
  ellipse(x, 62, 98, 30, 28, '#8f35a6');
  // lower taper
  poly(x, [[28, 120], [96, 120], [86, 148], [62, 158], [38, 148]], flesh);
  poly(x, [[40, 124], [84, 124], [76, 144], [62, 152], [48, 144]], fleshDk);
  // central maw
  ellipse(x, 62, 98, 24, 20, '#1a0624');
  ellipse(x, 62, 98, 20, 16, '#320b40');
  // teeth around the maw
  for (let i = 0; i < 7; i++) {
    poly(x, [[42 + i * 6, 82], [45 + i * 6, 92 + (i === 3 ? 3 : 0)], [48 + i * 6, 82]], '#e8f0db');
    poly(x, [[42 + i * 6, 114], [45 + i * 6, 103 - (i === 3 ? 3 : 0)], [48 + i * 6, 114]], '#c5d2b5');
  }
  // glowing green sacs / pustules
  for (const [px, py, r] of [[26, 74, 6], [96, 70, 7], [88, 108, 5], [34, 106, 5], [62, 56, 5], [112, 96, 4], [12, 100, 4]]) {
    disc(x, px, py, r + 2, '#3a0d4c'); disc(x, px, py, r, '#7fbf2f'); disc(x, px, py, r * 0.55, green); disc(x, px - 1, py - 1, Math.max(1, r * 0.25), '#f6ffd0');
  }
  // veins
  x.strokeStyle = '#3a0d4c'; x.lineWidth = 2;
  for (const [sx2, sy2, cx2, cy2, ex, ey] of [[32, 58, 24, 80, 40, 100], [94, 52, 104, 76, 90, 100], [62, 44, 64, 52, 62, 74], [48, 124, 44, 136, 52, 148], [78, 126, 82, 140, 70, 150]]) {
    x.beginPath(); x.moveTo(sx2, sy2); x.quadraticCurveTo(cx2, cy2, ex, ey); x.stroke();
  }
  // spine spikes
  for (let i = 0; i < 5; i++) poly(x, [[22 + i * 20, 20 + (i % 2) * 3], [26 + i * 20, 6], [32 + i * 20, 20]], i % 2 ? fleshLt : '#9a3cb0');
  // texture blotches
  for (let i = 0; i < 18; i++) rect(x, 20 + (i * 37) % 84, 26 + (i * 29) % 110, 3, 2, 'rgba(255,255,255,0.12)');
}

const BASE_BUILDERS = {
  jungle_gate: baseJungleGate,
  base_wall: baseBaseWall,
  falls_warden: baseFallsWarden,
  siege_tank: baseSiegeTank,
  frost_walker: baseFrostWalker,
  energy_core: baseEnergyCore,
  hangar_gunship: baseHangarGunship,
  alien_heart: baseAlienHeart,
};

const bossCache = new Map();

function getBossArt(type) {
  let art = bossCache.get(type);
  if (!art) {
    const w = BOSS_W[type] || 120;
    const h = BOSS_H[type] || 120;
    const base = makeCanvas(w, h);
    (BASE_BUILDERS[type] || baseJungleGate)(base.getContext('2d'));
    art = { base, flash: flashOf(base), w, h };
    bossCache.set(type, art);
  }
  return art;
}

export function drawBoss(ctx, boss, camX, time) {
  if (!boss) return;
  const art = getBossArt(boss.type);
  const tx = Math.round(boss.x - camX);
  const ty = Math.round(boss.y);
  if (tx > 520 || tx + art.w < -40) return;
  const enraged = boss.phase >= 2;
  const dying = boss.state === 'dying';
  const t = time;

  // Some bosses pulse gently; a subtle scale keeps their hit geometry readable.
  const pulse = boss.type === 'alien_heart' ? 1 + Math.sin(t * 5.2) * 0.018 : 1;
  ctx.save();
  if (pulse !== 1) {
    ctx.translate(tx + art.w / 2, ty + art.h / 2);
    ctx.scale(pulse, pulse);
    ctx.translate(-(tx + art.w / 2), -(ty + art.h / 2));
  }

  if (dying) {
    // flickering, charred boss during its death throes
    const white = Math.sin(t * 42) > 0.55;
    ctx.globalAlpha = 0.92;
    ctx.drawImage(white ? art.flash : art.base, tx, ty);
    ctx.globalAlpha = 1;
    ctx.restore();
    return;
  }

  ctx.drawImage(boss.hitFlash ? art.flash : art.base, tx, ty);

  // ------------------------- animated overlays -------------------------
  if (boss.type === 'jungle_gate') {
    const eyeCol = enraged ? '#ff4030' : '#ffd23e';
    const pulse = 0.75 + 0.25 * Math.sin(t * 5);
    for (const ex of [44, 68]) {
      rect(ctx, tx + ex, ty + 62, 10, 5, '#1a1008');
      rect(ctx, tx + ex + 1, ty + 63, 8, 3, eyeCol);
      rect(ctx, tx + ex + 3, ty + 63, 2, 2, '#fff6c2');
      ctx.fillStyle = enraged ? 'rgba(255,64,48,0.18)' : 'rgba(255,210,62,0.14)';
      ctx.beginPath(); ctx.arc(tx + ex + 5, ty + 64, 12 * pulse, 0, PI * 2); ctx.fill();
    }
    // arcane glow inside mouth
    rect(ctx, tx + 44, ty + 102, 32, 12, enraged ? '#a8201b' : '#4b2414');
    for (let k = 0; k < 4; k++) rect(ctx, tx + 46 + k * 8, ty + 104 + (k % 2) * 2, 3, 5, enraged ? '#ff8b5a' : '#ffbb47');
    // rune pulses on pillars
    const rp = 0.5 + 0.5 * Math.sin(t * 3.4);
    for (const ry of [72, 100, 128]) {
      rect(ctx, tx + 8, ty + ry, 10, 2, `rgba(255,${enraged ? 90 : 200},60,${0.3 + rp * 0.6})`);
      rect(ctx, tx + 100, ty + ry, 10, 2, `rgba(255,${enraged ? 90 : 200},60,${0.3 + rp * 0.6})`);
    }
    // cannon glow
    const cg = 0.5 + 0.5 * Math.sin(t * 7);
    rect(ctx, tx + 0, ty + 56, 3, 5, `rgba(255,150,40,${0.5 + cg * 0.5})`);
    rect(ctx, tx + 110, ty + 102, 3, 5, `rgba(255,150,40,${0.5 + cg * 0.5})`);
  } else if (boss.type === 'base_wall') {
    // sweeping scanner light
    const scan = (Math.sin(t * 1.6) * 0.5 + 0.5) * 80;
    ctx.fillStyle = enraged ? 'rgba(255,70,60,0.35)' : 'rgba(255,90,90,0.28)';
    ctx.fillRect(tx + 34, ty + 76 + scan * 0.6, 58, 3);
    // center core eye
    const coreCol = enraged ? '#ff5a4a' : '#ffd35c';
    rect(ctx, tx + 55, ty + 57, 16, 10, '#0f141d');
    rect(ctx, tx + 57, ty + 59, 12, 6, coreCol);
    rect(ctx, tx + 61, ty + 60, 4, 4, '#fff9dd');
    ctx.fillStyle = enraged ? 'rgba(255,90,74,0.20)' : 'rgba(255,211,92,0.16)';
    ctx.beginPath(); ctx.arc(tx + 63, ty + 62, 12 + Math.sin(t * 6) * 2, 0, PI * 2); ctx.fill();
    // warning beacons
    for (const [bx, by, ph] of [[10, 24, 0], [10, 54, 1.4], [112, 24, 2.2], [112, 132, 0.7]]) {
      const on = Math.sin(t * 6 + ph) > 0.1;
      rect(ctx, tx + bx, ty + by, 4, 4, on ? (enraged ? '#ff4030' : '#ff8b3a') : '#3a2020');
      if (on) { ctx.fillStyle = enraged ? 'rgba(255,64,48,0.2)' : 'rgba(255,139,58,0.16)'; ctx.beginPath(); ctx.arc(tx + bx + 2, ty + by + 2, 8, 0, PI * 2); ctx.fill(); }
    }
    // gun muzzle flicker
    if (Math.sin(t * 9) > 0.84) {
      rect(ctx, tx - 5, ty + 36, 8, 6, '#fff2a8'); rect(ctx, tx - 8, ty + 38, 5, 2, '#ffb347');
      rect(ctx, tx - 4, ty + 118, 7, 6, '#fff2a8');
    }
  } else if (boss.type === 'falls_warden') {
    // glowing eye tracking the aim angle
    const lx = Math.cos(boss.aim) * 2.4;
    const ly = Math.sin(boss.aim) * 1.8;
    ctx.fillStyle = '#7de3ff';
    ctx.beginPath(); ctx.arc(tx + 42 + lx, ty + 50 + ly, 5.2, 0, PI * 2); ctx.fill();
    ctx.fillStyle = enraged ? '#ff6b4a' : '#d9fbff';
    ctx.beginPath(); ctx.arc(tx + 42 + lx, ty + 50 + ly, 2.8, 0, PI * 2); ctx.fill();
    ctx.fillStyle = enraged ? 'rgba(255,107,74,0.18)' : 'rgba(125,227,255,0.16)';
    ctx.beginPath(); ctx.arc(tx + 42, ty + 50, 14 + Math.sin(t * 5) * 2, 0, PI * 2); ctx.fill();
    // waterfall pouring from mouth and sides
    for (let k = 0; k < 3; k++) {
      const off = Math.sin(t * 6 + k * 1.3) * 2;
      const hgt = 12 + k * 5;
      rect(ctx, tx + 26 + k * 9 + off, ty + 92, 5, hgt, k === 0 ? '#c8f7ff' : '#74cfe0');
      rect(ctx, tx + 34 + k * 9 + off, ty + 92, 2, hgt + 5, '#e8fdff');
    }
    for (const [wx, ph] of [[8, 0], [116, 1.4]]) {
      if (Math.sin(t * 4 + ph) > 0) rect(ctx, tx + wx, ty + 92, 3, 7, '#bfeff8');
    }
    // cannon muzzle charge
    const ch = 0.5 + 0.5 * Math.sin(t * 8);
    rect(ctx, tx + 8, ty + 82, 8, 4, `rgba(255,220,110,${0.4 + ch * 0.6})`);
    rect(ctx, tx + 114, ty + 79, 8, 4, `rgba(255,220,110,${0.4 + ch * 0.6})`);
  } else if (boss.type === 'siege_tank') {
    // dynamic main cannon aimed toward the target
    const px = tx + 56, py = ty + 42;
    const ang = Math.max(-1.15, Math.min(0.75, Math.sin(boss.aim) > 0 ? Math.min(boss.aim, 0.75) : Math.max(boss.aim, -1.15)));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    rect(ctx, -60, -6, 64, 12, '#283228');
    rect(ctx, -58, -5, 62, 3, '#6d7c5d');
    rect(ctx, -58, 2, 62, 3, '#1b221a');
    rect(ctx, -64, -8, 10, 16, '#3f4c3a');
    rect(ctx, -64, -7, 10, 2, '#85966f');
    rect(ctx, -2, -8, 16, 16, '#364234');
    ctx.restore();
    disc(ctx, px, py, 7, '#222a20'); disc(ctx, px, py, 4, '#8b9a78');
    // recoil flash
    if (Math.sin(t * 10.5) > 0.9) {
      const fx = px + Math.cos(ang) * -68, fy = py + Math.sin(ang) * -68;
      rect(ctx, fx - 4, fy - 4, 8, 8, '#fff2a8'); rect(ctx, fx - 8, fy - 2, 6, 4, '#ffb347');
    }
    // engine smoke / exhaust
    for (let k = 0; k < 4; k++) {
      const age = (t * 0.9 + k * 0.25) % 1;
      rect(ctx, tx + 118 + age * 14, ty + 28 - age * 18, 4, 4, `rgba(70,74,66,${0.5 * (1 - age)})`);
    }
    // headlights
    const blink = 0.65 + 0.35 * Math.sin(t * 6);
    rect(ctx, tx + 4, ty + 70, 4, 4, `rgba(255,236,150,${blink})`);
    // antenna light
    if (Math.sin(t * 4) > 0) rect(ctx, tx + 86, ty + 0, 5, 4, enraged ? '#ff4030' : '#ffe36a');
    // tread motion glints
    for (let k = 0; k < 3; k++) {
      const move = (t * 26 + k * 16) % 48;
      rect(ctx, tx + 6 + ((Math.floor(t * 10) + k) % 2) * 124, ty + 84, 8, 3, '#7b889d');
      void move;
    }
  } else if (boss.type === 'frost_walker') {
    const cx = tx + 62, cy = ty + 62;
    const cg = 0.7 + 0.3 * Math.sin(t * 6);
    // chest core
    ctx.fillStyle = '#0e2b46'; ctx.beginPath(); ctx.arc(cx, cy, 15, 0, PI * 2); ctx.fill();
    ctx.fillStyle = enraged ? '#ff7a5c' : '#58d8ff'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, PI * 2); ctx.fill();
    ctx.fillStyle = '#e8fbff'; ctx.beginPath(); ctx.arc(cx, cy, 5 + cg * 2, 0, PI * 2); ctx.fill();
    ctx.strokeStyle = enraged ? 'rgba(255,122,92,0.5)' : 'rgba(88,216,255,0.45)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 17 + Math.sin(t * 4) * 2, 0, PI * 2); ctx.stroke();
    // eye glow
    rect(ctx, tx + 56, ty + 29, 8, 4, enraged ? '#ff6b4a' : '#8ff4ff');
    rect(ctx, tx + 59, ty + 30, 3, 2, '#ffffff');
    ctx.fillStyle = enraged ? 'rgba(255,107,74,0.2)' : 'rgba(143,244,255,0.16)';
    ctx.beginPath(); ctx.arc(tx + 60, ty + 31, 11, 0, PI * 2); ctx.fill();
    // arm cannon glow on left shoulder
    if (Math.sin(t * 7.5) > 0.2) {
      rect(ctx, tx - 2, ty + 66, 8, 8, enraged ? 'rgba(255,120,90,0.9)' : 'rgba(140,240,255,0.9)');
      rect(ctx, tx + 0, ty + 68, 4, 4, '#ffffff');
    }
    // drifting ice shards around body
    for (let k = 0; k < 4; k++) {
      const a = t * 1.6 + (k / 4) * PI * 2;
      const ox = tx + 64 + Math.cos(a) * 44, oy = ty + 72 + Math.sin(a) * 26;
      rect(ctx, Math.round(ox), Math.round(oy), 3, 3, '#dff6ff');
      rect(ctx, Math.round(ox) + 1, Math.round(oy) - 2, 1, 7, '#9bd8f5');
    }
  } else if (boss.type === 'energy_core') {
    // pulsing reactor orbs + rotating plasma rings
    for (const [cy, radius] of [[46, 16], [90, 16]]) {
      const cx = tx + 53;
      const p = 0.75 + 0.25 * Math.sin(t * 7 + cy);
      ctx.fillStyle = enraged ? `rgba(255,90,80,${0.25 + p * 0.25})` : `rgba(80,235,255,${0.22 + p * 0.25})`;
      ctx.beginPath(); ctx.arc(cx, ty + cy, radius + 16, 0, PI * 2); ctx.fill();
      disc(ctx, cx, ty + cy, radius, enraged ? '#7a1d2a' : '#0f4d61');
      disc(ctx, cx, ty + cy, radius - 3, enraged ? '#ff5a4a' : '#22c7de');
      disc(ctx, cx, ty + cy, (radius - 8) * p + 2, enraged ? '#ffd0a8' : '#c8fdff');
      disc(ctx, cx, ty + cy, 3, '#ffffff');
      // rotating orbit sparks
      for (let k = 0; k < 3; k++) {
        const a = t * (enraged ? 4.2 : 2.8) + k * (PI * 2 / 3) + cy;
        rect(ctx, Math.round(cx + Math.cos(a) * (radius + 5)) - 1, Math.round(ty + cy + Math.sin(a) * (radius + 5)) - 1, 3, 3, enraged ? '#ffd08a' : '#b8fdff');
      }
    }
    // linking energy column pulses
    const lp = 0.6 + 0.4 * Math.sin(t * 9);
    rect(ctx, tx + 50, ty + 58, 6, 20, `rgba(190,253,255,${lp})`);
    rect(ctx, tx + 52, ty + 60, 2, 16, '#ffffff');
    // arcing electricity from pylons to core
    if (Math.sin(t * 13) > 0.2) {
      ctx.strokeStyle = enraged ? '#ffb38a' : '#b8fdff'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx + 20, ty + 58); ctx.lineTo(tx + 30, ty + 50 + (Math.sin(t * 30) > 0 ? 5 : -5)); ctx.lineTo(tx + 38, ty + 48); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx + 86, ty + 88); ctx.lineTo(tx + 74, ty + 80 + (Math.sin(t * 27) > 0 ? -5 : 5)); ctx.lineTo(tx + 68, ty + 84); ctx.stroke();
    }
    // flashing pylon lamps
    for (let i = 0; i < 5; i++) {
      const yy = 30 + i * 24;
      const on = Math.sin(t * 6 + i * 1.3) > 0;
      rect(ctx, tx + 8, ty + yy, 4, 4, on ? '#7df9ff' : '#1a424e');
      rect(ctx, tx + 94, ty + yy, 4, 4, on ? '#ffb347' : '#4a3a22');
    }
  } else if (boss.type === 'hangar_gunship') {
    // main rotor (spinning blur)
    const cx = tx + 68, cy = ty - 2;
    const spread = Math.abs(Math.sin(t * 24)) * 38 + 22;
    rect(ctx, Math.round(cx - spread), cy, Math.round(spread * 2), 3, '#b9c6a0');
    rect(ctx, Math.round(cx - spread * 0.7), cy - 1, Math.round(spread * 1.4), 1, '#5f6d54');
    rect(ctx, cx - 3, cy + 2, 6, 12, '#303b2f');
    // tail rotor
    const tr = 12;
    const ta = Math.sin(t * 26) > 0 ? 1 : 0.25;
    rect(ctx, tx + 148 - 1, ty + 20 - Math.round(tr * ta), 3, Math.round(tr * 2 * ta), '#b9c6a0');
    rect(ctx, tx + 134, ty + 19, 16, 3, '#4b5746');
    disc(ctx, tx + 150, ty + 20, 3, '#28322a');
    // under-nose chain gun aimed at target
    let ang = Math.max(-0.9, Math.min(0.9, boss.aim));
    ctx.save();
    ctx.translate(tx + 22, ty + 76);
    ctx.rotate(ang);
    rect(ctx, -26, -3, 28, 6, '#1e2620');
    rect(ctx, -26, -3, 26, 2, '#6f7d62');
    rect(ctx, -30, -2, 5, 4, '#c8d3ae');
    rect(ctx, 0, -6, 8, 12, '#2c372c');
    // barrel spins / recoil flash
    if (Math.sin(t * 19) > 0.86) {
      rect(ctx, -38, -4, 9, 8, '#fff2a8'); rect(ctx, -44, -2, 7, 4, '#ffb347');
    }
    ctx.restore();
    // cockpit instrument glow
    rect(ctx, tx + 30, ty + 39, 8, 3, `rgba(125,227,255,${0.55 + 0.4 * Math.sin(t * 4)})`);
    // engine exhaust heat
    const ex = 0.5 + 0.5 * Math.sin(t * 15);
    rect(ctx, tx + 121, ty + 31, 4, 4, `rgba(255,150,60,${0.4 + ex * 0.5})`);
    // blinking nav lights
    if (Math.sin(t * 5) > 0.2) { rect(ctx, tx + 148, ty + 52, 4, 3, '#ff4f3c'); ctx.fillStyle = 'rgba(255,79,60,0.2)'; ctx.beginPath(); ctx.arc(tx + 150, ty + 53, 8, 0, PI * 2); ctx.fill(); }
    if (Math.sin(t * 5 + 2) > 0.2) rect(ctx, tx + 16, ty + 96, 3, 3, '#7dff9a');
    // rocket pod glow
    for (let i = 0; i < 3; i++) rect(ctx, tx + 68 + i * 7, ty + 81, 2, 2, `rgba(255,190,80,${0.5 + 0.5 * Math.sin(t * 8 + i)})`);
  } else if (boss.type === 'alien_heart') {
    // pulsating maw core
    const cx = tx + 62, cy = ty + 98;
    const beat = 0.5 + 0.5 * Math.sin(t * 7.5);
    ctx.fillStyle = enraged ? `rgba(255,80,100,${0.25 + beat * 0.3})` : `rgba(200,80,240,${0.2 + beat * 0.25})`;
    ctx.beginPath(); ctx.arc(cx, cy, 24 + beat * 5, 0, PI * 2); ctx.fill();
    disc(ctx, cx, cy, 9 + beat * 3, '#16041e');
    disc(ctx, cx, cy, 5 + beat * 2, enraged ? '#ff5a6e' : '#e17cf5');
    disc(ctx, cx, cy, 2, '#fff3ff');
    // eyes on the lobes opening / glowing
    for (const [ex, ey, ph] of [[34, 52, 0], [90, 50, 1.7], [28, 84, 3.1], [96, 86, 4.2]]) {
      const open = Math.sin(t * 2.2 + ph) > -0.5;
      rect(ctx, tx + ex - 6, ty + ey - 3, 12, 6, '#1a0624');
      if (open) {
        rect(ctx, tx + ex - 4, ty + ey - 2, 8, 4, enraged ? '#ff6b4a' : '#d7ff4f');
        rect(ctx, tx + ex - 1, ty + ey - 1, 2, 2, '#1a0624');
      } else rect(ctx, tx + ex - 4, ty + ey, 8, 1, '#7b2a92');
    }
    // green bubbling veins
    for (let k = 0; k < 5; k++) {
      const px = tx + 24 + ((k * 23 + t * 20) % 78);
      const py = ty + 120 + Math.sin(t * 3 + k) * 8;
      rect(ctx, Math.round(px), Math.round(py), 2, 2, `rgba(215,255,79,${0.5 + 0.5 * Math.sin(t * 5 + k)})`);
    }
    // writhing tentacles below
    for (let k = 0; k < 4; k++) {
      const bx = tx + 22 + k * 26;
      const sway = Math.sin(t * 3 + k * 1.4) * 7;
      linePx(ctx, bx, ty + 136, bx + sway, ty + 154, 3, k % 2 ? '#8f2fa6' : '#6f2285');
      rect(ctx, Math.round(bx + sway), ty + 154, 4, 4, '#c9f04a');
    }
  }

  ctx.restore();
}
