const fs = require("node:fs");
const path = require("node:path");

function toMarkdown(report) {
  const lines = [
    `# Research Report: ${report.question}`,
    "",
    `_Generated: ${report.generatedAt}_`,
    "",
    "## Executive summary",
    report.executiveSummary,
    "",
    "## Research methodology",
    `- Subtopics: ${report.methodology.subtopics.map((s) => s.title).join("; ")}`,
    `- Sources evaluated: ${report.methodology.sourcesEvaluated}`,
    "",
    "## Key findings",
    "### Corroborated findings",
    ...(report.keyFindings.verified.length
      ? report.keyFindings.verified.map(
          (f) => `- ${f.finding} [${f.sources.join(", ")}]`,
        )
      : ["- None observed across multiple sources."]),
    "",
    "### Single-source findings",
    ...(report.keyFindings.singleSource.length
      ? report.keyFindings.singleSource.map(
          (f) => `- ${f.finding} [${f.sources.join(", ")}]`,
        )
      : ["- None."]),
    "",
    "## Disagreements",
    ...(report.disagreements.length
      ? report.disagreements.map(
          (d) =>
            `- **${d.topic}**: ${d.positions.map((p) => `${p.sourceId}: ${JSON.stringify(p.value)}`).join(" vs. ")}`,
        )
      : ["- No direct contradictions detected."]),
    "",
  ];

  if (report.tables.length) {
    lines.push("## Tables", "");
    for (const table of report.tables) {
      lines.push(`### ${table.title}`);
      lines.push(`| ${table.headers.join(" | ")} |`);
      lines.push(`| ${table.headers.map(() => "---").join(" | ")} |`);
      for (const row of table.rows) lines.push(`| ${row.join(" | ")} |`);
      lines.push("");
    }
  }

  lines.push(
    "## Source citations",
    ...(report.citations.length
      ? report.citations.map(
          (c) =>
            `- [${c.id}] ${c.title}${c.url ? ` (${c.url})` : c.path ? ` (${c.path})` : ""}`,
        )
      : ["- No sources cited."]),
    "",
    "## Important limitations",
    ...(report.limitations.length
      ? report.limitations.map((l) => `- ${l}`)
      : ["- None identified."]),
    "",
    "## Recommendations",
    ...report.recommendations.map((r) => `- ${r}`),
    "",
    "## Further research opportunities",
    ...(report.furtherResearch.length
      ? report.furtherResearch.map((f) => `- ${f}`)
      : ["- None."]),
    "",
  );

  return lines.join("\n");
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toHtml(report) {
  const md = toMarkdown(report);
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(report.question)}</title></head>
<body><pre>${escapeHtml(md)}</pre></body>
</html>`;
}

// Minimal pure-JS PDF 1.4 generator for offline report export.
function toPdfBuffer(report) {
  const lines = toMarkdown(report)
    .split(/\r?\n/)
    .slice(0, 60)
    .map((l) => l.slice(0, 90));
  const escaped = lines
    .map((l) =>
      l.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)"),
    )
    .map((l, i) => (i === 0 ? `(${l}) Tj` : `T* (${l}) Tj`))
    .join("\n");

  const stream = `BT\n/F1 10 Tf\n14 TL\n50 760 Td\n${escaped}\nET\n`;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}endstream\nendobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

function exportReport(report, { format = "md", outputPath }) {
  const fmt = String(format).toLowerCase();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  if (fmt === "md" || fmt === "markdown") {
    fs.writeFileSync(outputPath, toMarkdown(report), "utf8");
  } else if (fmt === "html") {
    fs.writeFileSync(outputPath, toHtml(report), "utf8");
  } else if (fmt === "json") {
    fs.writeFileSync(outputPath, JSON.stringify(report, null, 2), "utf8");
  } else if (fmt === "pdf") {
    fs.writeFileSync(outputPath, toPdfBuffer(report));
  } else {
    throw Error(`Unsupported research export format: ${format}`);
  }
  return outputPath;
}

module.exports = { toMarkdown, toHtml, toPdfBuffer, exportReport };
