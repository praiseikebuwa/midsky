const { ActivityTimeline } = require("../timeline");
const { sanitizeOutput } = require("../security");

const EVENT_TO_TIMELINE_TYPE = Object.freeze({
  "task.created": "user_request",
  "task.started": "agent_decision",
  "agent.assigned": "agent_decision",
  "tool.invoked": "tool_call",
  "approval.requested": "approval_request",
  "approval.granted": "approved_action",
  "approval.rejected": "rejected_action",
  "action.completed": "task_result",
  "verification.failed": "error",
  "task.interrupted": "error",
  "task.resumed": "agent_decision",
  "task.cancelled": "rejected_action",
  "integration.connected": "external_integration",
  "integration.disconnected": "external_integration",
  "permission.changed": "approved_action",
});

class ActivityAuditService {
  #unsub = null;

  constructor({ eventBus, timeline = null, userDataDir = null } = {}) {
    this.eventBus = eventBus;
    this.timeline =
      timeline || (userDataDir ? new ActivityTimeline(userDataDir) : null);
    this.records = [];
  }

  init() {
    if (this.#unsub || !this.eventBus) return;
    this.#unsub = this.eventBus.on("*", (evt) => this.handleEvent(evt));
  }

  shutdown() {
    if (this.#unsub) {
      this.#unsub();
      this.#unsub = null;
    }
  }

  handleEvent(evt) {
    if (!Object.hasOwn(EVENT_TO_TIMELINE_TYPE, evt.type)) return;
    const p = sanitizeOutput(evt.payload || {});
    const entry = {
      id: evt.id,
      type: evt.type,
      timestamp: evt.timestamp,
      taskId: String(p.taskId || ""),
      component: String(p.component || evt.source || "Core"),
      action: String(p.action || p.toolId || p.service || evt.type),
      result: String(p.result || p.status || p.reason || "ok"),
      permission: String(p.permission || "none"),
    };
    this.records.push(entry);
    if (this.records.length > 500) this.records.shift();

    if (this.timeline) {
      try {
        this.timeline.record({
          type: EVENT_TO_TIMELINE_TYPE[evt.type],
          taskId: entry.taskId,
          component: entry.component,
          action: entry.action,
          result: entry.result,
          permission: entry.permission,
          timestamp: entry.timestamp,
        });
      } catch {
        // Keep audit logging non-fatal.
      }
    }
  }

  query({ type = "", limit = 100 } = {}) {
    const rows = type
      ? this.records.filter((r) => r.type === type)
      : this.records;
    return rows.slice(-Math.max(1, Number(limit) || 100));
  }
}

module.exports = { ActivityAuditService, EVENT_TO_TIMELINE_TYPE };
