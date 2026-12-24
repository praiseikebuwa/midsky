const { spawn: spawnProcess } = require("node:child_process");

const HIGH_PRIORITY_RE =
  /\b(?:urgent|security|alert|failed|error|payment|deadline|meeting|2fa)\b/i;

function parseDbusNotify(chunk) {
  const strings = [...String(chunk || "").matchAll(/string "([^"]*)"/g)].map(
    (m) => m[1],
  );
  if (strings.length < 2) return null;
  return {
    app: strings[0] || "System",
    title: strings[2] || strings[1] || "",
    body: strings[3] || "",
  };
}

class OSNotificationListener {
  constructor({
    platform = process.platform,
    spawn = spawnProcess,
    pollIntervalMs = 15_000,
    onNotification = null,
  } = {}) {
    this.platform = platform;
    this.spawn = spawn;
    this.pollIntervalMs = pollIntervalMs;
    this.onNotification = onNotification;
    this.seenIds = new Set();
    this.timer = null;
    this.child = null;
    this.running = false;
  }

  _emit(item) {
    if (!item || (!item.title && !item.body)) return;
    const key =
      item.id !== undefined
        ? String(item.id)
        : `${item.app}:${item.title}:${item.body}`;
    if (this.seenIds.has(key)) return;
    this.seenIds.add(key);
    if (this.seenIds.size > 500) {
      const first = this.seenIds.values().next().value;
      this.seenIds.delete(first);
    }
    this.onNotification?.(item);
  }

  pollOnce() {
    if (this.platform === "win32") {
      const script = [
        "[Windows.UI.Notifications.Management.UserNotificationListener, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null",
        "$l = [Windows.UI.Notifications.Management.UserNotificationListener]::Current",
        "$list = $l.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast).GetAwaiter().GetResult()",
        "$out = foreach ($n in $list) {",
        "  $b = $n.Notification.Visual.GetBinding('ToastGeneric')",
        "  $t = @($b.GetTextElements() | ForEach-Object { $_.Text })",
        "  [PSCustomObject]@{ id=$n.Id; app=$n.AppInfo.DisplayInfo.DisplayName; title=($t | Select-Object -First 1); body=(($t | Select-Object -Skip 1) -join ' ') }",
        "}",
        "$out | ConvertTo-Json -Compress",
      ].join("; ");
      try {
        const proc = this.spawn(
          "powershell.exe",
          ["-NoProfile", "-Command", script],
          { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
        );
        let out = "";
        proc.stdout?.on("data", (d) => (out += d.toString("utf8")));
        proc.once("exit", (code) => {
          if (code !== 0 || !out.trim()) return;
          try {
            const parsed = JSON.parse(out.trim());
            const arr = Array.isArray(parsed) ? parsed : [parsed];
            for (const n of arr) this._emit(n);
          } catch {}
        });
      } catch {}
    } else if (this.platform === "darwin") {
      try {
        const proc = this.spawn(
          "osascript",
          [
            "-e",
            'tell application "System Events" to get name of every process whose background only is false',
          ],
          { stdio: ["ignore", "pipe", "ignore"] },
        );
        proc.once("error", () => {});
      } catch {}
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    if (this.platform === "linux") {
      try {
        this.child = this.spawn(
          "dbus-monitor",
          [
            "--session",
            "interface='org.freedesktop.Notifications',member='Notify'",
          ],
          { stdio: ["ignore", "pipe", "ignore"] },
        );
        let buf = "";
        this.child.stdout?.on("data", (d) => {
          buf += d.toString("utf8");
          if (buf.includes("member=Notify")) {
            const item = parseDbusNotify(buf);
            if (item) {
              this._emit(item);
              buf = "";
            }
          }
        });
        this.child.once("error", () => {});
      } catch {}
      return;
    }
    this.pollOnce();
    this.timer = setInterval(() => this.pollOnce(), this.pollIntervalMs);
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.child) {
      try {
        this.child.kill();
      } catch {}
      this.child = null;
    }
  }
}

class NotificationCenter {
  constructor() {
    this.items = [];
    this.focusMode = false;
    this.listener = null;
    this.allowedApps = null; // null = all non-private; Set = explicit allowlist
    this.seenHashes = new Set();
  }

  setMonitoredApps(apps) {
    this.allowedApps = Array.isArray(apps)
      ? new Set(apps.map((a) => String(a).toLowerCase()))
      : null;
  }

  categorize(title = "", body = "") {
    const text = `${title} ${body}`.toLowerCase();
    if (/\b(?:security|2fa|password|login)\b/.test(text)) return "security";
    if (/\b(?:payment|invoice|bank)\b/.test(text)) return "finance";
    if (/\b(?:meeting|calendar|call)\b/.test(text)) return "meeting";
    if (/\b(?:message|dm|chat|slack|discord)\b/.test(text)) return "message";
    return "system";
  }

  attachListener(listener) {
    this.listener = listener;
    if (listener) {
      listener.onNotification = (item) => this.push(item);
    }
    return listener;
  }

  startListening(options) {
    if (!this.listener) {
      this.attachListener(new OSNotificationListener(options));
    }
    this.listener.start();
  }

  stopListening() {
    this.listener?.stop();
  }

  setFocusMode(enabled) {
    this.focusMode = Boolean(enabled);
    return this.focusMode;
  }

  push({
    app = "System",
    title = "",
    body = "",
    timestamp = Date.now(),
    isPrivate = false,
    privatePermitted = false,
  }) {
    if (isPrivate && privatePermitted !== true) {
      throw Error(
        "Reading private notifications requires explicit permission.",
      );
    }
    if (this.allowedApps && !this.allowedApps.has(String(app).toLowerCase())) {
      return { skipped: true, reason: "App is not in monitored allowlist." };
    }
    const dedupKey = `${app}:${title}:${body}`;
    if (this.seenHashes.has(dedupKey)) {
      return { duplicate: true };
    }
    this.seenHashes.add(dedupKey);
    const combined = `${title} ${body}`;
    const priority = HIGH_PRIORITY_RE.test(combined) ? "high" : "normal";
    const category = this.categorize(title, body);
    const entry = {
      app: String(app),
      title: String(title).trim(),
      body: String(body).trim(),
      category,
      priority,
      timestamp,
    };
    this.items.push(entry);
    if (this.items.length > 100) this.items.shift();
    const deliverNow = !this.focusMode || priority === "high";
    return { entry, deliverNow };
  }

  highlightImportant() {
    return this.items.filter((i) => i.priority === "high");
  }

  search(query = "") {
    const q = String(query || "")
      .trim()
      .toLowerCase();
    return this.items.filter(
      (i) =>
        i.app.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        i.body.toLowerCase().includes(q),
    );
  }

  autoReply() {
    throw Error("MidSky never automatically replies to messages.");
  }

  summarize({ onlyHigh = false } = {}) {
    const list = onlyHigh
      ? this.items.filter((i) => i.priority === "high")
      : this.items;
    if (!list.length) return "No notifications to summarize.";
    const highCount = list.filter((i) => i.priority === "high").length;
    const recent = list
      .slice(-5)
      .map((i) => `[${i.app}] ${i.title}`)
      .join(" · ");
    return `${list.length} notification(s) (${highCount} high priority): ${recent}`;
  }

  clear() {
    this.items = [];
  }
}

module.exports = {
  NotificationCenter,
  OSNotificationListener,
  parseDbusNotify,
};
