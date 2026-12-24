const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

class PersistentStore {
  constructor(directory, { filename = "persistent-tasks.json" } = {}) {
    this.file = path.join(directory, filename);
  }

  load() {
    if (!fs.existsSync(this.file)) return { jobs: {} };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (
        data &&
        typeof data === "object" &&
        data.jobs &&
        !Array.isArray(data.jobs)
      )
        return data;
    } catch {}
    return { jobs: {} };
  }

  save(data) {
    const dir = path.dirname(this.file);
    fs.mkdirSync(dir, { recursive: true });
    const next = this.file + "." + randomUUID();
    try {
      fs.writeFileSync(next, JSON.stringify(data, null, 2), {
        mode: 0o600,
        flag: "wx",
      });
      fs.renameSync(next, this.file);
    } finally {
      fs.rmSync(next, { force: true });
    }
  }

  createJob({
    id = randomUUID().slice(0, 8),
    objective,
    tasks,
    owner,
    ttlMs = DEFAULT_TTL_MS,
    now = Date.now(),
  }) {
    const data = this.load();
    const job = {
      id,
      objective: String(objective || "").trim(),
      status: "running",
      owner: {
        pid: owner?.pid ?? process.pid,
        sessionId: owner?.sessionId ?? randomUUID(),
        startedAt: now,
      },
      createdAt: now,
      updatedAt: now,
      expiresAt: now + ttlMs,
      tasks: tasks.map((t) => ({
        id: String(t.id),
        description: String(t.description || ""),
        dependencies: Array.isArray(t.dependencies) ? [...t.dependencies] : [],
        risk: t.risk || "low",
        mutates:
          Boolean(t.mutates) || ["medium", "high", "critical"].includes(t.risk),
        actionKind: t.actionKind || "general", // e.g. files, message, form, purchase, settings
        status: "pending",
        checkpoint: null,
        attempts: 0,
        maxRetries: Number.isInteger(t.maxRetries) ? t.maxRetries : 2,
        error: null,
        result: null,
      })),
      history: [
        { taskId: null, event: "created", detail: objective, timestamp: now },
      ],
      logs: [
        {
          level: "info",
          taskId: null,
          message: "Job created.",
          timestamp: now,
        },
      ],
    };
    data.jobs[id] = job;
    this.save(data);
    return job;
  }

  getJob(jobId) {
    return this.load().jobs[jobId] ?? null;
  }

  listJobs() {
    return Object.values(this.load().jobs);
  }

  updateJob(jobId, updater, now = Date.now()) {
    const data = this.load();
    const job = data.jobs[jobId];
    if (!job) return null;
    updater(job, now);
    job.updatedAt = now;
    this.save(data);
    return job;
  }

  appendLog(
    jobId,
    { level = "info", taskId = null, message },
    now = Date.now(),
  ) {
    return this.updateJob(
      jobId,
      (job) => {
        job.logs.push({
          level,
          taskId,
          message: String(message),
          timestamp: now,
        });
        if (job.logs.length > 200) job.logs.shift();
      },
      now,
    );
  }

  recordHistory(
    jobId,
    { taskId = null, event, detail = "" },
    now = Date.now(),
  ) {
    return this.updateJob(
      jobId,
      (job) => {
        job.history.push({
          taskId,
          event,
          detail: String(detail),
          timestamp: now,
        });
        if (job.history.length > 200) job.history.shift();
      },
      now,
    );
  }

  saveCheckpoint(jobId, taskId, checkpoint, now = Date.now()) {
    return this.updateJob(
      jobId,
      (job) => {
        const task = job.tasks.find((t) => t.id === taskId);
        if (!task) return;
        task.checkpoint = { ...checkpoint, savedAt: now };
        job.history.push({
          taskId,
          event: "checkpoint",
          detail: checkpoint.summary || "Saved checkpoint",
          timestamp: now,
        });
      },
      now,
    );
  }

  expireJobs(now = Date.now()) {
    const data = this.load();
    const expired = [];
    for (const job of Object.values(data.jobs)) {
      if (
        !["completed", "cancelled", "failed", "expired"].includes(job.status) &&
        now >= job.expiresAt
      ) {
        job.status = "expired";
        job.updatedAt = now;
        job.logs.push({
          level: "warn",
          taskId: null,
          message: "Job expired.",
          timestamp: now,
        });
        expired.push(job.id);
      }
    }
    if (expired.length) this.save(data);
    return expired;
  }
}

module.exports = { PersistentStore, DEFAULT_TTL_MS };
