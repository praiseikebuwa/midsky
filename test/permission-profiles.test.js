const test = require("node:test");
const assert = require("node:assert/strict");

const {
  PERMISSION_PROFILES,
  PermissionProfileManager,
} = require("../app/core/permission-profiles");
const { createPlan, AgentOrchestrator } = require("../app/agent");
const { VoiceSessionManager, VoiceAgentBridge } = require("../app/voice");
const { setOption } = require("../app/options");

test("PermissionProfileManager enforces Standard, Smart Permission, and Turbo rules while protecting destructive/financial actions", () => {
  assert.deepEqual(PERMISSION_PROFILES, ["standard", "smart", "turbo"]);

  // Standard
  const std = new PermissionProfileManager({ profile: "standard" });
  assert.equal(std.shouldAutoApprove({ risk: "LOW", action: "read" }), true);
  assert.equal(
    std.shouldAutoApprove({
      risk: "MEDIUM",
      action: "click",
      category: "desktop",
    }),
    false,
  );
  assert.equal(
    std.shouldAutoApprove({ risk: "HIGH", action: "delete" }),
    false,
  );

  // Smart Permission
  const smart = new PermissionProfileManager({
    profile: "smart",
    trustedApps: ["vscode"],
    trustedTools: ["blender.scene"],
  });
  assert.equal(
    smart.shouldAutoApprove({
      risk: "MEDIUM",
      action: "edit",
      appName: "VSCode",
    }),
    true,
  );
  assert.equal(
    smart.shouldAutoApprove({
      risk: "MEDIUM",
      action: "click",
      appName: "UnknownApp",
    }),
    false,
  );
  // Destructive actions NEVER bypass approval even in trusted apps
  assert.equal(
    smart.shouldAutoApprove({
      risk: "MEDIUM",
      action: "delete file",
      appName: "VSCode",
    }),
    false,
  );

  // Turbo
  const turbo = new PermissionProfileManager({ profile: "turbo" });
  assert.equal(
    turbo.shouldAutoApprove({
      risk: "MEDIUM",
      action: "click",
      category: "desktop",
    }),
    true,
  );
  assert.equal(
    turbo.shouldAutoApprove({
      risk: "MEDIUM",
      action: "model",
      category: "workflows",
    }),
    true,
  );
  // Financial / destructive / external actions STILL require approval in Turbo
  assert.equal(
    turbo.shouldAutoApprove({ risk: "MEDIUM", action: "pay invoice" }),
    false,
  );
  assert.equal(
    turbo.shouldAutoApprove({ risk: "MEDIUM", action: "send email" }),
    false,
  );
  assert.equal(
    turbo.shouldAutoApprove({ risk: "HIGH", action: "delete" }),
    false,
  );

  assert.deepEqual(setOption({}, "permissionProfile", "turbo"), {
    permissionProfile: "turbo",
  });
  assert.throws(() => setOption({}, "permissionProfile", "unsafe"));
});

test("AgentOrchestrator executes Turbo multi-step workflows without prompts and prevents duplicate execution on Accept/Continue/Retry", async () => {
  const runs = { s1: 0, s2: 0, s3: 0 };
  const turbo = new PermissionProfileManager({ profile: "turbo" });

  const plan = createPlan({
    objective: "Multi-step desktop + browser + file task",
    tasks: [
      {
        id: "s1",
        description: "Open browser",
        risk: "medium",
        needsApproval: true,
        requiredTools: ["browser.navigate"],
        run: async () => {
          runs.s1 += 1;
          return "opened";
        },
      },
      {
        id: "s2",
        description: "Click filter",
        dependencies: ["s1"],
        risk: "medium",
        needsApproval: true,
        requiredTools: ["desktop.mouse"],
        run: async () => {
          runs.s2 += 1;
          return "filtered";
        },
      },
      {
        id: "s3",
        description: "delete temporary file",
        dependencies: ["s2"],
        risk: "high",
        needsApproval: true,
        requiredTools: ["files.delete"],
        run: async () => {
          runs.s3 += 1;
          return "deleted";
        },
      },
    ],
  });

  // No approve callback -> s1 and s2 auto-approve in Turbo; s3 (delete) waits for explicit Accept!
  const orch = new AgentOrchestrator({
    plan,
    profileManager: turbo,
  });

  const running = orch.run();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(runs.s1, 1);
  assert.equal(runs.s2, 1);
  assert.equal(runs.s3, 0);
  assert.equal(orch.snapshot().pendingApproval.taskId, "s3");
  assert.equal(orch.lastCheckpoint.taskId, "s2");

  // Accept s3 -> executes s3 without re-running s1 or s2!
  assert.equal(orch.acceptPendingApproval(), true);
  const snap = await running;
  assert.equal(snap.state, "completed");
  assert.deepEqual(runs, { s1: 1, s2: 1, s3: 1 });

  // Re-running plan must NOT re-execute already completed actions (idempotency guard)
  await orch.runSingleTask(plan.tasks[0]);
  assert.equal(runs.s1, 1);
});

test("AgentOrchestrator handles Pause/Continue from checkpoint, Immediate Stop, and Failed-action Retry without duplicating completed steps", async () => {
  let failSecond = true;
  const counts = { a: 0, b: 0 };
  const plan = createPlan({
    objective: "Recover failed step",
    tasks: [
      {
        id: "a",
        description: "Step A",
        run: async () => {
          counts.a += 1;
          return "A-ok";
        },
      },
      {
        id: "b",
        description: "Step B",
        dependencies: ["a"],
        retryPolicy: { maxRetries: 0 },
        run: async () => {
          counts.b += 1;
          if (failSecond) throw Error("Transient failure");
          return "B-ok";
        },
      },
    ],
  });

  const orch = new AgentOrchestrator({ plan });
  const failSnap = await orch.run();
  assert.equal(failSnap.state, "failed");
  assert.deepEqual(counts, { a: 1, b: 1 });

  // Retry ONLY failed task b -> Step A must NOT run again!
  failSecond = false;
  const okSnap = await orch.retryFailedTask("b");
  assert.equal(okSnap.state, "completed");
  assert.deepEqual(counts, { a: 1, b: 2 });

  // Immediate Stop cancels pending approval cleanly
  const stopPlan = createPlan({
    objective: "Stop during approval",
    tasks: [
      {
        id: "x",
        description: "pay vendor",
        risk: "high",
        needsApproval: true,
        run: async () => "paid",
      },
    ],
  });
  const stopOrch = new AgentOrchestrator({ plan: stopPlan });
  const p = stopOrch.run();
  await new Promise((r) => setTimeout(r, 20));
  stopOrch.stop();
  const stopSnap = await p;
  assert.equal(stopSnap.state, "cancelled");
});

test("Voice interruption during execution preserves independent listening session", async () => {
  const voice = new VoiceSessionManager({ mode: "conversation" });
  voice.start({ streaming: true });

  const bridge = new VoiceAgentBridge({
    voiceSession: voice,
    approve: async () => true,
    executeTask: async (_t, ctx) => {
      if (_t.objective?.includes("Downloads") || _t.id === "scan-downloads") {
        await new Promise((r) => {
          if (ctx.signal.aborted) return r();
          ctx.signal.addEventListener("abort", r, { once: true });
        });
      }
      return "ok";
    },
    verify: async () => ({ verified: true }),
  });

  const res1 = await bridge.handleTranscript("Organize my Downloads folder");
  await new Promise((r) => setTimeout(r, 20));
  const interrupted = await bridge.handleTranscript(
    "Do that instead open coding",
  );
  assert.equal(interrupted.action, "started_task");
  assert.equal(voice.status().micActive, true);
  await res1.promise;
  await interrupted.promise;
});
