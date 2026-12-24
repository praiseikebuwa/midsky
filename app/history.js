const { withoutCommandPrefix } = require("./commands");

function summarize(step) {
  const { action } = step;
  if (action === "open") return `open ${step.text}`;
  if (action === "type") return `type (${step.text.length} chars)`;
  if (action === "press") return `press ${step.text}`;
  if (action === "scroll") {
    if (step.dx)
      return `scroll ${step.dx > 0 ? "right" : "left"} ${Math.abs(step.dx)}`;
    return `scroll ${step.dy > 0 ? "down" : "up"} ${Math.abs(step.dy ?? 0)}`;
  }
  if (action === "drag")
    return `drag (${step.x}, ${step.y}) to (${step.toX}, ${step.toY})`;
  if (action === "label" || action === "box" || action === "line")
    return `${action}${step.text ? ` “${step.text.slice(0, 24)}”` : ""}`;
  return action.replaceAll("_", " ");
}

// Ephemeral in-memory session history. Never persisted to disk and never
// stores raw typed text.
function createHistory(limit = 50) {
  const entries = [];
  return {
    record(step) {
      if (!step || typeof step.action !== "string") return;
      entries.push({
        action: step.action,
        summary: summarize(step),
        at: Date.now(),
      });
      if (entries.length > limit) entries.shift();
    },
    list(count = 10) {
      return entries.slice(-count);
    },
    format(count = 8) {
      const recent = entries.slice(-count);
      if (!recent.length) return "No actions in this session yet.";
      return recent.map((e, i) => `${i + 1}. ${e.summary}`).join(" · ");
    },
    clear() {
      entries.length = 0;
    },
  };
}

function historyCommand(input) {
  const text = withoutCommandPrefix(input.trim())
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (
    /^(?:show\s+history|session\s+history|what\s+did\s+you\s+do)$/i.test(text)
  )
    return "show";
  if (/^clear\s+history$/i.test(text)) return "clear";
  return null;
}

module.exports = { createHistory, historyCommand, summarize };
