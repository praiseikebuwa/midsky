const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { profileCommand, runProfile } = require("../app/profiles");
const {
  voiceShortcutCommand,
  runVoiceShortcut,
  resolveVoiceShortcut,
} = require("../app/voice-shortcuts");
const {
  searchLocal,
  searchCommand,
  formatSearchResults,
} = require("../app/search");
const {
  classifyClipboard,
  createClipboardIntel,
  clipboardCommand,
} = require("../app/clipboard-intel");
const {
  planDownloads,
  applyDownloadsPlan,
  downloadsCommand,
} = require("../app/smart-downloads");

test("Desktop Profiles save, list, switch, and delete cleanly", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-prof-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.equal(
    runProfile(profileCommand("list profiles"), { directory: dir, config: {} }),
    "No saved profiles.",
  );
  let current = { language: "en", slow: true, speakReplies: true };
  assert.equal(
    runProfile(profileCommand("save profile coding"), {
      directory: dir,
      config: current,
    }),
    "Saved profile coding.",
  );
  assert.equal(
    runProfile(profileCommand("list profiles"), {
      directory: dir,
      config: current,
    }),
    "coding",
  );

  let applied = null;
  assert.equal(
    runProfile(profileCommand("switch profile coding"), {
      directory: dir,
      config: { language: "ko", slow: false },
      apply: (next) => {
        applied = next;
      },
    }),
    "Switched to profile coding.",
  );
  assert.equal(applied.language, "en");
  assert.equal(applied.slow, true);
  assert.equal(applied.activeProfile, "coding");

  assert.equal(
    runProfile(profileCommand("delete profile coding"), {
      directory: dir,
      config: current,
    }),
    "Deleted profile coding.",
  );
  assert.throws(
    () =>
      runProfile(profileCommand("switch profile coding"), {
        directory: dir,
        config: current,
      }),
    /not found/,
  );
});

test("Voice Shortcuts bind, resolve, list, and delete custom phrases", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-vs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.equal(
    runVoiceShortcut(
      voiceShortcutCommand('bind phrase "Morning routine!" to open browser'),
      dir,
    ),
    "Bound “morning routine” to open browser.",
  );
  assert.equal(
    resolveVoiceShortcut("Hey MidSky, morning routine?", dir),
    "open browser",
  );
  assert.equal(
    runVoiceShortcut(voiceShortcutCommand("list voice shortcuts"), dir),
    "“morning routine” → open browser",
  );
  assert.equal(
    runVoiceShortcut(
      voiceShortcutCommand('delete voice shortcut "morning routine"'),
      dir,
    ),
    "Deleted voice shortcut “morning routine”.",
  );
  assert.equal(resolveVoiceShortcut("morning routine", dir), null);
});

test("Desktop Search and Local Knowledge Base find files, docs, and customApps", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-search-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "budget-2026.csv"), "item,cost\nferry,42\n");
  fs.writeFileSync(
    path.join(dir, "notes.md"),
    "Remember to book ferry tickets.",
  );

  const cmd = searchCommand("search docs ferry");
  assert.deepEqual(cmd, { query: "ferry", content: true });
  const results = searchLocal({
    query: cmd.query,
    roots: [dir],
    customApps: { "ferry app": "C:\\Apps\\Ferry" },
    content: cmd.content,
  });
  assert.equal(results.length, 3);
  assert.match(formatSearchResults(results), /ferry app/);
  assert.match(formatSearchResults(results), /notes\.md/);
});

test("AI Clipboard classifies content and maintains ephemeral history", () => {
  assert.equal(classifyClipboard("https://example.org/test").kind, "url");
  assert.equal(classifyClipboard("alice@example.org").kind, "email");
  assert.equal(classifyClipboard('{"ok":true}').kind, "json");
  assert.equal(classifyClipboard("const x = 1;").kind, "code");
  assert.equal(classifyClipboard("hello world").kind, "text");

  const intel = createClipboardIntel(3);
  intel.remember("https://example.org");
  intel.remember('{"a":1}');
  assert.match(intel.history(), /\[url\]/);
  assert.match(intel.history(), /\[json\]/);
  assert.equal(clipboardCommand("inspect clipboard"), "inspect");
  assert.equal(clipboardCommand("format clipboard json"), "format");
  intel.clear();
  assert.equal(intel.history(), "No clipboard items recorded yet.");
});

test("Smart Downloads plans and applies safe file categorization", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-dl-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "photo.png"), "img");
  fs.writeFileSync(path.join(dir, "report.pdf"), "pdf");
  fs.writeFileSync(path.join(dir, "archive.zip"), "zip");

  assert.equal(downloadsCommand("organize downloads"), "preview");
  assert.equal(downloadsCommand("organize downloads apply"), "apply");

  const plan = planDownloads(dir);
  assert.equal(plan.length, 3);
  assert.equal(applyDownloadsPlan(plan), 3);
  assert.ok(fs.existsSync(path.join(dir, "Images", "photo.png")));
  assert.ok(fs.existsSync(path.join(dir, "Documents", "report.pdf")));
  assert.ok(fs.existsSync(path.join(dir, "Archives", "archive.zip")));
});
