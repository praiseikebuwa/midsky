const fs = require("node:fs");
const path = require("node:path");
const { sanitizeOutput } = require("../security");

function stripMedia(val) {
  if (typeof val === "string") {
    if (val.startsWith("data:image/") || val.startsWith("data:audio/")) {
      return "[MEDIA_OMITTED]";
    }
    return val;
  }
  if (Array.isArray(val)) return val.map(stripMedia);
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) out[k] = stripMedia(v);
    return out;
  }
  return val;
}

class TaskReplayStore {
  constructor(userDataDir = null, { filename = "task-replays.json" } = {}) {
    this.file = userDataDir ? path.join(userDataDir, filename) : null;
    this.replays = [];
    if (this.file && fs.existsSync(this.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
        if (Array.isArray(parsed.replays))
          this.replays = parsed.replays.slice(-200);
      } catch {}
    }
  }

  _persist() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(
      this.file,
      JSON.stringify({ replays: this.replays.slice(-200) }, null, 2),
      { mode: 0o600 },
    );
  }

  record(entry) {
    const clean = sanitizeOutput(stripMedia(entry || {}));
    const startedAt = Number(clean.startedAt) || Date.now();
    const finishedAt = Number(clean.finishedAt) || Date.now();
    const replay = {
      taskId: String(clean.taskId || `task_${Date.now()}`),
      objective: String(clean.objective || ""),
      plan: Array.isArray(clean.plan) ? clean.plan : [],
      assignedAgents: Array.isArray(clean.assignedAgents)
        ? clean.assignedAgents
        : [],
      toolsUsed: Array.isArray(clean.toolsUsed) ? clean.toolsUsed : [],
      approvals: Array.isArray(clean.approvals) ? clean.approvals : [],
      results: clean.results ?? null,
      verification: clean.verification || { passed: false },
      errors: Array.isArray(clean.errors) ? clean.errors : [],
      outcome: String(clean.outcome || "unknown"),
      evidence: Array.isArray(clean.evidence) ? clean.evidence : [],
      startedAt,
      finishedAt,
      durationMs: Math.max(0, finishedAt - startedAt),
    };
    this.replays.push(replay);
    if (this.replays.length > 200) this.replays.shift();
    this._persist();
    return replay;
  }

  get(taskId) {
    return this.replays.find((r) => r.taskId === taskId) || null;
  }

  list({ outcome = "", limit = 50 } = {}) {
    const filtered = outcome
      ? this.replays.filter((r) => r.outcome === outcome)
      : this.replays;
    return filtered.slice(-Math.max(1, Number(limit) || 50)).reverse();
  }
}

module.exports = { TaskReplayStore };
