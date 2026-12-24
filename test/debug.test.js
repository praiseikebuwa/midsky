const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  analyzeError,
  explainTestFailure,
  generateRegressionTest,
  applyApprovedFixAndVerify,
  runApprovedTests,
} = require("../app/coding");

test("analyzeError detects all 9 supported error categories, frames, and dependencies", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-dbg-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "app.js"), "// ok\n");

  const cases = [
    [
      "javascript",
      `TypeError: Cannot read properties of undefined\n    at run (src/app.js:12:5)\n    at node_modules/ws/lib/sender.js:10:2`,
    ],
    [
      "electron",
      "Error: BrowserWindow webContents is destroyed during ipcMain send",
    ],
    [
      "python",
      'Traceback (most recent call last):\n  File "worker.py", line 42, in process\nKeyError: "id"',
    ],
    [
      "flutter",
      "══╡ EXCEPTION CAUGHT BY WIDGETS LIBRARY ╞══\nA RenderFlex overflowed by 24 pixels on the bottom.\npackage:my_app/main.dart",
    ],
    [
      "dart",
      "  error • A value of type 'Null' can't be assigned • lib/main.dart:18:9 • invalid_assignment",
    ],
    ["cpp", "src/engine.cpp:44:12: error: expected ';' before 'return'"],
    [
      "java",
      'Exception in thread "main" java.lang.NullPointerException\n\tat com.demo.App.main(App.java:15)',
    ],
    ["database", "Error: SQLITE_ERROR: no such table: users"],
    [
      "network",
      "FetchError: request to https://api.example.invalid failed, reason: ETIMEDOUT",
    ],
  ];

  for (const [expectedCategory, sample] of cases) {
    const res = analyzeError(sample, dir);
    assert.equal(res.category, expectedCategory, expectedCategory);
    assert.ok(res.likelyCauses.length > 0);
    assert.ok(res.suggestedFixes.length > 0);
  }

  const jsRes = analyzeError(cases[0][1], dir);
  assert.equal(jsRes.frames[0].existsInProject, true);
  assert.equal(jsRes.frames[0].file, path.join("src", "app.js"));
  assert.ok(jsRes.relatedDependencies.includes("ws"));
});

test("explainTestFailure returns all 5 required sections and generateRegressionTest works", () => {
  const explanation = explainTestFailure({
    ok: false,
    output:
      "✖ sum adds numbers\nAssertionError [ERR_ASSERTION]: 3 !== 4\n    at Context.<anonymous> (test/math.test.js:5:10)",
  });
  assert.match(explanation.whatFailed, /AssertionError/);
  assert.ok(explanation.whyFailed.length > 0);
  assert.deepEqual(explanation.filesInvolved, ["test/math.test.js:5"]);
  assert.ok(explanation.proposedChange.length > 0);
  assert.match(explanation.howToVerify, /Re-run/);

  const nodeTest = generateRegressionTest({
    name: "handles null input",
    targetModule: "app/math.js",
  });
  assert.match(nodeTest, /handles null input/);

  const pyTest = generateRegressionTest({
    name: "handles null input",
    targetModule: "worker.py",
    framework: "pytest",
  });
  assert.match(pyTest, /def test_handles_null_input/);
});

test("applyApprovedFixAndVerify compares before/after and never claims fixed without evidence", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-fix-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const codeFile = path.join(dir, "math.js");
  const testFile = path.join(dir, "math.test.js");
  fs.writeFileSync(codeFile, "exports.add = (a, b) => a - b;\n");
  fs.writeFileSync(
    testFile,
    'const test = require("node:test"); const assert = require("node:assert/strict"); const { add } = require("./math"); test("add", () => assert.equal(add(2, 3), 5));',
  );

  const before = await runApprovedTests(dir, {
    command: "node --test math.test.js",
    approved: true,
  });
  assert.equal(before.ok, false);

  // Unapproved fix must be rejected.
  await assert.rejects(
    applyApprovedFixAndVerify({
      rootDir: dir,
      beforeResult: before,
      applyFix: () => {},
      testCommand: "node --test math.test.js",
      approved: false,
    }),
    /explicit user approval/,
  );

  // A bad fix still fails verification and reports fixed: false.
  const stillBroken = await applyApprovedFixAndVerify({
    rootDir: dir,
    beforeResult: before,
    applyFix: () =>
      fs.writeFileSync(codeFile, "exports.add = (a, b) => a * b;\n"),
    testCommand: "node --test math.test.js",
    approved: true,
  });
  assert.equal(stillBroken.fixed, false);
  assert.equal(stillBroken.evidence.beforeOk, false);
  assert.equal(stillBroken.evidence.afterOk, false);

  // A real fix passes post-fix verification and reports fixed: true.
  const verifiedFix = await applyApprovedFixAndVerify({
    rootDir: dir,
    beforeResult: before,
    applyFix: () =>
      fs.writeFileSync(codeFile, "exports.add = (a, b) => a + b;\n"),
    testCommand: "node --test math.test.js",
    approved: true,
  });
  assert.equal(verifiedFix.fixed, true);
  assert.equal(verifiedFix.evidence.beforeOk, false);
  assert.equal(verifiedFix.evidence.afterOk, true);
});
