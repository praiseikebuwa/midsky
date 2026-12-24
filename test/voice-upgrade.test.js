const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { createSpeech, clampRate, safeVoiceName } = require("../app/tts");
const {
  MIC_STATES,
  MAX_SESSION_DURATION_MS,
  VoiceActivityDetector,
  parseVoiceControlPhrase,
  VoiceSessionManager,
  listPersonalities,
  getPersonality,
  personalityInstructions,
  detectWakeWord,
  NoiseFilter,
  createWakeListener,
  pcmRms,
} = require("../app/voice");
const { setOption } = require("../app/options");
const { cost } = require("../app/controls/cost");

function makePcmFrame(amplitude, samples = 320) {
  const buf = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    buf.writeInt16LE(Math.round(amplitude * Math.sin(i * 0.3)), i * 2);
  return buf;
}

test("TTS supports adjustable speed, safe voice selection, and speaking state", () => {
  assert.equal(clampRate(0.1), 0.5);
  assert.equal(clampRate(5), 2);
  assert.equal(safeVoiceName("Samantha"), "Samantha");
  assert.equal(safeVoiceName("bad';rm -rf"), "");

  const calls = [];
  const spawn = (command, args) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.kill = () => child.emit("exit", 0);
    calls.push({ command, args });
    return child;
  };
  const macTts = createSpeech({ spawn, platform: "darwin" });
  macTts.speak("Hello", { rate: 1.5, voice: "Samantha" });
  assert.equal(macTts.isSpeaking(), true);
  assert.deepEqual(calls[0].args, [
    "-r",
    "263",
    "-v",
    "Samantha",
    "--",
    "Hello",
  ]);
  macTts.stop();
  assert.equal(macTts.isSpeaking(), false);
});

test("VoiceActivityDetector segments utterances and VoiceSessionManager interrupts TTS on barge-in", () => {
  let stoppedTts = false;
  let speaking = true;
  let captureStopped = false;
  const mockTts = {
    isSpeaking: () => speaking,
    stop: () => {
      stoppedTts = true;
      speaking = false;
    },
  };

  const session = new VoiceSessionManager({
    mode: "conversation",
    tts: mockTts,
    onStopCapture: () => {
      captureStopped = true;
    },
  });
  session.start({ streaming: true });
  assert.equal(session.status().micActive, true);
  assert.equal(session.status().processingLocation, "Local (on this computer)");

  // Loud frame triggers barge_in and interrupts TTS
  const speechEvents = session.handleAudioFrame(makePcmFrame(8000), 1000);
  assert.ok(speechEvents.some((e) => e.type === "barge_in"));
  assert.ok(speechEvents.some((e) => e.type === "speech_start"));
  assert.equal(stoppedTts, true);

  // Trailing silence segments utterance
  session.handleAudioFrame(makePcmFrame(0), 1200);
  const endEvents = session.handleAudioFrame(makePcmFrame(0), 1800);
  assert.ok(endEvents.some((e) => e.type === "utterance"));

  // Privacy: never silently switch from local to cloud
  assert.throws(
    () => session.setProcessing("cloud", { providerName: "OpenAI" }),
    /silent fallback/,
  );
  session.setProcessing("cloud", {
    providerName: "OpenAI",
    explicitUserChoice: true,
  });
  assert.equal(session.status().processingLocation, "Cloud (OpenAI)");

  // Stopping ends mic, streaming, and capture
  session.stop();
  assert.equal(session.status().micActive, false);
  assert.equal(session.status().streaming, false);
  assert.equal(captureStopped, true);

  // VAD standalone check
  const vad = new VoiceActivityDetector();
  assert.equal(vad.pushFrame(makePcmFrame(0), 100).length, 0);
});

test("parseVoiceControlPhrase and options support natural voice controls", () => {
  assert.deepEqual(parseVoiceControlPhrase("Stop."), { action: "stop" });
  assert.deepEqual(parseVoiceControlPhrase("Pause"), { action: "pause" });
  assert.deepEqual(parseVoiceControlPhrase("Continue"), { action: "continue" });
  assert.deepEqual(parseVoiceControlPhrase("Explain that again?"), {
    action: "repeat",
  });
  assert.deepEqual(parseVoiceControlPhrase("Cancel the current task"), {
    action: "cancel_task",
  });
  assert.deepEqual(parseVoiceControlPhrase("Do that instead open Chrome"), {
    action: "replace",
    replacement: "open chrome",
  });

  assert.deepEqual(setOption({}, "voiceRate", 1.25), { voiceRate: 1.25 });
  assert.throws(() => setOption({}, "voiceRate", 5));
  assert.deepEqual(setOption({}, "voiceMode", "conversation"), {
    voiceMode: "conversation",
  });
  assert.throws(() => setOption({}, "voiceMode", "invalid"));
});

test("Voice personalities support all 7 profiles, customizations, and never alter security rules", () => {
  const all = listPersonalities();
  assert.equal(all.length, 7);
  for (const id of [
    "professional",
    "friendly",
    "concise",
    "technical",
    "research",
    "coding",
    "creative",
  ]) {
    assert.ok(
      all.some((p) => p.id === id),
      `missing profile ${id}`,
    );
  }

  const custom = getPersonality("concise", {
    responseLength: "detailed",
    formality: "formal",
    speakingSpeed: 1.4,
    voice: "Samantha",
    tone: "analytical",
    explanationLevel: "thorough",
  });
  assert.equal(custom.profile, "concise");
  assert.equal(custom.responseLength, "detailed");
  assert.equal(custom.formality, "formal");
  assert.equal(custom.speakingSpeed, 1.4);
  assert.equal(custom.voice, "Samantha");
  assert.equal(custom.tone, "analytical");
  assert.equal(custom.explanationLevel, "thorough");

  assert.deepEqual(setOption({}, "voicePersonality", custom), {
    voicePersonality: custom,
  });
  assert.throws(() =>
    setOption({}, "voicePersonality", { profile: "unknown" }),
  );
  assert.throws(() => setOption({}, "voicePersonality", { speakingSpeed: 10 }));

  const instr = personalityInstructions(custom);
  assert.match(instr, /does not alter permissions or approval rules/);
  // Security cost evaluation remains independent of personality
  assert.equal(
    cost({ action: "click", effect: "pay" }, { item: { name: "Buy" } }),
    "pay",
  );
});

test("detectWakeWord recognizes Hey MidSky and NoiseFilter attenuates background noise", () => {
  assert.deepEqual(detectWakeWord("Hey MidSky"), {
    matched: true,
    command: "",
  });
  assert.deepEqual(detectWakeWord("Hey, Open Sky, what is on my screen?"), {
    matched: true,
    command: "what is on my screen?",
  });
  assert.deepEqual(detectWakeWord("Hey, opnski"), {
    matched: true,
    command: "",
  });
  assert.deepEqual(detectWakeWord("A open sky, check volume"), {
    matched: true,
    command: "check volume",
  });
  assert.deepEqual(detectWakeWord("Open the browser"), {
    matched: false,
    command: "Open the browser",
  });
  assert.deepEqual(detectWakeWord("scroll down"), {
    matched: false,
    command: "scroll down",
  });

  const filter = new NoiseFilter({ minThreshold: 0.02, attenuation: 0.1 });
  // Low-level background hum (amplitude 200 -> RMS ~0.006) is attenuated
  const bgHum = makePcmFrame(200);
  const filteredBg = filter.processFrame(bgHum);
  assert.ok(pcmRms(filteredBg) < pcmRms(bgHum));

  // Loud speech frame (amplitude 8000) passes through without attenuation
  const speech = makePcmFrame(8000);
  const filteredSpeech = filter.processFrame(speech);
  assert.ok(pcmRms(filteredSpeech) > 0.1);

  assert.deepEqual(setOption({}, "wakeWord", true), { wakeWord: true });
  assert.deepEqual(setOption({}, "noiseSuppression", true), {
    noiseSuppression: true,
  });
});

test("createWakeListener segments speech, transcribes WAV, and fires onWake on Hey MidSky", async () => {
  let wokenWith = null;
  let sawWavHeader = "";
  const listener = createWakeListener({
    transcribe: async (wav) => {
      assert.ok(wav.startsWith("data:audio/wav;base64,"));
      sawWavHeader = Buffer.from(wav.split(",")[1], "base64").toString(
        "ascii",
        0,
        4,
      );
      return "Hey MidSky, what is on screen?";
    },
    onWake: (cmd) => {
      wokenWith = cmd;
    },
  });

  // Push > 0.4s of speech (at 16000 Hz, 16000*0.4 = 6400 bytes -> 11 frames of 640 bytes)
  for (let i = 0; i < 12; i++) {
    listener.pushAudio(makePcmFrame(8000, 320), 1000 + i * 20);
  }
  // Trailing silence > 450ms
  listener.pushAudio(makePcmFrame(0, 320), 1800);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(sawWavHeader, "RIFF");
  assert.equal(wokenWith, "what is on screen?");
});

test("VoiceSessionManager supports 24-hour persistent listening, Processing transitions, silence, pause/resume, and bounded memory", () => {
  assert.deepEqual(MIC_STATES, [
    "Listening",
    "Processing",
    "Paused",
    "Reconnecting",
    "Stopped",
  ]);
  assert.equal(MAX_SESSION_DURATION_MS, 24 * 60 * 60 * 1000);

  const states = [];
  const emittedChunks = [];
  const mgr = new VoiceSessionManager({
    mode: "conversation",
    chunkIntervalMs: 1000,
    onStateChange: (e) => states.push(e.state),
    onChunk: (c) => emittedChunks.push(c),
  });

  const t0 = 1_000_000;
  mgr.start({ streaming: true, now: t0 });
  assert.equal(mgr.status(t0).state, "Listening");
  assert.equal(mgr.status(t0).persistent, true);
  assert.equal(mgr.status(t0).permissionState, "granted");

  // Maintain listening across task execution (Listening -> Processing -> Listening)
  mgr.beginProcessing("running_agent_task");
  assert.equal(mgr.status(t0 + 1000).state, "Processing");
  assert.equal(mgr.status(t0 + 1000).micActive, true);
  mgr.finishProcessing("task_done");
  assert.equal(mgr.status(t0 + 2000).state, "Listening");

  // Simulate 15 minutes of silence (> 6-10 minute mark) — must NOT stop!
  const silent = makePcmFrame(0, 320);
  mgr.handleAudioFrame(silent, t0 + 600_000); // 10 min
  mgr.handleAudioFrame(silent, t0 + 900_000); // 15 min
  assert.equal(mgr.status(t0 + 900_000).state, "Listening");
  assert.ok(emittedChunks.length >= 2);
  assert.ok(mgr._chunkBuffer.length <= mgr._maxChunkFrames);

  // Preserve conversation context across pause & resume
  mgr.recordTurn({ userText: "First question", replyText: "First answer" });
  const sid = mgr.sessionId;
  mgr.pause();
  assert.equal(mgr.status().state, "Paused");
  mgr.resume(t0 + 905_000);
  assert.equal(mgr.status().state, "Listening");
  assert.equal(mgr.sessionId, sid);
  assert.equal(mgr.turns.length, 1);

  // At 24 hours, session terminates cleanly
  const expiredEvents = mgr.handleAudioFrame(
    silent,
    t0 + MAX_SESSION_DURATION_MS,
  );
  assert.equal(expiredEvents[0].type, "session_expired");
  assert.equal(mgr.status().state, "Stopped");
  assert.ok(states.includes("Listening"));
  assert.ok(states.includes("Paused"));
  assert.ok(states.includes("Stopped"));
});

test("VoiceSessionManager recovers from disconnects and device changes, and stops on permission denial", async () => {
  const states = [];
  const mgr = new VoiceSessionManager({
    mode: "conversation",
    maxReconnectAttempts: 3,
    onStateChange: (e) => states.push(e.state),
  });

  mgr.start({ streaming: true, now: 1000 });
  mgr.recordTurn({ userText: "Keep context", replyText: "Kept" });

  // Temporary disconnect -> Reconnecting -> Listening (context preserved)
  let tries = 0;
  await mgr.handleDisconnect({
    reason: "track_ended",
    reconnectFn: async () => {
      tries += 1;
      return tries >= 2;
    },
  });
  assert.equal(tries, 2);
  assert.equal(mgr.status().state, "Listening");
  assert.ok(states.includes("Reconnecting"));
  assert.equal(mgr.turns.length, 1);

  // Audio device change switches to available input and reconnects
  await mgr.handleDeviceChange({
    devices: [{ kind: "audioinput", deviceId: "usb-mic-2" }],
    reconnectFn: async () => true,
  });
  assert.equal(mgr.status().state, "Listening");

  // Permission denial stops immediately without retrying
  await mgr.handleDisconnect({
    reason: "permission_denied",
    error: { name: "NotAllowedError", message: "Permission denied" },
    reconnectFn: async () => true,
  });
  assert.equal(mgr.status().state, "Stopped");
  assert.match(mgr.status().lastError, /Permission denied/);
});
