const fs = require("node:fs");
const path = require("node:path");
const { withoutCommandPrefix } = require("./commands");

const categories = new Map([
  [
    "Images",
    new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"]),
  ],
  [
    "Documents",
    new Set([".pdf", ".doc", ".docx", ".txt", ".md", ".csv", ".xlsx", ".pptx"]),
  ],
  ["Archives", new Set([".zip", ".tar", ".gz", ".7z", ".rar"])],
  [
    "Installers",
    new Set([".exe", ".msi", ".dmg", ".pkg", ".appimage", ".deb"]),
  ],
  ["Media", new Set([".mp3", ".wav", ".mp4", ".mov", ".webm", ".mkv"])],
]);

function categoryFor(filename) {
  const ext = path.extname(filename).toLowerCase();
  for (const [folder, exts] of categories) {
    if (exts.has(ext)) return folder;
  }
  return null;
}

function planDownloads(downloadsDir) {
  if (!downloadsDir || !fs.existsSync(downloadsDir)) return [];
  const plan = [];
  for (const entry of fs.readdirSync(downloadsDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith(".")) continue;
    const category = categoryFor(entry.name);
    if (!category) continue;
    plan.push({
      file: entry.name,
      from: path.join(downloadsDir, entry.name),
      toDir: path.join(downloadsDir, category),
      to: path.join(downloadsDir, category, entry.name),
      category,
    });
  }
  return plan;
}

function applyDownloadsPlan(plan) {
  let moved = 0;
  for (const item of plan) {
    if (!fs.existsSync(item.from) || fs.existsSync(item.to)) continue;
    fs.mkdirSync(item.toDir, { recursive: true });
    fs.renameSync(item.from, item.to);
    moved++;
  }
  return moved;
}

function downloadsCommand(input) {
  const text = withoutCommandPrefix(input.trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (/^organize\s+downloads\s+apply$/i.test(text)) return "apply";
  if (/^(?:organize|preview)\s+downloads$/i.test(text)) return "preview";
  return null;
}

module.exports = {
  categoryFor,
  planDownloads,
  applyDownloadsPlan,
  downloadsCommand,
};
