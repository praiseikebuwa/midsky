const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  understandScreen,
  locateElements,
  analyzeRegion,
  compareFrames,
  revalidateTarget,
  analyzeWithLocalVision,
  interpretDesktop,
  validateElementInteraction,
  ScreenActivityMonitor,
  verifyExportResult,
  normalizeBoundingBox,
  fuseVisualTargets,
  VisualTargetLocator,
} = require("../app/vision");
const { MouseInteractionEngine } = require("../app/controls/mouse-engine");

test("understandScreen, locateElements, and analyzeRegion recognize UI controls and states", () => {
  const screen = understandScreen({
    app: { name: "Settings" },
    window: {
      id: "w1",
      title: "Preferences",
      bounds: { x: 0, y: 0, width: 1000, height: 800 },
    },
    controls: [
      { id: "c1", role: "button", name: "Save", x: 800, y: 700, w: 80, h: 34 },
      {
        id: "c2",
        role: "textfield",
        name: "Search",
        x: 100,
        y: 50,
        w: 200,
        h: 32,
      },
      {
        id: "c3",
        role: "menuitem",
        name: "File",
        x: 20,
        y: 10,
        w: 40,
        h: 20,
        state: false,
      },
      {
        id: "c4",
        role: "dialog",
        name: "Confirm",
        x: 300,
        y: 300,
        w: 400,
        h: 200,
      },
      { id: "c5", role: "button", name: "⚙", x: 950, y: 20, w: 24, h: 24 },
    ],
    ocrText: "Save changes",
  });

  assert.equal(screen.app, "Settings");
  assert.equal(screen.window.title, "Preferences");
  assert.equal(screen.buttons.length, 2);
  assert.equal(screen.inputs.length, 1);
  assert.equal(screen.menus.length, 1);
  assert.equal(screen.dialogs.length, 1);
  assert.equal(screen.icons.length, 1);
  assert.equal(screen.visualStates.length, 1);
  assert.match(screen.viewing, /Settings — Preferences/);

  const located = locateElements(screen, "click save button");
  assert.equal(located[0].control.name, "Save");

  const region = analyzeRegion(screen, { x: 0, y: 0, w: 250, h: 100 });
  assert.equal(region.controlCount, 2);
});

test("compareFrames and revalidateTarget catch moved, resized, or changed targets", () => {
  const before = {
    window: { id: "w1", bounds: { x: 0, y: 0, width: 1000, height: 800 } },
    controls: [
      { id: "c1", role: "button", name: "Submit", x: 500, y: 500, state: true },
    ],
    pixels: Buffer.from([1, 2, 3, 4]),
  };

  assert.equal(
    revalidateTarget(
      {
        id: "c1",
        name: "Submit",
        role: "button",
        x: 500,
        y: 500,
        state: true,
        windowId: "w1",
        windowBounds: { x: 0, y: 0, width: 1000, height: 800 },
      },
      before,
    ).valid,
    true,
  );

  // Window moved -> invalid
  const movedWindow = {
    ...before,
    window: { id: "w1", bounds: { x: 100, y: 0, width: 1000, height: 800 } },
  };
  assert.equal(
    revalidateTarget(
      {
        id: "c1",
        windowId: "w1",
        windowBounds: { x: 0, y: 0, width: 1000, height: 800 },
      },
      movedWindow,
    ).valid,
    false,
  );

  // Control state changed -> invalid
  const stateChanged = {
    ...before,
    controls: [
      {
        id: "c1",
        role: "button",
        name: "Submit",
        x: 500,
        y: 500,
        state: false,
      },
    ],
  };
  assert.equal(
    revalidateTarget({ id: "c1", x: 500, y: 500, state: true }, stateChanged)
      .valid,
    false,
  );
  assert.equal(compareFrames(before, stateChanged).stateChanges.length, 1);
});

test("analyzeWithLocalVision delegates to configured local vision client", async () => {
  await assert.rejects(() => analyzeWithLocalVision({}), /not configured/);
  const out = await analyzeWithLocalVision({
    client: { ask: async (prompt) => `Local saw: ${prompt}` },
    prompt: "Find Save",
    frame: "data:image/jpeg;base64,AA==",
  });
  assert.equal(out, "Local saw: Find Save");
});

test("interpretDesktop distinguishes confirmed elements from uncertain guesses, builds annotations, and explains dialogs/charts/errors", () => {
  const res = interpretDesktop({
    question: "Where is the export button?",
    app: { name: "Studio" },
    window: { id: "w1", title: "Report" },
    controls: [
      {
        id: "b1",
        role: "button",
        name: "Export",
        x: 700,
        y: 100,
        w: 80,
        h: 32,
      },
    ],
    ocrLines: [
      { text: "Quarterly Revenue", confidence: 0.92, x: 50, y: 50 },
      { text: "blurry text", confidence: 0.4, x: 200, y: 400 },
    ],
  });
  assert.match(res.explanation, /Found “Export”/);
  assert.equal(res.annotations.length, 2);
  assert.equal(res.annotations[0].action, "ring");
  assert.equal(res.annotations[1].action, "label");
  assert.equal(res.detectedElements.length, 2);
  assert.equal(res.uncertainGuesses.length, 1);
  assert.equal(res.uncertainGuesses[0].certainty, "uncertain");

  // Uncertain element cannot be interacted with
  const blocked = validateElementInteraction({
    element: res.uncertainGuesses[0],
    intendedAction: "click",
    currentScreen: res.screen,
  });
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason, /uncertain/);

  // Missing intended action is rejected
  const noAction = validateElementInteraction({
    element: res.detectedElements[0],
    intendedAction: null,
    currentScreen: res.screen,
  });
  assert.equal(noAction.allowed, false);

  // Error, chart, and dialog interpretations
  const errRes = interpretDesktop({
    question: "Why is this application showing an error?",
    ocrText: "SQLITE_ERROR: no such table: invoices",
  });
  assert.equal(errRes.errorAnalysis.category, "database");

  const chartRes = interpretDesktop({
    question: "Explain this chart.",
    ocrText: "Revenue grew 12% to 45% in Q4.",
  });
  assert.equal(chartRes.chartAnalysis.detected, true);
  assert.match(chartRes.explanation, /12%/);

  const dialogRes = interpretDesktop({
    question: "Tell me what this dialog means.",
    controls: [
      { id: "d1", role: "dialog", name: "Delete file?", x: 300, y: 300 },
      { id: "b1", role: "button", name: "Delete", x: 350, y: 400 },
      { id: "b2", role: "button", name: "Cancel", x: 450, y: 400 },
    ],
  });
  assert.equal(dialogRes.dialogAnalysis.actions.length, 2);
  assert.match(dialogRes.explanation, /Delete, Cancel/);
});

test("ScreenActivityMonitor enforces opt-in, sensitive-app guard, no default history, and verifies export completion", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-act-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const monitor = new ScreenActivityMonitor();
  assert.throws(() => monitor.start({ optIn: false }), /explicitly enabled/);

  const st = monitor.start({ optIn: true });
  assert.equal(st.active, true);
  assert.equal(st.visibleIndicator, "Screen monitoring active");
  assert.equal(st.retainHistory, false);

  // Sensitive app is skipped unless authorized
  const sensitive = monitor.observe({
    app: { name: "1Password" },
    window: { id: "w-sec", title: "Vault" },
  });
  assert.equal(sensitive.skipped, true);
  assert.equal(sensitive.reason, "sensitive_app");

  // Frame 1: Export in progress (40%)
  const f1 = monitor.observe({
    app: { name: "Studio" },
    window: { id: "w1", title: "Document" },
    controls: [{ id: "c1", role: "button", name: "Export", state: false }],
    ocrText: "Exporting document 40%",
  });
  assert.ok(
    f1.events.some((e) => e.type === "progress_update" && e.percent === 40),
  );

  // Frame 2: New dialog + state change + error + notification + export complete
  const f2 = monitor.observe({
    app: { name: "Studio" },
    window: { id: "w2", title: "Export Complete" },
    controls: [
      { id: "c1", role: "button", name: "Export", state: true },
      { id: "d1", role: "dialog", name: "Done" },
    ],
    ocrText: "Export completed. Notification: saved.",
  });
  assert.ok(f2.events.some((e) => e.type === "new_window"));
  assert.ok(f2.events.some((e) => e.type === "dialog_opened"));
  assert.ok(f2.events.some((e) => e.type === "state_change"));
  assert.ok(f2.events.some((e) => e.type === "notification"));
  assert.ok(f2.events.some((e) => e.type === "operation_completed"));
  assert.equal(monitor.events.length, 0); // No history retained by default

  const outFile = path.join(dir, "export.pdf");
  assert.equal(verifyExportResult(f2, outFile).ok, false);
  fs.writeFileSync(outFile, "%PDF-1.4\n");
  assert.equal(verifyExportResult(f2, outFile).ok, true);

  monitor.stop();
  assert.equal(monitor.status().active, false);
});

test("normalizeBoundingBox handles different screen resolutions, DPI scaling, and shifted monitors", () => {
  // 1280x720 at 100% scale (grid1000)
  const hd = normalizeBoundingBox(
    { x: 500, y: 500, w: 100, h: 50 },
    {
      displayBounds: { x: 0, y: 0, width: 1280, height: 720 },
      coordinateSpace: "grid1000",
    },
  );
  assert.deepEqual(hd.box, { x: 640, y: 360, w: 128, h: 36 });
  assert.deepEqual(hd.center, { x: 704, y: 378 });

  // 3840x2160 physical pixels at 200% DPI scaling on secondary monitor offset x:1920
  const hidpi = normalizeBoundingBox(
    { x: 2400, y: 400, w: 200, h: 80 },
    {
      displayBounds: { x: 1920, y: 0, width: 1920, height: 1080 },
      scaleFactor: 2.0,
      coordinateSpace: "physical",
    },
  );
  // 2400 / 2 = 1200 -> clamped inside [1920, 3840) => 1920
  assert.equal(hidpi.box.x, 1920);
  assert.equal(hidpi.box.y, 200);
  assert.equal(hidpi.box.w, 100);
  assert.equal(hidpi.box.h, 40);

  // 1920x1080 at 150% DPI scaling
  const scale150 = normalizeBoundingBox(
    { x: 300, y: 150, w: 150, h: 60 },
    {
      displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1.5,
      coordinateSpace: "physical",
    },
  );
  assert.deepEqual(scale150.box, { x: 200, y: 100, w: 100, h: 40 });
  assert.deepEqual(scale150.center, { x: 250, y: 120 });
});

test("VisualTargetLocator fuses accessibility, OCR, and vision detections, emits preview, and integrates with MouseInteractionEngine", async () => {
  const fused = fuseVisualTargets({
    controls: [
      {
        id: "btn-ok",
        role: "button",
        name: "Submit",
        x: 400,
        y: 300,
        w: 100,
        h: 40,
      },
    ],
    ocrLines: [
      { text: "Submit", x: 405, y: 305, w: 90, h: 30, confidence: 0.91 },
      { text: "Export PDF", x: 700, y: 120, w: 110, h: 28, confidence: 0.88 },
    ],
    visionDetections: [
      {
        role: "icon",
        name: "Settings",
        x: 920,
        y: 20,
        w: 32,
        h: 32,
        confidence: 0.86,
      },
    ],
  });

  const submit = fused.find((f) => f.name === "Submit");
  assert.ok(submit.sources.includes("accessibility"));
  assert.ok(submit.sources.includes("ocr"));
  assert.ok(submit.confidence > 0.92);

  let previews = [];
  let capturedCount = 0;
  const locator = new VisualTargetLocator({
    captureScreen: async () => {
      capturedCount += 1;
      return {
        app: { name: "Browser" },
        window: {
          id: "w1",
          title: "Dashboard",
          bounds: { x: 100, y: 50, width: 1200, height: 800 },
        },
        controls: [
          {
            id: "btn-ok",
            role: "button",
            name: "Submit",
            x: 400,
            y: 300,
            w: 100,
            h: 40,
          },
        ],
        ocrLines: [
          {
            text: "Export PDF",
            x: 700,
            y: 120,
            w: 110,
            h: 28,
            confidence: 0.88,
          },
        ],
      };
    },
    onPreview: (ann) => {
      previews = ann;
    },
  });

  const clicks = [];
  const driver = {
    move: async () => {},
    click: async (p) => clicks.push(p),
    pressing: () => false,
  };
  const mouse = new MouseInteractionEngine({
    driver,
    cursor: () => ({ x: 0, y: 0 }),
    visionLocator: locator,
    delay: async () => {},
  });

  const res = await mouse.execute({
    action: "click",
    query: "Export PDF",
    preview: true,
  });
  assert.equal(capturedCount, 1);
  assert.equal(res.ok, true);
  assert.deepEqual(clicks[0], { x: 755, y: 134 });
  assert.ok(previews.some((a) => a.action === "ring"));
  assert.ok(res.previewAnnotations.some((a) => a.action === "label"));

  // Detect window move or target disappearance on revalidation
  const movedCheck = locator.revalidate(
    {
      id: "btn-ok",
      name: "Submit",
      role: "button",
      x: 400,
      y: 300,
      windowBounds: { x: 100, y: 50, width: 1200, height: 800 },
    },
    {
      app: { name: "Browser" },
      window: {
        id: "w1",
        title: "Dashboard",
        bounds: { x: 250, y: 50, width: 1200, height: 800 },
      },
      controls: [],
    },
  );
  assert.equal(movedCheck.valid, false);
  assert.match(movedCheck.reason, /Window moved/);
});
