const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { inspectApplication, ADAPTERS } = require("../app/app-intel");
const { SmartShortcutStore } = require("../app/smart-shortcuts");

test("Application Intelligence detects all 8 app categories and maps accessibility UI elements", () => {
  assert.equal(Object.keys(ADAPTERS).length, 8);

  const code = inspectApplication({
    app: "Visual Studio Code",
    window: "main.js - midsky",
    controls: [{ id: "btn-term", name: "New Terminal" }, { name: "Search" }],
  });
  assert.equal(code.recognized, true);
  assert.equal(code.type, "code_editor");
  assert.equal(code.context.file, "main.js");
  assert.equal(code.context.project, "midsky");
  assert.equal(code.uiElements.length, 2);
  assert.equal(code.uiElements[0].role, "terminal");
  assert.equal(code.requiresApproval("commit"), true);

  const browser = inspectApplication({
    app: "Google Chrome",
    window: "GitHub - Google Chrome",
  });
  assert.equal(browser.type, "browser");
  assert.equal(browser.context.pageTitle, "GitHub");

  const comm = inspectApplication({ app: "Slack", window: "#general" });
  assert.equal(comm.type, "communication");
  assert.equal(comm.requiresApproval("send_message"), true);
});

test("SmartShortcutStore enforces collision checks, confirmation preview, scoping, and import/export", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-ss-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const store = new SmartShortcutStore(dir);
  assert.throws(
    () =>
      store.add({
        name: "Bad",
        textAliases: ["open"],
        steps: ["open chrome"],
      }),
    /collides with a built-in/,
  );

  const s1 = store.add({
    name: "Start Coding",
    voiceAliases: ["start coding"],
    textAliases: ["dev mode"],
    steps: ["open coding", "run approved tests"],
  });

  // Unconfirmed shortcut must show preview before executing
  const first = store.resolve("start coding", { isVoice: true });
  assert.equal(first.needsConfirmation, true);
  assert.match(first.preview, /1\. open coding/);

  store.confirm(s1.id);
  const confirmed = store.resolve("start coding", { isVoice: true });
  assert.equal(confirmed.needsConfirmation, false);
  assert.deepEqual(confirmed.steps, ["open coding", "run approved tests"]);

  // Editing resets confirmation
  store.edit(s1.id, { steps: ["open coding"] });
  assert.equal(store.resolve("dev mode").needsConfirmation, true);

  // Export & import into fresh store
  const exported = store.exportShortcuts();
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-ss2-"));
  t.after(() => fs.rmSync(dir2, { recursive: true, force: true }));
  const store2 = new SmartShortcutStore(dir2);
  const imp = store2.importShortcuts(exported);
  assert.equal(imp.length, 1);
  assert.equal(imp[0].confirmed, false);
});
