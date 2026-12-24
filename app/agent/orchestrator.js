const { setTimeout: delay } = require("node:timers/promises");
const { verifyTask } = require("./verifier");
const { PermissionProfileManager } = require("../core/permission-profiles");

class AgentOrchestrator {
  constructor({
    plan,
    executeTask,
    approve,
    clarify,
    verify = verifyTask,
    getApp = () => "",
    getPermissions = () => [],
    onUpdate,
    diagnose = null,
    getScreen = null,
    profileManager = null,
    concurrency = 3,
  }) {
    this.plan = plan;
    this.executeTask = executeTask;
    this.approve = approve;
    this.clarifyHandler = clarify;
    this.verify = verify;
    this.getApp = getApp;
    this.getPermissions = getPermissions;
    this.onUpdate = onUpdate;
    this.diagnoseHandler = diagnose;
    this.getScreen = getScreen;
    this.profileManager =
      profileManager || new PermissionProfileManager({ profile: "standard" });
    this.concurrency = Math.max(1, concurrency);

    this.state = "idle"; // idle | running | paused | completed | failed | cancelled
    this.paused = false;
    this.stopped = false;
    this.takenOver = false;
    this.controller = new AbortController();
    this.results = new Map();
    this.clarifications = new Map();
    this.pendingClarification = null;
    this.pendingApproval = null;
    this.pauseResolvers = [];
    this.actionHistory = [];
    this.completedActionIds = new Set();
    this.lastCheckpoint = null;
    this.executionContext = {
      objective: plan?.objective || "",
      originalWindow: null,
      lastScreen: null,
      expectedScreenChange: false,
    };
  }

  snapshot() {
    const tasks = this.plan.tasks;
    const completedTasks = tasks.filter((t) => t.status === "completed");
    const pendingTasks = tasks.filter((t) =>
      [
        "pending",
        "waiting_approval",
        "waiting_clarification",
        "running",
        "paused",
      ].includes(t.status),
    );
    const failedTasks = tasks.filter((t) => t.status === "failed");
    const cancelledTasks = tasks.filter((t) => t.status === "cancelled");
    const running = tasks.find((t) => t.status === "running");
    const waiting = tasks.find(
      (t) =>
        t.status === "waiting_approval" || t.status === "waiting_clarification",
    );
    const estimatedRemainingMs = pendingTasks.reduce(
      (sum, t) => sum + (t.estimatedMs || 0),
      0,
    );

    return {
      objective: this.plan.objective,
      state: this.state,
      currentActivity: running
        ? running.description
        : waiting
          ? waiting.description
          : this.state === "paused"
            ? "Paused by user"
            : this.state,
      completedTasks: completedTasks.map((t) => ({
        id: t.id,
        description: t.description,
      })),
      pendingTasks: pendingTasks.map((t) => ({
        id: t.id,
        description: t.description,
        status: t.status,
      })),
      failedTasks: failedTasks.map((t) => ({
        id: t.id,
        description: t.description,
        error: t.error,
      })),
      cancelledTasks: cancelledTasks.map((t) => ({
        id: t.id,
        description: t.description,
      })),
      currentApp: this.getApp() || "",
      requiredPermissions: this.getPermissions(),
      estimatedRemainingMs,
      takenOver: this.takenOver,
      actionHistoryCount: this.actionHistory.length,
      executionProfile: this.profileManager.profile,
      lastCheckpoint: this.lastCheckpoint,
      pendingApproval: this.pendingApproval
        ? {
            taskId: this.pendingApproval.taskId,
            description: this.pendingApproval.description,
            risk: this.pendingApproval.risk,
          }
        : null,
    };
  }

  acceptPendingApproval() {
    if (!this.pendingApproval) return false;
    const { resolve } = this.pendingApproval;
    this.pendingApproval = null;
    resolve(true);
    return true;
  }

  rejectPendingApproval() {
    if (!this.pendingApproval) return false;
    const { resolve } = this.pendingApproval;
    this.pendingApproval = null;
    resolve(false);
    return true;
  }

  continueFromCheckpoint() {
    if (this.stopped) return false;
    if (this.paused) return this.resume();
    return false;
  }

  async retryFailedTask(taskId) {
    const task = this.plan.tasks.find((t) => t.id === taskId);
    if (!task || task.status !== "failed") return false;
    task.status = "pending";
    task.error = undefined;
    task.diagnosis = undefined;
    this.emit();
    return this.run();
  }

  reevaluateScreen(screenState = null, { expectedChange = true } = {}) {
    const screen = screenState || (this.getScreen ? this.getScreen() : null);
    if (!screen) return null;
    if (!this.executionContext.originalWindow && screen.window) {
      this.executionContext.originalWindow = { ...screen.window };
    }
    this.executionContext.lastScreen = screen;
    this.executionContext.expectedScreenChange = Boolean(expectedChange);
    return screen;
  }

  diagnoseFailure(task, error) {
    const msg = String(error?.message || error || "");
    let category = "execution_error";
    if (/target changed|no longer visible|moved/i.test(msg)) {
      category = "target_changed";
    } else if (/permission|revoked|disabled/i.test(msg)) {
      category = "permission_denied";
    } else if (/approval/i.test(msg)) {
      category = "approval_required";
    } else if (/verification/i.test(msg)) {
      category = "verification_failed";
    } else if (/timeout/i.test(msg)) {
      category = "timeout";
    }
    const custom =
      typeof this.diagnoseHandler === "function"
        ? this.diagnoseHandler({
            task,
            error,
            category,
            context: this.executionContext,
          })
        : null;
    return {
      category,
      message: msg,
      recoverable: category === "timeout" || category === "target_changed",
      ...(custom || {}),
      at: Date.now(),
    };
  }

  emit() {
    this.onUpdate?.(this.snapshot());
  }

  async waitIfPaused() {
    while (this.paused && !this.stopped) {
      await new Promise((resolve) => this.pauseResolvers.push(resolve));
    }
    if (this.stopped) throw Error("Objective cancelled.");
  }

  pause() {
    if (this.state !== "running") return false;
    this.paused = true;
    this.state = "paused";
    for (const task of this.plan.tasks) {
      if (task.status === "running") task.status = "paused";
    }
    this.emit();
    return true;
  }

  resume() {
    if (!this.paused || this.stopped) return false;
    this.paused = false;
    this.takenOver = false;
    this.state = "running";
    for (const task of this.plan.tasks) {
      if (task.status === "paused") task.status = "running";
    }
    for (const resolve of this.pauseResolvers.splice(0)) resolve();
    this.emit();
    return true;
  }

  takeover() {
    this.takenOver = true;
    return this.pause();
  }

  stop() {
    this.stopped = true;
    this.paused = false;
    this.state = "cancelled";
    this.controller.abort(Error("Objective cancelled."));
    if (this.pendingClarification) {
      this.pendingClarification.reject(Error("Objective cancelled."));
      this.pendingClarification = null;
    }
    if (this.pendingApproval) {
      this.pendingApproval.resolve(false);
      this.pendingApproval = null;
    }
    for (const resolve of this.pauseResolvers.splice(0)) resolve();
    for (const task of this.plan.tasks) {
      if (
        [
          "pending",
          "running",
          "paused",
          "waiting_approval",
          "waiting_clarification",
        ].includes(task.status)
      ) {
        task.cancelled = true;
        task.status = "cancelled";
        task.finishedAt = Date.now();
      }
    }
    this.emit();
  }

  cancelTask(taskId) {
    const task = this.plan.tasks.find((t) => t.id === taskId);
    if (!task) return false;
    if (["completed", "failed", "cancelled", "skipped"].includes(task.status))
      return false;
    task.cancelled = true;
    task.status = "cancelled";
    task.finishedAt = Date.now();
    if (this.pendingClarification?.taskId === taskId) {
      this.pendingClarification.reject(Error("Task cancelled."));
      this.pendingClarification = null;
    }
    this.propagateSkipped();
    this.emit();
    return true;
  }

  provideClarification(answer, taskId) {
    if (!this.pendingClarification) return false;
    if (taskId && this.pendingClarification.taskId !== taskId) return false;
    const { taskId: targetId, resolve } = this.pendingClarification;
    this.pendingClarification = null;
    this.clarifications.set(targetId, answer);
    resolve(answer);
    return true;
  }

  propagateSkipped() {
    const byId = new Map(this.plan.tasks.map((t) => [t.id, t]));
    let changed = true;
    while (changed) {
      changed = false;
      for (const task of this.plan.tasks) {
        if (task.status !== "pending") continue;
        const blocked = task.dependencies.some((depId) => {
          const dep = byId.get(depId);
          return dep && ["failed", "cancelled", "skipped"].includes(dep.status);
        });
        if (blocked) {
          task.status = "skipped";
          task.finishedAt = Date.now();
          changed = true;
        }
      }
    }
  }

  readyTasks() {
    const byId = new Map(this.plan.tasks.map((t) => [t.id, t]));
    const ready = [];
    for (const task of this.plan.tasks) {
      if (task.status !== "pending" || task.cancelled) continue;
      const depsDone = task.dependencies.every(
        (id) => byId.get(id)?.status === "completed",
      );
      if (!depsDone) continue;
      if (typeof task.condition === "function") {
        let shouldRun = false;
        try {
          shouldRun = Boolean(
            task.condition({
              plan: this.plan,
              results: this.results,
              clarifications: this.clarifications,
            }),
          );
        } catch {
          shouldRun = false;
        }
        if (!shouldRun) {
          task.status = "skipped";
          task.finishedAt = Date.now();
          continue;
        }
      }
      ready.push(task);
    }
    return ready;
  }

  async runSingleTask(task) {
    task.actionId = task.actionId || `${this.plan.id || "plan"}:${task.id}`;
    // Idempotency guard: never re-execute an already completed action on Accept/Continue/Resume.
    if (
      task.status === "completed" ||
      this.completedActionIds.has(task.actionId)
    ) {
      return;
    }

    const context = {
      plan: this.plan,
      results: this.results,
      clarifications: this.clarifications,
      actionHistory: this.actionHistory,
      executionContext: this.executionContext,
      reevaluateScreen: (screen, opts) => this.reevaluateScreen(screen, opts),
      recordAction: (entry) => {
        this.actionHistory.push({
          taskId: task.id,
          at: Date.now(),
          ...entry,
        });
      },
      signal: this.controller.signal,
      checkpoint: () => this.waitIfPaused(),
    };

    try {
      await this.waitIfPaused();
      if (task.cancelled || this.stopped) return;

      if (task.needsClarification && !this.clarifications.has(task.id)) {
        task.status = "waiting_clarification";
        this.emit();
        if (typeof this.clarifyHandler === "function") {
          const answer = await this.clarifyHandler(
            task,
            this.controller.signal,
          );
          this.clarifications.set(task.id, answer);
        } else {
          await new Promise((resolve, reject) => {
            this.pendingClarification = { taskId: task.id, resolve, reject };
          });
        }
        await this.waitIfPaused();
        if (task.cancelled || this.stopped) return;
      }

      if (task.needsApproval) {
        const riskUpper = String(task.risk || "low").toUpperCase();
        const autoAllowed = this.profileManager.shouldAutoApprove({
          risk: riskUpper,
          action: task.description,
          tool: task.requiredTools?.[0] || "",
          appName: this.getApp(),
        });
        if (!autoAllowed) {
          task.status = "waiting_approval";
          this.emit();
          const allowed =
            typeof this.approve === "function"
              ? await this.approve(task, this.controller.signal)
              : await new Promise((resolve) => {
                  this.pendingApproval = {
                    taskId: task.id,
                    description: task.description,
                    risk: riskUpper,
                    resolve,
                  };
                  this.emit();
                });
          if (allowed !== true) {
            task.status = "cancelled";
            task.cancelled = true;
            task.error = "Approval rejected.";
            task.finishedAt = Date.now();
            this.emit();
            return;
          }
        }
      }

      await this.waitIfPaused();
      if (task.cancelled || this.stopped) return;

      task.status = "running";
      task.startedAt = Date.now();
      this.emit();

      const runner =
        typeof task.run === "function" ? task.run : this.executeTask;
      if (typeof runner !== "function")
        throw Error(`No executor available for task ${task.id}.`);

      let lastError = null;
      const maxAttempts = 1 + (task.retryPolicy?.maxRetries ?? 0);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        task.retryPolicy.attempts = attempt;
        try {
          await this.waitIfPaused();
          if (task.cancelled || this.stopped) return;
          const result = await runner(task, context);
          if (task.cancelled || this.stopped) return;
          const check = await this.verify(task, { ...context, result });
          if (!check.verified)
            throw Error(check.detail || "Independent verification failed.");
          task.result = result;
          this.results.set(task.id, result);
          this.completedActionIds.add(task.actionId);
          this.lastCheckpoint = {
            taskId: task.id,
            actionId: task.actionId,
            completedTaskIds: [...this.completedActionIds],
            timestamp: Date.now(),
          };
          this.actionHistory.push({
            taskId: task.id,
            actionId: task.actionId,
            status: "completed",
            at: Date.now(),
          });
          this.reevaluateScreen(null, { expectedChange: true });
          task.status = "completed";
          task.finishedAt = Date.now();
          this.emit();
          return;
        } catch (error) {
          lastError = error;
          if (task.cancelled || this.stopped || this.controller.signal.aborted)
            return;
          if (attempt < maxAttempts && task.retryPolicy.backoffMs > 0) {
            await delay(task.retryPolicy.backoffMs, undefined, {
              signal: this.controller.signal,
            }).catch(() => {});
          }
        }
      }

      task.status = "failed";
      task.error = lastError?.message || "Task failed.";
      task.diagnosis = this.diagnoseFailure(task, lastError);
      this.actionHistory.push({
        taskId: task.id,
        status: "failed",
        diagnosis: task.diagnosis,
        at: Date.now(),
      });
      task.finishedAt = Date.now();
      this.emit();
    } catch (error) {
      if (task.cancelled || this.stopped) {
        task.status = "cancelled";
        task.cancelled = true;
      } else {
        task.status = "failed";
        task.error = error?.message || "Task failed.";
      }
      task.finishedAt = Date.now();
      this.emit();
    }
  }

  async run() {
    this.state = "running";
    this.emit();
    const active = new Set();

    while (!this.stopped) {
      await this.waitIfPaused();
      this.propagateSkipped();
      const ready = this.readyTasks();
      for (const task of ready) {
        if (active.size >= this.concurrency) break;
        const p = this.runSingleTask(task).finally(() => active.delete(p));
        active.add(p);
      }
      if (!active.size) {
        // Check again in case a conditional task was skipped and unlocked nothing.
        this.propagateSkipped();
        if (!this.readyTasks().length) break;
        continue;
      }
      await Promise.race(active);
    }

    await Promise.allSettled(active);
    if (this.stopped) {
      this.state = "cancelled";
    } else if (this.plan.tasks.some((t) => t.status === "failed")) {
      this.state = "failed";
    } else if (
      this.plan.tasks.every((t) => ["completed", "skipped"].includes(t.status))
    ) {
      this.state = "completed";
    } else {
      this.state = "cancelled";
    }
    this.emit();
    return this.snapshot();
  }
}

module.exports = { AgentOrchestrator };
