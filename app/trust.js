const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const USER_DATA_FILES = [
  "memory.json",
  "activity-log.json",
  "knowledge-base.json",
  "desktop-search-index.json",
  "monitors.json",
  "profiles.json",
  "voice-shortcuts.json",
  "persistent-tasks.json",
  "usage.json",
  "permissions-policy.json",
  "reminders.json",
];

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

class ActivityLog {
  constructor(
    directory,
    { filename = "activity-log.json", maxEntries = 200 } = {},
  ) {
    this.file = path.join(directory, filename);
    this.maxEntries = maxEntries;
  }

  record({ type = "action", summary = "", status = "ok", details = "" } = {}) {
    const data = readJson(this.file, { entries: [] });
    if (!Array.isArray(data.entries)) data.entries = [];
    const entry = {
      id: randomUUID().slice(0, 8),
      type: String(type),
      summary: String(summary).slice(0, 240),
      status: String(status),
      details: String(details).slice(0, 400),
      at: Date.now(),
    };
    data.entries.push(entry);
    if (data.entries.length > this.maxEntries) {
      data.entries = data.entries.slice(-this.maxEntries);
    }
    writeJson(this.file, data);
    return entry;
  }

  list(limit = 20) {
    const data = readJson(this.file, { entries: [] });
    return (data.entries || []).slice(-limit).reverse();
  }

  clear() {
    writeJson(this.file, { entries: [] });
  }
}

class PermissionPolicyStore {
  constructor(directory, { filename = "permissions-policy.json" } = {}) {
    this.file = path.join(directory, filename);
  }

  load() {
    const data = readJson(this.file, { apps: {}, folders: {} });
    return {
      apps: data.apps && typeof data.apps === "object" ? data.apps : {},
      folders:
        data.folders && typeof data.folders === "object" ? data.folders : {},
    };
  }

  setAppRule(appName, decision) {
    if (!["allow", "deny", "ask"].includes(decision))
      throw Error("Rule must be allow, deny, or ask.");
    const data = this.load();
    const key = String(appName || "")
      .trim()
      .toLowerCase();
    if (!key) throw Error("App name is required.");
    data.apps[key] = decision;
    writeJson(this.file, data);
    return data.apps;
  }

  checkApp(appName) {
    const data = this.load();
    const key = String(appName || "")
      .trim()
      .toLowerCase();
    return data.apps[key] || "ask";
  }

  setFolderRule(folderPath, decision) {
    if (!["allow", "deny", "ask"].includes(decision))
      throw Error("Rule must be allow, deny, or ask.");
    const data = this.load();
    const resolved = path.resolve(String(folderPath || ""));
    data.folders[resolved] = decision;
    writeJson(this.file, data);
    return data.folders;
  }

  checkFolder(targetPath) {
    const data = this.load();
    const resolved = path.resolve(String(targetPath || ""));
    let bestMatch = null;
    for (const [folder, rule] of Object.entries(data.folders)) {
      const norm = path.resolve(folder);
      if (
        (resolved === norm || resolved.startsWith(norm + path.sep)) &&
        (!bestMatch || norm.length > bestMatch.len)
      ) {
        bestMatch = { len: norm.length, rule };
      }
    }
    return bestMatch ? bestMatch.rule : "ask";
  }
}

class UsageMeter {
  constructor(
    directory,
    { filename = "usage.json", defaultLimitUsd = 5 } = {},
  ) {
    this.file = path.join(directory, filename);
    this.defaultLimitUsd = defaultLimitUsd;
  }

  load() {
    const data = readJson(this.file, {
      limitUsd: this.defaultLimitUsd,
      spentUsd: 0,
      requests: 0,
      tokens: 0,
    });
    return {
      limitUsd: Number.isFinite(data.limitUsd)
        ? data.limitUsd
        : this.defaultLimitUsd,
      spentUsd: Number(data.spentUsd) || 0,
      requests: Number(data.requests) || 0,
      tokens: Number(data.tokens) || 0,
    };
  }

  setLimit(limitUsd) {
    const val = Number(limitUsd);
    if (!Number.isFinite(val) || val < 0)
      throw Error("Spending limit must be a non-negative number.");
    const data = this.load();
    data.limitUsd = val;
    writeJson(this.file, data);
    return data;
  }

  record({ inputTokens = 0, outputTokens = 0, costUsd = null } = {}) {
    const data = this.load();
    const totalTokens = Math.max(0, Number(inputTokens) + Number(outputTokens));
    const estCost =
      costUsd !== null && Number.isFinite(Number(costUsd))
        ? Number(costUsd)
        : inputTokens * 0.0000015 + outputTokens * 0.000006;
    data.requests += 1;
    data.tokens += totalTokens;
    data.spentUsd = Number((data.spentUsd + Math.max(0, estCost)).toFixed(6));
    writeJson(this.file, data);
    return data;
  }

  canSpend() {
    const data = this.load();
    if (data.limitUsd === 0) return { allowed: true, ...data };
    return {
      allowed: data.spentUsd < data.limitUsd,
      ...data,
    };
  }

  reset() {
    const data = this.load();
    data.spentUsd = 0;
    data.requests = 0;
    data.tokens = 0;
    writeJson(this.file, data);
    return data;
  }
}

function previewPlan(plan) {
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
  if (!tasks.length) return "Dry-run: no steps in plan.";
  const lines = tasks.map(
    (t, i) =>
      `${i + 1}. [${t.risk || "low"}] ${t.description || t.id} (tools: ${(t.requiredTools || []).join(", ") || "none"})`,
  );
  return `Dry-run preview (${tasks.length} step(s)):\n` + lines.join("\n");
}

function deleteAllUserData(userDataDir) {
  const deleted = [];
  if (!userDataDir || !fs.existsSync(userDataDir)) return { deleted };
  for (const name of USER_DATA_FILES) {
    const full = path.join(userDataDir, name);
    if (fs.existsSync(full)) {
      fs.rmSync(full, { force: true });
      deleted.push(name);
    }
  }
  for (const entry of fs.readdirSync(userDataDir)) {
    if (entry.includes(".corrupt-") && entry.endsWith(".bak")) {
      fs.rmSync(path.join(userDataDir, entry), { force: true });
      deleted.push(entry);
    }
  }
  return { deleted };
}

module.exports = {
  ActivityLog,
  PermissionPolicyStore,
  UsageMeter,
  previewPlan,
  deleteAllUserData,
  USER_DATA_FILES,
};
