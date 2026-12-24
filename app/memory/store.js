const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const MEMORY_CATEGORIES = Object.freeze([
  "user_preferences",
  "frequent_apps",
  "personal_instructions",
  "project_info",
  "dev_environment",
  "reusable_workflows",
  "conversation_summaries",
  "referenced_documents",
  "approved_task_history",
  "app_preferences",
]);

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:password|passwd|secret|api[_-]?key|auth[_-]?token|access[_-]?token)\s*[:=]\s*\S+/i,
];

function containsSecret(text) {
  const value = String(text || "");
  return SECRET_PATTERNS.some((re) => re.test(value));
}

class MemoryStore {
  constructor(
    directory,
    {
      filename = "memory.json",
      cipher = null,
      restrictWindowsAcl = process.platform === "win32",
    } = {},
  ) {
    this.file = path.join(directory, filename);
    this.cipher = cipher;
    this.restrictWindowsAcl = restrictWindowsAcl;
    this.lastBackup = null;
  }

  _backupCorrupt() {
    try {
      const backup = `${this.file}.corrupt-${Date.now()}.bak`;
      fs.copyFileSync(this.file, backup);
      this.lastBackup = backup;
      return backup;
    } catch {
      return null;
    }
  }

  load() {
    if (!fs.existsSync(this.file)) return { items: [] };
    try {
      const raw = fs.readFileSync(this.file, "utf8");
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        parsed.encrypted === true &&
        typeof parsed.payload === "string"
      ) {
        if (!this.cipher?.decrypt) {
          this._backupCorrupt();
          return { items: [] };
        }
        const plain = this.cipher.decrypt(parsed.payload);
        const data = JSON.parse(plain);
        if (data && Array.isArray(data.items)) return data;
      } else if (parsed && Array.isArray(parsed.items)) {
        return parsed;
      }
      this._backupCorrupt();
    } catch {
      this._backupCorrupt();
    }
    return { items: [] };
  }

  saveAll(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const next = this.file + "." + randomUUID();
    const json = JSON.stringify(data, null, 2);
    const out = this.cipher?.encrypt
      ? JSON.stringify(
          { encrypted: true, payload: this.cipher.encrypt(json) },
          null,
          2,
        )
      : json;
    try {
      fs.writeFileSync(next, out, {
        mode: 0o600,
        flag: "wx",
      });
      fs.renameSync(next, this.file);
      if (this.restrictWindowsAcl && process.env.USERNAME) {
        execFile(
          "icacls",
          [
            this.file,
            "/inheritance:r",
            "/grant:r",
            `${process.env.USERNAME}:(R,W)`,
          ],
          { windowsHide: true },
          () => {},
        );
      }
    } finally {
      fs.rmSync(next, { force: true });
    }
  }

  save({
    category,
    key = "",
    content,
    app = "",
    tags = [],
    ttlMs = null,
    approved = false,
    now = Date.now(),
  }) {
    if (approved !== true)
      throw Error("Memory must be explicitly approved by the user.");
    if (!MEMORY_CATEGORIES.includes(category))
      throw Error(`Invalid memory category: ${category}`);
    if (typeof content !== "string" || !content.trim())
      throw Error("Memory content is required.");
    if (containsSecret(content) || containsSecret(key))
      throw Error(
        "Refused to store potential password, API key, or authentication token.",
      );

    const data = this.load();
    const item = {
      id: randomUUID().slice(0, 8),
      category,
      key: String(key || "")
        .trim()
        .toLowerCase(),
      content: content.trim(),
      app: String(app || "").trim(),
      tags: Array.isArray(tags)
        ? tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
        : [],
      createdAt: now,
      updatedAt: now,
      expiresAt: Number.isFinite(ttlMs) && ttlMs > 0 ? now + ttlMs : null,
    };
    data.items.push(item);
    this.saveAll(data);
    return item;
  }

  list({ category, now = Date.now() } = {}) {
    this.expire(now);
    const { items } = this.load();
    return category ? items.filter((i) => i.category === category) : items;
  }

  search(query, { category, limit = 10, now = Date.now() } = {}) {
    const q = String(query || "")
      .trim()
      .toLowerCase();
    const items = this.list({ category, now });
    if (!q) return items.slice(0, limit);
    return items
      .filter(
        (i) =>
          i.content.toLowerCase().includes(q) ||
          i.key.includes(q) ||
          i.app.toLowerCase().includes(q) ||
          i.tags.some((t) => t.includes(q)),
      )
      .slice(0, limit);
  }

  retrieveContext(objective, { limit = 5, now = Date.now() } = {}) {
    const tokens = String(objective || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    const items = this.list({ now });
    if (!tokens.length) return [];

    const scored = [];
    for (const item of items) {
      const haystack =
        `${item.category} ${item.key} ${item.app} ${item.tags.join(" ")} ${item.content}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) score += 1;
      }
      if (score > 0) scored.push({ item, score });
    }
    scored.sort(
      (a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt,
    );
    return scored.slice(0, limit).map((s) => s.item);
  }

  update(id, patch, now = Date.now()) {
    const data = this.load();
    const item = data.items.find((i) => i.id === id);
    if (!item) return null;
    if (patch.content !== undefined) {
      if (typeof patch.content !== "string" || !patch.content.trim())
        throw Error("Memory content is required.");
      if (containsSecret(patch.content))
        throw Error("Refused to store potential secret.");
      item.content = patch.content.trim();
    }
    if (patch.category !== undefined) {
      if (!MEMORY_CATEGORIES.includes(patch.category))
        throw Error(`Invalid memory category: ${patch.category}`);
      item.category = patch.category;
    }
    if (patch.key !== undefined) {
      if (containsSecret(patch.key))
        throw Error("Refused to store potential secret.");
      item.key = String(patch.key).trim().toLowerCase();
    }
    if (patch.app !== undefined) item.app = String(patch.app).trim();
    if (Array.isArray(patch.tags)) {
      item.tags = patch.tags
        .map((t) => String(t).trim().toLowerCase())
        .filter(Boolean);
    }
    item.updatedAt = now;
    this.saveAll(data);
    return item;
  }

  findConflicts(now = Date.now()) {
    const items = this.list({ now });
    const byKey = new Map();
    const conflicts = [];
    for (const item of items) {
      if (!item.key) continue;
      const groupKey = `${item.category}::${item.app.toLowerCase()}::${item.key}`;
      const list = byKey.get(groupKey) || [];
      list.push(item);
      byKey.set(groupKey, list);
    }
    for (const [groupKey, group] of byKey) {
      const distinct = new Set(group.map((g) => g.content));
      if (distinct.size > 1) {
        conflicts.push({
          key: groupKey,
          items: group,
        });
      }
    }
    return conflicts;
  }

  expire(now = Date.now()) {
    const data = this.load();
    const before = data.items.length;
    const kept = data.items.filter(
      (i) => i.expiresAt === null || i.expiresAt > now,
    );
    const removed = before - kept.length;
    if (removed > 0) {
      data.items = kept;
      this.saveAll(data);
    }
    return removed;
  }

  exportAll() {
    return JSON.stringify(
      { version: 1, exportedAt: Date.now(), items: this.list() },
      null,
      2,
    );
  }

  importAll(raw, { approved = false, now = Date.now() } = {}) {
    if (approved !== true)
      throw Error("Importing memories requires explicit user approval.");
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const incoming = Array.isArray(parsed) ? parsed : parsed?.items;
    if (!Array.isArray(incoming)) throw Error("Invalid memory export format.");

    let added = 0;
    for (const entry of incoming) {
      this.save({
        category: entry.category,
        key: entry.key,
        content: entry.content,
        app: entry.app,
        tags: entry.tags,
        ttlMs:
          entry.expiresAt && entry.expiresAt > now
            ? entry.expiresAt - now
            : null,
        approved: true,
        now,
      });
      added++;
    }
    return added;
  }

  remove(id) {
    const data = this.load();
    const before = data.items.length;
    data.items = data.items.filter((i) => i.id !== id);
    if (data.items.length === before) return false;
    this.saveAll(data);
    return true;
  }

  clear() {
    this.saveAll({ items: [] });
  }
}

module.exports = { MEMORY_CATEGORIES, MemoryStore, containsSecret };
