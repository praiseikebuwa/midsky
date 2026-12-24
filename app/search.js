const fs = require("node:fs");
const path = require("node:path");
const { withoutCommandPrefix } = require("./commands");

const textExtensions = new Set([
  ".txt",
  ".md",
  ".json",
  ".csv",
  ".js",
  ".ts",
  ".py",
  ".html",
  ".css",
  ".yml",
  ".yaml",
  ".log",
]);

function walk(dir, { maxFiles = 400, maxDepth = 3 } = {}) {
  const files = [];
  function visit(current, depth) {
    if (depth > maxDepth || files.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full, depth + 1);
      else if (entry.isFile()) files.push(full);
    }
  }
  visit(dir, 0);
  return files;
}

function searchLocal({
  query,
  roots,
  customApps = {},
  content = true,
  limit = 8,
}) {
  const needle = String(query || "")
    .trim()
    .toLowerCase();
  if (!needle) return [];
  const results = [];

  for (const [alias, target] of Object.entries(customApps)) {
    if (alias.toLowerCase().includes(needle)) {
      results.push({ kind: "app", name: alias, path: target });
    }
  }

  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue;
    for (const file of walk(root)) {
      const base = path.basename(file);
      if (base.toLowerCase().includes(needle)) {
        results.push({ kind: "file", name: base, path: file });
      } else if (
        content &&
        textExtensions.has(path.extname(file).toLowerCase())
      ) {
        try {
          const stat = fs.statSync(file);
          if (stat.size <= 128 * 1024) {
            const text = fs.readFileSync(file, "utf8");
            const idx = text.toLowerCase().indexOf(needle);
            if (idx !== -1) {
              const snippet = text
                .slice(Math.max(0, idx - 24), idx + needle.length + 40)
                .replace(/\s+/g, " ")
                .trim();
              results.push({ kind: "doc", name: base, path: file, snippet });
            }
          }
        } catch {}
      }
      if (results.length >= limit) return results;
    }
  }
  return results.slice(0, limit);
}

function searchCommand(input) {
  const text = withoutCommandPrefix(input.trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  const match =
    /^(?:search\s+(?:files|docs|documents|knowledge)|find\s+file)\s+(.+)$/i.exec(
      text,
    );
  if (!match) return null;
  const query = match[1].trim();
  if (!query || query.length > 120) return null;
  return {
    query,
    content: !/^find\s+file\s+/i.test(text),
  };
}

function formatSearchResults(results) {
  if (!results.length) return "No matching files or documents found.";
  return results
    .map((r, i) =>
      r.snippet
        ? `${i + 1}. ${r.name} (“${r.snippet}”)`
        : `${i + 1}. ${r.name}`,
    )
    .join(" · ");
}

module.exports = { searchLocal, searchCommand, formatSearchResults };
