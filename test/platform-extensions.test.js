const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createClipboardIntel } = require("../app/clipboard-intel");
const { ScreenshotIndex } = require("../app/vision/screenshots");
const { TranslationAssistant } = require("../app/vision/translator");
const { MeetingAssistant } = require("../app/meeting");
const { NotificationCenter } = require("../app/notifications");
const { WorkspaceManager } = require("../app/workspaces");
const { CrossDeviceController } = require("../app/remote");
const { SkillRegistry } = require("../app/skills");

test("AI Clipboard skips OTPs/secrets, searches, converts, and gates replace", () => {
  const clip = createClipboardIntel();
  assert.equal(clip.remember("482910"), null); // 6-digit OTP skipped
  assert.ok(clip.remember("Meeting at https://example.com"));
  assert.equal(clip.search("example.com").length, 1);
  assert.equal(clip.extractInfo("Email a@b.com #42").emails[0], "a@b.com");
  assert.throws(
    () => clip.replaceClipboard("x", { approved: false }),
    /confirmation/,
  );

  clip.setMonitoring(false);
  assert.equal(clip.remember("Should not record"), null);
});

test("ScreenshotIndex enforces capture/save permissions and extracts tables/diffs", (t) => {
  const idx = new ScreenshotIndex();
  assert.throws(() => idx.capture({ permitted: false }), /permission/);
  assert.equal(idx.capture({ permitted: true }).captured, true);
  assert.deepEqual(idx.extractTables("Name | Role\nAlice | Dev"), [
    ["Name", "Role"],
    ["Alice", "Dev"],
  ]);
  assert.equal(idx.compareScreenshots("Hello", "Hello World").changed, true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-shot-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.throws(
    () => idx.saveScreenshot(path.join(dir, "a.png"), "x", { approved: false }),
    /approval/,
  );
});

test("TranslationAssistant preserves terms, gates cloud providers, and protects originals", async () => {
  const tr = new TranslationAssistant();
  assert.equal(tr.detectLanguage("Hola ¿cómo estás?"), "es");
  await assert.rejects(
    () =>
      tr.translate({ text: "Hi", provider: "cloud", cloudAuthorized: false }),
    /authorization/,
  );
  const res = await tr.translate({
    text: "Use Electron IPC",
    targetLang: "es",
    preserveTerms: ["Electron IPC"],
    translator: async (txt) => txt.replace("Use", "Usar"),
  });
  assert.equal(res.translated, "Usar Electron IPC");
  assert.throws(
    () => tr.replaceContent("a", "b", { approved: false }),
    /approval/,
  );
});

test("MeetingAssistant enforces consent, speaker privacy, and share review", () => {
  const m = new MeetingAssistant();
  assert.throws(() => m.startLiveTranscription({ consent: false }), /consent/);
  const started = m.startLiveTranscription({ consent: true });
  assert.equal(started.visibleIndicator, true);

  const seg = m.addTranscriptSegment({
    speaker: "John",
    text: "Action: send report",
    speakerAuthorized: false,
  });
  assert.equal(seg.speaker, "Unidentified Speaker");
  assert.equal(m.extractActionItems().length, 1);
  assert.throws(
    () => m.shareNotes({ reviewed: false, approved: true }),
    /reviewed/,
  );
});

test("NotificationCenter filters apps, blocks private without permission, and blocks autoReply", () => {
  const nc = new NotificationCenter();
  nc.setMonitoredApps(["Slack"]);
  assert.equal(nc.push({ app: "Games", title: "Sale" }).skipped, true);
  assert.throws(
    () =>
      nc.push({
        app: "Slack",
        title: "DM",
        isPrivate: true,
        privatePermitted: false,
      }),
    /permission/,
  );
  assert.ok(nc.push({ app: "Slack", title: "Urgent meeting" }).entry);
  assert.equal(
    nc.push({ app: "Slack", title: "Urgent meeting" }).duplicate,
    true,
  );
  assert.throws(() => nc.autoReply(), /never automatically replies/);
});

test("WorkspaceManager previews without closing apps and gates activation", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-ws-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const wm = new WorkspaceManager(dir);
  const ws = wm.create({ preset: "coding" });
  const prev = wm.previewActivation(ws.id, ["Visual Studio Code"]);
  assert.equal(prev.willCloseApps, false);
  assert.deepEqual(prev.toLaunch, ["Windows Terminal"]);
  assert.throws(() => wm.activate(ws.id, { approved: false }), /approval/);
});

test("CrossDeviceController gates remote approvals and revokes sessions", () => {
  const remote = new CrossDeviceController();
  const code = remote.createPairingCode();
  remote.pairDevice({ id: "phone", pairingCode: code, expectedCode: code });
  const req = remote.requestRemoteApproval("phone", "Delete file");
  assert.throws(
    () =>
      remote.submitRemoteApproval("phone", req.approvalId, {
        approved: true,
        source: "ai",
      }),
    /trusted UI/,
  );
  assert.equal(remote.revokeSession("phone"), true);
});

test("SkillRegistry reviews dependencies, blocks auto-permissions, and gates install/update", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-skills-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reg = new SkillRegistry(dir);
  const manifest = {
    name: "meeting-notes",
    description: "Summarize meetings",
    instructions: "Extract action items",
    version: "1.0.0",
    requiredPermissions: ["read_kb"],
    risk: "LOW",
  };
  const review = reg.reviewSkill(manifest);
  assert.deepEqual(review.autoGrantedPermissions, []);
  assert.throws(() => reg.install(manifest, { approved: false }), /approval/);
  reg.install(manifest, { approved: true, grantedPermissions: ["read_kb"] });
  assert.equal(reg.list().length, 1);
  reg.disable("meeting-notes");
  assert.equal(reg.list()[0].enabled, false);
});
