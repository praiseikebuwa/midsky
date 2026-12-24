const path = require("node:path");
const { listAgents } = require("../multi-agent");
const { INTEGRATION_CATALOG } = require("../integrations");
const { DOCUMENT_TEMPLATES } = require("../studio");
const { listTemplates } = require("../templates");
const { loadWorkflows } = require("../workflows");
const {
  detectRepeatedSequences,
  exportLearnedWorkflowBundle,
} = require("../workflow-learning");

function buildWorkspaceSnapshot(deps) {
  const core = deps.getCore();
  const config = deps.getConfig();
  const userDataDir = deps.getUserDataDir();

  const tasks =
    deps
      .getProductivityAgent()
      ?.prioritizeTasks?.()
      .map((t) => ({
        id: t.id,
        name: t.title,
        status: t.completed ? "done" : t.priority || "pending",
        priority: t.priority || "normal",
        dueAt: t.dueAt || null,
        progress: t.completed ? 100 : 0,
        agent: "Supervisor",
      })) || [];

  const persistentTasks =
    core.taskService?.store?.list?.()?.map((t) => ({
      id: t.id,
      name: t.objective || t.description || t.id,
      status: t.status || "pending",
      priority: t.priority || "normal",
      progress:
        t.status === "completed" ? 100 : t.status === "running" ? 50 : 0,
      agent: t.agent || "Orchestrator",
      interrupted: t.status === "interrupted",
    })) || [];

  const timelineEvents = deps.getTimeline()?.query?.({}) || [];
  const conversations = timelineEvents
    .filter((e) => e.type === "user_request" || e.type === "task_result")
    .slice(-20);

  const memoryEntries = deps.getMemoryStore()?.list?.() || [];
  const kb = deps.getKnowledgeBase();
  const kbCollections = kb?.listCollections?.() || [];
  const kbDocs = kb?.listDocuments?.() || [];
  const desktopSearch = deps.getDesktopSearch();
  const searchFolders = desktopSearch?.getFolders?.() || [];

  const workflows = (() => {
    try {
      return Object.entries(loadWorkflows(userDataDir) || {}).map(
        ([name, steps]) => ({
          name,
          steps: Array.isArray(steps) ? steps : [],
        }),
      );
    } catch {
      return [];
    }
  })();

  const connectedList = deps.integrationRegistry?.listConnected?.() || [];
  const connectedIds = new Set(connectedList.map((c) => c.id));
  const integrations = Object.values(INTEGRATION_CATALOG).map((item) => ({
    id: item.id,
    name: item.name,
    authMethod: item.authMethod,
    requiredPermissions: item.requiredPermissions,
    connected: connectedIds.has(item.id),
  }));

  const permissions = core.permissionService.list();
  const board = deps.getLastBoardState?.() || null;
  const studioDoc = deps.getStudioDoc?.() || null;
  const researchReport = deps.getLastResearchReport?.() || null;
  const browserTabs = deps.browserSessions?.list?.() || [];
  const notifications = core.eventBus
    .history({ limit: 50 })
    .filter((e) =>
      [
        "approval.requested",
        "verification.failed",
        "task.cancelled",
        "task.interrupted",
        "integration.disconnected",
        "action.completed",
      ].includes(e.type),
    )
    .slice(-15)
    .reverse();

  return {
    provider: deps.getProvider() || "none",
    model: config.model || "default",
    activeTask: deps.getBusy() ? deps.getDoingNow() || "Working…" : "Idle",
    busy: Boolean(deps.getBusy()),
    voice: Boolean(deps.getVoice()),
    privacyMode: Boolean(config.privacyMode),
    permissionsOk: !config.privacyMode,
    settings: deps.getSettings?.() || {},
    agents: listAgents().map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      allowedTools: a.allowedTools || [],
      active: Boolean(board?.agents?.find((ba) => ba.id === a.id && ba.active)),
    })),
    board,
    tasks: [...persistentTasks, ...tasks],
    conversations,
    browser: { tabs: browserTabs },
    coding: {
      rootDir: deps.getCodingRoot?.() || "",
      project: deps.getCodingProject?.() || null,
    },
    files: {
      folders: searchFolders,
      recentFiles: [],
    },
    studio: {
      doc: studioDoc,
      templates: Object.keys(DOCUMENT_TEMPLATES || {}),
    },
    research: {
      lastReport: researchReport,
    },
    blender: {
      installed: Boolean(core.blenderService?.info?.installed),
      version: core.blenderService?.info?.version || null,
      lastPreview: core.blenderService?.lastPreview || null,
    },
    intelligence: {
      projects: core.projectBrain?.listProjects?.() || [],
      graph: {
        summary: core.knowledgeGraph?.summarize?.() || {
          nodeCount: 0,
          edgeCount: 0,
        },
        nodes: core.knowledgeGraph
          ? [...core.knowledgeGraph.nodes.values()].slice(0, 60)
          : [],
        edges: core.knowledgeGraph
          ? core.knowledgeGraph.edges.slice(0, 80)
          : [],
      },
      replays: core.taskReplay?.list?.({ limit: 30 }) || [],
      analytics: core.agentAnalytics?.summarize?.() || {
        totalTasks: 0,
        completedTasks: 0,
        failedTasks: 0,
        cancelledTasks: 0,
        completionRate: 0,
        avgDurationMs: 0,
        verificationFailures: 0,
        approvalRequests: 0,
        toolUsage: {},
      },
      proactive: core.proactiveIntelligence?.evaluate?.() || [],
    },
    workflows: {
      saved: workflows,
      templates: listTemplates(),
      suggestions: detectRepeatedSequences(timelineEvents),
    },
    memory: memoryEntries,
    kb: {
      collections: kbCollections,
      documents: kbDocs,
    },
    apps: {
      customApps: config.customApps || {},
    },
    integrations,
    security: {
      permissions,
      permissionProfile: core.profileManager?.snapshot?.() || {
        profile: "standard",
      },
      approvalHistory: core.permissionService.center.approvalHistory.slice(-20),
      auditLogs: core.permissionService.center.auditLogs.slice(-30),
    },
    notifications,
    timeline: timelineEvents.slice(-50),
  };
}

function searchWorkspaceSources(deps, { query = "", source = "all" } = {}) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q) return [];
  const results = [];
  const push = (src, title, detail, section) => {
    results.push({
      source: src,
      title: String(title),
      detail: String(detail || ""),
      section,
    });
  };

  if (source === "all" || source === "memories") {
    for (const m of deps.getMemoryStore()?.search?.(q) || []) {
      push("memory", m.category || "Memory", m.content, "memory");
    }
  }
  if (source === "all" || source === "kb") {
    for (const d of deps.getKnowledgeBase()?.search?.(q) || []) {
      push("kb", d.title || d.path || "Document", d.snippet || "", "kb");
    }
  }
  if (source === "all" || source === "files") {
    for (const f of deps.getDesktopSearch()?.search?.(q) || []) {
      push(
        "files",
        path.basename(f.path || f.name || "File"),
        f.path || "",
        "files",
      );
    }
  }
  if (source === "all" || source === "activity" || source === "conversations") {
    for (const e of deps.getTimeline()?.query?.({ search: q }) || []) {
      push(
        e.type === "user_request" ? "conversations" : "activity",
        e.action,
        `${e.component} · ${e.result}`,
        e.type === "user_request" ? "chat" : "activity",
      );
    }
  }
  if (source === "all" || source === "tasks") {
    for (const t of deps.getProductivityAgent()?.prioritizeTasks?.() || []) {
      if (
        String(t.title || "")
          .toLowerCase()
          .includes(q)
      ) {
        push("tasks", t.title, t.completed ? "Completed" : t.priority, "tasks");
      }
    }
  }
  if (source === "all" || source === "workflows") {
    const wf = loadWorkflows(deps.getUserDataDir()) || {};
    for (const [name, steps] of Object.entries(wf)) {
      if (name.toLowerCase().includes(q)) {
        push("workflows", name, `${steps.length} steps`, "workflows");
      }
    }
  }
  return results.slice(0, 40);
}

async function executeWorkspaceAction(deps, { action, payload = {} } = {}) {
  const core = deps.getCore();
  switch (action) {
    case "window.open": {
      if (payload.target === "coding") deps.openCodingWindow?.();
      else if (payload.target === "memory") deps.openMemoryWindow?.();
      else if (payload.target === "agentBoard") deps.openAgentBoard?.();
      else if (payload.target === "studio") deps.openStudioWindow?.();
      else if (payload.target === "bar") deps.showBar?.();
      return { ok: true };
    }
    case "agent.control": {
      if (payload.control === "pause") {
        deps.getActiveAgent?.()?.pause?.();
        deps.getActiveSupervisor?.()?.pause?.();
      } else if (payload.control === "resume") {
        deps.getActiveAgent?.()?.resume?.();
        deps.getActiveSupervisor?.()?.resume?.();
      } else if (payload.control === "stop") {
        deps.stop?.("Stopped from Workspace.");
      }
      return { ok: true };
    }
    case "task.create": {
      const title = String(payload.title || "").trim();
      if (!title) throw Error("Task title is required.");
      const created = deps.getProductivityAgent()?.createTask?.({
        title,
        priority: payload.priority || "medium",
      });
      core.taskService.createTask({ objective: title });
      return { ok: true, task: created };
    }
    case "task.complete": {
      deps.getProductivityAgent()?.completeTask?.(payload.id, {
        evidence: "Marked complete by user in Workspace",
      });
      return { ok: true };
    }
    case "memory.save": {
      const content = String(payload.content || "").trim();
      if (!content) throw Error("Memory content is required.");
      const saved = deps.getMemoryStore()?.save?.({
        category: payload.category || "user_preferences",
        content,
        approved: true,
      });
      return { ok: true, entry: saved };
    }
    case "memory.remove": {
      deps.getMemoryStore()?.remove?.(payload.id);
      return { ok: true };
    }
    case "security.togglePerm": {
      const updated = core.permissionService.setPermission(
        payload.id,
        Boolean(payload.enabled),
      );
      return { ok: true, permission: updated };
    }
    case "security.setProfile": {
      const next = core.authorizationService.setProfile(payload.profile);
      deps.changeSetting?.("permissionProfile", next);
      return { ok: true, profile: next };
    }
    case "security.revokeExternal": {
      core.permissionService.revokeAllExternal();
      return { ok: true };
    }
    case "integrations.connect": {
      const res = core.integrationService.connect({
        connectorId: payload.id,
        approved: true,
      });
      return { ok: true, integration: res };
    }
    case "integrations.disconnect": {
      core.integrationService.disconnect(payload.id);
      return { ok: true };
    }
    case "settings.set": {
      deps.changeSetting?.(payload.name, payload.value);
      return { ok: true };
    }
    case "command.run": {
      const text = String(payload.text || "").trim();
      if (!text) throw Error("Command text is required.");
      void deps.run?.(text);
      return { ok: true };
    }
    case "intelligence.indexProject": {
      const rootDir = String(payload.rootDir || "").trim();
      if (!rootDir) throw Error("Project directory is required.");
      const proj = await core.projectBrain.indexProject(rootDir, {
        description: payload.description || "",
      });
      core.knowledgeGraph.upsertNode({
        id: `proj:${proj.name}`,
        type: "project",
        label: proj.name,
        metadata: { rootDir: proj.rootDir },
      });
      return { ok: true, project: proj };
    }
    case "intelligence.neighbors": {
      const nodeId = String(payload.nodeId || "").trim();
      if (!nodeId) return { neighbors: [] };
      return { neighbors: core.knowledgeGraph.neighbors(nodeId) };
    }
    case "intelligence.runSuggestion": {
      if (payload.approved !== true) {
        throw Error("Proactive suggestion requires explicit user approval.");
      }
      if (payload.type === "test_failure" && payload.rootDir) {
        void deps.run?.(
          `inspect project ${payload.rootDir} and explain test failures`,
        );
      } else if (payload.type === "interrupted_task" && payload.taskId) {
        void deps.run?.(`agent resume`);
      }
      return { ok: true };
    }
    case "workflows.exportLearned": {
      const bundle = exportLearnedWorkflowBundle({
        name: payload.name,
        steps: payload.steps,
      });
      return { ok: true, bundle };
    }
    default:
      throw Error(`Unsupported workspace action: ${action}`);
  }
}

function registerWorkspaceIpc({
  ipcMain,
  ipcSecurity,
  isWorkspaceSender,
  deps,
}) {
  ipcSecurity.registerHandle(
    ipcMain,
    "workspace:snapshot",
    { allow: isWorkspaceSender, maxBytes: 4096 },
    () => buildWorkspaceSnapshot(deps),
  );

  ipcSecurity.registerHandle(
    ipcMain,
    "workspace:search",
    { allow: isWorkspaceSender, maxBytes: 4096 },
    (_event, query, source) => searchWorkspaceSources(deps, { query, source }),
  );

  ipcSecurity.registerHandle(
    ipcMain,
    "workspace:action",
    { allow: isWorkspaceSender, maxBytes: 64 * 1024 },
    (_event, action, payload) =>
      executeWorkspaceAction(deps, { action, payload }),
  );
}

module.exports = {
  buildWorkspaceSnapshot,
  searchWorkspaceSources,
  executeWorkspaceAction,
  registerWorkspaceIpc,
};
