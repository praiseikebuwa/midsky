const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");
const { redactSecrets } = require("./project");

const execFileAsync = promisify(execFile);

const DESTRUCTIVE_RE =
  /\b(?:rm\s+-rf|del\s+\/[fq]|rmdir\s+\/s|format\s+|mkfs|dd\s+if=|git\s+reset\s+--hard|git\s+push\s+--force|git\s+clean\s+-fd|drop\s+table|truncate\s+table)\b/i;

const SAFE_TEST_BINARIES = new Set([
  "node",
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "pytest",
  "python",
  "flutter",
  "dart",
  "go",
  "cargo",
  "dotnet",
  "mvn",
  "phpunit",
]);

function isDestructiveCommand(cmd) {
  return DESTRUCTIVE_RE.test(String(cmd || ""));
}

function sanitizedEnv(env = process.env) {
  const clean = {};
  for (const [k, v] of Object.entries(env)) {
    if (
      k === "NODE_TEST_CONTEXT" ||
      /(?:KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|AUTH)/i.test(k)
    )
      continue;
    clean[k] = v;
  }
  return clean;
}

function explainFailure(output) {
  const text = redactSecrets(output);
  const lines = text
    .split(/\r?\n/)
    .filter((l) => /error|fail|exception|assertion|✖|not ok/i.test(l));
  return lines.slice(0, 8).join("\n") || "Test command exited with an error.";
}

async function runApprovedTests(
  rootDir,
  { command = "npm test", approved = false, timeoutMs = 60000 } = {},
) {
  if (approved !== true)
    throw Error("Running tests requires explicit user approval.");
  const raw = String(command || "").trim();
  if (!raw || isDestructiveCommand(raw))
    throw Error("Refused destructive or invalid command.");
  const parts = raw.split(/\s+/);
  const bin = path
    .basename(parts[0])
    .toLowerCase()
    .replace(/\.exe$/, "");
  if (!SAFE_TEST_BINARIES.has(bin))
    throw Error(
      `Command "${bin}" is not in the approved test runner allowlist.`,
    );

  try {
    const { stdout, stderr } = await execFileAsync(parts[0], parts.slice(1), {
      cwd: path.resolve(rootDir),
      env: sanitizedEnv(),
      timeout: timeoutMs,
      windowsHide: true,
    });
    return {
      ok: true,
      output: redactSecrets(`${stdout}\n${stderr}`.trim()),
      explanation: null,
    };
  } catch (error) {
    const combined = `${error.stdout || ""}\n${error.stderr || ""}\n${error.message || ""}`;
    return {
      ok: false,
      output: redactSecrets(combined.trim()),
      explanation: explainFailure(combined),
    };
  }
}

async function reviewGitChanges(rootDir) {
  const cwd = path.resolve(rootDir);
  try {
    const [{ stdout: status }, { stdout: diffStat }] = await Promise.all([
      execFileAsync("git", ["status", "--short"], {
        cwd,
        env: sanitizedEnv(),
        timeout: 10000,
        windowsHide: true,
      }),
      execFileAsync("git", ["diff", "--stat"], {
        cwd,
        env: sanitizedEnv(),
        timeout: 10000,
        windowsHide: true,
      }),
    ]);
    return {
      available: true,
      status: status.trim(),
      diffStat: diffStat.trim(),
      changes: status.trim().split(/\r?\n/).filter(Boolean),
    };
  } catch {
    return { available: false, status: "", diffStat: "", changes: [] };
  }
}

function planFeature(projectInfo, featureRequest) {
  return {
    feature: String(featureRequest || "").trim(),
    project: projectInfo.name,
    languages: projectInfo.languages,
    steps: [
      "1. Inspect existing project structure and conventions",
      "2. Identify relevant source files and symbols",
      "3. Confirm affected components and dependencies",
      "4. Prepare targeted implementation (no full rewrite)",
      "5. Generate or update unit tests",
      "6. Run approved tests and explain any failures",
      "7. Review Git diff and present final changes",
    ],
  };
}

module.exports = {
  isDestructiveCommand,
  sanitizedEnv,
  explainFailure,
  runApprovedTests,
  reviewGitChanges,
  planFeature,
};
