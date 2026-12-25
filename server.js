// Contra Classic — authoritative multiplayer server + static frontend host.
// Node.js + Express + Socket.IO. All gameplay state lives in GameRoom instances.

import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import { Server } from 'socket.io';
import { GameRoom } from './src/room.js';
import { DT } from './shared/constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

class RoomManager {
  constructor(io, opts = {}) {
    this.io = io;
    this.rooms = new Map();
    this.timer = null;
    this.acc = 0;
    this.lastTick = 0;
    this.maxRooms = opts.maxRooms || 500;
    this.stats = { roomsCreated: 0, gamesStarted: 0, snapshots: 0 };
  }

  generateCode() {
    for (let attempt = 0; attempt < 40; attempt++) {
      const bytes = crypto.randomBytes(attempt < 20 ? 4 : 5);
      let code = '';
      for (let i = 0; i < bytes.length; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      if (!this.rooms.has(code)) return code;
    }
    return 'C' + crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  createRoom(isPublic = false, opts = {}) {
    if (this.rooms.size >= this.maxRooms) return null;
    const code = this.generateCode();
    const room = new GameRoom(this.io, this, code, { isPublic, ...opts });
    this.rooms.set(code, room);
    this.stats.roomsCreated++;
    return room;
  }

  getRoom(code) {
    return this.rooms.get(String(code || '').toUpperCase()) || null;
  }

  findPublicRoom() {
    let best = null;
    for (const room of this.rooms.values()) {
      if (!room.joinablePublic()) continue;
      if (!best || room.createdAt < best.createdAt) best = room;
    }
    return best;
  }

  destroyRoom(room, reason = 'closed') {
    if (!room || room._destroyed) return;
    room._destroyed = true;
    if (room.startTimer) { clearTimeout(room.startTimer); room.startTimer = null; }
    for (const p of room.players.values()) {
      if (p.disconnectTimer) { clearTimeout(p.disconnectTimer); p.disconnectTimer = null; }
    }
    try { this.io.to(room.code).emit('room:closed', { code: room.code, reason }); } catch { /* ignore */ }
    this.rooms.delete(room.code);
  }

  start() {
    if (this.timer) return;
    this.lastTick = performance.now();
    this.timer = setInterval(() => this.tick(), 1000 / 60);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  tick() {
    const now = performance.now();
    let dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (dt <= 0) return;
    if (dt > 0.25) dt = 0.25;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= DT && steps < 5) {
      this.acc -= DT;
      steps++;
      for (const room of this.rooms.values()) {
        if (room.state === 'playing' && !room.paused) {
          try {
            room.tick(DT);
          } catch (err) {
            console.error(`[room ${room.code}] simulation error:`, err);
          }
        }
      }
    }
    if (steps >= 5) this.acc = 0;
  }

  statsSnapshot() {
    let players = 0;
    let playing = 0;
    for (const room of this.rooms.values()) {
      players += room.connectedPlayers().length;
      if (room.state === 'playing') playing++;
    }
    return {
      rooms: this.rooms.size,
      players,
      roomsPlaying: playing,
      ...this.stats,
    };
  }
}

export function createGameServer(options = {}) {
  const quiet = !!options.quiet;
  const corsSetting = (options.corsOrigins ?? process.env.CORS_ORIGINS ?? '*').trim() || '*';
  const corsOrigins = corsSetting === '*' ? '*' : corsSetting.split(',').map((s) => s.trim()).filter(Boolean);

  const app = express();
  app.disable('x-powered-by');
  app.use(compression());

  // --- API (public, CORS-enabled so the Render static site can reach it) ---
  app.use('/api', (req, res, next) => {
    let origin = '*';
    if (corsOrigins !== '*') {
      const reqOrigin = req.headers.origin;
      if (reqOrigin && corsOrigins.includes(reqOrigin)) origin = reqOrigin;
      else origin = corsOrigins[0] || 'null';
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/health', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      service: 'contra-classic-server',
      version: '1.0.0',
      time: Date.now(),
      uptime: Math.round(process.uptime()),
      ...manager.statsSnapshot(),
    });
  });

  app.get('/api/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, service: 'contra-classic-server', ...manager.statsSnapshot(), time: Date.now() });
  });

  // --- Static frontend + shared modules ---
  const socketClientPath = path.join(__dirname, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js');
  app.get('/vendor/socket.io.min.js', (req, res, next) => {
    if (!fs.existsSync(socketClientPath)) return next();
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('application/javascript');
    res.sendFile(socketClientPath);
  });
  app.use('/shared', express.static(SHARED_DIR, { etag: true, maxAge: '1h' }));
  app.use(express.static(PUBLIC_DIR, {
    etag: true,
    setHeaders(res, filePath) {
      if (filePath.endsWith('index.html') || filePath.endsWith('config.js')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: corsOrigins === '*' ? '*' : corsOrigins,
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 1e5,
    pingInterval: 10000,
    pingTimeout: 8000,
    connectTimeout: 20000,
  });
  const manager = new RoomManager(io, { maxRooms: Number(process.env.MAX_ROOMS) || 500 });

  // Health check also on the Socket.IO path prefix is not needed; Express route above handles it.

  const reply = (cb, payload) => {
    if (typeof cb === 'function') cb(payload);
  };

  const getContext = (socket) => {
    const code = socket.data.roomCode;
    const pid = socket.data.playerId;
    if (!code || !pid) return null;
    const room = manager.getRoom(code);
    if (!room) return null;
    const player = room.players.get(pid);
    if (!player) return null;
    return { room, player };
  };

  const leaveCurrent = (socket) => {
    const ctx = getContext(socket);
    if (ctx) ctx.room.leave(ctx.player);
    socket.data.roomCode = null;
    socket.data.playerId = null;
  };

  const authPayload = (room, player, extra = {}) => ({
    ok: true,
    code: room.code,
    playerId: player.id,
    token: player.token,
    slot: player.slot,
    char: player.char,
    name: player.name,
    room: room.roomSummary(),
    ...extra,
  });

  io.on('connection', (socket) => {
    if (!quiet) console.log(`[socket] connected ${socket.id}`);

    socket.on('room:create', (payload, cb) => {
      if (typeof payload === 'function') { cb = payload; payload = {}; }
      const mode = payload && payload.mode ? String(payload.mode) : 'private';
      const isPublic = mode === 'public';
      const stageIndex = payload && payload.stageIndex !== undefined ? payload.stageIndex : 0;
      const difficulty = payload && payload.difficulty !== undefined ? payload.difficulty : 'medium';
      leaveCurrent(socket);
      const room = manager.createRoom(isPublic, { stageIndex, difficulty });
      if (!room) return reply(cb, { ok: false, error: 'SERVER_BUSY', message: 'The server is at capacity. Please try again shortly.' });
      const res = room.addPlayer(socket);
      if (res.error) return reply(cb, { ok: false, error: res.error, message: res.message });
      reply(cb, authPayload(room, res.player, { started: mode === 'solo' }));
      if (mode === 'solo') {
        room.cancelAutoStart(false);
        room.startRun();
      }
    });

    socket.on('room:quickmatch', (payload, cb) => {
      if (typeof payload === 'function') { cb = payload; payload = {}; }
      const stageIndex = payload && payload.stageIndex !== undefined ? payload.stageIndex : 0;
      const difficulty = payload && payload.difficulty !== undefined ? payload.difficulty : 'medium';
      leaveCurrent(socket);
      let room = manager.findPublicRoom();
      const created = !room;
      if (!room) room = manager.createRoom(true, { stageIndex, difficulty });
      if (!room) return reply(cb, { ok: false, error: 'SERVER_BUSY', message: 'The server is at capacity. Please try again shortly.' });
      const res = room.addPlayer(socket);
      if (res.error) {
        // Extremely unlikely race; fall back to a fresh room.
        const room2 = manager.createRoom(true, { stageIndex, difficulty });
        if (!room2) return reply(cb, { ok: false, error: 'SERVER_BUSY', message: 'The server is at capacity. Please try again shortly.' });
        const res2 = room2.addPlayer(socket);
        if (res2.error) return reply(cb, { ok: false, error: res2.error, message: res2.message });
        return reply(cb, authPayload(room2, res2.player, { created }));
      }
      reply(cb, authPayload(room, res.player, { created }));
    });

    socket.on('room:join', (payload, cb) => {
      const raw = payload && payload.code ? String(payload.code) : '';
      const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (!code) return reply(cb, { ok: false, error: 'MISSING_CODE', message: 'Enter a room code first.' });
      const existing = getContext(socket);
      if (existing && existing.room.code === code) {
        return reply(cb, authPayload(existing.room, existing.player));
      }
      const room = manager.getRoom(code);
      if (!room) return reply(cb, { ok: false, error: 'ROOM_NOT_FOUND', message: `No room found with code ${code}.` });
      if (room.players.size >= 2) return reply(cb, { ok: false, error: 'ROOM_FULL', message: 'That room is already full.' });
      if (room.state !== 'lobby') return reply(cb, { ok: false, error: 'GAME_IN_PROGRESS', message: 'That game is already in progress.' });
      if (!room.canJoin()) return reply(cb, { ok: false, error: 'ROOM_RESERVED', message: 'That room is waiting for a disconnected player to reconnect.' });
      leaveCurrent(socket);
      const res = room.addPlayer(socket);
      if (res.error) return reply(cb, { ok: false, error: res.error, message: res.message });
      reply(cb, authPayload(room, res.player));
    });

    socket.on('room:reconnect', (payload, cb) => {
      const raw = payload && payload.code ? String(payload.code) : '';
      const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const token = payload && payload.token ? String(payload.token) : '';
      if (!code || !token) return reply(cb, { ok: false, error: 'BAD_REQUEST', message: 'Missing room code or session token.' });
      const room = manager.getRoom(code);
      if (!room) return reply(cb, { ok: false, error: 'ROOM_EXPIRED', message: 'That room has expired.' });
      let found = null;
      for (const p of room.players.values()) {
        if (p.token === token) { found = p; break; }
      }
      if (!found) return reply(cb, { ok: false, error: 'ROOM_EXPIRED', message: 'Your saved session is no longer valid.' });
      const existing = getContext(socket);
      if (existing && existing.player.id !== found.id) leaveCurrent(socket);
      room.attachSocket(found, socket);
      reply(cb, authPayload(room, found));
    });

    socket.on('room:start', (payload, cb) => {
      if (typeof payload === 'function') { cb = payload; }
      const ctx = getContext(socket);
      if (!ctx) return reply(cb, { ok: false, error: 'NOT_IN_ROOM', message: 'You are not in a room.' });
      reply(cb, ctx.room.requestStart());
    });

    socket.on('room:settings', (payload, cb) => {
      if (typeof payload === 'function') { cb = payload; payload = {}; }
      const ctx = getContext(socket);
      if (!ctx) return reply(cb, { ok: false, error: 'NOT_IN_ROOM', message: 'You are not in a room.' });
      reply(cb, ctx.room.applySettings(payload || {}, ctx.player));
    });

    socket.on('room:rematch', (payload, cb) => {
      if (typeof payload === 'function') { cb = payload; }
      const ctx = getContext(socket);
      if (!ctx) return reply(cb, { ok: false, error: 'NOT_IN_ROOM', message: 'You are not in a room.' });
      reply(cb, ctx.room.requestRematch());
    });

    socket.on('room:leave', (payload, cb) => {
      if (typeof payload === 'function') { cb = payload; }
      leaveCurrent(socket);
      reply(cb, { ok: true });
    });

    socket.on('game:input', (packet) => {
      const ctx = getContext(socket);
      if (!ctx) return;
      ctx.room.queueInput(ctx.player, packet);
    });

    socket.on('lat:ping', (payload, cb) => {
      reply(cb, { t: payload && payload.t ? payload.t : 0, server: Date.now() });
    });

    socket.on('room:pause', (payload, cb) => {
      const ctx = getContext(socket);
      if (!ctx) return reply(cb, { ok: false, error: 'NOT_IN_ROOM', message: 'You are not in a room.' });
      reply(cb, ctx.room.requestPause(!!(payload && payload.paused)));
    });

    socket.on('disconnect', (reason) => {
      if (!quiet) console.log(`[socket] disconnected ${socket.id} (${reason})`);
      const ctx = getContext(socket);
      if (ctx && ctx.player.socketId === socket.id) ctx.room.handleDisconnect(ctx.player);
      socket.data.roomCode = null;
      socket.data.playerId = null;
    });
  });

  return {
    app, server, io, manager,
    listen(port = 0, host = '0.0.0.0') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          manager.start();
          const addr = server.address();
          resolve({ port: typeof addr === 'object' && addr ? addr.port : port });
        });
      });
    },
    async close() {
      manager.stop();
      for (const room of [...manager.rooms.values()]) manager.destroyRoom(room, 'shutdown');
      await new Promise((resolve) => io.close(() => resolve()));
      if (server.listening) await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

export async function startServer(port = process.env.PORT || 3000, host = '0.0.0.0') {
  const instance = createGameServer();
  const { port: realPort } = await instance.listen(Number(port), host);
  console.log(`CONTRA CLASSIC server listening on http://${host}:${realPort}`);
  return { ...instance, port: realPort };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const instance = await startServer(process.env.PORT || 3000, '0.0.0.0');
  const shutdown = async () => {
    try { await instance.close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
