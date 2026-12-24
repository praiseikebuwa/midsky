const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { listAgents, QualityAssuranceAgent } = require("../app/multi-agent");
const { createApplicationCore } = require("../app/core");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "midsky-ai-os-"));
}

test("Multi-Agent registry includes Voice, Productivity, and Quality Assurance agents", () => {
  const ids = new Set(listAgents().map((a) => a.id));
  for (const id of [
    "supervisor",
    "research",
    "browser",
    "coding",
    "file",
    "vision",
    "voice",
    "writing",
    "data",
    "memory",
    "workflow",
    "security",
    "productivity",
    "qa",
  ]) {
    assert.ok(ids.has(id), `Missing agent: ${id}`);
  }
});

test("QualityAssuranceAgent verifies completion, file existence, tests, sources, and permission compliance", () => {
  const qa = new QualityAssuranceAgent({
    fsCheck: (p) => p === "C:/ok/report.md",
  });

  const ok = qa.evaluate({
    objective: "Write report",
    tasks: [{ id: "t1", status: "completed" }],
    messages: [
      {
        taskId: "t1",
        agentId: "research",
        security: { selfApproved: false },
        output: {
          filePath: "C:/ok/report.md",
          sources: ["https://example.com"],
          testResults: { passed: true, failed: 0 },
        },
      },
    ],
  });
  assert.equal(ok.passed, true);
  assert.equal(ok.canApproveActions, false);

  const bad = qa.evaluate({
    objective: "Write report",
    tasks: [{ id: "t1", status: "completed" }],
    messages: [
      {
        taskId: "t1",
        agentId: "research",
        security: { selfApproved: true },
        output: {
          filePath: "C:/missing/report.md",
          sources: [],
          testResults: { passed: false, failed: 2 },
        },
      },
    ],
  });
  assert.equal(bad.passed, false);
  assert.equal(bad.checks.filesExist, false);
  assert.equal(bad.checks.testsPassed, false);
  assert.equal(bad.checks.sourceQuality, false);
  assert.equal(bad.checks.permissionCompliance, false);
});

test("MemoryEngine supports short-term, long-term, project, workflow tiers, relevance scoring, and secret blocking", (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const core = createApplicationCore({ userDataDir: dir });
  const me = core.memoryEngine;

  // Rejects secrets
  assert.throws(
    () =>
      me.remember({
        tier: "short_term",
        content: "OPENAI_API_KEY=sk-1234567890abcdef1234567890",
      }),
    /sensitive credentials/,
  );

  // Rejects unapproved persistent memory
  assert.throws(
    () =>
      me.remember({
        tier: "long_term",
        content: "Prefer dark mode",
        approved: false,
      }),
    /explicit user approval/,
  );

  me.remember({
    tier: "short_term",
    content: "Currently debugging Flutter state management",
  });
  me.remember({
    tier: "project",
    projectId: "midsky",
    content: "Uses Electron with contextIsolation and sandbox",
    approved: true,
  });

  const hits = me.retrieve({ query: "Electron sandbox", projectId: "midsky" });
  assert.ok(hits.length >= 1);
  assert.match(hits[0].content, /Electron/);
});

test("ProjectBrain, KnowledgeGraph, TaskReplayStore, AgentAnalytics, and ProactiveIntelligenceEngine integrate end-to-end", async (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const projDir = path.join(dir, "sample-proj");
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(
    path.join(projDir, "package.json"),
    JSON.stringify({ name: "sample-proj", dependencies: { ws: "^8.0.0" } }),
  );
  fs.writeFileSync(path.join(projDir, "index.js"), "console.log('ok');\n");

  const core = createApplicationCore({ userDataDir: dir });
  await core.lifecycle.initAll();
  t.after(() => core.lifecycle.shutdownAll());

  // Project Brain
  const proj = await core.projectBrain.indexProject(projDir, {
    description: "Sample project",
    architecture: "Modular Node",
  });
  assert.equal(proj.name, "sample-proj");
  core.projectBrain.recordTestStatus(projDir, { passed: false, failed: 1 });

  // Knowledge Graph
  core.knowledgeGraph.upsertNode({
    id: "proj:sample",
    type: "project",
    label: "sample-proj",
  });
  core.knowledgeGraph.upsertNode({
    id: "task:fix-1",
    type: "task",
    label: "Fix failing test",
  });
  core.knowledgeGraph.link({
    from: "task:fix-1",
    to: "proj:sample",
    relation: "belongs_to",
  });
  const nbrs = core.knowledgeGraph.neighbors("proj:sample");
  assert.equal(nbrs.length, 1);
  assert.equal(nbrs[0].node.id, "task:fix-1");

  // Task Replay & Analytics
  const replay = core.taskReplay.record({
    taskId: "t-100",
    objective: "Inspect project and run tests",
    assignedAgents: ["coding", "qa"],
    toolsUsed: ["coding.inspect"],
    verification: { passed: true },
    outcome: "completed",
    evidence: ["data:image/png;base64,SECRET_IMG"],
    startedAt: 1000,
    finishedAt: 2500,
  });
  assert.equal(replay.evidence[0], "[MEDIA_OMITTED]");

  const metrics = core.agentAnalytics.summarize();
  assert.equal(metrics.totalTasks, 1);
  assert.equal(metrics.completedTasks, 1);
  assert.equal(metrics.completionRate, 100);
  assert.equal(metrics.avgDurationMs, 1500);

  // Proactive Intelligence detects failing project tests while requiring approval
  const suggestions = core.proactiveIntelligence.evaluate();
  assert.ok(suggestions.some((s) => s.type === "test_failure"));
  assert.ok(suggestions.every((s) => s.requiresApproval === true));
});
