const { once } = require("node:events");
const { WebSocketServer, WebSocket } = require("ws");
const { createHash } = require("node:crypto");

const hashToken = (token) =>
  createHash("sha256").update(String(token)).digest("hex");

function createRemoteServer({
  host = "127.0.0.1",
  port = 0,
  expectedTokenHash,
  onCommand,
}) {
  const wss = new WebSocketServer({ host, port });
  wss.on("connection", (ws, req) => {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token || hashToken(token) !== expectedTokenHash) {
      ws.close(4001, "Unauthorized");
      return;
    }
    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        const result = onCommand ? await onCommand(msg) : { ok: true };
        ws.send(JSON.stringify({ id: msg.id, result }));
      } catch (error) {
        ws.send(JSON.stringify({ error: error.message }));
      }
    });
  });
  return {
    wss,
    ready: () => (wss.address() ? Promise.resolve() : once(wss, "listening")),
    address: () => wss.address(),
    close: () => new Promise((resolve) => wss.close(resolve)),
  };
}

function sendRemoteWebSocket(url, token, command, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const timer = setTimeout(() => {
      ws.terminate();
      reject(Error("Remote command timed out."));
    }, timeoutMs);

    ws.once("open", () => {
      ws.send(JSON.stringify({ id: Date.now(), command }));
    });
    ws.once("message", (raw) => {
      clearTimeout(timer);
      ws.close();
      try {
        resolve(JSON.parse(raw.toString("utf8")));
      } catch (e) {
        reject(e);
      }
    });
    ws.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

module.exports = { createRemoteServer, sendRemoteWebSocket, hashToken };
