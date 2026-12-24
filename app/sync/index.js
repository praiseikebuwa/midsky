const crypto = require("node:crypto");

const SYNC_FILES = [
  "workflows.json",
  "profiles.json",
  "voice-shortcuts.json",
  "memory.json",
];

function deriveKey(passphrase, salt) {
  return crypto.scryptSync(String(passphrase), salt, 32);
}

// Opt-in end-to-end encrypted sync payload (AES-256-GCM).
function encryptSyncBundle(filesMap, passphrase, { optIn = false } = {}) {
  if (optIn !== true)
    throw Error("Cloud sync must be explicitly enabled by the user.");
  if (typeof passphrase !== "string" || passphrase.length < 8)
    throw Error("Sync passphrase must be at least 8 characters.");

  const filtered = {};
  for (const name of SYNC_FILES) {
    if (Object.hasOwn(filesMap, name)) filtered[name] = filesMap[name];
  }

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(filtered), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    version: 1,
    algorithm: "aes-256-gcm",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decryptSyncBundle(bundle, passphrase) {
  if (!bundle || bundle.algorithm !== "aes-256-gcm")
    throw Error("Invalid encrypted sync bundle.");
  const salt = Buffer.from(bundle.salt, "base64");
  const iv = Buffer.from(bundle.iv, "base64");
  const tag = Buffer.from(bundle.tag, "base64");
  const ciphertext = Buffer.from(bundle.ciphertext, "base64");
  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plain);
}

module.exports = { SYNC_FILES, encryptSyncBundle, decryptSyncBundle };
