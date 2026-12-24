const APP_SHORTCUTS = {
  vscode: {
    "open file": "primary+p",
    "command palette": "primary+shift+p",
    "find in files": "primary+shift+f",
    "toggle terminal": "ctrl+`",
  },
  browser: {
    "new tab": "primary+t",
    "close tab": "primary+w",
    "find on page": "primary+f",
    "address bar": "primary+l",
  },
  excel: {
    find: "primary+f",
    save: "primary+s",
    copy: "primary+c",
  },
};

class ShortcutTrainer {
  constructor() {
    this.counts = new Map();
  }

  recordMouseAction(app, intent) {
    const appKey = String(app || "")
      .toLowerCase()
      .replace(/\s+/g, "");
    const intentKey = String(intent || "").toLowerCase();
    const key = `${appKey}::${intentKey}`;
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);

    if (count >= 2) {
      const appTable = Object.entries(APP_SHORTCUTS).find(([k]) =>
        appKey.includes(k),
      )?.[1];
      const shortcut = appTable?.[intentKey];
      if (shortcut) {
        return {
          suggest: true,
          app,
          intent,
          shortcut,
          message: `Tip: Press ${shortcut} in ${app} for "${intent}" instead of clicking.`,
        };
      }
    }
    return { suggest: false };
  }
}

module.exports = { APP_SHORTCUTS, ShortcutTrainer };
