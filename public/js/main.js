// CONTRA CLASSIC — browser client orchestrator.
// Owns screens, lobby, settings, the render loop, local prediction and the
// bridge between server snapshots/events and the canvas renderer + audio.

import {
  VIEW_W, VIEW_H, PHYS, DT, STAGE_NAMES, WEAPONS, WEAPON_INDEX, PICKUP_INFO,
  DIFFICULTIES, DIFFICULTY_KEYS, normalizeDifficulty, normalizeStageIndex,
} from '../shared/constants.js';
import { getStage } from '../shared/stages.js';
import { makeBody, applyPlayerInput, getAim, getMuzzle } from '../shared/physics.js';
import { Renderer, drawStageThumbnail } from './renderer.js';
import { AudioEngine, stageTrack } from './audio.js';
import { InputManager } from './input.js';
import { GameClient } from './net.js';
import { SnapshotBuffer } from './interp.js';

const $ = (id) => document.getElementById(id);

const el = {
  body: document.body,
  frame: $('stage-frame'), wrap: $('stage-wrap'), canvas: $('game'),
  toast: $('toast'), overlay: $('overlay'),
  screens: {
    title: $('scr-title'), stages: $('scr-stages'), difficulty: $('scr-difficulty'),
    join: $('scr-join'), settings: $('scr-settings'), sound: $('scr-sound'),
    lobby: $('scr-lobby'), pause: $('scr-pause'), result: $('scr-result'),
  },
  connStatus: $('conn-status'), connText: $('conn-text'), pingBadge: $('ping-badge'),
  btnFullscreen: $('btn-fullscreen'), btnGamePause: $('btn-game-pause'),
  btnSolo: $('btn-solo'), btnOnline: $('btn-online'), btnStages: $('btn-stages'),
  btnDifficulty: $('btn-difficulty'), btnJoin: $('btn-join'), btnSettings: $('btn-settings'), btnSound: $('btn-sound'),
  titleStagePill: $('title-stage-pill'), titleDiffPill: $('title-diff-pill'), titleMsg: $('title-msg'),
  stageGrid: $('stage-grid'), stagesDiffBadge: $('stages-diff-badge'), stagesSub: $('stages-sub'),
  stagesMsg: $('stages-msg'), btnStagePlay: $('btn-stage-play'), btnStagesBack: $('btn-stages-back'),
  diffCards: $('diff-cards'), diffSub: $('diff-sub'), diffMsg: $('diff-msg'), btnDiffBack: $('btn-diff-back'),
  joinCode: $('join-code'), joinMsg: $('join-msg'), btnJoinGo: $('btn-join-go'), btnJoinBack: $('btn-join-back'),
  setTouch: $('set-touch'), setShake: $('set-shake'), setCrt: $('set-crt'), setFps: $('set-fps'), setFullscreen: $('set-fullscreen'),
  setCtrlSize: $('set-ctrl-size'), valCtrlSize: $('val-ctrl-size'),
  setCtrlOpacity: $('set-ctrl-opacity'), valCtrlOpacity: $('val-ctrl-opacity'),
  btnSettingsBack: $('btn-settings-back'),
  volMusic: $('vol-music'), valMusic: $('val-music'), volSfx: $('vol-sfx'), valSfx: $('val-sfx'), setMute: $('set-mute'),
  btnSoundBack: $('btn-sound-back'),
  lobbyTitle: $('lobby-title'), lobbyCode: $('lobby-code'), lobbySlots: $('lobby-slots'), lobbyStatus: $('lobby-status'),
  btnLobbyStage: $('btn-lobby-stage'), btnLobbyDiff: $('btn-lobby-diff'),
  lobbyMsg: $('lobby-msg'), lobbyHint: $('lobby-hint'), btnCopyCode: $('btn-copy-code'),
  btnLobbyStart: $('btn-lobby-start'), btnLobbyLeave: $('btn-lobby-leave'),
  pauseTitle: $('pause-title'), pauseSub: $('pause-sub'), btnResume: $('btn-resume'), btnPauseSound: $('btn-pause-sound'), btnPauseLeave: $('btn-pause-leave'),
  resultTitle: $('result-title'), resultSub: $('result-sub'), resultScore: $('result-score'), resultStage: $('result-stage'), resultDiff: $('result-diff'),
  resultMsg: $('result-msg'), btnRematch: $('btn-rematch'), btnResultTitle: $('btn-result-title'),
};

// ---------------------------------------------------------------------- utils
const pad = (n, len) => String(Math.max(0, Math.floor(n || 0))).padStart(len, '0');
const NEUTRAL_PACKET = Object.freeze({ l: false, r: false, u: false, d: false, j: false, jp: false, s: false, sp: false,
  left: false, right: false, up: false, down: false, jump: false, jumpPressed: false, shoot: false, special: false });

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

let toastTimer = null;
function toast(text, kind = '', ms = 2200, big = false) {
  if (!el.toast) return;
  el.toast.textContent = text;
  el.toast.className = 'toast show' + (kind ? ' ' + kind : '') + (big ? ' big' : '');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.className = 'toast' + (kind ? ' ' + kind : '') + (big ? ' big' : ''); }, ms);
}

function setMsg(node, text, cls = '') {
  if (!node) return;
  node.textContent = text || '';
  node.className = 'msg' + (cls ? ' ' + cls : '');
}

// ------------------------------------------------------------------ persisted
const DEFAULT_SETTINGS = {
  touch: 'auto', shake: true, crt: true, fps: false,
  ctrlSize: 100, ctrlOpacity: 90,
  selectedStage: 0, difficulty: 'medium',
};
const DEFAULT_AUDIO = { music: 0.55, sfx: 0.75, muted: false };

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { ...fallback };
    const data = JSON.parse(raw);
    return { ...fallback, ...(data && typeof data === 'object' ? data : {}) };
  } catch { return { ...fallback }; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

const settings = loadJSON('contra_classic_settings_v1', DEFAULT_SETTINGS);
const audioPrefs = loadJSON('contra_classic_audio_v1', DEFAULT_AUDIO);
const progress = loadJSON('contra_classic_progress_v1', { cleared: [] });
if (!Array.isArray(progress.cleared)) progress.cleared = [];
if (!['auto', 'on', 'off'].includes(settings.touch)) settings.touch = 'auto';
settings.ctrlSize = Math.max(70, Math.min(140, Number(settings.ctrlSize) || 100));
settings.ctrlOpacity = Math.max(25, Math.min(100, Number(settings.ctrlOpacity) || 75));
settings.selectedStage = normalizeStageIndex(settings.selectedStage);
settings.difficulty = normalizeDifficulty(settings.difficulty);

// -------------------------------------------------------------------- runtime
let screen = 'boot';
let audioReturn = 'title';
let pickerReturn = 'title';
let busy = false;

let inRun = false;
let currentMode = 'solo';          // 'solo' | 'online'
let pausedLocal = false;
let leaveConfirmOpen = false;
let localSlot = 1;
let authInfo = null;
let room = null;
let clockOffset = 0;
let stageIndex = 0;
let stageBossMusic = false;
let resultShown = false;
let lastSnap = null;
let lastTick = -1;
let pingMs = 0;

const stageCache = Array.from({ length: 8 }, (_, i) => getStage(i));
const snapBuffer = new SnapshotBuffer(1500);
const INTERP_MS = 65;

// prediction
let predicted = null;
let pendingInputs = [];
let inputSeq = 0;
let lastPacket = null;
let predictedBullets = [];
let hiddenServerBulletIds = new Set();
let predBulletSeq = -1;
let localFireCooldown = 0;
let localWeapon = 'rifle';
let localWeaponLevel = 1;
let localShotEchoes = [];

// loop
let lastFrame = performance.now();
let lastDt = 1 / 60;
let tickAcc = 0;
let fpsFrames = 0;
let fpsAcc = 0;

// ------------------------------------------------------------------- instances
const renderer = new Renderer(el.canvas);
const audio = new AudioEngine();
audio.setVolumes({ music: audioPrefs.music, sfx: audioPrefs.sfx, muted: audioPrefs.muted });
const client = new GameClient();

let isTouchDevice = (() => {
  try {
    return window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  } catch { return false; }
})();
if (settings.crt === true && isTouchDevice && !localStorage.getItem('contra_classic_settings_v1')) settings.crt = false;

const input = new InputManager({
  onAnyInput: () => unlockAudio(),
  onSystemKey: (code) => {
    if (code === 'Escape' || code === 'KeyP') handleEscape();
  },
});
input.bindTouch(document);

function unlockAudio() {
  audio.unlock();
  if (screen === 'title' && audio.trackName !== 'title') audio.playMusic('title');
}

// ------------------------------------------------------------------- settings
function stageShortLabel(idx) {
  const m = STAGE_NAMES[normalizeStageIndex(idx)];
  return `${m.code.replace('STAGE ', '')} ${m.name}`;
}

function isLobbyHost() {
  const r = room || (authInfo && authInfo.room);
  if (!r || !authInfo) return false;
  return r.hostSlot === authInfo.slot || (r.players || []).some((p) => p.slot === authInfo.slot && p.host);
}

function applyControlStyles() {
  const scale = Math.max(0.7, Math.min(1.4, settings.ctrlSize / 100));
  const opacity = Math.max(0.25, Math.min(1, settings.ctrlOpacity / 100));
  document.documentElement.style.setProperty('--ctrl-scale', scale.toFixed(2));
  document.documentElement.style.setProperty('--ctrl-opacity', opacity.toFixed(2));
}

function refreshSelectionUI() {
  const st = normalizeStageIndex(settings.selectedStage);
  const diff = normalizeDifficulty(settings.difficulty);
  if (el.titleStagePill) el.titleStagePill.textContent = stageShortLabel(st);
  if (el.titleDiffPill) {
    el.titleDiffPill.textContent = DIFFICULTIES[diff].label;
    el.titleDiffPill.className = 'sel-pill diff-' + diff;
  }
  if (el.stagesDiffBadge) {
    el.stagesDiffBadge.textContent = DIFFICULTIES[diff].label;
    el.stagesDiffBadge.className = 'sel-pill diff-' + diff;
  }
}

function markStageCleared(idx) {
  const n = normalizeStageIndex(idx);
  if (!progress.cleared.includes(n)) {
    progress.cleared.push(n);
    saveJSON('contra_classic_progress_v1', progress);
  }
}

function applyTouchClass() {
  const show = settings.touch === 'on' || (settings.touch === 'auto' && isTouchDevice);
  el.body.classList.toggle('touch-on', show);
  layout();
}

function applySettings() {
  renderer.shakeEnabled = !!settings.shake;
  renderer.showFps = !!settings.fps;
  el.body.classList.toggle('crt-on', !!settings.crt);
  applyControlStyles();
  applyTouchClass();
  refreshSettingsUI();
  refreshSelectionUI();
}

function refreshSettingsUI() {
  if (el.setTouch) el.setTouch.textContent = settings.touch.toUpperCase();
  if (el.setShake) el.setShake.textContent = settings.shake ? 'ON' : 'OFF';
  if (el.setCrt) el.setCrt.textContent = settings.crt ? 'ON' : 'OFF';
  if (el.setFps) el.setFps.textContent = settings.fps ? 'ON' : 'OFF';
  if (el.setCtrlSize) el.setCtrlSize.value = String(settings.ctrlSize);
  if (el.valCtrlSize) el.valCtrlSize.textContent = Math.round(settings.ctrlSize) + '%';
  if (el.setCtrlOpacity) el.setCtrlOpacity.value = String(settings.ctrlOpacity);
  if (el.valCtrlOpacity) el.valCtrlOpacity.textContent = Math.round(settings.ctrlOpacity) + '%';
  refreshFullscreenLabel();
}

function refreshFullscreenLabel() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  el.body.classList.toggle('is-fullscreen', !!fsEl);
  if (el.setFullscreen) el.setFullscreen.textContent = fsEl ? 'EXIT' : 'ENTER';
  if (el.btnFullscreen) el.btnFullscreen.textContent = fsEl ? '✕' : '⛶';
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen?.());
      try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
    } else {
      const root = document.documentElement;
      if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      else {
        toast('FULLSCREEN NOT SUPPORTED ON THIS BROWSER', '', 2000);
        return;
      }
      if (isTouchDevice && screen.orientation && typeof screen.orientation.lock === 'function') {
        try { await screen.orientation.lock('landscape'); } catch { /* optional */ }
      }
    }
  } catch { /* user gesture / unsupported */ }
  setTimeout(() => { refreshFullscreenLabel(); layout(); }, 60);
}

function refreshSoundUI() {
  if (!el.volMusic) return;
  const m = Math.round(audioPrefs.music * 100);
  const s = Math.round(audioPrefs.sfx * 100);
  el.volMusic.value = String(m);
  el.volSfx.value = String(s);
  el.valMusic.textContent = m === 0 ? 'OFF' : String(m);
  el.valSfx.textContent = s === 0 ? 'OFF' : String(s);
  el.valMusic.classList.toggle('muted', m === 0);
  el.valSfx.classList.toggle('muted', s === 0);
  el.setMute.textContent = audioPrefs.muted ? 'ON' : 'OFF';
  el.setMute.classList.toggle('danger', !!audioPrefs.muted);
}

function pushAudioPrefs() {
  audio.setVolumes({ music: audioPrefs.music, sfx: audioPrefs.sfx, muted: audioPrefs.muted });
  saveJSON('contra_classic_audio_v1', audioPrefs);
  refreshSoundUI();
}

// -------------------------------------------------------------------- layout
let layoutRaf = 0;
let lastFrameW = 0;
let lastFrameH = 0;
function layout() {
  const w0 = el.wrap.clientWidth;
  const h0 = el.wrap.clientHeight;
  if (w0 < 20 || h0 < 20) return;
  let w = Math.min(w0, h0 * 16 / 9);
  w = Math.floor(w);
  let hgt = Math.round(w * 9 / 16);
  if (hgt > h0) { hgt = Math.floor(h0); w = Math.floor(hgt * 16 / 9); }
  if (w < 160) { w = Math.max(160, Math.floor(w0)); hgt = Math.round(w * 9 / 16); }
  if (w !== lastFrameW || hgt !== lastFrameH) {
    lastFrameW = w;
    lastFrameH = hgt;
    el.frame.style.width = w + 'px';
    el.frame.style.height = hgt + 'px';
    // Overlay typography scales like canvas pixels; clamp so phone screens stay legible.
    const u = Math.max(0.86, Math.min(4.2, w / 480));
    el.frame.style.setProperty('--u', u.toFixed(4) + 'px');
  }
  // Keep canvas backing store at native 480x270 (VIEW_W x VIEW_H).
  // CSS stretches #game cleanly with image-rendering: pixelated so it fills
  // the entire frame with crisp pixels and far better mobile performance.
  if (el.canvas && (el.canvas.width !== VIEW_W || el.canvas.height !== VIEW_H)) {
    el.canvas.width = VIEW_W;
    el.canvas.height = VIEW_H;
  }
  input.invalidateLayout();
}
function scheduleLayout() {
  if (layoutRaf) return;
  layoutRaf = requestAnimationFrame(() => { layoutRaf = 0; layout(); });
}

// -------------------------------------------------------------------- screens
function setScreen(name) {
  screen = name;
  el.body.dataset.screen = name;
  for (const key of Object.keys(el.screens)) {
    const node = el.screens[key];
    if (node) node.classList.toggle('active', key === name);
  }
  el.body.classList.toggle('paused-bg', pausedLocal && audioReturn === 'pause' && name === 'sound');
  input.setEnabled(name === 'game');
  scheduleLayout();
}

// ---------------------------------------------------------------- net helpers
function friendlyError(err) {
  const code = err && err.code;
  if (code === 'SERVER_UNREACHABLE' || code === 'NOT_CONNECTED') return 'CANNOT REACH THE GAME SERVER. CHECK YOUR CONNECTION, THEN TAP THE STATUS BADGE TO RETRY.';
  if (code === 'TIMEOUT') return 'THE SERVER TOOK TOO LONG TO ANSWER. PLEASE TRY AGAIN.';
  if (code === 'SOCKET_IO_MISSING') return 'CONNECTION LIBRARY FAILED TO LOAD. PLEASE RELOAD THE PAGE.';
  if (err && err.message) return String(err.message).toUpperCase();
  return 'SOMETHING WENT WRONG. PLEASE TRY AGAIN.';
}

function setBusy(v) {
  busy = !!v;
  for (const b of [el.btnSolo, el.btnOnline, el.btnJoinGo, el.btnLobbyStart, el.btnRematch]) {
    if (b) b.disabled = busy;
  }
}

function renderPing() {
  if (client.status !== 'online' || !pingMs) { el.pingBadge.textContent = ''; return; }
  el.pingBadge.textContent = pingMs + 'MS';
  el.pingBadge.style.color = pingMs < 90 ? '#7dff9a' : pingMs < 180 ? '#ffe36a' : '#ff9a8a';
}

function resetPredictedCombat() {
  predictedBullets = [];
  hiddenServerBulletIds.clear();
  localFireCooldown = 0;
  localShotEchoes = [];
}

function getLocalWeaponStats(weaponId, level) {
  const base = WEAPONS[weaponId] || WEAPONS.rifle;
  const lv = level >= 2 ? 2 : 1;
  const w = { ...base, level: lv };
  if (lv === 2) {
    w.cooldown = base.cooldown * 0.8;
    if (base.id === 'spread') w.shots = base.shots + 2;
    else if (base.id === 'fire') w.radius = base.radius + 2;
  }
  return w;
}

function firePredictedBullets(body, aim, camX) {
  if (predictedBullets.length >= 120) return;
  const w = getLocalWeaponStats(localWeapon, localWeaponLevel);
  const muzzle = getMuzzle(body, aim);
  const baseAngle = Math.atan2(aim.ay, aim.ax);
  const count = w.shots;
  const step = count > 1 ? (w.spread * 2) / (count - 1) : 0;
  const now = performance.now();
  const wi = WEAPON_INDEX[w.id] ?? 0;
  for (let i = 0; i < count; i++) {
    const angle = baseAngle + (count > 1 ? (i - (count - 1) / 2) * step : 0);
    const id = predBulletSeq--;
    predictedBullets.push({
      id, slot: localSlot,
      x: muzzle.x, y: muzzle.y,
      vx: Math.cos(angle) * w.speed, vy: Math.sin(angle) * w.speed,
      radius: w.radius, wi,
      weapon: w.id, level: w.level, life: w.life, age: 0,
      phase: (Math.abs(id) * 0.73) % 6.283,
      serverId: null, bornAt: now,
    });
  }
  localFireCooldown = w.cooldown;
  localShotEchoes.push({ w: w.id, at: now });
  if (localShotEchoes.length > 20) localShotEchoes.shift();
  audio.sfx('shoot', { w: w.id });
  renderer.handleEvent({
    e: 'shoot', x: muzzle.x, y: muzzle.y, w: w.id, level: w.level,
    slot: localSlot, ax: aim.ax, ay: aim.ay,
  }, { camX });
}

function updatePredictedBullets(dt, camX) {
  for (let i = predictedBullets.length - 1; i >= 0; i--) {
    const b = predictedBullets[i];
    b.age += dt;
    b.life -= dt;
    if (b.weapon === 'fire') {
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const nx = -b.vy / sp;
      const ny = b.vx / sp;
      const wob = Math.cos(b.age * 22 + b.phase) * 95 * dt;
      b.x += b.vx * dt + nx * wob;
      b.y += b.vy * dt + ny * wob;
    } else {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    if (b.life <= 0 || b.x < camX - 30 || b.x > camX + VIEW_W + 90 || b.y < -30 || b.y > VIEW_H + 44) {
      if (b.serverId !== null) hiddenServerBulletIds.delete(b.serverId);
      const last = predictedBullets.length - 1;
      if (i !== last) predictedBullets[i] = predictedBullets[last];
      predictedBullets.pop();
    }
  }
}

function cleanupRun() {
  inRun = false; pausedLocal = false; leaveConfirmOpen = false; resultShown = false;
  lastSnap = null; lastTick = -1; predicted = null; pendingInputs = []; tickAcc = 0;
  resetPredictedCombat();
  localWeapon = 'rifle'; localWeaponLevel = 1;
  stageBossMusic = false;
  room = null; authInfo = null;
  renderer.paused = false;
  renderer.resetEffects();
  el.body.classList.remove('paused-bg');
  if (el.lobbyMsg) el.lobbyMsg.textContent = '';
  if (el.resultMsg) { el.resultMsg.textContent = ''; el.resultMsg.className = 'msg'; }
  if (el.btnRematch) { el.btnRematch.disabled = false; el.btnRematch.textContent = 'RETRY MISSION'; }
  if (el.lobbyStatus) el.lobbyStatus.textContent = '';
}

async function leaveToTitle(message = '') {
  audio.sfx('back');
  setBusy(true);
  try { await client.leaveRoom(true); } catch { /* ignore */ }
  setBusy(false);
  cleanupRun();
  input.clearAll();
  setMsg(el.titleMsg, message, message ? 'error' : '');
  setScreen('title');
  audio.playMusic('title');
}

// ------------------------------------------------------------------ stage/diff UI
let stageCardsBuilt = false;
const stageThumbCanvases = [];

function buildStageCards() {
  if (!el.stageGrid || stageCardsBuilt) return;
  stageCardsBuilt = true;
  el.stageGrid.textContent = '';
  for (let i = 0; i < STAGE_NAMES.length; i++) {
    const meta = STAGE_NAMES[i];
    const stData = stageCache[i];
    const card = h('button', 'stage-card');
    card.type = 'button';
    card.dataset.stage = String(i);
    card.setAttribute('role', 'option');

    const thumb = document.createElement('canvas');
    thumb.className = 'stage-thumb';
    drawStageThumbnail(thumb, i);
    stageThumbCanvases.push(thumb);
    card.appendChild(thumb);

    const topMeta = h('div', 'stage-card-meta');
    topMeta.appendChild(h('span', '', meta.code.replace('STAGE ', '')));
    const statusSpan = h('span', 'stage-status', 'OPEN');
    statusSpan.dataset.stageStatus = String(i);
    topMeta.appendChild(statusSpan);
    card.appendChild(topMeta);

    card.appendChild(h('div', 'stage-card-name', meta.name));
    card.appendChild(h('div', 'stage-card-boss', 'BOSS: ' + stData.boss.name));

    card.addEventListener('click', () => {
      audio.sfx('click');
      selectStage(i);
    });
    el.stageGrid.appendChild(card);
  }
}

function activeStageSelection() {
  if (pickerReturn === 'lobby' && room) return normalizeStageIndex(room.selectedStage ?? 0);
  return normalizeStageIndex(settings.selectedStage);
}

function activeDiffSelection() {
  if (pickerReturn === 'lobby' && room) return normalizeDifficulty(room.difficulty || 'medium');
  return normalizeDifficulty(settings.difficulty);
}

function refreshStageSelectUI() {
  buildStageCards();
  const sel = activeStageSelection();
  const diff = activeDiffSelection();
  if (el.stagesDiffBadge) {
    el.stagesDiffBadge.textContent = DIFFICULTIES[diff].label;
    el.stagesDiffBadge.className = 'sel-pill diff-' + diff;
  }
  if (el.stagesSub) {
    el.stagesSub.textContent = pickerReturn === 'lobby'
      ? 'CHOOSE THE STARTING STAGE FOR YOUR SQUAD.'
      : 'CHOOSE ANY OF THE 8 ORIGINAL MISSIONS.';
  }
  if (el.btnStagePlay) {
    el.btnStagePlay.textContent = pickerReturn === 'lobby' ? 'SET STAGE' : 'PLAY STAGE';
  }
  if (!el.stageGrid) return;
  for (const card of el.stageGrid.querySelectorAll('.stage-card')) {
    const idx = Number(card.dataset.stage);
    const isSel = idx === sel;
    card.classList.toggle('selected', isSel);
    card.setAttribute('aria-selected', isSel ? 'true' : 'false');
    const st = card.querySelector('[data-stage-status]');
    if (st) {
      const cleared = progress.cleared.includes(idx);
      st.textContent = cleared ? 'CLEARED' : 'OPEN';
      st.className = 'stage-status' + (cleared ? ' cleared' : '');
    }
  }
}

async function selectStage(idx) {
  const n = normalizeStageIndex(idx);
  if (pickerReturn === 'lobby') {
    if (!isLobbyHost()) { setMsg(el.stagesMsg, 'ONLY THE HOST CAN CHANGE THE STAGE.', 'error'); return; }
    try {
      await client.updateRoomSettings({ stageIndex: n });
      setMsg(el.stagesMsg, '');
    } catch (err) {
      setMsg(el.stagesMsg, friendlyError(err), 'error');
      return;
    }
  } else {
    settings.selectedStage = n;
    saveJSON('contra_classic_settings_v1', settings);
    refreshSelectionUI();
  }
  refreshStageSelectUI();
}

function buildDifficultyCards() {
  if (!el.diffCards || el.diffCards.children.length > 0) return;
  for (const key of DIFFICULTY_KEYS) {
    const d = DIFFICULTIES[key];
    const card = h('button', 'diff-card ' + key);
    card.type = 'button';
    card.dataset.diff = key;
    card.setAttribute('role', 'radio');
    card.appendChild(h('div', 'diff-card-title', d.label));
    card.appendChild(h('div', 'diff-card-desc', d.desc));
    const badge = h('div', 'diff-card-badge', 'SELECT');
    card.appendChild(badge);
    card.addEventListener('click', () => {
      audio.sfx('click');
      selectDifficulty(key);
    });
    el.diffCards.appendChild(card);
  }
}

function refreshDifficultyUI() {
  buildDifficultyCards();
  const sel = activeDiffSelection();
  const canEdit = pickerReturn !== 'lobby' || isLobbyHost();
  if (el.diffSub) {
    el.diffSub.textContent = canEdit
      ? 'SELECT COMBAT INTENSITY — APPLIES TO REAL ENEMY & BOSS LOGIC.'
      : 'ONLY THE HOST CAN CHANGE DIFFICULTY IN A LOBBY.';
  }
  if (!el.diffCards) return;
  for (const card of el.diffCards.querySelectorAll('.diff-card')) {
    const isSel = card.dataset.diff === sel;
    card.classList.toggle('selected', isSel);
    card.setAttribute('aria-checked', isSel ? 'true' : 'false');
    card.disabled = !canEdit;
    const badge = card.querySelector('.diff-card-badge');
    if (badge) badge.textContent = isSel ? 'SELECTED' : 'SELECT';
  }
}

async function selectDifficulty(key) {
  const diff = normalizeDifficulty(key);
  if (pickerReturn === 'lobby') {
    if (!isLobbyHost()) { setMsg(el.diffMsg, 'ONLY THE HOST CAN CHANGE DIFFICULTY.', 'error'); return; }
    try {
      await client.updateRoomSettings({ difficulty: diff });
      setMsg(el.diffMsg, '');
    } catch (err) {
      setMsg(el.diffMsg, friendlyError(err), 'error');
      return;
    }
  } else {
    settings.difficulty = diff;
    saveJSON('contra_classic_settings_v1', settings);
    refreshSelectionUI();
  }
  refreshDifficultyUI();
}

// ------------------------------------------------------------------ lobby UI
function renderLobby() {
  const r = room || (authInfo && authInfo.room);
  if (!r) return;
  const solo = currentMode === 'solo';
  const host = isLobbyHost();
  const stIdx = normalizeStageIndex(r.selectedStage ?? r.stageIndex ?? 0);
  const diff = normalizeDifficulty(r.difficulty || 'medium');
  el.lobbyTitle.textContent = solo ? 'MISSION BRIEFING' : (r.public ? 'QUICK MATCH LOBBY' : 'SQUAD LOBBY');
  el.lobbyCode.textContent = r.code || (authInfo && authInfo.code) || '----';
  el.lobbyHint.textContent = solo
    ? 'GET READY, SOLDIER — YOUR SOLO RUN IS BEING DEPLOYED.'
    : (host
      ? 'SHARE THE CODE — TAP STAGE OR DIFF ABOVE TO CONFIGURE THE MISSION.'
      : 'SHARE THE CODE — HOST CONTROLS STAGE & DIFFICULTY.');
  el.btnLobbyStart.textContent = solo ? 'DEPLOY NOW' : 'START MISSION';
  if (el.btnLobbyStage) {
    el.btnLobbyStage.textContent = 'STAGE: ' + stageShortLabel(stIdx);
    el.btnLobbyStage.disabled = !host;
  }
  if (el.btnLobbyDiff) {
    el.btnLobbyDiff.textContent = 'DIFF: ' + DIFFICULTIES[diff].label;
    el.btnLobbyDiff.className = 'cfg-btn diff-' + diff;
    el.btnLobbyDiff.disabled = !host;
  }

  el.lobbySlots.textContent = '';
  const bySlot = new Map((r.players || []).map((p) => [p.slot, p]));
  for (const slot of solo ? [1] : [1, 2]) {
    const p = bySlot.get(slot);
    const row = h('div', 'slot ' + (slot === 1 ? 'p1' : 'p2') + (p ? '' : ' empty'));
    row.appendChild(h('span', 'slot-badge', 'P' + slot));
    row.appendChild(h('span', 'slot-name', p ? (p.name || (slot === 1 ? 'BILL' : 'LANCE')) : 'WAITING FOR PLAYER 2...'));
    const tags = h('span', 'slot-tags');
    if (p) {
      if (authInfo && p.slot === authInfo.slot) tags.appendChild(h('span', 'tag', 'YOU'));
      if (p.host) tags.appendChild(h('span', 'tag host', 'HOST'));
      if (p.connected === false) tags.appendChild(h('span', 'tag off', 'OFFLINE'));
    }
    row.appendChild(tags);
    el.lobbySlots.appendChild(row);
  }
  updateLobbyStatus();
}

function updateLobbyStatus() {
  const r = room || (authInfo && authInfo.room);
  if (!r || !el.lobbyStatus) return;
  const solo = currentMode === 'solo';
  el.lobbyStatus.textContent = '';
  el.lobbyStatus.classList.remove('countdown');
  if (r.state === 'gameover' || r.state === 'victory') { el.lobbyStatus.textContent = 'MISSION ENDED.'; return; }
  if (r.state && r.state !== 'lobby') { el.lobbyStatus.textContent = 'MISSION IN PROGRESS...'; return; }
  const nowServer = Date.now() + clockOffset;
  if (r.startAt && r.startAt > nowServer) {
    const secs = Math.max(1, Math.ceil((r.startAt - nowServer) / 1000));
    el.lobbyStatus.classList.add('countdown');
    el.lobbyStatus.append('MISSION STARTS IN ');
    el.lobbyStatus.append(h('b', '', String(secs)), '...');
    return;
  }
  if (solo) { el.lobbyStatus.textContent = 'DEPLOYING, SOLDIER...'; return; }
  const players = r.players || [];
  const conn = players.filter((p) => p.connected).length;
  if (conn >= 2) el.lobbyStatus.textContent = 'BOTH SOLDIERS READY — START THE MISSION!';
  else if (players.length >= 2) el.lobbyStatus.textContent = 'PARTNER OFFLINE — HOLDING THEIR SLOT FOR 20S...';
  else el.lobbyStatus.textContent = 'WAITING FOR PLAYER 2 TO JOIN...';
}

function showLobby() {
  const r = room || (authInfo && authInfo.room);
  if (r && typeof r.serverNow === 'number') clockOffset = r.serverNow - Date.now();
  el.lobbyMsg.textContent = '';
  el.lobbyMsg.className = 'msg';
  renderLobby();
  setScreen('lobby');
}

// --------------------------------------------------------------- client events
client.on('status', (s) => {
  const st = s.state === 'idle' ? 'searching' : s.state;
  el.connStatus.className = 'status ' + st;
  const labels = {
    searching: 'LOCATING SERVER...', waking: 'WAKING SERVER...', connecting: 'CONNECTING...',
    online: 'ONLINE', reconnecting: 'RECONNECTING...', offline: 'OFFLINE · TAP TO RETRY',
  };
  el.connText.textContent = labels[st] || 'CONNECTING...';
  if (st === 'online') renderPing(); else el.pingBadge.textContent = '';
});

client.on('ping', (ms) => { pingMs = ms; renderPing(); });

client.on('auth', (res) => {
  authInfo = { ...res };
  localSlot = res.slot || 1;
  currentMode = res.mode === 'solo' ? 'solo' : 'online';
  if (res.room) {
    room = res.room;
    if (typeof res.room.serverNow === 'number') clockOffset = res.room.serverNow - Date.now();
  }
  if (res.resumed) {
    toast(inRun ? 'RECONNECTED' : 'SESSION RESTORED', 'ok', 1800);
    if (room && room.state === 'lobby') showLobby();
    return; // playing / gameover states are restored by the next game:state snapshot
  }
  if (res.started) return; // stage:start / game:start arrive immediately
  if (room && room.state === 'lobby') showLobby();
});

client.on('room:update', (msg) => {
  if (!msg) return;
  room = msg;
  if (typeof msg.serverNow === 'number') clockOffset = msg.serverNow - Date.now();
  if (msg.state === 'lobby') {
    if (screen === 'lobby') { renderLobby(); return; }
    if (screen === 'stages' && pickerReturn === 'lobby') { refreshStageSelectUI(); return; }
    if (screen === 'difficulty' && pickerReturn === 'lobby') { refreshDifficultyUI(); return; }
    if (screen === 'result' && authInfo) { el.resultMsg.textContent = ''; showLobby(); return; }
    return;
  }
});

client.on('game:start', () => {
  inRun = true; resultShown = false; pausedLocal = false; leaveConfirmOpen = false;
  renderer.paused = false;
  el.body.classList.remove('paused-bg');
  el.resultMsg.textContent = '';
  el.resultMsg.className = 'msg';
  el.btnRematch.disabled = false;
  if (screen !== 'game') { setScreen('game'); scheduleLayout(); }
});

client.on('stage:start', (msg) => {
  const idx = Math.max(0, Math.min(7, (msg && msg.stageIndex) | 0));
  stageIndex = idx;
  inRun = true; resultShown = false; pausedLocal = false; leaveConfirmOpen = false;
  renderer.paused = false;
  el.body.classList.remove('paused-bg');
  snapBuffer.clear();
  lastSnap = null; lastTick = -1; predicted = null; pendingInputs = []; tickAcc = 0;
  resetPredictedCombat();
  localWeapon = 'rifle'; localWeaponLevel = 1;
  renderer.setStage(idx, { banner: true });
  stageBossMusic = false;
  audio.unlock();
  audio.playMusic(stageTrack(idx, false));
  setScreen('game');
  scheduleLayout();
});

client.on('game:state', (snap) => { if (snap) handleSnapshot(snap); });

client.on('disconnect', () => {
  pendingInputs = [];
  if (inRun && screen !== 'title') toast('CONNECTION LOST — RECONNECTING...', 'error', 2800);
  audio.sfx('back');
});

client.on('room:closed', () => {
  if (screen === 'title' && !inRun && !authInfo) return;
  toast('ROOM CLOSED', 'error', 2200);
  cleanupRun();
  input.clearAll();
  setMsg(el.titleMsg, 'ROOM CLOSED. START A NEW MISSION.', 'error');
  setScreen('title');
  audio.playMusic('title');
});

client.on('session:replaced', () => {
  client.clearAuth();
  cleanupRun();
  input.clearAll();
  setMsg(el.titleMsg, 'SESSION MOVED TO ANOTHER WINDOW.', 'error');
  setScreen('title');
  audio.playMusic('title');
});

client.on('session:expired', () => {
  cleanupRun();
  input.clearAll();
  toast('SESSION EXPIRED', 'error', 1800);
  setMsg(el.titleMsg, 'YOUR SESSION EXPIRED. START A NEW MISSION.', 'error');
  setScreen('title');
  audio.playMusic('title');
});

// ------------------------------------------------------------------- actions
async function startSolo(stageOverride = null) {
  if (busy) return;
  setMsg(el.titleMsg, '');
  unlockAudio(); audio.sfx('click');
  setBusy(true);
  try {
    await client.ensureConnected();
    currentMode = 'solo';
    const st = stageOverride !== null ? normalizeStageIndex(stageOverride) : normalizeStageIndex(settings.selectedStage);
    await client.createSolo({ stageIndex: st, difficulty: normalizeDifficulty(settings.difficulty) });
  } catch (err) {
    setMsg(el.titleMsg, friendlyError(err), 'error');
  } finally { setBusy(false); }
}

async function startQuickmatch() {
  if (busy) return;
  setMsg(el.titleMsg, '');
  unlockAudio(); audio.sfx('click');
  setBusy(true);
  setMsg(el.titleMsg, 'SEARCHING FOR A SQUAD...');
  try {
    await client.ensureConnected();
    currentMode = 'online';
    await client.quickmatch({
      stageIndex: normalizeStageIndex(settings.selectedStage),
      difficulty: normalizeDifficulty(settings.difficulty),
    });
    setMsg(el.titleMsg, '');
  } catch (err) {
    setMsg(el.titleMsg, friendlyError(err), 'error');
  } finally { setBusy(false); }
}

async function doJoin() {
  if (busy) return;
  const code = el.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 4) { setMsg(el.joinMsg, 'ENTER A 4-LETTER ROOM CODE.', 'error'); return; }
  unlockAudio(); audio.sfx('click');
  setMsg(el.joinMsg, 'JOINING...');
  setBusy(true);
  try {
    await client.ensureConnected();
    currentMode = 'online';
    await client.joinRoom(code);
    setMsg(el.joinMsg, '');
  } catch (err) {
    setMsg(el.joinMsg, friendlyError(err), 'error');
  } finally { setBusy(false); }
}

async function lobbyStart() {
  if (busy) return;
  unlockAudio(); audio.sfx('click');
  setBusy(true);
  setMsg(el.lobbyMsg, '');
  try { await client.startGame(); }
  catch (err) { setMsg(el.lobbyMsg, friendlyError(err), 'error'); }
  finally { setBusy(false); }
}

async function copyRoomCode() {
  const code = (room && room.code) || (authInfo && authInfo.code) || '';
  if (!code) return;
  audio.sfx('click');
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(code);
      toast('ROOM CODE ' + code + ' COPIED!', 'ok', 1600);
      return;
    }
  } catch { /* fall through */ }
  toast('ROOM CODE: ' + code, 'ok', 2200);
}

async function requestRematch() {
  if (busy) return;
  unlockAudio(); audio.sfx('click');
  setBusy(true);
  setMsg(el.resultMsg, '');
  el.btnRematch.disabled = true;
  setMsg(el.resultMsg, 'STARTING REMATCH...');
  try {
    await client.rematch();
    el.btnRematch.disabled = true;
    setMsg(el.resultMsg, 'STARTING REMATCH...');
  } catch (err) {
    el.btnRematch.disabled = false;
    setMsg(el.resultMsg, friendlyError(err), 'error');
  } finally { setBusy(false); if (screen === 'result' && !resultShown) el.btnRematch.disabled = false; }
}

// -------------------------------------------------------------- pause / result
function openPauseMenu() {
  if (!inRun || screen !== 'game') return;
  audio.sfx('click');
  pendingInputs = [];
  input.clearAll();
  if (currentMode === 'solo') {
    if (pausedLocal) return;
    pausedLocal = true;
    renderer.paused = true;
    audioReturn = 'pause';
    el.pauseTitle.textContent = 'PAUSED';
    el.pauseSub.textContent = 'THE MISSION IS FROZEN. TAKE A BREATH, SOLDIER.';
    el.btnResume.textContent = 'RESUME';
    el.btnPauseLeave.textContent = 'QUIT TO TITLE';
    el.body.classList.add('paused-bg');
    input.setEnabled(false);
    setScreen('pause');
    client.setPaused(true).catch(() => { /* offline; will resync on reconnect */ });
  } else {
    if (leaveConfirmOpen) return;
    leaveConfirmOpen = true;
    el.pauseTitle.textContent = 'LEAVE MISSION?';
    el.pauseSub.textContent = 'ONLINE CO-OP CANNOT BE PAUSED. YOUR PARTNER KEEPS FIGHTING WHILE YOU DECIDE.';
    el.btnResume.textContent = 'KEEP FIGHTING';
    el.btnPauseLeave.textContent = 'LEAVE ROOM';
    input.setEnabled(false);
    setScreen('pause');
  }
}

function resumeFromPause() {
  if (screen !== 'pause') return;
  audio.sfx('click');
  if (pausedLocal && currentMode === 'solo') {
    pausedLocal = false;
    renderer.paused = false;
    el.body.classList.remove('paused-bg');
    pendingInputs = []; tickAcc = 0;
    setScreen('game');
    input.setEnabled(true);
    client.setPaused(false).catch(() => { /* ignore */ });
  } else {
    leaveConfirmOpen = false;
    pendingInputs = []; tickAcc = 0;
    setScreen('game');
    input.setEnabled(true);
  }
  scheduleLayout();
}

function handleEscape() {
  if (screen === 'game') { openPauseMenu(); return; }
  if (screen === 'pause') { resumeFromPause(); return; }
  if (screen === 'lobby') { leaveToTitle(); return; }
  if (screen === 'join' || screen === 'settings' || screen === 'sound' || screen === 'stages' || screen === 'difficulty') backFromSubScreen();
}

function backFromSubScreen() {
  audio.sfx('back');
  if (screen === 'sound' && audioReturn === 'pause') { setScreen('pause'); return; }
  if ((screen === 'stages' || screen === 'difficulty') && pickerReturn === 'lobby') {
    pickerReturn = 'title';
    renderLobby();
    setScreen('lobby');
    return;
  }
  pickerReturn = 'title';
  audioReturn = 'title';
  refreshSelectionUI();
  setScreen('title');
}

function showResult(snap) {
  resultShown = true;
  leaveConfirmOpen = false;
  const win = snap.ph === 'victory';
  const meta = STAGE_NAMES[Math.max(0, Math.min(7, snap.st | 0))];
  const diff = normalizeDifficulty(snap.diff || settings.difficulty);
  if (win) markStageCleared(snap.st | 0);
  el.resultTitle.textContent = win ? 'MISSION COMPLETE' : 'MISSION FAILED';
  el.resultTitle.className = 'panel-title ' + (win ? 'win' : 'lose');
  el.resultSub.textContent = win ? 'MISSION CLEARED! GREAT WORK, SOLDIER.' : 'THE ENEMY HOLDS THE LINE... FOR NOW.';
  el.resultScore.textContent = pad(snap.score, 7);
  el.resultStage.textContent = meta.code;
  if (el.resultDiff) el.resultDiff.textContent = DIFFICULTIES[diff].label;
  setMsg(el.resultMsg, '');
  el.btnRematch.disabled = false;
  el.btnRematch.textContent = currentMode === 'online' ? 'REMATCH WITH SQUAD' : 'RETRY MISSION';
  input.clearAll();
  setScreen('result');
  const track = win ? 'victory' : 'gameover';
  if (audio.trackName !== track) audio.playMusic(track);
}

// ------------------------------------------------------------ snapshot / sim
function worldFor(snap) {
  const stage = stageCache[Math.max(0, Math.min(7, snap.st | 0))] || stageCache[0];
  return { platforms: stage.platforms, minX: snap.cx + 4, maxX: snap.cx + VIEW_W - PHYS.W - 4, slippery: stage.slippery };
}

function reconcile(snap) {
  const lp = snap.players ? snap.players.find((p) => p.slot === localSlot) : null;
  if (!lp) { predicted = null; resetPredictedCombat(); return; }
  localWeapon = lp.weapon || 'rifle';
  localWeaponLevel = lp.weaponLevel || 1;
  const ack = lp.ack | 0;
  while (pendingInputs.length && pendingInputs[0].seq <= ack) pendingInputs.shift();
  const body = makeBody(lp.x, lp.y + PHYS.H, lp.facing || 1);
  body.y = lp.y; body.h = lp.h; body.vx = lp.vx; body.vy = lp.vy;
  body.onGround = !!lp.onGround; body.prone = !!lp.prone; body.facing = lp.facing || 1; body.dropTimer = 0;
  if (!lp.alive) {
    resetPredictedCombat();
    predicted = { body, alive: false, invuln: 0, respawnIn: lp.respawnIn || 0 };
    return;
  }
  const world = worldFor(snap);
  for (const item of pendingInputs) applyPlayerInput(body, item.packet, DT, world);
  predicted = { body, alive: true, invuln: lp.invuln || 0, respawnIn: 0 };

  // Reconcile predicted local bullets with authoritative server bullets.
  const now = performance.now();
  const liveServerIds = new Set();
  const serverPb = snap.pb || [];
  for (let i = 0; i < serverPb.length; i++) {
    const b = serverPb[i];
    if (b[1] === localSlot) liveServerIds.add(b[0]);
  }
  for (const sid of hiddenServerBulletIds) {
    if (!liveServerIds.has(sid)) hiddenServerBulletIds.delete(sid);
  }
  for (let i = predictedBullets.length - 1; i >= 0; i--) {
    const pb = predictedBullets[i];
    if (pb.serverId !== null && !liveServerIds.has(pb.serverId)) {
      predictedBullets.splice(i, 1);
    } else if (pb.serverId === null && now - pb.bornAt > 1200) {
      predictedBullets.splice(i, 1);
    }
  }
  for (let i = 0; i < serverPb.length; i++) {
    const b = serverPb[i];
    if (b[1] !== localSlot || hiddenServerBulletIds.has(b[0])) continue;
    const match = predictedBullets.find((pb) => pb.serverId === null && pb.wi === b[7]);
    if (match) {
      match.serverId = b[0];
      hiddenServerBulletIds.add(b[0]);
    }
  }
  while (localShotEchoes.length && now - localShotEchoes[0].at > 1200) localShotEchoes.shift();
}

function enterActiveGame(snap, banner = false) {
  stageIndex = snap.st | 0;
  inRun = true; resultShown = false; pausedLocal = false; leaveConfirmOpen = false;
  renderer.paused = false;
  el.body.classList.remove('paused-bg');
  snapBuffer.clear(); lastSnap = null; lastTick = -1; predicted = null; pendingInputs = []; tickAcc = 0;
  resetPredictedCombat();
  renderer.setStage(stageIndex, { banner });
  stageBossMusic = false;
  audio.unlock();
  audio.playMusic(stageTrack(stageIndex, false));
  setScreen('game');
  scheduleLayout();
}

function handleSnapshot(snap) {
  if (!snap || !Array.isArray(snap.players)) return;
  const now = performance.now();

  // Entering an active run from the menus (page reload resume / reconnect).
  if (screen === 'title' || screen === 'join' || screen === 'settings' || screen === 'sound' || screen === 'lobby' || screen === 'boot') {
    if (snap.ph === 'gameover' || snap.ph === 'victory') {
      stageIndex = snap.st | 0;
      inRun = true; lastSnap = null; lastTick = -1; predicted = null; pendingInputs = [];
      snapBuffer.clear();
      renderer.setStage(stageIndex, { banner: false });
      setScreen('game');
      scheduleLayout();
    } else {
      enterActiveGame(snap, false);
    }
  }

  if ((snap.st | 0) !== stageIndex) {
    stageIndex = snap.st | 0;
    snapBuffer.clear(); lastSnap = null; lastTick = -1; predicted = null; pendingInputs = [];
    renderer.setStage(stageIndex, { banner: false });
    stageBossMusic = false;
    audio.playMusic(stageTrack(stageIndex, false));
  }
  if (snap.ph === 'playing' && snap.boss && snap.boss.state === 'fight' && !stageBossMusic) {
    stageBossMusic = true;
    audio.playMusic('boss');
  }

  snapBuffer.push(snap, now);
  lastSnap = snap;
  if (inRun) reconcile(snap);
  if (snap.events && snap.events.length) {
    for (const ev of snap.events) handleGameEvent(ev, snap);
  }
  if ((snap.ph === 'gameover' || snap.ph === 'victory') && !resultShown) showResult(snap);
}

function handleGameEvent(ev, snap) {
  if (!ev || !ev.e) return;
  if (ev.e === 'shoot' && ev.slot === localSlot) {
    const now = performance.now();
    const idx = localShotEchoes.findIndex((e) => now - e.at < 1200);
    if (idx !== -1) {
      localShotEchoes.splice(idx, 1);
      return; // Already played SFX & muzzle flash instantaneously on button press.
    }
  }
  renderer.handleEvent(ev, { camX: snap.cx });
  switch (ev.e) {
    case 'shoot': audio.sfx('shoot', { w: ev.w }); break;
    case 'eshoot': audio.sfx('eshoot'); break;
    case 'ehit': audio.sfx('ehit'); break;
    case 'hit': audio.sfx('hit'); break;
    case 'kill': audio.sfx('kill'); break;
    case 'explode': audio.sfx('explode'); break;
    case 'bossHit': audio.sfx('bossHit'); break;
    case 'bossDown': audio.sfx('bossDown'); audio.stopMusic(); break;
    case 'bossWarning':
      renderer.showBossWarning(ev.name);
      audio.sfx('warning');
      if (!stageBossMusic) { stageBossMusic = true; audio.playMusic('boss'); }
      break;
    case 'bossEnraged': audio.sfx('bossDown'); break;
    case 'hurt': audio.sfx('hurt'); break;
    case 'death':
      audio.sfx('death');
      if (ev.slot === localSlot) {
        pendingInputs = [];
        resetPredictedCombat();
        input.setAutoAllowed(false);
        if (predicted) predicted.alive = false;
      }
      break;
    case 'respawn': audio.sfx('respawn'); break;
    case 'pickup':
      audio.sfx(ev.key === 'U' ? 'powerup' : 'pickup');
      if (ev.slot === localSlot) {
        const info = PICKUP_INFO[ev.key];
        if (info && info.kind === 'weapon') {
          if (localWeapon === info.weapon) localWeaponLevel = 2;
          else { localWeapon = info.weapon; localWeaponLevel = 1; }
          localFireCooldown = 0;
        } else if (info && info.kind === 'upgrade') {
          localWeaponLevel = 2;
        }
      }
      break;
    case 'podDrop': audio.sfx('spawn'); break;
    case 'podIncoming': audio.sfx('podIncoming'); break;
    case 'extraLife': audio.sfx('extraLife'); break;
    case 'bomb': audio.sfx('bomb'); break;
    case 'iceRain': audio.sfx('shield'); break;
    case 'stageClear':
      markStageCleared(ev.stageIndex ?? stageIndex);
      audio.sfx('stageClear');
      if (audio.trackName !== 'victory') audio.playMusic('victory');
      stageBossMusic = false;
      break;
    case 'gameover': if (audio.trackName !== 'gameover') audio.playMusic('gameover'); break;
    case 'victory':
      markStageCleared(stageIndex);
      if (audio.trackName !== 'victory') audio.playMusic('victory');
      break;
    case 'playerDisconnected':
      if (currentMode === 'online' && ev.slot !== localSlot) toast('P' + ev.slot + ' DISCONNECTED — HOLDING SLOT 45S', '', 2600);
      break;
    case 'reconnected':
      if (currentMode === 'online' && ev.slot !== localSlot) toast('P' + ev.slot + ' RECONNECTED!', 'ok', 2000);
      break;
    case 'playerLeft':
      if (currentMode === 'online' && ev.slot !== localSlot) toast('P' + ev.slot + ' LEFT THE FIGHT', '', 2200);
      break;
    default: break;
  }
}

function simTick() {
  if (screen !== 'game' || !lastSnap) {
    input.setAutoAllowed(false);
    return;
  }
  if (lastSnap.ph !== 'playing') {
    input.setAutoAllowed(false);
    input.edgeJump = false; input.edgeShoot = false; input.edgeSpecial = false;
    return;
  }
  input.setAutoAllowed(!pausedLocal && !!(predicted && predicted.alive));
  if (localFireCooldown > 0) localFireCooldown = Math.max(0, localFireCooldown - DT);
  updatePredictedBullets(DT, lastSnap.cx);
  const packet = input.sample(inputSeq + 1);
  inputSeq = packet.seq;
  lastPacket = packet;
  const socket = client.socket;
  const connected = !!(socket && socket.connected);
  if (!connected) return;
  pendingInputs.push({ seq: packet.seq, packet });
  if (pendingInputs.length > 60) pendingInputs.shift();
  client.sendInput({
    seq: packet.seq, l: packet.l, r: packet.r, u: packet.u, d: packet.d,
    j: packet.j, jp: packet.jp, s: packet.s, sp: packet.sp,
  });
  if (predicted && predicted.alive) {
    const wasGround = predicted.body.onGround;
    applyPlayerInput(predicted.body, packet, DT, worldFor(lastSnap));
    if (packet.jp && wasGround && !packet.d) audio.sfx('jump');
    if (packet.s && localFireCooldown <= 0) {
      const aim = getAim(predicted.body, packet);
      firePredictedBullets(predicted.body, aim, lastSnap.cx);
    }
  }
}

// ------------------------------------------------------------------ rendering
function renderGame(now) {
  const target = now - INTERP_MS;
  const snap = snapBuffer.sample(target) || lastSnap;
  if (!snap) return;
  const local = snap.players ? snap.players.find((p) => p.slot === localSlot) : null;
  const latestLocal = lastSnap && lastSnap.players ? lastSnap.players.find((p) => p.slot === localSlot) : null;
  const canPredict = !!(predicted && predicted.body && latestLocal && latestLocal.alive && predicted.alive);
  const localAlive = canPredict ? true : !!(local && local.alive);
  const localBody = canPredict ? predicted.body : null;
  const aimInput = pendingInputs.length ? pendingInputs[pendingInputs.length - 1].packet : (lastPacket || NEUTRAL_PACKET);
  const aim = localBody ? getAim(localBody, aimInput) : null;
  let renderSnap = snap;
  if (predictedBullets.length > 0 || hiddenServerBulletIds.size > 0) {
    const basePb = snap.pb || [];
    const pb = [];
    for (let i = 0; i < basePb.length; i++) {
      const b = basePb[i];
      if (!hiddenServerBulletIds.has(b[0])) pb.push(b);
    }
    for (let i = 0; i < predictedBullets.length; i++) {
      const b = predictedBullets[i];
      pb.push([b.id, b.slot, b.x, b.y, b.vx, b.vy, b.radius, b.wi, b.level]);
    }
    renderSnap = { ...snap, pb };
  }
  const view = {
    snap: renderSnap,
    camX: snap.cx,
    gameTime: snap.t,
    stageIndex,
    phase: snap.ph,
    localSlot,
    localAlive,
    localBody,
    localFacing: localBody ? localBody.facing : (local ? local.facing : 1),
    localAim: aim ? { ax: aim.ax, ay: aim.ay } : (local ? { ax: local.ax, ay: local.ay } : { ax: 1, ay: 0 }),
    localInvuln: latestLocal ? latestLocal.invuln : 0,
    online: currentMode === 'online',
    roomCode: (authInfo && authInfo.code) || (room && room.code) || '',
  };
  renderer.update(lastDt, view);
  renderer.render(view);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.max(0, Math.min(0.1, (now - lastFrame) / 1000));
  lastFrame = now;
  lastDt = dt;
  fpsFrames++; fpsAcc += dt;
  if (fpsAcc >= 0.5) { renderer.fps = Math.round(fpsFrames / fpsAcc); fpsFrames = 0; fpsAcc = 0; }

  const onGameView = screen === 'game' || screen === 'pause' || screen === 'result' || (screen === 'sound' && audioReturn === 'pause');
  if (screen === 'game') {
    tickAcc += dt;
    let n = 0;
    while (tickAcc >= DT && n < 4) { simTick(); tickAcc -= DT; n++; }
    if (tickAcc > DT * 4) tickAcc = 0;
  } else {
    tickAcc = 0;
  }

  if (onGameView && (lastSnap || inRun)) renderGame(now);
  else renderer.drawTitle(renderer.ctx, now / 1000);
}

// ---------------------------------------------------------------- UI bindings
function on(node, ev, fn) {
  if (node) node.addEventListener(ev, fn);
}

function openStages(fromLobby = false) {
  audio.sfx('click');
  pickerReturn = fromLobby ? 'lobby' : 'title';
  setMsg(el.stagesMsg, '');
  refreshStageSelectUI();
  setScreen('stages');
}
function openDifficulty(fromLobby = false) {
  audio.sfx('click');
  pickerReturn = fromLobby ? 'lobby' : 'title';
  setMsg(el.diffMsg, '');
  refreshDifficultyUI();
  setScreen('difficulty');
}
function openSettings() {
  audio.sfx('click');
  audioReturn = 'title';
  refreshSettingsUI();
  setScreen('settings');
}
function openSound(fromPause = false) {
  audio.sfx('click');
  audioReturn = fromPause ? 'pause' : 'title';
  refreshSoundUI();
  setScreen('sound');
}
function openJoin() {
  audio.sfx('click');
  el.joinCode.value = '';
  setMsg(el.joinMsg, '');
  setScreen('join');
  setTimeout(() => { try { el.joinCode.focus(); } catch { /* ignore */ } }, 80);
}

function bindUI() {
  on(el.btnSolo, 'click', () => startSolo());
  on(el.btnOnline, 'click', startQuickmatch);
  on(el.btnStages, 'click', () => openStages(false));
  on(el.btnDifficulty, 'click', () => openDifficulty(false));
  on(el.btnJoin, 'click', openJoin);
  on(el.btnSettings, 'click', openSettings);
  on(el.btnSound, 'click', () => openSound(false));
  on(el.btnFullscreen, 'click', () => { audio.sfx('click'); toggleFullscreen(); });

  on(el.btnStagePlay, 'click', () => {
    if (pickerReturn === 'lobby') {
      backFromSubScreen();
    } else {
      startSolo(settings.selectedStage);
    }
  });
  on(el.btnStagesBack, 'click', backFromSubScreen);
  on(el.btnDiffBack, 'click', backFromSubScreen);

  on(el.btnLobbyStage, 'click', () => { if (isLobbyHost()) openStages(true); });
  on(el.btnLobbyDiff, 'click', () => { if (isLobbyHost()) openDifficulty(true); });

  on(el.btnJoinGo, 'click', doJoin);
  on(el.btnJoinBack, 'click', backFromSubScreen);
  on(el.joinCode, 'input', () => {
    const clean = el.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (clean !== el.joinCode.value) el.joinCode.value = clean;
  });
  on(el.joinCode, 'keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); doJoin(); }
  });

  on(el.setTouch, 'click', () => {
    audio.sfx('click');
    settings.touch = settings.touch === 'auto' ? 'on' : settings.touch === 'on' ? 'off' : 'auto';
    saveJSON('contra_classic_settings_v1', settings);
    applyTouchClass();
    refreshSettingsUI();
  });
  on(el.setShake, 'click', () => {
    audio.sfx('click');
    settings.shake = !settings.shake;
    renderer.shakeEnabled = settings.shake;
    saveJSON('contra_classic_settings_v1', settings);
    refreshSettingsUI();
  });
  on(el.setCrt, 'click', () => {
    audio.sfx('click');
    settings.crt = !settings.crt;
    el.body.classList.toggle('crt-on', !!settings.crt);
    saveJSON('contra_classic_settings_v1', settings);
    refreshSettingsUI();
  });
  on(el.setFps, 'click', () => {
    audio.sfx('click');
    settings.fps = !settings.fps;
    renderer.showFps = settings.fps;
    saveJSON('contra_classic_settings_v1', settings);
    refreshSettingsUI();
  });
  on(el.setCtrlSize, 'input', () => {
    settings.ctrlSize = Math.max(70, Math.min(140, Number(el.setCtrlSize.value) || 100));
    applyControlStyles();
    refreshSettingsUI();
    saveJSON('contra_classic_settings_v1', settings);
  });
  on(el.setCtrlOpacity, 'input', () => {
    settings.ctrlOpacity = Math.max(25, Math.min(100, Number(el.setCtrlOpacity.value) || 75));
    applyControlStyles();
    refreshSettingsUI();
    saveJSON('contra_classic_settings_v1', settings);
  });
  on(el.setFullscreen, 'click', () => { audio.sfx('click'); toggleFullscreen(); });
  on(el.btnSettingsBack, 'click', () => {
    saveJSON('contra_classic_settings_v1', settings);
    backFromSubScreen();
  });

  on(el.volMusic, 'input', () => {
    audioPrefs.music = Math.max(0, Math.min(1, Number(el.volMusic.value) / 100));
    pushAudioPrefs();
  });
  on(el.volSfx, 'input', () => {
    audioPrefs.sfx = Math.max(0, Math.min(1, Number(el.volSfx.value) / 100));
    pushAudioPrefs();
  });
  on(el.volSfx, 'change', () => audio.sfx('shoot'));
  on(el.valMusic, 'click', () => { audioPrefs.music = audioPrefs.music > 0 ? 0 : DEFAULT_AUDIO.music; pushAudioPrefs(); });
  on(el.valSfx, 'click', () => { audioPrefs.sfx = audioPrefs.sfx > 0 ? 0 : DEFAULT_AUDIO.sfx; pushAudioPrefs(); if (audioPrefs.sfx > 0) audio.sfx('shoot'); });
  on(el.setMute, 'click', () => { audioPrefs.muted = !audioPrefs.muted; pushAudioPrefs(); audio.sfx('click'); });
  on(el.btnSoundBack, 'click', backFromSubScreen);

  on(el.btnCopyCode, 'click', copyRoomCode);
  on(el.btnLobbyStart, 'click', lobbyStart);
  on(el.btnLobbyLeave, 'click', () => leaveToTitle());

  on(el.btnResume, 'click', resumeFromPause);
  on(el.btnPauseSound, 'click', () => openSound(true));
  on(el.btnPauseLeave, 'click', () => leaveToTitle());

  on(el.btnRematch, 'click', requestRematch);
  on(el.btnResultTitle, 'click', () => leaveToTitle());

  on(el.btnGamePause, 'click', handleEscape);
  on(el.connStatus, 'click', () => {
    if (client.status === 'offline' || client.status === 'idle') {
      audio.sfx('click');
      toast('SEARCHING FOR THE GAME SERVER...', '', 1800);
      client.retryConnect().catch(() => { /* pill shows offline */ });
    } else if (client.status === 'online') {
      const host = String(client.backendUrl || 'SERVER').replace(/^https?:\/\//, '');
      toast('CONNECTED TO ' + host.toUpperCase(), 'ok', 1800);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (screen === 'game' && inRun && currentMode === 'solo' && !pausedLocal) openPauseMenu();
    } else {
      audio.unlock();
      lastFrame = performance.now();
    }
  });
}

// -------------------------------------------------------------------- startup
async function bootConnect() {
  const saved = client.savedSession();
  try {
    await client.ensureConnected();
    if (saved) {
      try {
        const ok = await client.resumeSession(saved);
        if (ok === false) toast('PREVIOUS SESSION EXPIRED', '', 2000);
      } catch (err) {
        if (screen === 'title' && client.status === 'online') setMsg(el.titleMsg, 'COULD NOT RESTORE YOUR LAST SESSION. START A NEW MISSION.', 'error');
      }
    }
  } catch {
    /* status pill shows OFFLINE; buttons will retry on demand */
  }
}

function boot() {
  applySettings();
  refreshSoundUI();
  bindUI();

  if (window.ResizeObserver) {
    try { new ResizeObserver(() => scheduleLayout()).observe(el.wrap); } catch { /* ignore */ }
  }
  window.addEventListener('resize', scheduleLayout);
  if (window.visualViewport) {
    try { window.visualViewport.addEventListener('resize', scheduleLayout); } catch { /* ignore */ }
  }
  window.addEventListener('orientationchange', () => {
    input.clearAll();
    setTimeout(scheduleLayout, 180);
  });
  window.addEventListener('touchstart', () => {
    if (!isTouchDevice) { isTouchDevice = true; applyTouchClass(); }
  }, { passive: true, capture: true });
  document.addEventListener('pointerdown', unlockAudio, { passive: true, capture: true });
  document.addEventListener('fullscreenchange', () => { refreshFullscreenLabel(); scheduleLayout(); });
  document.addEventListener('webkitfullscreenchange', () => { refreshFullscreenLabel(); scheduleLayout(); });
  window.addEventListener('keydown', unlockAudio, { passive: true });
  setInterval(() => { if (screen === 'lobby') updateLobbyStatus(); }, 200);

  setScreen('title');
  layout();
  audio.playMusic('title');
  requestAnimationFrame(frame);
  bootConnect();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
