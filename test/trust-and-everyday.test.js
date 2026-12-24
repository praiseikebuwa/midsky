const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  ActivityLog,
  PermissionPolicyStore,
  UsageMeter,
  previewPlan,
  deleteAllUserData,
} = require("../app/trust");
const { ReminderStore, parseReminderCommand } = require("../app/reminders");
const { listTemplates, getTemplate } = require("../app/templates");
const { createClipboardIntel } = require("../app/clipboard-intel");
const { CalendarAssistant } = require("../app/connectors/calendar");

test("ActivityLog, PermissionPolicyStore, UsageMeter, previewPlan, and deleteAllUserData", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-trust-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const log = new ActivityLog(dir);
  log.record({ type: "command", summary: "open coding" });
  assert.equal(log.list(5).length, 1);

  const policy = new PermissionPolicyStore(dir);
  policy.setAppRule("vscode", "allow");
  assert.equal(policy.checkApp("vscode"), "allow");
  assert.equal(policy.checkApp("unknown"), "ask");
  policy.setFolderRule(path.join(dir, "docs"), "deny");
  assert.equal(policy.checkFolder(path.join(dir, "docs", "a.txt")), "deny");

  const meter = new UsageMeter(dir, { defaultLimitUsd: 0.01 });
  meter.record({ costUsd: 0.005 });
  assert.equal(meter.canSpend().allowed, true);
  meter.record({ costUsd: 0.01 });
  assert.equal(meter.canSpend().allowed, false);

  const dry = previewPlan({
    tasks: [
      {
        id: "t1",
        description: "Sort files",
        risk: "medium",
        requiredTools: ["files"],
      },
    ],
  });
  assert.match(dry, /Dry-run preview \(1 step\(s\)\)/);

  const wiped = deleteAllUserData(dir);
  assert.ok(wiped.deleted.includes("activity-log.json"));
  assert.ok(wiped.deleted.includes("usage.json"));
  assert.ok(wiped.deleted.includes("permissions-policy.json"));
});

test("ReminderStore and parseReminderCommand manage reminders and due items", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-rem-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const parsed = parseReminderCommand("remind me in 5m to check build", 1000);
  assert.equal(parsed.action, "add");
  assert.equal(parsed.dueAt, 301_000);
  assert.equal(parsed.text, "check build");

  const store = new ReminderStore(dir);
  const item = store.add(parsed);
  assert.equal(store.due(200_000).length, 0);
  assert.equal(store.due(301_000).length, 1);
  assert.equal(store.cancel(item.id), true);
});

test("Workflow templates, clipboard secret skipping, and calendar conflict warnings", () => {
  assert.ok(listTemplates().length >= 5);
  assert.equal(getTemplate("morning-brief").id, "morning-brief");

  const clip = createClipboardIntel();
  assert.equal(clip.remember("sk-1234567890abcdef1234567890"), null);
  assert.equal(clip.remember("password=mysecretpass"), null);
  assert.ok(clip.remember("Normal meeting notes"));

  const cal = new CalendarAssistant();
  cal.createMeeting({
    title: "Design Sync",
    startMs: 1000,
    endMs: 2000,
    approved: true,
  });
  const conflict = cal.createMeeting({
    title: "Overlap Call",
    startMs: 1500,
    endMs: 2500,
    approved: true,
  });
  assert.match(conflict.conflictWarning, /Design Sync/);
});
