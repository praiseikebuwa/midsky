const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { withoutCommandPrefix } = require("./commands");

const profileKeys = [
  "language",
  "preferences",
  "pointerMode",
  "slow",
  "shareControls",
  "oneWindow",
  "speakReplies",
  "customApps",
  "reviewMode",
];

function validName(name) {
  return typeof name === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(name);
}

function pickProfile(config) {
  const out = {};
  for (const key of profileKeys) {
    if (config[key] !== undefined) out[key] = config[key];
  }
  return out;
}

function loadProfiles(directory) {
  const file = path.join(directory, "profiles.json");
  if (!fs.existsSync(file)) return {};
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function saveProfiles(directory, profiles) {
  const file = path.join(directory, "profiles.json");
  const next = file + "." + randomUUID();
  try {
    fs.writeFileSync(next, JSON.stringify(profiles, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(next, file);
  } finally {
    fs.rmSync(next, { force: true });
  }
}

function profileCommand(input) {
  const text = withoutCommandPrefix(input.trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (/^list\s+profiles$/i.test(text)) return { action: "list" };
  const match =
    /^(save|switch|use|delete)\s+profile\s+([a-z][a-z0-9 -]{0,31})$/i.exec(
      text,
    );
  if (!match) return null;
  const verb = match[1].toLowerCase();
  const name = match[2].trim().toLowerCase().replace(/\s+/g, "-");
  if (!validName(name)) return null;
  return { action: verb === "use" ? "switch" : verb, name };
}

function runProfile(cmd, { directory, config, apply }) {
  const profiles = loadProfiles(directory);
  if (cmd.action === "list") {
    const names = Object.keys(profiles).sort();
    return names.length ? names.join(", ") : "No saved profiles.";
  }
  if (cmd.action === "save") {
    profiles[cmd.name] = pickProfile(config);
    saveProfiles(directory, profiles);
    return `Saved profile ${cmd.name}.`;
  }
  if (!Object.hasOwn(profiles, cmd.name)) {
    throw Error(`Profile ${cmd.name} not found.`);
  }
  if (cmd.action === "delete") {
    delete profiles[cmd.name];
    saveProfiles(directory, profiles);
    return `Deleted profile ${cmd.name}.`;
  }
  const next = { ...config, ...profiles[cmd.name], activeProfile: cmd.name };
  apply(next);
  return `Switched to profile ${cmd.name}.`;
}

module.exports = {
  profileCommand,
  runProfile,
  loadProfiles,
  saveProfiles,
  pickProfile,
};
