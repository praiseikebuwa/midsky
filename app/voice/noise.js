const { pcmRms } = require("./session");

const WAKE_RE =
  /(?:^|\b)(?:(?:hey|hi|ok|okay|a|oh)[,\s]+open[\s-]*(?:sky|ski|skype|skai|sty|stay|guy|scan)|open[\s-]*(?:sky|ski))(?:[,:;.!?]+\s*|\s+|$)([\s\S]*)$/i;

function editDistance(a, b) {
  const m = a.length,
    n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function detectWakeWord(transcript) {
  const raw = String(transcript || "").trim();
  const match = WAKE_RE.exec(raw);
  if (match) {
    return {
      matched: true,
      command: match[1].trim(),
    };
  }
  // Fuzzy match for accent/pronunciation variations of "Hey MidSky"
  const clean = raw
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = clean.split(" ").filter(Boolean);
  if (!words.length) return { matched: false, command: raw };
  const greetings = new Set(["hey", "hi", "ok", "okay", "a", "oh", "eh"]);
  const startIdx = greetings.has(words[0]) ? 1 : 0;
  // Check 1-word ("opnski", "obensky") and 2-word ("open sty", "open's guy") candidates
  for (const span of [2, 1]) {
    if (words.length < startIdx + span) continue;
    const candidate = words.slice(startIdx, startIdx + span).join("");
    if (
      candidate.length >= 5 &&
      candidate.length <= 10 &&
      editDistance(candidate, "midsky") <= 2 &&
      !/^open(?:the|a|an|my|it|up|in|to|file|tab|app|chrome|edge|code|folder)$/i.test(
        candidate,
      )
    ) {
      const rest = words
        .slice(startIdx + span)
        .join(" ")
        .trim();
      return { matched: true, command: rest };
    }
  }
  return { matched: false, command: raw };
}

// Adaptive background noise suppressor for PCM16 mono audio.
// Tracks ambient noise floor during quiet frames, attenuates background hum,
// and applies a gentle high-pass DC-offset filter before transcription.
class NoiseFilter {
  constructor({
    minThreshold = 0.005,
    noiseMultiplier = 2.2,
    attenuation = 0.25,
  } = {}) {
    this.minThreshold = minThreshold;
    this.noiseMultiplier = noiseMultiplier;
    this.attenuation = attenuation;
    this.noiseFloor = minThreshold * 0.5;
    this.prevIn = 0;
    this.prevOut = 0;
  }

  threshold() {
    return Math.max(this.minThreshold, this.noiseFloor * this.noiseMultiplier);
  }

  processFrame(pcm16) {
    if (!pcm16 || pcm16.length < 2) return pcm16;
    const count = Math.floor(pcm16.length / 2);
    const out = Buffer.allocUnsafe(count * 2);

    // 1. Simple DC-blocking / low-rumble high-pass filter (alpha = 0.95)
    for (let i = 0; i < count; i++) {
      const x = pcm16.readInt16LE(i * 2);
      const y = 0.95 * (this.prevOut + x - this.prevIn);
      this.prevIn = x;
      this.prevOut = y;
      const clamped = Math.max(-32768, Math.min(32767, Math.round(y)));
      out.writeInt16LE(clamped, i * 2);
    }

    const rms = pcmRms(out);
    const thresh = this.threshold();

    // 2. Adapt noise floor slowly when frame is below speech threshold
    if (rms < thresh) {
      this.noiseFloor = this.noiseFloor * 0.9 + rms * 0.1;
      for (let i = 0; i < count; i++) {
        const s = Math.round(out.readInt16LE(i * 2) * this.attenuation);
        out.writeInt16LE(s, i * 2);
      }
      return out;
    }

    return out;
  }

  reset() {
    this.noiseFloor = this.minThreshold * 0.5;
    this.prevIn = 0;
    this.prevOut = 0;
  }
}

module.exports = { detectWakeWord, NoiseFilter };
