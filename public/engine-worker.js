// ============================================================
// ENGINE WORKER — runs the minimax search off the main thread so
// a deep analysis never freezes the board or the eval bar.
// The main page kills and re-spawns this worker on every new
// position (see analysis.js), so a slow in-flight search never
// blocks a fresh one — no request-id bookkeeping needed.
// ============================================================
importScripts('gameLogic.js');
const Logic = self.OnitamaLogic;

self.onmessage = function (e) {
  const { state, depth } = e.data || {};
  try {
    const result = Logic.analyzePosition(state, depth);
    self.postMessage({ ok: true, score: result.score, pv: result.pv });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message || err) });
  }
};
