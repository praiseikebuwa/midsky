const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  decomposeQuestion,
  evaluateCredibility,
  runDeepResearch,
  toMarkdown,
  exportReport,
} = require("../app/research");

test("decomposeQuestion and evaluateCredibility score sources accurately", () => {
  const topics = decomposeQuestion("Compare SQLite and Postgres");
  assert.equal(topics.length, 3);

  assert.equal(
    evaluateCredibility({ url: "https://mit.edu/paper", kind: "peer_reviewed" })
      .tier,
    "high",
  );
  assert.equal(
    evaluateCredibility({ url: "https://example.org/blog" }).tier,
    "medium",
  );
  assert.equal(
    evaluateCredibility({ url: "http://untrusted.invalid" }).tier,
    "low",
  );
});

test("runDeepResearch produces a 9-section report without fabricating sources", async () => {
  const report = await runDeepResearch({
    question: "Compare Project Management Platforms",
    subtopics: [
      { id: "overview", title: "Overview" },
      { id: "pricing", title: "Pricing" },
      { id: "security", title: "Security" },
    ],
    itemsToCompare: [
      { name: "Linear", price: "$8/user", focus: "Engineering" },
      { name: "Jira", price: "$7.75/user", focus: "Enterprise" },
    ],
    sources: [
      {
        title: "Linear Official Docs",
        url: "https://linear.app/docs",
        kind: "official",
        subtopic: "overview",
        claims: [
          { topic: "overview", text: "Linear supports keyboard-first triage." },
          {
            topic: "pricing",
            text: "Linear Standard costs $8 per user.",
            value: "$8",
          },
        ],
      },
      {
        title: "Independent Review",
        url: "https://reviews.example.org/pm",
        subtopic: "pricing",
        claims: [
          { topic: "overview", text: "Linear supports keyboard-first triage." },
          {
            topic: "pricing",
            text: "Linear Standard costs $10 per user.",
            value: "$10",
          },
        ],
      },
      {
        title: "Gated Source",
        url: "https://gated.example.org",
        text: "Please complete reCAPTCHA to read.",
      },
    ],
  });

  assert.equal(report.citations.length, 2);
  assert.equal(report.keyFindings.verified.length, 1);
  assert.equal(report.disagreements.length, 1);
  assert.equal(report.disagreements[0].topic, "pricing");
  assert.equal(report.tables.length, 2);
  assert.ok(report.limitations.some((l) => l.includes("Security")));
  assert.ok(report.limitations.some((l) => l.includes("security gates")));
  assert.ok(report.recommendations.length > 0);
  assert.ok(report.furtherResearch.length > 0);
});

test("exportReport exports valid Markdown, HTML, JSON, and PDF files", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-research-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const report = await runDeepResearch({
    question: "Local AI models",
    sources: [
      {
        title: "Local Docs",
        url: "https://example.org/local",
        text: "Local models keep user data on the device.",
      },
    ],
  });

  const md = toMarkdown(report);
  assert.match(md, /## Executive summary/);
  assert.match(md, /## Source citations/);

  const mdPath = exportReport(report, {
    format: "md",
    outputPath: path.join(dir, "report.md"),
  });
  const htmlPath = exportReport(report, {
    format: "html",
    outputPath: path.join(dir, "report.html"),
  });
  const jsonPath = exportReport(report, {
    format: "json",
    outputPath: path.join(dir, "report.json"),
  });
  const pdfPath = exportReport(report, {
    format: "pdf",
    outputPath: path.join(dir, "report.pdf"),
  });

  assert.ok(fs.readFileSync(mdPath, "utf8").includes("Executive summary"));
  assert.ok(fs.readFileSync(htmlPath, "utf8").includes("<!doctype html>"));
  assert.equal(
    JSON.parse(fs.readFileSync(jsonPath, "utf8")).question,
    "Local AI models",
  );
  const pdfBytes = fs.readFileSync(pdfPath, "utf8");
  assert.ok(pdfBytes.startsWith("%PDF-1.4"));
  assert.ok(pdfBytes.includes("%%EOF"));
});
