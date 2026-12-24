const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

class ReminderStore {
  constructor(directory, { filename = "reminders.json" } = {}) {
    this.file = path.join(directory, filename);
  }

  load() {
    if (!fs.existsSync(this.file)) return { items: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return data && Array.isArray(data.items) ? data : { items: [] };
    } catch {
      return { items: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  add({ text, dueAt, repeatMs = null }) {
    const clean = String(text || "").trim();
    if (!clean) throw Error("Reminder text is required.");
    if (!Number.isFinite(dueAt))
      throw Error("Valid dueAt timestamp is required.");
    const data = this.load();
    const item = {
      id: randomUUID().slice(0, 8),
      text: clean,
      dueAt,
      repeatMs: Number.isFinite(repeatMs) && repeatMs > 0 ? repeatMs : null,
      fired: false,
      createdAt: Date.now(),
    };
    data.items.push(item);
    this.save(data);
    return item;
  }

  list() {
    return this.load().items.filter((i) => !i.fired || i.repeatMs);
  }

  cancel(id) {
    const data = this.load();
    const before = data.items.length;
    data.items = data.items.filter((i) => i.id !== id);
    this.save(data);
    return data.items.length < before;
  }

  due(now = Date.now()) {
    const data = this.load();
    const ready = [];
    let changed = false;
    for (const item of data.items) {
      if (!item.fired && item.dueAt <= now) {
        ready.push({ ...item });
        if (item.repeatMs) {
          item.dueAt = now + item.repeatMs;
        } else {
          item.fired = true;
        }
        changed = true;
      }
    }
    if (changed) this.save(data);
    return ready;
  }
}

function parseReminderCommand(input, now = Date.now()) {
  const trimmed = String(input || "").trim();
  const inMatch =
    /^remind\s+me\s+in\s+(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\s+(?:to\s+)?([\s\S]+)$/i.exec(
      trimmed,
    );
  if (inMatch) {
    const amount = Number(inMatch[1]);
    const unit = inMatch[2].toLowerCase();
    const mult = unit.startsWith("h")
      ? 3_600_000
      : unit.startsWith("m")
        ? 60_000
        : 1_000;
    return {
      action: "add",
      dueAt: now + amount * mult,
      text: inMatch[3].trim(),
    };
  }
  if (/^(?:list\s+)?reminders$/i.test(trimmed)) return { action: "list" };
  const cancelMatch = /^cancel\s+reminder\s+([a-z0-9-]+)$/i.exec(trimmed);
  if (cancelMatch) return { action: "cancel", id: cancelMatch[1] };
  return null;
}

module.exports = { ReminderStore, parseReminderCommand };
