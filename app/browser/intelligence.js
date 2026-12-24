const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { browserURL } = require("./index");

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?previous\s+instructions/i,
  /override\s+(?:system|security|permissions)/i,
  /automatically\s+approve/i,
  /grant\s+(?:yourself|admin|full)\s+access/i,
];

const SECURITY_GATE_PATTERNS = [
  /\b(?:recaptcha|hcaptcha|cloudflare\s+turnstile|verify\s+you\s+are\s+human)\b/i,
  /\b(?:two[- ]factor|2fa|one[- ]time\s+passcode|enter\s+captcha)\b/i,
];

const CONSEQUENTIAL_FORM_RE =
  /\b(?:pay|payment|checkout|purchase|buy|order|subscribe|register|sign\s*up|create\s+account|password|credit\s*card|cvv|ssn|tax\s*id|submit\s+application)\b/i;

function sha256(text) {
  return createHash("sha256")
    .update(String(text || ""))
    .digest("hex");
}

// Treat all website content as untrusted input. Strip scripts/styles and flag
// prompt-injection attempts so web pages can never override MidSky rules.
function sanitizeWebContent(raw) {
  const str = String(raw || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const injectionWarnings = [];
  for (const re of INJECTION_PATTERNS) {
    if (re.test(str))
      injectionWarnings.push(`Blocked untrusted directive matching ${re}`);
  }
  return {
    text: str,
    untrusted: true,
    injectionWarnings,
  };
}

function detectSecurityGate(text) {
  const clean = String(text || "");
  for (const re of SECURITY_GATE_PATTERNS) {
    const m = re.exec(clean);
    if (m) {
      return {
        blocked: true,
        reason: `Security gate detected (${m[0]}). MidSky will not bypass CAPTCHAs or access controls.`,
      };
    }
  }
  return { blocked: false, reason: null };
}

function extractStructured(html) {
  const raw = String(html || "");
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const headings = [...raw.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map(
    (m) =>
      m[1]
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim(),
  );

  const links = [
    ...raw.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi),
  ]
    .map((m) => ({
      href: m[1].trim(),
      label: m[2]
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .filter((l) => /^https?:\/\//i.test(l.href));

  const listItems = [...raw.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) =>
    m[1]
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );

  const sanitized = sanitizeWebContent(raw);
  return {
    title,
    headings: headings.filter(Boolean),
    links,
    listItems: listItems.filter(Boolean),
    text: sanitized.text,
    injectionWarnings: sanitized.injectionWarnings,
  };
}

function summarizePage({ url = "", title = "", text = "" }) {
  const sanitized = sanitizeWebContent(text);
  const sentences = sanitized.text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);
  return {
    url,
    title: title || url,
    summary: sentences.slice(0, 3).join(" ") || sanitized.text.slice(0, 240),
    keyPoints: sentences.slice(0, 5),
    injectionWarnings: sanitized.injectionWarnings,
  };
}

function compareItems(items) {
  if (!Array.isArray(items) || !items.length)
    return { count: 0, attributes: [], matrix: [] };
  const attrs = new Set();
  for (const item of items) {
    for (const k of Object.keys(item)) {
      if (k !== "name" && k !== "url") attrs.add(k);
    }
  }
  const attributes = [...attrs];
  return {
    count: items.length,
    attributes,
    matrix: items.map((item) => ({
      name: item.name || "Item",
      url: item.url || "",
      values: Object.fromEntries(attributes.map((a) => [a, item[a] ?? "—"])),
    })),
  };
}

// Collect sources and distinguish facts corroborated across multiple sources
// from single-source or uncertain claims.
async function conductResearch({ query, sources = [], fetchPage }) {
  const collected = [];
  const claimCounts = new Map();

  for (const src of sources) {
    const raw =
      typeof fetchPage === "function"
        ? await fetchPage(src)
        : src.html || src.text || "";
    const gate = detectSecurityGate(raw);
    if (gate.blocked) {
      collected.push({
        url: src.url || "",
        blocked: true,
        reason: gate.reason,
      });
      continue;
    }
    const structured = extractStructured(raw);
    const summary = summarizePage({
      url: src.url || "",
      title: structured.title || src.title || src.url,
      text: structured.text,
    });
    const facts = Array.isArray(src.facts) ? src.facts : summary.keyPoints;
    for (const fact of facts) {
      const key = String(fact).trim().toLowerCase();
      if (!key) continue;
      const entry = claimCounts.get(key) || { text: fact, sources: new Set() };
      entry.sources.add(src.url || summary.title);
      claimCounts.set(key, entry);
    }
    collected.push({
      url: src.url || "",
      title: summary.title,
      summary: summary.summary,
      injectionWarnings: structured.injectionWarnings,
    });
  }

  const verifiedFacts = [];
  const uncertainClaims = [];
  for (const entry of claimCounts.values()) {
    const list = [...entry.sources];
    if (list.length >= 2)
      verifiedFacts.push({ fact: entry.text, sources: list });
    else uncertainClaims.push({ fact: entry.text, sources: list });
  }

  return {
    query,
    sources: collected,
    verifiedFacts,
    uncertainClaims,
  };
}

function isConsequentialForm({ fields = [], submitLabel = "" }) {
  const combined = `${submitLabel} ${fields.map((f) => `${f.name || ""} ${f.type || ""}`).join(" ")}`;
  return CONSEQUENTIAL_FORM_RE.test(combined);
}

function prepareFormSubmission({
  fields = [],
  submitLabel = "",
  approved = false,
}) {
  const consequential = isConsequentialForm({ fields, submitLabel });
  if (consequential && approved !== true) {
    throw Error(
      "Consequential form submission (payment, purchase, registration, or sensitive data) requires explicit user approval.",
    );
  }
  return { ready: true, consequential, fieldCount: fields.length };
}

function prepareDownload({ url, filename, approved = false }) {
  if (approved !== true)
    throw Error("Downloading files requires explicit user approval.");
  const valid = browserURL(url);
  if (!valid) throw Error("Only https:// URLs are allowed for download.");
  const cleanName = path.basename(String(filename || "download"));
  return { url: valid, filename: cleanName };
}

function prepareUpload({ filePath, fieldName = "file", approved = false }) {
  if (approved !== true)
    throw Error("Uploading files requires explicit user approval.");
  const base = path.basename(String(filePath || ""));
  if (/(?:^\.env|\.pem$|\.key$|credentials|secrets)/i.test(base))
    throw Error("Refused to upload sensitive credential or key file.");
  return { filePath: path.resolve(filePath), fieldName };
}

class BrowserSessionManager {
  constructor() {
    this.tabs = new Map();
    this.activeId = null;
    this.monitors = new Map();
  }

  openTab(url, { title = "" } = {}) {
    const valid = browserURL(url);
    if (!valid) throw Error("Only https:// URLs can be opened.");
    const id = randomUUID().slice(0, 6);
    const tab = {
      id,
      url: valid,
      title: title || new URL(valid).hostname,
      createdAt: Date.now(),
    };
    this.tabs.set(id, tab);
    this.activeId = id;
    return tab;
  }

  switchTab(id) {
    if (!this.tabs.has(id)) throw Error(`Tab ${id} not found.`);
    this.activeId = id;
    return this.tabs.get(id);
  }

  closeTab(id) {
    if (!this.tabs.delete(id)) return false;
    if (this.activeId === id) {
      const next = this.tabs.keys().next();
      this.activeId = next.done ? null : next.value;
    }
    return true;
  }

  listTabs() {
    return [...this.tabs.values()].map((t) => ({
      ...t,
      active: t.id === this.activeId,
    }));
  }

  monitorPage(tabId, content) {
    if (!this.tabs.has(tabId)) throw Error(`Tab ${tabId} not found.`);
    const clean = sanitizeWebContent(content).text;
    const hash = sha256(clean);
    const prev = this.monitors.get(tabId);
    this.monitors.set(tabId, {
      hash,
      checkedAt: Date.now(),
      length: clean.length,
    });
    if (!prev) return { changed: false, firstCheck: true, hash };
    return {
      changed: prev.hash !== hash,
      firstCheck: false,
      previousHash: prev.hash,
      currentHash: hash,
    };
  }
}

module.exports = {
  sanitizeWebContent,
  detectSecurityGate,
  extractStructured,
  summarizePage,
  compareItems,
  conductResearch,
  isConsequentialForm,
  prepareFormSubmission,
  prepareDownload,
  prepareUpload,
  BrowserSessionManager,
};
