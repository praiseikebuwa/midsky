const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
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
} = require("../app/files");

function makeZipBuffer(filename, content) {
  const nameBuf = Buffer.from(filename, "utf8");
  const dataBuf = Buffer.from(content, "utf8");
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(0, 8); // stored
  header.writeUInt32LE(dataBuf.length, 18);
  header.writeUInt32LE(dataBuf.length, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, nameBuf, dataBuf]);
}

test("File agent enforces approved directories and searches files, content, metadata, and archives", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-files-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-out-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const roots = [dir];
  assert.throws(
    () => assertApprovedPath(path.join(outside, "a.txt"), roots),
    /Access denied/,
  );
  assert.throws(
    () => assertApprovedPath(path.join(dir, ".env"), roots),
    /sensitive/,
  );

  const doc = path.join(dir, "requirements.md");
  fs.writeFileSync(
    doc,
    "# Project Requirements\nMidSky must verify all actions.",
  );
  const pdf = path.join(dir, "invoice.pdf");
  fs.writeFileSync(pdf, "%PDF-1.4\n(Invoice 2026) Tj\n%%EOF");
  const zip = path.join(dir, "bundle.zip");
  fs.writeFileSync(zip, makeZipBuffer("notes.txt", "hello"));

  const meta = extractMetadata(doc, roots);
  assert.equal(meta.ext, ".md");
  assert.ok(meta.sha256.length === 64);

  const pdfs = searchFiles({
    approvedRoots: roots,
    ext: "pdf",
    modifiedAfter: Date.now() - 60000,
  });
  assert.equal(pdfs.length, 1);
  assert.equal(pdfs[0].name, "invoice.pdf");

  const contentHits = searchFiles({
    approvedRoots: roots,
    contentQuery: "verify all actions",
  });
  assert.equal(contentHits.length, 1);
  assert.equal(contentHits[0].name, "requirements.md");

  const prev = previewDocument(doc, roots);
  assert.match(prev.summary, /Project Requirements/);

  const archive = inspectArchive(zip, roots);
  assert.equal(archive.count, 1);
  assert.equal(archive.entries[0].name, "notes.txt");
});

test("Duplicate detection, similar-file detection, batch rename preview, overwrite guard, undo, and conversion", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-rename-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const roots = [dir];

  const f1 = path.join(dir, "My Report.txt");
  const f2 = path.join(dir, "My Report (1).txt");
  const f3 = path.join(dir, "Other.txt");
  fs.writeFileSync(
    f1,
    "Quarterly budget report for 2026 operations and planning.",
  );
  fs.writeFileSync(
    f2,
    "Quarterly budget report for 2026 operations and planning.",
  );
  fs.writeFileSync(
    f3,
    "Quarterly budget report for 2026 operations and planning extra.",
  );

  assert.equal(findDuplicates(roots).length, 1);
  const sim = findSimilarFiles(roots);
  assert.equal(sim.nameSimilar.length, 1);
  assert.ok(sim.contentSimilar.length >= 1);

  const plan = planBatchRename([f1, f3], {
    prefix: "2026",
    lowercase: true,
    replaceSpaces: "-",
    approvedRoots: roots,
  });
  assert.equal(plan.preview, true);
  assert.equal(plan.operations.length, 2);

  const undoStack = [];
  assert.throws(
    () =>
      applyFilePlan(plan.operations, {
        approved: false,
        approvedRoots: roots,
        undoStack,
      }),
    /explicit user approval/,
  );

  const applied = applyFilePlan(plan.operations, {
    approved: true,
    approvedRoots: roots,
    undoStack,
  });
  assert.equal(applied.moved, 2);
  assert.ok(fs.existsSync(path.join(dir, "2026-my-report.txt")));

  // Overwrite guard
  fs.writeFileSync(f1, "existing");
  assert.throws(
    () =>
      applyFilePlan([{ from: path.join(dir, "2026-other.txt"), to: f1 }], {
        approved: true,
        allowOverwrite: false,
        approvedRoots: roots,
      }),
    /Refused to overwrite/,
  );
  fs.rmSync(f1);

  // Undo restores original filenames
  const undone = undoLastChange(undoStack, roots);
  assert.equal(undone.undone, 2);
  assert.ok(fs.existsSync(f1));
  assert.ok(fs.existsSync(f3));

  // Conversion JSON -> CSV
  const jsonFile = path.join(dir, "data.json");
  fs.writeFileSync(jsonFile, JSON.stringify([{ name: "Alice", score: 10 }]));
  assert.throws(
    () =>
      convertFile(jsonFile, "csv", { approved: false, approvedRoots: roots }),
    /explicit user approval/,
  );
  const csvPath = convertFile(jsonFile, "csv", {
    approved: true,
    approvedRoots: roots,
  });
  assert.match(fs.readFileSync(csvPath, "utf8"), /name,score/);
});
