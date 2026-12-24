const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");

const NETWORK_ERROR_RE =
  /ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed|network|socket hang up/i;

function isNetworkError(error) {
  const msg = `${error?.code || ""} ${error?.message || ""}`;
  return NETWORK_ERROR_RE.test(msg);
}

function canAutoResume(task) {
  if (task.mutates) return false;
  if (["medium", "high", "critical"].includes(task.risk)) return false;
  if (task.checkpoint?.uncertain) return false;
  return true;
}

function summarizeBeforeInterruption(job) {
  const completed = job.tasks
    .filter((t) => t.status === "completed")
    .map((t) => t.description);
  const interrupted = job.tasks
    .filter((t) => t.status === "interrupted")
    .map((t) =>
      t.checkpoint?.uncertain
        ? `${t.description} (result uncertain — will verify before acting)`
        : t.description,
    );
  const dangerous = job.tasks
    .filter(
      (t) =>
        ["pending", "interrupted", "paused"].includes(t.status) &&
        !canAutoResume(t),
    )
    .map((t) => `${t.description} [${t.actionKind}, risk: ${t.risk}]`);

  return {
    jobId: job.id,
    objective: job.objective,
    status: job.status,
    completed,
    interrupted,
    requiresApprovalFor: dangerous,
    lastHistory: job.history.slice(-5),
  };
}

class PersistentRunner {
  constructor({
    store,
    sessionId = randomUUID(),
    now = () => Date.now(),
    backoffMs = 50,
  }) {
    this.store = store;
    this.sessionId = sessionId;
    this.now = now;
    this.backoffMs = backoffMs;
    this.activeControllers = new Map();
  }

  inspectInterrupted() {
    this.store.expireJobs(this.now());
    const data = this.store.load();
    const summaries = [];
    let changed = false;

    for (const job of Object.values(data.jobs)) {
      const foreignOwner =
        job.owner?.sessionId !== this.sessionId ||
        job.owner?.pid !== process.pid;
      if (foreignOwner && ["running", "paused"].includes(job.status)) {
        job.status = "interrupted";
        job.updatedAt = this.now();
        for (const task of job.tasks) {
          if (task.status === "running") {
            task.status = "interrupted";
            // Never assume an in-flight action succeeded or failed without verifying.
            task.checkpoint = { ...(task.checkpoint || {}), uncertain: true };
          }
        }
        job.logs.push({
          level: "warn",
          taskId: null,
          message: "Identified interrupted job on restart.",
          timestamp: this.now(),
        });
        changed = true;
        summaries.push(summarizeBeforeInterruption(job));
      } else if (job.status === "interrupted") {
        summaries.push(summarizeBeforeInterruption(job));
      }
    }

    if (changed) this.store.save(data);
    return summaries;
  }

  pauseJob(jobId) {
    const controller = this.activeControllers.get(jobId);
    controller?.abort(Error("Paused by user."));
    return this.store.updateJob(
      jobId,
      (job, now) => {
        if (job.status !== "running") return;
        job.status = "paused";
        for (const t of job.tasks) {
          if (t.status === "running") {
            t.status = "paused";
            t.checkpoint = { ...(t.checkpoint || {}), uncertain: true };
          }
        }
        job.history.push({
          taskId: null,
          event: "paused",
          detail: "Paused by user",
          timestamp: now,
        });
      },
      this.now(),
    );
  }

  cancelJob(jobId) {
    const controller = this.activeControllers.get(jobId);
    controller?.abort(Error("Cancelled by user."));
    return this.store.updateJob(
      jobId,
      (job, now) => {
        if (["completed", "cancelled", "expired"].includes(job.status)) return;
        job.status = "cancelled";
        for (const t of job.tasks) {
          if (
            ["pending", "running", "paused", "interrupted"].includes(t.status)
          )
            t.status = "cancelled";
        }
        job.history.push({
          taskId: null,
          event: "cancelled",
          detail: "Cancelled by user",
          timestamp: now,
        });
      },
      this.now(),
    );
  }

  async executeJob(jobId, { executeTask, verifyState, confirmResume } = {}) {
    let job = this.store.getJob(jobId);
    if (!job) throw Error(`Job ${jobId} not found.`);
    if (["expired", "cancelled", "completed"].includes(job.status)) return job;

    // If resuming from interruption/pause, never auto-resume dangerous or uncertain actions.
    if (["interrupted", "paused"].includes(job.status)) {
      const summary = summarizeBeforeInterruption(job);
      const needsUserConfirmation = job.tasks.some(
        (t) =>
          ["pending", "interrupted", "paused"].includes(t.status) &&
          !canAutoResume(t),
      );
      if (needsUserConfirmation) {
        if (typeof confirmResume !== "function") {
          this.store.appendLog(
            jobId,
            {
              level: "warn",
              message: "Resume requires explicit user confirmation.",
            },
            this.now(),
          );
          return this.store.getJob(jobId);
        }
        const allowed = await confirmResume(job, summary);
        if (allowed !== true) {
          this.store.appendLog(
            jobId,
            {
              level: "info",
              message: "User declined to resume dangerous actions.",
            },
            this.now(),
          );
          return this.store.getJob(jobId);
        }
      }
    }

    const controller = new AbortController();
    this.activeControllers.set(jobId, controller);

    // Take ownership for this session.
    job = this.store.updateJob(
      jobId,
      (j, now) => {
        j.status = "running";
        j.owner = {
          pid: process.pid,
          sessionId: this.sessionId,
          startedAt: now,
        };
        j.history.push({
          taskId: null,
          event: "resumed",
          detail: `Session ${this.sessionId}`,
          timestamp: now,
        });
      },
      this.now(),
    );

    try {
      while (!controller.signal.aborted) {
        job = this.store.getJob(jobId);
        if (!job || job.status !== "running") break;

        const byId = new Map(job.tasks.map((t) => [t.id, t]));
        const nextTask = job.tasks.find(
          (t) =>
            ["pending", "interrupted", "paused"].includes(t.status) &&
            t.dependencies.every((d) => byId.get(d)?.status === "completed"),
        );

        if (!nextTask) {
          const anyFailed = job.tasks.some((t) => t.status === "failed");
          const allDone = job.tasks.every((t) =>
            ["completed", "cancelled"].includes(t.status),
          );
          this.store.updateJob(
            jobId,
            (j) => {
              j.status = anyFailed
                ? "failed"
                : allDone
                  ? "completed"
                  : j.status;
            },
            this.now(),
          );
          break;
        }

        // Verify current state before acting if previous result is uncertain.
        if (
          nextTask.checkpoint?.uncertain &&
          typeof verifyState === "function"
        ) {
          const alreadyDone = await verifyState(nextTask, nextTask.checkpoint);
          if (alreadyDone === true) {
            this.store.updateJob(
              jobId,
              (j, now) => {
                const t = j.tasks.find((x) => x.id === nextTask.id);
                t.status = "completed";
                t.checkpoint = { ...(t.checkpoint || {}), uncertain: false };
                j.logs.push({
                  level: "info",
                  taskId: t.id,
                  message:
                    "Verified previous uncertain action already completed; skipped repeat.",
                  timestamp: now,
                });
              },
              this.now(),
            );
            continue;
          }
        }

        this.store.updateJob(
          jobId,
          (j) => {
            const t = j.tasks.find((x) => x.id === nextTask.id);
            t.status = "running";
          },
          this.now(),
        );

        let completed = false;
        let lastErr = null;
        while (!completed && !controller.signal.aborted) {
          const fresh = this.store
            .getJob(jobId)
            .tasks.find((t) => t.id === nextTask.id);
          if (fresh.attempts > fresh.maxRetries) break;

          this.store.updateJob(
            jobId,
            (j) => {
              j.tasks.find((x) => x.id === nextTask.id).attempts += 1;
            },
            this.now(),
          );

          try {
            const result = await executeTask(fresh, {
              signal: controller.signal,
              checkpoint: (cp) =>
                this.store.saveCheckpoint(jobId, nextTask.id, cp, this.now()),
            });
            this.store.updateJob(
              jobId,
              (j, now) => {
                const t = j.tasks.find((x) => x.id === nextTask.id);
                t.status = "completed";
                t.result = result ?? null;
                t.error = null;
                t.checkpoint = { ...(t.checkpoint || {}), uncertain: false };
                j.history.push({
                  taskId: t.id,
                  event: "completed",
                  detail: t.description,
                  timestamp: now,
                });
              },
              this.now(),
            );
            completed = true;
          } catch (error) {
            lastErr = error;
            if (controller.signal.aborted) break;
            if (isNetworkError(error)) {
              this.store.appendLog(
                jobId,
                {
                  level: "warn",
                  taskId: nextTask.id,
                  message: `Network interruption (${error.message}); recovering.`,
                },
                this.now(),
              );
              if (this.backoffMs > 0)
                await delay(this.backoffMs, undefined, {
                  signal: controller.signal,
                }).catch(() => {});
              continue;
            }
            break;
          }
        }

        if (!completed && !controller.signal.aborted) {
          this.store.updateJob(
            jobId,
            (j, now) => {
              const t = j.tasks.find((x) => x.id === nextTask.id);
              t.status = "failed";
              t.error = lastErr?.message || "Task failed.";
              j.status = "failed";
              j.logs.push({
                level: "error",
                taskId: t.id,
                message: t.error,
                timestamp: now,
              });
            },
            this.now(),
          );
          break;
        }
      }
    } finally {
      this.activeControllers.delete(jobId);
    }

    return this.store.getJob(jobId);
  }
}

module.exports = {
  PersistentRunner,
  canAutoResume,
  isNetworkError,
  summarizeBeforeInterruption,
};
