const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { KnowledgeBase } = require("../app/knowledge");

test("KnowledgeBase requires explicit approval and supports collections, notes, and formats", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-kb-"));
  const docsDir = path.join(dir, "docs");
  fs.mkdirSync(docsDir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const mdFile = path.join(docsDir, "architecture.md");
  fs.writeFileSync(
    mdFile,
    "# Overview\nMidSky uses Electron and local Whisper.\n\n# Security\nAgents never approve their own actions.\n",
  );
  const htmlFile = path.join(docsDir, "saved.html");
  fs.writeFileSync(
    htmlFile,
    "<html><script>bad()</script><body><h1>Laptops</h1><p>Battery life comparison for coding laptops.</p></body></html>",
  );
  const pdfFile = path.join(docsDir, "sample.pdf");
  fs.writeFileSync(pdfFile, "%PDF-1.4\n(Quarterly budget summary) Tj\n%%EOF");

  const kb = new KnowledgeBase(dir);
  assert.throws(
    () => kb.addCollection({ name: "work", paths: [docsDir], approved: false }),
    /explicitly approved/,
  );
  await assert.rejects(
    kb.indexFile(mdFile, { approved: false }),
    /explicit user approval/,
  );

  kb.addCollection({ name: "work", paths: [docsDir], approved: true });
  const indexed = await kb.indexCollection("work");
  assert.equal(indexed.length, 3);

  // Full-text + semantic search identifies source document and section
  const hits = await kb.search("agents approve actions");
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].title, "architecture.md");
  assert.equal(hits[0].section, "Security");
  assert.equal(hits[0].path, path.resolve(mdFile));

  const pdfHits = await kb.search("quarterly budget");
  assert.equal(pdfHits[0].title, "sample.pdf");

  const htmlHits = await kb.search("coding laptops battery");
  assert.equal(htmlHits[0].title, "saved.html");
  assert.ok(!htmlHits[0].excerpt.includes("bad()"));

  // User-created note
  const note = await kb.addNote({
    title: "Whisper setup",
    content: "# Local voice\nUse local Whisper for offline transcription.",
    approved: true,
  });
  assert.equal(note.category, "notes");

  // Related-document discovery
  const related = kb.relatedDocuments(note.id);
  assert.ok(related.some((r) => r.title === "architecture.md"));
});

test("KnowledgeBase detects duplicate documents and removes collections cleanly", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-kb-dup-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const f1 = path.join(dir, "a.txt");
  const f2 = path.join(dir, "b.txt");
  fs.writeFileSync(f1, "Identical content for duplicate detection test.");
  fs.writeFileSync(f2, "Identical content for duplicate detection test.");

  const kb = new KnowledgeBase(dir);
  kb.addCollection({ name: "c1", paths: [f1, f2], approved: true });
  await kb.indexCollection("c1");

  const dups = kb.findDuplicates();
  assert.equal(dups.length, 1);
  assert.equal(dups[0].length, 2);

  assert.equal(kb.removeCollection("c1"), true);
  assert.equal(kb.listCollections().length, 0);
  assert.equal((await kb.search("duplicate detection")).length, 0);
});
