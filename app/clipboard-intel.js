const { withoutCommandPrefix } = require("./commands");
const { containsSecret } = require("./memory/store");

const OTP_OR_PIN_RE = /^\d{4,8}$/;

function isSensitiveClipboard(text) {
  const value = String(text || "").trim();
  if (!value) return false;
  return OTP_OR_PIN_RE.test(value) || containsSecret(value);
}

function classifyClipboard(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return { kind: "empty", summary: "Clipboard is empty." };
  if (/^https?:\/\/\S+$/i.test(trimmed))
    return { kind: "url", summary: `URL (${trimmed.length} chars)` };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))
    return { kind: "email", summary: `Email address` };
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      JSON.parse(trimmed);
      return { kind: "json", summary: `Valid JSON (${trimmed.length} chars)` };
    } catch {}
  }
  if (/[;{}]|\b(?:function|const|let|import|export|def|class)\b/.test(trimmed))
    return {
      kind: "code",
      summary: `Code snippet (${trimmed.split(/\r?\n/).length} lines)`,
    };
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  return {
    kind: "text",
    summary: `Text (${words} words, ${trimmed.length} chars)`,
  };
}

function createClipboardIntel(limit = 20) {
  const entries = [];
  const snippets = new Map();
  let monitoring = true;

  return {
    setMonitoring(enabled) {
      monitoring = Boolean(enabled);
      return monitoring;
    },
    isMonitoring() {
      return monitoring;
    },
    remember(text) {
      if (!monitoring) return null;
      const value = String(text || "");
      if (!value.trim() || isSensitiveClipboard(value)) return null;
      if (entries[entries.length - 1]?.preview === value.slice(0, 60))
        return entries[entries.length - 1];
      const info = classifyClipboard(value);
      const item = {
        kind: info.kind,
        summary: info.summary,
        text: value,
        preview: value.slice(0, 60).replace(/\s+/g, " "),
        at: Date.now(),
      };
      entries.push(item);
      if (entries.length > limit) entries.shift();
      return item;
    },
    search(query) {
      const q = String(query || "")
        .trim()
        .toLowerCase();
      if (!q) return [...entries];
      return entries.filter((e) => e.text.toLowerCase().includes(q));
    },
    summarize(text) {
      const clean = String(text || "").trim();
      if (!clean) return "Clipboard is empty.";
      const info = classifyClipboard(clean);
      return `${info.summary}: ${clean.slice(0, 120)}${clean.length > 120 ? "…" : ""}`;
    },
    explainCode(text) {
      const lines = String(text || "").split(/\r?\n/);
      return `Code (${lines.length} lines): ${lines[0]?.trim() || ""}`;
    },
    extractInfo(text) {
      const s = String(text || "");
      return {
        urls: s.match(/https?:\/\/\S+/gi) || [],
        emails: s.match(/[^\s@]+@[^\s@]+\.[^\s@]+/g) || [],
        numbers: s.match(/\b\d+(?:\.\d+)?\b/g) || [],
      };
    },
    rewrite(text, style = "concise") {
      const s = String(text || "")
        .trim()
        .replace(/\s+/g, " ");
      if (style === "uppercase") return s.toUpperCase();
      if (style === "lowercase") return s.toLowerCase();
      return s;
    },
    convertFormat(text, format = "json") {
      const s = String(text || "").trim();
      if (format === "json") {
        const lines = s.split(/\r?\n/).filter(Boolean);
        return JSON.stringify(lines, null, 2);
      }
      if (format === "csv") {
        const arr = JSON.parse(s);
        return Array.isArray(arr) ? arr.join(",") : String(arr);
      }
      return s;
    },
    saveSnippet(name, text) {
      const key = String(name || "").trim();
      if (!key || isSensitiveClipboard(text))
        throw Error("Valid non-sensitive snippet is required.");
      snippets.set(key, String(text));
      return { name: key, length: String(text).length };
    },
    listSnippets() {
      return [...snippets.entries()].map(([name, text]) => ({ name, text }));
    },
    replaceClipboard(newText, { approved = false, writeFn = null } = {}) {
      if (approved !== true)
        throw Error("Replacing clipboard requires explicit confirmation.");
      if (writeFn) writeFn(String(newText || ""));
      return { replaced: true };
    },
    history(count = 5) {
      const recent = entries.slice(-count);
      if (!recent.length) return "No clipboard items recorded yet.";
      return recent
        .map((e, i) => `${i + 1}. [${e.kind}] ${e.summary}`)
        .join(" · ");
    },
    clear() {
      entries.length = 0;
    },
  };
}

function clipboardCommand(input) {
  const text = withoutCommandPrefix(input.trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (/^(?:inspect|analyze)\s+clipboard$/i.test(text)) return "inspect";
  if (/^clipboard\s+history$/i.test(text)) return "history";
  if (/^format\s+clipboard(?:\s+json)?$/i.test(text)) return "format";
  if (/^clear\s+clipboard\s+history$/i.test(text)) return "clear";
  return null;
}

module.exports = {
  classifyClipboard,
  createClipboardIntel,
  clipboardCommand,
  isSensitiveClipboard,
};
