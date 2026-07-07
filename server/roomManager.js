// ============================================================
// ROOM MANAGER — pure logic, no networking.
// Takes "connection" objects that only need a `.sendJSON(obj)`
// method plus mutable `.roomCode` / `.player` fields. This means
// it can be driven by a real WebSocket in server.js, OR by a
// fake in-memory connection in a test script — same code path.
// ============================================================
const crypto = require('crypto');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no O/0/I/1 confusion

class RoomManager {
  constructor(Logic, opts) {
    this.Logic = Logic;
    this.rooms = new Map(); // code -> room
    this.turnSeconds = (opts && opts.turnSeconds) || 30;
  }

  genRoomCode() {
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  opponentOf(player) { return player === 1 ? -1 : 1; }

  // ---- per-room turn clock: if whoever's turn it is doesn't move in time,
  // they lose automatically. Runs entirely server-side so it works even if
  // the slow player's client is frozen, closed, or just not responding. ----
  startTurnTimer(room) {
    this.clearTurnTimer(room);
    room.turnDeadline = Date.now() + this.turnSeconds * 1000;
    room.turnTimer = setTimeout(() => this.handleTimeout(room), this.turnSeconds * 1000);
  }

  clearTurnTimer(room) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  handleTimeout(room) {
    if (!room.state || room.state.winner !== 0) return; // game already decided, ignore
    const loser = room.state.turn;
    const ns = this.Logic.cloneState(room.state);
    ns.winner = -loser;
    room.state = ns;
    this.clearTurnTimer(room);
    this.broadcastState(room, { reason: 'timeout' });
  }

  broadcastState(room, extra) {
    for (const p of [1, -1]) {
      const conn = room.sockets[p];
      if (!conn) continue;
      conn.sendJSON(Object.assign(
        { type: 'state_update', state: room.state, you: p, turnDeadline: room.turnDeadline },
        extra || {}
      ));
    }
  }

  createRoom(conn, name) {
    const code = this.genRoomCode();
    conn.roomCode = code;
    conn.player = 1;
    this.rooms.set(code, {
      sockets: { 1: conn, '-1': null },
      names: { 1: String(name || 'Oyuncu 1').slice(0, 24), '-1': null },
      state: null,
      connected: { 1: true, '-1': false },
      turnTimer: null,
      turnDeadline: null,
    });
    conn.sendJSON({ type: 'room_created', code, you: 1 });
    return code;
  }

  joinRoom(conn, code, name) {
    code = String(code || '').toUpperCase().trim();
    const room = this.rooms.get(code);
    if (!room) { conn.sendJSON({ type: 'error', message: 'Böyle bir oda bulunamadı.' }); return; }
    if (room.sockets['-1']) { conn.sendJSON({ type: 'error', message: 'Bu oda zaten dolu.' }); return; }

    conn.roomCode = code;
    conn.player = -1;
    room.sockets['-1'] = conn;
    room.names['-1'] = String(name || 'Oyuncu 2').slice(0, 24);
    room.connected['-1'] = true;
    room.state = this.Logic.newGameState();

    conn.sendJSON({ type: 'joined', code, you: -1 });
    this.startTurnTimer(room);
    this.broadcastState(room, { type: 'game_start', names: room.names });
  }

  handleMove(conn, move) {
    const room = this.rooms.get(conn.roomCode);
    if (!room || !room.state) return;
    const player = conn.player;
    if (room.state.turn !== player || room.state.winner !== 0) {
      conn.sendJSON({ type: 'error', message: 'Sıra sizde değil.' });
      return;
    }
    if (!move || !this.Logic.isLegalMove(room.state, move)) {
      conn.sendJSON({ type: 'error', message: 'Geçersiz hamle.' });
      return;
    }
    const { state: ns, captured, capturedPiece } = this.Logic.applyMove(room.state, move);
    room.state = ns;
    if (ns.winner === 0) this.startTurnTimer(room);
    else this.clearTurnTimer(room);
    this.broadcastState(room, { lastMove: move, captured, capturedPiece, mover: player });
  }

  handleRematch(conn) {
    const room = this.rooms.get(conn.roomCode);
    if (!room) return;
    room.state = this.Logic.newGameState();
    this.startTurnTimer(room);
    this.broadcastState(room, { type: 'game_start', names: room.names });
  }

  handleLeave(conn) {
    const room = this.rooms.get(conn.roomCode);
    if (room) {
      this.clearTurnTimer(room);
      const opp = room.sockets[this.opponentOf(conn.player)];
      if (opp) opp.sendJSON({ type: 'opponent_left' });
      this.rooms.delete(conn.roomCode);
    }
  }

  handleDisconnect(conn) {
    this.handleLeave(conn);
  }
}

module.exports = RoomManager;
