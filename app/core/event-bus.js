const { randomUUID } = require("node:crypto");
const { sanitizeOutput } = require("../security");

class EventBus {
  #listeners = new Map();
  #history = [];
  #maxHistory;

  constructor({ maxHistory = 300 } = {}) {
    this.#maxHistory = Math.max(10, Number(maxHistory) || 300);
  }

  on(type, handler) {
    if (!type || typeof handler !== "function") {
      throw Error("EventBus.on requires an event type and handler function.");
    }
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(handler);
    return () => this.off(type, handler);
  }

  once(type, handler) {
    const off = this.on(type, (evt) => {
      off();
      return handler(evt);
    });
    return off;
  }

  off(type, handler) {
    this.#listeners.get(type)?.delete(handler);
  }

  emit(type, payload = {}, { source = "system" } = {}) {
    if (!type || typeof type !== "string") {
      throw Error("EventBus.emit requires a string event type.");
    }
    const event = Object.freeze({
      id: randomUUID().slice(0, 12),
      type,
      source: String(source || "system"),
      timestamp: Date.now(),
      payload: sanitizeOutput(payload),
    });

    this.#history.push(event);
    if (this.#history.length > this.#maxHistory) {
      this.#history.splice(0, this.#history.length - this.#maxHistory);
    }

    const targets = [
      ...(this.#listeners.get(type) || []),
      ...(this.#listeners.get("*") || []),
    ];
    for (const fn of targets) {
      try {
        fn(event);
      } catch {
        // Isolate subscriber errors so one listener never breaks the bus.
      }
    }
    return event;
  }

  history({ type = "", limit = 100 } = {}) {
    const filtered = type
      ? this.#history.filter((e) => e.type === type)
      : this.#history;
    return filtered.slice(-Math.max(1, Number(limit) || 100));
  }

  clear() {
    this.#history.length = 0;
  }
}

module.exports = { EventBus };
