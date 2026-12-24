const { SENSITIVE_APP_RE } = require("../vision/activity");

class ProactiveEngine {
  constructor({ cooldownMs = 5 * 60 * 1000 } = {}) {
    this.cooldownMs = cooldownMs;
    this.dismissed = new Map();
    this.lastSuggestion = null;
  }

  isDismissed(key, now = Date.now()) {
    const until = this.dismissed.get(key);
    if (!until) return false;
    if (now >= until) {
      this.dismissed.delete(key);
      return false;
    }
    return true;
  }

  dismiss(key = this.lastSuggestion?.key, now = Date.now()) {
    if (!key) return false;
    this.dismissed.set(key, now + this.cooldownMs);
    if (this.lastSuggestion?.key === key) this.lastSuggestion = null;
    return true;
  }

  // Suggest-only: anticipates helpful next multi-step workflows from context
  // without ever executing actions automatically.
  suggest({
    app = "",
    windowTitle = "",
    recentActions = [],
    downloadsCount = 0,
    hasError = false,
    now = Date.now(),
  } = {}) {
    const label = `${app} ${windowTitle}`;
    if (SENSITIVE_APP_RE.test(label)) return null;

    const candidates = [];
    const lower = label.toLowerCase();

    if (hasError || /\b(?:error|exception|failed)\b/i.test(windowTitle)) {
      candidates.push({
        key: "debug-error",
        title: "Diagnose visible error and prepare a fix",
        command: "agent Inspect project, identify bugs, and prepare fixes",
        requiresApproval: true,
        reason: "Detected error context in active window.",
      });
    }

    if (
      downloadsCount >= 5 ||
      (/\b(?:finder|explorer|downloads)\b/.test(lower) && downloadsCount > 0)
    ) {
      candidates.push({
        key: "organize-downloads",
        title: `Organize ${downloadsCount} file(s) in Downloads`,
        command: "organize downloads",
        requiresApproval: false, // preview-only command
        reason: "Unorganized files detected in Downloads.",
      });
    }

    if (/\b(?:chrome|safari|edge|firefox|browser)\b/.test(lower)) {
      candidates.push({
        key: "research-page",
        title: "Run Deep Research or summarize this topic",
        command: `deep research ${windowTitle || "current topic"}`,
        requiresApproval: false,
        reason: "Browser session active.",
      });
    }

    if (/\b(?:code|vscode|cursor|terminal|powershell|wt)\b/.test(lower)) {
      candidates.push({
        key: "coding-workspace",
        title: "Open Coding Workspace to inspect files & tests",
        command: "coding mode",
        requiresApproval: false,
        reason: "Development environment active.",
      });
    }

    if (recentActions.length >= 4) {
      const counts = new Map();
      for (const a of recentActions) {
        counts.set(a.action, (counts.get(a.action) ?? 0) + 1);
      }
      if ([...counts.values()].some((n) => n >= 3)) {
        candidates.push({
          key: "save-workflow",
          title: "Save repeated steps as a reusable workflow",
          command: "list workflows",
          requiresApproval: false,
          reason: "Repeated desktop actions detected in this session.",
        });
      }
    }

    const chosen =
      candidates.find((c) => !this.isDismissed(c.key, now)) || null;
    this.lastSuggestion = chosen;
    return chosen;
  }
}

module.exports = { ProactiveEngine };
