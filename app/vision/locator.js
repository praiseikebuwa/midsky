const {
  understandScreen,
  compareFrames,
  revalidateTarget,
} = require("./engine");
const { classifyOcrLines, buildAnnotations } = require("./understanding");

function normalizeBoundingBox(
  box,
  {
    displayBounds = { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor = 1,
    coordinateSpace = "logical",
  } = {},
) {
  const scale = Math.max(0.5, Number(scaleFactor) || 1);
  const bx = Number(displayBounds?.x ?? 0);
  const by = Number(displayBounds?.y ?? 0);
  const bw = Math.max(1, Number(displayBounds?.width ?? 1920));
  const bh = Math.max(1, Number(displayBounds?.height ?? 1080));

  let x = Number(box?.x ?? 0);
  let y = Number(box?.y ?? 0);
  let w = Math.max(1, Number(box?.w ?? box?.width ?? 24));
  let h = Math.max(1, Number(box?.h ?? box?.height ?? 24));

  if (coordinateSpace === "physical") {
    x = x / scale;
    y = y / scale;
    w = w / scale;
    h = h / scale;
  } else if (coordinateSpace === "grid1000") {
    x = bx + (x * bw) / 1000;
    y = by + (y * bh) / 1000;
    w = (w * bw) / 1000;
    h = (h * bh) / 1000;
  }

  // Clamp within display bounds
  const clampedX = Math.max(bx, Math.min(bx + bw - 1, Math.round(x)));
  const clampedY = Math.max(by, Math.min(by + bh - 1, Math.round(y)));
  const clampedW = Math.max(1, Math.min(bx + bw - clampedX, Math.round(w)));
  const clampedH = Math.max(1, Math.min(by + bh - clampedY, Math.round(h)));

  return {
    box: { x: clampedX, y: clampedY, w: clampedW, h: clampedH },
    clickableRegion: { x: clampedX, y: clampedY, w: clampedW, h: clampedH },
    center: {
      x: Math.round(clampedX + clampedW / 2),
      y: Math.round(clampedY + clampedH / 2),
    },
  };
}

function boxesOverlap(a, b, tolerance = 12) {
  return (
    a.x <= b.x + b.w + tolerance &&
    a.x + a.w + tolerance >= b.x &&
    a.y <= b.y + b.h + tolerance &&
    a.y + a.h + tolerance >= b.y
  );
}

function fuseVisualTargets({
  controls = [],
  ocrLines = [],
  visionDetections = [],
  displayBounds = { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor = 1,
} = {}) {
  const fused = [];

  // 1. Accessibility controls (highest structural reliability)
  for (const c of controls) {
    const norm = normalizeBoundingBox(c, {
      displayBounds,
      scaleFactor,
      coordinateSpace: c.coordinateSpace || "logical",
    });
    fused.push({
      id: c.id || `${c.role || "control"}:${c.name || norm.center.x}`,
      name: String(c.name || "").trim(),
      role: String(c.role || "control").toLowerCase(),
      ...norm,
      sources: ["accessibility"],
      confidence: 0.92,
      certainty: "confirmed",
      state: c.state,
    });
  }

  // 2. OCR text detections
  const ocr = classifyOcrLines(ocrLines);
  for (const line of [...ocr.confirmed, ...ocr.uncertain]) {
    const norm = normalizeBoundingBox(line, {
      displayBounds,
      scaleFactor,
      coordinateSpace: line.coordinateSpace || "logical",
    });
    const existing = fused.find(
      (f) =>
        boxesOverlap(f.box, norm.box) &&
        (!f.name ||
          f.name.toLowerCase().includes(line.text.toLowerCase()) ||
          line.text.toLowerCase().includes(f.name.toLowerCase())),
    );
    if (existing) {
      if (!existing.sources.includes("ocr")) existing.sources.push("ocr");
      existing.confidence = Math.min(0.99, existing.confidence + 0.05);
      if (!existing.name) existing.name = line.text;
    } else {
      fused.push({
        id: `ocr:${line.text}:${norm.center.x},${norm.center.y}`,
        name: line.text,
        role: "text",
        ...norm,
        sources: ["ocr"],
        confidence: line.confidence,
        certainty: line.certainty,
      });
    }
  }

  // 3. Image recognition / vision detections (buttons, icons, inputs, menus)
  for (const v of visionDetections) {
    const norm = normalizeBoundingBox(v, {
      displayBounds,
      scaleFactor,
      coordinateSpace: v.coordinateSpace || "logical",
    });
    const conf = Number.isFinite(v.confidence) ? v.confidence : 0.8;
    const existing = fused.find((f) => boxesOverlap(f.box, norm.box));
    if (existing) {
      if (!existing.sources.includes("vision")) existing.sources.push("vision");
      existing.confidence = Math.min(0.99, existing.confidence + 0.04);
    } else {
      fused.push({
        id: v.id || `vision:${v.role || "element"}:${norm.center.x}`,
        name: String(v.name || v.label || "").trim(),
        role: String(v.role || "element").toLowerCase(),
        ...norm,
        sources: ["vision"],
        confidence: conf,
        certainty: conf >= 0.75 ? "confirmed" : "uncertain",
      });
    }
  }

  return fused;
}

class VisualTargetLocator {
  constructor({ captureScreen = null, onPreview = null } = {}) {
    this.captureScreen = captureScreen;
    this.onPreview = onPreview;
  }

  async locate({
    query = "",
    role = "",
    screenState = null,
    ocrLines = [],
    visionDetections = [],
    displayBounds = { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor = 1,
    preview = false,
  } = {}) {
    let state = screenState;
    if (!state && typeof this.captureScreen === "function") {
      state = await this.captureScreen();
    }
    if (!state) {
      return { found: false, reason: "No screen capture or state available." };
    }

    const understood = understandScreen(state);
    const effectiveBounds = state.displayBounds || displayBounds;
    const effectiveScale = state.scaleFactor || scaleFactor;

    const candidates = fuseVisualTargets({
      controls: understood.controls || [],
      ocrLines: ocrLines.length ? ocrLines : state.ocrLines || [],
      visionDetections: visionDetections.length
        ? visionDetections
        : state.visionDetections || [],
      displayBounds: effectiveBounds,
      scaleFactor: effectiveScale,
    });

    const tokens = String(query || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
    const roleFilter = String(role || "")
      .trim()
      .toLowerCase();

    const scored = candidates
      .filter((c) => !roleFilter || c.role === roleFilter)
      .map((c) => {
        const hay = `${c.name} ${c.role}`.toLowerCase();
        let score = c.confidence;
        if (tokens.length) {
          let hits = 0;
          for (const t of tokens) {
            if (hay.includes(t)) hits += 1;
          }
          if (hits === 0) return null;
          score += (hits / tokens.length) * 2;
        }
        if (c.sources.length > 1) score += 0.3;
        return { ...c, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    if (!scored.length) {
      return {
        found: false,
        reason: `Could not locate target "${query}" on screen.`,
        screen: understood,
      };
    }

    const top = scored[0];
    const annotations = preview
      ? buildAnnotations([
          {
            x: top.box.x,
            y: top.box.y,
            w: top.box.w,
            h: top.box.h,
            text: top.name || top.role,
          },
        ])
      : [];

    if (preview && annotations.length && typeof this.onPreview === "function") {
      this.onPreview(annotations, top);
    }

    return {
      found: true,
      target: top,
      matches: scored.slice(0, 5),
      annotations,
      window: understood.window,
      screen: understood,
    };
  }

  revalidate(expectedTarget, currentState, previousState = null) {
    const understood = understandScreen(currentState);
    if (previousState) {
      const diff = compareFrames(previousState, understood);
      if (diff.changed && diff.removedControls.length > 0) {
        const gone = diff.removedControls.some(
          (c) =>
            (expectedTarget.id && c.id === expectedTarget.id) ||
            c.name === expectedTarget.name,
        );
        if (gone) {
          return {
            valid: false,
            reason: "Target disappeared after screen changed.",
          };
        }
      }
    }
    return revalidateTarget(expectedTarget, understood);
  }
}

module.exports = {
  normalizeBoundingBox,
  fuseVisualTargets,
  VisualTargetLocator,
};
