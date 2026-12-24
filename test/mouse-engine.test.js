const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MOUSE_ACTIONS,
  interpolateCursorPath,
  computeClickableRegion,
  MouseInteractionEngine,
} = require("../app/controls/mouse-engine");
const { createApplicationCore } = require("../app/core");

function makeMockDriver() {
  const log = [];
  let pos = { x: 0, y: 0 };
  return {
    log,
    cursor: () => ({ ...pos }),
    move: async (p) => {
      pos = { ...p };
      log.push({ type: "move", ...p });
    },
    click: async (p) => log.push({ type: "click", ...p }),
    doubleClick: async (p) => log.push({ type: "double_click", ...p }),
    rightClick: async (p) => log.push({ type: "right_click", ...p }),
    drag: async (from, to) => log.push({ type: "drag", from, to }),
    scroll: async (p) => log.push({ type: "scroll", ...p }),
    pressing: () => false,
  };
}

test("interpolateCursorPath generates smooth eased waypoints with adjustable speed", () => {
  const slow = interpolateCursorPath(
    { x: 0, y: 0 },
    { x: 400, y: 200 },
    { speed: 0.5, acceleration: "ease_out" },
  );
  const fast = interpolateCursorPath(
    { x: 0, y: 0 },
    { x: 400, y: 200 },
    { speed: 2.0, acceleration: "ease_in_out" },
  );
  assert.ok(slow.length > fast.length);
  assert.deepEqual(slow[slow.length - 1], { x: 400, y: 200 });
  assert.deepEqual(fast[fast.length - 1], { x: 400, y: 200 });
});

test("MouseInteractionEngine locates buttons/OCR targets, rechecks screen, and verifies clicks", async () => {
  const driver = makeMockDriver();
  let buttonMoved = false;
  const engine = new MouseInteractionEngine({
    driver,
    cursor: driver.cursor,
    delay: async () => {},
    getScreenState: () => ({
      app: { name: "Editor" },
      window: { id: "w1", title: "Main" },
      controls: [
        {
          id: "btn-save",
          name: "Save",
          role: "button",
          x: buttonMoved ? 500 : 100,
          y: 200,
          w: 80,
          h: 32,
        },
      ],
    }),
    verifyOutcome: async () => ({ ok: true, reason: "saved_dialog_closed" }),
  });

  const located = engine.locateTarget({ query: "Save" });
  assert.equal(located.found, true);
  assert.deepEqual(located.center, { x: 140, y: 216 });

  const res = await engine.execute({
    action: "click",
    query: "Save",
    speed: 1.5,
  });
  assert.equal(res.ok, true);
  assert.equal(res.verified, true);
  assert.ok(
    driver.log.some((e) => e.type === "click" && e.x === 140 && e.y === 216),
  );

  // If the target moved before click, pre-action recheck must abort safely
  buttonMoved = true;
  await assert.rejects(
    () =>
      engine.execute({
        action: "click",
        x: 140,
        y: 216,
        target: {
          id: "btn-save",
          name: "Save",
          role: "button",
          x: 100,
          y: 200,
          w: 80,
          h: 32,
        },
      }),
    /Paused/,
  );
});

test("MouseInteractionEngine never repeats uncertain clicks and enforces permissions, approval, and cancellation", async () => {
  const driver = makeMockDriver();
  const core = createApplicationCore();
  await core.lifecycle.initAll();

  const engine = new MouseInteractionEngine({
    driver,
    cursor: driver.cursor,
    delay: async () => {},
    authorizationService: core.authorizationService,
    verifyOutcome: async () => ({ ok: false, reason: "no_visible_change" }),
  });

  // First uncertain click returns verified: false
  const first = await engine.execute({ action: "click", x: 50, y: 50 });
  assert.equal(first.verified, false);

  // Automatic repeat of the same uncertain click is blocked
  await assert.rejects(
    () => engine.execute({ action: "click", x: 51, y: 51 }),
    /cannot be automatically repeated/,
  );

  // Drag is HIGH risk and requires trusted_ui approval
  await assert.rejects(
    () => engine.execute({ action: "drag", x: 10, y: 10, toX: 200, toY: 200 }),
    /requires explicit trusted UI approval/,
  );

  // With trusted_ui approval, drag succeeds
  const dragRes = await engine.execute({
    action: "drag",
    x: 10,
    y: 10,
    toX: 200,
    toY: 200,
    approval: { approved: true, source: "trusted_ui" },
  });
  assert.equal(dragRes.action, "drag");

  // Revoking mouse_input permission blocks execution
  core.permissionService.setPermission("mouse_input", false);
  await assert.rejects(
    () => engine.execute({ action: "scroll", dy: -120 }),
    /disabled or revoked/,
  );

  // Immediate cancellation via AbortController
  core.permissionService.setPermission("mouse_input", true);
  const ac = new AbortController();
  ac.abort(Error("Stopped by user"));
  await assert.rejects(
    () => engine.execute({ action: "move", x: 300, y: 300, signal: ac.signal }),
    /Stopped by user/,
  );

  assert.equal(MOUSE_ACTIONS.length, 6);
  const reg = computeClickableRegion({ x: 10, y: 20, w: 40, h: 20 });
  assert.deepEqual(reg.center, { x: 30, y: 30 });

  await core.lifecycle.shutdownAll();
});

test("MouseInteractionEngine defaults, cursor settings validation, and bar mic UI controls", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { setOption } = require("../app/options");

  const driver = makeMockDriver();
  const engine = new MouseInteractionEngine({ driver, delay: async () => {} });
  const updated = engine.setDefaults({
    speed: "fast",
    acceleration: "ease_in_out",
    preview: false,
  });
  assert.equal(updated.speed, 1.8);
  assert.equal(updated.acceleration, "ease_in_out");
  assert.equal(updated.preview, false);

  assert.deepEqual(setOption({}, "cursorSpeed", "fast"), {
    cursorSpeed: "fast",
  });
  assert.deepEqual(setOption({}, "cursorAcceleration", "linear"), {
    cursorAcceleration: "linear",
  });
  assert.deepEqual(setOption({}, "cursorPreview", false), {
    cursorPreview: false,
  });
  assert.throws(() => setOption({}, "cursorSpeed", "warp"));

  const barHtml = fs.readFileSync(
    path.join(__dirname, "..", "app", "bar.html"),
    "utf8",
  );
  assert.match(barHtml, /id="mic-pill"/);
  assert.match(barHtml, /id="mic-pause"/);
});
