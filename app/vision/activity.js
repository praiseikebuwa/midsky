const fs = require("node:fs");
const { understandScreen, compareFrames } = require("./engine");

const SENSITIVE_APP_RE =
  /\b(?:1password|bitwarden|keepass|lastpass|keychain|authenticator|metamask|ledger|trezor|incognito|inprivate)\b/i;

function extractProgress(text) {
  const m = /(\d{1,3})%/.exec(String(text || ""));
  if (m) return Math.min(100, Number(m[1]));
  if (/\b(?:complete|completed|done|finished|saved|exported)\b/i.test(text))
    return 100;
  return null;
}

class ScreenActivityMonitor {
  constructor() {
    this.active = false;
    this.retainHistory = false;
    this.authorizedSensitiveApps = new Set();
    this.previous = null;
    this.wasInProgress = false;
    this.events = [];
  }

  start({
    optIn = false,
    retainHistory = false,
    authorizedSensitiveApps = [],
  } = {}) {
    if (optIn !== true) {
      throw Error(
        "Screen activity monitoring must be explicitly enabled by the user.",
      );
    }
    this.active = true;
    this.retainHistory = Boolean(retainHistory);
    this.authorizedSensitiveApps = new Set(
      authorizedSensitiveApps.map((a) => String(a).toLowerCase()),
    );
    this.previous = null;
    this.wasInProgress = false;
    this.events = [];
    return this.status();
  }

  stop() {
    this.active = false;
    this.previous = null;
    this.wasInProgress = false;
    this.events = [];
    return this.status();
  }

  status() {
    return {
      active: this.active,
      visibleIndicator: this.active ? "Screen monitoring active" : "Off",
      retainHistory: this.retainHistory,
    };
  }

  observe(snapshot) {
    if (!this.active) return { skipped: true, reason: "inactive", events: [] };

    const appLabel = `${snapshot.app?.name || ""} ${snapshot.window?.title || ""}`;
    if (
      SENSITIVE_APP_RE.test(appLabel) &&
      ![...this.authorizedSensitiveApps].some((a) =>
        appLabel.toLowerCase().includes(a),
      )
    ) {
      return { skipped: true, reason: "sensitive_app", events: [] };
    }

    const current = understandScreen(snapshot);
    const detected = [];

    if (this.previous) {
      if (
        current.window.id !== this.previous.window.id ||
        current.window.title !== this.previous.window.title
      ) {
        detected.push({
          type: "new_window",
          app: current.app,
          window: current.window.title,
        });
      }
      if (current.dialogs.length > this.previous.dialogs.length) {
        detected.push({
          type: "dialog_opened",
          title: current.dialogs[current.dialogs.length - 1]?.name || "Dialog",
        });
      }
      const diff = compareFrames(this.previous, current);
      if (diff.stateChanges.length || current.app !== this.previous.app) {
        detected.push({
          type: "state_change",
          app: current.app,
          changes: diff.stateChanges,
        });
      }
    }

    const ocr = current.ocrText || "";
    if (/\b(?:error|failed|exception|unable to)\b/i.test(ocr)) {
      detected.push({ type: "error_detected", message: ocr.slice(0, 160) });
    }
    if (/\b(?:notification|alert|reminder)\b/i.test(ocr)) {
      detected.push({ type: "notification", message: ocr.slice(0, 160) });
    }

    const progress = extractProgress(ocr);
    if (progress !== null && progress < 100) {
      this.wasInProgress = true;
      detected.push({ type: "progress_update", percent: progress });
    } else if (
      (progress === 100 || (this.wasInProgress && progress === null)) &&
      this.wasInProgress
    ) {
      this.wasInProgress = false;
      detected.push({ type: "operation_completed" });
    }

    // Do not retain screen history by default; keep only current transient frame.
    this.previous = current;
    if (this.retainHistory && detected.length) {
      this.events.push(...detected);
      if (this.events.length > 50)
        this.events.splice(0, this.events.length - 50);
    }

    return { skipped: false, events: detected };
  }
}

function verifyExportResult(observation, expectedFilePath) {
  const completed = (observation?.events || []).some(
    (e) => e.type === "operation_completed",
  );
  const exists =
    Boolean(expectedFilePath) &&
    fs.existsSync(expectedFilePath) &&
    fs.statSync(expectedFilePath).isFile() &&
    fs.statSync(expectedFilePath).size > 0;
  return {
    completed,
    fileVerified: exists,
    ok: completed && exists,
  };
}

module.exports = {
  SENSITIVE_APP_RE,
  extractProgress,
  ScreenActivityMonitor,
  verifyExportResult,
};
