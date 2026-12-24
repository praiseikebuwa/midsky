const {
  understandScreen,
  locateElements,
  revalidateTarget,
} = require("./engine");
const { analyzeError } = require("../coding/debug");

function classifyOcrLines(ocrLines = []) {
  const confirmed = [];
  const uncertain = [];
  for (const line of ocrLines) {
    const conf = Number.isFinite(line.confidence) ? line.confidence : 0.85;
    const item = {
      text: String(line.text || "").trim(),
      x: line.x ?? 0,
      y: line.y ?? 0,
      w: line.w ?? 0,
      h: line.h ?? 0,
      confidence: conf,
      certainty: conf >= 0.75 ? "confirmed" : "uncertain",
    };
    if (!item.text) continue;
    if (item.certainty === "confirmed") confirmed.push(item);
    else uncertain.push(item);
  }
  return { confirmed, uncertain };
}

function interpretChart(text) {
  const clean = String(text || "");
  const numbers = [...clean.matchAll(/-?\d+(?:\.\d+)?%?/g)].map((m) => m[0]);
  const hasTrend =
    /\b(?:increase|growth|up|rise|drop|decline|down|peak)\b/i.test(clean);
  return {
    detected: numbers.length >= 2 || hasTrend,
    summary: numbers.length
      ? `Chart displays ${numbers.length} numeric value(s) (${numbers.slice(0, 6).join(", ")}).`
      : "Chart detected; numeric labels were not clearly readable.",
    uncertain: numbers.length < 2,
  };
}

function explainDialog(screen, ocrText) {
  if (
    !screen.dialogs.length &&
    !/\b(?:confirm|allow|cancel|delete|warning|error)\b/i.test(ocrText)
  )
    return null;
  const dialog = screen.dialogs[0];
  const actions = screen.buttons.map((b) => b.name).filter(Boolean);
  return {
    title: dialog?.name || "Active dialog",
    meaning: `Dialog asking for user decision${actions.length ? ` with options: ${actions.join(", ")}` : ""}.`,
    actions,
  };
}

function buildAnnotations(matches = []) {
  return matches.slice(0, 3).flatMap((m) => {
    const x = m.x ?? 0;
    const y = m.y ?? 0;
    const w = m.w ?? 80;
    const h = m.h ?? 34;
    return [
      { action: "ring", x, y, w, h },
      {
        action: "label",
        x: Math.min(990, x + Math.round(w / 2)),
        y,
        text: m.control?.name || m.text || "Target",
      },
    ];
  });
}

// Never automatically interact with a detected element without validating both
// its confirmed identity and the user's intended action.
function validateElementInteraction({
  element,
  intendedAction,
  currentScreen,
}) {
  if (!element)
    return { allowed: false, reason: "No target element specified." };
  if (element.certainty === "uncertain") {
    return {
      allowed: false,
      reason:
        "Element identity is uncertain; visual annotation only, no action taken.",
    };
  }
  if (
    !intendedAction ||
    !["click", "double_click", "right_click", "type"].includes(intendedAction)
  ) {
    return {
      allowed: false,
      reason: "User's intended action is missing or not a valid interaction.",
    };
  }
  const recheck = revalidateTarget(element, currentScreen);
  if (!recheck.valid) return { allowed: false, reason: recheck.reason };
  return { allowed: true, target: recheck.target };
}

function interpretDesktop({
  question = "What is on my screen?",
  app = null,
  window = null,
  controls = [],
  ocrText = "",
  ocrLines = [],
} = {}) {
  const screen = understandScreen({ app, window, controls, ocrText });
  const ocr = classifyOcrLines(ocrLines);
  const fullText = [ocrText, ...ocr.confirmed.map((l) => l.text)]
    .filter(Boolean)
    .join("\n");

  const detectedElements = [
    ...screen.controls.map((c) => ({
      ...c,
      certainty: "confirmed",
      source: c.source || "accessibility",
    })),
    ...ocr.confirmed.map((l) => ({
      name: l.text,
      role: "text",
      ...l,
      source: "ocr",
    })),
  ];

  const uncertainGuesses = ocr.uncertain.map((l) => ({
    name: l.text,
    role: "text",
    ...l,
    source: "ocr",
  }));

  const q = String(question || "").toLowerCase();
  let explanation = screen.viewing;
  let annotations = [];
  let errorAnalysis = null;
  let chartAnalysis = null;
  let dialogAnalysis = null;

  if (
    /\b(?:error|wrong|crash|fail|exception)\b/.test(q) ||
    /\b(?:error|exception|failed)\b/i.test(fullText)
  ) {
    errorAnalysis = analyzeError(fullText);
    explanation = `Error detected (${errorAnalysis.category}): ${errorAnalysis.errorLine}. Likely cause: ${errorAnalysis.likelyCauses[0]}`;
  } else if (/\bchart|graph|plot\b/.test(q)) {
    chartAnalysis = interpretChart(fullText);
    explanation = chartAnalysis.summary;
  } else if (/\bdialog|popup|modal\b/.test(q)) {
    dialogAnalysis = explainDialog(screen, fullText);
    explanation = dialogAnalysis
      ? dialogAnalysis.meaning
      : "No active dialog detected on screen.";
  } else if (/\b(?:where is|find)\b/.test(q)) {
    const matches = locateElements(screen, q);
    if (matches.length) {
      annotations = buildAnnotations(matches);
      explanation = `Found “${matches[0].control.name}” (${matches[0].control.role}) at (${matches[0].x}, ${matches[0].y}).`;
    } else {
      explanation = "Could not confirm that element on the current screen.";
    }
  } else if (fullText) {
    explanation = `${screen.viewing} · Visible text: ${fullText.slice(0, 160)}`;
  }

  return {
    question,
    explanation,
    detectedElements,
    uncertainGuesses,
    annotations,
    errorAnalysis,
    chartAnalysis,
    dialogAnalysis,
    screen,
  };
}

module.exports = {
  classifyOcrLines,
  interpretChart,
  explainDialog,
  buildAnnotations,
  validateElementInteraction,
  interpretDesktop,
};
