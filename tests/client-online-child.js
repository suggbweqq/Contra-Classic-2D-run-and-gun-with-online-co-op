// Child process used by tests/client.test.js for the two-client online UI test.
// Usage: node tests/client-online-child.js <host|guest> <backendUrl>
// Emits one JSON object per line on stdout and reads JSON commands on stdin.

import { launchClient, sleep } from './client-harness.js';

const role = process.argv[2];
const backendUrl = process.argv[3];
const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');

const inbox = [];
let waiter = null;
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (waiter) { const w = waiter; waiter = null; w(msg); } else inbox.push(msg);
  }
});
function nextMsg(timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (inbox.length) { resolve(inbox.shift()); return; }
    const timer = setTimeout(() => { waiter = null; reject(new Error(role + ': timeout waiting for parent command')); }, timeout);
    waiter = (m) => { clearTimeout(timer); resolve(m); };
  });
}

async function runHost(c) {
  c.click('btn-online');
  await c.waitScreen('lobby');
  await c.waitFor(() => c.latestRoom && c.latestRoom.players && c.latestRoom.players.length === 1, { label: 'host lobby room:update' });
  out({ ev: 'code', code: c.latestRoom.code, lobbyTitle: c.$('lobby-title').textContent });
  await c.waitFor(() => c.latestRoom && c.latestRoom.players.length === 2, { label: 'host sees P2 join' });
  await sleep(120); // let renderLobby paint the second slot
  out({ ev: 'host_ready', slots: c.$('lobby-slots').textContent, status: c.$('lobby-status').textContent, codeShown: c.$('lobby-code').textContent, countdown: c.latestRoom.startAt > 0 });

  await nextMsg(); // parent: start now
  c.click('btn-lobby-start');
  await c.waitScreen('game');
  await c.waitFor(() => c.latestSnap && c.latestSnap.players.length === 2, { label: 'host in-game snapshots' });
  out({ ev: 'host_in_game', stage: c.latestSnap.st, lives: c.latestSnap.lives });

  await sleep(200);
  c.down('ArrowRight'); c.down('KeyJ');
  let sawBullets = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 1400) {
    if (c.latestSnap.pb.length > 0) sawBullets = true;
    await sleep(25);
  }
  c.up('ArrowRight'); c.up('KeyJ');
  const me = c.latestSnap.players.find((p) => p.slot === 1);
  const partner = c.latestSnap.players.find((p) => p.slot === 2);
  out({ ev: 'host_moved', x: me.x, ack: me.ack, bullets: sawBullets, partner: partner ? { slot: partner.slot, char: partner.char, name: partner.name, connected: partner.connected } : null });

  c.down('Escape');
  await c.waitScreen('pause');
  out({ ev: 'host_pause', title: c.$('pause-title').textContent, sub: c.$('pause-sub').textContent, resumeLabel: c.$('btn-resume').textContent });
  c.click('btn-pause-leave');
  await c.waitScreen('title');
  out({ ev: 'host_left' });
  await sleep(350);
  out({ ev: 'host_done', errors: c.errors, snaps: c.snaps, started: c.started });
}

async function runGuest(c) {
  const msg = await nextMsg();
  const code = String(msg.code || '').toLowerCase();
  c.click('btn-join');
  await c.waitScreen('join');
  c.$('join-code').value = code;
  c.$('join-code').dispatchEvent(new c.window.Event('input', { bubbles: true }));
  out({ ev: 'guest_typed', value: c.$('join-code').value });
  c.click('btn-join-go');
  await c.waitScreen('lobby');
  await c.waitFor(() => c.latestRoom && c.latestRoom.players.length === 2, { label: 'guest sees 2 players in lobby' });
  await sleep(120); // let renderLobby paint both slots
  out({ ev: 'guest_joined', slots: c.$('lobby-slots').textContent, code: c.latestRoom.code, title: c.$('lobby-title').textContent, status: c.$('lobby-status').textContent, countdown: c.latestRoom.startAt > 0 });

  await c.waitScreen('game', 10000);
  await c.waitFor(() => c.latestSnap && c.latestSnap.players.length === 2, { label: 'guest in-game snapshots' });
  out({ ev: 'guest_in_game', stage: c.latestSnap.st, lives: c.latestSnap.lives });

  const startX = c.latestSnap.players.find((p) => p.slot === 1).x;
  let sawBullets = false;
  await c.waitFor(() => {
    if (c.latestSnap.pb.length > 0) sawBullets = true;
    const p1 = c.latestSnap.players.find((p) => p.slot === 1);
    return p1 && p1.x > startX + 40;
  }, { label: 'guest sees P1 move', timeout: 8000 });
  for (let i = 0; i < 25 && !sawBullets; i++) { if (c.latestSnap.pb.length > 0) sawBullets = true; await sleep(25); }
  const p1 = c.latestSnap.players.find((p) => p.slot === 1);
  const p2 = c.latestSnap.players.find((p) => p.slot === 2);
  out({ ev: 'guest_saw', startX, p1x: p1.x, bullets: sawBullets, p2slot: p2.slot, p2char: p2.char, lives: c.latestSnap.lives, touchOn: c.document.body.classList.contains('touch-on') });

  // Host leaves; guest stays in the live mission, then checks the online pause overlay.
  await c.waitFor(() => c.latestSnap.players.length === 1, { label: 'guest alone after host leaves', timeout: 8000 });
  const afterLeave = { players: c.latestSnap.players.length, screen: c.screen(), toast: c.$('toast').textContent, localSlot: c.latestSnap.players[0].slot };
  c.click('btn-game-pause');
  await c.waitScreen('pause');
  const pauseTitle = c.$('pause-title').textContent;
  c.click('btn-resume');
  await c.waitScreen('game');
  c.click('btn-game-pause');
  await c.waitScreen('pause');
  c.click('btn-pause-leave');
  await c.waitScreen('title');
  out({ ev: 'guest_done', afterLeave, pauseTitle, errors: c.errors, snaps: c.snaps });
}

async function main() {
  const c = await launchClient({ backendUrl, touch: role === 'guest' });
  try {
    await c.waitFor(() => c.$('conn-text').textContent === 'ONLINE', { label: role + ' connection ONLINE' });
    if (role === 'host') await runHost(c);
    else await runGuest(c);
  } finally {
    await c.close();
  }
}

main().then(() => setTimeout(() => process.exit(0), 120)).catch((err) => {
  out({ ev: 'fatal', role, message: String((err && err.stack) || err) });
  setTimeout(() => process.exit(1), 120);
});
