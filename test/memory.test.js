const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MEMORY_CATEGORIES,
  MemoryStore,
  containsSecret,
} = require("../app/memory");
const { planObjective } = require("../app/agent");

test("MemoryStore enforces explicit approval, 10 categories, and secret filtering", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-mem-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.equal(MEMORY_CATEGORIES.length, 10);
  const store = new MemoryStore(dir);

  assert.throws(
    () =>
      store.save({
        category: "user_preferences",
        content: "Prefer dark mode",
        approved: false,
      }),
    /explicitly approved/,
  );

  for (const secret of [
    "sk-proj-1234567890abcdef",
    "password=mysecretpass",
    "Bearer eyJhbGciOiJIUzI1NiJ9.payload",
    "AIzaSyDummyKey123456789012345",
  ]) {
    assert.equal(containsSecret(secret), true);
    assert.throws(
      () =>
        store.save({
          category: "dev_environment",
          content: secret,
          approved: true,
        }),
      /Refused to store/,
    );
  }
});

test("MemoryStore supports search, update, conflicts, expiration, export/import, and delete", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-mem2-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new MemoryStore(dir);

  const m1 = store.save({
    category: "dev_environment",
    key: "framework",
    content: "Use SvelteKit for web projects",
    tags: ["web", "framework"],
    approved: true,
    now: 1000,
  });
  store.save({
    category: "dev_environment",
    key: "framework",
    content: "Use Next.js for web projects",
    approved: true,
    now: 1001,
  });
  store.save({
    category: "conversation_summaries",
    key: "temp-note",
    content: "Temporary sprint reminder",
    ttlMs: 500,
    approved: true,
    now: 1000,
  });

  // Conflicts detected on same category + key with different content
  const conflicts = store.findConflicts(1100);
  assert.equal(conflicts.length, 1);

  // Expiration removes temp-note after TTL
  assert.equal(store.expire(2000), 1);
  assert.equal(store.search("SvelteKit", { now: 2000 }).length, 1);

  // Update outdated info
  const updated = store.update(
    m1.id,
    { content: "Use React for web projects" },
    2100,
  );
  assert.equal(updated.content, "Use React for web projects");

  // Export and import into another store
  const exported = store.exportAll();
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-mem-import-"));
  t.after(() => fs.rmSync(dir2, { recursive: true, force: true }));
  const store2 = new MemoryStore(dir2);
  assert.throws(() => store2.importAll(exported), /explicit user approval/);
  assert.equal(store2.importAll(exported, { approved: true }), 2);

  assert.equal(store.remove(m1.id), true);
  store.clear();
  assert.equal(store.list().length, 0);
});

test("planObjective retrieves relevant approved memories before planning", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-mem-plan-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new MemoryStore(dir);

  store.save({
    category: "dev_environment",
    key: "test-runner",
    content: "Always run node --test for this TypeScript project",
    approved: true,
  });

  const plan = await planObjective("Inspect project and fix bugs", {
    memoryStore: store,
  });
  assert.equal(plan.memoryContext.length, 1);
  assert.match(plan.memoryContext[0].content, /node --test/);
});
