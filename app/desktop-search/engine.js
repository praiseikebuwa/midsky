const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  SUPPORTED_EXTENSIONS,
  extractDocument,
  summarizeText,
} = require("../knowledge/extract");
const { parseNaturalQuery } = require("./query");

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);
const SENSITIVE_RE =
  /(?:^\.env(?:\.|$)|\.pem$|\.key$|\.pfx$|credentials|secrets)/i;

function tokenize(text) {
  return [
    ...new Set(
      String(text || "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 2),
    ),
  ];
}

// Local-only incremental inverted index. Never transmits indexed content.
class LocalSearchIndex {
  constructor(directory, { filename = "desktop-search-index.json" } = {}) {
    this.file = path.join(directory, filename);
    this.data = this.load();
  }

  load() {
    if (!fs.existsSync(this.file)) return { folders: [], docs: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (parsed && Array.isArray(parsed.folders) && parsed.docs) return parsed;
    } catch {}
    return { folders: [], docs: {} };
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const next = this.file + "." + randomUUID();
    try {
      fs.writeFileSync(next, JSON.stringify(this.data), {
        mode: 0o600,
        flag: "wx",
      });
      fs.renameSync(next, this.file);
    } finally {
      fs.rmSync(next, { force: true });
    }
  }

  setFolders(folders, { approved = false } = {}) {
    if (approved !== true)
      throw Error(
        "Selecting searchable folders requires explicit user approval.",
      );
    this.data.folders = folders.map((f) => path.resolve(f));
    this.save();
    return this.data.folders;
  }

  getFolders() {
    return [...this.data.folders];
  }

  reindex({ maxFiles = 1500, maxDepth = 5 } = {}) {
    const seen = new Set();
    let indexedCount = 0;
    let skippedUnchanged = 0;

    const visit = (dir, depth) => {
      if (depth > maxDepth || seen.size >= maxFiles || !fs.existsSync(dir))
        return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (seen.size >= maxFiles) break;
        if (
          entry.name.startsWith(".") ||
          entry.name === "node_modules" ||
          SENSITIVE_RE.test(entry.name)
        )
          continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          visit(full, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_EXTENSIONS.has(ext) && !IMAGE_EXTS.has(ext)) continue;

        seen.add(full);
        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }
        const prev = this.data.docs[full];
        if (prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
          skippedUnchanged++;
          continue;
        }

        let contentText = "";
        let preview = "";
        if (IMAGE_EXTS.has(ext)) {
          preview = `Image (${ext}, ${stat.size} bytes)`;
        } else {
          try {
            contentText = extractDocument(full).text;
            preview = summarizeText(contentText);
          } catch {}
        }

        const tokens = tokenize(`${entry.name} ${ext} ${contentText}`);
        this.data.docs[full] = {
          name: entry.name,
          path: full,
          ext,
          size: stat.size,
          createdAt: stat.birthtimeMs,
          modifiedAt: stat.mtimeMs,
          mtimeMs: stat.mtimeMs,
          preview,
          tokens,
        };
        indexedCount++;
      }
    };

    for (const folder of this.data.folders) visit(folder, 0);

    // Prune deleted or deselected files.
    for (const existingPath of Object.keys(this.data.docs)) {
      if (!seen.has(existingPath)) delete this.data.docs[existingPath];
    }
    this.save();
    return {
      indexedCount,
      skippedUnchanged,
      total: Object.keys(this.data.docs).length,
    };
  }

  search(query, { limit = 10, now = Date.now() } = {}) {
    const parsed = parseNaturalQuery(query, now);
    const docs = Object.values(this.data.docs);
    const matches = [];

    for (const doc of docs) {
      if (parsed.extensions && !parsed.extensions.includes(doc.ext)) continue;
      if (
        parsed.isScreenshot &&
        !/screenshot|screen shot|capture/i.test(doc.name) &&
        !IMAGE_EXTS.has(doc.ext)
      )
        continue;
      if (
        parsed.modifiedAfter !== null &&
        doc.modifiedAt < parsed.modifiedAfter
      )
        continue;
      if (
        parsed.modifiedBefore !== null &&
        doc.modifiedAt > parsed.modifiedBefore
      )
        continue;

      let score = 0;
      if (parsed.terms.length) {
        const tokenSet = new Set(doc.tokens);
        const nameLower = doc.name.toLowerCase();
        for (const t of parsed.terms) {
          if (nameLower.includes(t)) score += 2;
          else if (tokenSet.has(t)) score += 1;
        }
        if (score === 0) continue;
      } else {
        score = 1;
      }

      if (parsed.isScreenshot && /screenshot|screen shot/i.test(doc.name))
        score += 2;

      matches.push({
        name: doc.name,
        path: doc.path,
        ext: doc.ext,
        size: doc.size,
        createdAt: doc.createdAt,
        modifiedAt: doc.modifiedAt,
        preview: doc.preview,
        score,
      });
    }

    matches.sort((a, b) => b.score - a.score || b.modifiedAt - a.modifiedAt);
    return matches.slice(0, limit);
  }
}

module.exports = { LocalSearchIndex, tokenize };
