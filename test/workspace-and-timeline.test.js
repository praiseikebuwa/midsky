const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ActivityTimeline } = require("../app/timeline");

test("ActivityTimeline records events, redacts secrets/media, filters, exports, and clears", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-tl-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const tl = new ActivityTimeline(dir);
  tl.record({
    type: "user_request",
    taskId: "t1",
    component: "Bar",
    action: "open coding",
    result: "opened",
    permission: "application_access",
  });
  tl.record({
    type: "tool_call",
    taskId: "t1",
    component: "Vision",
    action: "data:image/png;base64,AAAA",
    result: "sk-1234567890abcdef1234567890",
    permission: "screen_capture",
  });

  const all = tl.query({});
  assert.equal(all.length, 2);
  assert.equal(all[0].action, "[MEDIA_OMITTED]");
  assert.equal(all[0].result, "[REDACTED_SECRET]");

  assert.equal(tl.query({ type: "user_request" }).length, 1);
  assert.equal(tl.query({ search: "coding" }).length, 1);
  assert.match(tl.exportMarkdown(), /user_request/);

  tl.clear();
  assert.equal(tl.query({}).length, 0);
});

test("Workspace UI files exist and include all 18 sections & CSP", () => {
  const html = fs.readFileSync(
    path.join(__dirname, "..", "app", "workspace.html"),
    "utf8",
  );
  const js = fs.readFileSync(
    path.join(__dirname, "..", "app", "workspace.js"),
    "utf8",
  );
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /cc-stop/);
  for (const id of [
    "home",
    "chat",
    "agent",
    "multi-agent",
    "tasks",
    "browser",
    "coding",
    "files",
    "studio",
    "research",
    "workflows",
    "memory",
    "kb",
    "apps",
    "integrations",
    "activity",
    "security",
    "settings",
  ]) {
    assert.ok(js.includes(`"${id}"`), `Missing workspace section: ${id}`);
  }
  assert.match(html, /global-search-form/);
  assert.match(html, /notif-panel/);
  assert.match(html, /proactive-banner/);
  assert.match(html, /live-exec/);
  assert.ok(js.includes(`"brain"`));
  assert.ok(js.includes(`"analytics"`));
});

test("workspace-ipc builds live snapshot, searches authorized sources, and executes actions safely", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-ws-ipc-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { createApplicationCore } = require("../app/core");
  const {
    buildWorkspaceSnapshot,
    searchWorkspaceSources,
    executeWorkspaceAction,
    registerWorkspaceIpc,
  } = require("../app/main/workspace-ipc");

  const core = createApplicationCore({ userDataDir: dir });
  await core.lifecycle.initAll();
  t.after(() => core.lifecycle.shutdownAll());

  const tl = new ActivityTimeline(dir);
  tl.record({
    type: "user_request",
    component: "Workspace",
    action: "Check budget spreadsheet",
    result: "dispatched",
  });

  const deps = {
    getCore: () => core,
    getConfig: () => ({ privacyMode: false, model: "gpt-test" }),
    getUserDataDir: () => dir,
    getProvider: () => "openai",
    getBusy: () => false,
    getDoingNow: () => "",
    getVoice: () => false,
    getSettings: () => ({ speakReplies: false }),
    getProductivityAgent: () => core.productivity,
    getTimeline: () => tl,
    getMemoryStore: () => core.memoryService.store,
    getKnowledgeBase: () => null,
    getDesktopSearch: () => null,
    integrationRegistry: core.integrationService.registry,
    browserSessions: { list: () => [] },
  };

  // Save a memory via executeWorkspaceAction
  await executeWorkspaceAction(deps, {
    action: "memory.save",
    payload: { category: "user_preferences", content: "Prefer TypeScript" },
  });

  // Create a task via executeWorkspaceAction
  await executeWorkspaceAction(deps, {
    action: "task.create",
    payload: { title: "Review PR #42", priority: "high" },
  });

  const snap = buildWorkspaceSnapshot(deps);
  assert.equal(snap.provider, "openai");
  assert.ok(snap.agents.length > 0);
  assert.ok(snap.memory.some((m) => m.content === "Prefer TypeScript"));
  assert.ok(snap.tasks.some((t) => t.name === "Review PR #42"));
  assert.ok(snap.security.permissions.length > 0);

  // Global search across authorized sources
  const searchRes = searchWorkspaceSources(deps, {
    query: "TypeScript",
    source: "memories",
  });
  assert.equal(searchRes.length, 1);
  assert.equal(searchRes[0].source, "memory");

  // Validation error on empty task title
  await assert.rejects(
    () =>
      executeWorkspaceAction(deps, {
        action: "task.create",
        payload: { title: "   " },
      }),
    /Task title is required/,
  );

  // Sender authorization via registerWorkspaceIpc
  const handlers = new Map();
  const wsSender = { id: 10, isDestroyed: () => false };
  const otherSender = { id: 20, isDestroyed: () => false };
  registerWorkspaceIpc({
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
    ipcSecurity: core.ipcSecurity,
    isWorkspaceSender: (e) => e.sender === wsSender,
    deps,
  });

  await assert.rejects(
    () => handlers.get("workspace:snapshot")({ sender: otherSender }),
    /Unauthorized IPC window/,
  );
  const authorizedSnap = await handlers.get("workspace:snapshot")({
    sender: wsSender,
  });
  assert.equal(authorizedSnap.provider, "openai");
  assert.ok(authorizedSnap.intelligence);
  assert.ok(Array.isArray(authorizedSnap.intelligence.projects));
  assert.ok(Array.isArray(authorizedSnap.intelligence.replays));
  assert.ok(Array.isArray(authorizedSnap.intelligence.proactive));

  // Proactive suggestion requires explicit approval
  await assert.rejects(
    () =>
      executeWorkspaceAction(deps, {
        action: "intelligence.runSuggestion",
        payload: { type: "test_failure", approved: false },
      }),
    /explicit user approval/,
  );
});
