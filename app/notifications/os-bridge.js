const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

async function readOsNotifications({
  platform = process.platform,
  exec = execFileAsync,
} = {}) {
  if (platform === "win32") {
    try {
      const { stdout } = await exec(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          "Get-Command Get-AppNotification -ErrorAction SilentlyContinue | Out-Null; if ($?) { Get-AppNotification | Select-Object -First 10 AppId,Content | ConvertTo-Json }",
        ],
        { timeout: 5000, windowsHide: true },
      );
      if (!stdout.trim()) return [];
      const parsed = JSON.parse(stdout);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.map((n) => ({
        app: n.AppId || "Windows",
        title: String(n.Content || "").slice(0, 120),
        body: "",
      }));
    } catch {
      return [];
    }
  }
  if (platform === "linux") {
    try {
      const { stdout } = await exec(
        "gdbus",
        [
          "call",
          "--session",
          "--dest",
          "org.freedesktop.Notifications",
          "--object-path",
          "/org/freedesktop/Notifications",
          "--method",
          "org.freedesktop.Notifications.GetServerInformation",
        ],
        { timeout: 3000 },
      );
      return stdout ? [{ app: "Linux", title: stdout.trim(), body: "" }] : [];
    } catch {
      return [];
    }
  }
  return [];
}

module.exports = { readOsNotifications };
