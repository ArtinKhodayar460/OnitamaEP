// ============================================================
// APP — screens, rendering, and interaction. Wires together
// gameLogic.js (rules), network.js (multiplayer), shaders.js +
// effects.js (katana-slash capture effect).
// ============================================================
(function () {
  const Logic = window.OnitamaLogic;

  // ---------------- state ----------------
  let mode = 'menu';         // 'menu' | 'ai' | 'online'
  let currentScreen = 'menu';
  let game = null;           // {board, turn, cards, neutral, winner}
  let myPlayer = 1;          // 1 or -1 — which side is "me" (always 1 in AI mode)
  let selectedCardIdx = null;
  let selectedSquare = null;
  let suggestion = null;     // {cardIdx, from, to} — hint only, not applied
  let logEntries = [];
  let roomCode = null;
  let myName = 'Oyuncu';
  let names = { 1: null, '-1': null };
  let waitingForServer = false;
  let turnDeadline = null; // epoch ms — only meaningful in online mode
  let playedMoves = [];     // full move list of the CURRENT game, for review/recording
  let initialDeal = null;   // {p1:[names], p2:[names], neutral:name} the current game started with
  let savedThisGame = false; // guards against double-saving the same completed game
  let lastSavedGameId = null;

  // ---------------- dom refs ----------------
  let el = {};

  function cacheDom() {
    el = {
      bgShader: document.getElementById('bgShader'),
      screens: {
        menu: document.getElementById('screen-menu'),
        lobby: document.getElementById('screen-lobby'),
        waiting: document.getElementById('screen-waiting'),
        game: document.getElementById('screen-game'),
      },
      btnPlayOnline: document.getElementById('btnPlayOnline'),
      btnPlayAI: document.getElementById('btnPlayAI'),
      btnShowCards: document.getElementById('btnShowCards'),

      nameInput: document.getElementById('nameInput'),
      btnCreateRoom: document.getElementById('btnCreateRoom'),
      joinCodeInput: document.getElementById('joinCodeInput'),
      btnJoinRoom: document.getElementById('btnJoinRoom'),
      lobbyError: document.getElementById('lobbyError'),
      btnBackFromLobby: document.getElementById('btnBackFromLobby'),

      roomCodeDisplay: document.getElementById('roomCodeDisplay'),
      btnCopyCode: document.getElementById('btnCopyCode'),
      btnCancelWaiting: document.getElementById('btnCancelWaiting'),

      statusMsg: document.getElementById('statusMsg'),
      turnDetail: document.getElementById('turnDetail'),
      turnTimer: document.getElementById('turnTimer'),
      connBadge: document.getElementById('connBadge'),
      difficulty: document.getElementById('difficulty'),
      suggestBtn: document.getElementById('suggestBtn'),
      soundBtn: document.getElementById('soundBtn'),
      allCardsBtn: document.getElementById('allCardsBtn'),
      menuBtn: document.getElementById('menuBtn'),

      oppCards: document.getElementById('oppCards'),
      myCards: document.getElementById('myCards'),
      neutralCard: document.getElementById('neutralCard'),
      board: document.getElementById('board'),
      boardWrapper: document.getElementById('boardWrapper'),
      slashCanvas: document.getElementById('slashCanvas'),
      fxLayer: document.getElementById('fxLayer'),
      p1NameLabel: document.getElementById('p1NameLabel'),
      p2NameLabel: document.getElementById('p2NameLabel'),
      logBox: document.getElementById('logBox'),
      suggestBox: document.getElementById('suggestBox'),
      suggestText: document.getElementById('suggestText'),

      overlay: document.getElementById('overlay'),
      overlayTitle: document.getElementById('overlayTitle'),
      overlayText: document.getElementById('overlayText'),
      rematchBtn: document.getElementById('rematchBtn'),
      reviewBtn: document.getElementById('reviewBtn'),
      overlayMenuBtn: document.getElementById('overlayMenuBtn'),

      opponentLeftOverlay: document.getElementById('opponentLeftOverlay'),
      opponentLeftMenuBtn: document.getElementById('opponentLeftMenuBtn'),

      cardsOverlay: document.getElementById('cardsOverlay'),
      cardsGrid: document.getElementById('cardsGrid'),
      closeCardsBtn: document.getElementById('closeCardsBtn'),
    };
  }

  // ---------------- screen management ----------------
  function showScreen(name) {
    currentScreen = name;
    Object.entries(el.screens).forEach(([k, node]) => node.classList.toggle('hidden', k !== name));
  }

  // ---------------- helpers ----------------
  function isMyTurnNow() {
    return !!game && game.turn === myPlayer && game.winner === 0 && !(mode === 'online' && waitingForServer);
  }

  function getSquareEl([r, c]) {
    return el.board.querySelector(`.sq[data-r="${r}"][data-c="${c}"]`);
  }

  function miniGridHTML(card, player, isNeutral, viewer) {
    const offsets = isNeutral ? card.moves : Logic.effectiveOffsets(card, player);
    // The real board is rotated 180° for player -1 (their own pieces sit at
    // the bottom of THEIR screen too). The card icon has to mirror that same
    // rotation, independently of whether the card's moves themselves were
    // already flipped above — otherwise the icon shows the right pattern for
    // the wrong screen orientation, which is exactly the "backwards" bug.
    const v = viewer === undefined ? 1 : viewer;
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

  function legalDestinationsFor(square, cardIdx) {
    if (game.turn !== myPlayer || cardIdx === null) return [];
    const legal = Logic.getLegalMoves(game);
    return legal.filter(m => m.cardIdx === cardIdx && m.from[0] === square[0] && m.from[1] === square[1]);
  }

  // ---------------- rendering ----------------
  function render() {
    if (!game) return;
    renderCardRow(el.oppCards, -myPlayer, false);
    renderCardRow(el.myCards, myPlayer, true);
    renderNeutral();
    renderBoard();
    renderStatus();
    renderLog();
    renderSuggestBox();
    updateConnBadge();
    updatePlayerLabels();
    updateModeControls();
    el.suggestBtn.disabled = !isMyTurnNow();
  }

  function renderCardRow(container, actualPlayer, isMine) {
    const cardsArr = game.cards[actualPlayer === 1 ? 1 : '-1'];
    container.innerHTML = '';
    const myTurnNow = isMyTurnNow();
    cardsArr.forEach((card, idx) => {
      const div = document.createElement('div');
      const isSuggested = isMine && suggestion && suggestion.cardIdx === idx;
      div.className = 'card' +
        (isMine ? ' mine' : '') +
        (isMine && selectedCardIdx === idx ? ' selected' : '') +
        (isSuggested ? ' suggested' : '');
      if (isMine && !myTurnNow) div.className += ' disabled';
      div.innerHTML = miniGridHTML(card, actualPlayer, false, myPlayer) + `<div class="name">${card.name}</div>`;
      if (isMine) div.addEventListener('click', () => onCardClick(idx));
      container.appendChild(div);
    });
  }

  function renderNeutral() {
    el.neutralCard.innerHTML = `<div class="card neutral">${miniGridHTML(game.neutral, null, true, myPlayer)}<div class="name">${game.neutral.name}</div></div>`;
  }

  function renderBoard() {
    el.board.innerHTML = '';
    const myTurnNow = isMyTurnNow();
    const legalNow = (myTurnNow && selectedCardIdx !== null && selectedSquare)
      ? legalDestinationsFor(selectedSquare, selectedCardIdx)
      : [];
    const legalTargets = new Set(legalNow.map(m => m.to.join(',')));

    const rowOrder = myPlayer === 1 ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
    const colOrder = myPlayer === 1 ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0];
    const myTempleRow = myPlayer === 1 ? 0 : 4;
    const theirTempleRow = myPlayer === 1 ? 4 : 0;

    for (const r of rowOrder) {
      for (const c of colOrder) {
        const sq = document.createElement('div');
        const dark = (r + c) % 2 === 0;
        sq.className = 'sq' + (dark ? ' dark' : '');
        sq.dataset.r = r;
        sq.dataset.c = c;

        if (r === myTempleRow && c === 2) sq.className += ' temple-mine';
        if (r === theirTempleRow && c === 2) sq.className += ' temple-theirs';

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
        if (suggestion) {
          if (suggestion.from[0] === r && suggestion.from[1] === c) sq.className += ' suggest-from';
          if (suggestion.to[0] === r && suggestion.to[1] === c) sq.className += ' suggest-to';
        }

        const isMine = myPlayer === 1 ? piece > 0 : piece < 0;
        const canSelectOwnPiece = myTurnNow && selectedCardIdx !== null && isMine;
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
      const iWon = game.winner === myPlayer;
      el.statusMsg.innerHTML = iWon
        ? '<span class="turn-dot p1"></span>Oyun bitti — kazandınız'
        : `<span class="turn-dot p2"></span>Oyun bitti — ${mode === 'ai' ? 'yapay zekâ kazandı' : 'rakip kazandı'}`;
      el.turnDetail.textContent = 'Tekrar oynamak için "Yeniden Oyna" düğmesine basın.';
    } else if (game.turn === myPlayer) {
      el.statusMsg.innerHTML = '<span class="turn-dot p1"></span>Sıra sizde';
      if (mode === 'online' && waitingForServer) {
        el.turnDetail.textContent = 'Hamle gönderiliyor…';
      } else {
        el.turnDetail.textContent = selectedCardIdx === null
          ? 'Önce alt sıradan bir kart seçin.'
          : (selectedSquare === null ? 'Şimdi hareket ettirmek istediğiniz taşı seçin.' : 'Hedef kareyi seçin.');
      }
    } else {
      el.statusMsg.innerHTML = `<span class="turn-dot p2"></span>${mode === 'ai' ? 'Yapay zekâ düşünüyor…' : 'Rakip oynuyor…'}`;
      el.turnDetail.textContent = 'Lütfen bekleyin.';
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderLog() {
    el.logBox.innerHTML = logEntries.slice(-30).map(l => `<div>${escapeHtml(l)}</div>`).join('');
    el.logBox.scrollTop = el.logBox.scrollHeight;
  }

  function renderSuggestBox() {
    if (suggestion && isMyTurnNow()) {
      const cardName = game.cards[myPlayer === 1 ? 1 : '-1'][suggestion.cardIdx].name;
      el.suggestText.textContent = `💡 Öneri: '${cardName}' kartıyla (${suggestion.from}) → (${suggestion.to})`;
      el.suggestBox.style.display = 'block';
    } else {
      el.suggestBox.style.display = 'none';
    }
  }

  function updateConnBadge() {
    if (mode !== 'online') { el.connBadge.textContent = ''; el.connBadge.className = 'conn-badge'; return; }
    if (window.Network.isConnected()) {
      el.connBadge.textContent = `● Çevrimiçi — Oda: ${roomCode}`;
      el.connBadge.className = 'conn-badge online';
    } else {
      el.connBadge.textContent = '● Bağlantı kesildi';
      el.connBadge.className = 'conn-badge offline';
    }
  }

  // Runs on its own interval (not tied to render()) so the countdown ticks
  // smoothly between moves instead of only updating when something else
  // triggers a re-render.
  function tickTurnTimer() {
    if (mode !== 'online' || !game || game.winner !== 0 || !turnDeadline) {
      el.turnTimer.style.display = 'none';
      return;
    }
    const remainingMs = turnDeadline - Date.now();
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
    el.turnTimer.style.display = '';
    el.turnTimer.textContent = `⏱ 0:${String(remainingSec).padStart(2, '0')}`;
    el.turnTimer.classList.toggle('low', remainingSec <= 10);
  }

  function updatePlayerLabels() {
    let p1Name, p2Name;
    if (mode === 'ai') { p1Name = 'Siz'; p2Name = 'Yapay Zekâ'; }
    else { p1Name = names[1] || 'Oyuncu 1'; p2Name = names['-1'] || 'Oyuncu 2'; }
    el.p1NameLabel.textContent = p1Name + (myPlayer === 1 ? ' (siz)' : '');
    el.p2NameLabel.textContent = p2Name + (myPlayer === -1 ? ' (siz)' : '');
  }

  // "Hamle Öner" and the difficulty selector only make sense in offline
  // AI mode — in online mode they'd either be a solving aid the other
  // player can't see coming, or a control with nothing left to control.
  function updateModeControls() {
    const showAiControls = mode === 'ai';
    el.suggestBtn.style.display = showAiControls ? '' : 'none';
    el.difficulty.style.display = showAiControls ? '' : 'none';
  }

  // ---------------- interaction ----------------
  function onCardClick(idx) {
    if (!isMyTurnNow()) return;
    selectedCardIdx = (selectedCardIdx === idx) ? null : idx;
    selectedSquare = null;
    suggestion = null;
    render();
  }

  function onSquareClick(r, c) {
    if (!isMyTurnNow()) return;
    const piece = game.board[r][c];

    if (selectedCardIdx !== null && selectedSquare) {
      const legal = legalDestinationsFor(selectedSquare, selectedCardIdx);
      const found = legal.find(m => m.to[0] === r && m.to[1] === c);
      if (found) { makeMove(found); return; }
    }

    const isMine = myPlayer === 1 ? piece > 0 : piece < 0;
    if (selectedCardIdx !== null && isMine) {
      selectedSquare = [r, c];
      suggestion = null;
      render();
    }
  }

  function makeMove(move) {
    const cardName = game.cards[myPlayer === 1 ? 1 : '-1'][move.cardIdx].name;
    selectedCardIdx = null;
    selectedSquare = null;
    suggestion = null;

    if (mode === 'online') {
      waitingForServer = true;
      window.Network.send({ type: 'move', move });
      render();
      return;
    }

    applyLocalMove(move, 'Siz', cardName);
    if (game.winner !== 0) { showOverlay(); return; }
    setTimeout(aiTurn, 450);
  }

  // Used for both the human's move in AI mode and the AI's own move.
  function applyLocalMove(move, actorLabel, cardName) {
    const sqEl = getSquareEl(move.to);
    const pieceEl = sqEl ? sqEl.querySelector('.piece') : null;
    const snap = window.Effects.snapshotPiece(pieceEl);

    const { state: ns, captured } = Logic.applyMove(game, move);
    game = ns;
    playedMoves.push(move);
    logEntries.push(`${actorLabel}: '${cardName}' kartıyla (${move.from}) → (${move.to})`);
    render();

    if (captured) window.Effects.playCapture(snap);
  }

  function aiTurn() {
    if (game.winner !== 0) return;
    render(); // shows "düşünüyor" status
    setTimeout(() => {
      const depth = parseInt(el.difficulty.value, 10);
      const move = Logic.aiChooseMove(game, depth);
      if (!move) { logEntries.push('Yapay zekâ hamle bulamadı.'); render(); return; }
      const cardName = game.cards['-1'][move.cardIdx].name;
      applyLocalMove(move, 'Yapay Zekâ', cardName);
      if (game.winner !== 0) showOverlay();
    }, 60);
  }

  function suggestMove() {
    if (!isMyTurnNow()) return;
    el.suggestBtn.disabled = true;
    el.suggestBtn.textContent = 'Düşünülüyor…';
    setTimeout(() => {
      const depth = parseInt(el.difficulty.value, 10);
      const move = Logic.aiChooseMove(game, depth);
      el.suggestBtn.textContent = 'Hamle Öner';
      el.suggestBtn.disabled = !isMyTurnNow();
      if (!move) return;
      suggestion = move;
      selectedCardIdx = null;
      selectedSquare = null;
      render();
    }, 30);
  }

  // ---------------- game recording (for the "review match" feature) ----------------
  function captureInitialDeal() {
    initialDeal = {
      p1: game.cards[1].map(c => c.name),
      p2: game.cards['-1'].map(c => c.name),
      neutral: game.neutral.name,
    };
    playedMoves = [];
    savedThisGame = false;
  }

  function saveCompletedGame(reason) {
    if (savedThisGame || !initialDeal || !window.GameHistory) return;
    const record = {
      id: window.GameHistory.makeId(),
      playedAt: Date.now(),
      mode,
      names: {
        p1: names[1] || (mode === 'ai' ? 'Siz' : 'Oyuncu 1'),
        p2: names['-1'] || (mode === 'ai' ? 'Yapay Zekâ' : 'Oyuncu 2'),
      },
      deal: initialDeal,
      moves: playedMoves.slice(),
      winner: game.winner,
      reason: reason || 'normal',
    };
    lastSavedGameId = window.GameHistory.addGame(record);
    savedThisGame = true;
  }

  // ---------------- overlays ----------------
  function showOverlay(reason) {
    saveCompletedGame(reason);
    const iWon = game.winner === myPlayer;
    if (reason === 'timeout') {
      el.overlayTitle.textContent = iWon ? '⏰ Rakibin süresi doldu!' : '⏰ Süreniz doldu!';
      el.overlayText.textContent = iWon
        ? 'Rakibiniz zamanında hamle yapmadı, siz kazandınız.'
        : 'Zamanında hamle yapmadığınız için kaybettiniz.';
    } else {
      el.overlayTitle.textContent = iWon ? '🎉 Kazandınız!' : (mode === 'ai' ? '😔 Yapay zekâ kazandı' : '😔 Kaybettiniz');
      el.overlayText.textContent = iWon
        ? 'Şahınız hedefe ulaştı ya da rakip şahı yakaladınız.'
        : 'Bir dahaki sefere daha dikkatli oynayın.';
    }
    el.reviewBtn.style.display = lastSavedGameId ? '' : 'none';
    el.overlay.classList.add('show');
  }

  function showConnIssueOverlay(title, text) {
    el.opponentLeftOverlay.querySelector('h2').textContent = title;
    el.opponentLeftOverlay.querySelector('p').textContent = text;
    el.opponentLeftOverlay.classList.add('show');
  }

  function openCardsOverlay() {
    const names = Object.keys(Logic.CARDS_DB).sort();
    el.cardsGrid.innerHTML = names.map(name => {
      const card = { name, moves: Logic.CARDS_DB[name] };
      return `<div class="card">${miniGridHTML(card, null, true, 1)}<div class="name">${name}</div></div>`;
    }).join('');
    el.cardsOverlay.classList.add('show');
  }
  function closeCardsOverlay() { el.cardsOverlay.classList.remove('show'); }

  // ---------------- mode starters ----------------
  function startAIGame() {
    mode = 'ai';
    myPlayer = 1;
    game = Logic.newGameState();
    selectedCardIdx = null; selectedSquare = null; suggestion = null; waitingForServer = false;
    turnDeadline = null;
    logEntries = ['Yeni oyun. Kartlar dağıtıldı.'];
    names = { 1: 'Siz', '-1': 'Yapay Zekâ' };
    captureInitialDeal();
    showScreen('game');
    render();
  }

  async function ensureConnected() {
    if (window.Network.isConnected()) return true;
    try {
      await window.Network.connect();
      return true;
    } catch (e) {
      el.lobbyError.textContent = 'Sunucuya bağlanılamadı. Sayfayı yenileyip tekrar deneyin.';
      return false;
    }
  }

  function goToMenu() {
    el.overlay.classList.remove('show');
    el.opponentLeftOverlay.classList.remove('show');
    if (mode === 'online' && window.Network.isConnected()) {
      window.Network.send({ type: 'leave' });
    }
    mode = 'menu';
    game = null;
    roomCode = null;
    turnDeadline = null;
    names = { 1: null, '-1': null };
    showScreen('menu');
  }

  // ---------------- network wiring ----------------
  function wireNetwork() {
    const Network = window.Network;

    Network.on('room_created', (msg) => {
      mode = 'online';
      myPlayer = msg.you;
      roomCode = msg.code;
      el.roomCodeDisplay.textContent = roomCode;
      showScreen('waiting');
    });

    Network.on('joined', (msg) => {
      mode = 'online';
      myPlayer = msg.you;
      roomCode = msg.code;
    });

    Network.on('game_start', (msg) => {
      mode = 'online';
      myPlayer = msg.you;
      game = msg.state;
      names = msg.names || names;
      turnDeadline = msg.turnDeadline || null;
      selectedCardIdx = null; selectedSquare = null; suggestion = null; waitingForServer = false;
      logEntries = ['Oyun başladı. Kartlar dağıtıldı.'];
      captureInitialDeal();
      el.overlay.classList.remove('show');
      showScreen('game');
      render();
    });

    Network.on('state_update', (msg) => {
      waitingForServer = false;
      const move = msg.lastMove;
      let snap = null;
      if (move) {
        const sqEl = getSquareEl(move.to);
        const pieceEl = sqEl ? sqEl.querySelector('.piece') : null;
        snap = window.Effects.snapshotPiece(pieceEl);
        const moverLabel = msg.mover === myPlayer ? 'Siz' : (names[msg.mover === 1 ? 1 : '-1'] || 'Rakip');
        const cardName = game.cards[msg.mover === 1 ? 1 : '-1'][move.cardIdx].name;
        logEntries.push(`${moverLabel}: '${cardName}' kartıyla (${move.from}) → (${move.to})`);
        playedMoves.push(move);
      } else if (msg.reason === 'timeout') {
        logEntries.push('⏰ Süre doldu.');
      }
      game = msg.state;
      turnDeadline = msg.turnDeadline || null;
      render();
      if (msg.captured) window.Effects.playCapture(snap);
      if (game.winner !== 0) showOverlay(msg.reason);
    });

    Network.on('error', (msg) => {
      if (currentScreen === 'lobby') {
        el.lobbyError.textContent = msg.message;
      } else {
        waitingForServer = false;
        logEntries.push('⚠️ ' + msg.message);
        render();
      }
    });

    Network.on('opponent_left', () => {
      showConnIssueOverlay('Rakip Ayrıldı', 'Bağlantı kesildi ya da rakibin odadan çıktı.');
    });

    Network.on('_disconnected', () => {
      if (mode === 'online' && currentScreen !== 'menu') {
        showConnIssueOverlay('Bağlantı Koptu', 'Sunucuyla bağlantı kesildi. Menüye dönüp tekrar bağlanmayı deneyebilirsin.');
      }
    });
  }

  // ---------------- event wiring ----------------
  function wireEvents() {
    el.btnPlayOnline.addEventListener('click', () => { showScreen('lobby'); el.lobbyError.textContent = ''; });
    el.btnPlayAI.addEventListener('click', startAIGame);
    el.btnShowCards.addEventListener('click', openCardsOverlay);
    el.btnBackFromLobby.addEventListener('click', () => showScreen('menu'));

    el.btnCreateRoom.addEventListener('click', async () => {
      el.lobbyError.textContent = '';
      myName = el.nameInput.value.trim() || 'Oyuncu 1';
      el.btnCreateRoom.disabled = true;
      const ok = await ensureConnected();
      el.btnCreateRoom.disabled = false;
      if (!ok) return;
      window.Network.send({ type: 'create_room', name: myName });
    });

    el.joinCodeInput.addEventListener('input', () => {
      el.joinCodeInput.value = el.joinCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    });

    el.btnJoinRoom.addEventListener('click', async () => {
      el.lobbyError.textContent = '';
      const code = el.joinCodeInput.value.trim();
      if (code.length !== 4) { el.lobbyError.textContent = 'Lütfen 4 karakterlik oda kodunu gir.'; return; }
      myName = el.nameInput.value.trim() || 'Oyuncu 2';
      el.btnJoinRoom.disabled = true;
      const ok = await ensureConnected();
      el.btnJoinRoom.disabled = false;
      if (!ok) return;
      window.Network.send({ type: 'join_room', code, name: myName });
    });

    el.btnCancelWaiting.addEventListener('click', goToMenu);

    el.btnCopyCode.addEventListener('click', () => {
      if (!roomCode) return;
      const done = () => { el.btnCopyCode.textContent = 'Kopyalandı ✓'; setTimeout(() => el.btnCopyCode.textContent = 'Kodu Kopyala', 1400); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(roomCode).then(done).catch(done);
      } else {
        done();
      }
    });

    el.suggestBtn.addEventListener('click', suggestMove);
    el.soundBtn.addEventListener('click', () => {
      const next = !window.Effects.isSoundEnabled();
      window.Effects.setSoundEnabled(next);
      el.soundBtn.textContent = next ? '🔊' : '🔇';
    });
    el.allCardsBtn.addEventListener('click', openCardsOverlay);
    el.menuBtn.addEventListener('click', goToMenu);
    el.closeCardsBtn.addEventListener('click', closeCardsOverlay);
    el.cardsOverlay.addEventListener('click', (e) => { if (e.target === el.cardsOverlay) closeCardsOverlay(); });

    el.rematchBtn.addEventListener('click', () => {
      el.overlay.classList.remove('show');
      if (mode === 'ai') startAIGame();
      else if (mode === 'online') window.Network.send({ type: 'rematch' });
    });
    el.reviewBtn.addEventListener('click', () => {
      if (!lastSavedGameId) return;
      window.open('analysis.html?game=' + encodeURIComponent(lastSavedGameId), '_blank');
    });
    el.overlayMenuBtn.addEventListener('click', goToMenu);
    el.opponentLeftMenuBtn.addEventListener('click', goToMenu);
  }

  // ---------------- init ----------------
  function init() {
    cacheDom();
    window.Shaders.initBackground(el.bgShader);
    window.Effects.init({ boardEl: el.board, fxLayerEl: el.fxLayer, slashCanvasEl: el.slashCanvas });
    wireNetwork();
    wireEvents();
    showScreen('menu');
    setInterval(tickTurnTimer, 250);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
