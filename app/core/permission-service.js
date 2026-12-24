const {
  PermissionCenter,
  SecuritySession,
  classifyRisk,
  validateUntrustedInput,
} = require("../security");
const { PermissionProfileManager } = require("./permission-profiles");

class PermissionService {
  constructor({ permissionCenter = null, eventBus = null } = {}) {
    this.center = permissionCenter || new PermissionCenter();
    this.eventBus = eventBus;
  }

  list() {
    return this.center.listPermissions();
  }

  isEnabled(permissionId) {
    const found = this.center
      .listPermissions()
      .find((p) => p.id === permissionId);
    return Boolean(found?.enabled);
  }

  setPermission(permissionId, enabled) {
    const updated = this.center.setPermission(permissionId, enabled);
    this.eventBus?.emit("permission.changed", {
      permission: permissionId,
      enabled: updated.enabled,
    });
    return updated;
  }

  revokeAllExternal() {
    this.center.revokeAllExternal();
    this.eventBus?.emit("permission.changed", {
      permission: "*",
      scope: "external",
      enabled: false,
    });
  }
}

class AuthorizationService {
  constructor({
    permissionService,
    profileManager = null,
    eventBus = null,
  } = {}) {
    this.permissionService = permissionService;
    this.profileManager = profileManager || new PermissionProfileManager();
    this.eventBus = eventBus;
  }

  setProfile(profile) {
    const next = this.profileManager.setProfile(profile);
    this.eventBus?.emit("permission.profile_changed", { profile: next });
    return next;
  }

  classify({ action = "", tool = "", declaredRisk = "" } = {}) {
    const computed = classifyRisk({ action, tool });
    if (declaredRisk === "HIGH" || computed === "HIGH") return "HIGH";
    if (declaredRisk === "MEDIUM" || computed === "MEDIUM") return "MEDIUM";
    return "LOW";
  }

  authorize({
    permissionId = "application_access",
    tool,
    action,
    params = {},
    declaredRisk = "",
    approval = null,
    session = null,
  }) {
    validateUntrustedInput(params);
    const risk = this.classify({ action, tool, declaredRisk });
    if (approval && approval.source !== "trusted_ui") {
      this.eventBus?.emit("approval.rejected", {
        tool,
        action,
        risk,
        reason: "untrusted_approval_source",
      });
      throw Error(
        `Untrusted approval source "${approval.source}". Approval must come from a trusted user interface.`,
      );
    }
    const effectiveAction = risk === "HIGH" ? "delete" : action || tool;
    try {
      return this.permissionService.center.authorizeToolCall({
        permissionId,
        tool,
        action: effectiveAction,
        params,
        approval,
        session,
      });
    } catch (err) {
      if (risk === "HIGH" && (!approval || approval.approved !== true)) {
        this.eventBus?.emit("approval.requested", {
          tool,
          action,
          risk,
          permission: permissionId,
        });
      }
      throw err;
    }
  }

  recordApprovalDecision({ tool, action, risk = "HIGH", approved, source }) {
    const preview = this.permissionService.center.createActionPreview({
      tool,
      action,
    });
    preview.risk = risk;
    const entry = this.permissionService.center.recordApproval({
      preview,
      approved,
      source,
    });
    this.eventBus?.emit(approved ? "approval.granted" : "approval.rejected", {
      tool,
      action,
      risk,
      source,
    });
    return entry;
  }

  createSession(id) {
    return new SecuritySession(id);
  }
}

module.exports = { PermissionService, AuthorizationService };
