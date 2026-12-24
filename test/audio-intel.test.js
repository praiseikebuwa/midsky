const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  SPEAKER_LIMITATIONS,
  startRecordingSession,
  importAudioRecording,
  transcribeAudio,
  separateSpeakers,
  summarizeMeeting,
  searchTranscript,
  convertAudioFormat,
} = require("../app/audio-intel");

test("Audio recording and import require explicit consent/approval", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-aud-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.throws(
    () => startRecordingSession({ consentGranted: false }),
    /Explicit user permission/,
  );
  const rec = startRecordingSession({
    title: "Weekly Sync",
    consentGranted: true,
    participantsNotified: true,
  });
  assert.equal(rec.recording, true);

  const wavFile = path.join(dir, "meeting.wav");
  fs.writeFileSync(wavFile, Buffer.alloc(64));
  assert.throws(
    () => importAudioRecording(wavFile, { approved: false }),
    /explicit user approval/,
  );
  const imported = importAudioRecording(wavFile, { approved: true });
  assert.equal(imported.ext, ".wav");
});

test("Transcription, speaker separation, meeting summary, action items, and search work with disclaimers", async () => {
  const rawSegments = [
    {
      startMs: 0,
      endMs: 4000,
      speaker: "Speaker 1",
      text: "We agreed the Q4 launch budget is approved.",
    },
    {
      startMs: 65000,
      endMs: 70000,
      speaker: "Speaker 2",
      text: "Action item: Alice will send the updated spec by Friday.",
    },
  ];

  const transcript = await transcribeAudio({ rawSegments });
  assert.equal(transcript.segments[1].timestamp, "01:05");
  assert.equal(transcript.speakerDisclaimer, SPEAKER_LIMITATIONS);
  assert.match(transcript.fullText, /\[01:05\] Speaker 2:/);

  const sep = separateSpeakers(transcript.segments);
  assert.deepEqual(sep.speakers, ["Speaker 1", "Speaker 2"]);
  assert.equal(sep.speakerDisclaimer, SPEAKER_LIMITATIONS);

  const summary = summarizeMeeting(transcript.segments);
  assert.equal(summary.actionItems.length, 1);
  assert.match(summary.actionItems[0].item, /Alice will send/);
  assert.ok(summary.keyPoints.length >= 1);
  assert.equal(summary.speakerDisclaimer, SPEAKER_LIMITATIONS);

  const hits = searchTranscript(transcript.segments, "budget");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].timestamp, "00:00");
});

test("convertAudioFormat converts PCM <-> WAV safely with approval", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-conv-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const pcmPath = path.join(dir, "sample.pcm");
  fs.writeFileSync(pcmPath, Buffer.alloc(320));

  await assert.rejects(
    convertAudioFormat(pcmPath, "wav", { approved: false }),
    /explicit user approval/,
  );

  const wavPath = await convertAudioFormat(pcmPath, "wav", { approved: true });
  const wavBytes = fs.readFileSync(wavPath);
  assert.equal(wavBytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(wavBytes.toString("ascii", 8, 12), "WAVE");
  assert.equal(wavBytes.length, 44 + 320);

  const backPcm = await convertAudioFormat(wavPath, "pcm", {
    outputPath: path.join(dir, "back.pcm"),
    approved: true,
  });
  assert.equal(fs.readFileSync(backPcm).length, 320);
});
