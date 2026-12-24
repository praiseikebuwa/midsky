const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  PersistentStore,
  PersistentRunner,
  canAutoResume,
} = require("../app/persistent");

test("PersistentStore persists jobs, checkpoints, history, logs, ownership, and expiration", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-persist-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const store = new PersistentStore(dir);
  const job = store.createJob({
    id: "job-1",
    objective: "Prepare quarterly report",
    ttlMs: 1000,
    now: 5000,
    tasks: [
      { id: "t1", description: "Read data", risk: "low", mutates: false },
      {
        id: "t2",
        description: "Send report",
        dependencies: ["t1"],
        risk: "high",
        actionKind: "message",
      },
    ],
  });
  assert.equal(job.owner.pid, process.pid);
  store.saveCheckpoint(
    "job-1",
    "t1",
    { row: 42, summary: "Read 42 rows" },
    5100,
  );
  store.appendLog(
    "job-1",
    { level: "info", taskId: "t1", message: "Checkpoint saved" },
    5100,
  );

  const reloaded = new PersistentStore(dir).getJob("job-1");
  assert.equal(reloaded.tasks[0].checkpoint.row, 42);
  assert.ok(reloaded.history.some((h) => h.event === "checkpoint"));
  assert.ok(reloaded.logs.some((l) => l.message === "Checkpoint saved"));

  // Expiration
  assert.deepEqual(store.expireJobs(6500), ["job-1"]);
  assert.equal(store.getJob("job-1").status, "expired");
});

test("Crash recovery identifies interrupted tasks, asks before dangerous actions, and verifies uncertain state", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-recover-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const store = new PersistentStore(dir);
  store.createJob({
    id: "crash-1",
    objective: "Submit form after research",
    owner: { pid: 999999, sessionId: "old-session" },
    tasks: [
      { id: "t1", description: "Gather info", risk: "low", mutates: false },
      {
        id: "t2",
        description: "Submit order form",
        dependencies: ["t1"],
        risk: "high",
        mutates: true,
        actionKind: "form",
      },
    ],
  });
  // Simulate crash mid-flight during t1.
  store.updateJob("crash-1", (j) => {
    j.tasks[0].status = "running";
  });

  const runner = new PersistentRunner({
    store,
    sessionId: "new-session",
    backoffMs: 5,
  });
  const interrupted = runner.inspectInterrupted();
  assert.equal(interrupted.length, 1);
  assert.equal(interrupted[0].jobId, "crash-1");
  assert.equal(interrupted[0].requiresApprovalFor.length, 2);
  assert.equal(canAutoResume(store.getJob("crash-1").tasks[1]), false);

  // Without user confirmation, dangerous/uncertain job must not resume.
  let executed = [];
  const blocked = await runner.executeJob("crash-1", {
    executeTask: async (task) => executed.push(task.id),
  });
  assert.equal(blocked.status, "interrupted");
  assert.deepEqual(executed, []);

  // With confirmation + verifyState confirming t1 already completed, t1 is NOT repeated!
  let sawSummary = null;
  const resumed = await runner.executeJob("crash-1", {
    confirmResume: async (_job, summary) => {
      sawSummary = summary;
      return true;
    },
    verifyState: async (task) => task.id === "t1",
    executeTask: async (task) => {
      executed.push(task.id);
      return "submitted";
    },
  });
  assert.ok(sawSummary.interrupted[0].includes("uncertain"));
  assert.deepEqual(executed, ["t2"]);
  assert.equal(resumed.status, "completed");
});

test("PersistentRunner recovers from transient network interruptions and supports cancel", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-net-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const store = new PersistentStore(dir);
  store.createJob({
    id: "net-1",
    objective: "Fetch remote updates",
    tasks: [
      {
        id: "t1",
        description: "Fetch API",
        risk: "low",
        mutates: false,
        maxRetries: 2,
      },
    ],
  });

  const runner = new PersistentRunner({ store, backoffMs: 5 });
  let tries = 0;
  const done = await runner.executeJob("net-1", {
    executeTask: async (_task, { checkpoint }) => {
      tries++;
      if (tries === 1) {
        checkpoint({ page: 1, summary: "Fetched page 1" });
        const err = Error("ETIMEDOUT");
        err.code = "ETIMEDOUT";
        throw err;
      }
      return "ok";
    },
  });
  assert.equal(tries, 2);
  assert.equal(done.status, "completed");
  assert.ok(done.logs.some((l) => l.message.includes("Network interruption")));

  store.createJob({
    id: "cancel-1",
    objective: "Long task",
    tasks: [{ id: "t1", description: "Step", risk: "low", mutates: false }],
  });
  const cancelled = runner.cancelJob("cancel-1");
  assert.equal(cancelled.status, "cancelled");
});
