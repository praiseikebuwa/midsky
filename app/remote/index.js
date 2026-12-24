const {
  randomBytes,
  randomUUID,
  createHash,
  timingSafeEqual,
} = require("node:crypto");
const tls = require("node:tls");

const hashCode = (code) =>
  createHash("sha256").update(String(code)).digest("hex");

function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length)
    return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

function createTlsRemoteTransport({
  tlsConnect = tls.connect,
  rejectUnauthorized = true,
  ca,
  cert,
  key,
  timeoutMs = 10_000,
  maxBytes = 256 * 1024,
} = {}) {
  return function sendOverTls(device, command) {
    return new Promise((resolve, reject) => {
      const [host, portStr] = String(device.address || "").split(":");
      const port = Number(portStr) || 8443;
      if (!host) return reject(Error("Remote device address is required."));
      const id = randomUUID().slice(0, 8);
      const socket = tlsConnect({
        host,
        port,
        servername: host,
        rejectUnauthorized,
        ...(ca ? { ca } : {}),
        ...(cert ? { cert } : {}),
        ...(key ? { key } : {}),
      });
      let buf = "";
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(Error("Remote command timed out."));
      }, timeoutMs);

      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.end();
        if (err) reject(err);
        else resolve(val);
      };

      socket.once("error", (err) => finish(err));
      socket.once("secureConnect", () => {
        socket.write(
          JSON.stringify({ id, tokenHash: device.tokenHash, command }) + "\n",
        );
      });
      socket.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (Buffer.byteLength(buf, "utf8") > maxBytes) {
          socket.destroy();
          return finish(Error("Remote response exceeded size limit."));
        }
        const nl = buf.indexOf("\n");
        if (nl === -1) return;
        const line = buf.slice(0, nl).trim();
        try {
          const msg = JSON.parse(line);
          if (msg.error) finish(Error(msg.error));
          else finish(null, msg);
        } catch {
          finish(Error("Malformed remote response."));
        }
      });
    });
  };
}

function createTlsRemoteServer({
  createServer = tls.createServer,
  cert,
  key,
  ca,
  requestCert = false,
  verifyToken,
  onCommand,
  maxBytes = 64 * 1024,
  socketTimeoutMs = 15_000,
} = {}) {
  if (typeof verifyToken !== "function") {
    throw Error("verifyToken callback is required to start remote server.");
  }
  const server = createServer(
    {
      cert,
      key,
      ...(ca ? { ca } : {}),
      requestCert,
    },
    (socket) => {
      let buf = "";
      socket.setTimeout?.(socketTimeoutMs, () => {
        socket.destroy();
      });
      socket.on("data", async (chunk) => {
        buf += chunk.toString("utf8");
        if (Buffer.byteLength(buf, "utf8") > maxBytes) {
          socket.write(JSON.stringify({ error: "Payload too large." }) + "\n");
          socket.destroy();
          return;
        }
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            if (!verifyToken(msg.tokenHash)) {
              socket.write(
                JSON.stringify({ id: msg.id, error: "Unauthorized device." }) +
                  "\n",
              );
              continue;
            }
            const result = await onCommand?.(msg.command, msg);
            socket.write(
              JSON.stringify({ id: msg.id, ok: true, result }) + "\n",
            );
          } catch (err) {
            socket.write(
              JSON.stringify({ error: err?.message || "Invalid request." }) +
                "\n",
            );
          }
        }
      });
    },
  );
  return server;
}

class CrossDeviceController {
  constructor({ transport = null } = {}) {
    this.transport = transport;
    this.devices = new Map();
    this.pairingSessions = new Map();
    this.revokedCodes = new Set();
    this.killed = false;
  }

  createPairingCode({ ttlMs = 5 * 60 * 1000, maxAttempts = 5 } = {}) {
    const code = String((randomBytes(3).readUIntBE(0, 3) % 900000) + 100000);
    this.pairingSessions.set(code, {
      expiresAt: Date.now() + ttlMs,
      attempts: 0,
      maxAttempts,
    });
    return code;
  }

  pairDevice({
    id,
    name,
    address,
    pairingCode,
    expectedCode,
    now = Date.now(),
  }) {
    const targetCode = expectedCode;
    if (targetCode && this.revokedCodes.has(targetCode)) {
      throw Error("Pairing code is no longer valid.");
    }
    const session = targetCode ? this.pairingSessions.get(targetCode) : null;
    if (session) {
      if (now > session.expiresAt) {
        this.pairingSessions.delete(targetCode);
        this.revokedCodes.add(targetCode);
        throw Error("Pairing code expired.");
      }
      session.attempts += 1;
      if (session.attempts > session.maxAttempts) {
        this.pairingSessions.delete(targetCode);
        this.revokedCodes.add(targetCode);
        throw Error("Too many failed pairing attempts.");
      }
    }
    if (
      !pairingCode ||
      !targetCode ||
      !safeEqualHex(String(pairingCode), String(targetCode))
    ) {
      if (session && session.attempts >= session.maxAttempts) {
        this.pairingSessions.delete(targetCode);
        this.revokedCodes.add(targetCode);
      }
      throw Error("Invalid pairing code.");
    }
    // Consume the one-time 6-digit code and issue a 256-bit random credential.
    this.pairingSessions.delete(targetCode);
    this.revokedCodes.add(targetCode);
    const credential = randomBytes(32).toString("hex");
    const device = {
      id: String(id),
      name: String(name || id),
      address: String(address || ""),
      tokenHash: hashCode(credential),
      pairedAt: now,
    };
    this.devices.set(device.id, device);
    this.killed = false;
    return {
      id: device.id,
      name: device.name,
      paired: true,
      token: credential,
    };
  }

  verifyDeviceToken(tokenHash) {
    if (this.killed || typeof tokenHash !== "string" || !tokenHash)
      return false;
    for (const dev of this.devices.values()) {
      if (safeEqualHex(dev.tokenHash, tokenHash)) return true;
    }
    return false;
  }

  async sendCommand(deviceId, command, { approved = false } = {}) {
    if (this.killed)
      throw Error("Cross-device control is halted by kill-switch.");
    if (approved !== true)
      throw Error("Remote desktop actions require explicit user approval.");
    const device = this.devices.get(deviceId);
    if (!device) throw Error(`Device ${deviceId} is not paired.`);
    if (this.transport) return this.transport(device, command);
    return { deviceId, command, sent: true };
  }

  revokeSession(deviceId) {
    return this.devices.delete(deviceId);
  }

  requestRemoteApproval(deviceId, preview) {
    if (!this.devices.has(deviceId))
      throw Error(`Device ${deviceId} is not paired.`);
    return {
      approvalId: randomUUID().slice(0, 8),
      deviceId,
      preview,
      status: "pending",
    };
  }

  submitRemoteApproval(
    deviceId,
    approvalId,
    { approved = false, source } = {},
  ) {
    if (!this.devices.has(deviceId))
      throw Error(`Device ${deviceId} is not paired.`);
    if (source !== "trusted_ui")
      throw Error("Remote approvals must come from a trusted UI.");
    return { approvalId, deviceId, approved: Boolean(approved) };
  }

  killAll() {
    this.killed = true;
    this.devices.clear();
    this.pairingSessions.clear();
    return { killed: true };
  }
}

module.exports = {
  CrossDeviceController,
  createTlsRemoteTransport,
  createTlsRemoteServer,
};
