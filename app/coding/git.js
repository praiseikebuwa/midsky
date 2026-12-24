const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs");
const path = require("node:path");
const { redactSecrets } = require("./project");
const { sanitizedEnv } = require("./workflow");

const execFileAsync = promisify(execFile);

const APPROVAL_REQUIRED_OPS = new Set([
  "commit",
  "push",
  "delete_branch",
  "reset",
  "rebase",
  "merge",
  "force_push",
  "remote_change",
  "create_branch",
]);

const DISCARD_RISK_OPS = new Set(["reset", "rebase", "merge", "delete_branch"]);

async function git(rootDir, args, { timeoutMs = 15000 } = {}) {
  const { stdout, stderr } = await execFileAsync("git", args, {
    cwd: path.resolve(rootDir),
    env: sanitizedEnv(),
    timeout: timeoutMs,
    windowsHide: true,
  });
  return {
    stdout: redactSecrets(stdout),
    stderr: redactSecrets(stderr),
  };
}

async function detectGitRepo(dir) {
  try {
    const { stdout } = await git(dir, ["rev-parse", "--show-toplevel"]);
    const root = stdout.trim();
    const { stdout: branchOut } = await git(root, [
      "rev-parse",
      "--abbrev-ref",
      "HEAD",
    ]);
    return { isRepo: true, root, branch: branchOut.trim() };
  } catch {
    return { isRepo: false, root: null, branch: null };
  }
}

async function inspectBranches(rootDir) {
  const { stdout: currentOut } = await git(rootDir, [
    "rev-parse",
    "--abbrev-ref",
    "HEAD",
  ]);
  const { stdout: listOut } = await git(rootDir, [
    "branch",
    "-a",
    "--format=%(refname:short)",
  ]);
  const all = listOut
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    current: currentOut.trim(),
    local: all.filter((b) => !b.startsWith("origin/")),
    remote: all.filter((b) => b.startsWith("origin/")),
  };
}

async function workingTreeStatus(rootDir) {
  const { stdout } = await git(rootDir, ["status", "--porcelain=v1"]);
  const staged = [];
  const unstaged = [];
  const untracked = [];
  const conflicts = [];

  for (const line of stdout.split(/\r?\n/)) {
    if (!line) continue;
    const xy = line.slice(0, 2);
    const file = line.slice(3).trim();
    if (
      xy === "UU" ||
      xy === "AA" ||
      xy === "DD" ||
      xy === "AU" ||
      xy === "UA" ||
      xy === "DU" ||
      xy === "UD"
    ) {
      conflicts.push(file);
    } else if (xy === "??") {
      untracked.push(file);
    } else {
      if (xy[0] !== " ") staged.push(file);
      if (xy[1] !== " ") unstaged.push(file);
    }
  }

  return {
    staged,
    unstaged,
    untracked,
    conflicts,
    dirty:
      staged.length > 0 ||
      unstaged.length > 0 ||
      untracked.length > 0 ||
      conflicts.length > 0,
  };
}

async function commitHistory(rootDir, { limit = 15 } = {}) {
  try {
    const { stdout } = await git(rootDir, [
      "log",
      "-n",
      String(limit),
      "--pretty=format:%H%x09%an%x09%ad%x09%s",
      "--date=short",
    ]);
    return stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [hash, author, date, subject] = line.split("\t");
        return { hash, author, date, subject };
      });
  } catch {
    return [];
  }
}

function identifyRiskyModifications(diffText) {
  const risks = [];
  const files = [...diffText.matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)].map(
    (m) => m[2],
  );
  for (const file of files) {
    if (
      /(?:^\.env|\.pem$|\.key$|credentials|secrets)/i.test(path.basename(file))
    )
      risks.push(`Sensitive file modified: ${file}`);
    if (/\.github[\\/]workflows[\\/]/i.test(file))
      risks.push(`CI/CD workflow modified: ${file}`);
    if (/(?:auth|permission|security|guard|password)/i.test(file))
      risks.push(`Security-sensitive path modified: ${file}`);
    if (
      /package-lock\.json|yarn\.lock|pnpm-lock\.yaml/i.test(path.basename(file))
    )
      risks.push(`Dependency lockfile modified: ${file}`);
  }
  if (/^\+.*\b(?:DROP\s+TABLE|TRUNCATE\s+TABLE|rm\s+-rf)\b/im.test(diffText))
    risks.push("Potentially destructive operation added in diff.");
  const deletions = (diffText.match(/^-[^-]/gm) || []).length;
  if (deletions > 50)
    risks.push(`Large deletion (${deletions} lines removed).`);
  return risks;
}

async function reviewDiff(rootDir, { staged = false } = {}) {
  const args = staged ? ["diff", "--staged"] : ["diff"];
  const { stdout } = await git(rootDir, args);
  return {
    diff: stdout,
    riskyModifications: identifyRiskyModifications(stdout),
  };
}

async function compareChanges(rootDir, base, head = "HEAD") {
  const range = `${base}..${head}`;
  const [{ stdout: stat }, { stdout: diff }] = await Promise.all([
    git(rootDir, ["diff", "--stat", range]),
    git(rootDir, ["diff", range]),
  ]);
  return {
    range,
    stat: stat.trim(),
    diff,
    riskyModifications: identifyRiskyModifications(diff),
  };
}

async function explainCommit(rootDir, ref = "HEAD") {
  const { stdout } = await git(rootDir, ["show", "--stat", ref]);
  return {
    ref,
    summary: stdout.trim(),
    riskyModifications: identifyRiskyModifications(stdout),
  };
}

async function identifyMergeConflicts(rootDir) {
  const status = await workingTreeStatus(rootDir);
  const details = [];
  for (const rel of status.conflicts) {
    const abs = path.resolve(rootDir, rel);
    const markers = [];
    try {
      const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^(?:<<<<<<<|=======|>>>>>>>)/.test(line)) markers.push(idx + 1);
      });
    } catch {}
    details.push({ file: rel, markerLines: markers });
  }
  return details;
}

async function generateCommitMessage(rootDir) {
  const status = await workingTreeStatus(rootDir);
  const files = status.staged.length ? status.staged : status.unstaged;
  if (!files.length) return "chore: update repository";
  const allDocs = files.every((f) => /\.md$/i.test(f));
  const allTests = files.every((f) => /(?:test|spec)/i.test(f));
  const prefix = allDocs ? "docs" : allTests ? "test" : "feat";
  const scope =
    files.length === 1 ? path.basename(files[0]) : `${files.length} files`;
  return `${prefix}: update ${scope}`;
}

async function preparePullRequest(rootDir, { base = "main" } = {}) {
  const branches = await inspectBranches(rootDir);
  const comparison = await compareChanges(
    rootDir,
    base,
    branches.current,
  ).catch(() => ({ stat: "", diff: "", riskyModifications: [] }));
  const commits = await commitHistory(rootDir, { limit: 10 });
  return {
    base,
    head: branches.current,
    title: commits[0]?.subject || `Update ${branches.current}`,
    body: [
      "## Summary",
      ...commits
        .slice(0, 5)
        .map((c) => `- ${c.subject} (${c.hash.slice(0, 7)})`),
      "",
      "## Diff stat",
      comparison.stat || "No diff stat available.",
    ].join("\n"),
    riskyModifications: comparison.riskyModifications,
  };
}

async function reviewPullRequest(rootDir, { base = "main" } = {}) {
  const comparison = await compareChanges(rootDir, base, "HEAD");
  const hasTests = /\b(?:test|spec)\b/i.test(comparison.stat);
  return {
    ...comparison,
    hasTests,
    warnings: [
      ...comparison.riskyModifications,
      ...(!hasTests && comparison.diff
        ? ["No test file changes detected in PR."]
        : []),
    ],
  };
}

function previewGitOperation(operation, target = "") {
  const consequences = {
    commit: "Creates a new commit in the local repository history.",
    push: "Uploads local commits to the remote repository.",
    force_push:
      "Overwrites remote branch history and may discard others' commits.",
    delete_branch: `Deletes branch ${target} from the repository.`,
    reset: `Moves HEAD and may alter staging/working tree (${target}).`,
    rebase: `Rewrites commit history onto ${target}.`,
    merge: `Merges ${target} into the current branch.`,
    remote_change: `Modifies remote repository configuration (${target}).`,
    create_branch: `Creates a new branch ${target}.`,
  };
  return {
    operation,
    target,
    requiresApproval: APPROVAL_REQUIRED_OPS.has(operation),
    consequences:
      consequences[operation] ||
      `Modifies Git repository state (${operation}).`,
  };
}

async function executeGitOperation(
  rootDir,
  { operation, args = [], target = "", approved = false } = {},
) {
  const preview = previewGitOperation(operation, target);
  if (preview.requiresApproval && approved !== true) {
    throw Error(
      `Git operation "${operation}" requires explicit user approval. Consequences: ${preview.consequences}`,
    );
  }
  const status = await workingTreeStatus(rootDir);
  if (
    DISCARD_RISK_OPS.has(operation) &&
    (status.staged.length > 0 || status.unstaged.length > 0)
  ) {
    throw Error(
      "Refused to run Git operation while uncommitted user changes exist. Commit or stash changes first.",
    );
  }

  if (operation === "create_branch") {
    return git(rootDir, ["checkout", "-b", target]);
  }
  if (operation === "commit") {
    return git(rootDir, ["commit", "-m", target]);
  }
  if (operation === "delete_branch") {
    return git(rootDir, ["branch", "-d", target]);
  }
  if (operation === "merge") {
    return git(rootDir, ["merge", target]);
  }
  if (operation === "rebase") {
    return git(rootDir, ["rebase", target]);
  }
  if (operation === "reset") {
    return git(rootDir, ["reset", "--soft", target || "HEAD~1"]);
  }
  if (operation === "push") {
    return git(rootDir, ["push", ...args]);
  }
  if (operation === "force_push") {
    return git(rootDir, ["push", "--force-with-lease", ...args]);
  }
  if (operation === "remote_change") {
    return git(rootDir, ["remote", ...args]);
  }
  throw Error(`Unsupported Git operation: ${operation}`);
}

module.exports = {
  APPROVAL_REQUIRED_OPS,
  detectGitRepo,
  inspectBranches,
  workingTreeStatus,
  commitHistory,
  identifyRiskyModifications,
  reviewDiff,
  compareChanges,
  explainCommit,
  identifyMergeConflicts,
  generateCommitMessage,
  preparePullRequest,
  reviewPullRequest,
  previewGitOperation,
  executeGitOperation,
};
