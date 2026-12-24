function categorizeControls(controls = []) {
  const buttons = [];
  const inputs = [];
  const menus = [];
  const dialogs = [];
  const tabs = [];
  const icons = [];
  const visualStates = [];

  for (const c of controls) {
    const role = String(c.role || "").toLowerCase();
    const name = String(c.name || "").trim();
    if (role === "button") buttons.push(c);
    else if (
      ["textfield", "textbox", "input", "searchbox", "textarea"].includes(role)
    )
      inputs.push(c);
    else if (["menu", "menubar", "menuitem"].includes(role)) menus.push(c);
    else if (["dialog", "alertdialog"].includes(role)) dialogs.push(c);
    else if (["tab", "tablist"].includes(role)) tabs.push(c);

    if (
      /^(?:⚙|🔍|✕|☰|\+)$/.test(name) ||
      (role === "button" &&
        /^(?:close|settings|search|menu|back|forward|more)$/i.test(name))
    ) {
      icons.push(c);
    }
    if (c.state !== undefined || c.target?.control?.state !== undefined) {
      visualStates.push({
        name,
        role,
        state: c.state ?? c.target?.control?.state,
      });
    }
  }

  return { buttons, inputs, menus, dialogs, tabs, icons, visualStates };
}

function understandScreen({
  app = null,
  window = null,
  controls = [],
  ocrText = "",
} = {}) {
  const groups = categorizeControls(controls);
  const appName = app?.name || app?.id || "Unknown app";
  const windowTitle =
    window?.title || window?.name || window?.id || "Unknown window";

  const viewing = `${appName} — ${windowTitle} (${groups.buttons.length} buttons, ${groups.inputs.length} inputs, ${groups.menus.length} menu items, ${groups.dialogs.length} dialogs)`;

  return {
    app: appName,
    window: {
      id: window?.id ?? null,
      title: windowTitle,
      bounds: window?.bounds ?? null,
    },
    controls,
    ...groups,
    ocrText: String(ocrText || "").trim(),
    viewing,
    source: controls.length ? "accessibility+vision" : "vision",
  };
}

function locateElements(screenState, request) {
  const tokens = String(request || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  if (!tokens.length) return [];

  const matches = [];
  for (const c of screenState.controls || []) {
    const label = `${c.name || ""} ${c.role || ""}`.toLowerCase();
    let score = 0;
    for (const t of tokens) {
      if (label.includes(t)) score += 1;
    }
    if (score > 0) {
      matches.push({
        control: c,
        x: c.x,
        y: c.y,
        w: c.w ?? c.width ?? 0,
        h: c.h ?? c.height ?? 0,
        relevance: score,
        source: c.source || "accessibility",
      });
    }
  }
  matches.sort((a, b) => b.relevance - a.relevance);
  return matches;
}

function analyzeRegion(screenState, region) {
  const { x = 0, y = 0, w = 1000, h = 1000 } = region || {};
  const controls = (screenState.controls || []).filter(
    (c) => c.x >= x && c.x <= x + w && c.y >= y && c.y <= y + h,
  );
  return {
    region: { x, y, w, h },
    controlCount: controls.length,
    controls,
  };
}

function compareFrames(before, after) {
  const beforeMap = new Map(
    (before.controls || []).map((c) => [c.id || `${c.role}:${c.name}`, c]),
  );
  const afterMap = new Map(
    (after.controls || []).map((c) => [c.id || `${c.role}:${c.name}`, c]),
  );

  const addedControls = [];
  const removedControls = [];
  const stateChanges = [];

  for (const [key, c] of afterMap) {
    if (!beforeMap.has(key)) addedControls.push(c);
    else {
      const prev = beforeMap.get(key);
      const prevState = prev.state ?? prev.target?.control?.state;
      const nextState = c.state ?? c.target?.control?.state;
      if (prevState !== nextState) {
        stateChanges.push({ name: c.name, from: prevState, to: nextState });
      }
    }
  }
  for (const [key, c] of beforeMap) {
    if (!afterMap.has(key)) removedControls.push(c);
  }

  let pixelDeltaRatio = 0;
  if (Buffer.isBuffer(before.pixels) && Buffer.isBuffer(after.pixels)) {
    const len = Math.min(before.pixels.length, after.pixels.length);
    let diff = 0;
    for (let i = 0; i < len; i++) {
      if (before.pixels[i] !== after.pixels[i]) diff++;
    }
    pixelDeltaRatio = len > 0 ? diff / len : 0;
  }

  const changed =
    before.window?.id !== after.window?.id ||
    JSON.stringify(before.window?.bounds) !==
      JSON.stringify(after.window?.bounds) ||
    addedControls.length > 0 ||
    removedControls.length > 0 ||
    stateChanges.length > 0 ||
    pixelDeltaRatio > 0.01;

  return {
    changed,
    pixelDeltaRatio,
    addedControls,
    removedControls,
    stateChanges,
  };
}

// Never assume coordinates remain valid after a window moves, resizes, or
// changes state. Revalidate the target before every consequential action.
function revalidateTarget(expected, currentScreen) {
  if (!expected || !currentScreen)
    return { valid: false, reason: "Missing target or screen state." };

  if (
    expected.windowId &&
    currentScreen.window?.id &&
    expected.windowId !== currentScreen.window.id
  ) {
    return { valid: false, reason: "Active window changed." };
  }

  if (expected.windowBounds && currentScreen.window?.bounds) {
    const a = expected.windowBounds;
    const b = currentScreen.window.bounds;
    if (
      a.x !== b.x ||
      a.y !== b.y ||
      a.width !== b.width ||
      a.height !== b.height
    ) {
      return {
        valid: false,
        reason: "Window moved or resized since target was located.",
      };
    }
  }

  const match = (currentScreen.controls || []).find(
    (c) =>
      (expected.id && c.id === expected.id) ||
      (c.name === expected.name && c.role === expected.role),
  );
  if (!match) {
    return { valid: false, reason: "Target control is no longer visible." };
  }
  if (
    Math.abs((match.x ?? 0) - (expected.x ?? 0)) > 5 ||
    Math.abs((match.y ?? 0) - (expected.y ?? 0)) > 5
  ) {
    return { valid: false, reason: "Target control moved." };
  }
  const currentState = match.state ?? match.target?.control?.state;
  if (expected.state !== undefined && currentState !== expected.state) {
    return { valid: false, reason: "Target control state changed." };
  }

  return { valid: true, target: match };
}

async function analyzeWithLocalVision({ client, prompt, frame }) {
  if (!client || typeof client.ask !== "function")
    throw Error("Local vision model client is not configured.");
  return client.ask(prompt, frame);
}

module.exports = {
  categorizeControls,
  understandScreen,
  locateElements,
  analyzeRegion,
  compareFrames,
  revalidateTarget,
  analyzeWithLocalVision,
};
