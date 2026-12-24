const fs = require("node:fs");
const path = require("node:path");
const { deleteAllUserData, USER_DATA_FILES } = require("../trust");

function buildPrivacySnapshot({
  provider = "none",
  isLocalProvider = false,
  micActive = false,
  screenActive = false,
  accessibleFolders = [],
  connectedIntegrations = [],
  userDataDir = "",
  permissionCenter = null,
  providerHistory = [],
  dataSharingHistory = [],
} = {}) {
  const storedFiles = [];
  if (userDataDir && fs.existsSync(userDataDir)) {
    for (const f of USER_DATA_FILES) {
      const full = path.join(userDataDir, f);
      if (fs.existsSync(full)) {
        storedFiles.push({ name: f, size: fs.statSync(full).size });
      }
    }
  }

  const processingMode = isLocalProvider ? "local" : "remote";
  const outboundNotice = isLocalProvider
    ? "AI inference is running locally on this computer."
    : `Requests and shared screen/audio context are sent to external provider (${provider}).`;

  return {
    provider,
    processingMode,
    outboundNotice,
    micActive: Boolean(micActive),
    screenActive: Boolean(screenActive),
    liveVoiceNotice:
      "Live voice streams microphone audio while active. Turning off Voice or enabling Privacy mode stops capture immediately.",
    screenSharingNotice:
      "Screen sharing captures the selected display/window only during active requests. Never share sensitive passwords.",
    accessibleFolders: [...accessibleFolders],
    connectedIntegrations: [...connectedIntegrations],
    storedFiles,
    activePermissions: permissionCenter
      ? permissionCenter.listPermissions().filter((p) => p.enabled)
      : [],
    allPermissions: permissionCenter ? permissionCenter.listPermissions() : [],
    approvalHistory: permissionCenter
      ? permissionCenter.approvalHistory.slice(-20)
      : [],
    providerHistory: providerHistory.slice(-20),
    dataSharingHistory: dataSharingHistory.slice(-20),
  };
}

function exportPrivacyData(userDataDir) {
  const bundle = { exportedAt: Date.now(), files: {} };
  if (userDataDir && fs.existsSync(userDataDir)) {
    for (const f of USER_DATA_FILES) {
      const full = path.join(userDataDir, f);
      if (fs.existsSync(full)) {
        bundle.files[f] = fs.readFileSync(full, "utf8");
      }
    }
  }
  return JSON.stringify(bundle, null, 2);
}

function deletePrivacyData(userDataDir) {
  return deleteAllUserData(userDataDir);
}

module.exports = {
  buildPrivacySnapshot,
  exportPrivacyData,
  deletePrivacyData,
};
