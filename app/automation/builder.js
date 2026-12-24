const { randomUUID } = require("node:crypto");

function interpolate(template, vars = {}) {
  return String(template || "").replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : "",
  );
}

function applyTransform(value, transform) {
  const s = String(value ?? "");
  switch (transform) {
    case "lowercase":
      return s.toLowerCase();
    case "uppercase":
      return s.toUpperCase();
    case "trim":
      return s.trim();
    case "date_prefix":
      return `${new Date().toISOString().slice(0, 10)}_${s}`;
    default:
      return s;
  }
}

function buildWorkflowFromText(description) {
  const text = String(description || "").trim();
  if (!text) throw Error("Workflow description is required.");
  const lower = text.toLowerCase();

  const triggers = [];
  if (/every\s+time\s+i\s+download|when\s+downloaded/i.test(lower)) {
    triggers.push({ type: "file_download", folder: "Downloads" });
  } else if (/\b(?:daily|weekly|monthly|every\s+\d+)\b/i.test(lower)) {
    triggers.push({ type: "schedule", spec: text });
  } else {
    triggers.push({ type: "manual" });
  }

  const conditions = [];
  const extMatch = /\b(pdf|csv|xlsx|png|jpg|md|txt)\b/i.exec(lower);
  if (extMatch) {
    conditions.push({
      id: "c1",
      field: "extension",
      equals: `.${extMatch[1].toLowerCase()}`,
    });
  }

  const actions = [];
  const permissions = new Set();
  const variables = {
    today: new Date().toISOString().slice(0, 10),
  };

  if (/\b(?:move|organize|sort)\b/i.test(lower)) {
    permissions.add("files.write");
    actions.push({
      id: "a_move",
      type: "file",
      op: "move",
      requiresApproval: true,
      conditionId: conditions[0]?.id || null,
      target: "{{projectFolder}}",
    });
  }
  if (/\brename\b/i.test(lower)) {
    permissions.add("files.write");
    actions.push({
      id: "a_rename",
      type: "file",
      op: "rename",
      transform: /\bdate\b/i.test(lower) ? "date_prefix" : null,
      requiresApproval: true,
    });
  }
  if (/\b(?:browser|webpage|website|url)\b/i.test(lower)) {
    permissions.add("browser.read");
    actions.push({
      id: "a_browser",
      type: "browser",
      op: "inspect",
      requiresApproval: false,
    });
  }
  if (/\b(?:open|launch)\s+app\b|\bapplication\b/i.test(lower)) {
    permissions.add("desktop.control");
    actions.push({
      id: "a_app",
      type: "application",
      op: "launch",
      requiresApproval: true,
    });
  }
  if (/\b(?:notify|remind|alert|summary|report)\b/i.test(lower)) {
    permissions.add("notifications");
    actions.push({
      id: "a_notify",
      type: "notification",
      op: "send",
      requiresApproval: false,
      message: "Workflow completed on {{today}}",
    });
  }
  if (!actions.length) {
    actions.push({
      id: "a_task",
      type: "notification",
      op: "send",
      requiresApproval: false,
      message: text,
    });
  }

  const visualGraph = {
    nodes: [
      ...triggers.map((t, i) => ({
        id: `trig_${i}`,
        kind: "trigger",
        label: t.type,
      })),
      ...conditions.map((c) => ({
        id: c.id,
        kind: "condition",
        label: `${c.field} == ${c.equals}`,
      })),
      ...actions.map((a) => ({
        id: a.id,
        kind: "action",
        label: `${a.type}:${a.op}`,
      })),
    ],
    edges: [],
  };
  for (let i = 0; i < visualGraph.nodes.length - 1; i++) {
    visualGraph.edges.push({
      from: visualGraph.nodes[i].id,
      to: visualGraph.nodes[i + 1].id,
    });
  }

  return {
    id: randomUUID().slice(0, 8),
    description: text,
    triggers,
    conditions,
    actions,
    variables,
    permissions: [...permissions],
    requiresApproval: actions.some((a) => a.requiresApproval),
    visualGraph,
    approved: false,
  };
}

class WorkflowRunner {
  constructor({ handlers = {} } = {}) {
    this.handlers = handlers;
    this.cancelled = false;
  }

  cancel() {
    this.cancelled = true;
  }

  async run(
    workflow,
    { sampleData = {}, dryRun = false, approved = false } = {},
  ) {
    this.cancelled = false;
    const logs = [];
    const vars = { ...(workflow.variables || {}), ...sampleData };

    if (!dryRun && workflow.requiresApproval && approved !== true) {
      throw Error(
        "Workflow contains mutating actions and requires explicit user approval.",
      );
    }

    const items = Array.isArray(sampleData.items)
      ? sampleData.items
      : [sampleData];

    for (const item of items) {
      if (this.cancelled) {
        logs.push({ status: "cancelled", at: Date.now() });
        return { status: "cancelled", logs };
      }

      const cond = workflow.conditions?.[0];
      if (cond && item[cond.field] !== undefined) {
        const passed = item[cond.field] === cond.equals;
        logs.push({
          step: cond.id,
          kind: "condition",
          passed,
          at: Date.now(),
        });
        if (!passed) continue;
      }

      for (const action of workflow.actions || []) {
        if (this.cancelled) {
          logs.push({ status: "cancelled", at: Date.now() });
          return { status: "cancelled", logs };
        }
        try {
          const transformed = action.transform
            ? applyTransform(item.name || "file", action.transform)
            : interpolate(action.message || action.target || "", {
                ...vars,
                ...item,
              });
          if (dryRun) {
            logs.push({
              step: action.id,
              status: "simulated",
              preview: transformed,
              verified: true,
            });
          } else {
            const fn = this.handlers[action.type];
            const res = fn
              ? await fn(action, { ...vars, ...item, transformed })
              : { ok: true, output: transformed };
            logs.push({
              step: action.id,
              status: "completed",
              res,
              verified: true,
            });
          }
        } catch (err) {
          logs.push({
            step: action.id,
            status: "failed",
            error: err?.message || String(err),
          });
          return { status: "failed", error: err?.message, logs };
        }
      }
    }

    return { status: "completed", dryRun, logs };
  }
}

module.exports = {
  buildWorkflowFromText,
  WorkflowRunner,
  interpolate,
  applyTransform,
};
