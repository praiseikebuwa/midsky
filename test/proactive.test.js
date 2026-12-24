const test = require("node:test");
const assert = require("node:assert/strict");
const { ProactiveEngine } = require("../app/proactive");

test("ProactiveEngine anticipates context-aware workflows without acting silently or touching sensitive apps", () => {
  const engine = new ProactiveEngine({ cooldownMs: 1000 });

  // Sensitive app -> no suggestion
  assert.equal(
    engine.suggest({
      app: "1Password",
      windowTitle: "Vault",
      downloadsCount: 10,
    }),
    null,
  );

  // Downloads clutter -> preview-only organize suggestion
  const dl = engine.suggest({
    app: "Explorer",
    windowTitle: "Downloads",
    downloadsCount: 7,
    now: 100,
  });
  assert.equal(dl.key, "organize-downloads");
  assert.equal(dl.command, "organize downloads");

  // Dismissing puts suggestion on cooldown
  assert.equal(engine.dismiss(undefined, 100), true);
  assert.equal(
    engine.suggest({
      app: "Explorer",
      windowTitle: "Downloads",
      downloadsCount: 7,
      now: 500,
    }),
    null,
  );
  // After cooldown, suggestion can reappear
  assert.equal(
    engine.suggest({
      app: "Explorer",
      windowTitle: "Downloads",
      downloadsCount: 7,
      now: 1200,
    }).key,
    "organize-downloads",
  );

  // Coding / error context -> debug suggestion
  const err = engine.suggest({
    app: "VS Code",
    windowTitle: "TypeError: failed test",
    hasError: true,
    now: 1200,
  });
  assert.equal(err.key, "debug-error");
  assert.equal(err.requiresApproval, true);
});
