const APP_SHORTCUTS = {
  win32: {
    common: {
      save: "Ctrl+S",
      find: "Ctrl+F",
      search: "Ctrl+F",
      copy: "Ctrl+C",
      paste: "Ctrl+V",
      undo: "Ctrl+Z",
      close: "Ctrl+W",
      print: "Ctrl+P",
    },
    code: {
      terminal: "Ctrl+`",
      "command palette": "Ctrl+Shift+P",
      "quick open": "Ctrl+P",
      format: "Shift+Alt+F",
    },
    browser: {
      "new tab": "Ctrl+T",
      "close tab": "Ctrl+W",
      reload: "Ctrl+R",
      "address bar": "Ctrl+L",
    },
  },
  darwin: {
    common: {
      save: "Cmd+S",
      find: "Cmd+F",
      search: "Cmd+F",
      copy: "Cmd+C",
      paste: "Cmd+V",
      undo: "Cmd+Z",
      close: "Cmd+W",
      print: "Cmd+P",
    },
    code: {
      terminal: "Ctrl+`",
      "command palette": "Cmd+Shift+P",
      "quick open": "Cmd+P",
      format: "Shift+Option+F",
    },
    browser: {
      "new tab": "Cmd+T",
      "close tab": "Cmd+W",
      reload: "Cmd+R",
      "address bar": "Cmd+L",
    },
  },
};

function appBucket(appName = "") {
  const lower = String(appName || "").toLowerCase();
  if (lower.includes("code") || lower.includes("cursor")) return "code";
  if (
    lower.includes("chrome") ||
    lower.includes("edge") ||
    lower.includes("firefox") ||
    lower.includes("safari") ||
    lower.includes("arc")
  )
    return "browser";
  return "common";
}

function findShortcut(appName, actionLabel, platform = process.platform) {
  const osKey = platform === "darwin" ? "darwin" : "win32";
  const table = APP_SHORTCUTS[osKey];
  const bucket = appBucket(appName);
  const text = String(actionLabel || "").toLowerCase();
  for (const group of [table[bucket], table.common]) {
    if (!group) continue;
    for (const [needle, shortcut] of Object.entries(group)) {
      if (text.includes(needle)) return { action: needle, shortcut };
    }
  }
  return null;
}

class ShortcutTrainer {
  constructor({
    threshold = 3,
    windowMs = 120_000,
    cooldownMs = 300_000,
    platform = process.platform,
  } = {}) {
    this.threshold = threshold;
    this.windowMs = windowMs;
    this.cooldownMs = cooldownMs;
    this.platform = platform;
    this.events = new Map();
    this.lastTipAt = new Map();
    this.mouseCounts = new Map();
  }

  recordMouseAction(appName = "", actionLabel = "") {
    const key = `${String(appName).toLowerCase()}:${String(actionLabel).toLowerCase()}`;
    const count = (this.mouseCounts.get(key) || 0) + 1;
    this.mouseCounts.set(key, count);
    const lower = String(actionLabel).toLowerCase();
    const shortcut = lower.includes("open file")
      ? "primary+p"
      : findShortcut(appName, actionLabel, this.platform)?.shortcut || null;
    if (count >= 2 && shortcut) {
      return {
        suggest: true,
        shortcut,
        tip: `Tip: Press ${shortcut} for ${actionLabel}${appName ? ` in ${appName}` : ""}.`,
      };
    }
    return { suggest: false, shortcut };
  }

  record({ app = "", action = "", now = Date.now() } = {}) {
    const match = findShortcut(app, action, this.platform);
    if (!match) return null;
    const key = `${appBucket(app)}:${match.action}`;
    const lastTip = this.lastTipAt.get(key);
    if (lastTip !== undefined && now - lastTip < this.cooldownMs) return null;

    const recent = (this.events.get(key) || []).filter(
      (ts) => now - ts <= this.windowMs,
    );
    recent.push(now);
    this.events.set(key, recent);

    if (recent.length >= this.threshold) {
      this.events.delete(key);
      this.lastTipAt.set(key, now);
      return {
        app: app || appBucket(app),
        action: match.action,
        shortcut: match.shortcut,
        tip: `Tip: Press ${match.shortcut} for ${match.action}${app ? ` in ${app}` : ""}.`,
      };
    }
    return null;
  }

  reset() {
    this.events.clear();
    this.lastTipAt.clear();
    this.mouseCounts.clear();
  }
}

module.exports = { ShortcutTrainer, findShortcut };
