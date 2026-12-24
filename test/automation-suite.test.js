const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  WorkflowRecorder,
  buildWorkflowFromText,
  WorkflowRunner,
  AutomationScheduler,
} = require("../app/automation");
const { generateSigningKeyPair, auditBundle } = require("../app/marketplace");

test("WorkflowRecorder records, pauses, skips secrets, edits, previews, tests, saves, and exports", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-rec-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const rec = new WorkflowRecorder({ name: "my-flow" });
  rec.start({ expectedApp: "Chrome" });
  rec.recordStep({ action: "click", target: "Export" });
  // Sensitive step must be skipped
  const skipped = rec.recordStep({
    action: "type",
    target: "Password field",
    value: "secret123",
  });
  assert.equal(skipped.skipped, true);

  rec.pause();
  assert.throws(() => rec.recordStep({ action: "click", target: "Save" }));
  rec.resume();
  rec.recordStep({ action: "click", target: "Save" });
  rec.addDelay(1, 200);
  rec.addCondition(1, "ready === true");
  rec.addVerification(1, "file_exists");
  rec.addVariable("folder", "Reports");
  rec.rename("export-flow");
  rec.setDescription("Exports report safely");
  rec.stop();

  assert.equal(rec.getSteps().length, 2);
  const badPreview = rec.previewReplay({ currentApp: "Notepad" });
  assert.equal(badPreview.environmentChanged, true);
  assert.equal(badPreview.canAutoReplay, false);
  await assert.rejects(
    () => rec.testWorkflow({ currentApp: "Notepad" }),
    /Environment changed/,
  );

  const tested = await rec.testWorkflow({ currentApp: "Chrome" });
  assert.equal(tested.tested, true);

  assert.throws(() => rec.save(dir, { approved: false }), /approval/);
  const saved = rec.save(dir, { approved: true });
  assert.ok(fs.existsSync(saved.file));

  const { publicKey, privateKey } = generateSigningKeyPair();
  const bundle = rec.exportBundle({ privateKey });
  assert.equal(auditBundle(bundle, { publicKey }).validSignature, true);
});

test("Natural-language Workflow Builder generates visual graph, gates mutating runs, and supports dry-run", async () => {
  const wf = buildWorkflowFromText(
    "Every time I download a PDF, move it into the project folder and rename it using today's date",
  );
  assert.equal(wf.triggers[0].type, "file_download");
  assert.equal(wf.conditions[0].equals, ".pdf");
  assert.ok(wf.permissions.includes("files.write"));
  assert.ok(wf.visualGraph.nodes.length >= 3);

  const runner = new WorkflowRunner();
  const dry = await runner.run(wf, {
    dryRun: true,
    sampleData: {
      items: [
        { name: "invoice.pdf", extension: ".pdf", projectFolder: "Taxes" },
        { name: "photo.png", extension: ".png", projectFolder: "Taxes" },
      ],
    },
  });
  assert.equal(dry.status, "completed");
  assert.ok(dry.logs.some((l) => l.status === "simulated"));

  await assert.rejects(
    () => runner.run(wf, { dryRun: false, approved: false }),
    /explicit user approval/,
  );
});

test("AutomationScheduler manages schedules, missed runs, failure alerts, and approval gates", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-sched-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const alerts = [];
  const sched = new AutomationScheduler(dir, {
    onNotify: (a) => alerts.push(a),
  });

  const safeTask = sched.add({
    name: "Daily Research",
    command: "deep research AI news",
    scheduleType: "daily",
    runAt: 1000,
    requiresApproval: false,
  });
  const dangerTask = sched.add({
    name: "Weekly Cleanup",
    command: "organize downloads",
    scheduleType: "weekly",
    runAt: 1000,
    permissions: ["files.write"],
    requiresApproval: true,
  });

  sched.pause(safeTask.id);
  sched.resume(safeTask.id);

  const ran = await sched.tick({
    now: 2000,
    executor: async (task) => {
      if (task.id === safeTask.id) throw Error("Network offline");
    },
  });

  assert.ok(ran.some((r) => r.id === safeTask.id && r.status === "failed"));
  assert.ok(
    ran.some((r) => r.id === dangerTask.id && r.status === "waiting_approval"),
  );
  assert.equal(alerts.length, 2);

  await assert.rejects(
    () => sched.approveAndRun(dangerTask.id, { approved: false }),
    /approval/,
  );
  const done = await sched.approveAndRun(dangerTask.id, { approved: true });
  assert.equal(done.ok, true);
});
