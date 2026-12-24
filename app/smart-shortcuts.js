const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const DEFAULT_BUILTIN_COMMANDS = new Set([
  "open",
  "click",
  "type",
  "press",
  "scroll",
  "record",
  "agent",
  "templates",
  "schedules",
  "cursor",
  "wake",
  "activity",
  "reminders",
  "email",
  "calendar",
  "search",
  "memory",
  "coding",
  "studio",
  "mute",
  "unmute",
  "help",
  "stop",
  "pause",
  "continue",
]);

function norm(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

class SmartShortcutStore {
  constructor(
    directory,
    {
      filename = "smart-shortcuts.json",
      builtinCommands = DEFAULT_BUILTIN_COMMANDS,
    } = {},
  ) {
    this.file = path.join(directory, filename);
    this.builtinCommands = builtinCommands;
  }

  load() {
    if (!fs.existsSync(this.file)) return { items: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return data && Array.isArray(data.items) ? data : { items: [] };
    } catch {
      return { items: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  _validateAliases(aliases, excludeId = null) {
    const clean = [...new Set(aliases.map(norm).filter(Boolean))];
    if (!clean.length)
      throw Error("At least one voice or text alias is required.");
    for (const a of clean) {
      if (this.builtinCommands.has(a)) {
        throw Error(`Shortcut alias "${a}" collides with a built-in command.`);
      }
    }
    const existing = this.load().items;
    for (const item of existing) {
      if (item.id === excludeId) continue;
      const used = new Set([
        ...(item.voiceAliases || []).map(norm),
        ...(item.textAliases || []).map(norm),
      ]);
      for (const a of clean) {
        if (used.has(a)) {
          throw Error(
            `Shortcut alias "${a}" is already used by "${item.name}".`,
          );
        }
      }
    }
    return clean;
  }

  add({
    name,
    voiceAliases = [],
    textAliases = [],
    appScope = "",
    steps = [],
    confirmed = false,
  }) {
    if (!name || !Array.isArray(steps) || !steps.length)
      throw Error("Shortcut name and at least one step are required.");
    const allAliases = this._validateAliases([...voiceAliases, ...textAliases]);
    const voiceSet = new Set(voiceAliases.map(norm).filter(Boolean));
    const textSet = new Set(textAliases.map(norm).filter(Boolean));
    if (!voiceSet.size && !textSet.size) {
      allAliases.forEach((a) => textSet.add(a));
    }
    const data = this.load();
    const item = {
      id: randomUUID().slice(0, 8),
      name: String(name).trim(),
      voiceAliases: [...voiceSet],
      textAliases: [...textSet],
      appScope: String(appScope || "")
        .trim()
        .toLowerCase(),
      steps: steps.map((s) => String(s).trim()).filter(Boolean),
      confirmed: Boolean(confirmed),
      updatedAt: Date.now(),
    };
    data.items.push(item);
    this.save(data);
    return item;
  }

  edit(id, patch = {}) {
    const data = this.load();
    const item = data.items.find((i) => i.id === id);
    if (!item) throw Error(`Shortcut ${id} not found.`);
    const nextVoice = patch.voiceAliases ?? item.voiceAliases;
    const nextText = patch.textAliases ?? item.textAliases;
    this._validateAliases([...nextVoice, ...nextText], id);
    if (patch.name !== undefined) item.name = String(patch.name).trim();
    if (patch.voiceAliases !== undefined)
      item.voiceAliases = nextVoice.map(norm).filter(Boolean);
    if (patch.textAliases !== undefined)
      item.textAliases = nextText.map(norm).filter(Boolean);
    if (patch.appScope !== undefined)
      item.appScope = String(patch.appScope).trim().toLowerCase();
    if (patch.steps !== undefined)
      item.steps = patch.steps.map((s) => String(s).trim()).filter(Boolean);
    // Modified shortcuts require re-confirmation before next execution.
    item.confirmed = false;
    item.updatedAt = Date.now();
    this.save(data);
    return item;
  }

  confirm(id) {
    const data = this.load();
    const item = data.items.find((i) => i.id === id);
    if (!item) throw Error(`Shortcut ${id} not found.`);
    item.confirmed = true;
    this.save(data);
    return item;
  }

  remove(id) {
    const data = this.load();
    const before = data.items.length;
    data.items = data.items.filter((i) => i.id !== id);
    this.save(data);
    return data.items.length < before;
  }

  list() {
    return this.load().items;
  }

  resolve(input, { app = "", isVoice = false } = {}) {
    const q = norm(input);
    if (!q) return null;
    const appLower = String(app || "").toLowerCase();
    const items = this.load().items;
    // Prefer app-scoped match over global match
    const candidates = items.filter((item) => {
      if (item.appScope && !appLower.includes(item.appScope)) return false;
      const aliases = isVoice
        ? [...item.voiceAliases, ...item.textAliases]
        : [...item.textAliases, ...item.voiceAliases];
      return aliases.includes(q);
    });
    if (!candidates.length) return null;
    candidates.sort((a, b) => (b.appScope ? 1 : 0) - (a.appScope ? 1 : 0));
    const chosen = candidates[0];
    if (!chosen.confirmed) {
      return {
        needsConfirmation: true,
        shortcut: chosen,
        preview: `Shortcut "${chosen.name}" will run:\n${chosen.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`,
      };
    }
    return { needsConfirmation: false, shortcut: chosen, steps: chosen.steps };
  }

  exportShortcuts() {
    return JSON.stringify(
      { format: "midsky-smart-shortcuts", items: this.list() },
      null,
      2,
    );
  }

  importShortcuts(jsonString) {
    const parsed = JSON.parse(String(jsonString || "{}"));
    if (
      parsed.format !== "midsky-smart-shortcuts" ||
      !Array.isArray(parsed.items)
    ) {
      throw Error("Invalid smart shortcuts bundle.");
    }
    const imported = [];
    for (const raw of parsed.items) {
      imported.push(
        this.add({
          name: raw.name,
          voiceAliases: raw.voiceAliases || [],
          textAliases: raw.textAliases || [],
          appScope: raw.appScope || "",
          steps: raw.steps || [],
          confirmed: false,
        }),
      );
    }
    return imported;
  }
}

module.exports = { SmartShortcutStore, DEFAULT_BUILTIN_COMMANDS };
