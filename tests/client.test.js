// Frontend "browser" tests: loads the REAL public/index.html + public/js/main.js
// inside jsdom (with a recording Canvas 2D context and a silent WebAudio stub)
// and drives it through real DOM events and a real Socket.IO connection to the
// real server. Also spawns two independent client processes for online co-op.
//
// Not a substitute for a physical device/browser test: CSS layout, GPU/canvas
// rasterisation, real touch digitizers, audio output and WebSocket transport
// are simulated or covered elsewhere (see README "Testing").

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createGameServer } from '../server.js';
import { launchClient, sleep } from './client-harness.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const results = [];
let failed = 0;
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    failed++;
    results.push({ name, ok: false, err });
    console.log(`  FAIL  ${name} (${Date.now() - t0} ms)\n        ${String((err && err.stack) || err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

const server = createGameServer({ quiet: true, corsOrigins: '*' });
const { port } = await server.listen(0, '127.0.0.1');
const URL = `http://127.0.0.1:${port}`;
const apiStatus = async () => (await (await fetch(URL + '/api/status')).json());
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

console.log(`\nCONTRA CLASSIC frontend (jsdom) tests (${URL})\n`);

// ============================================================================
// 1. Boot, auto-discovery, title screen, render loop
// ============================================================================
await test('boot: auto-connects, shows title, renders every frame, hides touch/pause UI on desktop title', async () => {
  const c = await launchClient({ backendUrl: URL });
  try {
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: 'connection pill ONLINE' });
    assert.equal(c.$('conn-status').className, 'status online');
    assert.equal(c.screen(), 'title');
    assert.equal(c.activeScreen(), 'scr-title');
    assert.ok(c.document.body.classList.contains('crt-on'), 'CRT scanlines default on for desktop');
    assert.ok(!c.document.body.classList.contains('touch-on'), 'touch controls off by default on desktop');
    // No backend URL entry exists anywhere: players never type a server address.
    assert.equal(c.document.querySelectorAll('input[type="url"]').length, 0);
    const urlText = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    assert.ok(!/backend url|server url|enter.*server/i.test(urlText), 'no backend URL input in markup');
    // All required menu buttons exist with their labels.
    const labels = ['btn-solo', 'btn-online', 'btn-stages', 'btn-difficulty', 'btn-settings', 'btn-join', 'btn-sound'].map((id) => norm(c.$(id).textContent));
    assert.match(labels[0], /PLAY SOLO/);
    assert.match(labels[1], /ONLINE CO-OP/);
    assert.match(labels[2], /STAGE SELECT/);
    assert.match(labels[3], /DIFFICULTY/);
    assert.match(labels[4], /SETTINGS/);
    assert.match(labels[5], /JOIN ROOM/);
    assert.match(labels[6], /SOUND/);
    assert.ok(c.$('scr-title').textContent.includes('CONTRA') && c.$('scr-title').textContent.includes('CLASSIC'));
    // Fullscreen button exists in top bar.
    assert.ok(c.$('btn-fullscreen'), 'fullscreen toggle button exists in top bar');
    // Canvas is 480x270 logical pixels, blitted with pixelated scaling.
    assert.equal(c.$('game').width, 480);
    assert.equal(c.$('game').height, 270);
    const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
    assert.ok(/image-rendering:\s*pixelated/.test(css), 'pixelated canvas scaling in CSS');
    // Render loop keeps drawing the title screen.
    const calls0 = c.stats.ctx.calls;
    const raf0 = c.rafCount();
    await sleep(300);
    assert.ok(c.rafCount() > raf0 + 6, `requestAnimationFrame loop is running (+${c.rafCount() - raf0} frames)`);
    assert.ok(c.stats.ctx.calls > calls0 + 200, `title renders each frame (+${c.stats.ctx.calls - calls0} draw calls)`);
    // Touch docks and in-game pause button are hidden outside the game screen.
    assert.equal(c.display('#dock-left'), 'none');
    assert.equal(c.display('#dock-right'), 'none');
    assert.equal(c.display('#btn-game-pause'), 'none');
    assert.equal(c.display('#scr-title'), 'flex');
    // Touch docks live inside #play-area (inside visible game screen).
    const playArea = c.$('play-area');
    assert.ok(playArea.contains(c.$('dock-left')) && playArea.contains(c.$('dock-right')), 'touch controls are inside #play-area');
    assert.ok(c.$('stage-frame').contains(c.$('game')) && c.$('stage-frame').contains(c.$('overlay')));
    assert.deepEqual(c.errors, []);
  } finally { await c.close(); }
});

// ============================================================================
// 2. Solo run via UI: start, keyboard controls, pause/resume, nested sound, leave
// ============================================================================
await test('solo: 1 PLAYER starts a real run; keyboard run/jump/crouch/shoot/bomb reach the server; pause, sound-from-pause, resume, quit', async () => {
  const c = await launchClient({ backendUrl: URL });
  try {
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: 'ONLINE' });
    c.click('btn-solo');
    await c.waitScreen('game');
    await c.waitFor(() => c.latestSnap && c.latestSnap.players && c.latestSnap.players.length === 1 && c.latestSnap.players[0].ack > 0, { label: 'first snapshots with acked input' });
    const lp = () => c.latestSnap.players.find((p) => p.slot === 1);
    assert.equal(c.latestSnap.st, 0);
    assert.equal(c.latestSnap.ph, 'playing');
    assert.equal(c.latestSnap.lives, 3);
    assert.equal(lp().x, 42);
    assert.equal(lp().weapon, 'rifle');
    assert.equal(lp().bombs, 1);
    // In-game chrome: pause button visible, no touch docks on desktop.
    assert.equal(c.display('#btn-game-pause'), 'flex');
    assert.equal(c.display('#dock-left'), 'none');
    assert.equal(c.activeScreen(), null);

    // Run right + shoot for 0.8s.
    const startX = lp().x;
    c.down('ArrowRight'); c.down('KeyJ');
    let maxBullets = 0; let acks = 0;
    for (let i = 0; i < 30; i++) { await sleep(27); maxBullets = Math.max(maxBullets, c.latestSnap.pb.length); acks = lp().ack; }
    c.up('ArrowRight'); c.up('KeyJ');
    assert.ok(lp().x > startX + 55, `ArrowRight moved the player (x ${startX} -> ${lp().x.toFixed(1)})`);
    assert.ok(acks >= 25, `server acked ${acks} input packets`);
    assert.ok(maxBullets > 0, 'holding J fired player bullets (seen in server snapshots)');
    assert.ok(c.stats.ctx.drawImage > 500, 'sprites are drawn with drawImage');

    // WASD aliases: D + W aims up-right; check aim vector reaches the server.
    c.down('KeyD'); c.down('KeyW');
    await c.waitFor(() => lp().ay < 0 && lp().ax > 0, { label: 'diagonal up-right aim (W+D)' });
    c.up('KeyW'); c.up('KeyD');
    await c.waitFor(() => lp().ay === 0 && lp().ax === 1, { label: 'aim returns to horizontal' });

    // Jump with Space.
    c.down('Space');
    let minY = lp().y;
    await sleep(120);
    c.up('Space');
    for (let i = 0; i < 30; i++) { await sleep(30); minY = Math.min(minY, lp().y); if (lp().onGround && i > 5) break; }
    assert.ok(minY < 190, `Space jump raised the player (min y ${minY.toFixed(1)})`);
    await c.waitFor(() => lp().onGround && lp().vx === 0, { label: 'landed back on ground', timeout: 4000 });

    // Crouch/prone with ArrowDown, back up on release.
    c.down('ArrowDown');
    await c.waitFor(() => lp().prone && lp().h === 14, { label: 'prone hitbox (h=14)' });
    c.up('ArrowDown');
    await c.waitFor(() => !lp().prone && lp().h === 24, { label: 'standing hitbox restored (h=24)' });

    // Smart bomb with K consumes a charge and triggers cooldown.
    c.down('KeyK'); await sleep(60); c.up('KeyK');
    await c.waitFor(() => lp().bombs === 0 && lp().bombCd > 0, { label: 'K smart bomb consumed charge' });

    // Pause with Escape: overlay opens and the authoritative sim freezes.
    c.down('Escape'); c.up('Escape');
    await c.waitScreen('pause');
    assert.equal(c.activeScreen(), 'scr-pause');
    assert.equal(c.$('pause-title').textContent, 'PAUSED');
    assert.equal(c.display('#btn-game-pause'), 'none');
    assert.equal(c.display('#scr-pause'), 'flex');
    await sleep(350);
    const frozen = c.snaps;
    await sleep(500);
    assert.equal(c.snaps, frozen, 'no new snapshots while paused (server sim frozen)');
    assert.equal(server.manager.rooms.size, 1);

    // Sound options opened from pause return to pause and keep the mission frozen.
    c.click('btn-pause-sound');
    await c.waitScreen('sound');
    assert.ok(c.document.body.classList.contains('paused-bg'), 'paused-bg shown behind sound options from pause');
    assert.equal(c.display('#pause-badge'), 'block', 'PAUSED badge overlays the audio settings while the solo mission stays frozen');
    c.click('btn-sound-back');
    await c.waitScreen('pause');
    assert.ok(!c.document.body.classList.contains('paused-bg'));
    assert.equal(c.activeScreen(), 'scr-pause');

    // Resume: snapshots flow again.
    c.click('btn-resume');
    await c.waitScreen('game');
    await c.waitFor(() => c.snaps > frozen + 3, { label: 'snapshots resume after resume' });
    assert.equal(c.$('pause-title').textContent, 'PAUSED');

    // Quit to title: room closed and server back to zero rooms.
    c.click('btn-game-pause');
    await c.waitScreen('pause');
    c.click('btn-pause-leave');
    await c.waitScreen('title');
    await c_wait(() => server.manager.rooms.size === 0, 'room destroyed after quit');
    assert.equal(c.screen(), 'title');
    assert.equal(norm(c.$('title-msg').textContent), '');
    assert.deepEqual(c.errors, []);
  } finally { await c.close(); }
});

// ============================================================================
// 3. Menu screens: settings, sound options, join validation
// ============================================================================
await test('menus: settings toggle + persist, sound sliders/mute persist, join validates input and shows server errors', async () => {
  const c = await launchClient({ backendUrl: URL });
  try {
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: 'ONLINE' });
    // ---- settings
    c.click('btn-settings');
    await c.waitScreen('settings');
    assert.equal(c.activeScreen(), 'scr-settings');
    assert.equal(c.$('set-touch').textContent, 'AUTO');
    assert.equal(c.$('set-shake').textContent, 'ON');
    assert.equal(c.$('set-crt').textContent, 'ON');
    assert.equal(c.$('set-fps').textContent, 'OFF');
    c.click('set-crt');
    assert.equal(c.$('set-crt').textContent, 'OFF');
    assert.ok(!c.document.body.classList.contains('crt-on'));
    c.click('set-fps');
    assert.equal(c.$('set-fps').textContent, 'ON');
    c.click('set-shake');
    assert.equal(c.$('set-shake').textContent, 'OFF');
    // touch AUTO -> ON -> OFF -> AUTO
    c.click('set-touch');
    assert.equal(c.$('set-touch').textContent, 'ON');
    assert.ok(c.document.body.classList.contains('touch-on'));
    assert.equal(c.display('#dock-left'), 'none', 'docks still hidden on settings screen even with touch ON');
    c.click('set-touch');
    assert.equal(c.$('set-touch').textContent, 'OFF');
    assert.ok(!c.document.body.classList.contains('touch-on'));
    c.click('set-touch');
    assert.equal(c.$('set-touch').textContent, 'AUTO');
    const saved = JSON.parse(c.window.localStorage.getItem('contra_classic_settings_v1'));
    assert.equal(saved.crt, false);
    assert.equal(saved.fps, true);
    assert.equal(saved.shake, false);
    assert.equal(saved.touch, 'auto');
    c.click('btn-settings-back');
    await c.waitScreen('title');

    // ---- sound options
    c.click('btn-sound');
    await c.waitScreen('sound');
    assert.equal(c.activeScreen(), 'scr-sound');
    assert.equal(c.$('val-music').textContent, '55');
    assert.equal(c.$('val-sfx').textContent, '75');
    c.$('vol-music').value = '30';
    c.$('vol-music').dispatchEvent(new c.window.Event('input', { bubbles: true }));
    assert.equal(c.$('val-music').textContent, '30');
    c.click('val-sfx');
    assert.equal(c.$('val-sfx').textContent, 'OFF');
    assert.ok(c.$('val-sfx').classList.contains('muted'));
    c.click('val-music'); // mute music -> OFF, then click again -> default 55
    assert.equal(c.$('val-music').textContent, 'OFF');
    c.click('val-music');
    assert.equal(c.$('val-music').textContent, '55');
    c.click('set-mute');
    assert.equal(c.$('set-mute').textContent, 'ON');
    assert.ok(c.$('set-mute').classList.contains('danger'));
    const audioSaved = JSON.parse(c.window.localStorage.getItem('contra_classic_audio_v1'));
    assert.equal(audioSaved.music, 0.55);
    assert.equal(audioSaved.sfx, 0);
    assert.equal(audioSaved.muted, true);
    c.click('btn-sound-back');
    await c.waitScreen('title');

    // ---- join room screen
    c.click('btn-join');
    await c.waitScreen('join');
    assert.equal(c.activeScreen(), 'scr-join');
    const codeInput = c.$('join-code');
    codeInput.value = 'ab1!';
    codeInput.dispatchEvent(new c.window.Event('input', { bubbles: true }));
    assert.equal(codeInput.value, 'AB1', 'join code is uppercased and filtered to A-Z0-9');
    c.click('btn-join-go');
    assert.match(norm(c.$('join-msg').textContent), /4-LETTER ROOM CODE/);
    assert.ok(c.$('join-msg').classList.contains('error'));
    codeInput.value = 'ZZZZ';
    codeInput.dispatchEvent(new c.window.Event('input', { bubbles: true }));
    c.click('btn-join-go');
    await c.waitFor(() => /NO ROOM FOUND WITH CODE ZZZZ/.test(norm(c.$('join-msg').textContent)), { label: 'server ROOM_NOT_FOUND message shown' });
    assert.equal(c.screen(), 'join', 'stays on join screen after an error');
    // typing P inside the code field must not pause/close anything (target is the focused input)
    codeInput.focus();
    codeInput.dispatchEvent(new c.window.KeyboardEvent('keydown', { code: 'KeyP', key: 'p', bubbles: true }));
    assert.equal(c.screen(), 'join', 'typing P inside the room-code input does not trigger the pause/system key');
    c.click('btn-join-back');
    await c.waitScreen('title');
    assert.deepEqual(c.errors, []);
  } finally { await c.close(); }
});

// ============================================================================
// 4. Classic NES/TV retro controller + D-Pad + A/B + AUTO + multi-touch
// ============================================================================
await test('touch: classic NES D-Pad (8-way + slide + pointercancel), red A/B, amber AUTO toggle (stops on pause/death), BOMB, size/opacity settings', async () => {
  const c = await launchClient({ backendUrl: URL, touch: true });
  try {
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: 'ONLINE' });
    assert.ok(c.document.body.classList.contains('touch-on'), 'coarse pointer => touch controls AUTO ON');
    assert.ok(!c.document.body.classList.contains('crt-on'), 'CRT defaults off on touch devices');
    assert.equal(c.display('#dock-left'), 'none', 'controller hidden on title');
    assert.equal(c.display('.hint-touch'), 'inline');
    assert.equal(c.display('.hint-desktop'), 'none');
    const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
    // Controller sits inside #play-area with position: absolute and touch-action: none.
    const playArea = c.$('play-area');
    assert.ok(playArea.contains(c.$('dock-left')) && playArea.contains(c.$('dock-right')));
    assert.ok(/\.dock\s*\{[^}]*position:\s*absolute/.test(css), 'docks positioned inside visible game screen');
    assert.ok(/touch-action:\s*none/.test(css), 'prevents scrolling/zooming on controls');
    assert.ok(/@media\s*\(orientation:\s*portrait\)/.test(css), 'portrait layout defined');

    // Adjust button size & opacity in Settings and verify persistence + CSS vars.
    c.click('btn-settings');
    await c.waitScreen('settings');
    c.$('set-ctrl-size').value = '120';
    c.$('set-ctrl-size').dispatchEvent(new c.window.Event('input', { bubbles: true }));
    c.$('set-ctrl-opacity').value = '80';
    c.$('set-ctrl-opacity').dispatchEvent(new c.window.Event('input', { bubbles: true }));
    assert.equal(c.$('val-ctrl-size').textContent, '120%');
    assert.equal(c.$('val-ctrl-opacity').textContent, '80%');
    assert.equal(c.document.documentElement.style.getPropertyValue('--ctrl-scale'), '1.20');
    assert.equal(c.document.documentElement.style.getPropertyValue('--ctrl-opacity'), '0.80');
    const saved = JSON.parse(c.window.localStorage.getItem('contra_classic_settings_v1'));
    assert.equal(saved.ctrlSize, 120);
    assert.equal(saved.ctrlOpacity, 80);
    c.click('btn-settings-back');
    await c.waitScreen('title');

    // Verify classic NES controller DOM structure.
    const dpad = c.$('dpad');
    assert.ok(dpad, 'single connected cross-shaped #dpad exists');
    for (const dir of ['up', 'down', 'left', 'right']) {
      assert.ok(dpad.querySelector(`[data-dir="${dir}"]`), `D-Pad has ${dir} arrow`);
    }
    const bBtn = c.$('dock-right').querySelector('.nes-b[data-touch="shoot"]');
    const aBtn = c.$('dock-right').querySelector('.nes-a[data-touch="jump"]');
    const autoBtn = c.$('dock-right').querySelector('.nes-auto[data-touch="auto"]');
    const bombBtn = c.$('dock-right').querySelector('.nes-bomb[data-touch="special"]');
    assert.ok(bBtn && aBtn && autoBtn && bombBtn, 'B, A, AUTO, and BOMB buttons exist');
    assert.equal(c.$('auto-state').textContent, 'OFF', 'AUTO starts OFF');

    c.click('btn-solo');
    await c.waitScreen('game');
    await c.waitFor(() => c.latestSnap && c.latestSnap.players.length === 1 && c.latestSnap.players[0].ack > 0, { label: 'solo snapshots' });
    const lp = () => c.latestSnap.players.find((p) => p.slot === 1);
    assert.equal(c.display('#dock-left'), 'flex', 'D-Pad visible in game');
    assert.equal(c.display('#dock-right'), 'flex', 'A/B/AUTO pad visible in game');
    assert.equal(c.display('#btn-game-pause'), 'flex', 'pause button visible in game');

    // Mock D-Pad bounding box: 120x120 centered at (60, 60).
    dpad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120, right: 120, bottom: 120, x: 0, y: 0 });

    // Multi-touch: D-Pad UP-RIGHT diagonal (x=100, y=20) + B (SHOOT) simultaneously!
    c.pointer(dpad, 'pointerdown', { x: 100, y: 20, id: 11 });
    c.pointer(bBtn, 'pointerdown', { id: 12 });
    assert.ok(dpad.classList.contains('press-right') && dpad.classList.contains('press-up'), 'D-Pad diagonal UP-RIGHT pressed');
    assert.ok(bBtn.classList.contains('active'), 'B button active');
    const x0 = lp().x;
    let maxBullets = 0; let sawUpRight = false;
    for (let i = 0; i < 24; i++) {
      await sleep(28);
      maxBullets = Math.max(maxBullets, c.latestSnap.pb.length);
      if (lp().ay < 0 && lp().ax > 0) sawUpRight = true;
    }
    assert.ok(lp().x > x0 + 35, `D-Pad RIGHT moved P1 (x ${x0} -> ${lp().x.toFixed(1)})`);
    assert.ok(sawUpRight, 'D-Pad diagonal aimed up-right');
    assert.ok(maxBullets > 0, 'B button fired bullets while moving');

    // Smooth thumb slide on D-Pad to LEFT (x=15, y=60) without lifting finger.
    c.pointer(dpad, 'pointermove', { x: 15, y: 60, id: 11 });
    assert.ok(dpad.classList.contains('press-left') && !dpad.classList.contains('press-right') && !dpad.classList.contains('press-up'));
    const xBeforeLeft = lp().x;
    await c.waitFor(() => lp().x < xBeforeLeft - 15, { label: 'D-Pad slide moved P1 left' });

    // Interrupted touch (pointercancel) clears stuck D-Pad & B states cleanly!
    c.pointer(dpad, 'pointercancel', { id: 11 });
    c.pointer(bBtn, 'pointercancel', { id: 12 });
    assert.ok(!dpad.classList.contains('press-left'), 'pointercancel cleared D-Pad state');
    assert.ok(!bBtn.classList.contains('active'), 'pointercancel cleared B state');
    await sleep(120);
    const xStop = lp().x;
    await sleep(200);
    assert.ok(Math.abs(lp().x - xStop) < 0.01, 'player stops cleanly after pointercancel');

    // D-Pad DOWN -> crouch/prone.
    c.pointer(dpad, 'pointerdown', { x: 60, y: 105, id: 13 });
    assert.ok(dpad.classList.contains('press-down'));
    await c.waitFor(() => lp().prone && lp().h === 14, { label: 'D-Pad DOWN makes P1 prone' });
    c.pointer(dpad, 'pointerup', { id: 13 });
    await c.waitFor(() => !lp().prone && lp().h === 24, { label: 'standing again' });

    // Simultaneous A (JUMP) + B (SHOOT) multi-touch.
    let minY = 200; let jumpBullets = 0;
    c.pointer(aBtn, 'pointerdown', { id: 14 });
    c.pointer(bBtn, 'pointerdown', { id: 15 });
    for (let i = 0; i < 14; i++) {
      await sleep(25);
      minY = Math.min(minY, lp().y);
      jumpBullets = Math.max(jumpBullets, c.latestSnap.pb.length);
    }
    c.pointer(aBtn, 'pointerup', { id: 14 });
    c.pointer(bBtn, 'pointerup', { id: 15 });
    assert.ok(minY < 190, `A button jumped (min y ${minY.toFixed(1)})`);
    assert.ok(jumpBullets > 0, 'B fired while jumping (A+B multi-touch)');
    await c.waitFor(() => lp().onGround && lp().vx === 0, { label: 'landed', timeout: 4000 });

    // AUTO ON: fires automatically without holding B, displays ON state & LED.
    c.pointer(autoBtn, 'pointerdown', { id: 16 });
    assert.ok(autoBtn.classList.contains('toggled'), 'AUTO toggled ON');
    assert.equal(autoBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(c.$('auto-state').textContent, 'ON');
    await c.waitFor(() => c.latestSnap.pb.length > 0, { label: 'AUTO ON fires bullets automatically' });

    // Window blur clears held touches but preserves session AUTO toggle.
    c.window.dispatchEvent(new c.window.Event('blur'));
    assert.ok(autoBtn.classList.contains('toggled'), 'AUTO preference kept during session after blur');

    // AUTO stops during pause, then remembers ON state after resume!
    c.click('btn-game-pause');
    await c.waitScreen('pause');
    await sleep(250);
    const pausedSnaps = c.snaps;
    await sleep(350);
    assert.equal(c.snaps, pausedSnaps, 'simulation frozen & AUTO stopped while paused');
    c.click('btn-resume');
    await c.waitScreen('game');
    assert.equal(c.$('auto-state').textContent, 'ON', 'AUTO stayed ON after resume');
    await c.waitFor(() => c.latestSnap.pb.length > 0, { label: 'AUTO resumes shooting when alive & active' });

    // AUTO stops while dead!
    const room = [...server.manager.rooms.values()][0];
    const p1 = [...room.players.values()][0];
    p1.invuln = 0;
    room.killPlayer(p1, 'test');
    await c.waitFor(() => !lp().alive, { label: 'player dead' });
    const bulletsAtDeath = room.pbullets.length;
    await sleep(260);
    assert.ok(room.pbullets.length <= bulletsAtDeath, 'AUTO does not spawn bullets while player is dead');

    // Turn AUTO OFF cleanly and wait for respawn before testing BOMB.
    c.pointer(autoBtn, 'pointerdown', { id: 17 });
    assert.ok(!autoBtn.classList.contains('toggled'), 'AUTO toggled OFF');
    assert.equal(c.$('auto-state').textContent, 'OFF');
    await c.waitFor(() => lp().alive, { label: 'player respawned', timeout: 4000 });

    // BOMB pill button.
    c.pointer(bombBtn, 'pointerdown', { id: 18 }); await sleep(70); c.pointer(bombBtn, 'pointerup', { id: 18 });
    await c.waitFor(() => lp().bombs === 0 && lp().bombCd > 0, { label: 'BOMB button used smart bomb' });

    // Pause & leave -> controller hidden again.
    c.click('btn-game-pause');
    await c.waitScreen('pause');
    assert.equal(c.display('#dock-left'), 'flex', 'controller visible on pause overlay');
    c.click('btn-pause-leave');
    await c.waitScreen('title');
    assert.equal(c.display('#dock-left'), 'none', 'controller hidden again on title');
    assert.deepEqual(c.errors, []);
  } finally { await c.close(); }
});

// ============================================================================
// 5. Two real clients (separate processes) through the real UI + real server
// ============================================================================
function spawnClient(role) {
  const child = spawn(process.execPath, [path.join(HERE, 'client-online-child.js'), role, URL], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  const events = [];
  const waiters = [];
  let errOut = '';
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
      if (!line.startsWith('{')) continue;
      const ev = JSON.parse(line);
      events.push(ev);
      for (let i = 0; i < waiters.length; i++) {
        if (waiters[i].pred(ev)) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(ev); break; }
      }
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { errOut += d; });
  const handle = {
    role, events, child,
    send(obj) { child.stdin.write(JSON.stringify(obj) + '\n'); },
    waitFor(pred, label = 'child event', timeout = 20000) {
      const found = events.find(pred);
      if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${role}: timeout waiting for ${label} (got: ${events.map((e) => e.ev).join(', ')})`)), timeout);
        waiters.push({ pred, resolve, timer });
      });
    },
    waitExit(timeout = 10000) {
      return new Promise((resolve, reject) => {
        if (child.exitCode !== null) { resolve(child.exitCode); return; }
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } reject(new Error(`${role}: did not exit (stderr: ${errOut.slice(0, 400)})`)); }, timeout);
        child.once('exit', (code) => { clearTimeout(timer); resolve(code); });
      });
    },
    stderr: () => errOut,
  };
  return handle;
}

await test('online co-op UI: quickmatch host + join-by-code guest, lobby sync, start, P1 movement/bullets visible on P2, online pause menu, host leave, guest continue + leave', async () => {
  const host = spawnClient('host');
  let guest = null;
  try {
    const codeEv = await host.waitFor((e) => e.ev === 'code', 'host room code', 20000);
    assert.match(codeEv.code, /^[A-Z2-9]{4}$/, `room code format (${codeEv.code})`);
    assert.equal(codeEv.lobbyTitle, 'QUICK MATCH LOBBY');

    guest = spawnClient('guest');
    guest.send({ code: codeEv.code });
    const typed = await guest.waitFor((e) => e.ev === 'guest_typed', 'guest typed code');
    assert.equal(typed.value, codeEv.code, 'guest code input uppercased');

    const joined = await guest.waitFor((e) => e.ev === 'guest_joined', 'guest in lobby');
    assert.equal(joined.code, codeEv.code);
    assert.match(joined.slots, /P1/, 'lobby shows P1');
    assert.match(joined.slots, /P2/, 'lobby shows P2');
    assert.match(joined.slots, /BILL/);
    assert.match(joined.slots, /LANCE/);
    assert.match(joined.slots, /YOU/, 'guest sees YOU tag on own slot');
    assert.match(joined.slots, /HOST/, 'guest sees HOST tag');
    assert.equal(joined.title, 'QUICK MATCH LOBBY', 'quickmatch rooms are public lobbies');

    const ready = await host.waitFor((e) => e.ev === 'host_ready', 'host lobby ready');
    assert.match(ready.status, /MISSION STARTS IN|BOTH SOLDIERS READY/, 'host lobby shows countdown or ready message');
    assert.match(ready.slots, /YOU/);
    assert.match(ready.slots, /HOST/);
    assert.equal(ready.codeShown, codeEv.code, 'room code displayed in lobby');

    // Host presses START MISSION.
    host.send({ go: 'start' });
    const hostIn = await host.waitFor((e) => e.ev === 'host_in_game', 'host in game');
    const guestIn = await guest.waitFor((e) => e.ev === 'guest_in_game', 'guest in game');
    assert.equal(hostIn.stage, 0);
    assert.equal(guestIn.stage, 0);
    assert.equal(hostIn.lives, 6, 'co-op shares 6 lives');
    assert.equal(guestIn.lives, 6, 'guest sees 6 shared lives');

    // Host runs right + shoots; the guest client must see P1 move and fire.
    const moved = await host.waitFor((e) => e.ev === 'host_moved', 'host moved');
    assert.ok(moved.x > 100, `host P1 moved (x=${moved.x.toFixed(1)})`);
    assert.ok(moved.bullets, 'host saw its own bullets');
    assert.equal(moved.partner.slot, 2);
    assert.equal(moved.partner.char, 'lance');
    assert.equal(moved.partner.connected, 1);
    const saw = await guest.waitFor((e) => e.ev === 'guest_saw', 'guest saw P1');
    assert.ok(saw.p1x > saw.startX + 40, `guest saw P1 move (x ${saw.startX} -> ${saw.p1x.toFixed(1)})`);
    assert.ok(saw.bullets, 'guest saw P1 bullets in its snapshots');
    assert.equal(saw.p2slot, 2);
    assert.equal(saw.p2char, 'lance');
    assert.equal(saw.lives, 6);
    assert.equal(saw.touchOn, true, 'guest runs with touch controls enabled (mobile-like client) + polling transport');

    // Host opens pause overlay: online missions cannot be paused, only left.
    const hp = await host.waitFor((e) => e.ev === 'host_pause', 'host pause overlay');
    assert.equal(hp.title, 'LEAVE MISSION?');
    assert.match(hp.sub, /CANNOT BE PAUSED/);
    assert.equal(hp.resumeLabel, 'KEEP FIGHTING');
    const left = await host.waitFor((e) => e.ev === 'host_left', 'host left');
    assert.equal(left.ev, 'host_left');

    // Guest keeps playing after host leaves (room stays alive), then leaves cleanly.
    const gd = await guest.waitFor((e) => e.ev === 'guest_done', 'guest done', 25000);
    assert.equal(gd.afterLeave.players, 1, 'guest now alone in the room');
    assert.equal(gd.afterLeave.screen, 'game', 'guest stays in the live mission after host leaves');
    assert.equal(gd.pauseTitle, 'LEAVE MISSION?');
    const hd = await host.waitFor((e) => e.ev === 'host_done', 'host done');
    assert.deepEqual(hd.errors, [], 'host page errors');
    assert.deepEqual(gd.errors, [], 'guest page errors');
    assert.ok(hd.snaps > 5 && gd.snaps > 5, 'both clients received many snapshots');

    const hostCode = await host.waitExit();
    const guestCode = await guest.waitExit();
    assert.equal(hostCode, 0, `host exit code (stderr: ${host.stderr().slice(0, 300)})`);
    assert.equal(guestCode, 0, `guest exit code (stderr: ${guest.stderr().slice(0, 300)})`);
    await c_wait(async () => server.manager.rooms.size === 0, 'room destroyed after both left');
  } finally {
    for (const h of [host, guest]) {
      if (h && h.child.exitCode === null) { try { h.child.kill('SIGKILL'); } catch { /* ignore */ } }
    }
  }
});

async function c_wait(fn, label, timeout = 4000) {
  const t0 = Date.now();
  while (!(await fn())) {
    if (Date.now() - t0 > timeout) throw new Error('timeout waiting for ' + label);
    await sleep(25);
  }
}

// ============================================================================
// 6. Result screen, rematch, automatic reconnect, reload session restore
// ============================================================================
await test('result + reconnect: game over shows MISSION FAILED, rematch starts a fresh run, transport drop auto-resumes, reload restores the run from sessionStorage', async () => {
  const c = await launchClient({ backendUrl: URL });
  let c2 = null;
  try {
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: 'ONLINE' });
    c.click('btn-solo');
    await c.waitScreen('game');
    await c.waitFor(() => c.latestSnap && c.latestSnap.players[0].ack > 0, { label: 'snapshots flowing' });
    const room = [...server.manager.rooms.values()][0];
    assert.ok(room, 'server room exists');

    // Force the last shared life to be lost -> authoritative game over.
    room.lives = 1;
    for (const p of room.players.values()) { p.invuln = 0; room.killPlayer(p, 'test'); }
    await c.waitScreen('result');
    assert.equal(c.activeScreen(), 'scr-result');
    assert.equal(c.$('result-title').textContent, 'MISSION FAILED');
    assert.equal(c.$('result-stage').textContent, 'STAGE 1-1');
    assert.match(c.$('result-score').textContent, /^\d{7}$/);
    assert.equal(c.$('btn-rematch').textContent, 'RETRY MISSION');
    assert.equal(c.display('#btn-game-pause'), 'none', 'pause button hidden on result screen');
    assert.equal(c.display('#scr-result'), 'flex');

    // RETRY MISSION -> briefing/lobby -> automatic redeploy -> fresh 3-life run at stage 0.
    c.click('btn-rematch');
    await c.waitFor(() => c.screen() === 'lobby' || c.screen() === 'game', { label: 'rematch lobby or game' });
    await c.waitScreen('game', 6000);
    await c.waitFor(() => c.latestSnap && c.latestSnap.ph === 'playing' && c.latestSnap.lives === 3 && c.latestSnap.tick < 180 && c.latestSnap.players[0].alive, { label: 'fresh rematch run', timeout: 6000 });
    assert.equal(c.latestSnap.st, 0);
    assert.equal(c.latestSnap.score, 0);
    const freshTick = c.latestSnap.tick;

    // Transport drop: the page goes reconnecting, reconnects by itself and resumes the SAME slot + run.
    const sock = c.sockets[0];
    sock.io.engine.transport.close();
    await c.waitFor(() => c.$('conn-text').textContent !== 'ONLINE', { label: 'status leaves ONLINE after transport drop', timeout: 3000 });
    const toastText = c.$('toast').textContent;
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: 'client auto-reconnected', timeout: 12000 });
    await c.waitFor(() => c.latestSnap && c.latestSnap.players.length === 1 && c.latestSnap.players[0].connected && c.latestSnap.tick > freshTick, { label: 'snapshots resumed after reconnect', timeout: 6000 });
    assert.equal(c.screen(), 'game', 'still in the mission after auto-reconnect');
    assert.equal([...server.manager.rooms.values()][0], room, 'same authoritative room after reconnect');
    assert.equal(room.players.size, 1, 'slot reclaimed, no duplicate player');
    assert.match(toastText, /CONNECTION LOST|RECONNECTED|SESSION RESTORED/);

    // Reload: a new page with the saved sessionStorage auto-restores into the live run.
    const sess = JSON.parse(c.window.sessionStorage.getItem('contra_session'));
    assert.equal(sess.code, room.code);
    assert.equal(typeof sess.token, 'string');
    sock.io.engine.transport.close();
    await sleep(30);
    await c.close(); // close the first page completely

    c2 = await launchClient({ backendUrl: URL, preSession: sess });
    await c2.waitFor(() => c2.$('conn-text').textContent === 'ONLINE', { label: 'reloaded page ONLINE' });
    await c2.waitScreen('game', 10000);
    await c2.waitFor(() => c2.latestSnap && c2.latestSnap.players.length === 1 && c2.latestSnap.ph === 'playing', { label: 'reloaded page receives the live run' });
    assert.ok(!c2.$('scr-title').classList.contains('active'));
    assert.equal(room.players.size, 1, 'reload reuses the same squad slot');
    assert.ok(c2.latestSnap.players[0].ack >= 0);
    // Quit from the reloaded page: room is destroyed.
    c2.click('btn-game-pause');
    await c2.waitScreen('pause');
    c2.click('btn-pause-leave');
    await c2.waitScreen('title');
    await c_wait(() => server.manager.rooms.size === 0, 'room destroyed after reloaded page quits');
    assert.deepEqual(c.errors, []);
    assert.deepEqual(c2.errors, []);
  } finally {
    if (c2) await c2.close();
    await c.close();
  }
});

// ============================================================================
// 7. Stage select (all 8 real stages), Easy/Medium/Hard gameplay logic,
//    multiplayer host/guest sync & server-side authorization checks
// ============================================================================
await test('stages + difficulty + fullscreen: 8 stage cards with previews, real stage load, EASY/HARD logic, host/guest sync, guest rejected', async () => {
  const host = await launchClient({ backendUrl: URL });
  try {
    await host.waitFor(() => host.$('conn-text').textContent === 'ONLINE', { label: 'host ONLINE' });

    // Fullscreen toggle button triggers API cleanly without errors.
    let fsCalled = false;
    host.document.documentElement.requestFullscreen = async () => {
      fsCalled = true;
      Object.defineProperty(host.document, 'fullscreenElement', { configurable: true, get: () => host.document.documentElement });
      host.document.dispatchEvent(new host.window.Event('fullscreenchange'));
    };
    host.document.exitFullscreen = async () => {
      Object.defineProperty(host.document, 'fullscreenElement', { configurable: true, get: () => null });
      host.document.dispatchEvent(new host.window.Event('fullscreenchange'));
    };
    host.click('btn-fullscreen');
    await sleep(80);
    assert.ok(fsCalled, 'fullscreen button called requestFullscreen');
    assert.ok(host.document.body.classList.contains('is-fullscreen'), 'is-fullscreen class applied');
    assert.equal(host.$('set-fullscreen').textContent, 'EXIT');
    host.click('btn-fullscreen');
    await sleep(80);
    assert.ok(!host.document.body.classList.contains('is-fullscreen'), 'exiting fullscreen removes class');

    // Stage Select shows all 8 original stages with thumbnail canvases.
    host.click('btn-stages');
    await host.waitScreen('stages');
    const cards = [...host.$('stage-grid').querySelectorAll('.stage-card')];
    assert.equal(cards.length, 8, 'all 8 stages listed');
    assert.ok(cards.every((card) => card.querySelector('canvas.stage-thumb')), 'every card has a real preview canvas');
    cards[4].click(); // Snow Field (index 4)
    await sleep(30);
    assert.ok(cards[4].classList.contains('selected'), 'stage 5 (Snow Field) selected');
    host.click('btn-stages-back');
    await host.waitScreen('title');
    assert.match(norm(host.$('title-stage-pill').textContent), /1-5 SNOW FIELD/);

    // Difficulty Select: choose EASY -> verify title pill & solo run (5 lives, 2-hit armor, 2 bombs).
    host.click('btn-difficulty');
    await host.waitScreen('difficulty');
    host.$('diff-cards').querySelector('[data-diff="easy"]').click();
    await sleep(30);
    host.click('btn-diff-back');
    await host.waitScreen('title');
    assert.equal(norm(host.$('title-diff-pill').textContent), 'EASY');

    host.click('btn-solo');
    await host.waitScreen('game');
    await host.waitFor(() => host.latestSnap && host.latestSnap.st === 4, { label: 'started directly on Stage 5 (Snow Field)' });
    assert.equal(host.latestSnap.lives, 5, 'EASY starts with 5 lives');
    assert.equal(host.latestSnap.diff, 'easy');
    assert.equal(host.latestSnap.players[0].armor, 2, 'EASY grants 2-hit armor');
    assert.equal(host.latestSnap.players[0].bombs, 2, 'EASY starts with 2 smart bombs');

    // Verify 2-hit armor absorbs first hit without losing a life!
    const soloRoom = [...server.manager.rooms.values()][0];
    const sp1 = [...soloRoom.players.values()][0];
    sp1.invuln = 0;
    soloRoom.killPlayer(sp1, 'bullet');
    assert.equal(sp1.alive, true, 'EASY armor absorbed hit 1');
    assert.equal(sp1.armor, 1, 'armor decremented to 1');
    assert.equal(soloRoom.lives, 5, 'no life lost on first hit');
    sp1.invuln = 0;
    soloRoom.killPlayer(sp1, 'bullet');
    assert.equal(sp1.alive, false, 'hit 2 breaks through');
    assert.equal(soloRoom.lives, 4, 'life lost on second hit');
    assert.ok(soloRoom.enemyBulletSpeed < 0.9, 'EASY slows enemy bullets');

    // Quit solo & test HARD mode online co-op synchronization using a real Socket.IO guest!
    host.click('btn-game-pause'); await host.waitScreen('pause');
    host.click('btn-pause-leave'); await host.waitScreen('title');
    await c_wait(() => server.manager.rooms.size === 0, 'solo room cleaned up');

    host.click('btn-stages'); await host.waitScreen('stages');
    host.$('stage-grid').querySelectorAll('.stage-card')[7].click(); // Alien Lair (index 7)
    host.click('btn-stages-back'); await host.waitScreen('title');
    host.click('btn-difficulty'); await host.waitScreen('difficulty');
    host.$('diff-cards').querySelector('[data-diff="hard"]').click();
    host.click('btn-diff-back'); await host.waitScreen('title');

    host.click('btn-online');
    await host.waitScreen('lobby');
    await host.waitFor(() => host.latestRoom && host.latestRoom.code, { label: 'host online room' });
    const roomCode = host.latestRoom.code;
    assert.equal(host.latestRoom.selectedStage, 7, 'host created room with Alien Lair');
    assert.equal(host.latestRoom.difficulty, 'hard', 'host created room with HARD');

    const { io: ioClient } = await import('socket.io-client');
    const guestSock = ioClient(URL, { transports: ['websocket'], forceNew: true });
    await new Promise((res, rej) => { guestSock.once('connect', res); guestSock.once('connect_error', rej); });
    let guestSnap = null;
    guestSock.on('game:state', (s) => { guestSnap = s; });
    try {
      const joinRes = await guestSock.emitWithAck('room:join', { code: roomCode });
      assert.equal(joinRes.ok, true, 'guest joined room');
      assert.equal(joinRes.room.selectedStage, 7, 'guest synced stage 7');
      assert.equal(joinRes.room.difficulty, 'hard', 'guest synced HARD');

      // Server MUST reject guest attempting to change settings directly!
      const guestAttempt = await guestSock.emitWithAck('room:settings', { stageIndex: 0, difficulty: 'easy' });
      assert.equal(guestAttempt.ok, false);
      assert.equal(guestAttempt.error, 'NOT_HOST', 'server rejected guest settings change');

      // Host starts match -> both land on Stage 8 (Alien Lair) HARD (4 lives co-op)!
      host.click('btn-lobby-start');
      await host.waitScreen('game');
      await host.waitFor(() => host.latestSnap && host.latestSnap.st === 7, { label: 'host on stage 8' });
      await c_wait(() => guestSnap && guestSnap.st === 7, 'guest on stage 8');
      assert.equal(host.latestSnap.lives, 4, 'HARD co-op starts with 4 lives (2 per player)');
      assert.equal(guestSnap.lives, 4);
      assert.equal(host.latestSnap.diff, 'hard');
      assert.equal(guestSnap.diff, 'hard');

      // Server MUST reject host trying to change difficulty mid-match!
      const midAttempt = await host.sockets[0].emitWithAck('room:settings', { difficulty: 'easy' });
      assert.equal(midAttempt.ok, false);
      assert.equal(midAttempt.error, 'GAME_IN_PROGRESS', 'server rejected mid-match settings change');

      const onlineRoom = [...server.manager.rooms.values()][0];
      assert.ok(onlineRoom.enemyBulletSpeed > 1.1, 'HARD speeds up enemy bullets');
      assert.ok(onlineRoom.diffCfg.bossHpScale > 1.2, 'HARD increases boss HP');
    } finally {
      guestSock.close();
    }
    assert.deepEqual(host.errors, []);
  } finally {
    await host.close();
  }
});

// ============================================================================
const passed = results.filter((r) => r.ok).length;
console.log(`\n  ${passed}/${results.length} passed${failed ? `, ${failed} FAILED` : ''}\n`);
await server.close();
process.exit(failed ? 1 : 0);
