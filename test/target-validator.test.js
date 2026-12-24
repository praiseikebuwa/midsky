const test = require("node:test");
const assert = require("node:assert/strict");

const {
  evaluateTargetStability,
  TargetTracker,
} = require("../app/controls/target-validator");
const { MouseInteractionEngine } = require("../app/controls/mouse-engine");

test("evaluateTargetStability allows ordinary UI updates, scrolling, and minor <=12px shifts in the same window", () => {
  const tracker = new TargetTracker();
  tracker.lock({
    window: { id: "win-1", title: "Editor" },
    target: { id: "btn-save", name: "Save", role: "button", x: 100, y: 200 },
  });

  // Other UI elements changed, scroll happened, and button shifted by 4px
  const benign = tracker.validate({
    app: { name: "Editor" },
    window: { id: "win-1", title: "Editor" },
    controls: [
      { id: "toast-1", name: "Saved draft", role: "status", x: 20, y: 20 },
      { id: "btn-save", name: "Save", role: "button", x: 104, y: 203 },
    ],
  });
  assert.equal(benign.valid, true);
  assert.equal(benign.target.x, 104);
});

test("evaluateTargetStability pauses with meaningful explanations on window switch, missing, disabled, identity change, or large move", () => {
  const baseWin = { id: "win-1", title: "Editor" };
  const baseTarget = {
    id: "btn-save",
    name: "Save",
    role: "button",
    x: 100,
    y: 200,
  };

  // Window switched
  const winChanged = evaluateTargetStability({
    expectedWindow: baseWin,
    expectedTarget: baseTarget,
    currentScreenState: {
      window: { id: "win-2", title: "Settings" },
      controls: [],
    },
  });
  assert.equal(winChanged.valid, false);
  assert.equal(winChanged.code, "window_changed");
  assert.match(winChanged.reason, /Active window changed/);

  // Target disappeared
  const missing = evaluateTargetStability({
    expectedWindow: baseWin,
    expectedTarget: baseTarget,
    currentScreenState: { window: baseWin, controls: [] },
  });
  assert.equal(missing.valid, false);
  assert.equal(missing.code, "target_missing");
  assert.match(missing.reason, /no longer visible/);

  // Target disabled
  const disabled = evaluateTargetStability({
    expectedWindow: baseWin,
    expectedTarget: baseTarget,
    currentScreenState: {
      window: baseWin,
      controls: [{ ...baseTarget, disabled: true }],
    },
  });
  assert.equal(disabled.valid, false);
  assert.equal(disabled.code, "target_disabled");
  assert.match(disabled.reason, /disabled/);

  // Identity changed (same ID, different label)
  const idChanged = evaluateTargetStability({
    expectedWindow: baseWin,
    expectedTarget: baseTarget,
    currentScreenState: {
      window: baseWin,
      controls: [
        { id: "btn-save", name: "Delete", role: "button", x: 100, y: 200 },
      ],
    },
  });
  assert.equal(idChanged.valid, false);
  assert.equal(idChanged.code, "identity_changed");
  assert.match(idChanged.reason, /identity changed/);

  // Large displacement (> 12px)
  const movedFar = evaluateTargetStability({
    expectedWindow: baseWin,
    expectedTarget: baseTarget,
    currentScreenState: {
      window: baseWin,
      controls: [{ ...baseTarget, x: 300, y: 200 }],
    },
  });
  assert.equal(movedFar.valid, false);
  assert.equal(movedFar.code, "target_moved");
  assert.match(movedFar.reason, /moved significantly/);

  // HIGH risk action pauses if screen pixels changed unexpectedly
  const sensitive = evaluateTargetStability({
    expectedWindow: baseWin,
    expectedTarget: baseTarget,
    action: "drag",
    risk: "HIGH",
    pixelChanged: true,
    currentScreenState: {
      window: baseWin,
      controls: [baseTarget],
    },
  });
  assert.equal(sensitive.valid, false);
  assert.equal(sensitive.code, "sensitive_screen_changed");
});

test("MouseInteractionEngine completes click when target shifts <=12px during animation without false pause", async () => {
  const clicks = [];
  let shifted = false;
  const engine = new MouseInteractionEngine({
    driver: {
      move: async () => {},
      click: async (p) => clicks.push(p),
      pressing: () => false,
    },
    cursor: () => ({ x: 0, y: 0 }),
    delay: async () => {},
    getScreenState: () => ({
      app: { name: "App" },
      window: { id: "w1", title: "App" },
      controls: [
        {
          id: "btn-1",
          name: "Continue",
          role: "button",
          x: shifted ? 105 : 100,
          y: 200,
          w: 80,
          h: 32,
        },
      ],
    }),
  });

  shifted = true;
  const res = await engine.execute({
    action: "click",
    x: 140,
    y: 216,
    target: {
      id: "btn-1",
      name: "Continue",
      role: "button",
      x: 100,
      y: 200,
      w: 80,
      h: 32,
      windowId: "w1",
    },
  });
  assert.equal(res.ok, true);
  // Clicks updated center (105 + 40 = 145, 200 + 16 = 216)
  assert.deepEqual(clicks[0], { x: 145, y: 216 });
});

test("TargetTracker allows Blender viewport changes, title updates, and records diagnostic logs", () => {
  const tracker = new TargetTracker();
  tracker.lock({
    window: { title: "Blender 5.3" },
    target: {
      id: "viewport",
      name: "3D Viewport",
      role: "canvas",
      x: 100,
      y: 100,
    },
  });

  // Blender title changes as scene updates & menu/selection changes occur
  const res = tracker.validate({
    app: { name: "Blender" },
    window: { title: "Blender 5.3 - hero.blend*" },
    controls: [
      { id: "add-menu", name: "Add Mesh", role: "menu", x: 200, y: 150 },
    ],
  });
  assert.equal(res.valid, true);
  assert.equal(res.code, "expected_viewport_update");
  assert.equal(tracker.diagnostics.length, 1);
  assert.equal(tracker.diagnostics[0].code, "expected_viewport_update");

  // Genuine switch to an unrelated app still pauses with clear explanation
  const switched = tracker.validate({
    app: { name: "Notepad" },
    window: { title: "Untitled - Notepad" },
    controls: [],
  });
  assert.equal(switched.valid, false);
  assert.equal(switched.code, "window_changed");
  assert.equal(tracker.diagnostics.length, 2);
});

test("Voice + Blender scenario: delete cube, create character, add materials, rig & walk animation with Pause/Continue checkpointing", async () => {
  const { createPlan, AgentOrchestrator } = require("../app/agent");
  const {
    PermissionProfileManager,
  } = require("../app/core/permission-profiles");
  const { VoiceSessionManager } = require("../app/voice");

  const voice = new VoiceSessionManager({ mode: "conversation" });
  voice.start({ streaming: true });

  const executed = { deleteCube: 0, character: 0, materials: 0, rigWalk: 0 };
  let pauseGateResolve;
  const pauseGate = new Promise((r) => {
    pauseGateResolve = r;
  });

  const plan = createPlan({
    objective:
      "Delete the default cube, create a human character, add materials and create a walking animation.",
    tasks: [
      {
        id: "del-cube",
        description: "Delete the default cube",
        risk: "medium",
        needsApproval: true,
        run: async () => {
          executed.deleteCube += 1;
          return { deleted: "Cube" };
        },
      },
      {
        id: "create-char",
        description: "Create human character",
        dependencies: ["del-cube"],
        risk: "medium",
        needsApproval: true,
        run: async () => {
          executed.character += 1;
          return { created: "Hero" };
        },
      },
      {
        id: "add-mats",
        description: "Add procedural materials",
        dependencies: ["create-char"],
        risk: "medium",
        needsApproval: true,
        run: async (_t, ctx) => {
          await pauseGate;
          await ctx.checkpoint();
          executed.materials += 1;
          return { materials: ["Hero_ClothingMat"] };
        },
      },
      {
        id: "rig-walk",
        description: "Configure rig and create walking animation",
        dependencies: ["add-mats"],
        risk: "medium",
        needsApproval: true,
        run: async () => {
          executed.rigWalk += 1;
          return { animation: "walk" };
        },
      },
    ],
  });

  const orch = new AgentOrchestrator({
    plan,
    profileManager: new PermissionProfileManager({ profile: "turbo" }),
    approve: async () => true,
    getApp: () => "Blender",
  });

  const runPromise = orch.run();
  await new Promise((r) => setTimeout(r, 25));

  // del-cube and create-char already completed; pause before add-mats finishes
  assert.equal(executed.deleteCube, 1);
  assert.equal(executed.character, 1);
  assert.equal(orch.pause(), true);
  assert.equal(voice.status().micActive, true);
  pauseGateResolve();

  // Continue from checkpoint -> completes remaining tasks WITHOUT repeating del-cube or create-char!
  assert.equal(orch.continueFromCheckpoint(), true);
  const snap = await runPromise;
  assert.equal(snap.state, "completed");
  assert.deepEqual(executed, {
    deleteCube: 1,
    character: 1,
    materials: 1,
    rigWalk: 1,
  });
  assert.equal(voice.status().micActive, true);
});
