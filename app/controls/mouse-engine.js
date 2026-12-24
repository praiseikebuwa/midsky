const { setTimeout: wait } = require("node:timers/promises");
const {
  understandScreen,
  locateElements,
  revalidateTarget,
} = require("../vision/engine");
const { classifyOcrLines } = require("../vision/understanding");
const { VisualTargetLocator } = require("../vision/locator");
const { evaluateTargetStability } = require("./target-validator");

const MOUSE_ACTIONS = Object.freeze([
  "move",
  "click",
  "double_click",
  "right_click",
  "drag",
  "scroll",
]);
const CURSOR_SPEED_MAP = Object.freeze({
  slow: 0.6,
  normal: 1.0,
  fast: 1.8,
});

function easeProgress(t, acceleration = "ease_out") {
  const clamped = Math.max(0, Math.min(1, t));
  if (acceleration === "linear") return clamped;
  if (acceleration === "ease_in_out") {
    return clamped < 0.5
      ? 2 * clamped * clamped
      : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
  }
  // ease_out (default): fast start, smooth settle
  return 1 - Math.pow(1 - clamped, 3);
}

function interpolateCursorPath(
  from,
  to,
  { speed = 1.0, acceleration = "ease_out", minSteps = 4, maxSteps = 24 } = {},
) {
  const safeSpeed = Math.max(0.25, Math.min(4.0, Number(speed) || 1.0));
  const dist = Math.hypot(
    (to.x ?? 0) - (from.x ?? 0),
    (to.y ?? 0) - (from.y ?? 0),
  );
  if (dist < 2) return [{ x: Math.round(to.x), y: Math.round(to.y) }];
  const rawSteps = Math.round(dist / (28 * safeSpeed));
  const steps = Math.max(minSteps, Math.min(maxSteps, rawSteps));
  const points = [];
  for (let i = 1; i <= steps; i++) {
    const p = easeProgress(i / steps, acceleration);
    points.push({
      x: Math.round(from.x + (to.x - from.x) * p),
      y: Math.round(from.y + (to.y - from.y) * p),
    });
  }
  return points;
}

function computeClickableRegion(match) {
  const x = Number(match?.x ?? 0);
  const y = Number(match?.y ?? 0);
  const w = Math.max(1, Number(match?.w ?? match?.width ?? 24));
  const h = Math.max(1, Number(match?.h ?? match?.height ?? 24));
  return {
    region: { x, y, w, h },
    center: { x: Math.round(x + w / 2), y: Math.round(y + h / 2) },
  };
}

class MouseInteractionEngine {
  #uncertainAttempts = new Set();

  constructor({
    driver,
    cursor = () => ({ x: 0, y: 0 }),
    getScreenState = null,
    captureScreen = null,
    onPreview = null,
    visionLocator = null,
    verifyOutcome = null,
    authorizationService = null,
    delay = wait,
  } = {}) {
    if (!driver) throw Error("MouseInteractionEngine requires a driver.");
    this.driver = driver;
    this.cursor = cursor;
    this.getScreenState = getScreenState;
    this.captureScreen = captureScreen;
    this.visionLocator =
      visionLocator || new VisualTargetLocator({ captureScreen, onPreview });
    this.verifyOutcome = verifyOutcome;
    this.authorizationService = authorizationService;
    this.delay = delay;
    this.defaults = {
      speed: 1.0,
      acceleration: "ease_out",
      preview: true,
    };
  }

  setDefaults({ speed, acceleration, preview } = {}) {
    if (typeof speed === "string" && Object.hasOwn(CURSOR_SPEED_MAP, speed)) {
      this.defaults.speed = CURSOR_SPEED_MAP[speed];
    } else if (Number.isFinite(speed)) {
      this.defaults.speed = Math.max(0.25, Math.min(4.0, speed));
    }
    if (["ease_out", "ease_in_out", "linear"].includes(acceleration)) {
      this.defaults.acceleration = acceleration;
    }
    if (typeof preview === "boolean") {
      this.defaults.preview = preview;
    }
    return { ...this.defaults };
  }

  async locateTargetAsync({ query, role = "", preview = false } = {}) {
    const state = this.getScreenState ? this.getScreenState() : null;
    return this.visionLocator.locate({
      query,
      role,
      screenState: state,
      preview,
    });
  }

  locateTarget({ query, screenState = null, ocrLines = [] } = {}) {
    const state =
      screenState || (this.getScreenState ? this.getScreenState() : null);
    if (!state) return { found: false, reason: "No screen state available." };

    const understood = understandScreen(state);
    const matches = locateElements(understood, query);
    if (matches.length > 0) {
      const top = matches[0];
      const { region, center } = computeClickableRegion(top);
      return {
        found: true,
        certainty: "confirmed",
        source: top.source || "accessibility",
        element: top.control,
        region,
        center,
      };
    }

    const ocr = classifyOcrLines(ocrLines);
    const qLower = String(query || "")
      .trim()
      .toLowerCase();
    const ocrMatch = ocr.confirmed.find((l) =>
      l.text.toLowerCase().includes(qLower),
    );
    if (ocrMatch) {
      const { region, center } = computeClickableRegion(ocrMatch);
      return {
        found: true,
        certainty: "confirmed",
        source: "ocr",
        element: { name: ocrMatch.text, role: "text" },
        region,
        center,
      };
    }

    return {
      found: false,
      reason: `Could not confidently locate "${query}" on screen.`,
    };
  }

  async smoothMove(
    to,
    { speed = 1.0, acceleration = "ease_out", signal = null } = {},
  ) {
    signal?.throwIfAborted?.();
    const from = this.cursor();
    const path = interpolateCursorPath(from, to, { speed, acceleration });
    const stepDelayMs = Math.max(4, Math.round(12 / Math.max(0.25, speed)));
    for (const pt of path) {
      signal?.throwIfAborted?.();
      if (this.driver.pressing?.()) {
        throw Error("Paused · You took control");
      }
      await this.driver.move(pt);
      await this.delay(stepDelayMs);
    }
    return path[path.length - 1] || to;
  }

  _attemptKey({ action, x, y, targetId = "" }) {
    return `${action}:${targetId || `${Math.round(x / 5) * 5},${Math.round(y / 5) * 5}`}`;
  }

  clearUncertainHistory() {
    this.#uncertainAttempts.clear();
  }

  async execute({
    action,
    x,
    y,
    toX,
    toY,
    dx = 0,
    dy = 0,
    query = "",
    speed = this.defaults.speed,
    acceleration = this.defaults.acceleration,
    target = null,
    preview = this.defaults.preview,
    approval = null,
    session = null,
    signal = null,
  }) {
    if (!MOUSE_ACTIONS.includes(action)) {
      throw Error(`Unsupported mouse action: ${action}`);
    }
    const activeSignal = signal || session?.signal || null;
    activeSignal?.throwIfAborted?.();

    // 1. Permission & approval check
    if (this.authorizationService) {
      this.authorizationService.authorize({
        permissionId: "mouse_input",
        tool: "desktop.mouse",
        action,
        params: { action, x, y, toX, toY, dx, dy, query },
        declaredRisk: action === "drag" ? "HIGH" : "MEDIUM",
        approval,
        session,
      });
    }

    // 2. Vision / accessibility target resolution if query is given
    let resolvedTarget = target;
    let tx = x;
    let ty = y;
    let previewAnnotations = [];
    if (query && (!Number.isFinite(tx) || !Number.isFinite(ty))) {
      const located = this.getScreenState
        ? this.locateTarget({ query })
        : await this.locateTargetAsync({ query, preview });
      if (!located.found) {
        throw Error(located.reason);
      }
      if (located.target) {
        // Result from VisualTargetLocator
        if (located.target.certainty === "uncertain") {
          throw Error(
            `Uncertain visual match for "${query}"; refusing automatic click.`,
          );
        }
        tx = located.target.center.x;
        ty = located.target.center.y;
        previewAnnotations = located.annotations || [];
        resolvedTarget = {
          id: located.target.id,
          name: located.target.name,
          role: located.target.role,
          ...located.target.box,
          windowId: located.window?.id ?? null,
          windowBounds: located.window?.bounds ?? null,
        };
      } else {
        tx = located.center.x;
        ty = located.center.y;
        resolvedTarget = {
          ...located.element,
          ...located.region,
          control: located.element,
        };
      }
    }

    // 3. Never automatically repeat an uncertain click/action
    const attemptKey = this._attemptKey({
      action,
      x: tx ?? 0,
      y: ty ?? 0,
      targetId: resolvedTarget?.control?.id || "",
    });
    if (action !== "move" && this.#uncertainAttempts.has(attemptKey)) {
      throw Error(
        "Uncertain previous action cannot be automatically repeated. Inspect the screen first.",
      );
    }

    // 4. Recheck screen before executing important actions using intelligent stability validation
    if (resolvedTarget && this.getScreenState && action !== "move") {
      const currentRaw = this.getScreenState();
      const stability = evaluateTargetStability({
        expectedTarget: resolvedTarget,
        expectedWindow:
          resolvedTarget.windowId || resolvedTarget.windowBounds
            ? {
                id: resolvedTarget.windowId,
                bounds: resolvedTarget.windowBounds,
              }
            : null,
        currentScreenState: currentRaw,
        action,
        risk: action === "drag" ? "HIGH" : "MEDIUM",
      });
      if (!stability.valid) {
        throw Error(`Paused · ${stability.reason}`);
      }
      // Update coordinates if the target shifted slightly within tolerance
      if (
        stability.target &&
        Number.isFinite(stability.target.x) &&
        Number.isFinite(stability.target.y)
      ) {
        const w =
          stability.target.w ??
          stability.target.width ??
          resolvedTarget.w ??
          24;
        const h =
          stability.target.h ??
          stability.target.height ??
          resolvedTarget.h ??
          24;
        tx = Math.round(stability.target.x + w / 2);
        ty = Math.round(stability.target.y + h / 2);
      }
    }
    activeSignal?.throwIfAborted?.();

    // 5. Execute smooth cursor movement + action
    if (Number.isFinite(tx) && Number.isFinite(ty)) {
      await this.smoothMove(
        { x: tx, y: ty },
        { speed, acceleration, signal: activeSignal },
      );
    }

    if (action === "click") {
      await this.driver.click({ x: tx, y: ty });
    } else if (action === "double_click") {
      await this.driver.doubleClick({ x: tx, y: ty });
    } else if (action === "right_click") {
      await this.driver.rightClick({ x: tx, y: ty });
    } else if (action === "drag") {
      if (!Number.isFinite(toX) || !Number.isFinite(toY)) {
        throw Error("Drag requires numeric toX and toY coordinates.");
      }
      await this.driver.drag({ x: tx, y: ty }, { x: toX, y: toY });
    } else if (action === "scroll") {
      await this.driver.scroll({ x: tx ?? 0, y: ty ?? 0, dx, dy });
    }

    // 6. Verify whether the mouse action succeeded
    let verified = true;
    let verificationReason = "completed";
    if (this.verifyOutcome && action !== "move") {
      const outcome = await this.verifyOutcome({
        action,
        x: tx,
        y: ty,
        toX,
        toY,
        dx,
        dy,
      });
      verified = outcome === true || outcome?.ok === true;
      verificationReason =
        outcome?.reason || (verified ? "verified" : "no_visible_change");
      if (!verified) {
        this.#uncertainAttempts.add(attemptKey);
        return {
          ok: false,
          verified: false,
          action,
          x: tx,
          y: ty,
          reason: verificationReason,
        };
      }
    }

    this.#uncertainAttempts.delete(attemptKey);
    return {
      ok: true,
      verified,
      action,
      x: tx,
      y: ty,
      reason: verificationReason,
      previewAnnotations,
    };
  }
}

module.exports = {
  MOUSE_ACTIONS,
  easeProgress,
  interpolateCursorPath,
  computeClickableRegion,
  MouseInteractionEngine,
};
