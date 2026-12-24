const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { containsSecret } = require("./memory/store");

const TIMELINE_TYPES = new Set([
  "user_request",
  "agent_decision",
  "tool_call",
  "approval_request",
  "approved_action",
  "rejected_action",
  "task_result",
  "error",
  "workflow_execution",
  "external_integration",
]);

function sanitizeTimelineText(val) {
  const s = String(val || "");
  if (s.startsWith("data:image/") || s.startsWith("data:audio/")) {
    return "[MEDIA_OMITTED]";
  }
  return containsSecret(s) ? "[REDACTED_SECRET]" : s.slice(0, 300);
}

class ActivityTimeline {
  constructor(
    directory,
    { filename = "activity-timeline.json", maxEntries = 500 } = {},
  ) {
    this.file = path.join(directory, filename);
    this.maxEntries = maxEntries;
  }

  load() {
    if (!fs.existsSync(this.file)) return { events: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return data && Array.isArray(data.events) ? data : { events: [] };
    } catch {
      return { events: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  record({
    type = "user_request",
    taskId = "",
    component = "MidSky",
    action = "",
    result = "",
    permission = "none",
    timestamp = Date.now(),
  }) {
    const safeType = TIMELINE_TYPES.has(type) ? type : "user_request";
    const entry = {
      id: randomUUID().slice(0, 8),
      timestamp,
      type: safeType,
      taskId: String(taskId || ""),
      component: String(component || "MidSky"),
      action: sanitizeTimelineText(action),
      result: sanitizeTimelineText(result),
      permission: String(permission || "none"),
    };
    const data = this.load();
    data.events.push(entry);
    if (data.events.length > this.maxEntries) {
      data.events = data.events.slice(-this.maxEntries);
    }
    this.save(data);
    return entry;
  }

  query({
    type = "",
    component = "",
    taskId = "",
    search = "",
    limit = 100,
  } = {}) {
    const q = String(search || "")
      .trim()
      .toLowerCase();
    return this.load()
      .events.filter((e) => {
        if (type && e.type !== type) return false;
        if (component && e.component.toLowerCase() !== component.toLowerCase())
          return false;
        if (taskId && e.taskId !== taskId) return false;
        if (q) {
          const hay =
            `${e.action} ${e.result} ${e.component} ${e.permission} ${e.type}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(-limit)
      .reverse();
  }

  exportJson() {
    return JSON.stringify(this.load().events, null, 2);
  }

  exportMarkdown() {
    return this.load()
      .events.map(
        (e) =>
          `- [${new Date(e.timestamp).toISOString()}] **${e.type}** (${e.component}) — ${e.action} → ${e.result} _(perm: ${e.permission})_`,
      )
      .join("\n");
  }

  clear() {
    this.save({ events: [] });
  }
}

module.exports = { ActivityTimeline, TIMELINE_TYPES };
