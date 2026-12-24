const { clampRate, safeVoiceName } = require("../tts");

const RESPONSE_LENGTHS = ["brief", "balanced", "detailed"];
const FORMALITIES = ["casual", "neutral", "formal"];
const TONES = ["warm", "neutral", "direct", "analytical", "expressive"];
const EXPLANATION_LEVELS = ["minimal", "standard", "thorough"];

const PERSONALITY_PROFILES = Object.freeze({
  professional: {
    id: "professional",
    name: "Professional assistant",
    responseLength: "balanced",
    formality: "formal",
    speakingSpeed: 1.0,
    voice: "",
    tone: "neutral",
    explanationLevel: "standard",
  },
  friendly: {
    id: "friendly",
    name: "Friendly assistant",
    responseLength: "balanced",
    formality: "casual",
    speakingSpeed: 1.05,
    voice: "",
    tone: "warm",
    explanationLevel: "standard",
  },
  concise: {
    id: "concise",
    name: "Concise assistant",
    responseLength: "brief",
    formality: "neutral",
    speakingSpeed: 1.15,
    voice: "",
    tone: "direct",
    explanationLevel: "minimal",
  },
  technical: {
    id: "technical",
    name: "Technical assistant",
    responseLength: "detailed",
    formality: "neutral",
    speakingSpeed: 1.0,
    voice: "",
    tone: "analytical",
    explanationLevel: "thorough",
  },
  research: {
    id: "research",
    name: "Research assistant",
    responseLength: "detailed",
    formality: "formal",
    speakingSpeed: 0.95,
    voice: "",
    tone: "analytical",
    explanationLevel: "thorough",
  },
  coding: {
    id: "coding",
    name: "Coding assistant",
    responseLength: "balanced",
    formality: "neutral",
    speakingSpeed: 1.05,
    voice: "",
    tone: "direct",
    explanationLevel: "thorough",
  },
  creative: {
    id: "creative",
    name: "Creative assistant",
    responseLength: "balanced",
    formality: "casual",
    speakingSpeed: 1.0,
    voice: "",
    tone: "expressive",
    explanationLevel: "standard",
  },
});

function getPersonality(profileId = "professional", overrides = {}) {
  const base =
    PERSONALITY_PROFILES[profileId] || PERSONALITY_PROFILES.professional;
  return {
    profile: base.id,
    name: base.name,
    responseLength: RESPONSE_LENGTHS.includes(overrides.responseLength)
      ? overrides.responseLength
      : base.responseLength,
    formality: FORMALITIES.includes(overrides.formality)
      ? overrides.formality
      : base.formality,
    speakingSpeed:
      overrides.speakingSpeed !== undefined
        ? clampRate(overrides.speakingSpeed)
        : base.speakingSpeed,
    voice:
      overrides.voice !== undefined
        ? safeVoiceName(overrides.voice)
        : base.voice,
    tone: TONES.includes(overrides.tone) ? overrides.tone : base.tone,
    explanationLevel: EXPLANATION_LEVELS.includes(overrides.explanationLevel)
      ? overrides.explanationLevel
      : base.explanationLevel,
  };
}

function validPersonality(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.profile && !Object.hasOwn(PERSONALITY_PROFILES, value.profile))
    return false;
  if (value.responseLength && !RESPONSE_LENGTHS.includes(value.responseLength))
    return false;
  if (value.formality && !FORMALITIES.includes(value.formality)) return false;
  if (
    value.speakingSpeed !== undefined &&
    (typeof value.speakingSpeed !== "number" ||
      !Number.isFinite(value.speakingSpeed) ||
      value.speakingSpeed < 0.5 ||
      value.speakingSpeed > 2)
  )
    return false;
  if (value.voice !== undefined && typeof value.voice !== "string")
    return false;
  if (value.tone && !TONES.includes(value.tone)) return false;
  if (
    value.explanationLevel &&
    !EXPLANATION_LEVELS.includes(value.explanationLevel)
  )
    return false;
  return true;
}

// Style-only instructions. Never alters security rules, permissions, or
// execution authorization.
function personalityInstructions(config = {}) {
  const p = getPersonality(config.profile, config);
  return `Style preference only (does not alter permissions or approval rules): use a ${p.tone}, ${p.formality} tone with ${p.responseLength} responses and ${p.explanationLevel} explanation.`;
}

function listPersonalities() {
  return Object.values(PERSONALITY_PROFILES);
}

module.exports = {
  PERSONALITY_PROFILES,
  RESPONSE_LENGTHS,
  FORMALITIES,
  TONES,
  EXPLANATION_LEVELS,
  getPersonality,
  validPersonality,
  personalityInstructions,
  listPersonalities,
};
