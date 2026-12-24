class BoundedLruCache {
  constructor({ maxEntries = 100, ttlMs = 60_000 } = {}) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.map = new Map();
  }

  get(key, now = Date.now()) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (now > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value, now = Date.now()) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: now + this.ttlMs });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }

  clear() {
    this.map.clear();
  }
}

class AsyncTaskQueue {
  constructor({ concurrency = 2, defaultTimeoutMs = 15_000 } = {}) {
    this.concurrency = Math.max(1, concurrency);
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.active = 0;
    this.queue = [];
  }

  enqueue(fn, { timeoutMs = this.defaultTimeoutMs, signal = null } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(Error("Task cancelled."));
      this.queue.push({ fn, timeoutMs, signal, resolve, reject });
      this._drain();
    });
  }

  _drain() {
    while (this.active < this.concurrency && this.queue.length) {
      const job = this.queue.shift();
      if (job.signal?.aborted) {
        job.reject(Error("Task cancelled."));
        continue;
      }
      this.active++;
      const ctrl = new AbortController();
      const timer = setTimeout(
        () => ctrl.abort(Error("Task timed out.")),
        job.timeoutMs,
      );
      Promise.resolve()
        .then(() => job.fn(ctrl.signal))
        .then(job.resolve, job.reject)
        .finally(() => {
          clearTimeout(timer);
          this.active--;
          this._drain();
        });
    }
  }
}

class ModelLifecycleManager {
  constructor({ idleUnloadMs = 120_000 } = {}) {
    this.idleUnloadMs = idleUnloadMs;
    this.models = new Map();
  }

  register(id, { load, unload }) {
    this.models.set(id, {
      id,
      load,
      unload,
      instance: null,
      lastUsedAt: 0,
    });
  }

  async acquire(id, now = Date.now()) {
    const m = this.models.get(id);
    if (!m) throw Error(`Unknown model: ${id}`);
    if (!m.instance) {
      m.instance = await m.load();
    }
    m.lastUsedAt = now;
    return m.instance;
  }

  async sweepIdle(now = Date.now()) {
    const unloaded = [];
    for (const m of this.models.values()) {
      if (m.instance && now - m.lastUsedAt >= this.idleUnloadMs) {
        await m.unload?.(m.instance);
        m.instance = null;
        unloaded.push(m.id);
      }
    }
    return unloaded;
  }
}

module.exports = { BoundedLruCache, AsyncTaskQueue, ModelLifecycleManager };
