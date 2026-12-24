class ProactiveIntelligenceEngine {
  constructor({
    taskStore = null,
    projectBrain = null,
    integrationService = null,
    eventBus = null,
  } = {}) {
    this.taskStore = taskStore;
    this.projectBrain = projectBrain;
    this.integrationService = integrationService;
    this.eventBus = eventBus;
    this.config = {
      enabled: true,
      monitoredProjects: [],
      allowedNotifications: [
        "interrupted_task",
        "test_failure",
        "integration_error",
      ],
      requireApprovalForActions: true,
    };
  }

  configure(patch = {}) {
    this.config = {
      ...this.config,
      ...patch,
      // Never allow proactive engine to bypass user approval.
      requireApprovalForActions: true,
    };
    return { ...this.config };
  }

  evaluate() {
    if (!this.config.enabled) return [];
    const suggestions = [];

    if (
      this.config.allowedNotifications.includes("interrupted_task") &&
      this.taskStore?.listInterrupted
    ) {
      const interrupted = this.taskStore.listInterrupted();
      for (const t of interrupted) {
        suggestions.push({
          type: "interrupted_task",
          title: `Resume interrupted task: ${t.objective || t.id}`,
          taskId: t.id,
          requiresApproval: true,
        });
      }
    }

    if (
      this.config.allowedNotifications.includes("test_failure") &&
      this.projectBrain
    ) {
      for (const proj of this.projectBrain.listProjects()) {
        if (
          this.config.monitoredProjects.length &&
          !this.config.monitoredProjects.includes(proj.rootDir)
        ) {
          continue;
        }
        if (proj.testStatus?.passed === false) {
          suggestions.push({
            type: "test_failure",
            title: `Failing tests in ${proj.name}`,
            rootDir: proj.rootDir,
            requiresApproval: true,
          });
        }
      }
    }

    if (
      this.config.allowedNotifications.includes("integration_error") &&
      this.eventBus
    ) {
      const disconnected = this.eventBus.history({
        type: "integration.disconnected",
        limit: 5,
      });
      for (const evt of disconnected) {
        suggestions.push({
          type: "integration_error",
          title: evt.payload?.action || "Integration disconnected",
          requiresApproval: true,
        });
      }
    }

    return suggestions;
  }
}

module.exports = { ProactiveIntelligenceEngine };
