const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createHash } = require("node:crypto");
const {
  CrossDeviceController,
  createTlsRemoteServer,
} = require("../app/remote");
const { PluginHost } = require("../app/plugins");
const {
  EmailAssistant,
  OAuthEmailAdapter,
} = require("../app/connectors/email");
const {
  packageBundle,
  importBundle,
  generateSigningKeyPair,
} = require("../app/marketplace");
const { MemoryStore } = require("../app/memory");
const { searchWebSources, runDeepResearch } = require("../app/research");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("Remote server refuses to start without verifyToken", () => {
  assert.throws(
    () => createTlsRemoteServer({ onCommand: async () => ({}) }),
    /verifyToken callback is required/,
  );
});

test("Remote server enforces maxBytes limit and destroys oversized sockets", () => {
  let connHandler;
  createTlsRemoteServer({
    createServer: (_opts, onConn) => {
      connHandler = onConn;
      return { close: () => {} };
    },
    verifyToken: () => true,
    maxBytes: 64,
  });
  const sock = new EventEmitter();
  let destroyed = false;
  sock.setTimeout = () => {};
  sock.write = () => {};
  sock.destroy = () => {
    destroyed = true;
  };
  connHandler(sock);
  sock.emit("data", Buffer.from("x".repeat(128)));
  assert.equal(destroyed, true);
});

test("CrossDeviceController exchanges one-time code for random 256-bit token with expiry & attempt limits", () => {
  const remote = new CrossDeviceController();
  const code = remote.createPairingCode({ ttlMs: 1000, maxAttempts: 2 });

  // Wrong code attempts exhaust limit
  assert.throws(
    () =>
      remote.pairDevice({
        id: "d1",
        pairingCode: "000000",
        expectedCode: code,
      }),
    /Invalid pairing code/,
  );
  assert.throws(
    () =>
      remote.pairDevice({
        id: "d1",
        pairingCode: "000000",
        expectedCode: code,
      }),
    /Invalid pairing code/,
  );
  assert.throws(
    () =>
      remote.pairDevice({
        id: "d1",
        pairingCode: code,
        expectedCode: code,
      }),
    /Invalid pairing code|Too many|no longer valid/,
  );

  // Expired code fails
  const expCode = remote.createPairingCode({ ttlMs: 100 });
  assert.throws(
    () =>
      remote.pairDevice({
        id: "d1",
        pairingCode: expCode,
        expectedCode: expCode,
        now: Date.now() + 500,
      }),
    /expired/,
  );

  // Valid one-time code issues long random token (not hash of 6-digit code)
  const goodCode = remote.createPairingCode();
  const res = remote.pairDevice({
    id: "d2",
    pairingCode: goodCode,
    expectedCode: goodCode,
  });
  assert.equal(res.token.length, 64);
  const codeHash = createHash("sha256").update(goodCode).digest("hex");
  assert.equal(remote.verifyDeviceToken(codeHash), false);
  const tokenHash = createHash("sha256").update(res.token).digest("hex");
  assert.equal(remote.verifyDeviceToken(tokenHash), true);
});

test("PluginHost runs commands in restricted child process without fs/process access", async () => {
  const host = new PluginHost();
  host.register({ id: "probe", permissions: ["command"] });
  host.registerCommand("probe", "env-check", () => {
    const hasProcess = typeof process !== "undefined";
    const hasRequire = typeof require !== "undefined";
    return { hasProcess, hasRequire };
  });
  const out = await host.runCommand("env-check", "");
  assert.deepEqual(out, { hasProcess: false, hasRequire: false });
});

test("Email rejects header line breaks, validates addresses, and encodes non-ASCII subjects", async () => {
  let sentBody = null;
  const adapter = new OAuthEmailAdapter({
    provider: "gmail",
    getToken: async () => "tok",
    fetchImpl: async (_url, opts) => {
      sentBody = JSON.parse(opts.body);
      return { ok: true, json: async () => ({}) };
    },
  });
  const email = new EmailAssistant({ adapter });
  const acc = email.connectAccount({
    provider: "gmail",
    address: "me@example.com",
    authorized: true,
  });

  assert.throws(
    () =>
      email.createDraft({
        accountId: acc.id,
        to: "bad@example.com\r\nBcc: evil@attacker.com",
        subject: "Hi",
        body: "Body",
      }),
    /Invalid recipient/,
  );
  assert.throws(
    () =>
      email.createDraft({
        accountId: acc.id,
        to: "ok@example.com",
        subject: "Hi\nBcc: evil@attacker.com",
        body: "Body",
      }),
    /line breaks/,
  );

  const draft = email.createDraft({
    accountId: acc.id,
    to: "ok@example.com",
    subject: "Café résumé",
    body: "Hello",
  });
  await email.sendDraft(draft.id, { approved: true });
  const raw = Buffer.from(sentBody.raw, "base64url").toString("utf8");
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
});

test("Marketplace requires valid Ed25519 digital signature even when SHA-256 matches", () => {
  const { publicKey, privateKey } = generateSigningKeyPair();
  const unsigned = packageBundle({
    name: "unsigned-flow",
    steps: ["open browser"],
  });
  assert.throws(
    () => importBundle(unsigned, { approved: true, publicKey }),
    /digital signature/,
  );

  const signed = packageBundle({
    name: "signed-flow",
    steps: ["open browser"],
    privateKey,
  });
  // Tamper steps and recalculate sha256 without privateKey
  const tampered = { ...signed, steps: ["type evil"] };
  tampered.sha256 = createHash("sha256")
    .update(
      JSON.stringify({
        name: tampered.name,
        author: tampered.author,
        version: tampered.version,
        description: tampered.description,
        steps: tampered.steps,
      }),
    )
    .digest("hex");
  assert.throws(
    () => importBundle(tampered, { approved: true, publicKey }),
    /digital signature/,
  );
});

test("Deep research searches the web via searchWebSources and runDeepResearch", async () => {
  const hits = await searchWebSources("midsky ai", {
    fetchImpl: async (url) => {
      if (url.includes("api.duckduckgo.com")) {
        return {
          ok: true,
          json: async () => ({
            Heading: "MidSky",
            AbstractURL: "https://example.com/midsky",
            AbstractText: "MidSky is a desktop AI assistant.",
            RelatedTopics: [],
          }),
        };
      }
      return { ok: false };
    },
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].url, "https://example.com/midsky");

  const report = await runDeepResearch({
    question: "What is MidSky?",
    searchWeb: async () => hits,
  });
  assert.equal(report.citations.length, 1);
  assert.equal(report.citations[0].url, "https://example.com/midsky");
});

test("MemoryStore encrypts at rest when cipher is supplied and backs up damaged files", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-mem-sec-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const cipher = {
    encrypt: (s) => Buffer.from(s, "utf8").toString("base64"),
    decrypt: (b) => Buffer.from(b, "base64").toString("utf8"),
  };
  const store = new MemoryStore(dir, { cipher, restrictWindowsAcl: false });
  store.save({
    category: "user_preferences",
    key: "editor",
    content: "Prefer Neovim",
    approved: true,
  });
  const onDisk = fs.readFileSync(path.join(dir, "memory.json"), "utf8");
  assert.equal(onDisk.includes("Prefer Neovim"), false);
  assert.match(onDisk, /"encrypted": true/);
  assert.equal(store.list().length, 1);

  // Corrupt the file and verify backup is created before returning empty
  fs.writeFileSync(path.join(dir, "memory.json"), "{corrupt-json", "utf8");
  const loaded = store.load();
  assert.deepEqual(loaded, { items: [] });
  assert.ok(store.lastBackup && fs.existsSync(store.lastBackup));
  assert.equal(fs.readFileSync(store.lastBackup, "utf8"), "{corrupt-json");
});
