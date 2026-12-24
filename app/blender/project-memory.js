const fs = require("node:fs");
const path = require("node:path");

class BlenderProjectSessionStore {
  constructor(userDataDir = null, { filename = "blender-sessions.json" } = {}) {
    this.file = userDataDir ? path.join(userDataDir, filename) : null;
    this.data = {
      conversations: {}, // conversationId -> blendFile
      projects: {}, // blendFile -> project record
    };
    this.load();
  }

  load() {
    if (!this.file || !fs.existsSync(this.file)) return this.data;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (parsed && typeof parsed === "object") {
        this.data = {
          conversations: parsed.conversations || {},
          projects: parsed.projects || {},
        };
      }
    } catch {}
    return this.data;
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), {
      mode: 0o600,
    });
  }

  bindConversation(conversationId, blendFile) {
    if (!conversationId || !blendFile) return;
    const abs = path.resolve(blendFile);
    this.data.conversations[String(conversationId)] = abs;
    this.ensureProject(abs, { conversationId: String(conversationId) });
    this.save();
  }

  getProjectForConversation(conversationId) {
    const file = this.data.conversations[String(conversationId)];
    if (!file) return null;
    return this.data.projects[file] || null;
  }

  ensureProject(blendFile, { conversationId = null } = {}) {
    const abs = path.resolve(blendFile);
    if (!this.data.projects[abs]) {
      this.data.projects[abs] = {
        blendFile: abs,
        conversationId,
        sceneSnapshot: null,
        completedSteps: [],
        unfinishedSteps: [],
        history: [],
        failedApproaches: [],
        updatedAt: Date.now(),
      };
    } else if (conversationId) {
      this.data.projects[abs].conversationId = conversationId;
    }
    return this.data.projects[abs];
  }

  updateScene(blendFile, sceneSnapshot) {
    const proj = this.ensureProject(blendFile);
    proj.sceneSnapshot = sceneSnapshot;
    proj.updatedAt = Date.now();
    this.save();
    return proj;
  }

  recordExecution(
    blendFile,
    {
      step,
      approach = "",
      status = "success",
      error = null,
      correction = null,
    },
  ) {
    const proj = this.ensureProject(blendFile);
    proj.history.push({
      step: String(step || ""),
      approach: String(approach || ""),
      status,
      error: error ? String(error) : null,
      correction: correction ? String(correction) : null,
      at: Date.now(),
    });
    if (proj.history.length > 200) proj.history.shift();

    if (status === "success" && step && !proj.completedSteps.includes(step)) {
      proj.completedSteps.push(step);
      proj.unfinishedSteps = proj.unfinishedSteps.filter((s) => s !== step);
    }
    if (status === "failed" && approach) {
      if (!proj.failedApproaches.includes(approach)) {
        proj.failedApproaches.push(approach);
      }
    }
    proj.updatedAt = Date.now();
    this.save();
    return proj;
  }

  setUnfinishedSteps(blendFile, steps = []) {
    const proj = this.ensureProject(blendFile);
    proj.unfinishedSteps = [...steps].filter(
      (s) => !proj.completedSteps.includes(s),
    );
    proj.updatedAt = Date.now();
    this.save();
  }

  hasFailedApproach(blendFile, approach) {
    const proj = this.data.projects[path.resolve(blendFile)];
    return Boolean(proj?.failedApproaches?.includes(approach));
  }
}

module.exports = { BlenderProjectSessionStore };
