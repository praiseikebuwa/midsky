const { randomUUID } = require("node:crypto");

const risks = ["low", "medium", "high", "critical"];
const statuses = [
  "pending",
  "waiting_approval",
  "waiting_clarification",
  "running",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "skipped",
];

function createTask({
  id = randomUUID().slice(0, 8),
  description,
  objective = "",
  dependencies = [],
  requiredTools = [],
  risk = "low",
  expectedResult = "",
  retryPolicy = {},
  verification = null,
  condition = null,
  needsApproval = false,
  needsClarification = null,
  longRunning = false,
  estimatedMs = 1000,
  run = null,
}) {
  if (typeof description !== "string" || !description.trim())
    throw Error("Task description is required.");
  if (!risks.includes(risk)) throw Error(`Invalid risk level: ${risk}`);
  return {
    id: String(id),
    description: description.trim(),
    objective: String(objective || ""),
    dependencies: Array.isArray(dependencies) ? [...dependencies] : [],
    requiredTools: Array.isArray(requiredTools) ? [...requiredTools] : [],
    risk,
    expectedResult: String(expectedResult || ""),
    status: "pending",
    retryPolicy: {
      maxRetries: Number.isInteger(retryPolicy.maxRetries)
        ? Math.max(0, retryPolicy.maxRetries)
        : 1,
      backoffMs: Number.isFinite(retryPolicy.backoffMs)
        ? Math.max(0, retryPolicy.backoffMs)
        : 50,
      attempts: 0,
    },
    cancelled: false,
    verification,
    condition,
    needsApproval:
      Boolean(needsApproval) || risk === "high" || risk === "critical",
    needsClarification,
    longRunning: Boolean(longRunning),
    estimatedMs: Number.isFinite(estimatedMs) ? Math.max(0, estimatedMs) : 1000,
    run,
    result: undefined,
    error: undefined,
    startedAt: null,
    finishedAt: null,
  };
}

function validateDag(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  if (byId.size !== tasks.length) throw Error("Duplicate task IDs in plan.");
  for (const t of tasks) {
    for (const dep of t.dependencies) {
      if (!byId.has(dep))
        throw Error(`Task ${t.id} depends on unknown task ${dep}.`);
    }
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw Error(`Cycle detected involving task ${id}.`);
    visiting.add(id);
    for (const dep of byId.get(id).dependencies) visit(dep);
    visiting.delete(id);
    visited.add(id);
  }
  for (const t of tasks) visit(t.id);
}

function createPlan({ id = randomUUID().slice(0, 8), objective, tasks }) {
  if (typeof objective !== "string" || !objective.trim())
    throw Error("Objective is required.");
  if (!Array.isArray(tasks) || !tasks.length)
    throw Error("Plan must contain at least one task.");
  const normalized = tasks.map((t) => createTask({ objective, ...t }));
  validateDag(normalized);
  return {
    id,
    objective: objective.trim(),
    tasks: normalized,
  };
}

module.exports = {
  risks,
  statuses,
  createTask,
  createPlan,
  validateDag,
};
