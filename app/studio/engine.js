const fs = require("node:fs");
const path = require("node:path");
const { extractDocument, summarizeText } = require("../knowledge/extract");
const { toPdfBuffer } = require("../research/export");

function extractTables(text) {
  const lines = String(text || "").split(/\r?\n/);
  const tables = [];
  let i = 0;
  while (i < lines.length) {
    if (
      lines[i].trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\s*\|[\s:-]+\|/.test(lines[i + 1])
    ) {
      const parseRow = (line) =>
        line
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = parseRow(lines[i]);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      tables.push({ headers, rows });
      continue;
    }
    i++;
  }
  return tables;
}

function analyzeDocument(filePath) {
  const extracted = extractDocument(filePath);
  const tables = extractTables(extracted.text);
  const words = extracted.text.split(/\s+/).filter(Boolean).length;
  return {
    path: path.resolve(filePath),
    ext: extracted.ext,
    size: extracted.size,
    words,
    summary: summarizeText(extracted.text),
    text: extracted.text,
    tables,
  };
}

function analyzeSpreadsheet(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const extracted = extractDocument(filePath);
  if (ext === ".csv") {
    const lines = extracted.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return { rowCount: 0, columns: [], numericStats: {} };
    const columns = lines[0].split(",").map((c) => c.trim());
    const rows = lines.slice(1).map((l) => l.split(",").map((v) => v.trim()));
    const numericStats = {};
    columns.forEach((col, idx) => {
      const nums = rows
        .map((r) => Number(r[idx]))
        .filter((n) => Number.isFinite(n));
      if (nums.length) {
        const sum = nums.reduce((a, b) => a + b, 0);
        numericStats[col] = {
          count: nums.length,
          min: Math.min(...nums),
          max: Math.max(...nums),
          sum,
          avg: Number((sum / nums.length).toFixed(2)),
        };
      }
    });
    return { rowCount: rows.length, columns, numericStats };
  }
  return {
    rowCount: extracted.text.split(/\r?\n/).filter(Boolean).length,
    columns: [],
    numericStats: {},
    summary: summarizeText(extracted.text),
  };
}

function compareDocuments(textA, textB) {
  const linesA = String(textA || "").split(/\r?\n/);
  const linesB = String(textB || "").split(/\r?\n/);
  const setA = new Set(linesA);
  const setB = new Set(linesB);
  const added = linesB.filter((l) => l && !setA.has(l));
  const removed = linesA.filter((l) => l && !setB.has(l));
  const unchangedCount = linesB.filter((l) => setA.has(l)).length;
  return { added, removed, unchangedCount };
}

function formatDocument(markdown) {
  return (
    String(markdown || "")
      .replace(/[ \t]+$/gm, "")
      .replace(/^(#{1,6})([^\s#])/gm, "$1 $2")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  );
}

function addCitation(doc, { id, title, author = "", year = "", url = "" }) {
  if (!title) throw Error("Citation title is required.");
  const cite = {
    id: id || `C${doc.citations.length + 1}`,
    title: String(title).trim(),
    author: String(author).trim(),
    year: String(year).trim(),
    url: String(url).trim(),
  };
  doc.citations.push(cite);
  doc.updatedAt = Date.now();
  return cite;
}

function formatCitations(doc) {
  if (!doc.citations.length) return "";
  return (
    "## References\n\n" +
    doc.citations
      .map(
        (c) =>
          `- [${c.id}] ${c.author ? `${c.author} ` : ""}${c.year ? `(${c.year}). ` : ""}${c.title}${c.url ? ` — ${c.url}` : ""}`,
      )
      .join("\n")
  );
}

function updateDocumentContent(doc, nextContent, note = "Edited draft") {
  const now = Date.now();
  doc.content = String(nextContent ?? "");
  doc.updatedAt = now;
  doc.revisions.push({
    version: doc.revisions.length + 1,
    content: doc.content,
    note,
    timestamp: now,
  });
  return doc;
}

function restoreRevision(doc, version) {
  const rev = doc.revisions.find((r) => r.version === version);
  if (!rev) throw Error(`Revision v${version} not found.`);
  return updateDocumentContent(doc, rev.content, `Restored v${version}`);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Minimal pure-JS .docx builder (stored ZIP entries) so Word export works offline.
function toDocxBuffer(doc) {
  const escXml = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const paragraphs = doc.content
    .split(/\r?\n/)
    .map((line) => `<w:p><w:r><w:t>${escXml(line)}</w:t></w:r></w:p>`)
    .join("");
  const entries = [
    {
      name: "[Content_Types].xml",
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
    },
    {
      name: "_rels/.rels",
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
    },
    {
      name: "word/document.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`,
      ),
    },
  ];

  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(e.data.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, e.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(e.data.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + e.data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function exportStudioDocument(
  doc,
  { format = "md", outputPath, originalPath = null, approvedReplace = false },
) {
  const dest = path.resolve(outputPath);
  if (
    (originalPath && path.resolve(originalPath) === dest && !approvedReplace) ||
    (fs.existsSync(dest) && !approvedReplace)
  ) {
    throw Error(
      "Preserving original document: explicit user approval is required to replace it.",
    );
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const fmt = String(format).toLowerCase();
  const fullContent = doc.citations.length
    ? `${doc.content.trimEnd()}\n\n${formatCitations(doc)}\n`
    : doc.content;

  if (fmt === "md" || fmt === "txt") {
    fs.writeFileSync(dest, fullContent, "utf8");
  } else if (fmt === "html") {
    const esc = fullContent.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    fs.writeFileSync(
      dest,
      `<!doctype html><html><head><meta charset="utf-8"><title>${doc.title}</title></head><body><pre>${esc}</pre></body></html>`,
      "utf8",
    );
  } else if (fmt === "json") {
    fs.writeFileSync(dest, JSON.stringify(doc, null, 2), "utf8");
  } else if (fmt === "pdf") {
    fs.writeFileSync(
      dest,
      toPdfBuffer({
        question: doc.title,
        generatedAt: new Date(doc.updatedAt).toISOString(),
        executiveSummary: fullContent,
        methodology: { subtopics: [], sourcesEvaluated: 0 },
        keyFindings: { verified: [], singleSource: [] },
        disagreements: [],
        tables: [],
        citations: [],
        limitations: [],
        recommendations: [],
        furtherResearch: [],
      }),
    );
  } else if (fmt === "docx") {
    fs.writeFileSync(dest, toDocxBuffer({ ...doc, content: fullContent }));
  } else {
    throw Error(`Unsupported document export format: ${format}`);
  }
  return dest;
}

module.exports = {
  extractTables,
  analyzeDocument,
  analyzeSpreadsheet,
  compareDocuments,
  formatDocument,
  addCitation,
  formatCitations,
  updateDocumentContent,
  restoreRevision,
  toDocxBuffer,
  exportStudioDocument,
};
