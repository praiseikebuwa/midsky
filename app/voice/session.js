const { randomUUID } = require("node:crypto");
const { withoutCommandPrefix } = require("../commands");

const MIC_STATES = Object.freeze([
  "Listening",
  "Processing",
  "Paused",
  "Reconnecting",
  "Stopped",
]);
const MAX_SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // Up to 24 hours

function pcmRms(pcm16) {
  if (!pcm16 || !pcm16.length) return 0;
  const samples = new Int16Array(
    pcm16.buffer,
    pcm16.byteOffset,
    Math.floor(pcm16.byteLength / 2),
  );
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

class VoiceActivityDetector {
  constructor({ thresholdRms = 0.02, silenceMs = 700 } = {}) {
    this.thresholdRms = thresholdRms;
    this.silenceMs = silenceMs;
    this.speaking = false;
    this.lastVoiceAt = 0;
    this.chunks = [];
  }

  pushFrame(pcm16, now = Date.now()) {
    const rms = pcmRms(pcm16);
    const events = [];
    if (rms >= this.thresholdRms) {
      if (!this.speaking) {
        this.speaking = true;
        events.push({ type: "speech_start", rms, at: now });
      }
      this.lastVoiceAt = now;
      this.chunks.push(pcm16);
      events.push({ type: "chunk", chunk: pcm16, rms });
    } else if (this.speaking) {
      this.chunks.push(pcm16);
      if (now - this.lastVoiceAt >= this.silenceMs) {
        const utterance = Buffer.concat(this.chunks);
        this.chunks = [];
        this.speaking = false;
        events.push({ type: "utterance", audio: utterance, at: now });
      }
    }
    return events;
  }

  reset() {
    this.speaking = false;
    this.lastVoiceAt = 0;
    this.chunks = [];
  }
}

function parseVoiceControlPhrase(input) {
  const text = withoutCommandPrefix(String(input || "").trim())
    .toLowerCase()
    .replace(/[.!?。]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text === "stop" || text === "stop listening") return { action: "stop" };
  if (text === "pause") return { action: "pause" };
  if (text === "continue" || text === "resume") return { action: "continue" };
  if (text === "explain that again" || text === "say that again")
    return { action: "repeat" };
  if (
    text === "cancel the current task" ||
    text === "cancel current task" ||
    text === "cancel task"
  )
    return { action: "cancel_task" };
  const instead = /^do\s+that\s+instead(?:\s+(.+))?$/i.exec(text);
  if (instead)
    return { action: "replace", replacement: (instead[1] || "").trim() };
  return null;
}

class VoiceSessionManager {
  constructor({
    mode = "command",
    processing = "local",
    providerName = "Whisper (this computer)",
    tts = null,
    onStopCapture = null,
    onPauseCapture = null,
    onResumeCapture = null,
    onStateChange = null,
    onChunk = null,
    maxDurationMs = MAX_SESSION_DURATION_MS,
    chunkIntervalMs = 10_000,
    maxReconnectAttempts = 5,
  } = {}) {
    this.mode = mode === "conversation" ? "conversation" : "command";
    this.processing = processing === "cloud" ? "cloud" : "local";
    this.providerName = providerName;
    this.tts = tts;
    this.onStopCapture = onStopCapture;
    this.onPauseCapture = onPauseCapture;
    this.onResumeCapture = onResumeCapture;
    this.onStateChange = onStateChange;
    this.onChunk = onChunk;
    this.maxDurationMs = Math.min(
      MAX_SESSION_DURATION_MS,
      Math.max(1000, Number(maxDurationMs) || MAX_SESSION_DURATION_MS),
    );
    this.persistent = true;
    this.permissionState = "granted"; // granted | prompt | denied | unknown
    this.chunkIntervalMs = Math.max(500, Number(chunkIntervalMs) || 10_000);
    this.maxReconnectAttempts = Math.max(1, Number(maxReconnectAttempts) || 5);

    this.state = "Stopped";
    this.sessionId = null;
    this.startedAt = 0;
    this.lastFrameAt = 0;
    this.lastChunkAt = 0;
    this.framesProcessed = 0;
    this.chunksEmitted = 0;
    this.reconnectAttempts = 0;
    this.lastError = null;
    this._chunkBuffer = [];
    this._maxChunkFrames = 500; // bounded memory (~10s at 20ms/frame)

    this.micActive = false;
    this.streaming = false;
    this.micDeviceId = "default";
    this.speakerDeviceId = "default";
    this.lastReply = "";
    this.turns = [];
    this.vad = new VoiceActivityDetector();
    this.noiseFilter = null;
    this.noiseSuppression = true;
  }

  _setState(nextState, reason = "") {
    if (!MIC_STATES.includes(nextState)) {
      throw Error(`Invalid microphone state: ${nextState}`);
    }
    this.state = nextState;
    this.micActive = nextState === "Listening" || nextState === "Processing";
    this.onStateChange?.({
      state: nextState,
      reason,
      sessionId: this.sessionId,
    });
  }

  setPermissionState(permissionState) {
    this.permissionState = String(permissionState || "unknown");
    if (this.permissionState === "denied" && this.state !== "Stopped") {
      this.lastError = "Microphone permission denied.";
      this.stop("permission_denied");
    }
    return this.permissionState;
  }

  setMaxDuration(ms) {
    this.maxDurationMs = Math.min(
      MAX_SESSION_DURATION_MS,
      Math.max(1000, Number(ms) || MAX_SESSION_DURATION_MS),
    );
    return this.maxDurationMs;
  }

  beginProcessing(reason = "executing_task") {
    if (this.state !== "Listening") return this.status();
    this._setState("Processing", reason);
    return this.status();
  }

  finishProcessing(reason = "task_completed") {
    if (this.state !== "Processing") return this.status();
    if (this.persistent) {
      this._setState("Listening", reason);
    } else {
      this.stop(reason);
    }
    return this.status();
  }

  setNoiseSuppression(enabled) {
    this.noiseSuppression = Boolean(enabled);
    return this.noiseSuppression;
  }

  setMode(mode) {
    if (!["command", "conversation"].includes(mode))
      throw Error(`Invalid voice mode: ${mode}`);
    this.mode = mode;
    return this.mode;
  }

  // Never silently switch from local speech recognition to cloud speech recognition.
  setProcessing(
    nextProcessing,
    { providerName, explicitUserChoice = false } = {},
  ) {
    if (
      this.processing === "local" &&
      nextProcessing === "cloud" &&
      explicitUserChoice !== true
    ) {
      throw Error(
        "Refused silent fallback from local speech recognition to cloud speech recognition.",
      );
    }
    this.processing = nextProcessing === "cloud" ? "cloud" : "local";
    if (providerName) this.providerName = providerName;
    return this.status();
  }

  selectDevices({ micDeviceId, speakerDeviceId } = {}) {
    if (typeof micDeviceId === "string" && micDeviceId.trim())
      this.micDeviceId = micDeviceId.trim();
    if (typeof speakerDeviceId === "string" && speakerDeviceId.trim())
      this.speakerDeviceId = speakerDeviceId.trim();
    return {
      micDeviceId: this.micDeviceId,
      speakerDeviceId: this.speakerDeviceId,
    };
  }

  start({ streaming = false, now = Date.now(), preserveContext = false } = {}) {
    if (!preserveContext || !this.sessionId) {
      this.sessionId = randomUUID().slice(0, 12);
      if (!preserveContext) this.turns = [];
    }
    this.startedAt = now;
    this.lastFrameAt = now;
    this.lastChunkAt = now;
    this.reconnectAttempts = 0;
    this.lastError = null;
    this._chunkBuffer = [];
    this.streaming = Boolean(streaming);
    this.vad.reset();
    this._setState("Listening", "started");
    return this.status();
  }

  pause(reason = "user_paused") {
    if (this.state !== "Listening" && this.state !== "Reconnecting") {
      return this.status();
    }
    this._flushChunk(Date.now());
    this.vad.reset();
    this._setState("Paused", reason);
    this.onPauseCapture?.();
    return this.status();
  }

  resume(now = Date.now()) {
    if (this.state !== "Paused") return this.status();
    this.lastFrameAt = now;
    this.lastChunkAt = now;
    this.vad.reset();
    this._setState("Listening", "resumed");
    this.onResumeCapture?.();
    return this.status();
  }

  stop(reason = "user_stopped") {
    this._flushChunk(Date.now());
    this._chunkBuffer = [];
    this.streaming = false;
    this.vad.reset();
    this.tts?.stop?.();
    this._setState("Stopped", reason);
    this.onStopCapture?.();
    return this.status();
  }

  _flushChunk(now = Date.now()) {
    if (!this._chunkBuffer.length) return null;
    const audio = Buffer.concat(this._chunkBuffer);
    this._chunkBuffer = [];
    this.lastChunkAt = now;
    this.chunksEmitted += 1;
    this.onChunk?.({
      sessionId: this.sessionId,
      sequence: this.chunksEmitted,
      audio,
      at: now,
    });
    return audio;
  }

  async handleDisconnect({
    reason = "disconnected",
    error = null,
    reconnectFn = null,
  } = {}) {
    if (this.state === "Stopped") return this.status();
    if (
      reason === "permission_denied" ||
      error?.name === "NotAllowedError" ||
      error?.name === "PermissionDeniedError"
    ) {
      this.lastError = error?.message || "Microphone permission denied.";
      return this.stop("permission_denied");
    }

    this._setState("Reconnecting", reason);
    while (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts += 1;
      if (typeof reconnectFn !== "function") break;
      try {
        const ok = await reconnectFn(this.reconnectAttempts);
        if (ok !== false) {
          this.reconnectAttempts = 0;
          this.lastError = null;
          this._setState("Listening", "reconnected");
          return this.status();
        }
      } catch (err) {
        this.lastError = err?.message || String(err);
        if (
          err?.name === "NotAllowedError" ||
          err?.name === "PermissionDeniedError"
        ) {
          return this.stop("permission_denied");
        }
      }
    }
    this.lastError = this.lastError || "Could not reconnect microphone.";
    return this.stop("reconnect_failed");
  }

  async handleDeviceChange({ devices = [], reconnectFn = null } = {}) {
    if (this.state === "Stopped") return this.status();
    const audioInputs = devices.filter((d) => d.kind === "audioinput");
    const stillPresent =
      this.micDeviceId === "default" ||
      audioInputs.some((d) => d.deviceId === this.micDeviceId);
    if (!stillPresent && audioInputs.length > 0) {
      this.micDeviceId = audioInputs[0].deviceId || "default";
    }
    return this.handleDisconnect({
      reason: "device_changed",
      reconnectFn,
    });
  }

  // Interruptible responses: user speech immediately stops TTS playback.
  // Silence never terminates a continuous session; only the configured cap (up to 24h) or manual stop does.
  handleAudioFrame(pcm16, now = Date.now()) {
    if (this.state !== "Listening" && this.state !== "Processing") return [];
    if (this.startedAt && now - this.startedAt >= this.maxDurationMs) {
      this.stop("max_duration_reached");
      return [{ type: "session_expired", at: now }];
    }

    this.lastFrameAt = now;
    this.framesProcessed += 1;

    let frame = pcm16;
    if (this.noiseSuppression) {
      if (!this.noiseFilter) {
        const { NoiseFilter } = require("./noise");
        this.noiseFilter = new NoiseFilter();
      }
      frame = this.noiseFilter.processFrame(pcm16);
    }

    // Stream bounded audio chunks so memory remains constant over 4-hour sessions.
    this._chunkBuffer.push(Buffer.from(frame));
    if (
      this._chunkBuffer.length >= this._maxChunkFrames ||
      now - this.lastChunkAt >= this.chunkIntervalMs
    ) {
      this._flushChunk(now);
    }

    const events = this.vad.pushFrame(frame, now);
    if (
      events.some((e) => e.type === "speech_start") &&
      this.tts?.isSpeaking?.()
    ) {
      this.tts.stop();
      events.unshift({ type: "barge_in", at: now });
    }
    return events;
  }

  recordTurn({ userText, replyText = "" }) {
    this.turns.push({
      userText: String(userText || ""),
      replyText: String(replyText || ""),
      at: Date.now(),
    });
    if (this.turns.length > 50) this.turns.shift();
    if (replyText) this.lastReply = replyText;
  }

  status(now = Date.now()) {
    return {
      sessionId: this.sessionId,
      state: this.state,
      persistent: this.persistent,
      permissionState: this.permissionState,
      micActive: this.micActive,
      streaming: this.streaming,
      mode: this.mode,
      processing: this.processing,
      processingLocation:
        this.processing === "local"
          ? "Local (on this computer)"
          : `Cloud (${this.providerName})`,
      micDeviceId: this.micDeviceId,
      speakerDeviceId: this.speakerDeviceId,
      speaking: Boolean(this.tts?.isSpeaking?.()),
      turnCount: this.turns.length,
      elapsedMs: this.startedAt ? Math.max(0, now - this.startedAt) : 0,
      maxDurationMs: this.maxDurationMs,
      framesProcessed: this.framesProcessed,
      chunksEmitted: this.chunksEmitted,
      reconnectAttempts: this.reconnectAttempts,
      lastError: this.lastError,
    };
  }
}

module.exports = {
  MIC_STATES,
  MAX_SESSION_DURATION_MS,
  pcmRms,
  VoiceActivityDetector,
  parseVoiceControlPhrase,
  VoiceSessionManager,
};
