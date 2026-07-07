// ============================================================
// ONITAMA ONLINE — SERVER
// Plain Node.js (http + ws). One dependency ("ws"). Serves the
// client from /public and runs a WebSocket room system on top of
// roomManager.js, which shares gameLogic.js with the browser —
// every move is re-validated here, so the client can't cheat or
// desync from its opponent.
// ============================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const Logic = require('../public/gameLogic.js');
const RoomManager = require('./roomManager.js');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = process.env.PORT || 8080;

// ---------- static file server ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  let reqPath = decodeURIComponent(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, reqPath));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

const manager = new RoomManager(Logic);
const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.roomCode = null;
  ws.player = null;
  ws.sendJSON = (obj) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  };
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }

    switch (msg.type) {
      case 'create_room': manager.createRoom(ws, msg.name); break;
      case 'join_room': manager.joinRoom(ws, msg.code, msg.name); break;
      case 'move': manager.handleMove(ws, msg.move); break;
      case 'rematch': manager.handleRematch(ws); break;
      case 'leave': manager.handleLeave(ws); break;
    }
  });

  ws.on('close', () => manager.handleDisconnect(ws));
});

// drop dead connections
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`Onitama Online sunucusu http://localhost:${PORT} adresinde çalışıyor`);
});
