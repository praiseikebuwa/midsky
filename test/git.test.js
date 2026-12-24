const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  APPROVAL_REQUIRED_OPS,
  detectGitRepo,
  inspectBranches,
  workingTreeStatus,
  commitHistory,
  identifyRiskyModifications,
  reviewDiff,
  compareChanges,
  explainCommit,
  generateCommitMessage,
  preparePullRequest,
  reviewPullRequest,
  previewGitOperation,
  executeGitOperation,
} = require("../app/coding");

function gitSync(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

test("Git inspection, commit history, diff review, PR prep, and safety guards", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-git-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  gitSync(dir, ["init", "-b", "main"]);
  gitSync(dir, ["config", "user.name", "MidSky Test"]);
  gitSync(dir, ["config", "user.email", "test@midsky.local"]);

  fs.writeFileSync(path.join(dir, "README.md"), "# Demo\n");
  gitSync(dir, ["add", "README.md"]);
  gitSync(dir, ["commit", "-m", "chore: initial commit"]);

  const repo = await detectGitRepo(dir);
  assert.equal(repo.isRepo, true);
  assert.equal(repo.branch, "main");

  // Create branch requires approval
  await assert.rejects(
    executeGitOperation(dir, {
      operation: "create_branch",
      target: "feat/test",
      approved: false,
    }),
    /requires explicit user approval/,
  );
  await executeGitOperation(dir, {
    operation: "create_branch",
    target: "feat/test",
    approved: true,
  });

  const branches = await inspectBranches(dir);
  assert.equal(branches.current, "feat/test");
  assert.ok(branches.local.includes("main"));

  // Uncommitted changes are detected and never discarded by reset/merge/rebase
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('hi');\n");
  gitSync(dir, ["add", "app.js"]);
  const status = await workingTreeStatus(dir);
  assert.deepEqual(status.staged, ["app.js"]);
  assert.equal(status.dirty, true);

  const msg = await generateCommitMessage(dir);
  assert.equal(msg, "feat: update app.js");

  const diffRes = await reviewDiff(dir, { staged: true });
  assert.match(diffRes.diff, /console\.log/);

  await assert.rejects(
    executeGitOperation(dir, {
      operation: "reset",
      target: "HEAD",
      approved: true,
    }),
    /uncommitted user changes/,
  );

  // Approved commit succeeds
  await executeGitOperation(dir, {
    operation: "commit",
    target: msg,
    approved: true,
  });

  const logs = await commitHistory(dir, { limit: 5 });
  assert.equal(logs.length, 2);
  assert.equal(logs[0].subject, "feat: update app.js");

  const explained = await explainCommit(dir, "HEAD");
  assert.match(explained.summary, /app\.js/);

  const cmp = await compareChanges(dir, "main", "feat/test");
  assert.match(cmp.stat, /app\.js/);

  const pr = await preparePullRequest(dir, { base: "main" });
  assert.equal(pr.base, "main");
  assert.equal(pr.head, "feat/test");
  assert.match(pr.body, /feat: update app\.js/);

  const prReview = await reviewPullRequest(dir, { base: "main" });
  assert.equal(prReview.hasTests, false);
  assert.ok(prReview.warnings.some((w) => w.includes("No test file changes")));
});

test("identifyRiskyModifications and previewGitOperation cover sensitive ops", () => {
  const diff = [
    "diff --git a/.env b/.env",
    "diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml",
    "diff --git a/app/auth.js b/app/auth.js",
  ].join("\n");
  const risks = identifyRiskyModifications(diff);
  assert.equal(risks.length, 3);

  for (const op of [
    "commit",
    "push",
    "delete_branch",
    "reset",
    "rebase",
    "merge",
    "force_push",
    "remote_change",
  ]) {
    assert.ok(APPROVAL_REQUIRED_OPS.has(op));
    const preview = previewGitOperation(op, "main");
    assert.equal(preview.requiresApproval, true);
    assert.ok(preview.consequences.length > 0);
  }
});
