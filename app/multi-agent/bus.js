const { getAgent } = require("./registry");

function enforceToolAccess(agentId, toolName) {
  const agent = getAgent(agentId);
  if (!agent.allowedTools.includes(toolName)) {
    throw Error(
      `Security violation: ${agent.name} is not permitted to use tool "${toolName}".`,
    );
  }
  return true;
}

function createMessage({
  agentId,
  taskId,
  input = null,
  output = null,
  toolUsage = [],
  status = "pending",
  error = null,
  durationMs = 0,
  timedOut = false,
}) {
  const agent = getAgent(agentId);
  return {
    agentId: agent.id,
    agentName: agent.name,
    taskId: String(taskId),
    input,
    output,
    toolUsage: Array.isArray(toolUsage) ? [...toolUsage] : [],
    status,
    error: error ? String(error) : null,
    durationMs: Number.isFinite(durationMs) ? durationMs : 0,
    timedOut: Boolean(timedOut),
    timestamp: Date.now(),
  };
}

// Prevents conflicting agents (e.g., desktop and workflow) from controlling
// the same desktop or browser session simultaneously.
class ResourceLock {
  constructor() {
    this.queues = new Map();
  }

  async acquire(resource, fn) {
    if (!resource) return fn();
    const prev = this.queues.get(resource) || Promise.resolve();
    let release;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    this.queues.set(
      resource,
      prev.then(
        () => next,
        () => next,
      ),
    );
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

module.exports = { enforceToolAccess, createMessage, ResourceLock };
