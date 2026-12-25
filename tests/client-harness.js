// Headless browser-like harness for the real frontend bundle.
//
// Loads public/index.html into jsdom, provides a minimal recording Canvas 2D
// context and a silent WebAudio stub, evaluates the real Socket.IO browser
// client, then imports public/js/main.js exactly like the <script type=module>
// tag would. This exercises the real DOM wiring, render loop, networking and
// audio call paths without needing a physical browser.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeModule from 'node:module';
import { JSDOM } from 'jsdom';

// Node ESM resolve hook (same effect as tests/shared-loader.mjs): in the browser
// /js/main.js imports "../shared/constants.js" -> /shared/constants.js (served
// from <project>/shared). On disk public/shared does not exist, so redirect.
const sharedHook = {
  resolve(specifier, context, nextResolve) {
    if (context.parentURL && context.parentURL.includes('/public/js/') && specifier.startsWith('../shared/')) {
      const target = new URL(specifier, context.parentURL);
      const redirected = target.href.replace('/public/shared/', '/shared/');
      if (redirected !== target.href) return nextResolve(redirected, context);
    }
    return nextResolve(specifier, context);
  },
};
if (typeof nodeModule.registerHooks === 'function') nodeModule.registerHooks(sharedHook);
else nodeModule.register('./shared-loader.mjs', import.meta.url);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function makeFakeCtx(canvas, stats) {
  const base = {
    canvas,
    fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, font: '10px monospace',
    textAlign: 'left', textBaseline: 'alphabetic', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    globalCompositeOperation: 'source-over', imageSmoothingEnabled: false,
    shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, filter: 'none',
    miterLimit: 10, lineDashOffset: 0,
  };
  const grad = () => ({ addColorStop() {} });
  const impl = {
    measureText: (t) => ({ width: String(t == null ? '' : t).length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    createLinearGradient: grad, createRadialGradient: grad, createConicGradient: grad,
    createPattern: () => ({ setTransform() {} }),
    getImageData: (x, y, w, h) => ({ width: Math.max(0, w | 0), height: Math.max(0, h | 0), data: new Uint8ClampedArray(Math.max(0, w | 0) * Math.max(0, h | 0) * 4) }),
    createImageData: (w, h) => ({ width: w | 0, height: h | 0, data: new Uint8ClampedArray(Math.abs(w | 0) * Math.abs(h | 0) * 4) }),
    putImageData() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    isPointInPath: () => false,
    getLineDash: () => [],
    setLineDash() {},
  };
  const counts = { fillRect: 0, drawImage: 0, fillText: 0, calls: 0 };
  if (canvas.id === 'game') { stats.ctx = counts; stats.gameCanvases = (stats.gameCanvases || 0) + 1; } else { stats.offCtx = counts; }
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop in impl) return impl[prop];
      if (typeof prop === 'symbol') return undefined;
      // Any other 2D context method: record the call and return undefined.
      return (...args) => {
        counts.calls++;
        if (prop in counts) counts[prop]++;
        stats.totalCalls = (stats.totalCalls || 0) + 1;
        void args;
        return undefined;
      };
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}

function makeFakeAudio() {
  const param = () => ({
    value: 0,
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    setTargetAtTime() {}, cancelScheduledValues() {}, setValueCurveAtTime() {},
  });
  const node = (extra = {}) => ({
    connect() { return this; }, disconnect() {}, ...extra,
  });
  return class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = node();
      this.listener = {};
      this.oscCount = 0;
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createGain() { return node({ gain: param() }); }
    createOscillator() {
      this.oscCount++;
      return node({ type: 'sine', frequency: param(), detune: param(), start() {}, stop() {}, setPeriodicWave() {} });
    }
    createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(), start() {}, stop() {}, onended: null }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(), Q: param(), gain: param(), detune: param() }); }
    createBuffer(ch, len, rate) {
      const data = [new Float32Array(len)];
      return { numberOfChannels: ch, length: len, sampleRate: rate, duration: len / rate, getChannelData: (i) => data[i] || data[0] };
    }
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Launch the real frontend in jsdom.
 * @param {{ backendUrl?: string, touch?: boolean, preSettings?: object, preAudio?: object, url?: string }} opts
 */
export async function launchClient(opts = {}) {
  const {
    backendUrl = '', touch = false,
    preSettings = null, preAudio = null, preSession = null,
    url = 'http://127.0.0.1:5173/',
    socketBundle = path.join(ROOT, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js'),
  } = opts;

  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const dom = new JSDOM(html, { url, pretendToBeVisual: true, runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;

  const errors = [];
  window.addEventListener('error', (e) => errors.push('window.error: ' + (e.message || e.error)));

  // Inline the real stylesheet so getComputedStyle reflects production CSS
  // (jsdom does not fetch external stylesheets by default).
  const styleEl = document.createElement('style');
  styleEl.textContent = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
  document.head.appendChild(styleEl);
  window.addEventListener('unhandledrejection', (e) => errors.push('unhandledrejection: ' + (e.reason && e.reason.message || e.reason)));
  const origErr = window.console.error.bind(window.console);
  window.console.error = (...a) => { errors.push('console.error: ' + a.map(String).join(' ')); };
  window.console.warn = () => {};
  window.console.log = () => {};

  // Feature stubs jsdom does not implement.
  window.matchMedia = (q) => ({ matches: touch && /pointer:\s*coarse/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  if (touch) {
    window.ontouchstart = null;
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 5, configurable: true });
  } else {
    // jsdom defines window.ontouchstart even on non-touch windows; remove it so
    // the app's isTouchDevice check behaves like a desktop browser.
    delete window.ontouchstart;
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
  }
  window.AudioContext = makeFakeAudio();
  const stats = { frames: 0, renders: 0 };
  window.HTMLCanvasElement.prototype.getContext = function getContext() {
    if (!this.__fakeCtx) this.__fakeCtx = makeFakeCtx(this, stats);
    return this.__fakeCtx;
  };
  window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
  window.HTMLElement.prototype.requestFullscreen = function requestFullscreen() { return Promise.resolve(); };
  window.navigator.clipboard = { writeText: () => Promise.resolve() };

  if (preSettings) window.localStorage.setItem('contra_classic_settings_v1', JSON.stringify(preSettings));
  if (preAudio) window.localStorage.setItem('contra_classic_audio_v1', JSON.stringify(preAudio));
  if (preSession) window.sessionStorage.setItem('contra_session', JSON.stringify(preSession));

  // Expose jsdom globals to the ESM modules (they reference bare window/document/...).
  const prev = {};
  const globals = {
    window, document, navigator: window.navigator, localStorage: window.localStorage, sessionStorage: window.sessionStorage,
    location: window.location, HTMLElement: window.HTMLElement, HTMLCanvasElement: window.HTMLCanvasElement,
    Event: window.Event, KeyboardEvent: window.KeyboardEvent, MouseEvent: window.MouseEvent, CustomEvent: window.CustomEvent,
    getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: (cb) => setTimeout(() => cb(performance.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: window.matchMedia,
  };
  for (const k of Object.keys(globals)) { prev[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: globals[k], configurable: true, writable: true }); }

  // Runtime config (what config.js / the static build injects) + Socket.IO UMD.
  // jsdom's WebSocket delegates to Node's undici WebSocket whose EventTarget
  // rejects jsdom Event objects, so hide it: engine.io then uses XHR polling,
  // which jsdom implements. (The server + browser WebSocket path is covered by
  // tests/integration.test.js with real socket.io-client WebSocket transport.)
  window.WebSocket = undefined;
  window.CONTRA_CONFIG = { backendUrl };
  window.eval(fs.readFileSync(socketBundle, 'utf8'));
  if (typeof window.io !== 'function') throw new Error('socket.io UMD bundle did not define window.io');
  // engine.io would try WebSocket first (as requested by net.js) and needs a
  // real browser WebSocket; force its HTTP long-polling transport here.
  const realIo = window.io;
  window.io = (url, options = {}) => {
    const s = realIo(url, { ...options, transports: ['polling'], upgrade: false });
    s.on('game:state', (snap) => { client.latestSnap = snap; if (snap && Array.isArray(snap.players)) client.snaps++; });
    s.on('room:update', (r) => { client.latestRoom = r; });
    s.on('stage:start', (m) => { client.latestStage = m; });
    s.on('game:start', () => { client.started++; });
    s.on('game:victory', () => { client.victories++; });
    client.sockets.push(s);
    return s;
  };

  // Silence verbose per-event logging from the page (keep errors).
  const realSetInterval = globalThis.setInterval;
  const intervals = [];
  globalThis.setInterval = (fn, ms, ...rest) => { const id = realSetInterval(fn, ms, ...rest); intervals.push(id); return id; };

  let rafCount = 0;
  let closed = false;
  const realRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => (closed ? 0 : realRaf((t) => { if (!closed) { rafCount++; cb(t); } }));

  await import(path.join(ROOT, 'public', 'js', 'main.js') + '?client=' + Math.random().toString(36).slice(2));

  const client = {
    dom, window, document, errors, stats,
    $: (id) => document.getElementById(id) || document.querySelector(id),
    snaps: 0,
    latestSnap: null,
    latestRoom: null,
    latestStage: null,
    started: 0,
    victories: 0,
    sockets: [],
    rafCount: () => rafCount,
    screen: () => document.body.dataset.screen,
    activeScreen: () => { const n = document.querySelector('.screen.active'); return n ? n.id : null; },
    click(sel) {
      const node = typeof sel === 'string' ? (sel.startsWith('#') || sel.startsWith('.') || sel.startsWith('[') ? document.querySelector(sel) : document.getElementById(sel)) : sel;
      if (!node) throw new Error('click: element not found: ' + sel);
      if (node.disabled) throw new Error('click: element is disabled: ' + sel);
      node.click();
      return node;
    },
    key(type, code, extra = {}) {
      const keyMap = { Space: ' ', KeyJ: 'j', KeyK: 'k', KeyP: 'p', Escape: 'Escape', ArrowRight: 'ArrowRight', ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyZ: 'z', KeyX: 'x' };
      const ev = new window.KeyboardEvent(type, { code, key: keyMap[code] || code, bubbles: true, cancelable: true, ...extra });
      window.dispatchEvent(ev);
      return ev;
    },
    down: (code) => client.key('keydown', code),
    up: (code) => client.key('keyup', code),
    pointer(node, type, { x = 0, y = 0, id = 1 } = {}) {
      if (typeof node === 'string') node = document.querySelector(node);
      if (!node) throw new Error('pointer: element not found');
      const ev = new window.Event(type, { bubbles: true, cancelable: true });
      for (const [k, v] of Object.entries({ pointerId: id, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true })) {
        Object.defineProperty(ev, k, { value: v, configurable: true });
      }
      node.dispatchEvent(ev);
      return ev;
    },
    display(sel) { const n = typeof sel === 'string' ? document.querySelector(sel) : sel; return n ? window.getComputedStyle(n).display : null; },
    async waitFor(fn, { timeout = 8000, label = 'condition', interval = 20 } = {}) {
      const t0 = Date.now();
      for (;;) {
        let v;
        try { v = fn(); } catch (err) { v = false; }
        if (v) return v;
        if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${label} (screen=${client.screen()})`);
        await sleep(interval);
      }
    },
    async waitScreen(name, timeout = 8000) {
      return client.waitFor(() => client.screen() === name, { timeout, label: `screen ${name}` });
    },
    async close() {
      if (client._closed) return;
      client._closed = true;
      closed = true;
      for (const id of intervals) clearInterval(id);
      try { window.close(); } catch { /* ignore */ }
      dom.window.close();
      // Let pending timers observe `closed` before globals are restored.
      await new Promise((r) => setTimeout(r, 40));
      for (const k of Object.keys(globals)) {
        if (prev[k]) Object.defineProperty(globalThis, k, prev[k]);
        else delete globalThis[k];
      }
    },
  };
  return client;
}
