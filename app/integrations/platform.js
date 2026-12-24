const INTEGRATION_CATALOG = Object.freeze({
  google_drive: {
    id: "google_drive",
    name: "Google Drive",
    authMethod: "oauth2",
    requiredPermissions: ["drive.readonly"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_files: {
        inputSchema: { query: "string?" },
        outputSchema: { files: "array" },
        requiresApproval: false,
      },
      upload_file: {
        inputSchema: { name: "string", content: "string" },
        outputSchema: { fileId: "string" },
        requiresApproval: true,
      },
    },
  },
  google_calendar: {
    id: "google_calendar",
    name: "Google Calendar",
    authMethod: "oauth2",
    requiredPermissions: ["calendar.readonly"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_events: {
        inputSchema: { timeMin: "string?" },
        outputSchema: { events: "array" },
        requiresApproval: false,
      },
      create_event: {
        inputSchema: { title: "string", start: "string", end: "string" },
        outputSchema: { eventId: "string" },
        requiresApproval: true,
      },
    },
  },
  gmail: {
    id: "gmail",
    name: "Gmail",
    authMethod: "oauth2",
    requiredPermissions: ["gmail.readonly"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      search_messages: {
        inputSchema: { query: "string?" },
        outputSchema: { messages: "array" },
        requiresApproval: false,
      },
      send_message: {
        inputSchema: { to: "string", subject: "string", body: "string" },
        outputSchema: { id: "string" },
        requiresApproval: true,
      },
    },
  },
  outlook: {
    id: "outlook",
    name: "Microsoft Outlook",
    authMethod: "oauth2",
    requiredPermissions: ["Mail.Read"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_messages: {
        inputSchema: { query: "string?" },
        outputSchema: { messages: "array" },
        requiresApproval: false,
      },
      send_mail: {
        inputSchema: { to: "string", subject: "string", body: "string" },
        outputSchema: { sent: "boolean" },
        requiresApproval: true,
      },
    },
  },
  onedrive: {
    id: "onedrive",
    name: "Microsoft OneDrive",
    authMethod: "oauth2",
    requiredPermissions: ["Files.Read"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_items: {
        inputSchema: { path: "string?" },
        outputSchema: { items: "array" },
        requiresApproval: false,
      },
    },
  },
  dropbox: {
    id: "dropbox",
    name: "Dropbox",
    authMethod: "oauth2",
    requiredPermissions: ["files.metadata.read"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_folder: {
        inputSchema: { path: "string?" },
        outputSchema: { entries: "array" },
        requiresApproval: false,
      },
    },
  },
  github: {
    id: "github",
    name: "GitHub",
    authMethod: "oauth2",
    requiredPermissions: ["read:user", "repo:status"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      inspect_repo: {
        inputSchema: { owner: "string", repo: "string" },
        outputSchema: { repo: "object" },
        requiresApproval: false,
      },
      merge_pr: {
        inputSchema: { owner: "string", repo: "string", pullNumber: "number" },
        outputSchema: { merged: "boolean" },
        requiresApproval: true,
      },
    },
  },
  gitlab: {
    id: "gitlab",
    name: "GitLab",
    authMethod: "oauth2",
    requiredPermissions: ["read_api"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      inspect_project: {
        inputSchema: { projectId: "string" },
        outputSchema: { project: "object" },
        requiresApproval: false,
      },
    },
  },
  slack: {
    id: "slack",
    name: "Slack",
    authMethod: "oauth2",
    requiredPermissions: ["channels:history"],
    rateLimit: { maxPerMinute: 50 },
    actions: {
      list_messages: {
        inputSchema: { channel: "string" },
        outputSchema: { messages: "array" },
        requiresApproval: false,
      },
      post_message: {
        inputSchema: { channel: "string", text: "string" },
        outputSchema: { ts: "string" },
        requiresApproval: true,
      },
    },
  },
  discord: {
    id: "discord",
    name: "Discord",
    authMethod: "oauth2",
    requiredPermissions: ["identify"],
    rateLimit: { maxPerMinute: 50 },
    actions: {
      list_guilds: {
        inputSchema: {},
        outputSchema: { guilds: "array" },
        requiresApproval: false,
      },
    },
  },
  notion: {
    id: "notion",
    name: "Notion",
    authMethod: "oauth2",
    requiredPermissions: ["read_content"],
    rateLimit: { maxPerMinute: 30 },
    actions: {
      search_pages: {
        inputSchema: { query: "string?" },
        outputSchema: { results: "array" },
        requiresApproval: false,
      },
    },
  },
  trello: {
    id: "trello",
    name: "Trello",
    authMethod: "oauth2",
    requiredPermissions: ["read"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_boards: {
        inputSchema: {},
        outputSchema: { boards: "array" },
        requiresApproval: false,
      },
    },
  },
  jira: {
    id: "jira",
    name: "Jira",
    authMethod: "oauth2",
    requiredPermissions: ["read:jira-work"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      search_issues: {
        inputSchema: { jql: "string?" },
        outputSchema: { issues: "array" },
        requiresApproval: false,
      },
    },
  },
  linear: {
    id: "linear",
    name: "Linear",
    authMethod: "oauth2",
    requiredPermissions: ["read"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_issues: {
        inputSchema: { query: "string?" },
        outputSchema: { issues: "array" },
        requiresApproval: false,
      },
    },
  },
  spotify: {
    id: "spotify",
    name: "Spotify",
    authMethod: "oauth2",
    requiredPermissions: ["user-read-playback-state"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      current_track: {
        inputSchema: {},
        outputSchema: { track: "object" },
        requiresApproval: false,
      },
    },
  },
  google_tasks: {
    id: "google_tasks",
    name: "Google Tasks",
    authMethod: "oauth2",
    requiredPermissions: ["tasks.readonly"],
    rateLimit: { maxPerMinute: 60 },
    actions: {
      list_tasks: {
        inputSchema: {},
        outputSchema: { tasks: "array" },
        requiresApproval: false,
      },
    },
  },
  microsoft_teams: {
    id: "microsoft_teams",
    name: "Microsoft Teams",
    authMethod: "oauth2",
    requiredPermissions: ["Chat.Read"],
    rateLimit: { maxPerMinute: 50 },
    actions: {
      list_chats: {
        inputSchema: {},
        outputSchema: { chats: "array" },
        requiresApproval: false,
      },
    },
  },
});

class IntegrationRegistry {
  #secrets = new Map();
  #rateBuckets = new Map();

  constructor({ executors = {} } = {}) {
    this.executors = executors;
    this.connections = new Map();
  }

  connect({
    connectorId,
    token,
    refreshToken = null,
    expiresAt = null,
    authorized = false,
    onRefresh = null,
    onRevoke = null,
  }) {
    if (authorized !== true)
      throw Error("Connecting an integration requires explicit authorization.");
    const spec = INTEGRATION_CATALOG[connectorId];
    if (!spec) throw Error(`Unknown integration: ${connectorId}`);
    if (!token || typeof token !== "string")
      throw Error("Valid access token is required.");

    this.#secrets.set(connectorId, {
      token,
      refreshToken,
      expiresAt,
      onRefresh,
      onRevoke,
    });
    const meta = {
      id: spec.id,
      name: spec.name,
      authMethod: spec.authMethod,
      permissions: [...spec.requiredPermissions],
      connectedAt: Date.now(),
    };
    this.connections.set(connectorId, meta);
    return meta;
  }

  async disconnect(connectorId) {
    const sec = this.#secrets.get(connectorId);
    if (sec?.onRevoke) {
      await Promise.resolve(sec.onRevoke(sec.token)).catch(() => {});
    }
    this.#secrets.delete(connectorId);
    this.#rateBuckets.delete(connectorId);
    return this.connections.delete(connectorId);
  }

  listConnected() {
    return [...this.connections.values()];
  }

  _checkRateLimit(connectorId, maxPerMinute) {
    const now = Date.now();
    const calls = (this.#rateBuckets.get(connectorId) || []).filter(
      (ts) => now - ts < 60_000,
    );
    if (calls.length >= maxPerMinute) {
      throw Error(`Rate limit exceeded for ${connectorId}.`);
    }
    calls.push(now);
    this.#rateBuckets.set(connectorId, calls);
  }

  async execute({
    connectorId,
    action,
    params = {},
    approved = false,
    executor = null,
  }) {
    const spec = INTEGRATION_CATALOG[connectorId];
    if (!spec) throw Error(`Unknown integration: ${connectorId}`);
    if (!this.connections.has(connectorId))
      throw Error(`Integration ${connectorId} is not connected.`);
    const actionSpec = spec.actions[action];
    if (!actionSpec)
      throw Error(`Unknown action "${action}" for ${connectorId}.`);
    if (actionSpec.requiresApproval && approved !== true) {
      throw Error(
        `Action "${action}" on ${spec.name} requires explicit user approval.`,
      );
    }

    for (const [key, typeDesc] of Object.entries(
      actionSpec.inputSchema || {},
    )) {
      const optional = typeDesc.endsWith("?");
      const expected = typeDesc.replace(/\?$/, "");
      if (params[key] === undefined) {
        if (!optional) throw Error(`Missing required parameter "${key}".`);
      } else if (typeof params[key] !== expected) {
        throw Error(`Parameter "${key}" must be of type ${expected}.`);
      }
    }

    this._checkRateLimit(connectorId, spec.rateLimit?.maxPerMinute || 60);

    const sec = this.#secrets.get(connectorId);
    if (sec.expiresAt && Date.now() >= sec.expiresAt && sec.onRefresh) {
      const next = await sec.onRefresh(sec.refreshToken);
      if (next?.token) {
        sec.token = next.token;
        sec.expiresAt = next.expiresAt || null;
      }
    }

    const fn = executor || this.executors[connectorId];
    if (typeof fn !== "function") {
      return { connectorId, action, ok: true, simulated: true };
    }
    // Pass token only to the official API executor, never returning it to callers/AI.
    return fn({ action, params, token: sec.token });
  }
}

module.exports = { INTEGRATION_CATALOG, IntegrationRegistry };
