class ApplicationServiceRegistry {
  #services = new Map();

  register(
    name,
    instance,
    { dependencies = [], init = null, shutdown = null, health = null } = {},
  ) {
    if (!name || typeof name !== "string") {
      throw Error("Service name must be a non-empty string.");
    }
    if (this.#services.has(name)) {
      throw Error(`Service "${name}" is already registered.`);
    }
    if (!instance || typeof instance !== "object") {
      throw Error(`Service "${name}" requires an instance object.`);
    }
    const entry = {
      name,
      instance,
      dependencies: [...dependencies],
      init:
        init ||
        (typeof instance.init === "function" ? () => instance.init() : null),
      shutdown:
        shutdown ||
        (typeof instance.shutdown === "function"
          ? () => instance.shutdown()
          : null),
      health:
        health ||
        (typeof instance.health === "function"
          ? () => instance.health()
          : null),
      status: "registered", // registered | starting | running | stopping | stopped | error
      error: null,
      startedAt: null,
    };
    this.#services.set(name, entry);
    return instance;
  }

  has(name) {
    return this.#services.has(name);
  }

  get(name) {
    const entry = this.#services.get(name);
    if (!entry) throw Error(`Service "${name}" is not registered.`);
    return entry.instance;
  }

  getEntry(name) {
    return this.#services.get(name) || null;
  }

  list() {
    return [...this.#services.values()].map((e) => ({
      name: e.name,
      dependencies: [...e.dependencies],
      status: e.status,
      error: e.error ? e.error.message : null,
      startedAt: e.startedAt,
    }));
  }

  resolveOrder() {
    const visited = new Set();
    const visiting = new Set();
    const order = [];

    const visit = (name) => {
      if (visited.has(name)) return;
      if (visiting.has(name)) {
        throw Error(
          `Circular service dependency detected involving "${name}".`,
        );
      }
      const entry = this.#services.get(name);
      if (!entry) throw Error(`Unknown service dependency: "${name}".`);
      visiting.add(name);
      for (const dep of entry.dependencies) visit(dep);
      visiting.delete(name);
      visited.add(name);
      order.push(entry);
    };

    for (const name of this.#services.keys()) visit(name);
    return order;
  }
}

class ServiceLifecycleManager {
  constructor(registry, { eventBus = null } = {}) {
    this.registry = registry;
    this.eventBus = eventBus;
    this.initOrder = [];
  }

  async initAll() {
    const ordered = this.registry.resolveOrder();
    this.initOrder = ordered.map((e) => e.name);
    const results = [];
    for (const entry of ordered) {
      if (entry.status === "running") {
        results.push({ name: entry.name, status: "running" });
        continue;
      }
      entry.status = "starting";
      entry.error = null;
      try {
        if (entry.init) await entry.init(this.registry);
        entry.status = "running";
        entry.startedAt = Date.now();
        this.eventBus?.emit("service.started", { service: entry.name });
        results.push({ name: entry.name, status: "running" });
      } catch (err) {
        entry.status = "error";
        entry.error = err;
        this.eventBus?.emit("service.error", {
          service: entry.name,
          error: err.message,
        });
        throw err;
      }
    }
    return results;
  }

  async shutdownAll() {
    const ordered = this.registry.resolveOrder().reverse();
    const results = [];
    for (const entry of ordered) {
      if (entry.status === "stopped" || entry.status === "registered") {
        entry.status = "stopped";
        results.push({ name: entry.name, status: "stopped" });
        continue;
      }
      entry.status = "stopping";
      try {
        if (entry.shutdown) await entry.shutdown();
        entry.status = "stopped";
        this.eventBus?.emit("service.stopped", { service: entry.name });
        results.push({ name: entry.name, status: "stopped" });
      } catch (err) {
        entry.status = "error";
        entry.error = err;
        this.eventBus?.emit("service.error", {
          service: entry.name,
          phase: "shutdown",
          error: err.message,
        });
        results.push({ name: entry.name, status: "error", error: err.message });
      }
    }
    return results;
  }

  async health() {
    const report = {};
    for (const item of this.registry.list()) {
      const entry = this.registry.getEntry(item.name);
      let details = null;
      if (entry?.health && entry.status === "running") {
        try {
          details = await entry.health();
        } catch (err) {
          details = { ok: false, error: err.message };
        }
      }
      report[item.name] = {
        status: item.status,
        startedAt: item.startedAt,
        error: item.error,
        ...(details ? { details } : {}),
      };
    }
    return report;
  }
}

module.exports = { ApplicationServiceRegistry, ServiceLifecycleManager };
