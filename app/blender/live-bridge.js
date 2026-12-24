const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

function isLiveBlenderBridgeAvailable(port = 9444, timeoutMs = 600) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

function sendToLiveBlender(script, { port = 9444, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({ script });
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: "/exec",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data || "{}");
            if (parsed.ok) resolve(parsed);
            else reject(Error(parsed.error || "Blender live execution failed"));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(Error("Blender live bridge timed out"));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function ensureBlenderStartupBridge(versionString = "5.3") {
  const match = String(versionString).match(/(\d+\.\d+)/);
  const ver = match ? match[1] : "5.3";
  const src = path.join(__dirname, "addon", "midsky_bridge.py");
  if (!fs.existsSync(src)) return null;

  let startupDir = null;
  if (process.platform === "win32" && process.env.APPDATA) {
    startupDir = path.join(
      process.env.APPDATA,
      "Blender Foundation",
      "Blender",
      ver,
      "scripts",
      "startup",
    );
  } else if (process.platform === "darwin" && process.env.HOME) {
    startupDir = path.join(
      process.env.HOME,
      "Library",
      "Application Support",
      "Blender",
      ver,
      "scripts",
      "startup",
    );
  }
  if (!startupDir) return null;
  try {
    fs.mkdirSync(startupDir, { recursive: true });
    const dst = path.join(startupDir, "midsky_bridge.py");
    fs.copyFileSync(src, dst);
    return dst;
  } catch {
    return null;
  }
}

module.exports = {
  isLiveBlenderBridgeAvailable,
  sendToLiveBlender,
  ensureBlenderStartupBridge,
};
