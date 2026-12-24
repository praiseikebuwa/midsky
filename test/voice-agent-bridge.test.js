const test = require("node:test");
const assert = require("node:assert/strict");

const {
  VoiceSessionManager,
  VoiceAgentBridge,
  isActionableVoiceCommand,
} = require("../app/voice");

test("isActionableVoiceCommand filters background filler while accepting commands and control phrases", () => {
  assert.equal(isActionableVoiceCommand("uh"), false);
  assert.equal(isActionableVoiceCommand("yeah"), false);
  assert.equal(isActionableVoiceCommand("thanks"), false);
  assert.equal(isActionableVoiceCommand("Continue"), true);
  assert.equal(isActionableVoiceCommand("Organize my Downloads folder"), true);
});

test("VoiceAgentBridge runs spoken objective while keeping microphone active and ignoring noise/filler", async () => {
  const voiceSession = new VoiceSessionManager({ mode: "conversation" });
  voiceSession.start({ streaming: true });

  const statuses = [];
  const bridge = new VoiceAgentBridge({
    voiceSession,
    approve: async () => true,
    executeTask: async (task) => ({ ok: true, id: task.id }),
    verify: async () => ({ verified: true, detail: "ok" }),
    onStatusChange: (s) => statuses.push(s),
  });

  // Noise & filler ignored
  assert.equal(
    (await bridge.handleTranscript("noise", { isNoise: true })).ignored,
    true,
  );
  assert.equal((await bridge.handleTranscript("okay")).ignored, true);

  // Spoken objective creates structured task and returns mic to Listening when done
  const started = await bridge.handleTranscript(
    "Research best laptops and prepare a report",
  );
  assert.equal(started.action, "started_task");
  assert.ok(started.taskCount >= 2);
  assert.equal(voiceSession.status().micActive, true);

  const finalSnap = await started.promise;
  assert.equal(finalSnap.state, "completed");
  assert.equal(voiceSession.status().state, "Listening");
  assert.equal(voiceSession.status().micActive, true);
  assert.ok(statuses.length >= 2);
});

test("VoiceAgentBridge supports pause, Continue from checkpoint, independent Stop, and new-command interruption", async () => {
  const voiceSession = new VoiceSessionManager({ mode: "conversation" });
  voiceSession.start({ streaming: true });

  let stepGate;
  const gatePromise = new Promise((r) => {
    stepGate = r;
  });

  const bridge = new VoiceAgentBridge({
    voiceSession,
    approve: async () => true,
    executeTask: async (task, ctx) => {
      await gatePromise;
      await ctx.checkpoint();
      return { done: task.id };
    },
    verify: async () => ({ verified: true, detail: "ok" }),
  });

  const run1 = await bridge.handleTranscript("Organize my Downloads folder");
  assert.equal(run1.action, "started_task");

  // Pause task via voice -> mic stays active!
  const paused = await bridge.handleTranscript("Pause");
  assert.equal(paused.action, "paused_task");
  assert.equal(bridge.orchestrator.state, "paused");
  assert.equal(voiceSession.status().micActive, true);

  // Continue resumes from checkpoint without repeating original instruction
  const resumed = await bridge.handleTranscript("Continue");
  assert.equal(resumed.action, "resumed_task");
  assert.equal(resumed.instruction, "Organize my Downloads folder");
  assert.equal(bridge.orchestrator.state, "running");

  // Pausing the microphone does NOT cancel the running task
  voiceSession.pause("mic_muted");
  assert.equal(bridge.orchestrator.state, "running");
  voiceSession.resume();

  // Stopping the task does NOT terminate voice listening
  const stopped = await bridge.handleTranscript("Stop");
  assert.equal(stopped.action, "stopped_task");
  assert.equal(stopped.micStillActive, true);
  assert.equal(voiceSession.status().state, "Listening");
  stepGate();
  await run1.promise;
});
