const assert = require('assert');
const Logic = require('../../public/gameLogic.js');

function run() {
  for (let trial = 0; trial < 25; trial++) {
    // play a full random game, exactly like app.js would, recording the
    // initial deal + every move as it happens
    let game = Logic.newGameState();
    const deal = {
      p1: game.cards[1].map(c => c.name),
      p2: game.cards['-1'].map(c => c.name),
      neutral: game.neutral.name,
    };
    const moves = [];
    let turns = 0;
    while (game.winner === 0 && turns < 300) {
      const legal = Logic.getLegalMoves(game);
      const mv = legal[Math.floor(Math.random() * legal.length)];
      moves.push(mv);
      game = Logic.applyMove(game, mv).state;
      turns++;
    }
    assert.ok(game.winner !== 0, 'game should have reached a real conclusion');
    const actualFinalBoard = game.board;
    const actualWinner = game.winner;

    // now reconstruct it purely from the recorded {deal, moves} — exactly
    // what loadReplay() in analysis.js does
    let replay = Logic.buildCustomState({
      board: Logic.initialBoard(),
      turn: 1,
      p1Cards: deal.p1,
      p2Cards: deal.p2,
      neutralCard: deal.neutral,
    });
    const replayStates = [replay];
    for (const mv of moves) {
      replay = Logic.applyMove(replay, mv).state;
      replayStates.push(replay);
    }

    assert.deepStrictEqual(replay.board, actualFinalBoard, `trial ${trial}: replayed final board must match the actual game`);
    assert.strictEqual(replay.winner, actualWinner, `trial ${trial}: replayed winner must match`);
    assert.strictEqual(replayStates.length, moves.length + 1, `trial ${trial}: one state per ply plus the initial position`);

    // every intermediate state in the replay must also be internally
    // consistent (a real, valid state) — not just the final one
    for (const s of replayStates) {
      assert.ok(Logic.getLegalMoves(s).length >= 0); // shouldn't throw
    }
  }
  console.log('ALL REPLAY-RECONSTRUCTION TESTS PASSED ✔ (25 full random games, exact match every time)');
}

run();
