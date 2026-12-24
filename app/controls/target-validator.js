const { understandScreen } = require("../vision/engine");

const DYNAMIC_VIEWPORT_APP_RE =
  /\b(?:blender|unity|unreal|godot|figma|photoshop|gimp|krita|premiere|davinci|maya|houdini)\b/i;

function isDynamicViewportApp(nameOrTitle) {
  return DYNAMIC_VIEWPORT_APP_RE.test(String(nameOrTitle || ""));
}

function sameAppWindow(expectedWin, currentWin) {
  if (!expectedWin || !currentWin) return true;
  if (expectedWin.id && currentWin.id) {
    return expectedWin.id === currentWin.id;
  }
  if (expectedWin.title && currentWin.title) {
    // Blender window titles change as files/scenes update (e.g. "Blender 5.3 - hero.blend*")
    if (
      isDynamicViewportApp(expectedWin.title) &&
      isDynamicViewportApp(currentWin.title)
    ) {
      return true;
    }
    return expectedWin.title === currentWin.title;
  }
  return true;
}

/**
 * Evaluates whether the interaction target is still valid and safe.
 * Separates application-focus tracking, visual-target tracking, and task state.
 * Dynamic viewport apps (e.g. Blender) and expected screen changes update
 * visual understanding and continue instead of falsely pausing.
 */
function evaluateTargetStability({
  expectedTarget = null,
  expectedWindow = null,
  currentScreenState = null,
  action = "click",
  risk = "MEDIUM",
  pixelChanged = false,
  expectedScreenChange = false,
  positionTolerancePx = 12,
  onDiagnostic = null,
} = {}) {
  const emitDiag = (result) => {
    onDiagnostic?.({
      at: Date.now(),
      action,
      risk,
      ...result,
    });
    return result;
  };

  if (!currentScreenState) {
    return emitDiag({
      valid: true,
      code: "no_screen_state",
      reason: "no_screen_state",
    });
  }

  const screen = understandScreen(currentScreenState);
  const dynamicApp =
    isDynamicViewportApp(screen.app) ||
    isDynamicViewportApp(screen.window?.title) ||
    isDynamicViewportApp(expectedWindow?.title);

  // 1. Check original application window identity
  if (expectedWindow && !sameAppWindow(expectedWindow, screen.window)) {
    const oldName =
      expectedWindow.title || expectedWindow.id || "original window";
    const newName =
      screen.window?.title || screen.window?.id || "another window";
    return emitDiag({
      valid: false,
      code: "window_changed",
      reason: `Active window changed from "${oldName}" to "${newName}".`,
    });
  }

  if (!expectedTarget) {
    return emitDiag({
      valid: true,
      code: "window_stable",
      reason: "window_stable",
    });
  }

  // 2. Locate the intended control in the current screen state
  const controls = screen.controls || [];
  const match = controls.find((c) => {
    if (expectedTarget.id && c.id) return c.id === expectedTarget.id;
    return (
      String(c.name || "").trim() ===
        String(expectedTarget.name || "").trim() &&
      String(c.role || "").toLowerCase() ===
        String(expectedTarget.role || "").toLowerCase()
    );
  });

  if (!match) {
    // In dynamic-viewport apps (like Blender) or during expected screen changes,
    // viewport objects/menus update continuously. Continue safely for non-HIGH risk.
    if ((dynamicApp || expectedScreenChange) && risk !== "HIGH") {
      return emitDiag({
        valid: true,
        code: "expected_viewport_update",
        reason: "Viewport or UI updated as expected; continuing.",
        updatedScreen: screen,
      });
    }
    const label = expectedTarget.name || expectedTarget.id || "target";
    return emitDiag({
      valid: false,
      code: "target_missing",
      reason: `Target "${label}" is no longer visible on screen.`,
    });
  }

  // 3. Check if the target became disabled or unsafe
  if (match.disabled === true || match.enabled === false) {
    const label = match.name || expectedTarget.name || "target";
    return emitDiag({
      valid: false,
      code: "target_disabled",
      reason: `Target "${label}" is disabled and cannot be clicked.`,
    });
  }

  // 4. Check identity / state changes
  if (expectedTarget.name && match.name && expectedTarget.name !== match.name) {
    return emitDiag({
      valid: false,
      code: "identity_changed",
      reason: `Target identity changed from "${expectedTarget.name}" to "${match.name}".`,
    });
  }

  // 5. Check significant displacement (> tolerance)
  if (
    Number.isFinite(expectedTarget.x) &&
    Number.isFinite(expectedTarget.y) &&
    Number.isFinite(match.x) &&
    Number.isFinite(match.y)
  ) {
    const dx = Math.abs(match.x - expectedTarget.x);
    const dy = Math.abs(match.y - expectedTarget.y);
    if (dx > positionTolerancePx || dy > positionTolerancePx) {
      if ((dynamicApp || expectedScreenChange) && risk !== "HIGH") {
        return emitDiag({
          valid: true,
          target: match,
          code: "viewport_target_updated",
          reason: `Updated target coordinates (${dx}px, ${dy}px) in dynamic viewport.`,
        });
      }
      const label = match.name || expectedTarget.name || "target";
      return emitDiag({
        valid: false,
        code: "target_moved",
        reason: `Target "${label}" moved significantly (${dx}px, ${dy}px).`,
      });
    }
  }

  // 6. For HIGH-risk actions, unexpected pixel/state changes still pause
  if (
    (risk === "HIGH" || action === "drag") &&
    pixelChanged === true &&
    !expectedScreenChange
  ) {
    return emitDiag({
      valid: false,
      code: "sensitive_screen_changed",
      reason: `Screen changed unexpectedly before sensitive "${action}" action.`,
    });
  }

  return emitDiag({
    valid: true,
    target: match,
    code: "target_stable",
    reason: "target_stable",
  });
}

class TargetTracker {
  constructor({ maxDiagnostics = 100 } = {}) {
    this.window = null;
    this.target = null;
    this.diagnostics = [];
    this.maxDiagnostics = maxDiagnostics;
  }

  lock({ window = null, target = null } = {}) {
    this.window = window ? { ...window } : null;
    this.target = target ? { ...target } : null;
  }

  clear() {
    this.window = null;
    this.target = null;
  }

  validate(currentScreenState, opts = {}) {
    return evaluateTargetStability({
      expectedWindow: this.window,
      expectedTarget: this.target,
      currentScreenState,
      onDiagnostic: (entry) => {
        this.diagnostics.push(entry);
        if (this.diagnostics.length > this.maxDiagnostics) {
          this.diagnostics.shift();
        }
      },
      ...opts,
    });
  }
}

module.exports = {
  isDynamicViewportApp,
  sameAppWindow,
  evaluateTargetStability,
  TargetTracker,
};
