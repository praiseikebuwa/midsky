const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  PERMISSION_DEFINITIONS,
  PermissionCenter,
  SecuritySession,
  classifyRisk,
  validateUntrustedInput,
  sanitizeOutput,
  buildPrivacySnapshot,
  exportPrivacyData,
  deletePrivacyData,
} = require("../app/security");

test("PermissionCenter defines all 11 categories, classifies risk, validates inputs, and rejects untrusted approvals", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-sec-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.equal(Object.keys(PERMISSION_DEFINITIONS).length, 11);
  assert.equal(classifyRisk({ action: "read" }), "LOW");
  assert.equal(classifyRisk({ action: "move" }), "MEDIUM");
  assert.equal(classifyRisk({ action: "delete" }), "HIGH");

  assert.throws(
    () => validateUntrustedInput({ path: "../../etc/passwd" }),
    /Path traversal/,
  );
  assert.throws(
    () => validateUntrustedInput(JSON.parse('{"__proto__": {"admin": true}}')),
    /Forbidden key/,
  );
  assert.equal(
    sanitizeOutput("sk-1234567890abcdef1234567890"),
    "[REDACTED_SECRET]",
  );

  const center = new PermissionCenter(dir);
  // Reject AI or timer approvals
  const preview = center.createActionPreview({
    tool: "files",
    action: "delete",
    params: { file: "a.txt" },
  });
  assert.throws(
    () =>
      center.recordApproval({ preview, approved: true, source: "ai_model" }),
    /Untrusted approval source/,
  );
  assert.throws(
    () =>
      center.authorizeToolCall({
        permissionId: "file_access",
        tool: "files",
        action: "delete",
        approval: { approved: true, source: "timer" },
      }),
    /trusted UI approval/,
  );

  // Trusted UI approval succeeds and records history
  center.authorizeToolCall({
    permissionId: "file_access",
    tool: "files",
    action: "delete",
    approval: { approved: true, source: "trusted_ui" },
  });
  assert.equal(center.approvalHistory.length, 1);

  // Revoking permission blocks subsequent tool calls
  center.setPermission("file_access", false);
  assert.throws(
    () =>
      center.authorizeToolCall({
        permissionId: "file_access",
        tool: "files",
        action: "read",
      }),
    /disabled or revoked/,
  );
});

test("SecuritySession propagates cancellation and cleans up resources", () => {
  const session = new SecuritySession();
  let cleaned = false;
  session.onCleanup(() => {
    cleaned = true;
  });
  session.terminate();
  assert.equal(session.signal.aborted, true);
  assert.equal(cleaned, true);

  const center = new PermissionCenter();
  assert.throws(
    () =>
      center.authorizeToolCall({
        permissionId: "file_access",
        tool: "files",
        action: "read",
        session,
      }),
    /cancelled or terminated/,
  );
});

test("Privacy Dashboard accurately reports local vs remote, exports, and deletes data", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-priv-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "memory.json"), '{"items":[]}');

  const center = new PermissionCenter(dir);
  const snap = buildPrivacySnapshot({
    provider: "google",
    isLocalProvider: false,
    micActive: true,
    screenActive: true,
    accessibleFolders: [dir],
    userDataDir: dir,
    permissionCenter: center,
  });

  assert.equal(snap.processingMode, "remote");
  assert.match(snap.outboundNotice, /external provider \(google\)/);
  assert.equal(snap.storedFiles[0].name, "memory.json");

  const exported = exportPrivacyData(dir);
  assert.match(exported, /memory\.json/);

  const del = deletePrivacyData(dir);
  assert.ok(del.deleted.includes("memory.json"));
});
