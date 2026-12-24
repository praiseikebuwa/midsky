const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { containsSecret } = require("../memory/store");

const PERMISSION_DEFINITIONS = Object.freeze({
  screen_capture: {
    id: "screen_capture",
    label: "Screen capture",
    whatItAllows: "Capture desktop frames so MidSky can see UI elements.",
    whyNeeded: "Locate buttons, dialogs, and visual errors on screen.",
    component: "ScreenStream / Vision",
    scope: "hybrid",
    howToRevoke: "Turn off in Privacy Dashboard or enable Privacy mode.",
    defaultEnabled: true,
  },
  microphone: {
    id: "microphone",
    label: "Microphone",
    whatItAllows: "Capture audio for voice commands and wake-word detection.",
    whyNeeded: "Transcribe speech locally or via your chosen voice provider.",
    component: "Voice / WakeListener",
    scope: "hybrid",
    howToRevoke: "Turn off Voice or Wake word in Settings.",
    defaultEnabled: true,
  },
  keyboard_input: {
    id: "keyboard_input",
    label: "Keyboard input",
    whatItAllows: "Type text and press shortcuts into the focused window.",
    whyNeeded: "Automate typing and keyboard shortcuts you ask for.",
    component: "InputGuard / NativeDriver",
    scope: "local",
    howToRevoke:
      "Revoke in Permission Center or set Ask before to Every click.",
    defaultEnabled: true,
  },
  mouse_input: {
    id: "mouse_input",
    label: "Mouse input",
    whatItAllows: "Move, click, drag, and scroll the pointer.",
    whyNeeded: "Interact with buttons and sliders on your behalf.",
    component: "InputGuard / NativeDriver",
    scope: "local",
    howToRevoke: "Revoke in Permission Center.",
    defaultEnabled: true,
  },
  file_access: {
    id: "file_access",
    label: "File access",
    whatItAllows: "Search, organize, and read files inside approved folders.",
    whyNeeded: "File management, Desktop Search, and Document Studio.",
    component: "FileAgent / DesktopSearch / KB",
    scope: "local",
    howToRevoke: "Remove folders in Search & Knowledge Base or revoke here.",
    defaultEnabled: true,
  },
  browser_access: {
    id: "browser_access",
    label: "Browser access",
    whatItAllows:
      "Open pages, read content, and interact in isolated sessions.",
    whyNeeded: "Web research and browser automation.",
    component: "BrowserManager / BrowserAgent",
    scope: "external",
    howToRevoke: "Revoke Browser access in Permission Center.",
    defaultEnabled: true,
  },
  application_access: {
    id: "application_access",
    label: "Application access",
    whatItAllows: "Detect active windows and launch approved applications.",
    whyNeeded: "Application Intelligence and Smart Shortcuts.",
    component: "AppIntel / NativeDriver",
    scope: "local",
    howToRevoke: "Revoke Application access in Permission Center.",
    defaultEnabled: true,
  },
  network_access: {
    id: "network_access",
    label: "Network access",
    whatItAllows: "Send requests to configured AI providers and web search.",
    whyNeeded: "Cloud AI responses, deep web research, and monitors.",
    component: "Providers / Research / Monitor",
    scope: "external",
    howToRevoke: "Use Local AI only or revoke Network access.",
    defaultEnabled: true,
  },
  external_integrations: {
    id: "external_integrations",
    label: "External integrations",
    whatItAllows:
      "Connect to authorized Email, Calendar, GitHub, and Cloud APIs.",
    whyNeeded: "Read/draft emails, check calendars, and inspect repositories.",
    component: "IntegrationRegistry / Connectors",
    scope: "external",
    howToRevoke: "Disconnect integrations in Settings or revoke here.",
    defaultEnabled: false,
  },
  memory_storage: {
    id: "memory_storage",
    label: "Memory storage",
    whatItAllows: "Save user-approved preferences and context locally.",
    whyNeeded: "Remember your tools and preferences across sessions.",
    component: "MemoryStore",
    scope: "local",
    howToRevoke: "Revoke Memory storage or click Delete all my data.",
    defaultEnabled: true,
  },
  workflow_execution: {
    id: "workflow_execution",
    label: "Workflow execution",
    whatItAllows: "Replay saved workflows and scheduled automations.",
    whyNeeded: "Automate multi-step tasks with approval checkpoints.",
    component: "WorkflowRunner / AutomationScheduler",
    scope: "local",
    howToRevoke: "Pause schedules or revoke Workflow execution.",
    defaultEnabled: true,
  },
});

const HIGH_RISK_RE =
  /^(?:delete|remove|send|submit|pay|purchase|merge|deploy|release|push|reset|rebase|overwrite|format|exec|shell)\b/i;
const MEDIUM_RISK_RE =
  /^(?:move|rename|write|edit|create|click|type|press|drag|launch|open|reschedule)\b/i;

function classifyRisk({ action = "", tool = "" } = {}) {
  const a = String(action || "").trim();
  const t = String(tool || "").trim();
  if (HIGH_RISK_RE.test(a) || /shell|email_send|payment/i.test(t))
    return "HIGH";
  if (MEDIUM_RISK_RE.test(a)) return "MEDIUM";
  return "LOW";
}

function validateUntrustedInput(params) {
  if (params === null || params === undefined) return true;
  if (typeof params !== "object") return true;
  const checkObj = (obj, depth = 0) => {
    if (depth > 8) throw Error("Input nesting depth exceeded.");
    for (const [k, v] of Object.entries(obj)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") {
        throw Error(`Forbidden key in input: ${k}`);
      }
      if (typeof v === "string") {
        if (/(?:^|[\\/])\.\.(?:$|[\\/])/.test(v))
          throw Error("Path traversal sequence rejected.");
        if (/^(?:javascript|vbscript|data:text\/html):/i.test(v.trim()))
          throw Error("Unsafe URI scheme rejected.");
      } else if (v && typeof v === "object") {
        checkObj(v, depth + 1);
      }
    }
  };
  checkObj(params);
  return true;
}

function sanitizeOutput(output) {
  if (typeof output === "string") {
    return containsSecret(output) ? "[REDACTED_SECRET]" : output;
  }
  if (Array.isArray(output)) return output.map(sanitizeOutput);
  if (output && typeof output === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(output)) {
      clean[k] = sanitizeOutput(v);
    }
    return clean;
  }
  return output;
}

class SecuritySession {
  constructor(id = randomUUID().slice(0, 8)) {
    this.id = id;
    this.controller = new AbortController();
    this.cleanups = [];
    this.terminated = false;
  }

  get signal() {
    return this.controller.signal;
  }

  onCleanup(fn) {
    if (typeof fn === "function") this.cleanups.push(fn);
  }

  terminate() {
    if (this.terminated) return;
    this.terminated = true;
    this.controller.abort(Error("Session terminated."));
    while (this.cleanups.length) {
      const fn = this.cleanups.pop();
      try {
        fn();
      } catch {}
    }
  }
}

class PermissionCenter {
  constructor(directory = null, { filename = "security-audit.json" } = {}) {
    this.file = directory ? path.join(directory, filename) : null;
    this.permissions = new Map();
    for (const [id, def] of Object.entries(PERMISSION_DEFINITIONS)) {
      this.permissions.set(id, { ...def, enabled: def.defaultEnabled });
    }
    this.approvalHistory = [];
    this.auditLogs = [];
    if (this.file && fs.existsSync(this.file)) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
        if (saved.states) {
          for (const [id, enabled] of Object.entries(saved.states)) {
            if (this.permissions.has(id)) {
              this.permissions.get(id).enabled = Boolean(enabled);
            }
          }
        }
        if (Array.isArray(saved.approvalHistory)) {
          this.approvalHistory = saved.approvalHistory.slice(-100);
        }
        if (Array.isArray(saved.auditLogs)) {
          this.auditLogs = saved.auditLogs.slice(-200);
        }
      } catch {}
    }
  }

  _persist() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const states = {};
    for (const [id, p] of this.permissions.entries()) states[id] = p.enabled;
    fs.writeFileSync(
      this.file,
      JSON.stringify(
        {
          states,
          approvalHistory: this.approvalHistory.slice(-100),
          auditLogs: this.auditLogs.slice(-200),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  }

  listPermissions() {
    return [...this.permissions.values()];
  }

  setPermission(id, enabled) {
    const p = this.permissions.get(id);
    if (!p) throw Error(`Unknown permission category: ${id}`);
    p.enabled = Boolean(enabled);
    this.auditLogs.push({
      at: Date.now(),
      event: enabled ? "permission_granted" : "permission_revoked",
      permission: id,
    });
    this._persist();
    return { ...p };
  }

  revokeAllExternal() {
    for (const p of this.permissions.values()) {
      if (p.scope === "external" || p.scope === "hybrid") p.enabled = false;
    }
    this._persist();
  }

  createActionPreview({ tool, action, params = {} }) {
    const risk = classifyRisk({ tool, action });
    return {
      tool: String(tool || ""),
      action: String(action || ""),
      risk,
      params: sanitizeOutput(params),
      requiresApproval: risk === "HIGH",
    };
  }

  recordApproval({ preview, approved, source }) {
    // Approval must come from a trusted UI interaction, never an AI, timer, or synthetic event.
    if (source !== "trusted_ui") {
      throw Error(
        `Untrusted approval source "${source}". Approval must come from a trusted user interface.`,
      );
    }
    const entry = {
      id: randomUUID().slice(0, 8),
      at: Date.now(),
      tool: preview.tool,
      action: preview.action,
      risk: preview.risk,
      approved: Boolean(approved),
      source,
    };
    this.approvalHistory.push(entry);
    this._persist();
    return entry;
  }

  authorizeToolCall({
    permissionId,
    tool,
    action,
    params = {},
    approval = null,
    session = null,
  }) {
    if (session?.terminated || session?.signal?.aborted) {
      throw Error("Tool call blocked: session is cancelled or terminated.");
    }
    const perm = this.permissions.get(permissionId);
    if (!perm || !perm.enabled) {
      this.auditLogs.push({
        at: Date.now(),
        event: "tool_blocked",
        permission: permissionId,
        tool,
        action,
      });
      this._persist();
      throw Error(`Permission "${permissionId}" is disabled or revoked.`);
    }
    validateUntrustedInput(params);
    const preview = this.createActionPreview({ tool, action, params });
    if (preview.requiresApproval) {
      if (
        !approval ||
        approval.approved !== true ||
        approval.source !== "trusted_ui"
      ) {
        throw Error(
          `HIGH risk action "${action}" requires explicit trusted UI approval.`,
        );
      }
      this.recordApproval({ preview, approved: true, source: approval.source });
    }
    this.auditLogs.push({
      at: Date.now(),
      event: "tool_authorized",
      permission: permissionId,
      tool,
      action,
      risk: preview.risk,
    });
    this._persist();
    return preview;
  }
}

module.exports = {
  PERMISSION_DEFINITIONS,
  PermissionCenter,
  SecuritySession,
  classifyRisk,
  validateUntrustedInput,
  sanitizeOutput,
};
