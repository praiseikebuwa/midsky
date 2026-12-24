const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  inspectProject,
  safeReadSource,
  searchSymbols,
  isDestructiveCommand,
  sanitizedEnv,
  runApprovedTests,
  planFeature,
} = require("../app/coding");

test("inspectProject detects languages, package managers, frameworks, entry points, and tests", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-code-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "demo",
      main: "src/index.ts",
      dependencies: { react: "^19.0.0" },
    }),
  );
  fs.writeFileSync(path.join(dir, "tsconfig.json"), "{}");
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "test"));
  fs.writeFileSync(
    path.join(dir, "src", "index.ts"),
    "export function greetUser(name: string) { return name; }\n",
  );
  fs.writeFileSync(
    path.join(dir, "src", "worker.py"),
    "def process_job():\n  pass\n",
  );
  fs.writeFileSync(path.join(dir, "src", "main.go"), "func handleReq() {}\n");
  fs.writeFileSync(path.join(dir, "src", "lib.rs"), "pub fn compute() {}\n");
  fs.writeFileSync(path.join(dir, "src", "schema.sql"), "SELECT 1;\n");
  fs.writeFileSync(
    path.join(dir, "test", "index.test.js"),
    'const test = require("node:test");\n',
  );

  const info = inspectProject(dir);
  assert.ok(info.languages.includes("TypeScript"));
  assert.ok(info.languages.includes("Python"));
  assert.ok(info.languages.includes("Go"));
  assert.ok(info.languages.includes("Rust"));
  assert.ok(info.languages.includes("SQL"));
  assert.deepEqual(info.packageManagers, ["npm"]);
  assert.deepEqual(info.buildSystems, ["tsc"]);
  assert.deepEqual(info.frameworks, ["React"]);
  assert.deepEqual(info.entryPoints, ["src/index.ts"]);
  assert.equal(info.testFiles.length, 1);

  const syms = searchSymbols(dir, "greet");
  assert.equal(syms.length, 1);
  assert.equal(syms[0].symbol, "greetUser");
  assert.equal(syms[0].line, 1);

  const plan = planFeature(info, "Add user profile endpoint");
  assert.equal(plan.steps.length, 7);
});

test("safeReadSource blocks traversal and secret files and redacts inline secrets", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-sec-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(path.join(dir, ".env"), "OPENAI_API_KEY=sk-secret");
  fs.writeFileSync(
    path.join(dir, "app.js"),
    'const key = "sk-1234567890abcdef";\n',
  );

  assert.throws(() => safeReadSource(dir, "../outside.js"), /escapes/);
  assert.throws(() => safeReadSource(dir, ".env"), /sensitive/);
  const content = safeReadSource(dir, "app.js");
  assert.ok(!content.includes("sk-1234567890abcdef"));
  assert.ok(content.includes("[REDACTED]"));
});

test("runApprovedTests blocks destructive/unapproved commands, strips secrets, and explains failures", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-testrun-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.equal(isDestructiveCommand("rm -rf /"), true);
  assert.equal(isDestructiveCommand("git push --force"), true);
  assert.equal(isDestructiveCommand("node --test"), false);

  const env = sanitizedEnv({
    PATH: "ok",
    OPENAI_API_KEY: "secret",
    MY_TOKEN: "tok",
  });
  assert.equal(env.PATH, "ok");
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.MY_TOKEN, undefined);

  await assert.rejects(
    runApprovedTests(dir, { command: "node --test", approved: false }),
    /explicit user approval/,
  );
  await assert.rejects(
    runApprovedTests(dir, { command: "rm -rf .", approved: true }),
    /destructive/,
  );
  await assert.rejects(
    runApprovedTests(dir, {
      command: "curl https://evil.invalid",
      approved: true,
    }),
    /not in the approved/,
  );

  fs.writeFileSync(
    path.join(dir, "pass.test.js"),
    'const test = require("node:test"); const assert = require("node:assert/strict"); test("ok", () => assert.equal(1, 1));',
  );
  const pass = await runApprovedTests(dir, {
    command: "node --test pass.test.js",
    approved: true,
  });
  assert.equal(pass.ok, true);

  fs.writeFileSync(
    path.join(dir, "fail.test.js"),
    'const test = require("node:test"); const assert = require("node:assert/strict"); test("bad", () => assert.equal(1, 2));',
  );
  const fail = await runApprovedTests(dir, {
    command: "node --test fail.test.js",
    approved: true,
  });
  assert.equal(fail.ok, false);
  assert.ok(fail.explanation.length > 0);
});
