const fs = require("node:fs");
const path = require("node:path");
const { isBlenderIntent } = require("../blender");
const { launchBlender, validateBlenderScript } = require("../blender/runner");
const {
  isLiveBlenderBridgeAvailable,
  sendToLiveBlender,
  ensureBlenderStartupBridge,
} = require("../blender/live-bridge");

function isBlenderCommand(input, frontAppInfo) {
  const inBlender = /blender/i.test(
    frontAppInfo?.id || frontAppInfo?.name || frontAppInfo?.file || "",
  );
  const actionMatch =
    inBlender &&
    /\b(?:make|create|build|add|delete|remove|move|scale|rotate|color|material|shirt|walk|run|wave|idle|animate|render|table|chair|desk|cube|sphere|cylinder|character|human|rig|fix)\b/i.test(
      input,
    );
  return {
    inBlender,
    shouldHandle: isBlenderIntent(input) || actionMatch,
  };
}

async function handleBlenderCommand({
  input,
  inBlender,
  blenderService,
  documentsDir,
  signal,
  clipboard,
  driver,
  visibility,
  delay,
  mac,
  onStatus,
}) {
  const blenderDir = path.join(documentsDir, "MidSky", "Blender");
  fs.mkdirSync(blenderDir, { recursive: true });
  if (!blenderService.approvedDirs.includes(blenderDir)) {
    blenderService.approvedDirs.push(blenderDir);
  }
  if (!blenderService.info) {
    await blenderService.detect();
  }
  if (blenderService.info?.version) {
    ensureBlenderStartupBridge(blenderService.info.version);
  }

  onStatus?.("Working in Blender...");
  const taskId = `task-blender-${Date.now()}`;
  const emitTask = (status, steps, errorRecovery = null) => {
    onStatus?.(status === "running" ? "Working in Blender..." : status, {
      taskUpdate: {
        id: taskId,
        title: `Blender: ${String(input).slice(0, 60)}`,
        category: "Blender 3D",
        status,
        elapsedSeconds: 1,
        steps,
        ...(errorRecovery ? { errorRecovery } : {}),
      },
    });
  };

  emitTask("running", [
    { title: "Detecting Blender & scene context", status: "completed" },
    { title: "Generating 3D geometry & materials", status: "working" },
    { title: "Applying changes in Blender", status: "pending" },
  ]);

  if (inBlender) {
    const liveScript = blenderService.buildLiveScript(input);
    validateBlenderScript(liveScript);

    // Prefer direct HTTP live bridge inside Blender (zero keystrokes/clipboard)
    if (await isLiveBlenderBridgeAvailable()) {
      await sendToLiveBlender(liveScript);
      emitTask("completed", [
        { title: "Detecting Blender & scene context", status: "completed" },
        { title: "Generating 3D geometry & materials", status: "completed" },
        { title: "Applying changes in Blender", status: "completed" },
      ]);
      return { ok: true, summary: "Done in Blender" };
    }

    // Fallback: execute via Blender Python Console in the active Blender window
    const livePyPath = path.join(blenderDir, "midsky_live.py");
    fs.writeFileSync(livePyPath, liveScript, "utf8");
    const prevClip = clipboard.readText();
    const execLine = `exec(compile(open(r"${livePyPath}", "rb").read(), r"${livePyPath}", "exec"))`;
    clipboard.writeText(execLine);
    visibility?.restore();
    await delay(100);
    if (signal?.aborted) throw Error("Cancelled");
    const pasteKey = mac ? "command+v" : "ctrl+v";
    await driver.press("shift+f4");
    await delay(140);
    await driver.press(pasteKey);
    await delay(80);
    await driver.press("enter");
    await delay(280);
    await driver.press("shift+f5");
    clipboard.writeText(prevClip);
    return { ok: true, summary: "Done in Blender" };
  }

  const res = await blenderService.conversationalStep(
    {
      conversationId: "bar-session",
      instruction: input,
    },
    { signal },
  );
  if (res?.blendFile) {
    launchBlender({
      executable: blenderService.info?.executable,
      blendFile: res.blendFile,
    }).catch(() => {});
  }
  const summary = res?.blendFile
    ? `Done in Blender (${path.basename(res.blendFile)})`
    : "Done in Blender";
  emitTask("completed", [
    { title: "Detecting Blender & scene context", status: "completed" },
    { title: "Generating 3D geometry & materials", status: "completed" },
    { title: "Applying changes in Blender", status: "completed" },
  ]);
  return { ok: true, summary, blendFile: res?.blendFile };
}

module.exports = { isBlenderCommand, handleBlenderCommand };
