// ============================================================
// NETWORK — thin WebSocket wrapper with a tiny pub/sub API.
// ============================================================
(function (global) {
  let ws = null;
  const handlers = {};
  let connected = false;

  function on(type, fn) {
    (handlers[type] = handlers[type] || []).push(fn);
  }

  function emit(type, msg) {
    (handlers[type] || []).forEach(fn => {
      try { fn(msg); } catch (e) { console.error('handler error for', type, e); }
    });
  }

  function connect() {
    return new Promise((resolve, reject) => {
      try {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        ws = new WebSocket(`${proto}://${location.host}`);
      } catch (e) {
        reject(e);
        return;
      }
      let settled = false;
      ws.onopen = () => {
        connected = true;
        settled = true;
        emit('_connected', {});
        resolve();
      };
      ws.onerror = (e) => {
        if (!settled) { settled = true; reject(e); }
      };
      ws.onclose = () => {
        const wasConnected = connected;
        connected = false;
        if (wasConnected) emit('_disconnected', {});
        if (!settled) { settled = true; reject(new Error('connection closed before opening')); }
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg && msg.type) emit(msg.type, msg);
      };
    });
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  }

  function isConnected() { return connected; }

  global.Network = { connect, on, send, isConnected };
})(window);
