const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MonitorStore,
  MIN_INTERVAL_MS,
  checkMonitor,
} = require("../app/monitor");

test("MonitorStore validates URLs, enforces rate-limit floor, pause/resume, expiration, and delete", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-mon-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const store = new MonitorStore(dir);
  assert.throws(
    () => store.register({ url: "http://example.org" }),
    /https:\/\//,
  );

  const mon = store.register({
    id: "m1",
    url: "https://example.org/pricing",
    kind: "price",
    intervalMs: 1000, // below MIN_INTERVAL_MS -> clamped
    keywords: ["discount", "release"],
    notificationMethod: "bar",
    expiresAt: 50000,
    now: 1000,
  });
  assert.equal(mon.intervalMs, MIN_INTERVAL_MS);

  store.pause("m1");
  assert.equal(store.get("m1").status, "paused");
  store.resume("m1");
  assert.equal(store.get("m1").status, "active");

  assert.deepEqual(store.expire(60000), ["m1"]);
  assert.equal(store.get("m1").status, "expired");
  assert.equal(store.remove("m1"), true);
});

test("checkMonitor detects changes, keywords, price changes, rate limits, and security gates", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-chk-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const store = new MonitorStore(dir);
  store.register({
    id: "m1",
    url: "https://shop.example/laptop",
    kind: "price",
    intervalMs: 60000,
    keywords: ["discount"],
    notificationMethod: "bar",
    now: 1000,
  });

  let html = "<p>Laptop Pro costs $999. Standard shipping.</p>";
  const fetchPage = async () => html;

  // 1. Initial baseline
  const r1 = await checkMonitor(store, "m1", { fetchPage, now: 1000 });
  assert.equal(r1.firstCheck, true);
  assert.equal(r1.changed, false);

  // 2. Rate-limited before intervalMs elapses
  const skipped = await checkMonitor(store, "m1", { fetchPage, now: 2000 });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.reason, "rate_limit");

  // 3. Price & keyword change after interval
  html = "<p>Laptop Pro costs $849. Holiday discount active.</p>";
  const r2 = await checkMonitor(store, "m1", { fetchPage, now: 70000 });
  assert.equal(r2.changed, true);
  assert.equal(r2.important, true);
  assert.equal(r2.notify, true);
  assert.deepEqual(r2.matchedKeywords, ["discount"]);
  assert.deepEqual(r2.priceChanges, { from: ["$999"], to: ["$849"] });
  assert.equal(store.get("m1").history.length, 2);

  // 4. Security gate blocks without bypassing
  html = "<p>Please complete reCAPTCHA to continue.</p>";
  const r3 = await checkMonitor(store, "m1", { fetchPage, now: 140000 });
  assert.equal(r3.skipped, true);
  assert.equal(r3.reason, "security_gate");
  assert.equal(store.get("m1").status, "blocked");
});
