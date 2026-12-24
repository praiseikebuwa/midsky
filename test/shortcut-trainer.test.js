const test = require("node:test");
const assert = require("node:assert/strict");
const { ShortcutTrainer } = require("../app/shortcut-trainer");

test("ShortcutTrainer suggests shortcut after repeated actions and respects cooldown", () => {
  const trainer = new ShortcutTrainer({
    threshold: 3,
    windowMs: 60_000,
    cooldownMs: 300_000,
    platform: "win32",
  });

  assert.equal(
    trainer.record({ app: "Visual Studio Code", action: "Save", now: 1000 }),
    null,
  );
  assert.equal(
    trainer.record({ app: "Visual Studio Code", action: "Save", now: 2000 }),
    null,
  );
  const tip = trainer.record({
    app: "Visual Studio Code",
    action: "Save",
    now: 3000,
  });
  assert.equal(tip.shortcut, "Ctrl+S");
  assert.match(tip.tip, /Ctrl\+S/);

  // Within cooldown: should not nag again
  assert.equal(
    trainer.record({ app: "Visual Studio Code", action: "Save", now: 4000 }),
    null,
  );
  assert.equal(
    trainer.record({ app: "Visual Studio Code", action: "Save", now: 5000 }),
    null,
  );
  assert.equal(
    trainer.record({ app: "Visual Studio Code", action: "Save", now: 6000 }),
    null,
  );
});

test("ShortcutTrainer maps app-specific shortcuts for VS Code and browsers", () => {
  const trainer = new ShortcutTrainer({ threshold: 1, platform: "win32" });
  assert.equal(
    trainer.record({ app: "Code", action: "Open Terminal", now: 1000 })
      .shortcut,
    "Ctrl+`",
  );
  assert.equal(
    trainer.record({ app: "Google Chrome", action: "New Tab", now: 2000 })
      .shortcut,
    "Ctrl+T",
  );
});
