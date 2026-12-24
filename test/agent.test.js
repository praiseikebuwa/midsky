const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  createPlan,
  agentCommand,
  planObjective,
  verifyTask,
  AgentOrchestrator,
} = require("../app/agent");

test("createPlan validates DAG dependencies and rejects cycles or missing IDs", () => {
  assert.throws(
    () =>
      createPlan({
        objective: "Cycle",
        tasks: [
          { id: "a", description: "A", dependencies: ["b"] },
          { id: "b", description: "B", dependencies: ["a"] },
        ],
      }),
    /Cycle detected/,
  );
  assert.throws(
    () =>
      createPlan({
        objective: "Missing",
        tasks: [{ id: "a", description: "A", dependencies: ["nope"] }],
      }),
    /unknown task/,
  );
});

test("agentCommand and planObjective parse objectives and control commands", async () => {
  assert.deepEqual(agentCommand("agent Organize my Downloads folder."), {
    action: "start",
    objective: "Organize my Downloads folder",
  });
  assert.deepEqual(agentCommand("agent status"), { action: "status" });
  assert.deepEqual(agentCommand("agent pause"), { action: "pause" });
  assert.deepEqual(agentCommand("agent resume"), { action: "resume" });
  assert.deepEqual(agentCommand("agent cancel task t1"), {
    action: "cancel_task",
    taskId: "t1",
  });
  assert.deepEqual(agentCommand("agent cancel"), { action: "cancel_all" });
  assert.deepEqual(agentCommand("agent clarify Use CSV"), {
    action: "clarify",
    answer: "Use CSV",
  });

  const dlPlan = await planObjective("Organize my Downloads folder.");
  assert.equal(dlPlan.tasks.length, 2);
  assert.equal(dlPlan.tasks[1].needsApproval, true);

  const researchPlan = await planObjective(
    "Open my browser, research these companies, compare their services, and prepare a spreadsheet.",
  );
  assert.equal(researchPlan.tasks.length, 3);
  assert.deepEqual(researchPlan.tasks[2].dependencies, [
    "gather-local",
    "gather-web",
  ]);
});

test("AgentOrchestrator runs parallel tasks, sequential dependencies, and conditional skips", async () => {
  const order = [];
  const plan = createPlan({
    objective: "Parallel + sequential + conditional",
    tasks: [
      {
        id: "p1",
        description: "Parallel 1",
        run: async () => {
          order.push("p1");
          return "r1";
        },
      },
      {
        id: "p2",
        description: "Parallel 2",
        run: async () => {
          order.push("p2");
          return "r2";
        },
      },
      {
        id: "seq",
        description: "Sequential merge",
        dependencies: ["p1", "p2"],
        run: async () => {
          order.push("seq");
          return "done";
        },
      },
      {
        id: "cond-skip",
        description: "Skipped conditional",
        dependencies: ["seq"],
        condition: () => false,
        run: async () => {
          order.push("should-not-run");
        },
      },
    ],
  });

  const updates = [];
  const orchestrator = new AgentOrchestrator({
    plan,
    onUpdate: (snap) => updates.push(snap),
  });
  const final = await orchestrator.run();
  assert.equal(final.state, "completed");
  assert.equal(final.completedTasks.length, 3);
  assert.equal(order[2], "seq");
  assert.ok(!order.includes("should-not-run"));
  assert.equal(plan.tasks[3].status, "skipped");
  assert.ok(updates.length >= 4);
});

test("AgentOrchestrator enforces independent verification and retries", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-agent-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reportFile = path.join(dir, "report.md");

  let attempts = 0;
  const plan = createPlan({
    objective: "Verify report file",
    tasks: [
      {
        id: "write-report",
        description: "Write report",
        retryPolicy: { maxRetries: 1, backoffMs: 5 },
        verification: { type: "file_readable", target: reportFile },
        run: async () => {
          attempts++;
          // First attempt returns success without creating the file -> verifier must fail it!
          if (attempts === 2) fs.writeFileSync(reportFile, "# Report\nOK");
          return "ok";
        },
      },
    ],
  });

  const orchestrator = new AgentOrchestrator({ plan });
  const snap = await orchestrator.run();
  assert.equal(attempts, 2);
  assert.equal(snap.state, "completed");

  // Missing file fails verification and marks task failed.
  const missingCheck = await verifyTask({
    verification: { type: "folder_exists", target: path.join(dir, "missing") },
  });
  assert.equal(missingCheck.verified, false);
});

test("AgentOrchestrator enforces approval, clarification, pause/resume, takeover, and task cancellation", async () => {
  let rejectedRan = false;
  const rejectedPlan = createPlan({
    objective: "Approval gate",
    tasks: [
      {
        id: "risky",
        description: "Risky step",
        risk: "high",
        run: async () => {
          rejectedRan = true;
        },
      },
    ],
  });
  const denied = new AgentOrchestrator({
    plan: rejectedPlan,
    approve: async () => false,
  });
  const deniedSnap = await denied.run();
  assert.equal(rejectedRan, false);
  assert.equal(deniedSnap.cancelledTasks.length, 1);

  const clarifyPlan = createPlan({
    objective: "Clarification + pause + cancel",
    tasks: [
      {
        id: "ask",
        description: "Ask user",
        needsClarification: "Which format?",
        run: async (_task, ctx) => ctx.clarifications.get("ask"),
      },
      {
        id: "work",
        description: "Do work",
        dependencies: ["ask"],
        run: async (_task, ctx) => {
          await ctx.checkpoint();
          return "finished";
        },
      },
      {
        id: "cancel-me",
        description: "Optional step",
        dependencies: ["ask"],
        run: async () => "should-not-complete",
      },
    ],
  });
  const orch = new AgentOrchestrator({ plan: clarifyPlan });
  const running = orch.run();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(orch.snapshot().pendingTasks[0].status, "waiting_clarification");
  assert.equal(orch.cancelTask("cancel-me"), true);
  assert.equal(orch.provideClarification("Markdown", "ask"), true);
  const snap = await running;
  assert.equal(snap.completedTasks.length, 2);
  assert.equal(snap.cancelledTasks.length, 1);

  // Takeover pauses immediately and resume continues.
  const longPlan = createPlan({
    objective: "Takeover test",
    tasks: [
      {
        id: "t1",
        description: "Step 1",
        run: async () => {
          orch2.takeover();
          return "ok";
        },
      },
      {
        id: "t2",
        description: "Step 2",
        dependencies: ["t1"],
        run: async () => "ok2",
      },
    ],
  });
  const orch2 = new AgentOrchestrator({ plan: longPlan });
  const p2 = orch2.run();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(orch2.snapshot().state, "paused");
  assert.equal(orch2.snapshot().takenOver, true);
  assert.equal(orch2.resume(), true);
  const snap2 = await p2;
  assert.equal(snap2.state, "completed");
});

test("AgentOrchestrator completes consecutive mouse/keyboard actions across expected screen changes and diagnoses failures safely", async () => {
  let screenStep = 0;
  const plan = createPlan({
    objective: "Open settings, type value, and save",
    tasks: [
      {
        id: "click-menu",
        description: "Click Settings button",
        run: async (_task, ctx) => {
          ctx.reevaluateScreen(
            { window: { id: "app-1", title: "Main" }, step: 0 },
            { expectedChange: true },
          );
          screenStep = 1;
          ctx.recordAction({ tool: "desktop.mouse", action: "click" });
          return { clicked: "Settings" };
        },
      },
      {
        id: "type-val",
        description: "Type configuration value",
        dependencies: ["click-menu"],
        run: async (_task, ctx) => {
          assert.equal(ctx.executionContext.originalWindow.id, "app-1");
          assert.equal(screenStep, 1);
          screenStep = 2;
          ctx.recordAction({ tool: "desktop.keyboard", action: "type" });
          return { typed: "20%" };
        },
      },
      {
        id: "click-save",
        description: "Click Save",
        dependencies: ["type-val"],
        needsApproval: true,
        run: async (_task, ctx) => {
          ctx.recordAction({ tool: "desktop.mouse", action: "click" });
          return { saved: true };
        },
        verification: async ({ result }) => ({
          verified: result?.saved === true,
          detail: "Saved confirmed",
        }),
      },
    ],
  });

  const orch = new AgentOrchestrator({
    plan,
    approve: async () => true,
    getScreen: () => ({
      window: { id: "app-1", title: "Main" },
      step: screenStep,
    }),
  });

  const snap = await orch.run();
  assert.equal(snap.state, "completed");
  assert.equal(snap.completedTasks.length, 3);
  assert.ok(snap.actionHistoryCount >= 6);

  // Failure triggers safe diagnosis rather than silent abandonment
  const failPlan = createPlan({
    objective: "Diagnose failure",
    tasks: [
      {
        id: "f1",
        description: "Click missing target",
        retryPolicy: { maxRetries: 0 },
        run: async () => {
          throw Error('Target "Export" is no longer visible on screen.');
        },
      },
    ],
  });
  const failOrch = new AgentOrchestrator({ plan: failPlan });
  const failSnap = await failOrch.run();
  assert.equal(failSnap.state, "failed");
  assert.equal(failPlan.tasks[0].diagnosis.category, "target_changed");
  assert.equal(failPlan.tasks[0].diagnosis.recoverable, true);
});
