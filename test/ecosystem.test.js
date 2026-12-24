const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EmailAssistant } = require("../app/connectors/email");
const { CalendarAssistant } = require("../app/connectors/calendar");
const { NotificationCenter } = require("../app/notifications");
const { CrossDeviceController } = require("../app/remote");
const {
  packageBundle,
  auditBundle,
  importBundle,
  generateSigningKeyPair,
} = require("../app/marketplace");
const { translateScreen } = require("../app/vision/translator");
const { ScreenshotIndex } = require("../app/vision/screenshots");
const { PluginHost } = require("../app/plugins");
const {
  findBundledLinuxWhisper,
  mapWaylandControlNumbers,
} = require("../app/linux-parity");
const { encryptSyncBundle, decryptSyncBundle } = require("../app/sync");
const { ShortcutTrainer } = require("../app/shortcut-trainer");

test("1. EmailAssistant requires authorization and send/move approval", async () => {
  const email = new EmailAssistant();
  assert.throws(
    () =>
      email.connectAccount({
        provider: "gmail",
        address: "a@b.com",
        authorized: false,
      }),
    /explicit user authorization/,
  );
  const acc = email.connectAccount({
    provider: "gmail",
    address: "alice@example.org",
    authorized: true,
  });
  const sum = email.summarizeThread([
    { from: "bob@example.org", subject: "Budget", body: "Please review Q4." },
  ]);
  assert.equal(sum.count, 1);

  const draft = email.createDraft({
    accountId: acc.id,
    to: "bob@example.org",
    subject: "Re: Budget",
    body: "Looks good",
  });
  await assert.rejects(
    () => email.sendDraft(draft.id, { approved: false }),
    /explicit user approval/,
  );
  const sent = await email.sendDraft(draft.id, { approved: true });
  assert.equal(sent.status, "sent");
});

test("2. CalendarAssistant finds free slots, gates creates/reschedules, and fires reminders", () => {
  const cal = new CalendarAssistant();
  cal.addExistingEvent({ title: "Standup", startMs: 1000, endMs: 2000 });
  const free = cal.findFreeSlots({
    dayStartMs: 0,
    dayEndMs: 5000,
    durationMs: 1000,
  });
  assert.equal(free.length, 2);
  assert.throws(
    () =>
      cal.createMeeting({
        title: "Sync",
        startMs: 3000,
        endMs: 4000,
        approved: false,
      }),
    /explicit user approval/,
  );
  const m = cal.createMeeting({
    title: "Sync",
    startMs: 3000,
    endMs: 4000,
    approved: true,
  });
  const due = cal.dueReminders({ now: 2900, leadMs: 500 });
  assert.equal(due.length, 1);
  assert.equal(due[0].id, m.id);
});

test("3. NotificationCenter filters focus mode and summarizes priorities", () => {
  const nc = new NotificationCenter();
  nc.setFocusMode(true);
  assert.equal(nc.push({ app: "Chat", title: "Hello" }).deliverNow, false);
  assert.equal(
    nc.push({ app: "Security", title: "2FA alert" }).deliverNow,
    true,
  );
  assert.match(nc.summarize(), /2 notification\(s\) \(1 high priority\)/);
});

test("4. CrossDeviceController pairs with code, gates remote commands, and has kill-switch", async () => {
  const remote = new CrossDeviceController();
  const code = remote.createPairingCode();
  assert.throws(
    () =>
      remote.pairDevice({
        id: "dev1",
        pairingCode: "000000",
        expectedCode: code,
      }),
    /Invalid pairing code/,
  );
  remote.pairDevice({
    id: "dev1",
    name: "Studio Mac",
    pairingCode: code,
    expectedCode: code,
  });
  await assert.rejects(
    () => remote.sendCommand("dev1", "open browser", { approved: false }),
    /explicit user approval/,
  );
  const sent = await remote.sendCommand("dev1", "open browser", {
    approved: true,
  });
  assert.equal(sent.sent, true);

  remote.killAll();
  await assert.rejects(
    () => remote.sendCommand("dev1", "open browser", { approved: true }),
    /kill-switch/,
  );
});

test("5. Automation Marketplace packages, signs, audits, and imports bundles", () => {
  const { publicKey, privateKey } = generateSigningKeyPair();
  const bundle = packageBundle({
    name: "daily-check",
    steps: ["open browser", "click Refresh"],
    privateKey,
  });
  const audit = auditBundle(bundle, { publicKey });
  assert.equal(audit.validChecksum, true);
  assert.equal(audit.validSignature, true);
  assert.equal(audit.risks.length, 1);
  assert.throws(
    () => importBundle(bundle, { approved: false, publicKey }),
    /explicit user approval/,
  );
  assert.equal(
    importBundle(bundle, { approved: true, publicKey }).name,
    "daily-check",
  );
});

test("6 & 7. Screen Translator and ScreenshotIndex work with OCR", async (t) => {
  const res = await translateScreen({
    ocrLines: [{ text: "Save", x: 100, y: 200, w: 60, h: 30 }],
    targetLang: "es",
  });
  assert.equal(res.items[0].translated, "Guardar");
  assert.equal(res.annotations[0].action, "translate");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-shots-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "shot1.png"), "png");
  const idx = new ScreenshotIndex();
  idx.indexFolder(dir, { ocrReader: () => "Invoice total $420" });
  assert.equal(idx.search("invoice").length, 1);
});

test("8. Sandboxed PluginHost enforces least-privilege permissions and blocks secrets", async () => {
  const host = new PluginHost();
  assert.throws(
    () => host.register({ id: "bad", permissions: ["shell"] }),
    /Forbidden/,
  );
  host.register({ id: "helper", permissions: ["command", "read_kb"] });
  host.registerCommand("helper", "ping", async (arg, ctx) => {
    let blocked = false;
    try {
      await ctx.readKb("preferences.json");
    } catch (e) {
      blocked = /forbidden/i.test(e.message);
    }
    if (!blocked) throw Error("secret access was not blocked");
    return `pong:${arg}`;
  });
  assert.equal(await host.runCommand("ping", "ok"), "pong:ok");
});

test("10, 11 & 12. Linux parity, E2E encrypted sync, and ShortcutTrainer", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-lin-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(findBundledLinuxWhisper({ resourcesPath: dir }), null);
  const mapped = mapWaylandControlNumbers(
    [{ name: "Save", role: "button", x: 200, y: 150 }],
    { x: 100, y: 50 },
  );
  assert.deepEqual(mapped[0], {
    number: 1,
    name: "Save",
    role: "button",
    x: 100,
    y: 100,
  });

  assert.throws(
    () =>
      encryptSyncBundle({ "workflows.json": "{}" }, "passphrase123", {
        optIn: false,
      }),
    /explicitly enabled/,
  );
  const enc = encryptSyncBundle(
    { "workflows.json": '{"a":1}', "secret.key": "nope" },
    "strong-passphrase",
    { optIn: true },
  );
  const dec = decryptSyncBundle(enc, "strong-passphrase");
  assert.equal(dec["workflows.json"], '{"a":1}');
  assert.equal(dec["secret.key"], undefined);

  const trainer = new ShortcutTrainer();
  assert.equal(
    trainer.recordMouseAction("VS Code", "open file").suggest,
    false,
  );
  const tip = trainer.recordMouseAction("VS Code", "open file");
  assert.equal(tip.suggest, true);
  assert.equal(tip.shortcut, "primary+p");
});
