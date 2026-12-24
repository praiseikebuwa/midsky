const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { WebSocketServer } = require("ws");
const { AccountStore } = require("./store");
const { getCloudinaryConfig, uploadToCloudinary } = require("./cloudinary");

function loadDotEnv(envPath = path.join(__dirname, ".env")) {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}
loadDotEnv();

function createMidSkyBackend({
  host = process.env.PORT ? "0.0.0.0" : "127.0.0.1",
  port = Number(process.env.PORT || process.env.MIDSKY_BACKEND_PORT || 9555),
  dataDir = path.join(__dirname, "data"),
} = {}) {
  const store = new AccountStore(dataDir);
  // Map<email, Set<WebSocket>>
  const rooms = new Map();
  // Simple per-IP sliding window rate limiter
  const rateBuckets = new Map();
  const RATE_WINDOW_MS = 60 * 1000;
  const RATE_MAX = Number(process.env.MIDSKY_RATE_LIMIT_MAX || 60);

  const isRateLimited = (req) => {
    const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const ip = fwd || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const arr = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    arr.push(now);
    rateBuckets.set(ip, arr);
    return arr.length > RATE_MAX;
  };

  const readJson = (req, maxBytes = 64 * 1024) =>
    new Promise((resolve, reject) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
        if (body.length > maxBytes) {
          req.destroy();
          reject(Error("Payload too large"));
        }
      });
      req.on("end", () => {
        try {
          resolve(JSON.parse(body || "{}"));
        } catch {
          reject(Error("Invalid JSON"));
        }
      });
    });

  const sendJson = (res, status, payload) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  };

  const server = http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.url !== "/health" && isRateLimited(req)) {
      return sendJson(res, 429, { ok: false, error: "Too many requests" });
    }

    try {
      if (req.method === "GET" && (req.url === "/" || req.url === "/web")) {
        const htmlPath = path.join(__dirname, "public", "index.html");
        if (fs.existsSync(htmlPath)) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          fs.createReadStream(htmlPath).pipe(res);
          return;
        }
      }
      if (req.method === "GET" && req.url === "/health") {
        return sendJson(res, 200, { ok: true, service: "midsky-backend" });
      }
      if (req.method === "POST" && req.url === "/api/auth/register") {
        const { email, password, name } = await readJson(req);
        const result = store.register(email, password, name);
        return sendJson(res, 200, { ok: true, ...result });
      }
      if (req.method === "POST" && req.url === "/api/auth/login") {
        const { email, password } = await readJson(req);
        const result = store.login(email, password);
        return sendJson(res, 200, { ok: true, ...result });
      }
      if (req.method === "GET" && req.url === "/api/auth/me") {
        const auth = req.headers.authorization || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        const user = store.getSession(token);
        if (!user) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
        return sendJson(res, 200, {
          ok: true,
          user,
          history: store.getRoomHistory(user.email),
        });
      }
      if (req.method === "POST" && req.url === "/api/auth/refresh") {
        const auth = req.headers.authorization || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        const refreshed = store.refreshSession(token);
        if (!refreshed) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
        return sendJson(res, 200, { ok: true, ...refreshed });
      }
      if (req.method === "POST" && req.url === "/api/auth/logout") {
        const auth = req.headers.authorization || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        store.logout(token);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === "GET" && req.url === "/api/storage/status") {
        const cfg = getCloudinaryConfig();
        return sendJson(res, 200, {
          ok: true,
          provider: "cloudinary",
          configured: cfg.configured,
          cloudName: cfg.configured ? cfg.cloudName : null,
        });
      }
      if (req.method === "POST" && req.url === "/api/storage/upload") {
        const auth = req.headers.authorization || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        const user = store.getSession(token);
        if (!user) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
        const body = await readJson(req, 10 * 1024 * 1024);
        const uploaded = await uploadToCloudinary({
          fileDataUri: body.fileDataUri,
          folder: body.folder || `midsky/${user.email.replace(/[^\w.-]/g, "_")}`,
          publicId: body.publicId,
          resourceType: body.resourceType || "auto",
        });
        return sendJson(res, 200, { ok: true, ...uploaded });
      }
      return sendJson(res, 404, { ok: false, error: "Not found" });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err?.message || "Bad request" });
    }
  });

  const wss = new WebSocketServer({
    server,
    maxPayload: 4 * 1024 * 1024,
  });
  wss.on("error", () => {});

  function broadcastToRoom(email, payload, exceptWs = null) {
    const members = rooms.get(email);
    if (!members) return;
    const raw = JSON.stringify(payload);
    for (const client of members) {
      if (client !== exceptWs && client.readyState === 1) {
        try {
          client.send(raw);
        } catch {}
      }
    }
  }

  wss.on("connection", (ws) => {
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        if (msg.type === "auth" || (!ws._user && msg.token)) {
          const user = store.getSession(msg.token);
          if (!user) {
            ws.close(4001, "Unauthorized");
            return;
          }
          ws._user = user;
          ws._role = String(msg.role || "client"); // 'desktop' | 'mobile'
          if (!rooms.has(user.email)) rooms.set(user.email, new Set());
          rooms.get(user.email).add(ws);

          const peers = [...rooms.get(user.email)].map((c) => c._role);
          ws.send(
            JSON.stringify({
              type: "room.joined",
              user,
              peers,
              history: store.getRoomHistory(user.email),
            }),
          );
          broadcastToRoom(
            user.email,
            { type: "room.presence", peers },
            ws,
          );
          return;
        }

        if (!ws._user) {
          ws.close(4001, "Authenticate first");
          return;
        }

        const email = ws._user.email;
        if (msg.command === "chat.send" || msg.chatReply) {
          store.appendRoomMessage(email, {
            from: ws._role,
            at: Date.now(),
            ...msg,
          });
        }
        broadcastToRoom(email, { ...msg, fromRole: ws._role }, ws);
      } catch {}
    });

    ws.on("close", () => {
      if (!ws._user) return;
      const members = rooms.get(ws._user.email);
      if (members) {
        members.delete(ws);
        const peers = [...members].map((c) => c._role);
        broadcastToRoom(ws._user.email, { type: "room.presence", peers });
        if (members.size === 0) rooms.delete(ws._user.email);
      }
    });
  });

  return {
    start: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.removeListener("error", reject);
          console.log(
            `[MidSky Backend] Account & Room Relay on http://${host}:${port}`,
          );
          resolve({ host, port });
        });
      }),
    close: () =>
      new Promise((resolve) => {
        wss.close(() => server.close(resolve));
      }),
  };
}

if (require.main === module) {
  createMidSkyBackend().start();
}

module.exports = { createMidSkyBackend };
