const { sanitizeOutput, validateUntrustedInput } = require("../security");

class IpcSecurityGuard {
  #rates = new Map();

  constructor({ eventBus = null, defaultMaxBytes = 256 * 1024 } = {}) {
    this.eventBus = eventBus;
    this.defaultMaxBytes = defaultMaxBytes;
  }

  authorizeSender(event, allowFn) {
    if (!event || !event.sender || event.sender.isDestroyed?.()) {
      throw Error("Unauthorized IPC sender.");
    }
    if (typeof allowFn === "function" && !allowFn(event)) {
      this.eventBus?.emit("ipc.rejected", {
        reason: "sender_not_allowed",
        senderId: event.sender.id,
      });
      throw Error("Unauthorized IPC window.");
    }
    return true;
  }

  validatePayload(args, { maxBytes = this.defaultMaxBytes } = {}) {
    let totalBytes = 0;
    for (const arg of args) {
      if (arg === undefined || arg === null) continue;
      if (Buffer.isBuffer(arg) || ArrayBuffer.isView(arg)) {
        totalBytes += arg.byteLength;
      } else if (typeof arg === "string") {
        totalBytes += Buffer.byteLength(arg, "utf8");
      } else if (typeof arg === "object") {
        validateUntrustedInput(arg);
        totalBytes += Buffer.byteLength(JSON.stringify(arg), "utf8");
      }
      if (totalBytes > maxBytes) {
        throw Error(`IPC payload exceeds limit (${maxBytes} bytes).`);
      }
    }
    return true;
  }

  checkRateLimit(channel, senderId, { maxPerSecond = 60 } = {}) {
    const key = `${channel}:${senderId ?? "anon"}`;
    const now = Date.now();
    const bucket = this.#rates.get(key) || { count: 0, resetAt: now + 1000 };
    if (now >= bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + 1000;
    }
    bucket.count += 1;
    this.#rates.set(key, bucket);
    if (bucket.count > maxPerSecond) {
      throw Error(`IPC rate limit exceeded for "${channel}".`);
    }
    return true;
  }

  sanitizeError(err) {
    const msg = sanitizeOutput(
      String(err?.message || err || "Request failed."),
    );
    return Error(msg.slice(0, 300));
  }

  registerOn(ipcMain, channel, options, handler) {
    const {
      allow = null,
      maxBytes = this.defaultMaxBytes,
      maxPerSecond = 60,
    } = options || {};

    ipcMain.on(channel, (event, ...args) => {
      try {
        this.authorizeSender(event, allow);
        this.checkRateLimit(channel, event.sender?.id, { maxPerSecond });
        this.validatePayload(args, { maxBytes });
        return handler(event, ...args);
      } catch (err) {
        this.eventBus?.emit("ipc.blocked", {
          channel,
          error: err.message,
        });
        return undefined;
      }
    });
  }

  registerHandle(ipcMain, channel, options, handler) {
    const {
      allow = null,
      maxBytes = this.defaultMaxBytes,
      maxPerSecond = 30,
    } = options || {};

    ipcMain.handle(channel, async (event, ...args) => {
      try {
        this.authorizeSender(event, allow);
        this.checkRateLimit(channel, event.sender?.id, { maxPerSecond });
        this.validatePayload(args, { maxBytes });
        return await handler(event, ...args);
      } catch (err) {
        throw this.sanitizeError(err);
      }
    });
  }
}

module.exports = { IpcSecurityGuard };
