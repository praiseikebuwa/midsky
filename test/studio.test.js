const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  DOCUMENT_TYPES,
  createDocument,
  extractTables,
  analyzeDocument,
  analyzeSpreadsheet,
  compareDocuments,
  formatDocument,
  addCitation,
  updateDocumentContent,
  restoreRevision,
  exportStudioDocument,
} = require("../app/studio");
const { extractDocument } = require("../app/knowledge");

test("Document Studio supports all 9 document types, revisions, formatting, and citations", () => {
  assert.equal(DOCUMENT_TYPES.length, 9);
  for (const type of DOCUMENT_TYPES) {
    const doc = createDocument({ type, title: `Test ${type}` });
    assert.equal(doc.type, type);
    assert.equal(doc.revisions.length, 1);
    assert.ok(doc.content.includes(`Test ${type}`));
  }

  const doc = createDocument({ type: "research_paper", title: "AI Safety" });
  updateDocumentContent(doc, "#AI Safety\n\n\nBody text   ", "Draft 2");
  assert.equal(doc.revisions.length, 2);

  const formatted = formatDocument(doc.content);
  assert.equal(formatted, "# AI Safety\n\nBody text\n");

  restoreRevision(doc, 1);
  assert.equal(doc.revisions.length, 3);
  assert.match(doc.content, /## Abstract/);

  addCitation(doc, {
    title: "MidSky Spec",
    author: "Saad Kamal",
    year: "2026",
    url: "https://example.org",
  });
  assert.equal(doc.citations.length, 1);
});

test("extractTables, analyzeSpreadsheet, analyzeDocument, and compareDocuments work accurately", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-studio-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const md =
    "# Report\n\n| Name | Score |\n| --- | --- |\n| Alpha | 10 |\n| Beta | 20 |\n";
  const tables = extractTables(md);
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].headers, ["Name", "Score"]);
  assert.equal(tables[0].rows.length, 2);

  const mdFile = path.join(dir, "report.md");
  fs.writeFileSync(mdFile, md);
  const analyzed = analyzeDocument(mdFile);
  assert.equal(analyzed.tables.length, 1);
  assert.ok(analyzed.words > 5);

  const csvFile = path.join(dir, "sales.csv");
  fs.writeFileSync(csvFile, "item,price\nA,10\nB,30\n");
  const sheet = analyzeSpreadsheet(csvFile);
  assert.equal(sheet.rowCount, 2);
  assert.deepEqual(sheet.numericStats.price, {
    count: 2,
    min: 10,
    max: 30,
    sum: 40,
    avg: 20,
  });

  const diff = compareDocuments("line 1\nline 2", "line 1\nline 3");
  assert.deepEqual(diff.added, ["line 3"]);
  assert.deepEqual(diff.removed, ["line 2"]);
  assert.equal(diff.unchangedCount, 1);
});

test("exportStudioDocument preserves originals and exports MD, HTML, PDF, and DOCX", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-exp-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const doc = createDocument({ type: "business_report", title: "Q4 Review" });
  addCitation(doc, { title: "Primary Source", year: "2026" });

  const original = path.join(dir, "original.md");
  fs.writeFileSync(original, "Original content");

  // Must refuse replacing original without explicit approval
  assert.throws(
    () =>
      exportStudioDocument(doc, {
        format: "md",
        outputPath: original,
        originalPath: original,
        approvedReplace: false,
      }),
    /explicit user approval/,
  );
  assert.equal(fs.readFileSync(original, "utf8"), "Original content");

  const mdOut = exportStudioDocument(doc, {
    format: "md",
    outputPath: path.join(dir, "out.md"),
  });
  const pdfOut = exportStudioDocument(doc, {
    format: "pdf",
    outputPath: path.join(dir, "out.pdf"),
  });
  const docxOut = exportStudioDocument(doc, {
    format: "docx",
    outputPath: path.join(dir, "out.docx"),
  });

  assert.match(fs.readFileSync(mdOut, "utf8"), /## References/);
  assert.ok(fs.readFileSync(pdfOut, "utf8").startsWith("%PDF-1.4"));
  const extractedDocx = extractDocument(docxOut);
  assert.match(extractedDocx.text, /Q4 Review/);
});
