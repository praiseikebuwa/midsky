const http = require("node:http");
const https = require("node:https");
const fs = require("node:fs");
const path = require("node:path");
const { WebSocket } = require("ws");

function postJson(urlStr, body, token = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === "https:" ? https : http;
    const payload = JSON.stringify(body || {});
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data || "{}");
            if (res.statusCode >= 200 && res.statusCode < 300 && parsed.ok) {
              resolve(parsed);
            } else {
              reject(Error(parsed.error || `HTTP ${res.statusCode}`));
            }
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.setTimeout(15000, () => {
      req.destroy();
      reject(Error("Backend request timed out"));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

class BackendClient {
  constructor({ sessionPath, onCommand = null, onStatusChange = null } = {}) {
    this.sessionPath = sessionPath;
    this.onCommand = onCommand;
    this.onStatusChange = onStatusChange;
    this.session = this._loadSession();
    this.ws = null;
    this.connected = false;
    this.peers = [];
  }

  _loadSession() {
    try {
      if (this.sessionPath && fs.existsSync(this.sessionPath)) {
        return JSON.parse(fs.readFileSync(this.sessionPath, "utf8"));
      }
    } catch {}
    return null;
  }

  _saveSession(session) {
    this.session = session;
    if (!this.sessionPath) return;
    fs.mkdirSync(path.dirname(this.sessionPath), { recursive: true });
    if (session) {
      fs.writeFileSync(this.sessionPath, JSON.stringify(session, null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
    } else if (fs.existsSync(this.sessionPath)) {
      fs.unlinkSync(this.sessionPath);
    }
  }

  getStatus() {
    return {
      signedIn: !!this.session?.token,
      email: this.session?.user?.email || "",
      name: this.session?.user?.name || "",
      backendUrl: this.session?.backendUrl || "https://midsky.onrender.com",
      connected: this.connected,
      peers: this.peers,
    };
  }

  async login({ backendUrl = "https://midsky.onrender.com", email, password }) {
    const cleanUrl = String(backendUrl || "https://midsky.onrender.com").replace(
      /\/+$/,
      "",
    );
    const res = await postJson(`${cleanUrl}/api/auth/login`, {
      email,
      password,
    });
    this._saveSession({
      backendUrl: cleanUrl,
      token: res.token,
      user: res.user,
    });
    this.connect();
    return this.getStatus();
  }

  async register({
    backendUrl = "https://midsky.onrender.com",
    email,
    password,
    name,
  }) {
    const cleanUrl = String(backendUrl || "https://midsky.onrender.com").replace(
      /\/+$/,
      "",
    );
    const res = await postJson(`${cleanUrl}/api/auth/register`, {
      email,
      password,
      name,
    });
    this._saveSession({
      backendUrl: cleanUrl,
      token: res.token,
      user: res.user,
    });
    this.connect();
    return this.getStatus();
  }

  async logout() {
    const s = this.session;
    this.close();
    if (s?.token && s?.backendUrl) {
      await postJson(`${s.backendUrl}/api/auth/logout`, {}, s.token).catch(
        () => {},
      );
    }
    this._saveSession(null);
    this.onStatusChange?.(this.getStatus());
    return this.getStatus();
  }

  connect() {
    if (!this.session?.token || !this.session?.backendUrl) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;

    const wsUrl = this.session.backendUrl.replace(/^http/, "ws");
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.on("open", () => {
      this.connected = true;
      ws.send(
        JSON.stringify({
          type: "auth",
          token: this.session.token,
          role: "desktop",
        }),
      );
      this.onStatusChange?.(this.getStatus());
    });

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        if (msg.type === "room.joined" || msg.type === "room.presence") {
          this.peers = Array.isArray(msg.peers) ? msg.peers : [];
          this.onStatusChange?.(this.getStatus());
          return;
        }
        if (msg.command && this.onCommand) {
          const reply = await this.onCommand(msg.command, msg.payload || {});
          if (reply && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(reply));
          }
        }
      } catch {}
    });

    ws.on("close", () => {
      this.connected = false;
      this.peers = [];
      this.ws = null;
      this.onStatusChange?.(this.getStatus());
    });

    ws.on("error", () => {});
  }

  broadcast(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {}
    }
  }

  close() {
    this.ws?.close();
    this.ws = null;
    this.connected = false;
    this.peers = [];
  }
}

module.exports = { BackendClient };
