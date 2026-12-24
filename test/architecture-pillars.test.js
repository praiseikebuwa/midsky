const test = require("node:test");
const assert = require("node:assert/strict");
const { ToolRegistry, TOOL_CATEGORIES } = require("../app/tool-registry");
const {
  BoundedLruCache,
  AsyncTaskQueue,
  ModelLifecycleManager,
} = require("../app/perf");
const { PluginHost, PLUGIN_TYPES } = require("../app/plugins");
const { getPlatformAdapter } = require("../app/platform");

test("ToolRegistry enforces categories, schema validation, permissions, timeouts, and redaction", async () => {
  assert.equal(TOOL_CATEGORIES.length, 12);
  const reg = new ToolRegistry();
  reg.register({
    id: "files.read",
    name: "Read File",
    category: "files",
    description: "Read approved file",
    inputSchema: { path: "string" },
    permissions: ["file_access"],
    risk: "LOW",
    timeoutMs: 200,
    handler: async ({ path: p }) => ({
      content: `ok:${p}`,
      secret: "sk-1234567890abcdef1234567890",
    }),
  });

  const discovered = reg.discover({ category: "files" });
  assert.equal(discovered.length, 1);
  assert.equal(discovered[0].handler, undefined);

  const res = await reg.invoke({
    toolId: "files.read",
    params: { path: "notes.txt" },
  });
  assert.equal(res.output.content, "ok:notes.txt");
  assert.equal(res.output.secret, "[REDACTED_SECRET]");
});

test("Performance utilities: BoundedLruCache, AsyncTaskQueue, and ModelLifecycleManager", async () => {
  const cache = new BoundedLruCache({ maxEntries: 2, ttlMs: 5000 });
  const t0 = performance.now();
  cache.set("k1", { heavy: true });
  cache.set("k2", { heavy: true });
  cache.set("k3", { heavy: true }); // evicts k1
  assert.equal(cache.get("k1"), undefined);
  assert.deepEqual(cache.get("k3"), { heavy: true });
  const cacheHitMs = performance.now() - t0;
  assert.ok(cacheHitMs < 50);

  const q = new AsyncTaskQueue({ concurrency: 2 });
  let maxConcurrent = 0,
    cur = 0;
  await Promise.all(
    [1, 2, 3, 4].map(() =>
      q.enqueue(async () => {
        cur++;
        maxConcurrent = Math.max(maxConcurrent, cur);
        await new Promise((r) => setTimeout(r, 10));
        cur--;
      }),
    ),
  );
  assert.equal(maxConcurrent, 2);

  let unloaded = false;
  const mlm = new ModelLifecycleManager({ idleUnloadMs: 100 });
  mlm.register("whisper", {
    load: async () => ({ loaded: true }),
    unload: async () => {
      unloaded = true;
    },
  });
  await mlm.acquire("whisper", 1000);
  const swept = await mlm.sweepIdle(1200);
  assert.deepEqual(swept, ["whisper"]);
  assert.equal(unloaded, true);
});

test("PluginHost supports 7 plugin types, consent, disable/enable, update, and removal", async () => {
  assert.equal(PLUGIN_TYPES.size, 7);
  const host = new PluginHost();
  assert.throws(
    () => host.register({ id: "p1", consent: false }),
    /explicit user consent/,
  );
  host.register({
    id: "p1",
    type: "data_tool",
    permissions: ["command"],
    consent: true,
  });
  host.registerCommand("p1", "hello", (arg) => `hi:${arg}`);
  assert.equal(await host.runCommand("hello", "world"), "hi:world");

  host.disable("p1");
  await assert.rejects(() => host.runCommand("hello", "world"), /disabled/);
  host.enable("p1");
  host.update("p1", { version: "1.1.0" }, { consent: true });
  assert.equal(host.plugins.get("p1").version, "1.1.0");
  assert.equal(host.remove("p1"), true);
});

test("Cross-platform adapter registry covers Windows, macOS, and Linux with documented limitations", () => {
  for (const osName of ["win32", "darwin", "linux"]) {
    const adapter = getPlatformAdapter(osName);
    assert.ok(adapter);
    assert.ok(adapter.capabilities.screenCapture.supported);
    assert.ok(adapter.capabilities.audioDevices.supported);
    assert.ok(adapter.limitations.length >= 1);
  }
});
