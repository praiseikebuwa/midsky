const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { createHash } = require("node:crypto");

const SUPPORTED_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".csv",
  ".json",
  ".html",
  ".htm",
  ".pdf",
  ".docx",
  ".xlsx",
  ".ods",
]);

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

// Minimal local ZIP entry reader for .docx / .xlsx / .ods without external deps.
function readZipText(buffer, targetNames) {
  const texts = [];
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = buffer.toString("utf8", nameStart, nameStart + nameLen);
    const dataEnd = dataStart + compSize;
    if (dataEnd > buffer.length) break;
    if (targetNames.some((re) => re.test(name))) {
      const raw = buffer.subarray(dataStart, dataEnd);
      try {
        const out =
          compression === 8
            ? zlib.inflateRawSync(raw)
            : compression === 0
              ? raw
              : null;
        if (out) {
          texts.push(
            out
              .toString("utf8")
              .replace(/<[^>]+>/g, " ")
              .replace(/\s+/g, " ")
              .trim(),
          );
        }
      } catch {}
    }
    offset = dataEnd;
  }
  return texts.join("\n").trim();
}

function extractPdfText(buffer) {
  const raw = buffer.toString("latin1");
  const parts = [];
  const tj = /\(([^()\\]{2,200})\)\s*Tj/g;
  let m;
  while ((m = tj.exec(raw)) !== null) parts.push(m[1]);
  if (parts.length) return parts.join(" ").replace(/\s+/g, " ").trim();
  // Fallback: extract printable ASCII runs
  return (raw.match(/[A-Za-z0-9 ,.;:!?'"-]{6,}/g) || []).join(" ").trim();
}

function extractHtmlText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractDocument(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext))
    throw Error(`Unsupported document type: ${ext}`);
  const buf = fs.readFileSync(filePath);
  const hash = sha256(buf);
  let text = "";

  if ([".txt", ".md", ".csv", ".json"].includes(ext)) {
    text = buf.toString("utf8");
  } else if (ext === ".html" || ext === ".htm") {
    text = extractHtmlText(buf.toString("utf8"));
  } else if (ext === ".docx") {
    text = readZipText(buf, [/^word\/document\.xml$/i]);
  } else if (ext === ".xlsx") {
    text = readZipText(buf, [
      /^xl\/sharedStrings\.xml$/i,
      /^xl\/worksheets\/sheet\d+\.xml$/i,
    ]);
  } else if (ext === ".ods") {
    text = readZipText(buf, [/^content\.xml$/i]);
  } else if (ext === ".pdf") {
    text = extractPdfText(buf);
  }

  return {
    ext,
    size: buf.length,
    sha256: hash,
    text: text.trim(),
  };
}

function splitSections(text, ext = ".md") {
  const clean = String(text || "").trim();
  if (!clean) return [];
  if (ext === ".md") {
    const lines = clean.split(/\r?\n/);
    const sections = [];
    let heading = "Overview";
    let buf = [];
    for (const line of lines) {
      const h = /^#{1,3}\s+(.+)$/.exec(line);
      if (h) {
        if (buf.join("\n").trim())
          sections.push({ heading, text: buf.join("\n").trim() });
        heading = h[1].trim();
        buf = [];
      } else {
        buf.push(line);
      }
    }
    if (buf.join("\n").trim())
      sections.push({ heading, text: buf.join("\n").trim() });
    if (sections.length) return sections;
  }

  const chunks = [];
  const size = 600;
  for (let i = 0; i < clean.length; i += size) {
    chunks.push({
      heading: `Section ${chunks.length + 1}`,
      text: clean.slice(i, i + size).trim(),
    });
  }
  return chunks;
}

function summarizeText(text) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  return clean.length > 220 ? clean.slice(0, 217) + "…" : clean;
}

function categorizeDocument(filePath, text) {
  const ext = path.extname(filePath).toLowerCase();
  const lower = `${filePath} ${text.slice(0, 500)}`.toLowerCase();
  if ([".csv", ".xlsx", ".ods"].includes(ext)) return "dataset";
  if (ext === ".json") return "structured_data";
  if (ext === ".html" || ext === ".htm") return "web_page";
  if (/\b(api|readme|architecture|spec|code|function)\b/.test(lower))
    return "documentation";
  if (ext === ".md" || ext === ".txt") return "notes";
  return "document";
}

module.exports = {
  SUPPORTED_EXTENSIONS,
  extractDocument,
  splitSections,
  summarizeText,
  categorizeDocument,
  sha256,
};
