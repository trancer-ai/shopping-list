// client/src/ws.js
// onConnect also runs after every reconnect, when updates may have been missed.
export function connectLiveUpdates(onMessage, onConnect) {
  let socket = null;
  let reconnectTimer = null;

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${protocol}//${location.host}/ws`);
    socket.addEventListener('open', () => onConnect());
    socket.addEventListener('message', (event) => {
      try { onMessage(JSON.parse(event.data)); } catch { /* ignore malformed message */ }
    });
    socket.addEventListener('close', () => {
      reconnectTimer = setTimeout(connect, 2000);
    });
  }

  connect();

  return function disconnect() {
    clearTimeout(reconnectTimer);
    socket?.close();
  };
}
