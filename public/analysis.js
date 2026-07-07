// ============================================================
// ANALYSIS PAGE — a free-play board (either side movable by the
// same person) with a live evaluation bar and best-line display,
// powered by gameLogic.js's minimax search running in a Web
// Worker so the UI never freezes during a deep search.
// ============================================================
(function () {
  const Logic = window.OnitamaLogic;

  let game = null;
  let history = [];         // stack of previous states, for Undo
  let viewer = 1;           // 1 or -1 — which side is shown at the bottom (flip toggle only)
  let selectedCardIdx = null;
  let selectedSquare = null;
  let bestMove = null;      // engine's top suggestion for the CURRENT position
  let logEntries = [];
  let worker = null;

  let pageMode = 'free';    // 'free' | 'replay' — position-editor is modal-only, doesn't need a mode
  let replayStates = [];    // precomputed states for a loaded game, index 0 = initial deal
  let replayIndex = 0;
  let loadedGame = null;    // the saved-game record currently being reviewed, if any

  // position editor's own scratch state, independent from `game` until applied
  let editorBoard = null;
  let editorTool = 'erase';

  let el = {};

  function cacheDom() {
    el = {
      bgShader: document.getElementById('bgShader'),
      statusMsg: document.getElementById('statusMsg'),
      turnDetail: document.getElementById('turnDetail'),
      depthSelect: document.getElementById('depthSelect'),
      undoBtn: document.getElementById('undoBtn'),
      flipBtn: document.getElementById('flipBtn'),
      resetBtn: document.getElementById('resetBtn'),
      topCards: document.getElementById('topCards'),
      bottomCards: document.getElementById('bottomCards'),
      neutralCard: document.getElementById('neutralCard'),
      board: document.getElementById('board'),
      boardWrapper: document.getElementById('boardWrapper'),
      slashCanvas: document.getElementById('slashCanvas'),
      fxLayer: document.getElementById('fxLayer'),
      evalBar: document.getElementById('evalBar'),
      evalBarFill: document.getElementById('evalBarFill'),
      evalReadout: document.getElementById('evalReadout'),
      engineStatus: document.getElementById('engineStatus'),
      bestLine: document.getElementById('bestLine'),
      logBox: document.getElementById('logBox'),

      replayBar: document.getElementById('replayBar'),
      replayFirstBtn: document.getElementById('replayFirstBtn'),
      replayPrevBtn: document.getElementById('replayPrevBtn'),
      replayCounter: document.getElementById('replayCounter'),
      replayNextBtn: document.getElementById('replayNextBtn'),
      replayLastBtn: document.getElementById('replayLastBtn'),
      replayContinueBtn: document.getElementById('replayContinueBtn'),

      savedGamesBtn: document.getElementById('savedGamesBtn'),
      savedGamesOverlay: document.getElementById('savedGamesOverlay'),
      savedGamesList: document.getElementById('savedGamesList'),
      closeSavedGamesBtn: document.getElementById('closeSavedGamesBtn'),
      clearSavedGamesBtn: document.getElementById('clearSavedGamesBtn'),

      setupBtn: document.getElementById('setupBtn'),
      setupOverlay: document.getElementById('setupOverlay'),
      editorBoard: document.getElementById('editorBoard'),
      setupPalette: document.getElementById('setupPalette'),
      setupResetBoardBtn: document.getElementById('setupResetBoardBtn'),
      setupClearBoardBtn: document.getElementById('setupClearBoardBtn'),
      setupTurn: document.getElementById('setupTurn'),
      setupP1Card0: document.getElementById('setupP1Card0'),
      setupP1Card1: document.getElementById('setupP1Card1'),
      setupP2Card0: document.getElementById('setupP2Card0'),
      setupP2Card1: document.getElementById('setupP2Card1'),
      setupNeutralCard: document.getElementById('setupNeutralCard'),
      setupError: document.getElementById('setupError'),
      applySetupBtn: document.getElementById('applySetupBtn'),
      closeSetupBtn: document.getElementById('closeSetupBtn'),
    };
  }

  // ---------------- shared math (same fixed formula as app.js) ----------------
  // Duplicated intentionally rather than shared across pages, so the online
  // game's file set never has to change for this standalone tool to work.
  function miniGridHTML(card, player, isNeutral, viewerNow) {
    const offsets = isNeutral ? card.moves : Logic.effectiveOffsets(card, player);
    const v = viewerNow === undefined ? 1 : viewerNow;
    const rowSign = v === 1 ? -1 : 1;
    const colSign = v === 1 ? 1 : -1;
    const cells = [];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        let cls = 'mini-cell';
        if (row === 2 && col === 2) cls += ' center';
        cells.push({ row, col, cls });
      }
    }
    for (const [dr, dc] of offsets) {
      const r = 2 + rowSign * dr, c = 2 + colSign * dc;
      if (r >= 0 && r < 5 && c >= 0 && c < 5) cells[r * 5 + c].cls += ' dot';
    }
    return `<div class="mini-grid">${cells.map(c => `<div class="${c.cls}"></div>`).join('')}</div>`;
  }

  function getSquareEl([r, c]) {
    return el.board.querySelector(`.sq[data-r="${r}"][data-c="${c}"]`);
  }

  // Names come from whatever the players typed into the lobby name field —
  // never trust them directly into innerHTML.
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function legalDestinationsFor(square, cardIdx) {
    if (cardIdx === null) return [];
    const legal = Logic.getLegalMoves(game);
    return legal.filter(m => m.cardIdx === cardIdx && m.from[0] === square[0] && m.from[1] === square[1]);
  }

  // ---------------- rendering ----------------
  function render() {
    renderCardRow(el.topCards, -viewer);
    renderCardRow(el.bottomCards, viewer);
    renderNeutral();
    renderBoard();
    renderStatus();
    renderLog();
    renderReplayBar();
    el.undoBtn.disabled = pageMode === 'replay';
  }

  function renderCardRow(container, actualPlayer) {
    const cardsArr = game.cards[actualPlayer === 1 ? 1 : '-1'];
    container.innerHTML = '';
    const active = game.turn === actualPlayer && game.winner === 0 && pageMode !== 'replay';
    cardsArr.forEach((card, idx) => {
      const div = document.createElement('div');
      div.className = 'card' + (active ? ' mine' : '') + (active && selectedCardIdx === idx ? ' selected' : '');
      if (!active) div.className += ' disabled';
      div.innerHTML = miniGridHTML(card, actualPlayer, false, viewer) + `<div class="name">${card.name}</div>`;
      if (active) div.addEventListener('click', () => onCardClick(idx));
      container.appendChild(div);
    });
  }

  function renderNeutral() {
    el.neutralCard.innerHTML = `<div class="card neutral">${miniGridHTML(game.neutral, null, true, viewer)}<div class="name">${game.neutral.name}</div></div>`;
  }

  function renderBoard() {
    el.board.innerHTML = '';
    const active = game.winner === 0 && pageMode !== 'replay';
    const legalNow = (active && selectedCardIdx !== null && selectedSquare)
      ? legalDestinationsFor(selectedSquare, selectedCardIdx)
      : [];
    const legalTargets = new Set(legalNow.map(m => m.to.join(',')));

    const rowOrder = viewer === 1 ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
    const colOrder = viewer === 1 ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0];
    const p1TempleRow = 0, p2TempleRow = 4;

    for (const r of rowOrder) {
      for (const c of colOrder) {
        const sq = document.createElement('div');
        const dark = (r + c) % 2 === 0;
        sq.className = 'sq' + (dark ? ' dark' : '');
        sq.dataset.r = r;
        sq.dataset.c = c;

        if (r === p1TempleRow && c === 2) sq.className += (viewer === 1 ? ' temple-mine' : ' temple-theirs');
        if (r === p2TempleRow && c === 2) sq.className += (viewer === 1 ? ' temple-theirs' : ' temple-mine');

        const piece = game.board[r][c];
        if (piece !== 0) {
          const p = document.createElement('div');
          const isP1 = piece > 0;
          const isMaster = Math.abs(piece) === 2;
          p.className = 'piece ' + (isP1 ? 'p1' : 'p2') + (isMaster ? ' master' : ' pawn');
          p.textContent = isMaster ? '★' : '●';
          sq.appendChild(p);
        }

        if (selectedSquare && selectedSquare[0] === r && selectedSquare[1] === c) sq.className += ' selected-origin';
        if (legalTargets.has(`${r},${c}`)) sq.className += ' legal' + (piece !== 0 ? ' has-enemy' : '');
        if (bestMove && selectedCardIdx === null) {
          if (bestMove.from[0] === r && bestMove.from[1] === c) sq.className += ' suggest-from';
          if (bestMove.to[0] === r && bestMove.to[1] === c) sq.className += ' suggest-to';
        }

        const activePlayer = game.turn;
        const isActivePlayersPiece = activePlayer === 1 ? piece > 0 : piece < 0;
        const canSelectOwnPiece = active && selectedCardIdx !== null && isActivePlayersPiece;
        const canMoveHere = legalTargets.has(`${r},${c}`);
        if (canSelectOwnPiece || canMoveHere) {
          sq.className += ' clickable';
          sq.addEventListener('click', () => onSquareClick(r, c));
        }

        el.board.appendChild(sq);
      }
    }
  }

  function renderStatus() {
    if (game.winner !== 0) {
      const label = game.winner === 1 ? '1. Oyuncu' : '2. Oyuncu';
      el.statusMsg.innerHTML = `<span class="turn-dot ${game.winner === 1 ? 'p1' : 'p2'}"></span>Oyun bitti — ${label} kazandı`;
      el.turnDetail.textContent = '"Yeni Pozisyon" ile baştan başlayın ya da "Geri Al" ile son hamleyi geri alın.';
    } else {
      const label = game.turn === 1 ? '1. Oyuncu' : '2. Oyuncu';
      el.statusMsg.innerHTML = `<span class="turn-dot ${game.turn === 1 ? 'p1' : 'p2'}"></span>Sıra: ${label}`;
      el.turnDetail.textContent = selectedCardIdx === null
        ? 'Aktif oyuncunun kartlarından birini seçin.'
        : (selectedSquare === null ? 'Şimdi hareket ettirilecek taşı seçin.' : 'Hedef kareyi seçin.');
    }
  }

  function renderLog() {
    el.logBox.innerHTML = logEntries.slice(-30).map(l => `<div>${escapeHtml(l)}</div>`).join('');
    el.logBox.scrollTop = el.logBox.scrollHeight;
  }

  function renderReplayBar() {
    if (pageMode !== 'replay') {
      el.replayBar.style.display = 'none';
      el.turnDetail.style.display = '';
      return;
    }
    el.turnDetail.style.display = 'none';
    el.replayBar.style.display = '';
    const total = replayStates.length - 1; // number of moves in the loaded game
    el.replayCounter.textContent = `Hamle ${replayIndex} / ${total}`;
    el.replayFirstBtn.disabled = replayIndex === 0;
    el.replayPrevBtn.disabled = replayIndex === 0;
    el.replayNextBtn.disabled = replayIndex === total;
    el.replayLastBtn.disabled = replayIndex === total;
  }

  // ---------------- interaction ----------------
  function onCardClick(idx) {
    if (game.winner !== 0 || pageMode === 'replay') return;
    selectedCardIdx = (selectedCardIdx === idx) ? null : idx;
    selectedSquare = null;
    render();
  }

  function onSquareClick(r, c) {
    if (game.winner !== 0 || pageMode === 'replay') return;
    const piece = game.board[r][c];

    if (selectedCardIdx !== null && selectedSquare) {
      const legal = legalDestinationsFor(selectedSquare, selectedCardIdx);
      const found = legal.find(m => m.to[0] === r && m.to[1] === c);
      if (found) { makeMove(found); return; }
    }

    const activePlayer = game.turn;
    const isActivePlayersPiece = activePlayer === 1 ? piece > 0 : piece < 0;
    if (selectedCardIdx !== null && isActivePlayersPiece) {
      selectedSquare = [r, c];
      render();
    }
  }

  function makeMove(move) {
    history.push(Logic.cloneState(game));
    const mover = game.turn;
    const cardName = game.cards[mover === 1 ? 1 : '-1'][move.cardIdx].name;
    selectedCardIdx = null;
    selectedSquare = null;
    bestMove = null;

    const sqEl = getSquareEl(move.to);
    const pieceEl = sqEl ? sqEl.querySelector('.piece') : null;
    const snap = window.Effects.snapshotPiece(pieceEl);

    const { state: ns, captured } = Logic.applyMove(game, move);
    game = ns;
    logEntries.push(`${mover === 1 ? '1. Oyuncu' : '2. Oyuncu'}: '${cardName}' kartıyla (${move.from}) → (${move.to})`);
    render();
    if (captured) window.Effects.playCapture(snap);
    requestAnalysis();
  }

  function undo() {
    if (!history.length || pageMode === 'replay') return;
    game = history.pop();
    selectedCardIdx = null;
    selectedSquare = null;
    bestMove = null;
    logEntries.push('↩️ Hamle geri alındı.');
    render();
    requestAnalysis();
  }

  function resetPosition() {
    game = Logic.newGameState();
    history = [];
    pageMode = 'free';
    loadedGame = null;
    selectedCardIdx = null;
    selectedSquare = null;
    bestMove = null;
    logEntries = ['Yeni pozisyon.'];
    render();
    requestAnalysis();
  }

  function flipBoard() {
    viewer = -viewer;
    el.evalBar.classList.toggle('flipped', viewer === -1);
    render();
  }

  // ---------------- saved games (find & load a played match) ----------------
  function openSavedGames() {
    renderSavedGamesList();
    el.savedGamesOverlay.classList.add('show');
  }
  function closeSavedGames() {
    el.savedGamesOverlay.classList.remove('show');
  }

  function formatPlayedAt(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('tr-TR') + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  }

  function summarizeGame(record) {
    const modeLabel = record.mode === 'online' ? 'Çevrimiçi' : 'Yapay Zekâya Karşı';
    const winnerName = record.winner === 1 ? record.names.p1 : record.names.p2;
    const reasonLabel = record.reason === 'timeout' ? ' (süre doldu)' : '';
    return `${formatPlayedAt(record.playedAt)} · ${modeLabel} · ${record.moves.length} hamle · Kazanan: ${escapeHtml(winnerName)}${reasonLabel}`;
  }

  function renderSavedGamesList() {
    const games = window.GameHistory ? window.GameHistory.loadAll() : [];
    if (!games.length) {
      el.savedGamesList.innerHTML = '<div class="saved-games-empty">Henüz kaydedilmiş bir oyun yok. Bir maç bitirdiğinde "Maçı İncele" ile buraya kaydedilir.</div>';
      return;
    }
    el.savedGamesList.innerHTML = '';
    games.forEach((record) => {
      const row = document.createElement('div');
      row.className = 'saved-game-row';
      row.innerHTML = `
        <div class="saved-game-info">
          <div class="saved-game-title">${escapeHtml(record.names.p1)} vs ${escapeHtml(record.names.p2)}</div>
          <div class="saved-game-meta">${summarizeGame(record)}</div>
        </div>
        <div class="saved-game-actions">
          <button class="primary small" data-action="load">Yükle</button>
          <button class="ghost small" data-action="delete">Sil</button>
        </div>
      `;
      row.querySelector('[data-action="load"]').addEventListener('click', () => loadReplay(record));
      row.querySelector('[data-action="delete"]').addEventListener('click', () => {
        window.GameHistory.deleteGame(record.id);
        renderSavedGamesList();
      });
      el.savedGamesList.appendChild(row);
    });
  }

  // ---------------- replay (step through a loaded game) ----------------
  function loadReplay(record) {
    let initial;
    try {
      initial = Logic.buildCustomState({
        board: Logic.initialBoard(),
        turn: 1,
        p1Cards: record.deal.p1,
        p2Cards: record.deal.p2,
        neutralCard: record.deal.neutral,
      });
    } catch (e) {
      alert('Bu kayıtlı oyun okunamadı (bozuk veri).');
      return;
    }
    const states = [initial];
    let cur = initial;
    for (const mv of record.moves) {
      cur = Logic.applyMove(cur, mv).state;
      states.push(cur);
    }
    loadedGame = record;
    replayStates = states;
    replayIndex = 0;
    pageMode = 'replay';
    game = states[0];
    history = [];
    selectedCardIdx = null; selectedSquare = null; bestMove = null;
    logEntries = [`Kayıtlı oyun yüklendi: ${record.names.p1} vs ${record.names.p2}`];
    closeSavedGames();
    render();
    requestAnalysis();
  }

  function replayGoTo(idx) {
    if (pageMode !== 'replay') return;
    replayIndex = Math.max(0, Math.min(replayStates.length - 1, idx));
    game = replayStates[replayIndex];
    selectedCardIdx = null; selectedSquare = null; bestMove = null;
    render();
    requestAnalysis();
  }

  function replayContinueFree() {
    pageMode = 'free';
    history = [];
    logEntries.push('▶️ Buradan serbest oynamaya devam ediliyor.');
    render();
  }

  // ---------------- position editor (customize any board/cards/turn) ----------------
  function toolToPieceValue(tool) {
    switch (tool) {
      case 'p1-pawn': return 1;
      case 'p1-master': return 2;
      case 'p2-pawn': return -1;
      case 'p2-master': return -2;
      default: return 0;
    }
  }

  function resetEditorToStandard() {
    editorBoard = Logic.initialBoard();
    renderEditorBoard();
  }

  function clearEditorBoard() {
    editorBoard = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    renderEditorBoard();
  }

  function updatePaletteActiveState() {
    el.setupPalette.querySelectorAll('.palette-tool').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === editorTool);
    });
  }

  // Editor board is always shown in a fixed (unrotated) orientation — it's a
  // setup tool, not a "whose turn" perspective, so it doesn't need to flip.
  function renderEditorBoard() {
    el.editorBoard.innerHTML = '';
    for (let r = 4; r >= 0; r--) {
      for (let c = 0; c < 5; c++) {
        const sq = document.createElement('div');
        const dark = (r + c) % 2 === 0;
        sq.className = 'sq clickable' + (dark ? ' dark' : '');
        if (r === 0 && c === 2) sq.className += ' temple-mine';
        if (r === 4 && c === 2) sq.className += ' temple-theirs';

        const piece = editorBoard[r][c];
        if (piece !== 0) {
          const p = document.createElement('div');
          const isP1 = piece > 0;
          const isMaster = Math.abs(piece) === 2;
          p.className = 'piece ' + (isP1 ? 'p1' : 'p2') + (isMaster ? ' master' : ' pawn');
          p.textContent = isMaster ? '★' : '●';
          sq.appendChild(p);
        }

        sq.addEventListener('click', () => {
          editorBoard[r][c] = toolToPieceValue(editorTool);
          renderEditorBoard();
        });
        el.editorBoard.appendChild(sq);
      }
    }
  }

  function populateCardSelects() {
    const names = Object.keys(Logic.CARDS_DB).sort();
    const selects = [el.setupP1Card0, el.setupP1Card1, el.setupP2Card0, el.setupP2Card1, el.setupNeutralCard];
    const optionsHtml = names.map(n => `<option value="${n}">${n}</option>`).join('');
    selects.forEach((sel) => { sel.innerHTML = optionsHtml; });
    // sensible non-colliding defaults so "Analiz Et" works immediately
    el.setupP1Card0.value = names[0];
    el.setupP1Card1.value = names[1];
    el.setupP2Card0.value = names[2];
    el.setupP2Card1.value = names[3];
    el.setupNeutralCard.value = names[4];
  }

  function openSetup() {
    editorBoard = editorBoard || Logic.initialBoard();
    editorTool = 'erase';
    updatePaletteActiveState();
    populateCardSelects();
    renderEditorBoard();
    el.setupError.textContent = '';
    el.setupOverlay.classList.add('show');
  }
  function closeSetup() {
    el.setupOverlay.classList.remove('show');
  }

  function validateAndApplySetup() {
    const p1 = [el.setupP1Card0.value, el.setupP1Card1.value];
    const p2 = [el.setupP2Card0.value, el.setupP2Card1.value];
    const neutral = el.setupNeutralCard.value;
    const all = [...p1, ...p2, neutral];

    if (new Set(all).size !== 5) {
      el.setupError.textContent = 'Her kart yalnızca bir kez kullanılabilir — aynı kart birden fazla yerde seçili.';
      return;
    }
    let masterP1 = 0, masterP2 = 0;
    for (const row of editorBoard) for (const v of row) { if (v === 2) masterP1++; if (v === -2) masterP2++; }
    if (masterP1 > 1 || masterP2 > 1) {
      el.setupError.textContent = 'Her oyuncunun en fazla bir sensei (★) olabilir.';
      return;
    }

    let newState;
    try {
      newState = Logic.buildCustomState({
        board: editorBoard,
        turn: parseInt(el.setupTurn.value, 10),
        p1Cards: p1,
        p2Cards: p2,
        neutralCard: neutral,
      });
    } catch (e) {
      el.setupError.textContent = 'Pozisyon oluşturulamadı: ' + e.message;
      return;
    }

    el.setupError.textContent = '';
    game = newState;
    pageMode = 'free';
    loadedGame = null;
    history = [];
    selectedCardIdx = null; selectedSquare = null; bestMove = null;
    logEntries = ['Özel pozisyon kuruldu.'];
    closeSetup();
    render();
    requestAnalysis();
  }

  // ---------------- engine ----------------
  function scoreToPercent(score) {
    if (score >= 9999) return 100;
    if (score <= -9999) return 0;
    const clamped = Math.max(-600, Math.min(600, score));
    return (1 / (1 + Math.exp(-clamped / 30))) * 100;
  }

  function describeScore(score, pv) {
    if (Math.abs(score) >= 9999) {
      let s = game, plies = 0, winner = score > 0 ? 1 : -1;
      for (const mv of pv) {
        s = Logic.applyMove(s, mv).state;
        plies++;
        if (s.winner !== 0) { winner = s.winner; break; }
      }
      const movesToMate = Math.max(1, Math.ceil(plies / 2));
      return (winner === 1 ? '+M' : '-M') + movesToMate;
    }
    const normalized = score / 10;
    return (normalized > 0 ? '+' : '') + normalized.toFixed(1);
  }

  function describePV(pv) {
    let s = game;
    const parts = [];
    for (const mv of pv) {
      const cardName = s.cards[s.turn === 1 ? 1 : '-1'][mv.cardIdx].name;
      parts.push(`${cardName} (${mv.from})→(${mv.to})`);
      const applied = Logic.applyMove(s, mv);
      s = applied.state;
      if (s.winner !== 0) break;
    }
    return parts.join(' · ');
  }

  function spawnWorker() {
    if (worker) worker.terminate();
    worker = new Worker('engine-worker.js');
    worker.onmessage = handleWorkerResult;
    worker.onerror = () => {
      el.engineStatus.textContent = 'Motor hatası — tekrar deneyin.';
      el.engineStatus.className = 'engine-status';
    };
  }

  function requestAnalysis() {
    if (game.winner !== 0) {
      const finalScore = game.winner === 1 ? 10000 : -10000;
      applyEvalDisplay(finalScore, []);
      el.engineStatus.textContent = 'Oyun bitti.';
      el.engineStatus.className = 'engine-status';
      bestMove = null;
      return;
    }
    spawnWorker();
    el.engineStatus.textContent = 'Analiz ediliyor…';
    el.engineStatus.className = 'engine-status thinking';
    const depth = parseInt(el.depthSelect.value, 10);
    worker.postMessage({ state: game, depth });
  }

  function handleWorkerResult(e) {
    const msg = e.data;
    if (!msg || !msg.ok) {
      el.engineStatus.textContent = 'Motor hatası — tekrar deneyin.';
      el.engineStatus.className = 'engine-status';
      return;
    }
    el.engineStatus.textContent = 'Hazır.';
    el.engineStatus.className = 'engine-status';
    bestMove = msg.pv && msg.pv[0] ? msg.pv[0] : null;
    applyEvalDisplay(msg.score, msg.pv || []);
    renderBoard(); // refresh just the board so the suggestion highlight appears
  }

  function applyEvalDisplay(score, pv) {
    el.evalBarFill.style.height = scoreToPercent(score) + '%';
    el.evalReadout.textContent = describeScore(score, pv);
    el.bestLine.textContent = pv.length ? ('En iyi devam: ' + describePV(pv)) : '';
  }

  // ---------------- wiring ----------------
  function wireEvents() {
    el.depthSelect.addEventListener('change', requestAnalysis);
    el.undoBtn.addEventListener('click', undo);
    el.flipBtn.addEventListener('click', flipBoard);
    el.resetBtn.addEventListener('click', resetPosition);

    el.savedGamesBtn.addEventListener('click', openSavedGames);
    el.closeSavedGamesBtn.addEventListener('click', closeSavedGames);
    el.savedGamesOverlay.addEventListener('click', (e) => { if (e.target === el.savedGamesOverlay) closeSavedGames(); });
    el.clearSavedGamesBtn.addEventListener('click', () => {
      if (!confirm('Tüm kayıtlı oyunlar silinsin mi? Bu işlem geri alınamaz.')) return;
      window.GameHistory.clearAll();
      renderSavedGamesList();
    });

    el.setupBtn.addEventListener('click', openSetup);
    el.closeSetupBtn.addEventListener('click', closeSetup);
    el.setupOverlay.addEventListener('click', (e) => { if (e.target === el.setupOverlay) closeSetup(); });
    el.setupResetBoardBtn.addEventListener('click', resetEditorToStandard);
    el.setupClearBoardBtn.addEventListener('click', clearEditorBoard);
    el.applySetupBtn.addEventListener('click', validateAndApplySetup);
    el.setupPalette.querySelectorAll('.palette-tool').forEach((btn) => {
      btn.addEventListener('click', () => { editorTool = btn.dataset.tool; updatePaletteActiveState(); });
    });

    el.replayFirstBtn.addEventListener('click', () => replayGoTo(0));
    el.replayPrevBtn.addEventListener('click', () => replayGoTo(replayIndex - 1));
    el.replayNextBtn.addEventListener('click', () => replayGoTo(replayIndex + 1));
    el.replayLastBtn.addEventListener('click', () => replayGoTo(replayStates.length - 1));
    el.replayContinueBtn.addEventListener('click', replayContinueFree);
  }

  function init() {
    cacheDom();
    window.Shaders.initBackground(el.bgShader);
    window.Effects.init({ boardEl: el.board, fxLayerEl: el.fxLayer, slashCanvasEl: el.slashCanvas });
    wireEvents();

    // If we were opened via "Maçı İncele" (analysis.html?game=<id>), load
    // that match straight into the replay viewer instead of a fresh board.
    const params = new URLSearchParams(location.search);
    const gameId = params.get('game');
    const record = gameId && window.GameHistory ? window.GameHistory.getGame(gameId) : null;
    if (record) loadReplay(record);
    else resetPosition();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
