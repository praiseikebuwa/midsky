const { randomUUID } = require("node:crypto");

class MeetingAssistant {
  constructor({ onNotify = null } = {}) {
    this.onNotify = onNotify;
    this.recordingStatus = "idle"; // idle | recording | paused
    this.segments = [];
    this.decisions = [];
    this.reminders = [];
    this.currentMeeting = null;
  }

  prepare({ title, agenda = [], notes = "" }) {
    this.currentMeeting = {
      id: randomUUID().slice(0, 8),
      title: String(title || "Untitled Meeting").trim(),
      agenda: [...agenda],
      notes: String(notes || ""),
      preparedAt: Date.now(),
    };
    return this.currentMeeting;
  }

  startLiveTranscription({ consent = false } = {}) {
    if (consent !== true)
      throw Error("Live meeting transcription requires explicit consent.");
    this.recordingStatus = "recording";
    this.onNotify?.({ type: "recording_started", visible: true });
    return { status: this.recordingStatus, visibleIndicator: true };
  }

  stopRecording() {
    this.recordingStatus = "idle";
    return { status: this.recordingStatus, segmentCount: this.segments.length };
  }

  addTranscriptSegment({
    speaker = "Speaker",
    text,
    timestamp = "00:00",
    speakerAuthorized = false,
  }) {
    const label = speakerAuthorized ? String(speaker) : "Unidentified Speaker";
    const seg = { speaker: label, text: String(text || "").trim(), timestamp };
    this.segments.push(seg);
    return seg;
  }

  importRecording(filePath, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Importing a meeting recording requires explicit approval.");
    return { imported: true, filePath: String(filePath) };
  }

  trackDecision(decision) {
    const clean = String(decision || "").trim();
    if (!clean) throw Error("Decision text is required.");
    this.decisions.push(clean);
    return [...this.decisions];
  }

  extractActionItems() {
    const items = [];
    for (const seg of this.segments) {
      if (/\b(?:action|todo|will|follow up|send|prepare)\b/i.test(seg.text)) {
        items.push(`[${seg.timestamp}] ${seg.text}`);
      }
    }
    return items;
  }

  summarize() {
    const actionItems = this.extractActionItems();
    return {
      title: this.currentMeeting?.title || "Meeting Summary",
      segmentCount: this.segments.length,
      decisions: [...this.decisions],
      actionItems,
      speakerNotice:
        "Speakers are not identified as specific individuals without explicit authorization.",
    };
  }

  createFollowUpReminder(text, dueAt) {
    const r = { id: randomUUID().slice(0, 8), text: String(text), dueAt };
    this.reminders.push(r);
    return r;
  }

  generateReport() {
    const sum = this.summarize();
    return [
      `# ${sum.title}`,
      `Segments: ${sum.segmentCount}`,
      `## Decisions\n${sum.decisions.map((d) => `- ${d}`).join("\n") || "- None"}`,
      `## Action Items\n${sum.actionItems.map((a) => `- ${a}`).join("\n") || "- None"}`,
    ].join("\n\n");
  }

  shareNotes({ reviewed = false, approved = false } = {}) {
    if (reviewed !== true || approved !== true)
      throw Error(
        "Meeting notes must be reviewed and explicitly approved before sharing.",
      );
    return { shared: true, report: this.generateReport() };
  }
}

module.exports = { MeetingAssistant };
