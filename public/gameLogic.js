// ============================================================
// ONITAMA — SHARED GAME LOGIC
// Used by BOTH the server (authoritative rules) and the browser
// client (rendering / prediction). Keeping one copy of the rules
// means the server can never disagree with what the client shows.
// ============================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.OnitamaLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const CARDS_DB = {
    tiger:    [[2,0], [-1,0]],
    crab:     [[0,-2], [0,2], [1,0]],
    rabbit:   [[1,1], [-1,-1], [0,2]],
    dragon:   [[1,2], [-1,1], [-1,-1], [1,-2]],
    goose:    [[1,-1], [0,-1], [0,1], [-1,1]],
    frog:     [[0,-2], [2,-1], [-1,1]],
    elephant: [[1,-1], [0,-1], [1,1], [0,1]],
    crane:    [[-1,1], [-1,-1], [1,0]],
    monkey:   [[1,1], [1,-1], [-1,-1], [-1,1]],
    eel:      [[1,-1], [-1,-1], [0,1]],
    boar:     [[1,0], [0,1], [0,-1]],
    mantis:   [[1,-1], [-1,0], [1,1]],
    horse:    [[0,-1], [1,0], [-1,0]],
    ox:       [[1,0], [-1,0], [0,1]],
    cobra:    [[0,-1], [1,1], [-1,1]],
    rooster:  [[0,-1], [-1,-1], [0,1], [1,1]],
  };

  function initialBoard(){
    return [
      [1,1,2,1,1],
      [0,0,0,0,0],
      [0,0,0,0,0],
      [0,0,0,0,0],
      [-1,-1,-2,-1,-1],
    ];
  }

  function cloneState(s){
    return {
      board: s.board.map(row=>row.slice()),
      turn: s.turn,
      cards: {1: s.cards[1].slice(), '-1': s.cards['-1'].slice()},
      neutral: s.neutral,
      winner: s.winner,
    };
  }

  function effectiveOffsets(card, player){
    if (player === 1) return card.moves;
    return card.moves.map(([dr,dc]) => [-dr,-dc]);
  }

  function getLegalMoves(state){
    const moves = [];
    const player = state.turn;
    const cards = state.cards[player];
    for (let cardIdx = 0; cardIdx < cards.length; cardIdx++){
      const offsets = effectiveOffsets(cards[cardIdx], player);
      for (let r=0;r<5;r++){
        for (let c=0;c<5;c++){
          const piece = state.board[r][c];
          const ownsPiece = (player===1 && piece>0) || (player===-1 && piece<0);
          if (!ownsPiece) continue;
          for (const [dr,dc] of offsets){
            const nr = r+dr, nc = c+dc;
            if (nr<0||nr>4||nc<0||nc>4) continue;
            const target = state.board[nr][nc];
            const validTarget = (player===1 && target<=0) || (player===-1 && target>=0);
            if (validTarget){
              moves.push({cardIdx, from:[r,c], to:[nr,nc]});
            }
          }
        }
      }
    }
    return moves;
  }

  function checkWinner(state){
    let p1Master=false, p2Master=false;
    for (let r=0;r<5;r++) for (let c=0;c<5;c++){
      if (state.board[r][c]===2) p1Master=true;
      if (state.board[r][c]===-2) p2Master=true;
    }
    if (!p1Master) return -1;
    if (!p2Master) return 1;
    if (state.board[4][2]===2) return 1;
    if (state.board[0][2]===-2) return -1;
    return 0;
  }

  // Returns {captured: bool, capturedPiece: number} in addition to applying the move,
  // so callers (server + client fx) know whether to play the katana-slash effect.
  function applyMove(state, move){
    const ns = cloneState(state);
    const [sr,sc] = move.from;
    const [tr,tc] = move.to;
    const piece = ns.board[sr][sc];
    const capturedPiece = ns.board[tr][tc];

    ns.board[tr][tc] = piece;
    ns.board[sr][sc] = 0;

    const player = ns.turn;
    const key = player===1 ? 1 : '-1';
    const usedCard = ns.cards[key][move.cardIdx];
    ns.cards[key][move.cardIdx] = ns.neutral;
    ns.neutral = usedCard;

    ns.turn = -player;
    ns.winner = checkWinner(ns);
    return { state: ns, captured: capturedPiece !== 0, capturedPiece };
  }

  function isLegalMove(state, move){
    const legal = getLegalMoves(state);
    return legal.some(m => m.cardIdx===move.cardIdx &&
      m.from[0]===move.from[0] && m.from[1]===move.from[1] &&
      m.to[0]===move.to[0] && m.to[1]===move.to[1]);
  }

  function evaluate(state){
    if (state.winner===1) return 10000;
    if (state.winner===-1) return -10000;
    let score=0;
    for (let r=0;r<5;r++) for (let c=0;c<5;c++){
      const p = state.board[r][c];
      if (p===1) score+=10;
      else if (p===2) score+=100;
      else if (p===-1) score-=10;
      else if (p===-2) score-=100;
    }
    const center=[2,2];
    for (let r=0;r<5;r++) for (let c=0;c<5;c++){
      const p = state.board[r][c];
      if (p>0){
        const dist = Math.abs(r-center[0])+Math.abs(c-center[1]);
        score += (4-dist)*0.5;
        const distTemple = Math.abs(r-4)+Math.abs(c-2);
        score += (4-distTemple)*0.3;
      } else if (p<0){
        const dist = Math.abs(r-center[0])+Math.abs(c-center[1]);
        score -= (4-dist)*0.5;
        const distTemple = Math.abs(r-0)+Math.abs(c-2);
        score -= (4-distTemple)*0.3;
      }
    }
    return score;
  }

  function isTerminal(state){ return state.winner !== 0; }

  function minimax(state, depth, alpha, beta, maximizing){
    if (depth===0 || isTerminal(state)) return [evaluate(state), null];
    const legal = getLegalMoves(state);
    if (legal.length===0) return [evaluate(state), null];
    let best = legal[0];
    if (maximizing){
      let maxEval = -Infinity;
      for (const move of legal){
        const { state: ns } = applyMove(state, move);
        const [ev] = minimax(ns, depth-1, alpha, beta, false);
        if (ev > maxEval){ maxEval=ev; best=move; }
        alpha = Math.max(alpha, ev);
        if (beta<=alpha) break;
      }
      return [maxEval, best];
    } else {
      let minEval = Infinity;
      for (const move of legal){
        const { state: ns } = applyMove(state, move);
        const [ev] = minimax(ns, depth-1, alpha, beta, true);
        if (ev < minEval){ minEval=ev; best=move; }
        beta = Math.min(beta, ev);
        if (beta<=alpha) break;
      }
      return [minEval, best];
    }
  }

  function aiChooseMove(state, depth){
    const [, move] = minimax(state, depth, -Infinity, Infinity, state.turn===1);
    return move;
  }

  // Like minimax, but also returns the full predicted best line (principal
  // variation), for the analysis engine's "best continuation" display.
  function minimaxPV(state, depth, alpha, beta, maximizing){
    if (depth===0 || isTerminal(state)) return { score: evaluate(state), pv: [] };
    const legal = getLegalMoves(state);
    if (legal.length===0) return { score: evaluate(state), pv: [] };
    let bestPV = [];
    if (maximizing){
      let maxEval = -Infinity;
      for (const move of legal){
        const { state: ns } = applyMove(state, move);
        const { score, pv } = minimaxPV(ns, depth-1, alpha, beta, false);
        if (score > maxEval){ maxEval = score; bestPV = [move, ...pv]; }
        alpha = Math.max(alpha, score);
        if (beta<=alpha) break;
      }
      return { score: maxEval, pv: bestPV };
    } else {
      let minEval = Infinity;
      for (const move of legal){
        const { state: ns } = applyMove(state, move);
        const { score, pv } = minimaxPV(ns, depth-1, alpha, beta, true);
        if (score < minEval){ minEval = score; bestPV = [move, ...pv]; }
        beta = Math.min(beta, score);
        if (beta<=alpha) break;
      }
      return { score: minEval, pv: bestPV };
    }
  }

  // Used by the analysis engine page: score is always from player-1's point
  // of view (positive = good for player 1), pv is the predicted best line.
  function analyzePosition(state, depth){
    if (isTerminal(state)) return { score: evaluate(state), pv: [] };
    const maximizing = state.turn === 1;
    return minimaxPV(state, depth, -Infinity, Infinity, maximizing);
  }

  function randomDeal(rng){
    rng = rng || Math.random;
    const names = Object.keys(CARDS_DB);
    const shuffled = names.slice().sort(()=>rng()-0.5);
    const chosen = shuffled.slice(0,5);
    const mk = n => ({name:n, moves: CARDS_DB[n]});
    return {
      p1: [mk(chosen[0]), mk(chosen[1])],
      p2: [mk(chosen[2]), mk(chosen[3])],
      neutral: mk(chosen[4]),
    };
  }

  function newGameState(){
    const deal = randomDeal();
    return {
      board: initialBoard(),
      turn: 1,
      cards: {1: deal.p1, '-1': deal.p2},
      neutral: deal.neutral,
      winner: 0,
    };
  }

  // Builds a state from EXPLICIT card names + an explicit board + turn,
  // instead of a random deal. Used to (a) replay a recorded game starting
  // from its actual dealt cards, and (b) build whatever a person sets up
  // in the position editor. Throws if a card name is unknown so bad data
  // fails loudly instead of silently producing a broken position.
  function buildCustomState({ board, turn, p1Cards, p2Cards, neutralCard }){
    const mk = (n) => {
      if (!CARDS_DB[n]) throw new Error('Unknown card name: ' + n);
      return { name: n, moves: CARDS_DB[n] };
    };
    const state = {
      board: board.map(row => row.slice()),
      turn,
      cards: { 1: p1Cards.map(mk), '-1': p2Cards.map(mk) },
      neutral: mk(neutralCard),
      winner: 0,
    };
    state.winner = checkWinner(state);
    return state;
  }

  return {
    CARDS_DB, initialBoard, cloneState, effectiveOffsets, getLegalMoves,
    applyMove, checkWinner, isLegalMove, evaluate, isTerminal, minimax,
    aiChooseMove, randomDeal, newGameState, analyzePosition, buildCustomState,
  };
});
