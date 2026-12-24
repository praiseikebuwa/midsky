const { createApplicationCore } = require("../core");

function createServiceBridge(deps = {}) {
  let core = null;
  let initialized = false;

  function ensureCore() {
    if (core) return core;
    core = createApplicationCore({
      userDataDir: deps.getUserDataDir?.() || null,
      permissionCenter: deps.getPermissionCenter?.() || null,
      pluginHost: deps.pluginHost || null,
      integrationRegistry: deps.integrationRegistry || null,
      emailAssistant: deps.emailAssistant || null,
      calendarAssistant: deps.calendarAssistant || null,
      remoteController: deps.remoteController || null,
      workspaceManager: deps.getWorkspaceManager?.() || null,
      productivityAgent: deps.getProductivityAgent?.() || null,
      timeline: deps.getTimeline?.() || null,
      toolHandlers: deps.toolHandlers || {},
    });
    return core;
  }

  async function init() {
    const c = ensureCore();
    if (!initialized) {
      await c.lifecycle.initAll();
      initialized = true;
    }
    return c;
  }

  async function shutdown() {
    if (!core || !initialized) return [];
    initialized = false;
    return core.lifecycle.shutdownAll();
  }

  return {
    ensureCore,
    init,
    shutdown,
  };
}

module.exports = { createServiceBridge };
