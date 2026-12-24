const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  parseNaturalQuery,
  LocalSearchIndex,
} = require("../app/desktop-search");

test("parseNaturalQuery understands file types, dates, screenshots, and keywords", () => {
  const now = Date.now();
  const pdf = parseNaturalQuery("Find the PDF about my database project.", now);
  assert.deepEqual(pdf.extensions, [".pdf"]);
  assert.deepEqual(pdf.terms, ["database", "project"]);

  const shot = parseNaturalQuery("Find the screenshot I saved last week.", now);
  assert.equal(shot.isScreenshot, true);
  assert.ok(shot.modifiedAfter < now);

  const sheet = parseNaturalQuery(
    "Find the spreadsheet containing monthly expenses.",
    now,
  );
  assert.deepEqual(sheet.extensions, [".csv", ".xlsx", ".ods"]);
  assert.deepEqual(sheet.terms, ["monthly", "expenses"]);

  const doc = parseNaturalQuery(
    "Find the document mentioning Flutterwave.",
    now,
  );
  assert.deepEqual(doc.terms, ["flutterwave"]);
});

test("LocalSearchIndex requires folder approval, indexes incrementally, and returns previews & paths", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-dsearch-"));
  const docsDir = path.join(dir, "docs");
  fs.mkdirSync(docsDir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(docsDir, "db-spec.pdf"),
    "%PDF-1.4\n(Database project schema and indexing) Tj\n%%EOF",
  );
  fs.writeFileSync(
    path.join(docsDir, "expenses.csv"),
    "month,amount\nJanuary,420\n",
  );
  fs.writeFileSync(
    path.join(docsDir, "notes.md"),
    "# Payments\nIntegrated Flutterwave checkout.\n",
  );
  fs.writeFileSync(path.join(docsDir, "Screenshot 2026-12-20.png"), "png");
  fs.writeFileSync(path.join(docsDir, ".env"), "SECRET_KEY=hidden");

  const idx = new LocalSearchIndex(dir);
  assert.throws(
    () => idx.setFolders([docsDir], { approved: false }),
    /explicit user approval/,
  );
  idx.setFolders([docsDir], { approved: true });

  const first = idx.reindex();
  assert.equal(first.indexedCount, 4); // .env excluded

  // Second run skips unchanged files incrementally
  const second = idx.reindex();
  assert.equal(second.indexedCount, 0);
  assert.equal(second.skippedUnchanged, 4);

  const pdfHits = idx.search("Find the PDF about my database project.");
  assert.equal(pdfHits.length, 1);
  assert.equal(pdfHits[0].name, "db-spec.pdf");
  assert.match(pdfHits[0].preview, /Database project/);
  assert.equal(pdfHits[0].path, path.join(docsDir, "db-spec.pdf"));

  const sheetHits = idx.search(
    "Find the spreadsheet containing monthly expenses.",
  );
  assert.equal(sheetHits[0].name, "expenses.csv");

  const fwHits = idx.search("Find the document mentioning Flutterwave.");
  assert.equal(fwHits[0].name, "notes.md");

  const shotHits = idx.search("Find the screenshot I saved last week.");
  assert.equal(shotHits[0].name, "Screenshot 2026-12-20.png");

  // Deleted file is pruned on reindex
  fs.rmSync(path.join(docsDir, "notes.md"));
  const third = idx.reindex();
  assert.equal(third.total, 3);
  assert.equal(idx.search("Flutterwave").length, 0);
});
