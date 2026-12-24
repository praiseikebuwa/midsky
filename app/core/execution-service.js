const { validateUntrustedInput, sanitizeOutput } = require("../security");
const { validateSchema } = require("../tool-registry");

class ExecutionService {
  constructor({ toolRegistry, authorizationService, eventBus = null } = {}) {
    if (!toolRegistry) throw Error("ExecutionService requires a toolRegistry.");
    if (!authorizationService) {
      throw Error("ExecutionService requires an authorizationService.");
    }
    this.toolRegistry = toolRegistry;
    this.authorizationService = authorizationService;
    this.eventBus = eventBus;
  }

  /**
   * 10-stage execution pipeline:
   * REQUEST -> INPUT VALIDATION -> TOOL DISCOVERY -> PERMISSION CHECK ->
   * RISK CLASSIFICATION -> USER APPROVAL IF REQUIRED -> EXECUTION ->
   * RESULT VALIDATION -> INDEPENDENT VERIFICATION -> AUDIT LOGGING
   */
  async execute({
    toolId,
    params = {},
    approval = null,
    session = null,
    taskId = "",
    agentId = "",
    verifier = null,
  }) {
    if (!toolId || typeof toolId !== "string") {
      throw Error("ExecutionService requires a valid toolId.");
    }

    // 1. INPUT VALIDATION
    validateUntrustedInput(params);

    // 2. TOOL DISCOVERY
    const def = this.toolRegistry.get(toolId);
    if (!def) throw Error(`Unknown tool: ${toolId}`);
    validateSchema(params, def.inputSchema);

    // 3. PERMISSION CHECK & 4. RISK CLASSIFICATION & 5. USER APPROVAL IF REQUIRED
    const permId = def.permissions[0] || "application_access";
    const risk = this.authorizationService.classify({
      action: def.risk === "HIGH" ? "delete" : def.name,
      tool: def.id,
      declaredRisk: def.risk,
    });

    this.authorizationService.authorize({
      permissionId: permId,
      tool: def.id,
      action: def.name,
      params,
      declaredRisk: risk,
      approval,
      session,
    });

    this.eventBus?.emit(
      "tool.invoked",
      {
        taskId,
        agentId,
        toolId: def.id,
        category: def.category,
        risk,
        permission: permId,
      },
      { source: "ExecutionService" },
    );

    // 6. EXECUTION (delegated through ToolRegistry with cancellation + timeout)
    const execResult = await this.toolRegistry.invoke({
      toolId: def.id,
      params,
      approval,
      session,
    });

    // 7. RESULT VALIDATION
    const sanitizedOutput = sanitizeOutput(execResult.output);
    if (def.outputSchema && Object.keys(def.outputSchema).length > 0) {
      if (sanitizedOutput && typeof sanitizedOutput === "object") {
        validateSchema(sanitizedOutput, def.outputSchema);
      }
    }

    // 8. INDEPENDENT VERIFICATION
    let verified = true;
    let verificationNote = "no_verifier";
    const verifyFn = verifier || this.toolRegistry.getVerifier(def.id);
    if (typeof verifyFn === "function") {
      const check = await verifyFn({
        toolId: def.id,
        params,
        output: sanitizedOutput,
      });
      verified = check === true || check?.ok === true;
      verificationNote = check?.reason || (verified ? "verified" : "failed");
      if (!verified) {
        this.eventBus?.emit(
          "verification.failed",
          {
            taskId,
            toolId: def.id,
            reason: verificationNote,
            permission: permId,
          },
          { source: "ExecutionService" },
        );
        throw Error(
          `Independent verification failed for "${def.id}": ${verificationNote}`,
        );
      }
    }

    // 9. AUDIT LOGGING
    this.eventBus?.emit(
      "action.completed",
      {
        taskId,
        agentId,
        toolId: def.id,
        risk,
        verified,
        durationMs: execResult.durationMs,
        permission: permId,
      },
      { source: "ExecutionService" },
    );

    return {
      ...execResult,
      output: sanitizedOutput,
      verified,
      verificationNote,
    };
  }
}

module.exports = { ExecutionService };
