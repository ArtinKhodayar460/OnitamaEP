const assert = require('assert');
const Logic = require('../../public/gameLogic.js');
const RoomManager = require('../roomManager.js');

function fakeConn(label) {
  return {
    label,
    roomCode: null,
    player: null,
    inbox: [],
    sendJSON(obj) { this.inbox.push(obj); },
    last() { return this.inbox[this.inbox.length - 1]; },
  };
}

function run() {
  const manager = new RoomManager(Logic);
  const host = fakeConn('host');
  const guest = fakeConn('guest');

  // --- create + join ---
  const code = manager.createRoom(host, 'Alice');
  assert.strictEqual(host.last().type, 'room_created');
  assert.strictEqual(host.player, 1);

  manager.joinRoom(guest, code.toLowerCase(), 'Bob'); // lowercase on purpose
  assert.strictEqual(guest.last().type, 'game_start'); // broadcastState sends state_update+game_start merged
  assert.strictEqual(guest.player, -1);
  const room = manager.rooms.get(code);
  assert.ok(room, 'room should exist');
  assert.strictEqual(room.state.turn, 1, 'player 1 starts');

  // second join attempt should fail
  const intruder = fakeConn('intruder');
  manager.joinRoom(intruder, code, 'Eve');
  assert.strictEqual(intruder.last().type, 'error');

  // --- wrong-turn rejection ---
  const legalMovesForGuestNow = Logic.getLegalMoves(room.state).filter(() => true);
  manager.handleMove(guest, legalMovesForGuestNow[0]); // guest is player -1, but turn is 1
  assert.strictEqual(guest.last().type, 'error');

  // --- illegal move rejection ---
  manager.handleMove(host, { cardIdx: 0, from: [0, 0], to: [4, 4] });
  assert.strictEqual(host.last().type, 'error');

  // --- play a full legal game using naive legal-move selection, verifying sync ---
  let state = room.state;
  let turns = 0;
  const maxTurns = 300;
  while (state.winner === 0 && turns < maxTurns) {
    const mover = state.turn === 1 ? host : guest;
    const legal = Logic.getLegalMoves(state);
    assert.ok(legal.length > 0, 'there should always be a legal move in Onitama');
    const move = legal[Math.floor(Math.random() * legal.length)];

    const beforeCount = countPieces(state);
    manager.handleMove(mover, move);

    const update = mover.last();
    assert.strictEqual(update.type, 'state_update');
    state = update.state;

    // both connections must see an identical board after every move
    const otherConn = mover === host ? guest : host;
    assert.deepStrictEqual(otherConn.last().state.board, state.board, 'boards diverged between players!');

    const afterCount = countPieces(state);
    if (update.captured) {
      assert.strictEqual(afterCount, beforeCount - 1, 'capture flag set but piece count did not drop');
    } else {
      assert.strictEqual(afterCount, beforeCount, 'no-capture move changed piece count');
    }

    turns++;
  }

  assert.ok(state.winner !== 0, `game should reach a winner within ${maxTurns} turns (got ${turns})`);
  console.log(`Full random game completed in ${turns} turns. Winner: player ${state.winner}`);

  // --- rematch resets state and deals fresh cards ---
  const cardsBefore = JSON.stringify(room.names);
  manager.handleRematch(host);
  assert.strictEqual(room.state.turn, 1);
  assert.strictEqual(room.state.winner, 0);
  assert.deepStrictEqual(room.state.board, Logic.initialBoard());
  assert.strictEqual(JSON.stringify(room.names), cardsBefore, 'names should survive rematch');

  // --- disconnect tears down the room and notifies the opponent ---
  manager.handleDisconnect(guest);
  assert.strictEqual(host.last().type, 'opponent_left');
  assert.ok(!manager.rooms.has(code), 'room should be removed after disconnect');

  console.log('ALL ROOM MANAGER TESTS PASSED ✔');
}

function countPieces(state) {
  let n = 0;
  for (const row of state.board) for (const v of row) if (v !== 0) n++;
  return n;
}

run();
