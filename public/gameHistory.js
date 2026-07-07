// ============================================================
// GAME HISTORY — records completed matches in the browser's own
// localStorage so they can be reopened later in the analysis
// page. This is deliberately client-side rather than server-side:
// free hosting tiers (Render etc.) wipe the server's disk on every
// restart/redeploy, so anything saved there would vanish without
// warning. localStorage lives in the browser that played the game
// and survives page reloads and server restarts alike.
//
// Every function is wrapped so a full/blocked/unavailable storage
// (private browsing, storage quota, etc.) degrades to "no history"
// instead of crashing the app.
// ============================================================
(function (global) {
  const KEY = 'onitama_game_history_v1';
  const MAX_GAMES = 50;

  function loadAll() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveAll(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false; // storage full, disabled, or unavailable — silently skip
    }
  }

  function makeId() {
    return 'g_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  // record: { id, playedAt, mode, names:{p1,p2}, deal:{p1:[..],p2:[..],neutral}, moves:[...], winner, reason }
  function addGame(record) {
    const list = loadAll();
    list.unshift(record); // newest first
    while (list.length > MAX_GAMES) list.pop();
    saveAll(list);
    return record.id;
  }

  function getGame(id) {
    return loadAll().find((g) => g.id === id) || null;
  }

  function deleteGame(id) {
    saveAll(loadAll().filter((g) => g.id !== id));
  }

  function clearAll() {
    saveAll([]);
  }

  global.GameHistory = { loadAll, saveAll, addGame, getGame, deleteGame, clearAll, makeId };
})(window);
