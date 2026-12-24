const { createPlan, AgentOrchestrator } = require("../agent");
const { getAgent, listAgents } = require("./registry");
const { enforceToolAccess, createMessage, ResourceLock } = require("./bus");

function evaluateSecurity(task, agent) {
  const mutatingTools = task.requiredTools.filter(
    (t) =>
      t.startsWith("desktop:") ||
      t.startsWith("browser:") ||
      t.startsWith("file:organize") ||
      t.startsWith("file:write") ||
      t.startsWith("code:edit") ||
      t.startsWith("workflow:run"),
  );
  const requiresApproval =
    task.needsApproval ||
    task.risk === "high" ||
    task.risk === "critical" ||
    mutatingTools.length > 0;
  return {
    agentId: agent.id,
    taskId: task.id,
    risk: task.risk,
    mutatingTools,
    requiresApproval,
    // Agents can NEVER approve their own actions.
    selfApproved: false,
  };
}

function detectContradictions(messages) {
  const contradictions = [];
  const findings = new Map();
  for (const msg of messages) {
    if (
      msg.status !== "completed" ||
      !msg.output ||
      typeof msg.output !== "object"
    )
      continue;
    if (
      typeof msg.output.topic === "string" &&
      msg.output.claim !== undefined
    ) {
      const prev = findings.get(msg.output.topic);
      if (
        prev &&
        JSON.stringify(prev.claim) !== JSON.stringify(msg.output.claim)
      ) {
        contradictions.push({
          topic: msg.output.topic,
          agents: [prev.agentId, msg.agentId],
          values: [prev.claim, msg.output.claim],
        });
      } else {
        findings.set(msg.output.topic, {
          agentId: msg.agentId,
          claim: msg.output.claim,
        });
      }
    }
  }
  return contradictions;
}

function defaultSubtasks(objective) {
  const lower = objective.toLowerCase();
  if (/\borganize\b.*\bdownloads\b/.test(lower)) {
    return [
      {
        id: "file-scan",
        agentId: "file",
        description: "Scan Downloads folder for unorganized files",
        requiredTools: ["file:search"],
        risk: "low",
        expectedResult: "Categorized move plan",
      },
      {
        id: "file-organize",
        agentId: "file",
        description: "Organize Downloads into category subfolders",
        dependencies: ["file-scan"],
        requiredTools: ["file:organize"],
        risk: "medium",
        needsApproval: true,
        expectedResult: "Organized Downloads folder",
      },
    ];
  }
  if (/\b(research|compare|report|spreadsheet|data|csv|json)\b/.test(lower)) {
    const wantsData = /\b(spreadsheet|csv|json|data|excel)\b/.test(lower);
    return [
      {
        id: "memory-ctx",
        agentId: "memory",
        description: "Retrieve user-approved context and preferences",
        requiredTools: ["memory:search"],
        risk: "low",
      },
      {
        id: "research-web",
        agentId: "research",
        description: "Investigate topic and compare sources",
        requiredTools: ["search:web", "summarize"],
        risk: "low",
      },
      ...(wantsData
        ? [
            {
              id: "data-analyze",
              agentId: "data",
              description: "Structure comparison dataset",
              dependencies: ["research-web"],
              requiredTools: ["data:stats", "data:export_csv"],
              risk: "low",
            },
          ]
        : []),
      {
        id: "write-output",
        agentId: "writing",
        description: "Prepare final written report",
        dependencies: wantsData
          ? ["memory-ctx", "research-web", "data-analyze"]
          : ["memory-ctx", "research-web"],
        requiredTools: ["write:report"],
        risk: "medium",
        needsApproval: true,
      },
    ];
  }
  if (/\b(code|bug|fix|project|test)\b/.test(lower)) {
    return [
      {
        id: "code-inspect",
        agentId: "coding",
        description: "Inspect project files and run existing tests",
        requiredTools: ["code:read", "code:test"],
        risk: "low",
      },
      {
        id: "code-fix",
        agentId: "coding",
        description: "Apply approved fixes and re-run tests",
        dependencies: ["code-inspect"],
        requiredTools: ["code:edit", "code:test"],
        risk: "high",
        needsApproval: true,
      },
    ];
  }
  return [
    {
      id: "vision-check",
      agentId: "vision",
      description: "Inspect current screen and UI context",
      requiredTools: ["vision:inspect"],
      risk: "low",
    },
    {
      id: "desktop-act",
      agentId: "desktop",
      description: "Execute approved desktop steps",
      dependencies: ["vision-check"],
      requiredTools: ["desktop:open"],
      risk: "medium",
      needsApproval: true,
    },
  ];
}

class SupervisorAgent {
  constructor({
    handlers = {},
    approve,
    planBuilder,
    memoryStore,
    onUpdate,
    concurrency = 4,
  } = {}) {
    this.handlers = handlers;
    this.approve = approve;
    this.planBuilder = planBuilder;
    this.memoryStore = memoryStore;
    this.onUpdate = onUpdate;
    this.concurrency = concurrency;
    this.locks = new ResourceLock();
    this.messages = [];
    this.orchestrator = null;
    this.lastResult = null;
  }

  async runObjective(objective) {
    this.messages = [];
    const memoryContext = this.memoryStore
      ? this.memoryStore.retrieveContext(objective, { limit: 5 })
      : [];
    const specs =
      typeof this.planBuilder === "function"
        ? await this.planBuilder(objective, memoryContext)
        : defaultSubtasks(objective);

    const agentByTask = new Map();
    const tasks = specs.map((spec) => {
      const agent = getAgent(spec.agentId || "desktop");
      for (const tool of spec.requiredTools || []) {
        enforceToolAccess(agent.id, tool);
      }
      const secEval = evaluateSecurity(spec, agent);
      agentByTask.set(spec.id, agent);
      return {
        ...spec,
        needsApproval: secEval.requiresApproval,
        run: async (task, context) => {
          const timeoutMs = spec.timeoutMs ?? agent.timeoutMs;
          const started = Date.now();
          const toolUsed = [...(task.requiredTools || [])];
          for (const t of toolUsed) enforceToolAccess(agent.id, t);

          const exec = async () => {
            const handler = this.handlers[agent.id] || spec.run;
            if (typeof handler !== "function") {
              if (agent.id === "memory" && this.memoryStore) {
                return {
                  agent: "memory",
                  items: this.memoryStore.retrieveContext(objective, {
                    limit: 5,
                  }),
                };
              }
              return { agent: agent.id, summary: task.description };
            }
            let timer;
            try {
              return await Promise.race([
                handler(task, context),
                new Promise((_, reject) => {
                  timer = setTimeout(
                    () =>
                      reject(
                        Object.assign(Error("Agent timed out."), {
                          timedOut: true,
                        }),
                      ),
                    timeoutMs,
                  );
                }),
              ]);
            } finally {
              clearTimeout(timer);
            }
          };

          try {
            const output = await this.locks.acquire(
              agent.exclusiveResource,
              exec,
            );
            this.messages.push(
              createMessage({
                agentId: agent.id,
                taskId: task.id,
                input: { description: task.description, tools: toolUsed },
                output,
                toolUsage: toolUsed,
                status: "completed",
                durationMs: Date.now() - started,
              }),
            );
            return output;
          } catch (error) {
            this.messages.push(
              createMessage({
                agentId: agent.id,
                taskId: task.id,
                input: { description: task.description, tools: toolUsed },
                toolUsage: toolUsed,
                status: "failed",
                error: error?.message || "Agent failed.",
                durationMs: Date.now() - started,
                timedOut: Boolean(error?.timedOut),
              }),
            );
            throw error;
          }
        },
      };
    });

    const plan = createPlan({ objective, tasks });
    this.orchestrator = new AgentOrchestrator({
      plan,
      concurrency: this.concurrency,
      approve: async (task, signal) => {
        // Independent security check — agents never self-approve.
        if (typeof this.approve !== "function") return false;
        return (await this.approve(task, signal)) === true;
      },
      onUpdate: (snap) => {
        this.onUpdate?.(this.boardState(snap, agentByTask));
      },
    });

    const finalSnap = await this.orchestrator.run();
    const contradictions = detectContradictions(this.messages);
    this.lastResult = {
      ...this.boardState(finalSnap, agentByTask),
      contradictions,
      messages: [...this.messages],
    };
    this.onUpdate?.(this.lastResult);
    return this.lastResult;
  }

  boardState(snap, agentByTask) {
    const activeAgentIds = new Set(
      snap.pendingTasks
        .filter((t) => t.status === "running")
        .map((t) => agentByTask.get(t.id)?.id)
        .filter(Boolean),
    );
    return {
      ...snap,
      agents: listAgents().map((a) => ({
        id: a.id,
        name: a.name,
        active: activeAgentIds.has(a.id),
        allowedTools: a.allowedTools,
      })),
      tasks: this.orchestrator.plan.tasks.map((t) => ({
        id: t.id,
        description: t.description,
        agentId: agentByTask.get(t.id)?.id || "supervisor",
        agentName: agentByTask.get(t.id)?.name || "Supervisor Agent",
        status: t.status,
        risk: t.risk,
        dependencies: t.dependencies,
        error: t.error || null,
      })),
      messages: [...this.messages],
    };
  }

  pause() {
    return this.orchestrator?.pause() ?? false;
  }
  resume() {
    return this.orchestrator?.resume() ?? false;
  }
  stop() {
    this.orchestrator?.stop();
  }
}

module.exports = {
  SupervisorAgent,
  evaluateSecurity,
  detectContradictions,
  defaultSubtasks,
};
