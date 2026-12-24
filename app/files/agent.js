const fs = require("node:fs");
const path = require("node:path");
const {
  SUPPORTED_EXTENSIONS,
  extractDocument,
  summarizeText,
  categorizeDocument,
  sha256,
} = require("../knowledge/extract");
const { localEmbed, cosine } = require("../knowledge/store");
const { categoryFor } = require("../smart-downloads");

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
]);
const SENSITIVE_RE =
  /(?:^\.env(?:\.|$)|\.pem$|\.key$|\.pfx$|credentials|secrets)/i;

function assertApprovedPath(targetPath, approvedRoots) {
  if (!Array.isArray(approvedRoots) || !approvedRoots.length)
    throw Error("At least one approved directory is required.");
  const abs = path.resolve(targetPath);
  if (SENSITIVE_RE.test(path.basename(abs)))
    throw Error("Refused to access sensitive credential or key file.");
  const ok = approvedRoots.some((root) => {
    const r = path.resolve(root);
    return abs === r || abs.startsWith(r + path.sep);
  });
  if (!ok) throw Error(`Access denied outside approved directories: ${abs}`);
  return abs;
}

function walkApproved(roots, { maxFiles = 600, maxDepth = 4 } = {}) {
  const files = [];
  for (const root of roots) {
    const absRoot = path.resolve(root);
    if (!fs.existsSync(absRoot)) continue;
    const visit = (dir, depth) => {
      if (depth > maxDepth || files.length >= maxFiles) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (files.length >= maxFiles) break;
        if (entry.name.startsWith(".") || entry.name === "node_modules")
          continue;
        const full = path.join(dir, entry.name);
        if (SENSITIVE_RE.test(entry.name)) continue;
        if (entry.isDirectory()) visit(full, depth + 1);
        else if (entry.isFile()) files.push(full);
      }
    };
    visit(absRoot, 0);
  }
  return files;
}

function extractMetadata(filePath, approvedRoots) {
  const abs = assertApprovedPath(filePath, approvedRoots);
  const stat = fs.statSync(abs);
  const ext = path.extname(abs).toLowerCase();
  const buf = fs.readFileSync(abs);
  return {
    name: path.basename(abs),
    path: abs,
    ext,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    birthtimeMs: stat.birthtimeMs,
    sha256: sha256(buf),
    category:
      categoryFor(abs) ||
      (IMAGE_EXTENSIONS.has(ext) ? "Images" : categorizeDocument(abs, "")),
  };
}

function searchFiles({
  approvedRoots,
  query = "",
  ext = "",
  modifiedAfter = null,
  modifiedBefore = null,
  contentQuery = "",
  limit = 20,
}) {
  const needle = String(query || "")
    .trim()
    .toLowerCase();
  const extFilter = ext
    ? (ext.startsWith(".") ? ext : `.${ext}`).toLowerCase()
    : "";
  const contentNeedle = String(contentQuery || "")
    .trim()
    .toLowerCase();
  const results = [];

  for (const file of walkApproved(approvedRoots)) {
    const fileExt = path.extname(file).toLowerCase();
    if (extFilter && fileExt !== extFilter) continue;
    const stat = fs.statSync(file);
    if (modifiedAfter !== null && stat.mtimeMs < modifiedAfter) continue;
    if (modifiedBefore !== null && stat.mtimeMs > modifiedBefore) continue;

    const name = path.basename(file);
    if (needle && !name.toLowerCase().includes(needle)) continue;

    let excerpt = "";
    if (contentNeedle) {
      if (!SUPPORTED_EXTENSIONS.has(fileExt)) continue;
      try {
        const extracted = extractDocument(file);
        const idx = extracted.text.toLowerCase().indexOf(contentNeedle);
        if (idx === -1) continue;
        excerpt = extracted.text
          .slice(Math.max(0, idx - 24), idx + contentNeedle.length + 48)
          .replace(/\s+/g, " ")
          .trim();
      } catch {
        continue;
      }
    }

    results.push({
      name,
      path: file,
      ext: fileExt,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      excerpt,
    });
    if (results.length >= limit) break;
  }
  return results;
}

function previewDocument(filePath, approvedRoots) {
  const abs = assertApprovedPath(filePath, approvedRoots);
  const ext = path.extname(abs).toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext)) {
    const stat = fs.statSync(abs);
    return {
      kind: "image",
      name: path.basename(abs),
      ext,
      size: stat.size,
      preview: `Image file (${ext}, ${stat.size} bytes)`,
    };
  }
  const extracted = extractDocument(abs);
  return {
    kind: "document",
    name: path.basename(abs),
    ext,
    size: extracted.size,
    preview: extracted.text.slice(0, 400),
    summary: summarizeText(extracted.text),
  };
}

function inspectArchive(zipPath, approvedRoots) {
  const abs = assertApprovedPath(zipPath, approvedRoots);
  const buf = fs.readFileSync(abs);
  const entries = [];
  let offset = 0;
  while (offset + 30 <= buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;
    const compSize = buf.readUInt32LE(offset + 18);
    const uncompSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart + compSize > buf.length) break;
    entries.push({
      name: buf.toString("utf8", nameStart, nameStart + nameLen),
      compressedSize: compSize,
      size: uncompSize,
    });
    offset = dataStart + compSize;
  }
  return { path: abs, count: entries.length, entries };
}

function findDuplicates(approvedRoots) {
  const byHash = new Map();
  for (const file of walkApproved(approvedRoots)) {
    try {
      const hash = sha256(fs.readFileSync(file));
      const list = byHash.get(hash) || [];
      list.push(file);
      byHash.set(hash, list);
    } catch {}
  }
  return [...byHash.values()].filter((g) => g.length > 1);
}

function normalizeStem(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const base = path
    .basename(filePath, ext)
    .toLowerCase()
    .replace(/\s*\(\d+\)$/, "")
    .replace(/[-_ ]?(?:copy|final|v\d+)$/i, "")
    .replace(/[^a-z0-9]+/g, "");
  return `${base}${ext}`;
}

function findSimilarFiles(approvedRoots) {
  const byStem = new Map();
  const textDocs = [];
  for (const file of walkApproved(approvedRoots)) {
    const stem = normalizeStem(file);
    const list = byStem.get(stem) || [];
    list.push(file);
    byStem.set(stem, list);

    const ext = path.extname(file).toLowerCase();
    if (SUPPORTED_EXTENSIONS.has(ext)) {
      try {
        const text = extractDocument(file).text;
        if (text.length >= 20)
          textDocs.push({ file, vec: localEmbed(text.slice(0, 1000)) });
      } catch {}
    }
  }

  const groups = [...byStem.values()].filter((g) => g.length > 1);
  const pairs = [];
  for (let i = 0; i < textDocs.length; i++) {
    for (let j = i + 1; j < textDocs.length; j++) {
      const sim = cosine(textDocs[i].vec, textDocs[j].vec);
      if (sim >= 0.85) {
        pairs.push({
          files: [textDocs[i].file, textDocs[j].file],
          similarity: Number(sim.toFixed(2)),
        });
      }
    }
  }
  return { nameSimilar: groups, contentSimilar: pairs };
}

function planBatchRename(
  files,
  { prefix = "", lowercase = true, replaceSpaces = "-", approvedRoots },
) {
  const operations = [];
  const conflicts = [];
  const seenTargets = new Set();

  files.forEach((file, idx) => {
    const abs = assertApprovedPath(file, approvedRoots);
    const ext = path.extname(abs);
    let stem = path.basename(abs, ext);
    if (lowercase) stem = stem.toLowerCase();
    if (replaceSpaces !== null) stem = stem.replace(/\s+/g, replaceSpaces);
    const nextName = `${prefix}${prefix ? "-" : ""}${stem}${ext.toLowerCase()}`;
    const to = path.join(path.dirname(abs), nextName);
    if (seenTargets.has(to) || (to !== abs && fs.existsSync(to))) {
      conflicts.push({ from: abs, to, index: idx });
    }
    seenTargets.add(to);
    if (to !== abs) operations.push({ type: "move", from: abs, to });
  });

  return { preview: true, operations, conflicts };
}

function applyFilePlan(
  operations,
  { approved = false, allowOverwrite = false, approvedRoots, undoStack = [] },
) {
  if (approved !== true)
    throw Error(
      "Applying file moves or renames requires explicit user approval.",
    );
  for (const op of operations) {
    assertApprovedPath(op.from, approvedRoots);
    assertApprovedPath(op.to, approvedRoots);
    if (!allowOverwrite && fs.existsSync(op.to)) {
      throw Error(
        `Refused to overwrite existing file without approval: ${op.to}`,
      );
    }
  }
  const applied = [];
  for (const op of operations) {
    fs.mkdirSync(path.dirname(op.to), { recursive: true });
    fs.renameSync(op.from, op.to);
    applied.push({ from: op.to, to: op.from });
  }
  if (applied.length) undoStack.push(applied);
  return { moved: applied.length, undoAvailable: undoStack.length };
}

function undoLastChange(undoStack, approvedRoots) {
  if (!Array.isArray(undoStack) || !undoStack.length) return { undone: 0 };
  const batch = undoStack.pop();
  let undone = 0;
  for (const op of [...batch].reverse()) {
    assertApprovedPath(op.from, approvedRoots);
    assertApprovedPath(op.to, approvedRoots);
    if (!fs.existsSync(op.from) || fs.existsSync(op.to)) continue;
    fs.renameSync(op.from, op.to);
    undone++;
  }
  return { undone };
}

function convertFile(
  srcPath,
  targetFormat,
  { outputPath, approved = false, allowOverwrite = false, approvedRoots },
) {
  if (approved !== true)
    throw Error("File conversion requires explicit user approval.");
  const absSrc = assertApprovedPath(srcPath, approvedRoots);
  const srcExt = path.extname(absSrc).toLowerCase();
  const fmt = String(targetFormat).toLowerCase().replace(/^\./, "");
  const dest = assertApprovedPath(
    outputPath ||
      path.join(
        path.dirname(absSrc),
        `${path.basename(absSrc, srcExt)}.${fmt}`,
      ),
    approvedRoots,
  );
  if (!allowOverwrite && fs.existsSync(dest))
    throw Error(`Refused to overwrite existing file: ${dest}`);

  const raw = fs.readFileSync(absSrc, "utf8");
  let out = "";

  if (srcExt === ".json" && fmt === "csv") {
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows) || !rows.length)
      throw Error("Expected non-empty JSON array for CSV conversion.");
    const headers = Object.keys(rows[0]);
    out = [
      headers.join(","),
      ...rows.map((r) =>
        headers.map((h) => JSON.stringify(r[h] ?? "")).join(","),
      ),
    ].join("\n");
  } else if (srcExt === ".csv" && fmt === "json") {
    const lines = raw.trim().split(/\r?\n/);
    const headers = lines[0].split(",").map((h) => h.trim());
    const objs = lines.slice(1).map((line) => {
      const vals = line.split(",");
      return Object.fromEntries(
        headers.map((h, i) => [h, (vals[i] || "").trim()]),
      );
    });
    out = JSON.stringify(objs, null, 2);
  } else if ((srcExt === ".md" || srcExt === ".txt") && fmt === "html") {
    const esc = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    out = `<!doctype html><html><body><pre>${esc}</pre></body></html>`;
  } else if (srcExt === ".md" && fmt === "txt") {
    out = raw.replace(/^#{1,6}\s+/gm, "");
  } else {
    throw Error(`Unsupported conversion: ${srcExt} -> .${fmt}`);
  }

  fs.writeFileSync(dest, out, "utf8");
  return dest;
}

module.exports = {
  assertApprovedPath,
  extractMetadata,
  searchFiles,
  previewDocument,
  inspectArchive,
  findDuplicates,
  findSimilarFiles,
  planBatchRename,
  applyFilePlan,
  undoLastChange,
  convertFile,
};
