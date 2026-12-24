const {
  PermissionCenter,
  validateUntrustedInput,
  sanitizeOutput,
} = require("../security");

const TOOL_CATEGORIES = Object.freeze([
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
  "integrations",
  "workflows",
]);

function validateSchema(params, schema = {}) {
  for (const [key, spec] of Object.entries(schema)) {
    const optional = String(spec).endsWith("?");
    const expected = String(spec).replace(/\?$/, "");
    if (params[key] === undefined) {
      if (!optional) throw Error(`Missing required parameter "${key}".`);
    } else if (typeof params[key] !== expected) {
      throw Error(`Parameter "${key}" must be of type ${expected}.`);
    }
  }
}

class ToolRegistry {
  #handlers = new Map();
  #verifiers = new Map();

  constructor({ permissionCenter = new PermissionCenter() } = {}) {
    this.permissionCenter = permissionCenter;
    this.definitions = new Map();
  }

  register({
    id,
    name,
    category,
    description,
    inputSchema = {},
    outputSchema = {},
    permissions = [],
    risk = "LOW",
    timeoutMs = 15_000,
    verification = null,
    audit = null,
    handler,
  }) {
    if (!id || !/^[a-z][a-z0-9._-]{1,63}$/.test(id))
      throw Error(`Invalid tool ID: ${id}`);
    if (!TOOL_CATEGORIES.includes(category))
      throw Error(`Invalid tool category: ${category}`);
    if (typeof handler !== "function")
      throw Error(`Tool "${id}" requires a handler function.`);

    this.#handlers.set(id, handler);
    if (typeof verification === "function") {
      this.#verifiers.set(id, verification);
    } else if (verification && typeof verification.verify === "function") {
      this.#verifiers.set(id, verification.verify);
    }
    const def = Object.freeze({
      id,
      name: String(name || id),
      category,
      description: String(description || ""),
      inputSchema: { ...inputSchema },
      outputSchema: { ...outputSchema },
      permissions: [...permissions],
      risk,
      timeoutMs: Number(timeoutMs) || 15_000,
      requiresVerification: Boolean(verification),
      audit: audit ? Object.freeze({ ...audit }) : Object.freeze({ category }),
    });
    this.definitions.set(id, def);
    return def;
  }

  get(toolId) {
    return this.definitions.get(toolId) || null;
  }

  getVerifier(toolId) {
    return this.#verifiers.get(toolId) || null;
  }

  // Expose metadata only — never internal handler functions.
  discover({ category = "", permission = "" } = {}) {
    return [...this.definitions.values()].filter((d) => {
      if (category && d.category !== category) return false;
      if (permission && !d.permissions.includes(permission)) return false;
      return true;
    });
  }

  async invoke({ toolId, params = {}, approval = null, session = null }) {
    const def = this.definitions.get(toolId);
    const handler = this.#handlers.get(toolId);
    if (!def || !handler) throw Error(`Unknown tool: ${toolId}`);

    validateUntrustedInput(params);
    validateSchema(params, def.inputSchema);

    const permId = def.permissions[0] || "application_access";
    this.permissionCenter.authorizeToolCall({
      permissionId: permId,
      tool: def.id,
      action: def.risk === "HIGH" ? "delete" : def.name,
      params,
      approval,
      session,
    });

    const controller = new AbortController();
    const onAbort = () => controller.abort(session?.signal?.reason);
    session?.signal?.addEventListener?.("abort", onAbort, { once: true });

    const started = performance.now();
    let timer;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort(Error(`Tool "${toolId}" timed out.`));
          reject(Error(`Tool "${toolId}" timed out after ${def.timeoutMs}ms.`));
        }, def.timeoutMs);
      });
      const rawOut = await Promise.race([
        handler(params, { signal: controller.signal }),
        timeoutPromise,
      ]);
      const output = sanitizeOutput(rawOut);
      return {
        toolId: def.id,
        category: def.category,
        risk: def.risk,
        durationMs: Number((performance.now() - started).toFixed(2)),
        output,
      };
    } finally {
      clearTimeout(timer);
      session?.signal?.removeEventListener?.("abort", onAbort);
    }
  }
}

module.exports = {
  ToolRegistry,
  CentralToolRegistry: ToolRegistry,
  TOOL_CATEGORIES,
  validateSchema,
};
