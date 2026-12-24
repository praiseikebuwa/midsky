const fs = require("node:fs");
const path = require("node:path");
const { toPdfBuffer } = require("../research/export");
const { generateChartSvg } = require("../data-agent");

const TEMPLATES = {
  midnight: { bg: "#0f172a", fg: "#f8fafc", accent: "#38bdf8" },
  light: { bg: "#ffffff", fg: "#0f172a", accent: "#1763e6" },
};

function createOutline({ topic, sources = [], template = "midnight" }) {
  const clean = String(topic || "").trim();
  if (!clean) throw Error("Presentation topic is required.");
  const tpl = TEMPLATES[template] ? template : "midnight";
  const slides = [
    {
      title: clean,
      bullets: sources.length
        ? [`Prepared from ${sources.length} provided source(s)`]
        : ["Overview & objectives"],
      speakerNotes: `Introduce ${clean}.`,
    },
    ...sources.map((src, i) => ({
      title: src.title || `Key Point ${i + 1}`,
      bullets:
        Array.isArray(src.points) && src.points.length
          ? src.points.slice(0, 4)
          : [String(src.summary || "").slice(0, 140)].filter(Boolean),
      speakerNotes: `Discuss ${src.title || `source ${i + 1}`}.`,
      ...(src.chart ? { chartSvg: generateChartSvg(src.chart) } : {}),
      ...(src.diagram ? { diagram: src.diagram } : {}),
      ...(src.image ? { image: src.image } : {}),
    })),
    {
      title: "Summary & Next Steps",
      bullets: ["Review findings", "Confirm action items"],
      speakerNotes: "Wrap up and invite questions.",
    },
  ];
  return { topic: clean, template: tpl, slides, previewed: false };
}

function editSlide(deck, index, patch = {}) {
  const slide = deck.slides?.[index];
  if (!slide) throw Error(`Slide ${index} not found.`);
  Object.assign(slide, patch);
  deck.previewed = false;
  return slide;
}

function previewDeck(deck) {
  deck.previewed = true;
  return {
    topic: deck.topic,
    template: deck.template,
    slideCount: deck.slides.length,
    slides: deck.slides.map(
      (s, i) => `${i + 1}. ${s.title} (${s.bullets.length} bullets)`,
    ),
  };
}

function summarizeDeck(deck) {
  return `${deck.topic}: ${deck.slides.length} slide(s) using "${deck.template}" template.`;
}

function exportDeck(deck, outPath, { format = "html" } = {}) {
  if (!deck.previewed) {
    throw Error("Preview the presentation before exporting.");
  }
  const abs = path.resolve(outPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const fmt = format.toLowerCase();

  if (fmt === "md") {
    const md = deck.slides
      .map(
        (s, i) =>
          `## Slide ${i + 1}: ${s.title}\n${s.bullets.map((b) => `- ${b}`).join("\n")}\n\n> Notes: ${s.speakerNotes}`,
      )
      .join("\n\n");
    fs.writeFileSync(abs, `# ${deck.topic}\n\n${md}`, "utf8");
    return { exported: true, format: "md", path: abs };
  }
  if (fmt === "pdf") {
    const reportLike = {
      question: deck.topic,
      generatedAt: new Date().toISOString(),
      executiveSummary: summarizeDeck(deck),
      methodology: { subtopics: [], sourcesEvaluated: deck.slides.length },
      keyFindings: {
        verified: deck.slides.map((s) => ({
          finding: `${s.title}: ${s.bullets.join("; ")}`,
          sources: ["deck"],
        })),
        singleSource: [],
      },
      comparisons: [],
      disagreements: [],
      tables: [],
      citations: [],
      limitations: [],
      recommendations: [],
      furtherResearch: [],
    };
    fs.writeFileSync(abs, toPdfBuffer(reportLike));
    return { exported: true, format: "pdf", path: abs };
  }
  if (fmt === "html") {
    const palette = TEMPLATES[deck.template] || TEMPLATES.midnight;
    const html = `<!doctype html><html><body style="background:${palette.bg};color:${palette.fg};font-family:sans-serif;padding:32px">${deck.slides
      .map(
        (s) =>
          `<section style="margin-bottom:32px;border-bottom:1px solid #334155;padding-bottom:16px"><h2 style="color:${palette.accent}">${s.title}</h2><ul>${s.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>${s.chartSvg || ""}<p><em>${s.speakerNotes}</em></p></section>`,
      )
      .join("")}</body></html>`;
    fs.writeFileSync(abs, html, "utf8");
    return { exported: true, format: "html", path: abs };
  }
  throw Error(`Unsupported presentation export format: ${format}`);
}

module.exports = {
  TEMPLATES,
  createOutline,
  editSlide,
  previewDeck,
  summarizeDeck,
  exportDeck,
};
