const {
  createHash,
  generateKeyPairSync,
  sign,
  verify,
} = require("node:crypto");

const checksum = (payload) =>
  createHash("sha256").update(JSON.stringify(payload)).digest("hex");

function generateSigningKeyPair() {
  return generateKeyPairSync("ed25519");
}

function bundleCore(bundle) {
  return {
    name: bundle.name,
    author: bundle.author,
    version: bundle.version,
    description: bundle.description,
    steps: bundle.steps,
  };
}

function packageBundle({
  name,
  author = "local",
  version = "1.0.0",
  description = "",
  steps = [],
  privateKey = null,
}) {
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(name))
    throw Error("Invalid workflow bundle name.");
  if (!Array.isArray(steps) || !steps.length || steps.length > 8)
    throw Error("Bundle must contain 1–8 workflow steps.");
  const core = { name, author, version, description, steps };
  const payload = Buffer.from(JSON.stringify(core), "utf8");
  const signature = privateKey
    ? sign(null, payload, privateKey).toString("base64")
    : null;
  return {
    format: "midsky-workflow-bundle",
    ...core,
    sha256: checksum(core),
    ...(signature ? { signature } : {}),
  };
}

function auditBundle(bundle, { publicKey = null } = {}) {
  if (!bundle || bundle.format !== "midsky-workflow-bundle")
    throw Error("Invalid workflow bundle format.");
  const core = bundleCore(bundle);
  const validChecksum = checksum(core) === bundle.sha256;
  let validSignature = false;
  if (publicKey && typeof bundle.signature === "string" && bundle.signature) {
    try {
      validSignature = verify(
        null,
        Buffer.from(JSON.stringify(core), "utf8"),
        publicKey,
        Buffer.from(bundle.signature, "base64"),
      );
    } catch {
      validSignature = false;
    }
  }
  const risks = [];
  for (const step of bundle.steps || []) {
    const s = String(step);
    if (/^(?:click|type|press|record)\b/i.test(s)) {
      risks.push(`Mutating step requires approval on replay: "${s}"`);
    }
  }
  return {
    validChecksum,
    validSignature,
    safeToInspect: validChecksum && (!publicKey || validSignature),
    risks,
  };
}

function importBundle(
  bundle,
  { approved = false, publicKey = null, requireSignature = true } = {},
) {
  if (approved !== true)
    throw Error("Importing a workflow bundle requires explicit user approval.");
  const audit = auditBundle(bundle, { publicKey });
  if (!audit.validChecksum)
    throw Error("Workflow bundle checksum verification failed.");
  if (requireSignature && !audit.validSignature)
    throw Error("Workflow bundle digital signature verification failed.");
  return {
    name: bundle.name,
    steps: bundle.steps,
    audit,
  };
}

module.exports = {
  packageBundle,
  auditBundle,
  importBundle,
  generateSigningKeyPair,
};
