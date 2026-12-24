const fs = require("node:fs");
const path = require("node:path");

const SCREENSHOT_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

class ScreenshotIndex {
  constructor() {
    this.items = [];
  }

  indexFolder(folder, { ocrReader = null } = {}) {
    const abs = path.resolve(folder);
    if (!fs.existsSync(abs)) return [];
    const added = [];
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!SCREENSHOT_EXTS.has(ext)) continue;
      const full = path.join(abs, entry.name);
      const stat = fs.statSync(full);
      const ocrText =
        typeof ocrReader === "function" ? String(ocrReader(full) || "") : "";
      const tags = [];
      if (/error|exception|failed/i.test(ocrText)) tags.push("error");
      if (/invoice|total|\$\d+/i.test(ocrText)) tags.push("invoice");
      const rec = {
        name: entry.name,
        path: full,
        mtimeMs: stat.mtimeMs,
        ocrText,
        tags,
      };
      this.items.push(rec);
      added.push(rec);
    }
    return added;
  }

  capture({ permitted = false, region = null, capturer = null } = {}) {
    if (permitted !== true)
      throw Error("Screen capture requires explicit user permission.");
    return capturer
      ? capturer({ region })
      : { captured: true, region, localOnly: true };
  }

  extractText(ocrText = "") {
    return String(ocrText || "").trim();
  }

  extractTables(ocrText = "") {
    const lines = String(ocrText || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.includes("|") || l.includes("\t"));
    return lines.map((l) =>
      l
        .split(/\s*\|\s*|\t+/)
        .map((c) => c.trim())
        .filter(Boolean),
    );
  }

  explainScreenshot(ocrText = "", controls = []) {
    const text = this.extractText(ocrText);
    const uiCount = Array.isArray(controls) ? controls.length : 0;
    return `Screenshot contains ${uiCount} detected UI element(s) and ${text.length} character(s) of text.`;
  }

  compareScreenshots(prevText = "", nextText = "") {
    const a = new Set(String(prevText).split(/\s+/).filter(Boolean));
    const b = new Set(String(nextText).split(/\s+/).filter(Boolean));
    const added = [...b].filter((w) => !a.has(w));
    const removed = [...a].filter((w) => !b.has(w));
    return { changed: added.length > 0 || removed.length > 0, added, removed };
  }

  saveScreenshot(filePath, data, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Saving a screenshot requires explicit user approval.");
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, data);
    return { saved: true, path: filePath };
  }

  search(query, { modifiedAfter = null, limit = 10 } = {}) {
    const q = String(query || "")
      .trim()
      .toLowerCase();
    return this.items
      .filter((item) => {
        if (modifiedAfter !== null && item.mtimeMs < modifiedAfter)
          return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.ocrText.toLowerCase().includes(q) ||
          item.tags.some((t) => t.includes(q))
        );
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limit);
  }
}

module.exports = { ScreenshotIndex };
