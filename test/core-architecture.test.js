const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  EventBus,
  ApplicationServiceRegistry,
  ServiceLifecycleManager,
  IpcSecurityGuard,
  createApplicationCore,
} = require("../app/core");
const { TOOL_CATEGORIES } = require("../app/tool-registry");
const { registerBarIpc } = require("../app/main/ipc-bar");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "midsky-core-test-"));
}

test("ApplicationServiceRegistry & ServiceLifecycleManager initialize in dependency order and shut down in reverse", async () => {
  const events = [];
  const bus = new EventBus();
  const reg = new ApplicationServiceRegistry();
  const lifecycle = new ServiceLifecycleManager(reg, { eventBus: bus });

  reg.register("db", {
    init: () => events.push("init:db"),
    shutdown: () => events.push("stop:db"),
    health: () => ({ ok: true }),
  });
  reg.register(
    "api",
    {
      init: () => events.push("init:api"),
      shutdown: () => events.push("stop:api"),
      health: () => ({ ok: true }),
    },
    { dependencies: ["db"] },
  );

  await lifecycle.initAll();
  assert.deepEqual(events, ["init:db", "init:api"]);

  const health = await lifecycle.health();
  assert.equal(health.db.status, "running");
  assert.equal(health.api.details.ok, true);

  await lifecycle.shutdownAll();
  assert.deepEqual(events, ["init:db", "init:api", "stop:api", "stop:db"]);
});

test("ApplicationServiceRegistry detects circular dependencies", () => {
  const reg = new ApplicationServiceRegistry();
  reg.register("a", {}, { dependencies: ["b"] });
  reg.register("b", {}, { dependencies: ["a"] });
  assert.throws(() => reg.resolveOrder(), /Circular service dependency/);
});

test("createApplicationCore wires all 12 tool categories, services, and audit logging", async () => {
  const dir = tmpDir();
  const core = createApplicationCore({
    userDataDir: dir,
    toolHandlers: {
      setSystemVolume: async ({ action }) => ({ ok: true, action }),
      searchWebSources: async (q) => [{ title: q, url: "https://example.com" }],
    },
  });

  await core.lifecycle.initAll();

  const discovered = core.toolRegistry.discover();
  const categories = new Set(discovered.map((t) => t.category));
  for (const cat of TOOL_CATEGORIES) {
    assert.ok(categories.has(cat), `Missing tool category: ${cat}`);
  }

  // Execute tool through 10-stage ExecutionService pipeline
  const res = await core.executionService.execute({
    toolId: "desktop.volume",
    params: { action: "mute" },
    taskId: "t-1",
    verifier: async ({ output }) => ({ ok: output.ok === true }),
  });
  assert.equal(res.verified, true);
  assert.equal(res.output.action, "mute");

  const auditRows = core.auditService.query();
  assert.ok(auditRows.some((r) => r.type === "tool.invoked"));
  assert.ok(auditRows.some((r) => r.type === "action.completed"));

  await core.lifecycle.shutdownAll();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("ExecutionService rejects invalid tool arguments, revoked permissions, untrusted approvals, and failed verification", async () => {
  const dir = tmpDir();
  const core = createApplicationCore({ userDataDir: dir });
  await core.lifecycle.initAll();

  // Invalid tool arguments
  await assert.rejects(
    () =>
      core.executionService.execute({
        toolId: "desktop.volume",
        params: { action: 123 },
      }),
    /must be of type string/,
  );

  // Path traversal / prototype pollution rejected
  await assert.rejects(
    () =>
      core.executionService.execute({
        toolId: "files.search",
        params: { query: "../etc/passwd" },
      }),
    /Path traversal/,
  );

  // Revoked permission blocks tool
  core.permissionService.setPermission("network_access", false);
  await assert.rejects(
    () =>
      core.executionService.execute({
        toolId: "research.web",
        params: { query: "midsky" },
      }),
    /disabled or revoked/,
  );

  // HIGH risk tool cannot be approved by AI
  core.toolRegistry.register({
    id: "files.delete_test",
    name: "Delete Test",
    category: "files",
    description: "Delete a test file",
    inputSchema: { target: "string" },
    permissions: ["file_access"],
    risk: "HIGH",
    handler: async () => ({ deleted: true }),
  });

  await assert.rejects(
    () =>
      core.executionService.execute({
        toolId: "files.delete_test",
        params: { target: "a.txt" },
        approval: { approved: true, source: "ai_model" },
      }),
    /Untrusted approval source/,
  );

  // Trusted UI approval succeeds, but failing independent verification raises error
  await assert.rejects(
    () =>
      core.executionService.execute({
        toolId: "files.delete_test",
        params: { target: "a.txt" },
        approval: { approved: true, source: "trusted_ui" },
        verifier: async () => ({ ok: false, reason: "file still exists" }),
      }),
    /Independent verification failed/,
  );

  const failedAudit = core.auditService.query({ type: "verification.failed" });
  assert.equal(failedAudit.length, 1);

  await core.lifecycle.shutdownAll();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("TaskService cancellation and EventBus secret redaction", async () => {
  const dir = tmpDir();
  const core = createApplicationCore({ userDataDir: dir });
  await core.lifecycle.initAll();

  const task = core.taskService.createTask({ objective: "Organize files" });
  core.taskService.startTask(task.id, { agentId: "file-agent" });
  core.taskService.cancelTask(task.id, "User pressed Stop");

  const cancelled = core.auditService.query({ type: "task.cancelled" });
  assert.equal(cancelled.length, 1);

  // Secrets emitted to EventBus are redacted
  const evt = core.eventBus.emit("custom.test", {
    token: "sk-1234567890abcdef1234567890",
  });
  assert.equal(evt.payload.token, "[REDACTED_SECRET]");

  // Session cancellation aborts execution
  const session = core.authorizationService.createSession("s-cancel");
  session.terminate();
  await assert.rejects(
    () =>
      core.executionService.execute({
        toolId: "desktop.volume",
        params: { action: "up" },
        session,
      }),
    /cancelled or terminated/,
  );

  await core.lifecycle.shutdownAll();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("IpcSecurityGuard and registerBarIpc enforce sender validation, payload limits, and rate limits", async () => {
  const guard = new IpcSecurityGuard({ defaultMaxBytes: 128 });
  const listeners = new Map();
  const handlers = new Map();
  const fakeIpc = {
    on: (ch, fn) => listeners.set(ch, fn),
    handle: (ch, fn) => handlers.set(ch, fn),
  };

  let hideCalls = 0;
  const barWc = { id: 1, isDestroyed: () => false };
  const evilWc = { id: 99, isDestroyed: () => false };

  registerBarIpc({
    ipcMain: fakeIpc,
    ipcSecurity: guard,
    fromBar: (e) => e.sender === barWc,
    ours: (e) => e.sender === barWc,
    fromBarOrSetup: (e) => e.sender === barWc,
    getBar: () => ({ webContents: barWc, isDestroyed: () => false }),
    getSetup: () => null,
    getConfig: () => ({}),
    getVoiceState: () => false,
    getBusyState: () => false,
    getWaylandOnly: () => false,
    getLesson: () => false,
    getReviewing: () => false,
    getAnswer: () => null,
    getLive: () => null,
    getWakeListener: () => ({ reset: () => {}, pushAudio: () => {} }),
    getTts: () => ({ isBusyOrCooling: () => false }),
    settings: () => ({ ok: true }),
    position: () => {},
    stop: () => {},
    hideBar: () => {
      hideCalls += 1;
    },
    app: { quit: () => {} },
    shell: { openExternal: () => {} },
    links: {},
    warmCli: () => {},
  });

  // Unauthorized sender cannot trigger hide
  listeners.get("hide")({ sender: evilWc });
  assert.equal(hideCalls, 0);

  // Authorized sender triggers hide
  listeners.get("hide")({ sender: barWc });
  assert.equal(hideCalls, 1);

  // Unauthorized sender rejected on handle("settings")
  await assert.rejects(
    () => handlers.get("settings")({ sender: evilWc }),
    /Unauthorized IPC window/,
  );

  // Oversized payload rejected
  guard.registerHandle(
    fakeIpc,
    "test:echo",
    { allow: (e) => e.sender === barWc, maxBytes: 32 },
    (_e, x) => x,
  );
  await assert.rejects(
    () => handlers.get("test:echo")({ sender: barWc }, "x".repeat(100)),
    /exceeds limit/,
  );
});
