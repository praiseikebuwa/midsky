const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };

class ProductivityAgent {
  constructor(
    directory,
    {
      filename = "tasks.json",
      calendar = null,
      calendarPermitted = false,
    } = {},
  ) {
    this.file = path.join(directory, filename);
    this.calendar = calendar;
    this.calendarPermitted = calendarPermitted;
  }

  load() {
    if (!fs.existsSync(this.file)) return { tasks: [], goals: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return {
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
        goals: Array.isArray(data.goals) ? data.goals : [],
      };
    } catch {
      return { tasks: [], goals: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  createTask({
    title,
    project = "Inbox",
    priority = "medium",
    dueAt = null,
    goalId = null,
  }) {
    const clean = String(title || "").trim();
    if (!clean) throw Error("Task title is required.");
    if (!PRIORITY_WEIGHT[priority])
      throw Error("Priority must be high, medium, or low.");
    // Never invent deadlines: dueAt stays null unless explicitly provided.
    const data = this.load();
    const task = {
      id: randomUUID().slice(0, 8),
      title: clean,
      project: String(project || "Inbox").trim(),
      priority,
      dueAt: Number.isFinite(dueAt) ? dueAt : null,
      goalId,
      completed: false,
      evidence: null,
      createdAt: Date.now(),
      completedAt: null,
    };
    data.tasks.push(task);
    this.save(data);
    return task;
  }

  createGoal({ title, targetCount = 1 }) {
    const clean = String(title || "").trim();
    if (!clean) throw Error("Goal title is required.");
    const data = this.load();
    const goal = {
      id: randomUUID().slice(0, 8),
      title: clean,
      targetCount: Math.max(1, Number(targetCount) || 1),
      createdAt: Date.now(),
    };
    data.goals.push(goal);
    this.save(data);
    return goal;
  }

  completeTask(id, { evidence } = {}) {
    if (!evidence || !String(evidence).trim()) {
      throw Error(
        "Cannot mark a task complete without explicit evidence or confirmation.",
      );
    }
    const data = this.load();
    const task = data.tasks.find((t) => t.id === id);
    if (!task) throw Error(`Task ${id} not found.`);
    task.completed = true;
    task.evidence = String(evidence).trim();
    task.completedAt = Date.now();
    this.save(data);
    return task;
  }

  prioritizeTasks() {
    const { tasks } = this.load();
    return tasks
      .filter((t) => !t.completed)
      .sort((a, b) => {
        const pw = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
        if (pw !== 0) return pw;
        if (a.dueAt && b.dueAt) return a.dueAt - b.dueAt;
        if (a.dueAt) return -1;
        if (b.dueAt) return 1;
        return a.createdAt - b.createdAt;
      });
  }

  findOverdue(now = Date.now()) {
    return this.load().tasks.filter(
      (t) => !t.completed && t.dueAt !== null && t.dueAt < now,
    );
  }

  summarizeUnfinished() {
    const open = this.prioritizeTasks();
    if (!open.length) return "All tasks are completed.";
    return `${open.length} unfinished task(s): ${open
      .slice(0, 5)
      .map((t) => `[${t.priority}] ${t.title}`)
      .join(", ")}`;
  }

  dailyPlan({ now = Date.now() } = {}) {
    const prioritized = this.prioritizeTasks();
    const overdue = this.findOverdue(now);
    const meetings =
      this.calendar && this.calendarPermitted
        ? this.calendar.upcoming({ now, horizonMs: 24 * 60 * 60 * 1000 })
        : [];
    return {
      topTasks: prioritized.slice(0, 5),
      overdueCount: overdue.length,
      meetings,
      calendarIncluded: Boolean(this.calendar && this.calendarPermitted),
    };
  }

  weeklyReview({ now = Date.now() } = {}) {
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const { tasks, goals } = this.load();
    const completedThisWeek = tasks.filter(
      (t) => t.completed && t.completedAt >= weekAgo,
    );
    const open = tasks.filter((t) => !t.completed);
    return {
      completedCount: completedThisWeek.length,
      openCount: open.length,
      overdueCount: this.findOverdue(now).length,
      goalCount: goals.length,
      summary: `Weekly review: ${completedThisWeek.length} completed, ${open.length} remaining.`,
    };
  }
}

module.exports = { ProductivityAgent };
