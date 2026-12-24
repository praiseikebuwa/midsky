const fs = require("node:fs");
const path = require("node:path");
const {
  validateBlenderScript,
  assertApprovedPath,
  detectBlender,
  executeBlenderScript,
  launchBlender,
} = require("./runner");
const {
  isBlenderIntent,
  buildInspectScript,
  buildSceneScript,
  buildAnimationRenderScript,
  buildEditScript,
  buildExportScript,
} = require("./generator");
const { BlenderProjectSessionStore } = require("./project-memory");

class BlenderService {
  constructor({ approvedDirs = [], userDataDir = null, eventBus = null } = {}) {
    this.approvedDirs = [...approvedDirs];
    this.eventBus = eventBus;
    this.info = null;
    this.lastPreview = null;
    this.sessions = new BlenderProjectSessionStore(userDataDir);
  }

  async detect() {
    this.info = await detectBlender();
    return this.info;
  }

  async inspectScene({ blendFile = null, signal = null } = {}) {
    const res = await executeBlenderScript({
      executable: this.info?.executable,
      blendFile,
      script: buildInspectScript(),
      signal,
      approvedDirs: this.approvedDirs,
    });
    return res.result;
  }

  async createScene(spec = {}, { signal = null } = {}) {
    if (spec.savePath) {
      assertApprovedPath(spec.savePath, this.approvedDirs);
    }
    if (spec.renderPath) {
      assertApprovedPath(spec.renderPath, this.approvedDirs);
    }
    const script = buildSceneScript(spec);
    const res = await executeBlenderScript({
      executable: this.info?.executable,
      script,
      signal,
      approvedDirs: this.approvedDirs,
    });
    if (spec.savePath && !fs.existsSync(spec.savePath)) {
      throw Error(
        `Verification failed: Blender project was not saved to ${spec.savePath}`,
      );
    }
    if (spec.renderPath && !fs.existsSync(spec.renderPath)) {
      throw Error(
        `Verification failed: Render output missing at ${spec.renderPath}`,
      );
    }
    if (spec.renderPath) {
      this.lastPreview = {
        path: spec.renderPath,
        at: Date.now(),
        objectCount: res.result?.objectCount ?? 0,
      };
    }
    if (spec.savePath) {
      this.sessions.updateScene(spec.savePath, res.result);
      this.sessions.recordExecution(spec.savePath, {
        step: "create_scene",
        approach: spec.character ? "humanoid_ik" : "scene_mesh",
        status: "success",
      });
    }
    this.eventBus?.emit("blender.scene_created", {
      objectCount: res.result?.objectCount ?? 0,
      savePath: spec.savePath || null,
    });
    return { ...res, blendFile: spec.savePath || null };
  }

  async editScene({ blendFile, ...edits } = {}, { signal = null } = {}) {
    if (!blendFile)
      throw Error("blendFile is required to edit an existing Blender project.");
    const script = buildEditScript(edits);
    try {
      const res = await executeBlenderScript({
        executable: this.info?.executable,
        blendFile,
        script,
        signal,
        approvedDirs: this.approvedDirs,
      });
      this.sessions.updateScene(blendFile, res.result);
      this.sessions.recordExecution(blendFile, {
        step: edits.fixLegAnimation
          ? "fix_leg_animation"
          : edits.animationPreset
            ? `animate_${edits.animationPreset}`
            : edits.clothingColor
              ? "edit_material"
              : "edit_scene",
        approach: edits.fixLegAnimation ? "ik_foot_lift_corrected" : "bpy_edit",
        status: "success",
        correction: edits.fixLegAnimation
          ? "Replaced flat-foot walk with Z-lift IK gait keyframes"
          : null,
      });
      return { ...res, blendFile };
    } catch (err) {
      this.sessions.recordExecution(blendFile, {
        step: "edit_scene",
        approach: "bpy_edit",
        status: "failed",
        error: err.message,
      });
      throw err;
    }
  }

  buildLiveScript(instruction) {
    const lower = String(instruction || "").toLowerCase();
    const objectKinds = [
      "table",
      "desk",
      "chair",
      "cube",
      "sphere",
      "cylinder",
      "cone",
      "monkey",
    ].filter((k) => new RegExp(`\\b${k}\\b`, "i").test(lower));
    const parsedObjects = objectKinds.map((kind, i) => ({
      kind,
      name: kind.charAt(0).toUpperCase() + kind.slice(1),
      location: [i * 2.0, 0, 0],
    }));

    if (
      /\b(?:leg|legs|foot|feet)\b.*\b(?:wrong|wrongly|incorrect|incorrectly|bad|badly|fix|broken|issue|problem)\b/i.test(
        lower,
      )
    ) {
      return buildEditScript({
        fixLegAnimation: true,
        frameStart: 1,
        frameEnd: 12,
      });
    }
    if (
      /\b(?:black|dark)\b.*\b(?:shirt|clothes|clothing|outfit)\b/i.test(lower)
    ) {
      return buildEditScript({ clothingColor: [0.02, 0.02, 0.02] });
    }
    if (/\b(?:walk|run|wave|idle)\b/i.test(lower)) {
      const preset = /\brun\b/i.test(lower)
        ? "run"
        : /\bwave\b/i.test(lower)
          ? "wave"
          : /\bidle\b/i.test(lower)
            ? "idle"
            : "walk";
      return buildEditScript({
        animationPreset: preset,
        frameStart: 1,
        frameEnd: 12,
      });
    }
    if (/\btaller\b/i.test(lower)) {
      return buildEditScript({ targetName: "Hero", scaleFactor: 1.15 });
    }

    const body = buildSceneScript({
      clearScene: false,
      objects: parsedObjects,
      character: /\b(?:character|human|person)\b/i.test(lower)
        ? {
            name: "Hero",
            clothingColor: [0.15, 0.25, 0.65],
            heightScale: 1.0,
          }
        : null,
      lighting: false,
      camera: false,
    });
    const removeDefaultCube =
      parsedObjects.length > 0 || /\b(?:character|human|person)\b/i.test(lower)
        ? `if "Cube" in bpy.data.objects and len(bpy.data.objects["Cube"].data.vertices) == 8:\n    bpy.data.objects.remove(bpy.data.objects["Cube"], do_unlink=True)\n`
        : "";
    return removeDefaultCube + body;
  }

  async conversationalStep(
    { conversationId, instruction, blendFile = null, renderPath = null } = {},
    { signal = null } = {},
  ) {
    const existing = conversationId
      ? this.sessions.getProjectForConversation(conversationId)
      : null;
    const activeBlend =
      blendFile ||
      existing?.blendFile ||
      (this.approvedDirs[0]
        ? path.join(this.approvedDirs[0], "midsky-scene.blend")
        : null);
    if (!activeBlend) {
      throw Error("blendFile is required for a new Blender project.");
    }
    if (conversationId) {
      this.sessions.bindConversation(conversationId, activeBlend);
    }

    const lower = String(instruction || "").toLowerCase();
    const objectKinds = [
      "table",
      "desk",
      "chair",
      "cube",
      "sphere",
      "cylinder",
      "cone",
      "monkey",
    ].filter((k) => new RegExp(`\\b${k}\\b`, "i").test(lower));
    const parsedObjects = objectKinds.map((kind, i) => ({
      kind,
      name: kind.charAt(0).toUpperCase() + kind.slice(1),
      location: [i * 2.0, 0, 0],
    }));
    const hasExisting = fs.existsSync(activeBlend);

    // Always inspect existing scene first before modifying
    if (hasExisting) {
      const currentScene = await this.inspectScene({
        blendFile: activeBlend,
        signal,
      });
      this.sessions.updateScene(activeBlend, currentScene);

      const hasRig = (currentScene?.objects || []).some(
        (o) => o.type === "ARMATURE",
      );

      if (
        /\b(?:leg|legs|foot|feet)\b.*\b(?:wrong|wrongly|incorrect|incorrectly|bad|badly|fix|broken|issue|problem)\b/i.test(
          lower,
        )
      ) {
        return this.editScene(
          {
            blendFile: activeBlend,
            fixLegAnimation: true,
            frameStart: 1,
            frameEnd: 12,
            savePath: activeBlend,
          },
          { signal },
        );
      }
      if (
        /\b(?:black|dark)\b.*\b(?:shirt|clothes|clothing|outfit)\b/i.test(lower)
      ) {
        return this.editScene(
          {
            blendFile: activeBlend,
            clothingColor: [0.02, 0.02, 0.02],
            savePath: activeBlend,
          },
          { signal },
        );
      }
      if (/\b(?:walk|run|wave|idle)\b/i.test(lower) && hasRig) {
        const preset = /\brun\b/i.test(lower)
          ? "run"
          : /\bwave\b/i.test(lower)
            ? "wave"
            : /\bidle\b/i.test(lower)
              ? "idle"
              : "walk";
        return this.editScene(
          {
            blendFile: activeBlend,
            animationPreset: preset,
            frameStart: 1,
            frameEnd: 12,
            savePath: activeBlend,
          },
          { signal },
        );
      }
      if (/\btaller\b/i.test(lower)) {
        return this.editScene(
          {
            blendFile: activeBlend,
            targetName: "Hero",
            scaleFactor: 1.15,
            savePath: activeBlend,
          },
          { signal },
        );
      }
      const wantsObjectBuild =
        parsedObjects.length > 0 &&
        /\b(?:make|create|build|add|model)\b/i.test(lower);
      if (
        !wantsObjectBuild &&
        !/\b(?:new scene|start over|reset scene|from scratch)\b/i.test(lower)
      ) {
        return {
          ok: true,
          blendFile: activeBlend,
          result: currentScene,
        };
      }
    }

    // Create new scene / character / objects when project does not exist yet
    return this.createScene(
      {
        objects: parsedObjects,
        character: /\b(?:character|human|person)\b/i.test(lower)
          ? {
              name: "Hero",
              clothingColor: [0.15, 0.25, 0.65],
              heightScale: 1.0,
            }
          : null,
        lighting: true,
        camera: true,
        savePath: activeBlend,
        renderPath,
      },
      { signal },
    );
  }

  async exportAsset(
    { blendFile, outputPath, format = "obj" } = {},
    { signal = null } = {},
  ) {
    const out = assertApprovedPath(outputPath, this.approvedDirs);
    const script = buildExportScript({ outputPath: out, format });
    const res = await executeBlenderScript({
      executable: this.info?.executable,
      blendFile,
      script,
      signal,
      approvedDirs: this.approvedDirs,
    });
    if (!fs.existsSync(out)) {
      throw Error(`Verification failed: Exported asset missing at ${out}`);
    }
    return res;
  }

  async renderAnimation(
    {
      blendFile,
      outputPath,
      frameStart = 1,
      frameEnd = 12,
      fps = 24,
      previewFramePath = null,
    } = {},
    { signal = null } = {},
  ) {
    const out = assertApprovedPath(outputPath, this.approvedDirs);
    const previewOut = previewFramePath
      ? assertApprovedPath(previewFramePath, this.approvedDirs)
      : null;
    const script = buildAnimationRenderScript({
      outputPath: out,
      frameStart,
      frameEnd,
      fps,
      previewFramePath: previewOut,
    });
    const res = await executeBlenderScript({
      executable: this.info?.executable,
      blendFile,
      script,
      timeoutMs: 180_000,
      signal,
      approvedDirs: this.approvedDirs,
    });
    if (!fs.existsSync(out)) {
      throw Error(`Verification failed: Rendered animation missing at ${out}`);
    }
    if (previewOut && fs.existsSync(previewOut)) {
      this.lastPreview = { path: previewOut, at: Date.now() };
    }
    this.eventBus?.emit("blender.animation_rendered", {
      outputPath: out,
      previewFramePath: previewOut,
    });
    return res;
  }

  async launch({ blendFile = null } = {}) {
    return launchBlender({
      executable: this.info?.executable,
      blendFile,
      approvedDirs: this.approvedDirs,
    });
  }

  health() {
    return {
      ok: true,
      installed: Boolean(this.info?.installed),
      version: this.info?.version || null,
    };
  }
}

module.exports = {
  BlenderService,
  BlenderProjectSessionStore,
  validateBlenderScript,
  assertApprovedPath,
  detectBlender,
  executeBlenderScript,
  launchBlender,
  isBlenderIntent,
  buildInspectScript,
  buildSceneScript,
  buildAnimationRenderScript,
  buildEditScript,
  buildExportScript,
};
