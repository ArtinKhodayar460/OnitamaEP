const assert = require('assert');

// minimal mock of the browser's localStorage
function makeMockStorage() {
  const store = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
}

global.localStorage = makeMockStorage();
global.window = global; // gameHistory.js attaches to `window`
require('../../public/gameHistory.js');
const GH = global.GameHistory;

function run() {
  assert.deepStrictEqual(GH.loadAll(), [], 'should start empty');

  const rec1 = { id: GH.makeId(), playedAt: Date.now(), mode: 'ai', names: { p1: 'Siz', p2: 'Yapay Zekâ' },
    deal: { p1: ['tiger', 'crab'], p2: ['dragon', 'frog'], neutral: 'boar' }, moves: [], winner: 1, reason: 'normal' };
  GH.addGame(rec1);
  assert.strictEqual(GH.loadAll().length, 1);
  assert.strictEqual(GH.getGame(rec1.id).names.p1, 'Siz');

  const rec2 = { ...rec1, id: GH.makeId() };
  GH.addGame(rec2);
  const all = GH.loadAll();
  assert.strictEqual(all.length, 2);
  assert.strictEqual(all[0].id, rec2.id, 'newest game should be first');

  GH.deleteGame(rec1.id);
  assert.strictEqual(GH.loadAll().length, 1);
  assert.strictEqual(GH.getGame(rec1.id), null, 'deleted game should not be found');

  // cap enforcement: add far more than MAX_GAMES (50) and confirm it's capped
  for (let i = 0; i < 60; i++) GH.addGame({ ...rec1, id: GH.makeId() });
  assert.ok(GH.loadAll().length <= 50, 'history should never exceed the cap');

  // ids should be unique across a large batch
  const ids = new Set(GH.loadAll().map(g => g.id));
  assert.strictEqual(ids.size, GH.loadAll().length, 'ids must be unique');

  GH.clearAll();
  assert.deepStrictEqual(GH.loadAll(), [], 'clearAll should empty the store');

  // simulate storage throwing (e.g. quota exceeded / disabled) — must not crash
  const throwingStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  global.localStorage = throwingStorage;
  assert.deepStrictEqual(GH.loadAll(), [], 'should degrade to empty list, not throw');
  assert.strictEqual(GH.saveAll([{ a: 1 }]), false, 'saveAll should report failure instead of throwing');

  console.log('ALL GAME HISTORY TESTS PASSED ✔');
}

run();
