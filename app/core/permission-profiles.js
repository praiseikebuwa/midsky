const PERMISSION_PROFILES = Object.freeze(["standard", "smart", "turbo"]);

// Destructive, financial, privacy-sensitive, or externally consequential actions
// NEVER bypass explicit user approval in ANY profile.
const ALWAYS_APPROVE_RE =
  /^(?:delete|remove|pay|purchase|send|submit|merge|deploy|release|push|reset|rebase|overwrite|format|exec|shell|export_sensitive|grant_permission)\b/i;

class PermissionProfileManager {
  constructor({
    profile = "standard",
    trustedApps = [],
    trustedFolders = [],
    trustedTools = [],
    allowedCategories = [
      "desktop",
      "browser",
      "files",
      "coding",
      "vision",
      "voice",
      "memory",
      "research",
      "documents",
      "data",
      "workflows",
    ],
  } = {}) {
    this.profile = PERMISSION_PROFILES.includes(profile) ? profile : "standard";
    this.trustedApps = new Set(trustedApps.map((s) => String(s).toLowerCase()));
    this.trustedFolders = new Set(trustedFolders.map((s) => String(s)));
    this.trustedTools = new Set(trustedTools.map((s) => String(s)));
    this.allowedCategories = new Set(allowedCategories.map((s) => String(s)));
  }

  setProfile(nextProfile) {
    if (!PERMISSION_PROFILES.includes(nextProfile)) {
      throw Error(`Invalid permission profile: ${nextProfile}`);
    }
    this.profile = nextProfile;
    return this.profile;
  }

  configureTrusted({
    trustedApps,
    trustedFolders,
    trustedTools,
    allowedCategories,
  } = {}) {
    if (Array.isArray(trustedApps)) {
      this.trustedApps = new Set(
        trustedApps.map((s) => String(s).toLowerCase()),
      );
    }
    if (Array.isArray(trustedFolders)) {
      this.trustedFolders = new Set(trustedFolders.map((s) => String(s)));
    }
    if (Array.isArray(trustedTools)) {
      this.trustedTools = new Set(trustedTools.map((s) => String(s)));
    }
    if (Array.isArray(allowedCategories)) {
      this.allowedCategories = new Set(allowedCategories.map((s) => String(s)));
    }
    return this.snapshot();
  }

  isAlwaysProtected({ action = "", tool = "" } = {}) {
    return (
      ALWAYS_APPROVE_RE.test(String(action || "").trim()) ||
      /payment|email_send|delete|shell/i.test(String(tool || ""))
    );
  }

  shouldAutoApprove({
    risk = "LOW",
    action = "",
    tool = "",
    category = "",
    appName = "",
  } = {}) {
    // Hard safety boundary: destructive, financial, privacy-sensitive, or
    // externally consequential actions ALWAYS require explicit approval.
    if (this.isAlwaysProtected({ action, tool })) {
      return false;
    }

    if (this.profile === "standard") {
      return risk === "LOW";
    }

    if (this.profile === "smart") {
      if (risk === "LOW") return true;
      if (
        risk === "MEDIUM" &&
        (this.trustedTools.has(tool) ||
          (appName && this.trustedApps.has(String(appName).toLowerCase())))
      ) {
        return true;
      }
      return false;
    }

    // TURBO: execute permitted LOW & MEDIUM multi-step actions continuously
    // within configured permission boundaries, while keeping HIGH-risk gated.
    if (this.profile === "turbo") {
      if (risk === "HIGH") return false;
      if (category && !this.allowedCategories.has(category)) return false;
      return risk === "LOW" || risk === "MEDIUM";
    }

    return false;
  }

  snapshot() {
    return {
      profile: this.profile,
      trustedApps: [...this.trustedApps],
      trustedFolders: [...this.trustedFolders],
      trustedTools: [...this.trustedTools],
      allowedCategories: [...this.allowedCategories],
    };
  }
}

module.exports = {
  PERMISSION_PROFILES,
  ALWAYS_APPROVE_RE,
  PermissionProfileManager,
};
