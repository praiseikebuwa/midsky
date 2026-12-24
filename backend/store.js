const fs = require("node:fs");
const path = require("node:path");
const {
  hashPassword,
  verifyPassword,
  createSessionToken,
  normalizeEmail,
} = require("./auth");

class AccountStore {
  constructor(dataDir = path.join(__dirname, "data")) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, "accounts.json");
    this.data = { users: {}, sessions: {}, rooms: {} };
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        if (parsed && typeof parsed === "object") {
          this.data = {
            users: parsed.users || {},
            sessions: parsed.sessions || {},
            rooms: parsed.rooms || {},
          };
        }
      }
    } catch {
      this.data = { users: {}, sessions: {}, rooms: {} };
    }
  }

  _save() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  }

  register(emailRaw, password, name = "") {
    const email = normalizeEmail(emailRaw);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw Error("Enter a valid email address.");
    }
    if (String(password || "").length < 6) {
      throw Error("Password must be at least 6 characters.");
    }
    if (this.data.users[email]) {
      throw Error("An account with this email already exists.");
    }
    this.data.users[email] = {
      email,
      name: String(name || email.split("@")[0]).trim(),
      passwordHash: hashPassword(password),
      createdAt: Date.now(),
    };
    const token = createSessionToken();
    this.data.sessions[token] = { email, createdAt: Date.now() };
    this._save();
    return { token, user: { email, name: this.data.users[email].name } };
  }

  login(emailRaw, password) {
    const email = normalizeEmail(emailRaw);
    const user = this.data.users[email];
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw Error("Invalid email or password.");
    }
    const token = createSessionToken();
    this.data.sessions[token] = { email, createdAt: Date.now() };
    this._save();
    return { token, user: { email, name: user.name } };
  }

  getSession(token) {
    const session = this.data.sessions[String(token || "")];
    if (!session) return null;
    if (session.expiresAt && Date.now() > session.expiresAt) {
      delete this.data.sessions[String(token || "")];
      this._save();
      return null;
    }
    const user = this.data.users[session.email];
    if (!user) return null;
    return { email: user.email, name: user.name };
  }

  refreshSession(oldToken) {
    const session = this.data.sessions[String(oldToken || "")];
    if (!session) return null;
    if (session.expiresAt && Date.now() > session.expiresAt) {
      delete this.data.sessions[String(oldToken || "")];
      this._save();
      return null;
    }
    const user = this.data.users[session.email];
    if (!user) return null;
    const newToken = createSessionToken();
    delete this.data.sessions[String(oldToken || "")];
    this.data.sessions[newToken] = {
      email: user.email,
      createdAt: Date.now(),
      expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
    };
    this._save();
    return { token: newToken, user: { email: user.email, name: user.name } };
  }

  logout(token) {
    if (this.data.sessions[token]) {
      delete this.data.sessions[token];
      this._save();
    }
  }

  appendRoomMessage(email, message) {
    const key = normalizeEmail(email);
    if (!this.data.rooms[key]) this.data.rooms[key] = [];
    this.data.rooms[key].push(message);
    if (this.data.rooms[key].length > 200) {
      this.data.rooms[key] = this.data.rooms[key].slice(-200);
    }
    this._save();
  }

  getRoomHistory(email) {
    return this.data.rooms[normalizeEmail(email)] || [];
  }
}

module.exports = { AccountStore };
