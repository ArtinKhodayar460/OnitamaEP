# Onitama Online

Your friend's Onitama game, now playable with a real opponent over the
internet, with a katana-slash capture effect and a WebGL shader background.

## What's inside

```
onitama-online/
├── Oyunu-Baslat.bat      ← double-click this on Windows to install & run
├── sunucu-calistir.bat   ← internal helper used by the launcher above
├── .gitignore
├── server/
│   ├── server.js         ← Node http + WebSocket server (static host + rooms)
│   ├── roomManager.js    ← pure room/game logic + turn timer, no networking (unit-tested)
│   ├── package.json
│   └── test/
│       ├── roomManager.test.js         ← full randomized games, disconnects, rematches
│       ├── turnTimer.test.js           ← idle forfeit, cancel-on-move, timer restart
│       ├── cardRotation.test.js        ← card-icon rotation vs. real board rotation
│       ├── gameHistory.test.js         ← localStorage save/load/cap/failure handling
│       └── replayReconstruction.test.js ← recorded games replay to an exact match, 25x
└── public/                ← everything the browser downloads
    ├── index.html          ← online game (menu → lobby → board)
    ├── analysis.html       ← free-play analysis board + eval bar + saved games + editor
    ├── style.css
    ├── gameLogic.js        ← Onitama rules + engine search — shared by everything
    ├── network.js          ← WebSocket client wrapper (index.html only)
    ├── shaders.js          ← WebGL background + katana-slash shader
    ├── effects.js          ← capture effect (slash + piece-split + sound)
    ├── gameHistory.js      ← localStorage game recording, shared by both pages
    ├── app.js              ← index.html's screens, rendering, game/UI logic
    ├── analysis.js         ← analysis.html's board, eval bar, replay, editor logic
    └── engine-worker.js    ← Web Worker running the engine search
```

The important design choice: **gameLogic.js is loaded by both the server and
the browser.** The server re-validates every move with the exact same rules
the client uses to show legal moves, so the two can never disagree and a
player can't cheat by sending an illegal move.

## Run it locally (2 minutes)

You need [Node.js](https://nodejs.org) 18+.

```bash
cd server
npm install
npm start
```

You'll see:

```
Onitama Online sunucusu http://localhost:8080 adresinde çalışıyor
```

Open **http://localhost:8080** in two different browser tabs (or two
different browsers) — one clicks "Oda Kur" (create room), the other types
the 4-letter code and clicks "Odaya Katıl" (join room). That's a full online
match, running entirely on your machine.

The "Yapay Zekâya Karşı" (vs AI) menu option still works completely offline,
no server needed for that mode — it reuses the original minimax AI.

## Putting it on the real internet

I can't host a public URL for you — this needs to run on a server *someone*
controls (you, a friend, or a hosting platform), because real-time
multiplayer needs a live process holding the room state in memory the whole
time. Here's the path with the least setup, no command line required:

### Step 1 — put the code on GitHub (via your browser, no git needed)

1. Create a free account at [github.com](https://github.com) if you don't
   have one.
2. Click the **+** in the top-right corner → **New repository**. Give it
   any name (e.g. `onitama-online`), leave it Public, click **Create
   repository**.
3. On the new repo's page, click **uploading an existing file**.
4. **Important:** if your `server` folder has a `node_modules` subfolder in
   it (it will, if you've already run `npm install` locally), delete it —
   or just don't drag it in. GitHub's browser upload only accepts 100 files
   at a time, and `node_modules` alone has way more than that. Render
   reinstalls it automatically in the next step, so you don't need to
   upload it.
5. Drag the rest of the `onitama-online` folder (with `server/` and
   `public/` inside it) into the upload box — GitHub keeps the folder
   structure. Scroll down, click **Commit changes**.

### Step 2 — deploy that repo on Render

1. Create a free account at [render.com](https://render.com) — the
   "Sign up with GitHub" button is easiest, and authorize it to see your
   repos.
2. Click **New** → **Web Service**, then pick the repo you just created.
3. Fill in exactly:
   - **Root Directory:** `server`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Click **Create Web Service**. Watch the log — after a minute or two it
   should say your service is **Live**, with a URL like
   `https://onitama-online-xxxx.onrender.com`.

That URL is the real thing — anyone, anywhere, on any network, opens it in
their browser and it works exactly like `localhost:8080` did on your own
machine, except now it's not just your machine.

**One quirk of the free tier**: it "spins down" after 15 minutes with no
visitors, and takes 30–60 seconds to wake back up on the next connection.
That's normal, not broken — if the first load after a while sits there for
a bit, that's it booting back up. Every WebSocket connection counts as a
visit, so during an active game it stays fully awake.

### Other options, if you outgrow the free tier or want something different

- **Railway.app** — same idea (connect the repo, point it at the `server`
  folder), similarly beginner-friendly.
- **Fly.io** — more setup (a `fly.toml` + `Dockerfile`), but gives you a
  persistent always-on process on a generous free allowance, no spin-down.
- **Your own VPS** — `npm install && npm start` behind nginx or Caddy as a
  reverse proxy (make sure it passes through WebSocket upgrades), with a
  process manager like `pm2` so it restarts if it crashes.

Whichever you pick: this **must** be a "web service"/"Node app" type
deployment, not a static site host (GitHub Pages, Netlify's static tier,
etc.) — those can't run the WebSocket server. Once it's deployed, everyone
just visits the URL — no install needed on their end, it's a normal website.

## How the three things you asked for work

**Online multiplayer** — `server.js` is a plain Node `http` server (serves
`public/`) with a `ws` WebSocket server on top. Each room is a 4-letter code
holding two socket references and one authoritative game state. Every move a
client sends gets checked against `gameLogic.js`'s real legal-move list
before being applied — illegal moves, or moving out of turn, are rejected
with an error instead of being trusted. `roomManager.js` holds all of this
logic in a form that doesn't touch the network at all, which is what let me
unit-test full randomized games (including both win conditions, capture
bookkeeping, and disconnect handling) before you ever ran it — see
`server/test/roomManager.test.js`.

**Katana slash** — on any capture, three things fire together
(`public/effects.js`): a WebGL shader draws a glowing blade line that wipes
across the captured square (`public/shaders.js`), the captured piece is
split into two clipped halves that fly apart along the same line and fade
out (pure CSS, no images), and a synthesized "swoosh" plays through the Web
Audio API (a filtered noise burst — no sound file needed) with an added
metallic ring if it was a master capture. The board also gets a quick shake.

**Shaders** — two real GLSL/WebGL shaders, both with automatic fallbacks so
the game still works if a browser/device can't run WebGL:
- An ambient ink-wash background (`#bgShader`, full page) using hand-rolled
  fractal noise in your friend's existing gold/vermillion/ink palette. Falls
  back to a static CSS gradient if WebGL is unavailable.
- The slash itself is a signed-distance-to-a-line shader with a soft glow,
  "drawn on" over ~120ms. Falls back to a Canvas2D glowing line if WebGL is
  unavailable.

## Windows one-click launcher (for non-technical friends)

If typing commands into a terminal isn't your friend's idea of a good time,
use `Oyunu-Baslat.bat` at the root of this folder instead — it's a
double-click launcher that:

1. Checks if Node.js is already installed — if so, just uses it.
2. If not, looks for a **portable copy** of Node.js sitting next to it
   (see setup below) and uses that instead — no installer, no admin
   rights, no system changes.
3. Runs `npm install` automatically the first time (skipped on later runs).
4. Starts the server in its own window and opens the game in the browser
   automatically.

**One-time setup**, before the first double-click:

1. Go to [nodejs.org](https://nodejs.org) → find the **"Windows Binary
   (.zip)"** download (this is a portable copy, *not* the installer).
2. Extract it directly into this same folder (the one with `server/`,
   `public/`, and `Oyunu-Baslat.bat` in it). It'll create a folder named
   something like `node-v22.14.0-win-x64` — leave it as-is, the script
   finds it automatically.
3. Double-click `Oyunu-Baslat.bat`.

That's it from then on — anyone can just double-click that one file. The
`sunucu-calistir.bat` file next to it is an internal helper the launcher
uses to keep the server running in its own window; it's not meant to be
run directly.

Why a portable ZIP instead of the normal installer? The installer requires
admin rights and changes a system setting that an already-open terminal
window won't see until it's reopened — which is exactly the "`npm` is not
recognized" error you'd otherwise hit. The portable copy sidesteps all of
that: it's just a folder of files the script points to for that session.

## What changed in this update

**Card icons were showing backwards for the black side (fixed).** The real
board correctly rotates 180° per player so your own pieces are always at
the bottom of your screen — but the little card-icon graphics had their own
separate, unrotated math, so they still showed the pattern as if you were
always player 1. Only the *icon* was wrong; actual legal moves on the board
were always correct. Fixed in `miniGridHTML()` (`public/app.js`), and now
covered by `server/test/cardRotation.test.js`, which checks all 208
card/player/viewer combinations against the board's real rotation math.

**"Hamle Öner" (hint) removed from online games.** It only ever made sense
in the offline AI mode (asking the engine what *you* should do); in an
online match it would've been an unfair solving aid your opponent can't see
you using. It's now hidden automatically whenever you're in an online room,
along with the difficulty selector (which had nothing left to control there)
— both still appear normally in "Yapay Zekâya Karşı" mode.

**30-second turn timer for online games.** If whoever's turn it is doesn't
move in time, they automatically lose — this runs on the *server*
(`roomManager.js`), so it works even if the slow player's tab is frozen or
closed, not just if their client happens to notice the clock ran out. The
clock resets the moment a legal move arrives and restarts fresh for the
other player's turn. Covered by `server/test/turnTimer.test.js` (idle
forfeit, a timely move correctly cancelling the pending timeout, and the
clock properly restarting turn after turn).

**New: analysis / engine page with an evaluation bar**, at `analysis.html`
(linked from the main menu) — completely separate from the online game.
Move either side yourself, and a live-updating bar (like Stockfish's on
chess.com) shows who the engine thinks is ahead, plus its predicted best
line. The search runs in a Web Worker (`engine-worker.js`), so even a deep
search never freezes the board — the page just kills and restarts the
worker on every new position. See "The analysis engine" section below.

**New: "Maçı İncele" (Review Match)** appears on the game-over screen for
every match — online or vs. AI. It saves the game's full move list (and the
cards it was dealt with) to your browser's own storage and opens the
analysis page with that exact match loaded, ready to step through move by
move with the engine's eval bar reacting to each position. This is
deliberately client-side rather than server-side: free hosts like Render
wipe the server's disk on every restart, so anything saved there would
vanish without warning — your browser's storage doesn't have that problem.
One consequence: it's *this browser's* history, not a shared server-side
log, so a friend reviewing "the same" online match sees their own separately
saved copy, not yours. Covered by
`server/test/gameHistory.test.js` (storage logic, including graceful
behavior when storage is full/blocked) and
`server/test/replayReconstruction.test.js` (25 full randomized games,
each reconstructed from nothing but its recorded deal + move list and
checked byte-for-byte against the real final position).

**New: saved-games browser + position editor**, both inside `analysis.html`.
"📁 Kayıtlı Oyunlar" lists every match saved this way, loads any of them into
a step-through replay (prev/next, jump to start/end, and a "Buradan Serbest
Devam Et" button to branch off into free play from any point). "🛠️ Pozisyon
Kur" is a full position editor — place pieces with a click-to-paint palette,
pick each side's two cards plus the neutral card from dropdowns, set whose
turn it is, then send it straight into the same free-play/eval-bar view.

## The analysis engine

Open `analysis.html` (or click "🔬 Analiz Tahtası" from the main menu) for a
completely separate, offline analysis board:

- **Move either side yourself** — it's not "you vs. the computer," it's a
  sandbox for stepping through a position the way you'd analyze a chess game
  online, with "Geri Al" (undo) and "Tahtayı Çevir" (flip board) alongside it.
- **The evaluation bar** works like chess.com/Lichess's: the light segment
  is player 1's share, growing from whichever end of the bar matches their
  current side on the (possibly flipped) board. The number above it is a
  rough "pawn-equivalent" score (positive favors player 1), or `+M3`-style
  notation when the engine has actually found a forced win within its
  search depth.
- **"En iyi devam" (best line)** shows the engine's full predicted
  continuation in plain text, and the board highlights its top suggestion's
  from/to squares.
- **Depth 2–6 is selectable.** On this project's dev machine, worst-case
  search time at depth 6 stayed under half a second even in messy
  mid-game positions — depth 7+ occasionally spiked to multiple seconds, so
  it's intentionally not offered. Because the page kills and restarts its
  Web Worker on every new position rather than tracking request IDs, an
  in-flight slow search is simply abandoned the moment you move again —
  there's no "wait for the old search to finish" delay.
- Uses `Logic.analyzePosition()`, an addition to `gameLogic.js` alongside
  the existing `aiChooseMove()` — same minimax + alpha-beta search, but
  returning the full predicted line instead of just the top move.

## Known limitations / good next steps

- **No reconnection.** If your WebSocket drops mid-game (phone locks, wifi
  hiccup), the room is closed and your opponent is notified — there's no
  "rejoin with your code" yet. Worth adding if this becomes a real thing you
  play often.
- **Rooms live only in server memory.** Restarting the server drops all
  active games. Fine for a game with friends; would need a database (e.g.
  Redis) for anything more serious.
- **No spectators, no matchmaking queue, no accounts** — just room codes.
- **Saved game history is per-browser, not shared.** It lives in that
  browser's localStorage, so it doesn't sync across devices and clearing
  browser data clears it too. If this becomes something people rely on
  heavily, the natural next step is a small server-side database (with a
  real host that has persistent disk, unlike Render's free tier) so a
  match saves once and both players — on any device — can pull it up.
- If you still want a full 3D version later, `gameLogic.js` is the one file
  you'd port to C#/Unity almost line-for-line (it's already pure data +
  functions, no DOM dependency) — everything else here (rendering, effects)
  would be rebuilt in Unity's own terms.
