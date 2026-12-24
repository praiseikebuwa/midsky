const {
  MIC_STATES,
  MAX_SESSION_DURATION_MS,
  pcmRms,
  VoiceActivityDetector,
  parseVoiceControlPhrase,
  VoiceSessionManager,
} = require("./session");
const personalities = require("./personalities");
const { detectWakeWord, NoiseFilter } = require("./noise");
const { createWakeListener } = require("./wake-listener");
const {
  isActionableVoiceCommand,
  VoiceAgentBridge,
} = require("./agent-bridge");

module.exports = {
  MIC_STATES,
  MAX_SESSION_DURATION_MS,
  pcmRms,
  VoiceActivityDetector,
  parseVoiceControlPhrase,
  VoiceSessionManager,
  detectWakeWord,
  NoiseFilter,
  createWakeListener,
  isActionableVoiceCommand,
  VoiceAgentBridge,
  ...personalities,
};
