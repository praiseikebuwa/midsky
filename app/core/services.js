const { MemoryStore } = require("../memory");
const { PersistentStore } = require("../persistent");
const { PluginHost } = require("../plugins");
const { SkillRegistry } = require("../skills");
const { IntegrationRegistry } = require("../integrations");

class TaskService {
  constructor({ userDataDir = null, eventBus = null } = {}) {
    this.store = userDataDir ? new PersistentStore(userDataDir) : null;
    this.eventBus = eventBus;
    this.activeTasks = new Map();
  }

  init() {
    if (!this.store) return { recovered: [] };
    const interrupted = this.store.listInterrupted?.() || [];
    for (const t of interrupted) {
      this.eventBus?.emit("task.interrupted", {
        taskId: t.id,
        action: t.objective || t.description || "Interrupted task",
        result: "awaiting_user_resume",
      });
    }
    return { interruptedCount: interrupted.length };
  }

  createTask(task) {
    const record = {
      id: task.id || `task_${Date.now()}`,
      objective: String(task.objective || ""),
      status: "pending",
      createdAt: Date.now(),
      ...task,
    };
    this.activeTasks.set(record.id, record);
    this.store?.saveTask?.(record);
    this.eventBus?.emit("task.created", {
      taskId: record.id,
      action: record.objective,
      result: "created",
    });
    return record;
  }

  startTask(taskId, { agentId = "" } = {}) {
    const t = this.activeTasks.get(taskId);
    if (t) {
      t.status = "running";
      t.startedAt = Date.now();
      this.store?.saveTask?.(t);
    }
    this.eventBus?.emit("task.started", {
      taskId,
      agentId,
      action: t?.objective || taskId,
      result: "running",
    });
    if (agentId) {
      this.eventBus?.emit("agent.assigned", {
        taskId,
        agentId,
        action: `Assigned ${agentId}`,
        result: "assigned",
      });
    }
  }

  cancelTask(taskId, reason = "User cancelled") {
    const t = this.activeTasks.get(taskId);
    if (t) {
      t.status = "cancelled";
      t.cancelledAt = Date.now();
      this.store?.saveTask?.(t);
    }
    this.eventBus?.emit("task.cancelled", {
      taskId,
      action: t?.objective || taskId,
      result: reason,
    });
  }

  health() {
    return {
      ok: true,
      activeCount: this.activeTasks.size,
      persistent: Boolean(this.store),
    };
  }

  shutdown() {
    this.activeTasks.clear();
  }
}

class MemoryService {
  constructor({ userDataDir = null, eventBus = null } = {}) {
    this.store = userDataDir ? new MemoryStore(userDataDir) : null;
    this.eventBus = eventBus;
  }

  init() {
    if (!this.store) return { count: 0 };
    return { count: this.store.list().length };
  }

  save(entry) {
    if (!this.store) throw Error("MemoryStore is not configured.");
    const saved = this.store.save(entry);
    this.eventBus?.emit("memory.saved", {
      category: saved.category,
      id: saved.id,
    });
    return saved;
  }

  search(query, opts) {
    if (!this.store) return [];
    return this.store.search(query, opts);
  }

  list(opts) {
    if (!this.store) return [];
    return this.store.list(opts);
  }

  remove(id) {
    if (!this.store) return false;
    return this.store.remove(id);
  }

  health() {
    return {
      ok: Boolean(this.store),
      entries: this.store ? this.store.list().length : 0,
    };
  }

  shutdown() {}
}

class IntegrationService {
  constructor({
    integrationRegistry = null,
    emailAssistant = null,
    calendarAssistant = null,
    eventBus = null,
  } = {}) {
    this.registry = integrationRegistry || new IntegrationRegistry();
    this.email = emailAssistant || null;
    this.calendar = calendarAssistant || null;
    this.eventBus = eventBus;
  }

  init() {
    return {
      available:
        this.registry.listAvailable?.().length ??
        this.registry.listConnected().length,
      connected: this.registry.listConnected().length,
    };
  }

  connect(id, opts) {
    const res = this.registry.connect(id, opts);
    this.eventBus?.emit("integration.connected", {
      action: `Connected ${id}`,
      result: "connected",
      permission: "external_integrations",
    });
    return res;
  }

  disconnect(id) {
    const res = this.registry.disconnect(id);
    this.eventBus?.emit("integration.disconnected", {
      action: `Disconnected ${id}`,
      result: "disconnected",
      permission: "external_integrations",
    });
    return res;
  }

  health() {
    return {
      ok: true,
      connected: this.registry.listConnected().map((c) => c.id),
    };
  }

  shutdown() {
    for (const c of this.registry.listConnected()) {
      try {
        this.registry.disconnect(c.id);
      } catch {}
    }
  }
}

class PluginService {
  constructor({ pluginHost = null, eventBus = null } = {}) {
    this.host = pluginHost || new PluginHost();
    this.eventBus = eventBus;
  }

  init() {
    return { count: this.host.plugins.size };
  }

  list() {
    return [...this.host.plugins.values()];
  }

  health() {
    return { ok: true, installed: this.host.plugins.size };
  }

  shutdown() {
    for (const p of this.host.plugins.values()) {
      try {
        this.host.disable?.(p.manifest?.name || p.id);
      } catch {}
    }
  }
}

class SkillService {
  constructor({ userDataDir = null, eventBus = null } = {}) {
    this.registry = userDataDir ? new SkillRegistry(userDataDir) : null;
    this.eventBus = eventBus;
  }

  init() {
    return { count: this.registry ? this.registry.list().length : 0 };
  }

  list() {
    return this.registry ? this.registry.list() : [];
  }

  health() {
    return {
      ok: Boolean(this.registry),
      installed: this.registry ? this.registry.list().length : 0,
    };
  }

  shutdown() {}
}

module.exports = {
  TaskService,
  MemoryService,
  IntegrationService,
  PluginService,
  SkillService,
};
