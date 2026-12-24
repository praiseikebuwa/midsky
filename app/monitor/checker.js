const { createHash } = require("node:crypto");
const {
  sanitizeWebContent,
  detectSecurityGate,
} = require("../browser/intelligence");

const sha256 = (text) =>
  createHash("sha256")
    .update(String(text || ""))
    .digest("hex");

function extractPrices(text) {
  return [...String(text || "").matchAll(/[$€£]\s?\d+(?:[.,]\d{2})?/g)].map(
    (m) => m[0].replace(/\s+/g, ""),
  );
}

function computeDiff(prevText, nextText) {
  const prevLines = new Set(
    String(prevText || "")
      .split(/(?<=[.!?])\s+|\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const nextLines = new Set(
    String(nextText || "")
      .split(/(?<=[.!?])\s+|\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const added = [...nextLines].filter((l) => !prevLines.has(l));
  const removed = [...prevLines].filter((l) => !nextLines.has(l));
  return { added, removed };
}

async function defaultFetch(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(Error(`Access denied (HTTP ${res.status}).`), {
      authBlocked: true,
    });
  }
  if (res.status === 429) {
    throw Object.assign(Error("Rate limited by website (HTTP 429)."), {
      rateLimited: true,
    });
  }
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return res.text();
}

async function checkMonitor(
  store,
  id,
  { fetchPage = defaultFetch, now = Date.now(), force = false } = {},
) {
  store.expire(now);
  const mon = store.get(id);
  if (!mon) throw Error(`Monitor ${id} not found.`);
  if (mon.status === "paused") return { skipped: true, reason: "paused" };
  if (mon.status === "expired") return { skipped: true, reason: "expired" };
  if (mon.status === "blocked") return { skipped: true, reason: "blocked" };

  if (
    !force &&
    mon.lastCheckedAt !== null &&
    now - mon.lastCheckedAt < mon.intervalMs
  ) {
    return { skipped: true, reason: "rate_limit" };
  }

  let raw;
  try {
    raw = await fetchPage(mon.url);
  } catch (error) {
    if (error.authBlocked) {
      store.update(id, (m) => {
        m.status = "blocked";
        m.lastCheckedAt = now;
        m.history.push({
          timestamp: now,
          changed: false,
          summary: error.message,
        });
      });
    }
    throw error;
  }

  const gate = detectSecurityGate(raw);
  if (gate.blocked) {
    store.update(id, (m) => {
      m.status = "blocked";
      m.lastCheckedAt = now;
      m.history.push({
        timestamp: now,
        changed: false,
        summary: gate.reason,
      });
    });
    return { skipped: true, reason: "security_gate", detail: gate.reason };
  }

  const cleanText = sanitizeWebContent(raw).text;
  const nextHash = sha256(cleanText);

  if (mon.lastHash === null) {
    store.update(id, (m) => {
      m.lastCheckedAt = now;
      m.lastHash = nextHash;
      m.lastText = cleanText;
      m.history.push({
        timestamp: now,
        changed: false,
        summary: "Initial baseline captured.",
      });
    });
    return {
      changed: false,
      firstCheck: true,
      important: false,
      notify: false,
    };
  }

  if (mon.lastHash === nextHash) {
    store.update(id, (m) => {
      m.lastCheckedAt = now;
    });
    return {
      changed: false,
      firstCheck: false,
      important: false,
      notify: false,
    };
  }

  const diff = computeDiff(mon.lastText, cleanText);
  const addedText = diff.added.join(" ").toLowerCase();
  const matchedKeywords = mon.keywords.filter((kw) => addedText.includes(kw));

  const prevPrices = extractPrices(mon.lastText);
  const nextPrices = extractPrices(cleanText);
  const priceChanged =
    JSON.stringify(prevPrices) !== JSON.stringify(nextPrices);

  const important =
    matchedKeywords.length > 0 ||
    (mon.kind === "price" && priceChanged) ||
    diff.added.length >= 2 ||
    diff.removed.length >= 2;

  const summary = [
    `${diff.added.length} added, ${diff.removed.length} removed`,
    matchedKeywords.length ? `keywords: ${matchedKeywords.join(", ")}` : null,
    priceChanged
      ? `prices: ${prevPrices.join(",")} → ${nextPrices.join(",")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  store.update(id, (m) => {
    m.lastCheckedAt = now;
    m.lastHash = nextHash;
    m.lastText = cleanText;
    m.history.push({
      timestamp: now,
      changed: true,
      important,
      summary,
      matchedKeywords,
      priceChanged,
    });
    if (m.history.length > 50) m.history.shift();
  });

  return {
    changed: true,
    important,
    notify: mon.notificationMethod !== "none" && important,
    notificationMethod: mon.notificationMethod,
    summary,
    added: diff.added,
    removed: diff.removed,
    matchedKeywords,
    priceChanges: priceChanged ? { from: prevPrices, to: nextPrices } : null,
  };
}

module.exports = { checkMonitor, computeDiff, extractPrices };
