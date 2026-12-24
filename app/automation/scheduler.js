const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const DAY_MS = 24 * 60 * 60 * 1000;

function computeNextRunAt(
  { scheduleType, runAt, intervalMs },
  fromMs = Date.now(),
) {
  switch (scheduleType) {
    case "once":
      return Number.isFinite(runAt) ? runAt : fromMs;
    case "daily":
      return fromMs + DAY_MS;
    case "weekly":
      return fromMs + 7 * DAY_MS;
    case "monthly":
      return fromMs + 30 * DAY_MS;
    case "interval": {
      const ms = Number(intervalMs);
      if (!Number.isFinite(ms) || ms < 1000)
        throw Error("Interval must be at least 1000 ms.");
      return fromMs + ms;
    }
    default:
      throw Error(`Unsupported scheduleType: ${scheduleType}`);
  }
}

class AutomationScheduler {
  constructor(
    directory,
    { filename = "schedules.json", onNotify = null } = {},
  ) {
    this.file = path.join(directory, filename);
    this.onNotify = onNotify;
  }

  load() {
    if (!fs.existsSync(this.file)) return { tasks: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return data && Array.isArray(data.tasks) ? data : { tasks: [] };
    } catch {
      return { tasks: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  add({
    name,
    command,
    scheduleType = "daily",
    runAt = Date.now() + DAY_MS,
    intervalMs = null,
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    permissions = [],
    requiresApproval = false,
    missedRunPolicy = "run_once",
  }) {
    if (!name || !command)
      throw Error("Schedule name and command are required.");
    const nextRunAt =
      scheduleType === "once"
        ? Number(runAt)
        : Number.isFinite(runAt)
          ? runAt
          : computeNextRunAt({ scheduleType, intervalMs });
    const data = this.load();
    const task = {
      id: randomUUID().slice(0, 8),
      name: String(name).trim(),
      command: String(command).trim(),
      scheduleType,
      intervalMs,
      timeZone,
      permissions: [...permissions],
      requiresApproval: Boolean(requiresApproval),
      missedRunPolicy,
      paused: false,
      completed: false,
      waitingApproval: false,
      nextRunAt,
      history: [],
    };
    data.tasks.push(task);
    this.save(data);
    return task;
  }

  list() {
    return this.load().tasks;
  }

  pause(id) {
    const data = this.load();
    const task = data.tasks.find((t) => t.id === id);
    if (!task) throw Error(`Schedule ${id} not found.`);
    task.paused = true;
    this.save(data);
    return task;
  }

  resume(id) {
    const data = this.load();
    const task = data.tasks.find((t) => t.id === id);
    if (!task) throw Error(`Schedule ${id} not found.`);
    task.paused = false;
    this.save(data);
    return task;
  }

  remove(id) {
    const data = this.load();
    const before = data.tasks.length;
    data.tasks = data.tasks.filter((t) => t.id !== id);
    this.save(data);
    return data.tasks.length < before;
  }

  async approveAndRun(id, { approved = false, executor } = {}) {
    if (approved !== true)
      throw Error("Explicit user approval is required to run this task.");
    const data = this.load();
    const task = data.tasks.find((t) => t.id === id);
    if (!task) throw Error(`Schedule ${id} not found.`);
    task.waitingApproval = false;
    const out = executor ? await executor(task) : { ok: true };
    task.history.push({ at: Date.now(), status: "completed", approved: true });
    this.save(data);
    return out;
  }

  async tick({ now = Date.now(), executor } = {}) {
    const data = this.load();
    const ran = [];
    for (const task of data.tasks) {
      if (task.paused || task.completed || task.waitingApproval) continue;
      if (task.nextRunAt > now) continue;

      const missed = now - task.nextRunAt > DAY_MS;
      if (missed && task.missedRunPolicy === "skip") {
        task.history.push({ at: now, status: "skipped_missed" });
        task.nextRunAt = computeNextRunAt(task, now);
        continue;
      }

      if (task.requiresApproval) {
        task.waitingApproval = true;
        task.history.push({ at: now, status: "waiting_approval" });
        this.onNotify?.({
          type: "approval_needed",
          taskId: task.id,
          name: task.name,
          permissions: task.permissions,
        });
        ran.push({ id: task.id, status: "waiting_approval" });
        continue;
      }

      try {
        if (executor) await executor(task);
        task.history.push({ at: now, status: "completed" });
        ran.push({ id: task.id, status: "completed" });
      } catch (err) {
        task.history.push({
          at: now,
          status: "failed",
          error: err?.message || String(err),
        });
        this.onNotify?.({
          type: "schedule_failed",
          taskId: task.id,
          name: task.name,
          error: err?.message || String(err),
        });
        ran.push({ id: task.id, status: "failed", error: err?.message });
      }

      if (task.scheduleType === "once") {
        task.completed = true;
      } else {
        task.nextRunAt = computeNextRunAt(task, now);
      }
    }
    this.save(data);
    return ran;
  }
}

module.exports = { AutomationScheduler, computeNextRunAt };
