const assert = require('assert');
const Logic = require('../../public/gameLogic.js');
const RoomManager = require('../roomManager.js');

function fakeConn(label) {
  return {
    label, roomCode: null, player: null, inbox: [],
    sendJSON(obj) { this.inbox.push(obj); },
    last() { return this.inbox[this.inbox.length - 1]; },
  };
}

function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function testTimeoutForfeitsTheGame() {
  const TURN_MS = 60;
  const manager = new RoomManager(Logic, { turnSeconds: TURN_MS / 1000 });
  const host = fakeConn('host');
  const guest = fakeConn('guest');

  const code = manager.createRoom(host, 'Alice');
  manager.joinRoom(guest, code, 'Bob');
  const room = manager.rooms.get(code);
  assert.strictEqual(room.state.turn, 1, 'player 1 should start');
  assert.ok(room.turnDeadline > Date.now(), 'a deadline should be set immediately on game start');

  // let the clock run out without anyone moving
  await wait(TURN_MS + 40);

  const finalMsg = host.last();
  assert.strictEqual(finalMsg.type, 'state_update');
  assert.strictEqual(finalMsg.reason, 'timeout', 'should be flagged as a timeout, not a normal move');
  assert.strictEqual(finalMsg.state.winner, -1, 'player 1 was on the clock and let it run out, so player -1 wins');
  assert.strictEqual(guest.last().state.winner, -1, 'both players should see the same result');
  console.log('  ✔ idle player correctly forfeits on timeout');
}

async function testMovingInTimeCancelsTheTimeout() {
  const TURN_MS = 150;
  const manager = new RoomManager(Logic, { turnSeconds: TURN_MS / 1000 });
  const host = fakeConn('host');
  const guest = fakeConn('guest');

  const code = manager.createRoom(host, 'Alice');
  manager.joinRoom(guest, code, 'Bob');
  const room = manager.rooms.get(code);

  await wait(30); // well within player 1's window
  const legal = Logic.getLegalMoves(room.state);
  manager.handleMove(host, legal[0]); // player 1 moves promptly — this both
                                       // cancels player 1's timer AND starts
                                       // a fresh one for player -1's turn

  // Wait past what would have been PLAYER 1's original deadline (t=150),
  // but before the NEW deadline for player -1 (~t=30+150=180). If the old
  // timer weren't properly cancelled, this alone would already show a
  // (wrong) timeout here.
  await wait(TURN_MS - 30 + 20); // -> global t ≈ 170
  assert.strictEqual(room.state.winner, 0,
    "player 1's original timer must have been cancelled by their own move, not fire late");
  assert.notStrictEqual(host.last().reason, 'timeout');
  console.log('  ✔ a move made in time correctly cancels the pending timeout');

  // now let player -1's (freshly-started) turn actually run out
  await wait(60); // -> global t ≈ 230, past the ~180 mark
  assert.strictEqual(room.state.winner, 1, 'player -1 was now on the clock and let it run out, so player 1 wins');
  assert.strictEqual(host.last().reason, 'timeout');
  console.log('  ✔ the timer correctly restarts for each new turn');
}

async function testLeavingClearsTheTimer() {
  const TURN_MS = 50;
  const manager = new RoomManager(Logic, { turnSeconds: TURN_MS / 1000 });
  const host = fakeConn('host');
  const guest = fakeConn('guest');
  const code = manager.createRoom(host, 'Alice');
  manager.joinRoom(guest, code, 'Bob');

  manager.handleLeave(host); // host quits before the clock runs out
  assert.ok(!manager.rooms.has(code), 'room should be gone immediately');

  await wait(TURN_MS + 40);
  // if the timer had NOT been cleared, handleTimeout would still hold a
  // reference to the old room object and could throw or misbehave; give it
  // a moment and make sure nothing blew up and no further messages arrived
  assert.strictEqual(guest.inbox.filter(m => m.type === 'state_update').length, 0,
    'no stray timeout message should arrive after the room was already closed');
  console.log('  ✔ leaving a room cleans up its pending timer with no stray messages');
}

async function run() {
  await testTimeoutForfeitsTheGame();
  await testMovingInTimeCancelsTheTimeout();
  await testLeavingClearsTheTimer();
  console.log('ALL TURN-TIMER TESTS PASSED ✔');
}

run().catch(e => { console.error(e); process.exit(1); });
