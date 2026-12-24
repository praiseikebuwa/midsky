class AgentAnalytics {
  constructor({ replayStore = null, eventBus = null } = {}) {
    this.replayStore = replayStore;
    this.eventBus = eventBus;
  }

  summarize() {
    const replays = this.replayStore
      ? this.replayStore.list({ limit: 200 })
      : [];
    const events = this.eventBus ? this.eventBus.history({ limit: 300 }) : [];

    const totalTasks = replays.length;
    const completedTasks = replays.filter(
      (r) => r.outcome === "completed",
    ).length;
    const failedTasks = replays.filter((r) => r.outcome === "failed").length;
    const cancelledTasks = replays.filter(
      (r) => r.outcome === "cancelled",
    ).length;

    const durations = replays.map((r) => Number(r.durationMs) || 0);
    const avgDurationMs = durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : 0;

    const verificationFailures =
      replays.filter((r) => r.verification && r.verification.passed === false)
        .length + events.filter((e) => e.type === "verification.failed").length;

    const approvalRequests = events.filter(
      (e) => e.type === "approval.requested",
    ).length;

    const toolUsage = {};
    for (const r of replays) {
      for (const tool of r.toolsUsed || []) {
        const id = typeof tool === "string" ? tool : tool?.id || "unknown";
        toolUsage[id] = (toolUsage[id] || 0) + 1;
      }
    }
    for (const e of events) {
      if (e.type === "tool.invoked" && e.payload?.toolId) {
        const id = e.payload.toolId;
        toolUsage[id] = (toolUsage[id] || 0) + 1;
      }
    }

    return {
      totalTasks,
      completedTasks,
      failedTasks,
      cancelledTasks,
      completionRate: totalTasks
        ? Number(((completedTasks / totalTasks) * 100).toFixed(1))
        : 0,
      avgDurationMs,
      verificationFailures,
      approvalRequests,
      toolUsage,
    };
  }
}

module.exports = { AgentAnalytics };
