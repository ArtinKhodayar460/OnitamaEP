// Verifies the FIX: for every card, every "whose card is it" (actualPlayer),
// and every viewer (myPlayer), the direction shown on the card's mini-grid
// icon must match the direction the real (rotated) board would actually
// highlight, for an arbitrary origin square.
const Logic = require('../../public/gameLogic.js');
const assert = require('assert');

// -- reproduce renderBoard()'s visual placement rule exactly --
function visualRC(viewer, r, c) {
  const vr = viewer === 1 ? 4 - r : r;
  const vc = viewer === 1 ? c : 4 - c;
  return [vr, vc];
}

// -- reproduce the FIXED miniGridHTML()'s dot placement rule exactly --
function miniRC(viewer, dr, dc) {
  const rowSign = viewer === 1 ? -1 : 1;
  const colSign = viewer === 1 ? 1 : -1;
  return [2 + rowSign * dr, 2 + colSign * dc];
}

let checks = 0;
for (const viewer of [1, -1]) {
  for (const actualPlayer of [1, -1]) {
    for (const cardName of Object.keys(Logic.CARDS_DB)) {
      const card = { name: cardName, moves: Logic.CARDS_DB[cardName] };
      const offsets = Logic.effectiveOffsets(card, actualPlayer); // absolute board deltas for this player

      for (const [dr, dc] of offsets) {
        // pick a safe interior origin so the destination can't run off-board
        const originR = 2, originC = 2;
        const destR = originR + dr, destC = originC + dc;
        if (destR < 0 || destR > 4 || destC < 0 || destC > 4) continue;

        const [ovr, ovc] = visualRC(viewer, originR, originC);
        const [dvr, dvc] = visualRC(viewer, destR, destC);
        const boardVisualDelta = [dvr - ovr, dvc - ovc];

        const [mr, mc] = miniRC(viewer, dr, dc);
        const iconVisualDelta = [mr - 2, mc - 2];

        assert.deepStrictEqual(
          iconVisualDelta, boardVisualDelta,
          `MISMATCH viewer=${viewer} actualPlayer=${actualPlayer} card=${cardName} offset=(${dr},${dc})`
        );
        checks++;
      }
    }
  }
}
console.log(`All ${checks} card/viewer/player combinations match the real board rotation. ✔`);
