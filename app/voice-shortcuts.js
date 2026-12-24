const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { withoutCommandPrefix } = require("./commands");

const normalizePhrase = (text) =>
  withoutCommandPrefix(String(text || "").trim())
    .toLowerCase()
    .replace(/[.!?。]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();

function loadShortcuts(directory) {
  const file = path.join(directory, "voice-shortcuts.json");
  if (!fs.existsSync(file)) return {};
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function saveShortcuts(directory, map) {
  const file = path.join(directory, "voice-shortcuts.json");
  const next = file + "." + randomUUID();
  try {
    fs.writeFileSync(next, JSON.stringify(map, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(next, file);
  } finally {
    fs.rmSync(next, { force: true });
  }
}

function voiceShortcutCommand(input) {
  const text = withoutCommandPrefix(input.trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (/^list\s+voice\s+shortcuts$/i.test(text)) return { action: "list" };
  const del = /^delete\s+voice\s+shortcut\s+"([^"]{1,80})"$/i.exec(text);
  if (del) {
    const phrase = normalizePhrase(del[1]);
    return phrase ? { action: "delete", phrase } : null;
  }
  const bind = /^bind\s+phrase\s+"([^"]{1,80})"\s+to\s+(.+)$/i.exec(text);
  if (bind) {
    const phrase = normalizePhrase(bind[1]);
    const target = bind[2].trim();
    if (!phrase || !target || target.length > 300) return null;
    return { action: "bind", phrase, target };
  }
  return null;
}

function runVoiceShortcut(cmd, directory) {
  const map = loadShortcuts(directory);
  if (cmd.action === "list") {
    const entries = Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
    return entries.length
      ? entries.map(([p, t]) => `“${p}” → ${t}`).join(" · ")
      : "No saved voice shortcuts.";
  }
  if (cmd.action === "delete") {
    if (!Object.hasOwn(map, cmd.phrase))
      throw Error("Voice shortcut not found.");
    delete map[cmd.phrase];
    saveShortcuts(directory, map);
    return `Deleted voice shortcut “${cmd.phrase}”.`;
  }
  map[cmd.phrase] = cmd.target;
  saveShortcuts(directory, map);
  return `Bound “${cmd.phrase}” to ${cmd.target}.`;
}

function resolveVoiceShortcut(input, directory) {
  const phrase = normalizePhrase(input);
  if (!phrase) return null;
  const map = loadShortcuts(directory);
  return Object.hasOwn(map, phrase) ? map[phrase] : null;
}

module.exports = {
  voiceShortcutCommand,
  runVoiceShortcut,
  resolveVoiceShortcut,
  normalizePhrase,
};
