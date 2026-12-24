const fs = require("node:fs");
const path = require("node:path");

function findBundledLinuxWhisper({ resourcesPath = "", repoRoot = "" } = {}) {
  const candidates = [
    resourcesPath && path.join(resourcesPath, "whisper", "whisper-server"),
    repoRoot &&
      path.join(
        repoRoot,
        "vendor",
        "whisper",
        `linux-${process.arch}`,
        "whisper-server",
      ),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function mapWaylandControlNumbers(controls = [], bounds = { x: 0, y: 0 }) {
  return controls
    .filter((c) => c && c.name && Number.isFinite(c.x) && Number.isFinite(c.y))
    .map((c, index) => ({
      number: index + 1,
      name: c.name,
      role: c.role || "control",
      x: c.x - bounds.x,
      y: c.y - bounds.y,
    }));
}

module.exports = { findBundledLinuxWhisper, mapWaylandControlNumbers };
