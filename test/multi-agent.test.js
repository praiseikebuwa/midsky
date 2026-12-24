const test = require("node:test");
const assert = require("node:assert/strict");
const {
  listAgents,
  enforceToolAccess,
  ResourceLock,
  SupervisorAgent,
  evaluateSecurity,
  detectContradictions,
} = require("../app/multi-agent");

test("all 15 specialized agents are registered with least-privilege tools", () => {
  const all = listAgents();
  assert.equal(all.length, 15);
  const ids = new Set(all.map((a) => a.id));
  for (const required of [
    "supervisor",
    "research",
    "browser",
    "desktop",
    "vision",
    "coding",
    "file",
    "writing",
    "data",
    "memory",
    "workflow",
    "security",
  ])
    assert.ok(ids.has(required), `missing agent ${required}`);

  assert.throws(
    () => enforceToolAccess("research", "desktop:click"),
    /not permitted/,
  );
  assert.throws(
    () => enforceToolAccess("writing", "code:edit"),
    /not permitted/,
  );
  assert.equal(enforceToolAccess("security", "security:evaluate"), true);
});

test("security evaluation prevents self-approval and gates mutating tools", () => {
  const evalResult = evaluateSecurity(
    { id: "t1", requiredTools: ["desktop:click"], risk: "low" },
    { id: "desktop" },
  );
  assert.equal(evalResult.requiresApproval, true);
  assert.equal(evalResult.selfApproved, false);
});

test("ResourceLock serializes conflicting desktop agents while allowing parallel research", async () => {
  const lock = new ResourceLock();
  let activeDesktop = 0;
  let maxDesktop = 0;

  await Promise.all([
    lock.acquire("desktop", async () => {
      activeDesktop++;
      maxDesktop = Math.max(maxDesktop, activeDesktop);
      await new Promise((r) => setTimeout(r, 20));
      activeDesktop--;
    }),
    lock.acquire("desktop", async () => {
      activeDesktop++;
      maxDesktop = Math.max(maxDesktop, activeDesktop);
      await new Promise((r) => setTimeout(r, 20));
      activeDesktop--;
    }),
  ]);
  assert.equal(maxDesktop, 1);
});

test("SupervisorAgent coordinates agents, detects contradictions, and handles timeouts", async () => {
  const supervisor = new SupervisorAgent({
    approve: async () => true,
    planBuilder: async () => [
      {
        id: "r1",
        agentId: "research",
        description: "Research claim A",
        requiredTools: ["search:web"],
        risk: "low",
      },
      {
        id: "m1",
        agentId: "memory",
        description: "Memory claim B",
        requiredTools: ["memory:search"],
        risk: "low",
      },
      {
        id: "w1",
        agentId: "writing",
        description: "Draft summary",
        dependencies: ["r1", "m1"],
        requiredTools: ["write:report"],
        risk: "medium",
      },
    ],
    handlers: {
      research: async () => ({ topic: "price", claim: "$999" }),
      memory: async () => ({ topic: "price", claim: "$1199" }),
      writing: async () => ({ summary: "Done" }),
    },
  });

  const result = await supervisor.runObjective("Research and compare pricing");
  assert.equal(result.state, "completed");
  assert.equal(result.messages.length, 3);
  assert.equal(result.contradictions.length, 1);
  assert.equal(result.contradictions[0].topic, "price");

  // Timeout tracking on slow agent
  const timeoutSup = new SupervisorAgent({
    planBuilder: async () => [
      {
        id: "slow",
        agentId: "research",
        description: "Slow search",
        requiredTools: ["search:web"],
        risk: "low",
        timeoutMs: 15,
        retryPolicy: { maxRetries: 0 },
      },
    ],
    handlers: {
      research: async () => new Promise((r) => setTimeout(r, 100)),
    },
  });
  const timedOutResult = await timeoutSup.runObjective("Slow research");
  assert.equal(timedOutResult.state, "failed");
  assert.equal(timedOutResult.messages[0].timedOut, true);
  assert.equal(detectContradictions([]).length, 0);
});
