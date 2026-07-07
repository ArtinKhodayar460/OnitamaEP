// ============================================================
// EFFECTS — the "katana slash" capture effect.
// Three layers fire together on a capture:
//   1. A WebGL glowing blade-line swipes across the square (shaders.js)
//   2. The captured piece splits into two halves and flies apart (CSS)
//   3. A synthesized swoosh (+ metallic ring for a master capture) plays
// Nothing here can throw and break the game — every piece is wrapped
// so a missing element or blocked AudioContext just silently no-ops.
// ============================================================
(function (global) {
  let boardEl = null, fxLayerEl = null, slashCanvasEl = null;
  let slashRenderer = null;
  let audioCtx = null;
  let soundEnabled = true;

  function init(opts) {
    boardEl = opts.boardEl;
    fxLayerEl = opts.fxLayerEl;
    slashCanvasEl = opts.slashCanvasEl;
    if (slashCanvasEl && global.Shaders) {
      try { slashRenderer = new global.Shaders.SlashRenderer(slashCanvasEl); }
      catch (e) { console.warn('[Onitama] slash renderer init failed', e); slashRenderer = null; }
    }
  }

  function setSoundEnabled(v) { soundEnabled = !!v; }
  function isSoundEnabled() { return soundEnabled; }

  // Call this BEFORE re-rendering the board with the new state, while the
  // captured piece's DOM element still exists.
  function snapshotPiece(pieceEl) {
    if (!pieceEl) return null;
    try {
      return {
        rect: pieceEl.getBoundingClientRect(),
        isMaster: pieceEl.classList.contains('master'),
        isP1: pieceEl.classList.contains('p1'),
        symbol: pieceEl.textContent,
      };
    } catch (e) { return null; }
  }

  // Call this AFTER the board has been re-rendered with the new state.
  function playCapture(snapshot) {
    if (!snapshot || !snapshot.rect || snapshot.rect.width === 0) return;
    const { rect, isMaster, isP1, symbol } = snapshot;

    const side = Math.random() < 0.5 ? -1 : 1;
    const angleDeg = side * (28 + Math.random() * 24); // 28°..52°, random side
    const angleRad = angleDeg * Math.PI / 180;

    playSlash(rect, angleRad);
    spawnPieceSplit(rect, angleRad, angleDeg, isP1, isMaster, symbol);
    shakeBoard();
    playSwooshSound(isMaster);
  }

  function playSlash(rect, angleRad) {
    if (!slashRenderer || !slashCanvasEl) return;
    const cr = slashCanvasEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2 - cr.left;
    const cy = rect.top + rect.height / 2 - cr.top;
    const reach = Math.max(rect.width, rect.height) * 1.4;
    const dx = Math.cos(angleRad) * reach / 2;
    const dy = Math.sin(angleRad) * reach / 2;
    slashRenderer.play(cx - dx, cy - dy, cx + dx, cy + dy);
  }

  function spawnPieceSplit(rect, angleRad, angleDeg, isP1, isMaster, symbol) {
    if (!fxLayerEl) return;
    const flr = fxLayerEl.getBoundingClientRect();
    const left = rect.left - flr.left;
    const top = rect.top - flr.top;
    const size = rect.width;
    const travel = size * 1.7;

    [-1, 1].forEach((sign) => {
      const outer = document.createElement('div');
      outer.className = 'fx-slice-outer';
      outer.style.left = left + 'px';
      outer.style.top = top + 'px';
      outer.style.width = size + 'px';
      outer.style.height = size + 'px';

      const clip = document.createElement('div');
      clip.className = 'fx-slice-clip';
      clip.style.transform = `rotate(${angleDeg}deg)`;
      clip.style.clipPath = sign < 0 ? 'inset(0 50% 0 0)' : 'inset(0 0 0 50%)';

      const inner = document.createElement('div');
      inner.className = 'fx-slice-inner ' + (isP1 ? 'p1' : 'p2') + (isMaster ? ' master' : ' pawn');
      inner.style.transform = `rotate(${-angleDeg}deg)`;
      inner.textContent = symbol || '';

      clip.appendChild(inner);
      outer.appendChild(clip);
      fxLayerEl.appendChild(outer);

      const tx = Math.cos(angleRad) * sign * travel;
      const ty = Math.sin(angleRad) * sign * travel + 6;
      const spin = sign * (24 + Math.random() * 18);

      requestAnimationFrame(() => {
        outer.style.transform = `translate(${tx}px, ${ty}px) rotate(${spin}deg)`;
        outer.classList.add('fly');
      });

      setTimeout(() => outer.remove(), 620);
    });
  }

  function shakeBoard() {
    if (!boardEl) return;
    boardEl.classList.remove('shake');
    void boardEl.offsetWidth; // force reflow so the animation restarts
    boardEl.classList.add('shake');
  }

  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (global.AudioContext || global.webkitAudioContext)(); }
      catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playSwooshSound(isMaster) {
    if (!soundEnabled) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;

      // filtered noise burst, swept through a bandpass filter = "swoosh"
      const bufSize = Math.floor(ctx.sampleRate * 0.25);
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 6;
      bp.frequency.setValueAtTime(1800, now);
      bp.frequency.exponentialRampToValueAtTime(5200, now + 0.09);
      bp.frequency.exponentialRampToValueAtTime(700, now + 0.22);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.5, now + 0.02);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      noise.connect(bp); bp.connect(noiseGain); noiseGain.connect(ctx.destination);
      noise.start(now); noise.stop(now + 0.25);

      // master capture gets an extra metallic ring
      if (isMaster) {
        [1046.5, 1567.98, 2093.0].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.value = freq;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, now + 0.05);
          g.gain.exponentialRampToValueAtTime(0.18 / (idx + 1), now + 0.06);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
          osc.connect(g); g.connect(ctx.destination);
          osc.start(now + 0.05); osc.stop(now + 0.55);
        });
      }
    } catch (e) { /* audio is decorative — never let it break gameplay */ }
  }

  global.Effects = { init, snapshotPiece, playCapture, setSoundEnabled, isSoundEnabled };
})(window);
