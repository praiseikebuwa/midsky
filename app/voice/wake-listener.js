const { VoiceActivityDetector } = require("./session");
const { detectWakeWord, NoiseFilter } = require("./noise");
const { wrapPcmAsWav } = require("../audio-intel");

// Local-only wake-word audio listener. Never sends audio to the cloud.
function createWakeListener({
  transcribe,
  onWake,
  noiseSuppression = true,
  sampleRate = 16000,
} = {}) {
  const vad = new VoiceActivityDetector({
    thresholdRms: 0.007,
    silenceMs: 450,
  });
  const filter = new NoiseFilter({ minThreshold: 0.005 });
  let busy = false;

  async function processUtterance(pcm) {
    if (busy || typeof transcribe !== "function") return;
    busy = true;
    try {
      const wav = wrapPcmAsWav(pcm, sampleRate, 1);
      const dataUrl = `data:audio/wav;base64,${wav.toString("base64")}`;
      const text = await transcribe(dataUrl);
      if (text && text.trim()) console.log("[wake] heard:", text.trim());
      const wake = detectWakeWord(text);
      if (wake.matched) onWake?.(wake.command);
    } catch (err) {
      console.warn("[wake] error:", err?.message || err);
    } finally {
      busy = false;
    }
  }

  function pushAudio(bytes, now = Date.now()) {
    if (!bytes || !bytes.byteLength) return;
    const raw = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    const frame = noiseSuppression ? filter.processFrame(raw) : raw;
    const events = vad.pushFrame(frame, now);
    for (const ev of events) {
      if (ev.type === "utterance" && ev.audio.length >= sampleRate * 0.4) {
        void processUtterance(ev.audio);
      }
    }
  }

  function reset() {
    vad.reset();
    filter.reset();
  }

  return { pushAudio, reset };
}

module.exports = { createWakeListener };
