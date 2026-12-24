const fs = require("node:fs");
const path = require("node:path");
const { redactSecrets } = require("./project");
const { runApprovedTests } = require("./workflow");

function resolveFrameFile(rawFile, rootDir) {
  if (!rawFile || !rootDir) return { file: rawFile, existsInProject: false };
  const root = path.resolve(rootDir);
  const candidate = path.isAbsolute(rawFile)
    ? rawFile
    : path.resolve(root, rawFile);
  const inRoot = candidate.startsWith(root + path.sep) || candidate === root;
  return {
    file: inRoot ? path.relative(root, candidate) : rawFile,
    existsInProject: inRoot && fs.existsSync(candidate),
  };
}

function detectCategory(text) {
  if (
    /SQLITE_|ER_ACCESS_DENIED|relation ".*" does not exist|MongoServerError|ORA-\d+|syntax error at or near/i.test(
      text,
    )
  )
    return "database";
  if (
    /ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(
      text,
    )
  )
    return "network";
  if (
    /BrowserWindow|ipcMain|webContents|contextBridge|did-fail-load|electron/i.test(
      text,
    )
  )
    return "electron";
  if (
    /EXCEPTION CAUGHT BY WIDGETS LIBRARY|RenderFlex overflowed|setState\(\) called after dispose/i.test(
      text,
    )
  )
    return "flutter";
  if (/^\s*(?:error|warning)\s*•\s*[^•]+\s*•\s*[^:]+\.dart:\d+:\d+/m.test(text))
    return "dart";
  if (/Traceback \(most recent call last\):|File "[^"]+", line \d+/m.test(text))
    return "python";
  if (
    /[^:\s]+\.(?:cpp|cc|cxx|hpp|h):\d+:\d+:\s*(?:fatal )?error:|undefined reference to|LNK\d{4}/m.test(
      text,
    )
  )
    return "cpp";
  if (
    /Exception in thread "|at [A-Za-z0-9_.$]+\([A-Za-z0-9_]+\.java:\d+\)/m.test(
      text,
    )
  )
    return "java";
  return "javascript";
}

function extractFrames(text, rootDir) {
  const frames = [];
  const patterns = [
    // JS / Node / Electron: at fn (file:line:col) or at file:line:col
    /at\s+(?:([^\s(]+)\s+\()?([^()\r\n]+?):(\d+):(\d+)\)?/g,
    // Python: File "path", line N, in fn
    /File "([^"]+)", line (\d+)(?:, in ([A-Za-z0-9_<>]+))?/g,
    // Dart analyzer: file.dart:line:col
    /([^\s•]+\.dart):(\d+):(\d+)/g,
    // C++ compiler: file.cpp:line:col: error:
    /([^\s:]+\.(?:cpp|cc|cxx|hpp|h)):(\d+):(\d+):\s*(?:fatal )?error:/g,
    // Java: at pkg.Cls.method(File.java:line)
    /at\s+([A-Za-z0-9_.$]+)\(([A-Za-z0-9_]+\.java):(\d+)\)/g,
  ];

  // JS
  for (const m of text.matchAll(patterns[0])) {
    const resolved = resolveFrameFile(m[2].trim(), rootDir);
    frames.push({
      fn: m[1] || "<anonymous>",
      file: resolved.file,
      line: Number(m[3]),
      col: Number(m[4]),
      existsInProject: resolved.existsInProject,
    });
  }
  // Python
  for (const m of text.matchAll(patterns[1])) {
    const resolved = resolveFrameFile(m[1].trim(), rootDir);
    frames.push({
      fn: m[3] || "<module>",
      file: resolved.file,
      line: Number(m[2]),
      col: null,
      existsInProject: resolved.existsInProject,
    });
  }
  // Dart
  for (const m of text.matchAll(patterns[2])) {
    const resolved = resolveFrameFile(m[1].trim(), rootDir);
    frames.push({
      fn: "<dart>",
      file: resolved.file,
      line: Number(m[2]),
      col: Number(m[3]),
      existsInProject: resolved.existsInProject,
    });
  }
  // C++
  for (const m of text.matchAll(patterns[3])) {
    const resolved = resolveFrameFile(m[1].trim(), rootDir);
    frames.push({
      fn: "<compiler>",
      file: resolved.file,
      line: Number(m[2]),
      col: Number(m[3]),
      existsInProject: resolved.existsInProject,
    });
  }
  // Java
  for (const m of text.matchAll(patterns[4])) {
    const resolved = resolveFrameFile(m[2].trim(), rootDir);
    frames.push({
      fn: m[1],
      file: resolved.file,
      line: Number(m[3]),
      col: null,
      existsInProject: resolved.existsInProject,
    });
  }
  return frames;
}

function extractDependencies(text) {
  const deps = new Set();
  for (const m of text.matchAll(
    /node_modules[\\/](@[^\\/]+[\\/][^\\/]+|[^\\/]+)/g,
  ))
    deps.add(m[1].replace("\\", "/"));
  for (const m of text.matchAll(/Cannot find module '([^']+)'/g))
    deps.add(m[1]);
  for (const m of text.matchAll(/No module named '([^']+)'/g)) deps.add(m[1]);
  for (const m of text.matchAll(/package:([a-z0-9_]+)\//gi)) deps.add(m[1]);
  return [...deps];
}

function analyzeError(rawOutput, rootDir = null) {
  const text = redactSecrets(rawOutput);
  const category = detectCategory(text);
  const frames = extractFrames(text, rootDir);
  const relatedDependencies = extractDependencies(text);
  const errorLine =
    text
      .split(/\r?\n/)
      .find((l) =>
        /(?:Error|Exception|Traceback|failed|✖|error:|SQLITE_|ETIMEDOUT|ECONNREFUSED)/i.test(
          l,
        ),
      ) ||
    text.split(/\r?\n/)[0] ||
    "";

  const likelyCauses = [];
  const suggestedFixes = [];

  if (category === "network") {
    likelyCauses.push(
      "Remote host unreachable, DNS failure, or connection timeout.",
    );
    suggestedFixes.push(
      "Verify network connectivity, endpoint URL, timeout, and retry handling.",
    );
  } else if (category === "database") {
    likelyCauses.push(
      "Database connection refused, missing table/column, or invalid SQL syntax.",
    );
    suggestedFixes.push(
      "Check database server status, schema migrations, and query parameters.",
    );
  } else if (category === "electron") {
    likelyCauses.push(
      "Electron IPC/preload mismatch, destroyed BrowserWindow, or blocked navigation.",
    );
    suggestedFixes.push(
      "Guard window/webContents access with !isDestroyed() and verify preload channel names.",
    );
  } else if (category === "flutter" || category === "dart") {
    likelyCauses.push(
      "Widget layout overflow, lifecycle call after dispose, or Dart type/null-safety error.",
    );
    suggestedFixes.push(
      "Check mounted state before setState(), constrain Flex children, or fix analyzer diagnostic.",
    );
  } else if (category === "python") {
    likelyCauses.push(
      "Missing Python package, unhandled None/KeyError, or type mismatch.",
    );
    suggestedFixes.push(
      "Inspect the innermost traceback frame and add input/key guards.",
    );
  } else if (category === "cpp") {
    likelyCauses.push(
      "C++ syntax/type mismatch or missing symbol definition at link time.",
    );
    suggestedFixes.push(
      "Verify header declarations match definitions and link required libraries.",
    );
  } else if (category === "java") {
    likelyCauses.push(
      "Unhandled Java runtime exception or null/bounds access.",
    );
    suggestedFixes.push(
      "Inspect the top application frame in the Java stack trace and add validation.",
    );
  } else {
    likelyCauses.push(
      "Unhandled exception, missing module, or failing assertion.",
    );
    suggestedFixes.push(
      "Check the top project stack frame for undefined/null values or mismatched expectations.",
    );
  }

  return {
    category,
    errorLine: errorLine.trim(),
    frames,
    tracePath: frames.map((f) => `${f.fn} (${f.file}:${f.line})`),
    relatedDependencies,
    likelyCauses,
    suggestedFixes,
  };
}

function explainTestFailure(testResult, rootDir = null) {
  if (!testResult || testResult.ok) return null;
  const output = redactSecrets(
    testResult.output || testResult.explanation || "",
  );
  const analysis = analyzeError(output, rootDir);
  const failedLines = output
    .split(/\r?\n/)
    .filter((l) => /✖|FAIL|AssertionError|not ok|Error:/i.test(l))
    .slice(0, 6);

  return {
    whatFailed:
      failedLines.join("\n") || analysis.errorLine || "Test run failed.",
    whyFailed: analysis.likelyCauses,
    filesInvolved: [
      ...new Set(analysis.frames.map((f) => `${f.file}:${f.line}`)),
    ],
    proposedChange: analysis.suggestedFixes,
    howToVerify:
      "Re-run the approved test command after applying the targeted fix and verify exit code 0.",
    analysis,
  };
}

function generateRegressionTest({
  name,
  targetModule,
  assertion = "assert.ok(true);",
  framework = "node",
}) {
  if (framework === "pytest") {
    return `def test_${String(name).replace(/[^a-z0-9_]+/gi, "_")}():\n    # Regression test for ${targetModule}\n    ${assertion}\n`;
  }
  return `const test = require("node:test");\nconst assert = require("node:assert/strict");\n\ntest("${name}", () => {\n  // Regression test for ${targetModule}\n  ${assertion}\n});\n`;
}

// Never claim a bug is fixed without before/after test evidence.
async function applyApprovedFixAndVerify({
  rootDir,
  beforeResult,
  applyFix,
  testCommand,
  approved = false,
}) {
  if (approved !== true)
    throw Error(
      "Applying a fix and running verification tests requires explicit user approval.",
    );
  if (!beforeResult || beforeResult.ok !== false)
    throw Error(
      "A failing baseline test result is required before applying a fix.",
    );
  if (typeof applyFix !== "function")
    throw Error("applyFix callback is required.");

  await applyFix();
  const afterResult = await runApprovedTests(rootDir, {
    command: testCommand,
    approved: true,
  });

  return {
    fixed: afterResult.ok === true,
    evidence: {
      beforeOk: beforeResult.ok,
      afterOk: afterResult.ok,
      beforeSummary: explainTestFailure(beforeResult, rootDir),
      afterOutput: afterResult.output,
      afterExplanation: afterResult.ok
        ? null
        : explainTestFailure(afterResult, rootDir),
    },
  };
}

module.exports = {
  detectCategory,
  extractFrames,
  extractDependencies,
  analyzeError,
  explainTestFailure,
  generateRegressionTest,
  applyApprovedFixAndVerify,
};
