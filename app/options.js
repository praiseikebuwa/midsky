const { languageCode } = require("./languages");
const { pointerMode } = require("./input-guard");
const { validPersonality } = require("./voice/personalities");

// Settings apply one at a time, as soon as someone changes them. Each has its
// own check, so a window can't store anything else.
const flag = (value) => typeof value === "boolean";
function validCustomApps(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 50) return false;
  return entries.every(
    ([name, target]) =>
      /^[a-z][a-z0-9 -]{0,31}$/.test(name) &&
      typeof target === "string" &&
      target.trim().length > 0 &&
      target.length <= 500 &&
      !/[\p{Cc}\p{Cf}]/u.test(target) &&
      !/:\/\//.test(target) &&
      !/(?:^|[\\/])\.\.(?:$|[\\/])/.test(target),
  );
}
const options = {
  voice: flag,
  autoListen: flag,
  localVoice: flag,
  slow: flag,
  shareControls: flag,
  oneWindow: flag,
  speakReplies: flag,
  wakeWord: flag,
  noiseSuppression: flag,
  shortcutTrainer: flag,
  cursorCompanion: flag,
  cursorPreview: flag,
  cursorSpeed: (value) => ["slow", "normal", "fast"].includes(value),
  cursorAcceleration: (value) =>
    ["ease_out", "ease_in_out", "linear"].includes(value),
  privacyMode: flag,
  pauseOnlyOnHotkey: flag,
  spendingLimitUsd: (value) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0,
  voiceRate: (value) =>
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0.5 &&
    value <= 2,
  voiceName: (value) => typeof value === "string" && value.length <= 64,
  micDeviceId: (value) => typeof value === "string" && value.length <= 128,
  voiceMode: (value) => ["command", "conversation"].includes(value),
  voicePersonality: validPersonality,
  customApps: validCustomApps,
  automaticUpdates: flag,
  reviewMode: (value) => ["matters", "all", "never"].includes(value),
  permissionProfile: (value) => ["standard", "smart", "turbo"].includes(value),
  speed: (value) => ["", "priority", "ultrafast"].includes(value),
  pointerMode: (value) => value === pointerMode(value),
  language: (value) =>
    typeof value === "string" && languageCode(value) === value,
  preferences: (value) => typeof value === "string" && value.length <= 3000,
  show: (value) => ["bar", "dock", "both"].includes(value),
  setupStep: (value) =>
    typeof value === "string" && /^[a-z]{1,20}$/.test(value),
};
function setOption(config, name, value) {
  if (!Object.hasOwn(options, name) || !options[name](value))
    throw Error("That setting couldn’t be changed.");
  const next = { ...config, [name]: value };
  // This is their own choice now, so an update leaves it alone.
  if (name === "reviewMode") next.asksLess = true;
  return next;
}
module.exports = { setOption };
