// Automatic backend discovery + Socket.IO client wrapper.
// No backend URL input is ever shown to players: we probe candidates from
// config.js, the current origin, localhost dev ports, Render hostnames, and
// finally the default Render web service.

const SESSION_KEY = 'contra_session';
const DEFAULT_BACKEND = 'https://contra-classic-server.onrender.com';
const SERVICE_ID = 'contra-classic-server';

function sleep(ms) { return new Promise((res) => setTimeout(res, ms)); }

function trimSlash(u) { return String(u || '').replace(/\/+$/, ''); }

function uniq(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const v = trimSlash(item);
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

export function backendCandidates() {
  const cfg = (typeof window !== 'undefined' && window.CONTRA_CONFIG) || {};
  const list = [];
  if (cfg.backendUrl) list.push(cfg.backendUrl);
  if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) {
    const { protocol, hostname, port, origin } = location;
    const host = hostname.toLowerCase();
    list.push(origin);
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
    if (protocol === 'http:' && isLocalHost && port !== '3000') {
      list.push(`http://${hostname}:3000`);
      list.push('http://localhost:3000');
      list.push('http://127.0.0.1:3000');
    }
    if (host.includes('contra-classic-web')) {
      list.push(`https://${host.replace('contra-classic-web', 'contra-classic-server')}`);
    }
    if (host.endsWith('.onrender.com') && !host.startsWith('contra-classic-server')) {
      list.push(DEFAULT_BACKEND);
    }
  }
  if (cfg.backendUrl !== false) list.push(DEFAULT_BACKEND);
  return uniq(list);
}

async function checkHealth(base, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(trimSlash(base) + '/api/health', { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    const data = await res.json();
    if (data && data.ok === true && data.service === SERVICE_ID) return data;
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

class Emitter {
  constructor() { this._handlers = new Map(); }
  on(ev, fn) {
    if (!this._handlers.has(ev)) this._handlers.set(ev, new Set());
    this._handlers.get(ev).add(fn);
    return () => this.off(ev, fn);
  }
  off(ev, fn) { const s = this._handlers.get(ev); if (s) s.delete(fn); }
  emit(ev, ...args) {
    const s = this._handlers.get(ev);
    if (!s) return;
    for (const fn of [...s]) {
      try { fn(...args); } catch (err) { console.error('event handler failed', ev, err); }
    }
  }
}

export class GameClient extends Emitter {
  constructor() {
    super();
    this.socket = null;
    this.backendUrl = null;
    this.status = 'idle'; // idle | searching | waking | connecting | online | reconnecting | offline
    this.auth = null;     // {code, token, playerId, slot, ...}
    this.wantSession = false;
    this._connectPromise = null;
    this._disposed = false;
    this.ping = 0;
    this._pingTimer = null;
  }

  setStatus(state, message, extra = {}) {
    this.status = state;
    this.emit('status', { state, message, backendUrl: this.backendUrl, ...extra });
  }

  savedSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.code || !data.token) return null;
      return data;
    } catch { return null; }
  }

  saveAuth(auth) {
    this.auth = auth;
    this.wantSession = true;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        code: auth.code, token: auth.token, mode: auth.mode || this.authMode || 'online', ts: Date.now(),
      }));
    } catch { /* storage unavailable */ }
  }

  clearAuth() {
    this.auth = null;
    this.wantSession = false;
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  }

  // --------------------------------------------------------- discovery/connect
  async ensureConnected() {
    if (this.socket && this.socket.connected) return true;
    if (this._connectPromise) return this._connectPromise;
    this._connectPromise = this._discoverAndConnect().finally(() => { this._connectPromise = null; });
    return this._connectPromise;
  }

  async retryConnect() {
    if (this.socket) {
      try { this.socket.close(); } catch { /* ignore */ }
      this.socket = null;
    }
    this.backendUrl = null;
    this._connectPromise = null;
    return this.ensureConnected();
  }

  async _discoverAndConnect() {
    const candidates = backendCandidates();
    const started = Date.now();
    const maxWait = 100000;
    let round = 0;
    while (!this._disposed && Date.now() - started < maxWait) {
      if (round === 0) this.setStatus('searching', 'LOCATING SERVER...', { attempt: round });
      else this.setStatus('waking', 'WAKING SERVER...', { attempt: round, coldStart: true });
      for (const base of candidates) {
        if (this._disposed) throw new Error('CLIENT_DISPOSED');
        const timeout = round === 0 ? (candidates.length > 2 ? 3200 : 6000) : 11500;
        const health = await checkHealth(base, timeout);
        if (health) {
          this.backendUrl = base;
          this.setStatus('connecting', 'CONNECTING...', { backendUrl: base });
          try {
            await this._openSocket(base);
            return true;
          } catch (err) {
            console.warn('Socket connect failed for', base, err && err.message);
            this.backendUrl = null;
          }
        }
      }
      round++;
      if (Date.now() - started >= maxWait) break;
      await sleep(round < 4 ? 1300 : 2800);
    }
    this.setStatus('offline', 'SERVER UNREACHABLE. TAP TO RETRY.');
    const err = new Error('SERVER_UNREACHABLE');
    err.code = 'SERVER_UNREACHABLE';
    throw err;
  }

  _openSocket(base) {
    return new Promise((resolve, reject) => {
      if (typeof window.io !== 'function') { reject(new Error('SOCKET_IO_MISSING')); return; }
      let settled = false;
      let socket;
      try {
        socket = window.io(base, {
          transports: ['websocket', 'polling'],
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 500,
          reconnectionDelayMax: 3000,
          randomizationFactor: 0.4,
          timeout: 12000,
          autoConnect: true,
        });
      } catch (err) { reject(err); return; }
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { socket.close(); } catch { /* ignore */ }
        reject(new Error('SOCKET_TIMEOUT'));
      }, 14000);
      socket.once('connect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this._attach(socket);
        this.backendUrl = base;
        this.setStatus('online', 'ONLINE', { backendUrl: base });
        resolve(true);
      });
      socket.once('connect_error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { socket.close(); } catch { /* ignore */ }
        reject(err || new Error('CONNECT_ERROR'));
      });
    });
  }

  _attach(socket) {
    this.socket = socket;
    // Forwarded server events
    for (const ev of ['room:update', 'game:start', 'stage:start', 'game:state', 'boss:warning', 'game:victory', 'room:closed', 'session:replaced']) {
      socket.on(ev, (data) => this.emit(ev, data));
    }

    socket.on('disconnect', (reason) => {
      if (this.socket !== socket) return;
      if (reason === 'io client disconnect') return;
      this.setStatus('reconnecting', 'CONNECTION LOST — RECONNECTING...');
      this.emit('disconnect', reason);
      // Socket.IO reconnects automatically; if the server restarted, the room may vanish.
    });

    socket.on('connect', () => {
      // This only fires for reconnects because _openSocket already consumed the first connect.
      if (this.socket !== socket) return;
      this.setStatus('online', 'ONLINE');
      this.emit('connect', { reconnected: true });
      if (this.wantSession && this.auth) {
        this.resumeSession(this.auth).then((ok) => {
          if (ok) this.emit('resumed', this.auth);
          else this.emit('session:expired');
        }).catch(() => { /* still offline-ish */ });
      }
    });

    socket.on('connect_error', (err) => {
      if (this.socket !== socket) return;
      if (this.status !== 'reconnecting') this.setStatus('reconnecting', 'CONNECTION LOST — RECONNECTING...');
      this.emit('connect_error', err);
    });

    socket.on('room:closed', () => {
      // Room vanished (server restart / expiry): local session is useless.
      this.clearAuth();
    });

    // latency probe
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      if (!this.socket || !this.socket.connected) return;
      const t = performance.now();
      this.socket.emit('lat:ping', { t }, () => {
        this.ping = Math.max(0, Math.round(performance.now() - t));
        this.emit('ping', this.ping);
      });
    }, 3000);
  }

  request(event, payload = {}, timeoutMs = 9000) {
    return new Promise((resolve, reject) => {
      const socket = this.socket;
      if (!socket || !socket.connected) {
        const err = new Error('You are offline. Reconnecting...');
        err.code = 'NOT_CONNECTED';
        reject(err);
        return;
      }
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        const err = new Error('The server took too long to respond.');
        err.code = 'TIMEOUT';
        reject(err);
      }, timeoutMs);
      socket.emit(event, payload, (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (res && res.ok) { resolve(res); return; }
        const err = new Error((res && res.message) || 'Request failed.');
        err.code = (res && res.error) || 'REQUEST_FAILED';
        reject(err);
      });
    });
  }

  _acceptAuth(res, extra = {}) {
    const mode = extra.mode || this.authMode || 'online';
    this.authMode = mode;
    const merged = { ...res, mode, ...extra, mode };
    this.saveAuth(merged);
    this.emit('auth', merged);
    return merged;
  }

  // ------------------------------------------------------------------ actions
  async createSolo(opts = {}) {
    this.authMode = 'solo';
    await this.ensureConnected();
    const res = await this.request('room:create', {
      mode: 'solo',
      stageIndex: opts.stageIndex ?? 0,
      difficulty: opts.difficulty || 'medium',
    });
    return this._acceptAuth(res, { mode: 'solo' });
  }

  async quickmatch(opts = {}) {
    this.authMode = 'online';
    await this.ensureConnected();
    const res = await this.request('room:quickmatch', {
      stageIndex: opts.stageIndex ?? 0,
      difficulty: opts.difficulty || 'medium',
    });
    return this._acceptAuth(res, { mode: 'online' });
  }

  async updateRoomSettings(opts = {}) {
    return this.request('room:settings', opts);
  }

  async joinRoom(rawCode) {
    this.authMode = 'online';
    await this.ensureConnected();
    const code = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const res = await this.request('room:join', { code });
    return this._acceptAuth(res, { mode: 'online' });
  }

  async resumeSession(saved = null) {
    const data = saved || this.auth || this.savedSession();
    if (!data || !data.code || !data.token) return false;
    if (!this.authMode) this.authMode = data.mode || 'online';
    if (!this.socket || !this.socket.connected) {
      await this.ensureConnected();
    }
    try {
      const res = await this.request('room:reconnect', { code: data.code, token: data.token });
      this._acceptAuth(res, { resumed: true, mode: this.authMode });
      return true;
    } catch (err) {
      if (err.code === 'ROOM_EXPIRED' || err.code === 'BAD_REQUEST') {
        this.clearAuth();
        return false;
      }
      throw err;
    }
  }

  async startGame() { return this.request('room:start', {}); }
  async rematch() { return this.request('room:rematch', {}); }
  async setPaused(paused) { return this.request('room:pause', { paused: !!paused }); }

  async leaveRoom(silent = false) {
    const wasConnected = this.socket && this.socket.connected;
    this.clearAuth();
    if (wasConnected) {
      try { await this.request('room:leave', {}, 3000); } catch { /* ignore */ }
    }
    if (!silent) this.emit('left');
  }

  sendInput(packet) {
    const s = this.socket;
    if (!s || !s.connected) return;
    s.emit('game:input', packet);
  }

  dispose() {
    this._disposed = true;
    if (this._pingTimer) clearInterval(this._pingTimer);
    if (this.socket) { try { this.socket.close(); } catch { /* ignore */ } }
  }
}
