const fs = require("node:fs");
const path = require("node:path");
const { inspectProject } = require("../coding/project");
const { reviewGitChanges } = require("../coding/git");
const { containsSecret } = require("../memory/store");

class ProjectBrain {
  constructor(userDataDir = null, { filename = "project-brain.json" } = {}) {
    this.file = userDataDir ? path.join(userDataDir, filename) : null;
    this.projects = new Map();
    if (this.file && fs.existsSync(this.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
        if (parsed && typeof parsed.projects === "object") {
          for (const [k, v] of Object.entries(parsed.projects)) {
            this.projects.set(k, v);
          }
        }
      } catch {}
    }
  }

  _persist() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const obj = { projects: Object.fromEntries(this.projects.entries()) };
    fs.writeFileSync(this.file, JSON.stringify(obj, null, 2), { mode: 0o600 });
  }

  async indexProject(
    rootDir,
    {
      description = "",
      architecture = "",
      knownProblems = [],
      plannedImprovements = [],
    } = {},
  ) {
    const abs = path.resolve(rootDir);
    const info = inspectProject(abs);
    let git = null;
    try {
      git = await reviewGitChanges(abs);
    } catch {
      git = null;
    }

    const existing = this.projects.get(abs) || {};
    const safeDesc = containsSecret(description)
      ? "[REDACTED_SECRET]"
      : description || existing.description || "";
    const safeArch = containsSecret(architecture)
      ? "[REDACTED_SECRET]"
      : architecture || existing.architecture || "";

    const record = {
      rootDir: abs,
      name: info.name || path.basename(abs),
      description: safeDesc,
      architecture: safeArch,
      technologies: info.languages || [],
      frameworks: info.frameworks || [],
      dependencies: info.dependencies || {},
      importantFiles: (info.entryPoints || []).slice(0, 20),
      keyModules: (info.directories || []).slice(0, 30),
      devHistory: git?.recentCommits || existing.devHistory || [],
      gitBranch: git?.branch || existing.gitBranch || "",
      knownProblems: knownProblems.length
        ? [...knownProblems]
        : existing.knownProblems || [],
      currentTasks: existing.currentTasks || [],
      plannedImprovements: plannedImprovements.length
        ? [...plannedImprovements]
        : existing.plannedImprovements || [],
      documentation: (info.docs || []).slice(0, 20),
      testStatus: existing.testStatus || { status: "unknown" },
      updatedAt: Date.now(),
    };

    this.projects.set(abs, record);
    this._persist();
    return record;
  }

  recordTestStatus(rootDir, testStatus) {
    const abs = path.resolve(rootDir);
    const proj = this.projects.get(abs);
    if (!proj) throw Error(`Project not indexed: ${abs}`);
    proj.testStatus = { ...testStatus, updatedAt: Date.now() };
    proj.updatedAt = Date.now();
    this._persist();
    return proj.testStatus;
  }

  addProblem(rootDir, problem) {
    const abs = path.resolve(rootDir);
    const proj = this.projects.get(abs);
    if (!proj) throw Error(`Project not indexed: ${abs}`);
    if (containsSecret(problem))
      throw Error("Cannot store secrets in Project Brain.");
    proj.knownProblems = [
      ...new Set([...(proj.knownProblems || []), String(problem)]),
    ];
    proj.updatedAt = Date.now();
    this._persist();
    return proj.knownProblems;
  }

  getProjectContext(rootDir) {
    return this.projects.get(path.resolve(rootDir)) || null;
  }

  listProjects() {
    return [...this.projects.values()];
  }
}

module.exports = { ProjectBrain };
