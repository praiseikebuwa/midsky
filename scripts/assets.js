const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const logoPath = path.join(root, "assets", "midsky-logo.png");

for (const target of [
  "assets/icon.png",
  "assets/tray.png",
  "mobile/midsky_companion/assets/midsky-logo.png",
]) {
  const dst = path.join(root, target);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(logoPath, dst);
}
