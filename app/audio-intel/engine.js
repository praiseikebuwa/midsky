const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const AUDIO_EXTENSIONS = new Set([
  ".wav",
  ".mp3",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
  ".webm",
  ".pcm",
]);

const SPEAKER_LIMITATIONS =
  "Speaker separation is heuristic and cannot reliably verify real-world speaker identities without manual review.";

function formatTimestamp(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function startRecordingSession({
  title = "Meeting",
  consentGranted = false,
  participantsNotified = false,
} = {}) {
  if (consentGranted !== true) {
    throw Error(
      "Explicit user permission is required before recording or capturing audio.",
    );
  }
  return {
    title: String(title || "Meeting").trim(),
    consentGranted: true,
    participantsNotified: Boolean(participantsNotified),
    startedAt: Date.now(),
    recording: true,
  };
}

function importAudioRecording(filePath, { approved = false } = {}) {
  if (approved !== true)
    throw Error(
      "Importing an audio recording requires explicit user approval.",
    );
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile())
    throw Error(`Audio file not found: ${abs}`);
  const ext = path.extname(abs).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(ext))
    throw Error(`Unsupported audio format: ${ext}`);
  const stat = fs.statSync(abs);
  return {
    path: abs,
    name: path.basename(abs),
    ext,
    size: stat.size,
    importedAt: Date.now(),
  };
}

function normalizeSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) return [];
  return rawSegments.map((seg, idx) => {
    const startMs = Number.isFinite(seg.startMs) ? seg.startMs : idx * 5000;
    const endMs = Number.isFinite(seg.endMs) ? seg.endMs : startMs + 5000;
    return {
      startMs,
      endMs,
      timestamp: formatTimestamp(startMs),
      speaker: seg.speaker || "Speaker 1",
      text: String(seg.text || "").trim(),
    };
  });
}

async function transcribeAudio({
  filePath = null,
  rawSegments = null,
  transcriber,
}) {
  let segments;
  if (typeof transcriber === "function") {
    const out = await transcriber(filePath);
    segments = Array.isArray(out)
      ? normalizeSegments(out)
      : normalizeSegments([
          { startMs: 0, endMs: 5000, text: String(out || "") },
        ]);
  } else if (Array.isArray(rawSegments)) {
    segments = normalizeSegments(rawSegments);
  } else {
    throw Error("A local transcriber or transcript segments are required.");
  }

  return {
    segments,
    fullText: segments
      .map((s) => `[${s.timestamp}] ${s.speaker}: ${s.text}`)
      .join("\n"),
    speakerDisclaimer: SPEAKER_LIMITATIONS,
  };
}

function separateSpeakers(segments, { diarizer } = {}) {
  const normalized = normalizeSegments(segments);
  const labeled =
    typeof diarizer === "function"
      ? normalizeSegments(diarizer(normalized))
      : normalized;
  return {
    segments: labeled,
    speakers: [...new Set(labeled.map((s) => s.speaker))],
    speakerDisclaimer: SPEAKER_LIMITATIONS,
  };
}

function summarizeMeeting(segments) {
  const normalized = normalizeSegments(segments);
  const sentences = normalized.map((s) => s.text).filter(Boolean);
  const actionItems = normalized
    .filter((s) =>
      /\b(?:action item|todo|follow up|will\s+\w+|assign|deadline|by\s+(?:monday|tuesday|wednesday|thursday|friday|tomorrow|next\s+week))\b/i.test(
        s.text,
      ),
    )
    .map((s) => ({
      timestamp: s.timestamp,
      speaker: s.speaker,
      item: s.text,
    }));

  const keyPoints = normalized
    .filter(
      (s) =>
        s.text.length >= 25 &&
        /\b(?:decided|agreed|important|risk|launch|budget|plan|require|must)\b/i.test(
          s.text,
        ),
    )
    .map((s) => `[${s.timestamp}] ${s.text}`);

  return {
    summary: sentences.slice(0, 3).join(" "),
    keyPoints: keyPoints.length ? keyPoints : sentences.slice(0, 3),
    actionItems,
    speakerDisclaimer: SPEAKER_LIMITATIONS,
  };
}

function searchTranscript(segments, query) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q) return [];
  return normalizeSegments(segments).filter(
    (s) =>
      s.text.toLowerCase().includes(q) || s.speaker.toLowerCase().includes(q),
  );
}

function wrapPcmAsWav(pcmBuffer, sampleRate = 16000, channels = 1) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

async function convertAudioFormat(
  srcPath,
  targetFormat,
  { outputPath, approved = false, allowOverwrite = false } = {},
) {
  if (approved !== true)
    throw Error("Audio format conversion requires explicit user approval.");
  const absSrc = path.resolve(srcPath);
  const srcExt = path.extname(absSrc).toLowerCase();
  const fmt = String(targetFormat).toLowerCase().replace(/^\./, "");
  if (!AUDIO_EXTENSIONS.has(`.${fmt}`))
    throw Error(`Unsupported target audio format: .${fmt}`);
  const dest = path.resolve(
    outputPath ||
      path.join(
        path.dirname(absSrc),
        `${path.basename(absSrc, srcExt)}.${fmt}`,
      ),
  );
  if (!allowOverwrite && fs.existsSync(dest))
    throw Error(`Refused to overwrite existing audio file: ${dest}`);

  if (srcExt === ".pcm" && fmt === "wav") {
    const pcm = fs.readFileSync(absSrc);
    fs.writeFileSync(dest, wrapPcmAsWav(pcm));
    return dest;
  }
  if (srcExt === ".wav" && fmt === "pcm") {
    const wav = fs.readFileSync(absSrc);
    if (wav.length < 44) throw Error("Invalid WAV file.");
    fs.writeFileSync(dest, wav.subarray(44));
    return dest;
  }

  await execFileAsync("ffmpeg", ["-n", "-i", absSrc, dest], {
    timeout: 60000,
    windowsHide: true,
  });
  return dest;
}

module.exports = {
  AUDIO_EXTENSIONS,
  SPEAKER_LIMITATIONS,
  formatTimestamp,
  startRecordingSession,
  importAudioRecording,
  transcribeAudio,
  separateSpeakers,
  summarizeMeeting,
  searchTranscript,
  wrapPcmAsWav,
  convertAudioFormat,
};
