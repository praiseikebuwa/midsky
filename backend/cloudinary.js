const { createHash } = require("node:crypto");

function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || "";
  const apiKey = process.env.CLOUDINARY_API_KEY || "";
  const apiSecret = process.env.CLOUDINARY_API_SECRET || "";
  return {
    configured: Boolean(cloudName && apiKey && apiSecret),
    cloudName,
    apiKey,
    apiSecret,
  };
}

function signCloudinaryParams(params, apiSecret) {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(sorted + apiSecret).digest("hex");
}

async function uploadToCloudinary({
  fileDataUri,
  folder = "midsky",
  publicId = undefined,
  resourceType = "auto",
} = {}) {
  const cfg = getCloudinaryConfig();
  if (!cfg.configured) {
    throw Error("Cloudinary is not configured in environment variables.");
  }
  if (!fileDataUri) {
    throw Error("fileDataUri is required.");
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const signParams = {
    folder,
    timestamp,
    ...(publicId ? { public_id: publicId } : {}),
  };
  const signature = signCloudinaryParams(signParams, cfg.apiSecret);

  const form = new FormData();
  form.append("file", fileDataUri);
  form.append("api_key", cfg.apiKey);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);
  form.append("folder", folder);
  if (publicId) form.append("public_id", publicId);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/${encodeURIComponent(resourceType)}/upload`,
    { method: "POST", body: form },
  );
  const json = await res.json();
  if (!res.ok || json.error) {
    throw Error(json.error?.message || `Cloudinary upload failed (${res.status})`);
  }
  return {
    url: json.secure_url,
    publicId: json.public_id,
    format: json.format,
    bytes: json.bytes,
    resourceType: json.resource_type,
  };
}

module.exports = { getCloudinaryConfig, uploadToCloudinary };
