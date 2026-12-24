const { EventBus } = require("./event-bus");
const {
  ApplicationServiceRegistry,
  ServiceLifecycleManager,
} = require("./service-registry");
const {
  PermissionService,
  AuthorizationService,
} = require("./permission-service");
const { PermissionProfileManager } = require("./permission-profiles");
const { ActivityAuditService } = require("./audit-service");
const { ExecutionService } = require("./execution-service");
const {
  TaskService,
  MemoryService,
  IntegrationService,
  PluginService,
  SkillService,
} = require("./services");
const { registerDefaultTools } = require("./tool-catalog");
const { IpcSecurityGuard } = require("./ipc-security");

const { CentralToolRegistry } = require("../tool-registry");
const { PermissionCenter } = require("../security");
const { PluginHost } = require("../plugins");
const { IntegrationRegistry } = require("../integrations");
const { EmailAssistant } = require("../connectors/email");
const { CalendarAssistant } = require("../connectors/calendar");
const { CrossDeviceController } = require("../remote");
const { WorkspaceManager } = require("../workspaces");
const { ProductivityAgent } = require("../productivity");
const { MeetingAssistant } = require("../meeting");
const { loadDataset, inspectDataset } = require("../data-agent");
const presentation = require("../presentation");
const marketplace = require("../marketplace");
const sync = require("../sync");
const { getPlatformAdapter } = require("../platform");
const {
  BoundedLruCache,
  AsyncTaskQueue,
  ModelLifecycleManager,
} = require("../perf");
const { QualityAssuranceAgent } = require("../multi-agent");
const { MemoryEngine } = require("../memory");
const {
  ProjectBrain,
  KnowledgeGraph,
  TaskReplayStore,
  AgentAnalytics,
  ProactiveIntelligenceEngine,
} = require("../intelligence");
const { BlenderService } = require("../blender");

function createApplicationCore({
  userDataDir = null,
  permissionCenter = null,
  pluginHost = null,
  integrationRegistry = null,
  emailAssistant = null,
  calendarAssistant = null,
  remoteController = null,
  workspaceManager = null,
  productivityAgent = null,
  timeline = null,
  toolHandlers = {},
} = {}) {
  const eventBus = new EventBus();
  const registry = new ApplicationServiceRegistry();
  const lifecycle = new ServiceLifecycleManager(registry, { eventBus });

  const center = permissionCenter || new PermissionCenter(userDataDir);
  const permissionService = new PermissionService({
    permissionCenter: center,
    eventBus,
  });
  const profileManager = new PermissionProfileManager();
  const authorizationService = new AuthorizationService({
    permissionService,
    profileManager,
    eventBus,
  });

  const toolRegistry = new CentralToolRegistry({ permissionCenter: center });
  const executionService = new ExecutionService({
    toolRegistry,
    authorizationService,
    eventBus,
  });

  const auditService = new ActivityAuditService({
    eventBus,
    timeline,
    userDataDir,
  });

  const taskService = new TaskService({ userDataDir, eventBus });
  const memoryService = new MemoryService({ userDataDir, eventBus });
  const memoryEngine = new MemoryEngine({
    userDataDir,
    memoryStore: memoryService.store,
  });
  const projectBrain = new ProjectBrain(userDataDir);
  const knowledgeGraph = new KnowledgeGraph(userDataDir);
  const taskReplay = new TaskReplayStore(userDataDir);
  const agentAnalytics = new AgentAnalytics({
    replayStore: taskReplay,
    eventBus,
  });
  const qaAgent = new QualityAssuranceAgent();
  const integrations = integrationRegistry || new IntegrationRegistry();
  const email = emailAssistant || new EmailAssistant();
  const calendar = calendarAssistant || new CalendarAssistant();
  const integrationService = new IntegrationService({
    integrationRegistry: integrations,
    emailAssistant: email,
    calendarAssistant: calendar,
    eventBus,
  });
  const pluginService = new PluginService({
    pluginHost: pluginHost || new PluginHost(),
    eventBus,
  });
  const skillService = new SkillService({ userDataDir, eventBus });

  const workspaces =
    workspaceManager ||
    (userDataDir ? new WorkspaceManager(userDataDir) : null);
  const productivity =
    productivityAgent ||
    (userDataDir ? new ProductivityAgent(userDataDir, { calendar }) : null);
  const remote = remoteController || new CrossDeviceController();
  const meeting = new MeetingAssistant({
    onNotify: (evt) => eventBus.emit("meeting.status", evt),
  });
  const dataAgent = {
    analyze: (filePath, opts) => {
      const rows = loadDataset(filePath, opts);
      return { rowCount: rows.length, summary: inspectDataset(rows) };
    },
  };
  const perf = {
    searchCache: new BoundedLruCache({ maxEntries: 50, ttlMs: 30_000 }),
    taskQueue: new AsyncTaskQueue({ concurrency: 2 }),
    modelLifecycle: new ModelLifecycleManager(),
  };
  const proactiveIntelligence = new ProactiveIntelligenceEngine({
    taskStore: taskService.store,
    projectBrain,
    integrationService,
    eventBus,
  });
  const ipcSecurity = new IpcSecurityGuard({ eventBus });
  const blenderService = new BlenderService({
    approvedDirs: userDataDir ? [userDataDir] : [],
    userDataDir,
    eventBus,
  });

  registerDefaultTools(toolRegistry, {
    ...toolHandlers,
    memoryService,
    emailAssistant: email,
    calendarAssistant: calendar,
    meetingAssistant: meeting,
    dataAgent,
    blenderService,
  });

  registry.register("eventBus", eventBus);
  registry.register("audit", auditService, { dependencies: ["eventBus"] });
  registry.register("permissions", permissionService, {
    dependencies: ["eventBus"],
  });
  registry.register("authorization", authorizationService, {
    dependencies: ["permissions"],
  });
  registry.register("toolRegistry", toolRegistry, {
    dependencies: ["permissions"],
  });
  registry.register("execution", executionService, {
    dependencies: ["toolRegistry", "authorization", "audit"],
  });
  registry.register("tasks", taskService, { dependencies: ["audit"] });
  registry.register("memory", memoryService, { dependencies: ["permissions"] });
  registry.register("integrations", integrationService, {
    dependencies: ["permissions", "audit"],
  });
  registry.register("plugins", pluginService, {
    dependencies: ["permissions", "audit"],
  });
  registry.register("skills", skillService, {
    dependencies: ["permissions"],
  });
  registry.register("remote", remote, {
    dependencies: ["permissions"],
    shutdown: () => remote.killAll?.(),
  });
  registry.register("meeting", meeting, { dependencies: ["permissions"] });
  registry.register("dataAgent", dataAgent, { dependencies: ["permissions"] });
  registry.register("presentation", presentation);
  registry.register("marketplace", marketplace);
  registry.register("sync", sync);
  registry.register("platform", { adapter: getPlatformAdapter() });
  registry.register("perf", perf, {
    shutdown: () => perf.searchCache.clear?.(),
  });
  registry.register("qaAgent", qaAgent);
  registry.register("memoryEngine", memoryEngine, { dependencies: ["memory"] });
  registry.register("projectBrain", projectBrain, {
    dependencies: ["permissions"],
  });
  registry.register("knowledgeGraph", knowledgeGraph);
  registry.register("taskReplay", taskReplay, { dependencies: ["audit"] });
  registry.register("agentAnalytics", agentAnalytics, {
    dependencies: ["taskReplay", "eventBus"],
  });
  registry.register("proactiveIntelligence", proactiveIntelligence, {
    dependencies: ["tasks", "projectBrain", "integrations"],
  });
  registry.register("blender", blenderService, {
    dependencies: ["permissions", "eventBus"],
  });
  if (workspaces) registry.register("workspaces", workspaces);
  if (productivity) registry.register("productivity", productivity);

  return {
    eventBus,
    registry,
    lifecycle,
    permissionService,
    profileManager,
    authorizationService,
    toolRegistry,
    executionService,
    auditService,
    taskService,
    memoryService,
    memoryEngine,
    projectBrain,
    knowledgeGraph,
    taskReplay,
    agentAnalytics,
    proactiveIntelligence,
    qaAgent,
    blenderService,
    integrationService,
    pluginService,
    skillService,
    remote,
    meeting,
    dataAgent,
    workspaces,
    productivity,
    perf,
    ipcSecurity,
  };
}

module.exports = { createApplicationCore };
