const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes, randomInt, timingSafeEqual } = require("node:crypto");
const { WebSocketServer } = require("ws");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".otf": "font/otf",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

class CompanionServer {
  constructor({
    wsPort = 9443,
    httpPort = 8085,
    webRoot = null,
    getToken = () => null,
    saveToken = () => {},
    handlers = {},
  } = {}) {
    this.wsPort = wsPort;
    this.httpPort = httpPort;
    this.webRoot =
      webRoot ||
      path.join(__dirname, "..", "..", "mobile", "midsky_companion", "build", "web");
    this.getToken = getToken;
    this.saveToken = saveToken;
    this.handlers = handlers;

    this.wss = null;
    this.httpServer = null;
    this.pairingCode = null;
    this.pairingExpiresAt = 0;
    this.pairingAttempts = 0;
    this.lastConversationId = null;
  }

  broadcast(payload) {
    if (!this.wss) return;
    const raw = JSON.stringify(payload);
    for (const client of this.wss.clients) {
      if (client.readyState === 1 && client._authed) {
        try {
          client.send(raw);
        } catch {}
      }
    }
  }

  ensureToken() {
    let token = this.getToken();
    if (!token) {
      token = randomBytes(24).toString("hex");
      this.saveToken(token);
    }
    return token;
  }

  refreshPairingCode(ttlMs = 10 * 60 * 1000) {
    this.pairingCode = String(randomInt(100000, 1000000));
    this.pairingExpiresAt = Date.now() + ttlMs;
    this.pairingAttempts = 0;
    return this.getPairingInfo();
  }

  getPairingInfo() {
    if (!this.pairingCode || Date.now() > this.pairingExpiresAt) {
      this.pairingCode = String(randomInt(100000, 1000000));
      this.pairingExpiresAt = Date.now() + 10 * 60 * 1000;
      this.pairingAttempts = 0;
    }
    return {
      wsUrl: `ws://127.0.0.1:${this.wsPort}`,
      webUrl: `http://127.0.0.1:${this.httpPort}`,
      code: this.pairingCode,
      expiresAt: this.pairingExpiresAt,
    };
  }

  verifyToken(candidate) {
    const token = this.ensureToken();
    const expected = Buffer.from(String(token), "utf8");
    const got = Buffer.from(String(candidate || ""), "utf8");
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  start() {
    this.ensureToken();
    this.refreshPairingCode();
    this._startWebSocket();
    this._startHttp();
    return this.getPairingInfo();
  }

  _startWebSocket() {
    if (this.wss) return;
    this.wss = new WebSocketServer({
      host: "127.0.0.1",
      port: this.wsPort,
      maxPayload: 4 * 1024 * 1024,
    });
    this.wss.on("error", () => {});
    this.wss.on("connection", (ws) => {
      ws.on("message", async (raw) => {
        try {
          const msg = JSON.parse(raw.toString("utf8"));
          if (!this.verifyToken(msg.token)) {
            ws.close(4001, "Unauthorized");
            return;
          }
          ws._authed = true;
          const cmd = String(msg.command || "");
          const payload = msg.payload || {};
          const reply = await this._dispatch(cmd, payload);
          ws.send(JSON.stringify(reply));
        } catch (err) {
          ws.send(JSON.stringify({ ok: false, error: err?.message || "Invalid message" }));
        }
      });
    });
  }

  async _dispatch(cmd, payload) {
    const h = this.handlers;
    if (cmd === "status") {
      const custom = (await h.onGetHealth?.()) || {};
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const ramPercent = totalMem
        ? Math.round(((totalMem - freeMem) / totalMem) * 100)
        : 0;
      const load = os.loadavg?.()[0] || 0;
      const cpuCount = os.cpus()?.length || 1;
      const cpuPercent = Math.min(100, Math.round((load / cpuCount) * 100));
      return {
        ok: true,
        activeTask: h.isBusy?.() ? "Running" : "Idle",
        device: {
          name: os.hostname(),
          os:
            process.platform === "win32"
              ? "Windows"
              : process.platform === "darwin"
                ? "macOS"
                : "Linux",
          online: true,
          cpuPercent,
          ramPercent,
          ...custom,
        },
      };
    }
    if (cmd === "clipboard.push" && payload.content) {
      await h.onClipboardPush?.(String(payload.content));
      return { ok: true, command: cmd };
    }
    if (cmd === "desktop.launch" && payload.name) {
      await h.onLaunchApp?.(String(payload.name), payload.targetPath);
      return { ok: true, command: cmd };
    }
    if (cmd === "desktop.type" && payload.text) {
      await h.onTypeText?.(String(payload.text));
      return { ok: true, command: cmd };
    }
    if (cmd === "desktop.pointer") {
      await h.onPointer?.(payload);
      return { ok: true, command: cmd };
    }
    if (
      (cmd === "chat.send" || cmd === "voice.command") &&
      (payload.text || payload.transcript || payload.attachmentName)
    ) {
      const text = String(payload.text || payload.transcript || "");
      if (payload.conversationId) {
        this.lastConversationId = String(payload.conversationId);
      }
      if (payload.attachmentName && payload.attachmentBase64) {
        await h.onUploadFile?.(
          String(payload.attachmentName),
          Buffer.from(String(payload.attachmentBase64), "base64"),
        );
      }
      if (text) {
        h.onRunPrompt?.(text);
      } else if (payload.attachmentName) {
        this.broadcast({
          activeTask: "Idle",
          chatReply: {
            conversationId: this.lastConversationId,
            text: `Saved ${payload.attachmentName} to Documents/MidSky/Uploads.`,
          },
        });
      }
      return {
        ok: true,
        activeTask: text ? "Running" : "Idle",
      };
    }
    if (cmd === "killAll") {
      h.onKillAll?.();
      return { ok: true, command: cmd };
    }
    if (cmd === "files.list") {
      const files = (await h.onListFiles?.()) || [];
      return { ok: true, files };
    }
    if (cmd === "files.upload" && payload.name) {
      const content = payload.base64
        ? Buffer.from(String(payload.base64), "base64")
        : String(payload.content || "");
      const saved = await h.onUploadFile?.(String(payload.name), content);
      return { ok: true, file: saved };
    }
    if (cmd === "desktop.volume" && payload.level != null) {
      await h.onSetVolume?.(Number(payload.level));
      return { ok: true, command: cmd, level: Number(payload.level) };
    }
    if (cmd === "tasks.list") {
      const tasks = (await h.onListTasks?.()) || [];
      return { ok: true, tasks };
    }
    if (cmd === "desktop.stream") {
      await h.onToggleStream?.(payload.enabled !== false);
      return { ok: true, streaming: payload.enabled !== false };
    }
    if (cmd === "desktop.frame") {
      await h.onSnapFrame?.();
      return { ok: true };
    }
    if (cmd === "desktop.key" && payload.key) {
      await h.onPressKey?.(String(payload.key));
      return { ok: true, key: payload.key };
    }
    if (cmd === "files.read" && payload.id) {
      const fileData = await h.onReadFile?.(String(payload.id));
      return { ok: true, fileData };
    }
    if (cmd === "approval" && payload.id) {
      await h.onApprovalDecision?.(String(payload.id), payload.approved === true);
      return { ok: true, id: payload.id, approved: payload.approved === true };
    }
    if (cmd === "voice.audio" && payload.audioBase64) {
      if (payload.conversationId) {
        this.lastConversationId = String(payload.conversationId);
      }
      const res = await h.onVoiceAudio?.(payload);
      return { ok: true, ...(res || {}) };
    }
    return { ok: true, command: cmd };
  }

  _startHttp() {
    if (this.httpServer) return;
    this.httpServer = http.createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "POST" && req.url === "/api/pair") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 4096) req.destroy();
        });
        req.on("end", () => {
          try {
            const { code } = JSON.parse(body || "{}");
            if (Date.now() > this.pairingExpiresAt) {
              res.writeHead(401, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: false, error: "Pairing code expired" }));
              return;
            }
            if (++this.pairingAttempts > 5) {
              res.writeHead(429, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: false, error: "Too many attempts" }));
              return;
            }
            const a = Buffer.from(String(code || "").trim(), "utf8");
            const b = Buffer.from(String(this.pairingCode || ""), "utf8");
            if (a.length !== b.length || !timingSafeEqual(a, b)) {
              res.writeHead(401, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: false, error: "Invalid pairing code" }));
              return;
            }
            // One-time code exchange for long random token
            this.pairingCode = null;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                ok: true,
                token: this.ensureToken(),
                wsUrl: `ws://127.0.0.1:${this.wsPort}`,
              }),
            );
          } catch {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "Bad request" }));
          }
        });
        return;
      }

      if (req.method === "GET" && req.url?.startsWith("/api/file")) {
        const u = new URL(req.url, `http://127.0.0.1:${this.httpPort}`);
        const token = u.searchParams.get("token") || "";
        const fileId = u.searchParams.get("id") || "";
        if (!this.verifyToken(token)) {
          res.writeHead(401, { "Content-Type": "text/plain" });
          res.end("Unauthorized");
          return;
        }
        Promise.resolve(this.handlers.onReadFile?.(fileId))
          .then((fileData) => {
            if (!fileData?.base64) {
              res.writeHead(404, { "Content-Type": "text/plain" });
              res.end("File not found");
              return;
            }
            const buf = Buffer.from(fileData.base64, "base64");
            res.writeHead(200, {
              "Content-Type": fileData.mime || "application/octet-stream",
              "Content-Disposition": `attachment; filename="${path.basename(fileData.name || "file")}"`,
              "Content-Length": buf.length,
            });
            res.end(buf);
          })
          .catch(() => {
            res.writeHead(500);
            res.end("Error reading file");
          });
        return;
      }

      // Serve static MidSky Companion web bundle
      const reqPath = (req.url || "/").split("?")[0];
      const safeRel = path
        .normalize(reqPath === "/" ? "/index.html" : reqPath)
        .replace(/^(\.\.[/\\])+/, "")
        .replace(/^[/\\]+/, "");
      let filePath = path.join(this.webRoot, safeRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        if (path.extname(safeRel)) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Not found");
          return;
        }
        filePath = path.join(this.webRoot, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("MidSky Companion web build not found.");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    this.httpServer.on("error", () => {});
    this.httpServer.listen(this.httpPort, "127.0.0.1");
  }

  close() {
    this.wss?.close();
    this.wss = null;
    this.httpServer?.close();
    this.httpServer = null;
  }
}

module.exports = { CompanionServer };
