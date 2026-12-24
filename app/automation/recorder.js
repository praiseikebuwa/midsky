const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { containsSecret } = require("../memory/store");
const { packageBundle } = require("../marketplace");

const SENSITIVE_FIELD_RE =
  /\b(?:password|passwd|passcode|pin|secret|token|api[_-]?key|otp|2fa|cvv|ssn|credit\s*card)\b/i;

class WorkflowRecorder {
  constructor({ name = "untitled-workflow", description = "" } = {}) {
    this.id = randomUUID().slice(0, 8);
    this.name = String(name || "untitled-workflow");
    this.description = String(description || "");
    this.status = "idle"; // idle | recording | paused | stopped
    this.steps = [];
    this.variables = {};
    this.expectedApp = "";
  }

  start({ name, description, expectedApp = "" } = {}) {
    if (name) this.name = String(name).trim();
    if (description !== undefined) this.description = String(description);
    this.expectedApp = String(expectedApp || "");
    this.status = "recording";
    return { status: this.status, name: this.name };
  }

  pause() {
    if (this.status === "recording") this.status = "paused";
    return { status: this.status };
  }

  resume() {
    if (this.status === "paused") this.status = "recording";
    return { status: this.status };
  }

  stop() {
    this.status = "stopped";
    return { status: this.status, stepCount: this.steps.length };
  }

  recordStep({
    action,
    target = "",
    value = "",
    delayMs = 0,
    condition = null,
    verification = null,
    sensitive = false,
  }) {
    if (this.status !== "recording")
      throw Error("Recorder is not actively recording.");
    if (
      sensitive === true ||
      SENSITIVE_FIELD_RE.test(String(target)) ||
      SENSITIVE_FIELD_RE.test(String(value)) ||
      containsSecret(String(value))
    ) {
      return { skipped: true, reason: "Sensitive input is never recorded." };
    }
    const step = {
      id: `s${this.steps.length + 1}`,
      action: String(action || "").trim(),
      target: String(target || "").trim(),
      ...(value !== "" ? { value: String(value) } : {}),
      delayMs: Number(delayMs) || 0,
      condition,
      verification,
    };
    this.steps.push(step);
    return step;
  }

  getSteps() {
    return this.steps.map((s) => ({ ...s }));
  }

  editStep(index, patch = {}) {
    const step = this.steps[index];
    if (!step) throw Error(`Step ${index} not found.`);
    if (
      patch.value !== undefined &&
      (SENSITIVE_FIELD_RE.test(String(patch.value)) ||
        containsSecret(String(patch.value)))
    ) {
      throw Error("Cannot store sensitive values in workflow steps.");
    }
    Object.assign(step, patch);
    return step;
  }

  removeStep(index) {
    if (index < 0 || index >= this.steps.length)
      throw Error(`Step ${index} not found.`);
    return this.steps.splice(index, 1)[0];
  }

  rename(name) {
    const clean = String(name || "").trim();
    if (!clean) throw Error("Workflow name is required.");
    this.name = clean;
    return this.name;
  }

  setDescription(description) {
    this.description = String(description || "");
    return this.description;
  }

  addVariable(key, defaultValue = "") {
    const clean = String(key || "").trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean))
      throw Error("Invalid variable name.");
    if (containsSecret(String(defaultValue)))
      throw Error("Cannot store secret in workflow variable.");
    this.variables[clean] = defaultValue;
    return { ...this.variables };
  }

  addCondition(index, condition) {
    return this.editStep(index, { condition: String(condition || "").trim() });
  }

  addDelay(index, delayMs) {
    const ms = Number(delayMs);
    if (!Number.isFinite(ms) || ms < 0) throw Error("Invalid delayMs.");
    return this.editStep(index, { delayMs: ms });
  }

  addVerification(index, verification) {
    return this.editStep(index, {
      verification: String(verification || "").trim(),
    });
  }

  previewReplay({ currentApp = "" } = {}) {
    const environmentChanged = Boolean(
      this.expectedApp &&
      currentApp &&
      this.expectedApp.toLowerCase() !== String(currentApp).toLowerCase(),
    );
    return {
      name: this.name,
      description: this.description,
      stepCount: this.steps.length,
      environmentChanged,
      canAutoReplay: !environmentChanged && this.steps.length > 0,
      steps: this.steps.map(
        (s, i) =>
          `${i + 1}. ${s.action}${s.target ? ` -> ${s.target}` : ""}${s.condition ? ` [if ${s.condition}]` : ""}${s.verification ? ` [verify: ${s.verification}]` : ""}`,
      ),
    };
  }

  async testWorkflow({ runner = null, currentApp = "" } = {}) {
    const preview = this.previewReplay({ currentApp });
    if (preview.environmentChanged) {
      throw Error(
        `Environment changed (${this.expectedApp} -> ${currentApp}). Replay blocked for safety.`,
      );
    }
    const results = [];
    for (const step of this.steps) {
      const out = runner
        ? await runner(step, this.variables)
        : { simulated: true, step: step.id };
      results.push({ id: step.id, ok: true, out });
    }
    return { tested: true, results };
  }

  save(directory, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Saving a recorded workflow requires explicit approval.");
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(
      directory,
      `${this.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}.json`,
    );
    const payload = {
      id: this.id,
      name: this.name,
      description: this.description,
      expectedApp: this.expectedApp,
      variables: this.variables,
      steps: this.steps,
      savedAt: Date.now(),
    };
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), { mode: 0o600 });
    return { file, payload };
  }

  exportBundle({ privateKey = null } = {}) {
    const slug =
      this.name
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-|-$/g, "") || "workflow";
    const stepStrings = this.steps
      .slice(0, 8)
      .map((s) => `${s.action}${s.target ? " " + s.target : ""}`.trim());
    return packageBundle({
      name: slug,
      description: this.description,
      steps: stepStrings.length ? stepStrings : ["wait 1"],
      privateKey,
    });
  }
}

module.exports = { WorkflowRecorder };
