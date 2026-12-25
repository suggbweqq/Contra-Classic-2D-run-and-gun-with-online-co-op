// Test helpers: in-process room/mocks shared by simulation tests.

import { GameRoom } from '../src/room.js';

/** Minimal Socket.IO server stub for driving GameRoom without network I/O. */
export function makeMockIO() {
  const sockets = new Map();
  const emitted = [];
  const io = {
    emitted,
    to(roomCode) {
      return {
        emit(event, payload) {
          emitted.push({ roomCode, event, payload });
        },
      };
    },
    sockets: { sockets },
  };
  return io;
}

/**
 * Create a GameRoom wired to an in-memory manager. Destroying the room clears
 * every pending timer so Node can exit cleanly at the end of a test.
 */
export function createLocalRoom(code = 'TEST01', opts = {}) {
  const io = makeMockIO();
  const rooms = new Map();
  const manager = {
    rooms,
    destroyRoom(room, reason = 'closed') {
      if (!room || room._destroyed) return;
      room._destroyed = true;
      if (room.startTimer) { clearTimeout(room.startTimer); room.startTimer = null; }
      for (const p of room.players.values()) {
        if (p.disconnectTimer) { clearTimeout(p.disconnectTimer); p.disconnectTimer = null; }
      }
      rooms.delete(room.code);
    },
  };
  const room = new GameRoom(io, manager, code, { isPublic: !!opts.isPublic });
  rooms.set(code, room);
  return { room, io, manager };
}

/** Add a player to a local room using a stub socket; returns { player, socket }. */
export function joinLocal(room, socketId = 'sock1', socketData = null) {
  const socket = socketData || {
    id: socketId,
    data: {},
    connected: true,
    join() {},
    leave() {},
    emit() {},
  };
  const res = room.addPlayer(socket);
  if (res.error) throw new Error('joinLocal failed: ' + res.error);
  return { player: res.player, socket };
}

/** Drain and return snapshot events currently queued on a room. */
export function drainEvents(room) {
  return room.events.splice(0, room.events.length);
}
