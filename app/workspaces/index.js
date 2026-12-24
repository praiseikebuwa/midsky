const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const WORKSPACE_PRESETS = Object.freeze({
  coding: {
    name: "Coding workspace",
    apps: ["Visual Studio Code", "Windows Terminal"],
    shortcuts: ["start coding"],
    workflows: ["code-review"],
  },
  research: {
    name: "Research workspace",
    apps: ["Google Chrome", "Notion"],
    shortcuts: ["research mode"],
    workflows: ["research-export"],
  },
  business: {
    name: "Business workspace",
    apps: ["Outlook", "Excel", "Teams"],
    shortcuts: [],
    workflows: ["morning-brief", "inbox-triage"],
  },
  study: {
    name: "Study workspace",
    apps: ["PDF Reader", "Notes"],
    shortcuts: [],
    workflows: [],
  },
  design: {
    name: "Design workspace",
    apps: ["Figma"],
    shortcuts: [],
    workflows: [],
  },
  writing: {
    name: "Writing workspace",
    apps: ["Document Studio"],
    shortcuts: [],
    workflows: [],
  },
});

class WorkspaceManager {
  constructor(directory, { filename = "workspaces.json" } = {}) {
    this.file = path.join(directory, filename);
    this.activeId = null;
  }

  load() {
    if (!fs.existsSync(this.file)) return { workspaces: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return data && Array.isArray(data.workspaces) ? data : { workspaces: [] };
    } catch {
      return { workspaces: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  create({
    name,
    preset = null,
    apps = [],
    layout = "split",
    folders = [],
    shortcuts = [],
    workflows = [],
    projectContext = "",
  }) {
    const base =
      preset && WORKSPACE_PRESETS[preset] ? WORKSPACE_PRESETS[preset] : {};
    const ws = {
      id: randomUUID().slice(0, 8),
      name: String(name || base.name || "Workspace").trim(),
      apps: apps.length ? [...apps] : [...(base.apps || [])],
      layout,
      folders: [...folders],
      shortcuts: shortcuts.length
        ? [...shortcuts]
        : [...(base.shortcuts || [])],
      workflows: workflows.length
        ? [...workflows]
        : [...(base.workflows || [])],
      projectContext: String(projectContext || ""),
    };
    const data = this.load();
    data.workspaces.push(ws);
    this.save(data);
    return ws;
  }

  list() {
    return this.load().workspaces;
  }

  previewActivation(id, currentApps = []) {
    const ws = this.list().find((w) => w.id === id);
    if (!ws) throw Error(`Workspace ${id} not found.`);
    const toLaunch = ws.apps.filter((a) => !currentApps.includes(a));
    return {
      workspace: ws.name,
      toLaunch,
      willCloseApps: false, // Never silently close apps or discard unsaved work.
      folders: ws.folders,
    };
  }

  activate(id, { approved = false, currentApps = [] } = {}) {
    if (approved !== true)
      throw Error("Activating a workspace requires explicit user approval.");
    const preview = this.previewActivation(id, currentApps);
    this.activeId = id;
    return { activeId: id, ...preview };
  }

  deactivate({ approved = false } = {}) {
    if (approved !== true)
      throw Error("Deactivating a workspace requires confirmation.");
    const prev = this.activeId;
    this.activeId = null;
    return { deactivated: prev, closedApps: [] };
  }
}

module.exports = { WorkspaceManager, WORKSPACE_PRESETS };
