const DAY_MS = 24 * 60 * 60 * 1000;

const STOP_WORDS = new Set([
  "find",
  "search",
  "look",
  "for",
  "the",
  "my",
  "a",
  "an",
  "about",
  "containing",
  "mentioning",
  "with",
  "that",
  "has",
  "have",
  "saved",
  "created",
  "modified",
  "downloaded",
  "i",
  "in",
  "on",
  "file",
  "files",
  "document",
  "documents",
  "last",
  "this",
  "week",
  "month",
  "today",
  "yesterday",
]);

function parseNaturalQuery(input, now = Date.now()) {
  const raw = String(input || "").trim();
  const lower = raw.toLowerCase();

  let extensions = null;
  if (/\bpdf\b/.test(lower)) extensions = [".pdf"];
  else if (/\b(?:spreadsheet|spreadsheets|excel|csv)\b/.test(lower))
    extensions = [".csv", ".xlsx", ".ods"];
  else if (/\b(?:word|docx)\b/.test(lower)) extensions = [".docx"];
  else if (/\bmarkdown\b/.test(lower)) extensions = [".md"];
  else if (
    /\b(?:screenshot|screenshots|image|images|photo|photos)\b/.test(lower)
  )
    extensions = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"];

  let modifiedAfter = null;
  let modifiedBefore = null;
  if (/\btoday\b/.test(lower)) {
    modifiedAfter = now - DAY_MS;
  } else if (/\byesterday\b/.test(lower)) {
    modifiedAfter = now - 2 * DAY_MS;
    modifiedBefore = now - DAY_MS;
  } else if (/\blast\s+week\b/.test(lower)) {
    modifiedAfter = now - 14 * DAY_MS;
  } else if (/\bthis\s+week\b/.test(lower)) {
    modifiedAfter = now - 7 * DAY_MS;
  } else if (/\bthis\s+month\b/.test(lower)) {
    modifiedAfter = now - 31 * DAY_MS;
  } else if (/\blast\s+month\b/.test(lower)) {
    modifiedAfter = now - 62 * DAY_MS;
  }

  const isScreenshot = /\bscreenshots?\b/.test(lower);

  const terms = lower
    .split(/[^a-z0-9]+/)
    .filter(
      (w) =>
        w.length >= 2 &&
        !STOP_WORDS.has(w) &&
        ![
          "pdf",
          "spreadsheet",
          "spreadsheets",
          "excel",
          "csv",
          "word",
          "docx",
          "markdown",
          "screenshot",
          "screenshots",
          "image",
          "images",
          "photo",
          "photos",
        ].includes(w),
    );

  return {
    raw,
    extensions,
    isScreenshot,
    modifiedAfter,
    modifiedBefore,
    terms,
  };
}

module.exports = { parseNaturalQuery };
