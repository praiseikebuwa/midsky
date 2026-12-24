const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  BlenderService,
  validateBlenderScript,
  assertApprovedPath,
  detectBlender,
  executeBlenderScript,
  isBlenderIntent,
} = require("../app/blender");
const { planObjective } = require("../app/agent");
const { createApplicationCore } = require("../app/core");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "midsky-blender-test-"));
}

test("Blender script security validator and approved-path enforcement", () => {
  assert.equal(
    validateBlenderScript("import bpy\nbpy.ops.mesh.primitive_cube_add()"),
    true,
  );
  assert.throws(
    () => validateBlenderScript("import os\nos.system('calc')"),
    /Unsafe Python/,
  );
  assert.throws(
    () => validateBlenderScript("import subprocess"),
    /Unsafe Python/,
  );
  assert.throws(() => validateBlenderScript("import socket"), /Unsafe Python/);
  assert.throws(() => validateBlenderScript("eval('1+1')"), /Unsafe Python/);

  const approved = os.tmpdir();
  assert.throws(
    () => assertApprovedPath("../evil.blend", [approved]),
    /Path traversal/,
  );
  assert.throws(
    () => assertApprovedPath("C:\\Windows\\System32\\evil.blend", [approved]),
    /outside approved directories/,
  );
});

test("Natural-language Blender requests integrate into standard Agent Mode planning", async () => {
  assert.equal(
    isBlenderIntent("Create a realistic human character and make him walk"),
    true,
  );
  assert.equal(
    isBlenderIntent("Change the clothes to black and render in higher quality"),
    true,
  );
  assert.equal(isBlenderIntent("Organize my Downloads folder"), false);

  const plan = await planObjective(
    "Create a realistic human character and make him walk",
  );
  assert.ok(plan.tasks.some((t) => t.id === "blender-detect"));
  assert.ok(plan.tasks.some((t) => t.id === "blender-model"));
  assert.ok(
    plan.tasks.some((t) => t.id === "blender-save" && t.needsApproval === true),
  );

  const core = createApplicationCore();
  const blenderTools = core.toolRegistry
    .discover()
    .filter((t) => t.id.startsWith("blender."));
  assert.equal(blenderTools.length, 3);
});

test("Real Blender execution: create character + rig + animation, inspect, edit, export OBJ, render PNG, and handle script errors", async (t) => {
  const info = await detectBlender();
  if (!info.installed) {
    t.skip("Blender executable not installed on this host");
    return;
  }

  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const svc = new BlenderService({ approvedDirs: [dir] });
  const detected = await svc.detect();
  assert.equal(detected.installed, true);
  assert.ok(detected.version);

  const blendPath = path.join(dir, "hero.blend");
  const renderPath = path.join(dir, "hero.png");
  const objPath = path.join(dir, "hero.obj");
  const mp4Path = path.join(dir, "hero-walk.mp4");
  const previewPath = path.join(dir, "hero-preview.png");

  // 1. Create multi-bone IK rigged character + walk preset + procedural PBR prop + Smart UV
  const created = await svc.createScene({
    objects: [
      {
        kind: "cube",
        name: "Crate",
        location: [2, 0, 0.5],
        materialPreset: "wood",
        color: [0.45, 0.25, 0.1],
        uvUnwrap: true,
      },
    ],
    character: {
      name: "Hero",
      clothingColor: [0.1, 0.2, 0.8],
      heightScale: 1.0,
      materialPreset: "fabric",
    },
    animation: { preset: "walk", frameStart: 1, frameEnd: 12 },
    lighting: true,
    camera: true,
    savePath: blendPath,
    renderPath,
  });
  assert.equal(created.ok, true);
  assert.equal(fs.existsSync(blendPath), true);
  assert.equal(fs.existsSync(renderPath), true);
  const rig = created.result.objects.find(
    (o) => o.name === "Hero_Rig" && o.type === "ARMATURE",
  );
  assert.ok(rig);
  assert.ok(rig.bones.includes("pelvis"));
  assert.ok(rig.bones.includes("ik_foot_L"));
  assert.ok(rig.ikConstraints.includes("shin_L"));
  assert.ok(rig.ikConstraints.includes("shin_R"));
  const crate = created.result.objects.find((o) => o.name === "Crate");
  assert.ok(crate.uvLayers >= 1);
  assert.ok(crate.materials.length >= 1);
  assert.ok(created.result.objects.some((o) => o.name === "Hero_Torso"));

  // 2. Reopen and inspect saved .blend
  const inspected = await svc.inspectScene({ blendFile: blendPath });
  assert.ok(inspected.objectCount >= 8);
  assert.equal(inspected.frameEnd, 12);

  // 2b. Render MP4 animation + viewport preview frame
  const animRes = await svc.renderAnimation({
    blendFile: blendPath,
    outputPath: mp4Path,
    frameStart: 1,
    frameEnd: 3,
    fps: 24,
    previewFramePath: previewPath,
  });
  assert.equal(animRes.ok, true);
  assert.equal(fs.existsSync(mp4Path), true);
  assert.equal(fs.existsSync(previewPath), true);
  assert.equal(svc.lastPreview.path, previewPath);

  // 3. Conversational edit: make character taller, clothes black, slower animation
  const edited = await svc.editScene({
    blendFile: blendPath,
    targetName: "Hero",
    scaleFactor: 1.2,
    clothingColor: [0.02, 0.02, 0.02],
    slowerFactor: 2,
    savePath: blendPath,
  });
  assert.equal(edited.result.frameEnd, 24);

  // 4. Export OBJ asset and verify on disk
  const exported = await svc.exportAsset({
    blendFile: blendPath,
    outputPath: objPath,
    format: "obj",
  });
  assert.equal(exported.result.format, "obj");
  assert.equal(fs.existsSync(objPath), true);

  // 5. Recover cleanly from a failed Blender Python script
  await assert.rejects(
    () =>
      executeBlenderScript({
        executable: detected.executable,
        script: "import bpy\nraise RuntimeError('Simulated bpy failure')",
        approvedDirs: [dir],
      }),
    /Blender execution failed/,
  );
});

test("Real Blender conversational persistence: create character, modify shirt, animate walk, restart MidSky, and fix legs", async (t) => {
  const info = await detectBlender();
  if (!info.installed) {
    t.skip("Blender executable not installed on this host");
    return;
  }

  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const blendFile = path.join(dir, "char-session.blend");
  const convId = "conv-blender-1";

  const svc1 = new BlenderService({ approvedDirs: [dir], userDataDir: dir });
  await svc1.detect();

  // 1. Create a realistic human character
  await svc1.conversationalStep({
    conversationId: convId,
    instruction: "Create a realistic human character.",
    blendFile,
  });

  // 2. Modify existing character (no blendFile passed — resolved from conversation!)
  await svc1.conversationalStep({
    conversationId: convId,
    instruction: "Give him a black shirt.",
  });

  // 3. Animate existing character
  const walked = await svc1.conversationalStep({
    conversationId: convId,
    instruction: "Make him walk.",
  });
  const rigsBeforeRestart = walked.result.objects.filter(
    (o) => o.type === "ARMATURE",
  );
  assert.equal(rigsBeforeRestart.length, 1);

  // 4. Simulate closing & reopening MidSky with a brand-new BlenderService instance
  const svc2 = new BlenderService({ approvedDirs: [dir], userDataDir: dir });
  await svc2.detect();

  const restored = svc2.sessions.getProjectForConversation(convId);
  assert.ok(restored);
  assert.equal(restored.blendFile, path.resolve(blendFile));
  assert.ok(restored.completedSteps.includes("create_scene"));
  assert.ok(restored.completedSteps.includes("edit_material"));
  assert.ok(restored.completedSteps.includes("animate_walk"));

  // 5. Conversational correction after restart
  const fixed = await svc2.conversationalStep({
    conversationId: convId,
    instruction: "The legs are moving incorrectly.",
  });
  const rigsAfterFix = fixed.result.objects.filter(
    (o) => o.type === "ARMATURE",
  );
  assert.equal(rigsAfterFix.length, 1);
  const updatedProj = svc2.sessions.getProjectForConversation(convId);
  assert.ok(updatedProj.completedSteps.includes("fix_leg_animation"));
  assert.ok(updatedProj.history.some((h) => h.correction));
});

test("Real Blender conversational object creation: make a table in Blender", async (t) => {
  const info = await detectBlender();
  if (!info.installed) {
    t.skip("Blender executable not installed on this host");
    return;
  }

  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const svc = new BlenderService({ approvedDirs: [dir], userDataDir: dir });
  await svc.detect();

  const res = await svc.conversationalStep({
    conversationId: "conv-table",
    instruction: "make a table in Blender",
  });
  assert.equal(res.ok, true);
  assert.ok(fs.existsSync(res.blendFile));
  const names = res.result.objects.map((o) => o.name);
  assert.ok(names.includes("Table_Top"));
  assert.ok(names.includes("Table_Leg_1"));
  assert.ok(names.includes("Table_Leg_4"));
});
