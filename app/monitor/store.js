const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { browserURL } = require("../browser");

const MIN_INTERVAL_MS = 60 * 1000;
const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const NOTIFICATION_METHODS = new Set(["bar", "desktop", "tts", "none"]);

class MonitorStore {
  constructor(directory, { filename = "monitors.json" } = {}) {
    this.file = path.join(directory, filename);
  }

  load() {
    if (!fs.existsSync(this.file)) return { monitors: {} };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (
        data &&
        typeof data.monitors === "object" &&
        !Array.isArray(data.monitors)
      )
        return data;
    } catch {}
    return { monitors: {} };
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const next = this.file + "." + randomUUID();
    try {
      fs.writeFileSync(next, JSON.stringify(data, null, 2), {
        mode: 0o600,
        flag: "wx",
      });
      fs.renameSync(next, this.file);
    } finally {
      fs.rmSync(next, { force: true });
    }
  }

  register({
    id = randomUUID().slice(0, 8),
    url,
    label = "",
    kind = "general",
    intervalMs = DEFAULT_INTERVAL_MS,
    notificationMethod = "bar",
    keywords = [],
    expiresAt = null,
    now = Date.now(),
  }) {
    const validUrl = browserURL(url);
    if (!validUrl) throw Error("Only https:// URLs can be monitored.");
    if (!NOTIFICATION_METHODS.has(notificationMethod))
      throw Error(`Invalid notification method: ${notificationMethod}`);
    const safeInterval = Math.max(
      MIN_INTERVAL_MS,
      Number.isFinite(intervalMs) ? intervalMs : DEFAULT_INTERVAL_MS,
    );

    const data = this.load();
    const monitor = {
      id,
      url: validUrl,
      label: String(label || new URL(validUrl).hostname).trim(),
      kind,
      intervalMs: safeInterval,
      notificationMethod,
      keywords: Array.isArray(keywords)
        ? keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
        : [],
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
      status: "active",
      createdAt: now,
      lastCheckedAt: null,
      lastHash: null,
      lastText: "",
      history: [],
    };
    data.monitors[id] = monitor;
    this.save(data);
    return monitor;
  }

  get(id) {
    return this.load().monitors[id] ?? null;
  }

  list(now = Date.now()) {
    this.expire(now);
    return Object.values(this.load().monitors);
  }

  update(id, updater) {
    const data = this.load();
    const mon = data.monitors[id];
    if (!mon) return null;
    updater(mon);
    this.save(data);
    return mon;
  }

  pause(id) {
    return this.update(id, (m) => {
      if (m.status === "active") m.status = "paused";
    });
  }

  resume(id) {
    return this.update(id, (m) => {
      if (m.status === "paused") m.status = "active";
    });
  }

  remove(id) {
    const data = this.load();
    if (!Object.hasOwn(data.monitors, id)) return false;
    delete data.monitors[id];
    this.save(data);
    return true;
  }

  expire(now = Date.now()) {
    const data = this.load();
    const expired = [];
    for (const mon of Object.values(data.monitors)) {
      if (
        mon.status !== "expired" &&
        mon.expiresAt !== null &&
        now >= mon.expiresAt
      ) {
        mon.status = "expired";
        expired.push(mon.id);
      }
    }
    if (expired.length) this.save(data);
    return expired;
  }
}

module.exports = {
  MonitorStore,
  MIN_INTERVAL_MS,
  DEFAULT_INTERVAL_MS,
  NOTIFICATION_METHODS,
};
