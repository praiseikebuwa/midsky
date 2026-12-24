const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  nativeImage,
  powerMonitor,
  shell,
  dialog,
} = require("electron");
// The request must survive failed session detection. Exit before registering
// provider handlers or loading saved auto-listen preferences on any fallback.
const waylandOnly = process.env.MIDSKY_WAYLAND_LOCAL === "1";
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
const { wayland } = driver;
if (waylandOnly && !wayland) {
  console.error(
    "MIDSKY_WAYLAND_LOCAL requires a niri or Sway Wayland session.",
  );
  return app.exit(1);
}
const {
  portalDisplay,
  portalPoint,
  portalSource,
  needsX11Relaunch,
  relaunchX11,
} = require("./gnome");
// Electron selects its display platform before running this file. Relaunch
// before loading providers or taking the single-instance lock so both the
// browser and GPU process start on X11, with the original environment intact.
if (needsX11Relaunch(process.env, process.argv, process.platform))
  return relaunchX11(app);

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const { setDefaultAutoSelectFamilyAttemptTimeout } = require("node:net");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  spokenStop,
  whisperLanguage,
} = require("./languages");
const {
  LocalCommands,
  folders,
  programs,
  validate,
  setCustomApps,
  customAppPath,
} = require("./commands");
const { windowsApps, openWindowsApp } = require("./windows-apps");
const Live = require("./realtime");
const { Gemini } = require("./gemini");
const LocalVision = require("./local-vision");
const MiniCPM = require("./minicpm");
const { Vercel, CustomGateway, gatewayModels } = require("./vercel");
const { DeepSeek, deepseekModels } = require("./deepseek");
const {
  ready,
  whisperReady,
  discover,
  transcribe,
  endpoint,
  usePackagedWhisper,
  WhisperUnavailable,
} = require("./local-services");
const { WhisperServer } = require("./whisper");
const { Subscription, Server } = require("./codex");
const { OpenRouter, OpenRouterText, catalog } = require("./openrouter");
const { OpenAI, Google } = require("./openai");
const { TrustedRouter, trustedRouterModels } = require("./trustedrouter");
const {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  readKey,
  saveConfig,
  codexModels,
  liveModels,
  slots,
  reviewLevel,
  askLess,
  listensOnOpen,
} = require("./providers");
const { scrollCheck } = require("./controls/outcome");
const {
  WindowOnly,
  scopedBatch,
  scopedText,
  lostWindow,
  unsupported,
} = require("./window-only");
const { computerCheck, desktopCommand } = require("./diagnostics");
const { setOption } = require("./options");
const { checkKey, inspectServer, localServer } = require("./connections");
const { trouble, unanswered, unsure } = require("./trouble");
const { serviceName, isLive } = require("./ai");
const { Hotkey, labels } = require("./hotkey");
const { useConnectorFolder, installConnector } = require("./connector");
const codex = require("./codex");
const { OnDevice } = require("./on-device");
const { Setup } = require("./setup-window");
const { Presence } = require("./presence");
const { normalizeBaseUrl } = require("./gateway-url");
const { Updates } = require("./updates");
const { permissions, requestMicrophone, OldAccess } = require("./permissions");
const { compact, BarBounds, trim, watchDisplays } = require("./bar-bounds");
const {
  Visibility,
  MarkVisibility,
  coverage,
  everywhere,
  letGo,
  mail,
  onTop,
  trueFocus,
  watchActiveWindow,
} = require("./visibility");
const { Pointer, Unseen, gridPoint, wheelRest } = require("./pointer");
const { createBrowser } = require("./browser");
const { createSpeech, createStreamingSpeaker } = require("./tts");
const tts = createSpeech();
const speaker = createStreamingSpeaker(tts);
const {
  VoiceSessionManager,
  parseVoiceControlPhrase,
  getPersonality,
  listPersonalities,
  detectWakeWord,
  createWakeListener,
} = require("./voice");
const audioIntel = require("./audio-intel");
let lastAudioTranscript = null;
const {
  understandScreen,
  interpretDesktop,
  ScreenActivityMonitor,
} = require("./vision");
const activityMonitor = new ScreenActivityMonitor();
const { ProactiveEngine } = require("./proactive");
const proactiveEngine = new ProactiveEngine();
const { NotificationCenter } = require("./notifications");
const notificationCenter = new NotificationCenter();
const { ScreenshotIndex } = require("./vision/screenshots");
const screenshotIndex = new ScreenshotIndex();
const { translateScreen } = require("./vision/translator");
const { ShortcutTrainer } = require("./shortcut-trainer");
const shortcutTrainer = new ShortcutTrainer();
let wakeFollowUp = false;
const voiceSession = new VoiceSessionManager({
  tts,
  onStopCapture: () => sharing?.end?.(),
});
const wakeListener = createWakeListener({
  transcribe: (wav) =>
    transcribe(
      wav,
      fetch,
      AbortSignal.timeout(15000),
      languageCode(config.language),
      tr,
    ),
  onWake: (command) => {
    if (config.privacyMode || voice || busy || tts.isBusyOrCooling()) return;
    show();
    if (command) {
      if (config.cursorCompanion) showCursorCompanion({ state: "idle" });
      bar?.webContents?.send("ui", "wake:command", command);
    } else {
      if (config.cursorCompanion)
        showCursorCompanion({ state: "listening", text: tr("Listening…") });
      ui("listen");
    }
  },
});
const { createHistory, historyCommand } = require("./history");
const sessionHistory = createHistory();
const { profileCommand, runProfile } = require("./profiles");
const {
  voiceShortcutCommand,
  runVoiceShortcut,
  resolveVoiceShortcut,
} = require("./voice-shortcuts");
const { searchLocal, searchCommand, formatSearchResults } = require("./search");
const {
  classifyClipboard,
  createClipboardIntel,
  clipboardCommand,
} = require("./clipboard-intel");
const clipboardIntel = createClipboardIntel();
const {
  planDownloads,
  applyDownloadsPlan,
  downloadsCommand,
} = require("./smart-downloads");
const { agentCommand, planObjective, AgentOrchestrator } = require("./agent");
const { SupervisorAgent, listAgents } = require("./multi-agent");
const { PersistentStore, PersistentRunner } = require("./persistent");
const { MemoryStore, MEMORY_CATEGORIES } = require("./memory");
const { KnowledgeBase } = require("./knowledge");
const {
  inspectProject,
  searchSymbols,
  runApprovedTests,
  reviewGitChanges,
  analyzeError,
  explainTestFailure,
  workingTreeStatus,
  inspectBranches,
  commitHistory,
  identifyMergeConflicts,
  generateCommitMessage,
  preparePullRequest,
} = require("./coding");
let codingWindow = null;
let codingRoot = process.cwd?.() || "";
function pushCodingData(payload) {
  if (codingWindow && !codingWindow.isDestroyed())
    codingWindow.webContents.send("coding:data", payload);
}
function openCodingWorkspace(rootDir = codingRoot) {
  codingRoot = path.resolve(rootDir);
  if (codingWindow && !codingWindow.isDestroyed()) {
    codingWindow.focus();
    return codingWindow;
  }
  codingWindow = new BrowserWindow({
    width: 980,
    height: 700,
    title: "MidSky · Coding",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "coding-ui-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
    },
  });
  codingWindow.loadFile(path.join(__dirname, "coding-ui.html"));
  codingWindow.once("closed", () => {
    codingWindow = null;
  });
  return codingWindow;
}
ipcMain.on("coding:ready", async (event) => {
  if (event.sender !== codingWindow?.webContents) return;
  try {
    const project = inspectProject(codingRoot);
    const git = await reviewGitChanges(codingRoot);
    pushCodingData({ project, git });
  } catch { }
});
ipcMain.on("coding:inspect", async (event, rootDir) => {
  if (event.sender !== codingWindow?.webContents) return;
  try {
    codingRoot = path.resolve(rootDir);
    const project = inspectProject(codingRoot);
    const git = await reviewGitChanges(codingRoot);
    pushCodingData({ project, git });
  } catch { }
});
ipcMain.on("coding:symbol", (event, query) => {
  if (event.sender !== codingWindow?.webContents) return;
  pushCodingData({ symbols: searchSymbols(codingRoot, query) });
});
ipcMain.on("coding:git", async (event) => {
  if (event.sender !== codingWindow?.webContents) return;
  pushCodingData({ git: await reviewGitChanges(codingRoot) });
});
ipcMain.on("coding:run-tests", async (event, command) => {
  if (event.sender !== codingWindow?.webContents) return;
  try {
    const globalKeys = driver.approvalKeys
      ? await driver.approvalKeys(guard.signal).catch(() => false)
      : !driver.gnome;
    const accepted = await approve(
      {
        step: { action: "open", text: String(command || "npm test") },
        kind: "run",
        app: { name: path.basename(codingRoot) },
        hand: true,
        signal: guard.signal,
      },
      tr,
      {
        locale,
        display: primary(),
        anchor: layout.anchor(),
        globalKeys,
        onStop: () => stop(),
        onVisible: (visible) => {
          ui("review", visible);
          visibility.review(visible);
        },
      },
    );
    if (accepted !== true) return;
    const testResult = await runApprovedTests(codingRoot, {
      command,
      approved: true,
    });
    if (!testResult.ok)
      testResult.debugSummary = explainTestFailure(testResult, codingRoot);
    pushCodingData({ testResult });
  } catch (error) {
    pushCodingData({
      testResult: {
        ok: false,
        output: error.message,
        explanation: error.message,
      },
    });
  }
});
let knowledgeBase = null;
function getKnowledgeBase() {
  if (!knowledgeBase)
    knowledgeBase = new KnowledgeBase(app.getPath("userData"));
  return knowledgeBase;
}
let memoryStore = null;
let memoryWindow = null;
function getMemoryStore() {
  if (!memoryStore) {
    const cipher = safeStorage?.isEncryptionAvailable?.()
      ? {
        encrypt: (plain) =>
          safeStorage.encryptString(plain).toString("base64"),
        decrypt: (b64) =>
          safeStorage.decryptString(Buffer.from(b64, "base64")),
      }
      : null;
    memoryStore = new MemoryStore(app.getPath("userData"), { cipher });
  }
  return memoryStore;
}
function pushMemoryData(query = "", category = "", notice = "") {
  if (!memoryWindow || memoryWindow.isDestroyed()) return;
  const store = getMemoryStore();
  memoryWindow.webContents.send("memory:data", {
    categories: MEMORY_CATEGORIES,
    items: store.search(query, { category: category || undefined, limit: 100 }),
    conflicts: store.findConflicts(),
    notice,
  });
}
function openMemoryWindow() {
  if (memoryWindow && !memoryWindow.isDestroyed()) {
    memoryWindow.focus();
    return memoryWindow;
  }
  memoryWindow = new BrowserWindow({
    width: 900,
    height: 640,
    title: "MidSky · Memory",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "memory-ui-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
    },
  });
  memoryWindow.loadFile(path.join(__dirname, "memory-ui.html"));
  memoryWindow.once("closed", () => {
    memoryWindow = null;
  });
  return memoryWindow;
}
ipcMain.on("memory:ready", (event) => {
  if (event.sender !== memoryWindow?.webContents) return;
  pushMemoryData();
});
ipcMain.on("memory:search", (event, { query, category } = {}) => {
  if (event.sender !== memoryWindow?.webContents) return;
  pushMemoryData(query, category);
});
ipcMain.on("memory:save", (event, entry) => {
  if (event.sender !== memoryWindow?.webContents) return;
  try {
    getMemoryStore().save({ ...entry, approved: true });
    pushMemoryData("", "", "Saved approved memory.");
  } catch (error) {
    pushMemoryData("", "", error.message);
  }
});
ipcMain.on("memory:update", (event, { id, patch } = {}) => {
  if (event.sender !== memoryWindow?.webContents || !id) return;
  try {
    getMemoryStore().update(id, patch);
    pushMemoryData("", "", "Updated memory.");
  } catch (error) {
    pushMemoryData("", "", error.message);
  }
});
ipcMain.on("memory:remove", (event, id) => {
  if (event.sender !== memoryWindow?.webContents) return;
  getMemoryStore().remove(id);
  pushMemoryData("", "", "Deleted memory.");
});
ipcMain.on("memory:export", (event) => {
  if (event.sender !== memoryWindow?.webContents) return;
  clipboard.writeText(getMemoryStore().exportAll());
  pushMemoryData("", "", "Exported memory JSON to clipboard.");
});
ipcMain.on("memory:clear", (event) => {
  if (event.sender !== memoryWindow?.webContents) return;
  getMemoryStore().clear();
  pushMemoryData("", "", "Cleared all memory.");
});
let persistentRunner = null;
function getPersistentRunner() {
  if (!persistentRunner) {
    persistentRunner = new PersistentRunner({
      store: new PersistentStore(app.getPath("userData")),
    });
  }
  return persistentRunner;
}
let activeAgent = null;
let activeSupervisor = null;
let agentBoardWindow = null;
let lastBoardState = null;

function pushBoardState(state) {
  lastBoardState = state;
  if (agentBoardWindow && !agentBoardWindow.isDestroyed())
    agentBoardWindow.webContents.send("agent:update", state);
}

function openAgentBoard() {
  if (agentBoardWindow && !agentBoardWindow.isDestroyed()) {
    agentBoardWindow.focus();
    return agentBoardWindow;
  }
  agentBoardWindow = new BrowserWindow({
    width: 860,
    height: 620,
    title: "MidSky · Agents",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "agent-board-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
    },
  });
  agentBoardWindow.loadFile(path.join(__dirname, "agent-board.html"));
  agentBoardWindow.once("closed", () => {
    agentBoardWindow = null;
  });
  return agentBoardWindow;
}

ipcMain.on("agent:board-ready", (event) => {
  if (event.sender !== agentBoardWindow?.webContents) return;
  pushBoardState(
    lastBoardState || {
      objective: "Waiting for an objective",
      state: "idle",
      currentActivity: "Idle",
      agents: listAgents().map((a) => ({
        id: a.id,
        name: a.name,
        active: false,
        allowedTools: a.allowedTools,
      })),
      tasks: [],
      messages: [],
    },
  );
});

ipcMain.on("agent:control", (event, action) => {
  if (event.sender !== agentBoardWindow?.webContents) return;
  if (action === "pause") {
    activeAgent?.pause();
    activeSupervisor?.pause();
  } else if (action === "resume") {
    activeAgent?.resume();
    activeSupervisor?.resume();
  } else if (action === "stop") {
    stop();
  }
});
const {
  browserCommand,
  browserProposal,
  browserMessage,
} = require("./browser-commands");
const { BrowserSessionManager } = require("./browser/intelligence");
const browserSessions = new BrowserSessionManager();
const {
  runDeepResearch,
  searchWebSources,
  exportReport,
} = require("./research");
let lastResearchReport = null;
const { ToolRegistry } = require("./tool-registry");
const { PluginHost } = require("./plugins");
const { SkillRegistry } = require("./skills");
const { IntegrationRegistry } = require("./integrations");
const { EmailAssistant } = require("./connectors/email");
const { CalendarAssistant } = require("./connectors/calendar");
const { CrossDeviceController } = require("./remote");
const { WorkspaceManager } = require("./workspaces");
const { createOutline, previewDeck, exportDeck } = require("./presentation");
const { ProductivityAgent } = require("./productivity");
const { encryptSyncBundle, decryptSyncBundle } = require("./sync");
const { createServiceBridge } = require("./main/service-bridge");
const { registerBarIpc } = require("./main/ipc-bar");
const {
  buildWorkspaceSnapshot,
  registerWorkspaceIpc,
} = require("./main/workspace-ipc");
const {
  BoundedLruCache,
  AsyncTaskQueue,
  ModelLifecycleManager,
} = require("./perf");

const pluginHost = new PluginHost();
const integrationRegistry = new IntegrationRegistry();
const emailAssistant = new EmailAssistant();
const calendarAssistant = new CalendarAssistant();
const remoteController = new CrossDeviceController();
const searchCache = new BoundedLruCache({ maxEntries: 50, ttlMs: 30_000 });
const bgTaskQueue = new AsyncTaskQueue({ concurrency: 2 });
const modelLifecycle = new ModelLifecycleManager();
let toolRegistry = null,
  skillRegistry = null,
  workspaceManager = null,
  productivityAgent = null,
  lastPresentation = null;

let permissionCenter = null;
const { VisualTargetLocator } = require("./vision/locator");
const { MouseInteractionEngine } = require("./controls/mouse-engine");

const safeUserDataDir = () =>
  typeof app.getPath === "function" ? app.getPath("userData") : null;

const visualLocator = new VisualTargetLocator({
  captureScreen: async () => {
    const controls = await driver.controls?.().catch(() => []);
    const active = driver.active?.();
    const bounds = primary?.();
    return {
      app: { name: active?.app || "" },
      window: { id: active?.id ?? null, title: active?.title || "" },
      controls: Array.isArray(controls) ? controls : [],
      displayBounds: bounds || { x: 0, y: 0, width: 1920, height: 1080 },
    };
  },
  onPreview: (annotations) => {
    if (config.cursorPreview === false) return;
    for (const a of annotations || []) {
      try {
        mark(a);
      } catch { }
    }
  },
});

let mouseEngine = null;
function getMouseEngine() {
  if (!mouseEngine) {
    mouseEngine = new MouseInteractionEngine({
      driver,
      cursor: () => screen.getCursorScreenPoint(),
      visionLocator,
      authorizationService: serviceBridge.ensureCore().authorizationService,
    });
  }
  mouseEngine.setDefaults({
    speed: config.cursorSpeed || "normal",
    acceleration: config.cursorAcceleration || "ease_out",
    preview: config.cursorPreview !== false,
  });
  return mouseEngine;
}

const serviceBridge = createServiceBridge({
  getUserDataDir: safeUserDataDir,
  pluginHost,
  integrationRegistry,
  emailAssistant,
  calendarAssistant,
  remoteController,
  getWorkspaceManager: () => getWorkspaceManager(),
  getProductivityAgent: () => getProductivityAgent(),
  getTimeline: () => getTimeline(),
  toolHandlers: {
    setSystemVolume: (cmd) => setSystemVolume(cmd),
    searchWebSources: (query) => searchWebSources(query),
    mouseEngine: {
      execute: (params) => getMouseEngine().execute(params),
    },
  },
});

function getToolRegistry() {
  if (!toolRegistry) {
    toolRegistry = serviceBridge.ensureCore().toolRegistry;
  }
  return toolRegistry;
}
function getSkillRegistry() {
  if (!skillRegistry)
    skillRegistry = new SkillRegistry(app.getPath("userData"));
  return skillRegistry;
}
function getWorkspaceManager() {
  if (!workspaceManager) {
    const dir = safeUserDataDir();
    if (dir) workspaceManager = new WorkspaceManager(dir);
  }
  return workspaceManager;
}
function getProductivityAgent() {
  if (!productivityAgent) {
    const dir = safeUserDataDir();
    if (dir) {
      productivityAgent = new ProductivityAgent(dir, {
        calendar: calendarAssistant,
      });
    }
  }
  return productivityAgent;
}
const { MonitorStore, checkMonitor } = require("./monitor");
const { ActivityTimeline } = require("./timeline");
let activityTimeline = null;
function getTimeline() {
  if (!activityTimeline) {
    const dir = safeUserDataDir();
    if (dir) activityTimeline = new ActivityTimeline(dir);
  }
  return activityTimeline;
}
let workspaceWindow = null;
function openWorkspace() {
  if (workspaceWindow && !workspaceWindow.isDestroyed()) {
    workspaceWindow.focus();
    return workspaceWindow;
  }
  workspaceWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    title: "MidSky · Workspace",
    webPreferences: {
      preload: path.join(__dirname, "workspace-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  workspaceWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  workspaceWindow.loadFile(path.join(__dirname, "workspace.html"));
  workspaceWindow.once("closed", () => {
    workspaceWindow = null;
  });
  return workspaceWindow;
}
const workspaceDeps = {
  getCore: () => serviceBridge.ensureCore(),
  getConfig: () => config,
  getUserDataDir: () => app.getPath("userData"),
  getProvider: () => provider(),
  getBusy: () => busy,
  getDoingNow: () => doingNow,
  getVoice: () => voice,
  getSettings: () => settings(),
  getProductivityAgent: () => getProductivityAgent(),
  getTimeline: () => getTimeline(),
  getMemoryStore: () => getMemoryStore(),
  getKnowledgeBase: () => getKnowledgeBase(),
  getDesktopSearch: () => getDesktopSearch(),
  integrationRegistry,
  getLastBoardState: () => lastBoardState,
  getStudioDoc: () => studioDoc,
  getLastResearchReport: () => lastResearchReport,
  browserSessions,
  getCodingRoot: () => codingRoot,
  openCodingWindow: () => openCodingWindow?.(),
  openMemoryWindow: () => openMemoryWindow?.(),
  openAgentBoard: () => openAgentBoard?.(),
  openStudioWindow: () => openStudioWindow?.(),
  showBar: () => show(),
  getActiveAgent: () => activeAgent,
  getActiveSupervisor: () => activeSupervisor,
  stop: (...a) => stop(...a),
  changeSetting: (name, value) => change(name, value),
  run: (text) => run(text),
};
function pushWorkspaceData() {
  if (!workspaceWindow || workspaceWindow.isDestroyed()) return;
  workspaceWindow.webContents.send(
    "workspace:data",
    buildWorkspaceSnapshot(workspaceDeps),
  );
}
registerWorkspaceIpc({
  ipcMain,
  ipcSecurity: serviceBridge.ensureCore().ipcSecurity,
  isWorkspaceSender: (event) => event.sender === workspaceWindow?.webContents,
  deps: workspaceDeps,
});
ipcMain.on("workspace:ready", (event) => {
  if (event.sender !== workspaceWindow?.webContents) return;
  pushWorkspaceData();
});
ipcMain.on("workspace:command", (event, { mode: ccMode, text } = {}) => {
  if (event.sender !== workspaceWindow?.webContents || !text) return;
  const cmd = ccMode === "agent" ? `agent ${text}` : text;
  getTimeline().record({
    type: "user_request",
    component: "Workspace",
    action: cmd,
    result: "dispatched",
  });
  void run(cmd);
});
ipcMain.on("workspace:stop", (event) => {
  if (event.sender !== workspaceWindow?.webContents) return;
  stop("Stopped from Workspace.");
});
ipcMain.handle("workspace:timeline-query", (event, filter) => {
  if (event.sender !== workspaceWindow?.webContents) return [];
  return getTimeline().query(filter);
});
ipcMain.handle("workspace:timeline-export", (event, format) => {
  if (event.sender !== workspaceWindow?.webContents) return null;
  const out = path.join(
    app.getPath("downloads"),
    `midsky-timeline-${Date.now()}.${format === "md" ? "md" : "json"}`,
  );
  fs.writeFileSync(
    out,
    format === "md"
      ? getTimeline().exportMarkdown()
      : getTimeline().exportJson(),
    { mode: 0o600 },
  );
  return out;
});
ipcMain.handle("workspace:timeline-clear", (event) => {
  if (event.sender !== workspaceWindow?.webContents) return false;
  getTimeline().clear();
  return true;
});
const {
  PermissionCenter,
  buildPrivacySnapshot,
  exportPrivacyData,
  deletePrivacyData,
} = require("./security");
function getPermissionCenter() {
  if (!permissionCenter) {
    permissionCenter = serviceBridge.ensureCore().permissionService.center;
  }
  return permissionCenter;
}
const {
  ActivityLog,
  PermissionPolicyStore,
  UsageMeter,
  previewPlan,
  deleteAllUserData,
} = require("./trust");
const { ReminderStore, parseReminderCommand } = require("./reminders");
const { listTemplates, getTemplate } = require("./templates");
let activityLog = null,
  permissionPolicy = null,
  usageMeter = null,
  reminderStore = null;
function getTrustStores() {
  const dir = app.getPath("userData");
  if (!activityLog) activityLog = new ActivityLog(dir);
  if (!permissionPolicy) permissionPolicy = new PermissionPolicyStore(dir);
  if (!usageMeter) usageMeter = new UsageMeter(dir);
  if (!reminderStore) reminderStore = new ReminderStore(dir);
  return { activityLog, permissionPolicy, usageMeter, reminderStore };
}
const { parseVolumeCommand, setSystemVolume } = require("./system-controls");
const {
  WorkflowRecorder,
  buildWorkflowFromText,
  WorkflowRunner,
  AutomationScheduler,
} = require("./automation");
let workflowRecorder = null;
let lastBuiltWorkflow = null;
let scheduler = null;
function getScheduler() {
  if (!scheduler) {
    scheduler = new AutomationScheduler(app.getPath("userData"), {
      onNotify: (n) => {
        notificationCenter.push({
          app: "Scheduler",
          title: n.name || n.type,
          body: n.error || "Requires approval",
        });
      },
    });
  }
  return scheduler;
}
const { inspectApplication } = require("./app-intel");
const { SmartShortcutStore } = require("./smart-shortcuts");
let smartShortcuts = null;
function getSmartShortcuts() {
  if (!smartShortcuts)
    smartShortcuts = new SmartShortcutStore(app.getPath("userData"));
  return smartShortcuts;
}
const fileAgent = require("./files");
const fileUndoStack = [];
const {
  DOCUMENT_TYPES,
  createDocument,
  formatDocument,
  updateDocumentContent,
  restoreRevision,
  exportStudioDocument,
} = require("./studio");
const { LocalSearchIndex } = require("./desktop-search");
let desktopSearch = null;
function getDesktopSearch() {
  if (!desktopSearch)
    desktopSearch = new LocalSearchIndex(app.getPath("userData"));
  return desktopSearch;
}
let studioWindow = null;
let studioDoc = createDocument({
  type: "business_report",
  title: "Quarterly Summary",
});
function pushStudioData(notice = "") {
  if (studioWindow && !studioWindow.isDestroyed())
    studioWindow.webContents.send("studio:data", {
      types: DOCUMENT_TYPES,
      doc: studioDoc,
      notice,
    });
}
function openStudioWindow() {
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.focus();
    return studioWindow;
  }
  studioWindow = new BrowserWindow({
    width: 1040,
    height: 740,
    title: "MidSky · Document Studio",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "studio-ui-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
    },
  });
  studioWindow.loadFile(path.join(__dirname, "studio-ui.html"));
  studioWindow.once("closed", () => {
    studioWindow = null;
  });
  return studioWindow;
}
ipcMain.on("studio:ready", (event) => {
  if (event.sender !== studioWindow?.webContents) return;
  pushStudioData();
});
ipcMain.on("studio:create", (event, { type, title } = {}) => {
  if (event.sender !== studioWindow?.webContents) return;
  try {
    studioDoc = createDocument({ type, title });
    pushStudioData(`Created ${type.replaceAll("_", " ")}.`);
  } catch (error) {
    pushStudioData(error.message);
  }
});
ipcMain.on("studio:save", (event, { content, note } = {}) => {
  if (event.sender !== studioWindow?.webContents) return;
  updateDocumentContent(studioDoc, content, note || "Saved revision");
  pushStudioData(`Saved revision v${studioDoc.revisions.length}.`);
});
ipcMain.on("studio:format", (event, content) => {
  if (event.sender !== studioWindow?.webContents) return;
  updateDocumentContent(studioDoc, formatDocument(content), "Formatted");
  pushStudioData("Formatted document.");
});
ipcMain.on("studio:restore", (event, version) => {
  if (event.sender !== studioWindow?.webContents) return;
  try {
    restoreRevision(studioDoc, version);
    pushStudioData(`Restored revision v${version}.`);
  } catch (error) {
    pushStudioData(error.message);
  }
});
ipcMain.on("studio:export", (event, format) => {
  if (event.sender !== studioWindow?.webContents) return;
  const ext = String(format || "md").toLowerCase();
  const outPath = path.join(
    app.getPath("documents"),
    `MidSky-Doc-${Date.now()}.${ext}`,
  );
  try {
    exportStudioDocument(studioDoc, { format: ext, outputPath: outPath });
    pushStudioData(`Exported to ${path.basename(outPath)}.`);
  } catch (error) {
    pushStudioData(error.message);
  }
});
let monitorStore = null;
function getMonitorStore() {
  if (!monitorStore) monitorStore = new MonitorStore(app.getPath("userData"));
  return monitorStore;
}
const browser = createBrowser();
const { Guard, needsReview, needsFocus } = require("./controls/guard");
const { CompanionServer } = require("./remote/companion-server");
const { BackendClient } = require("./remote/backend-client");
const {
  isBlenderCommand,
  handleBlenderCommand,
} = require("./main/blender-router");
const { bindScreen, jpeg, compositorDetail } = require("./controls/detail");
const { Answer } = require("./controls/answer");
const {
  frontApp,
  frontWindow,
  keepFront,
  LastApp,
  settledWindow,
} = require("./controls/front");
const { Numbers, numberCommand } = require("./controls/numbers");
const { platformAccess } = require("./controls/platform");
const { clickPatch, pointTarget } = require("./controls/map");
const { closeLabelWorker } = require("./pointing");
const { isWorkflow, managesWorkflows, workflow } = require("./workflows");
const { learningCommand, WorkflowLesson } = require("./workflow-learning");
const {
  approve,
  patchMatches,
  leftText,
  movement,
  reviewing,
  reviewCount,
} = require("./controls/review");
const { paste } = require("./paste");
const { createShare, WorkScreen } = require("./share");
const { Login, LOGIN_FLAG } = require("./login");
const { trustSystem } = require("./certificates");
const {
  pointerMode,
  movedDuringAction,
  watchMovement,
  foreground,
  typeWindowsText,
  macText,
} = require("./input-guard");
const { idleSince } = require("./idle");
const { x11Idle } = require("./x11-idle");
const { language, translate } = require("./i18n");
// By default, each address of a server gets a quarter of a second to answer. On
// a slow or busy line none of them makes it, and every download and request
// fails, however often someone tries.
setDefaultAutoSelectFamilyAttemptTimeout(1000);
let locale = "en";
const tr = (text, values) => translate(locale, text, values);
let visibility;
const provider = () =>
  config.provider || availableKey(config, providerEnv) || "chatgpt";
let auth;
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      codexModels((await client.request("model/list")).data);
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
const localOnlyMessage = "Try scroll, screenshot, open or label.";
function setupHandler(name, fn) {
  if (!waylandOnly) ipcMain.handle(name, fn);
}
const shortcuts = new LocalCommands();
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
// GNOME does the same through its desktop portal.
const compositor = Boolean(driver.hypr || driver.gnome);
const providerEnv = takeProviderEnvironment(process.env);
const mac = process.platform === "darwin";
const windows = process.platform === "win32";
let bar,
  overlay,
  presence,
  setup,
  hotkey,
  onDevice,
  live,
  voice = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  stopActiveWatch;
// A custom port means someone runs their own speech server.
let whisper = null;
const packagedPrograms = (name) =>
  app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(
      __dirname,
      "../vendor",
      name,
      (mac ? "mac" : "win") + "-" + process.arch,
    );
function packagedWhisper() {
  if (linux || process.env.MIDSKY_WHISPER_PORT) return;
  const server = new WhisperServer(packagedPrograms("whisper"));
  server.incomplete = !server.available();
  // From source, people may not have built it. An installed app always has it.
  if (server.incomplete && !app.isPackaged) return;
  whisper = server;
  usePackagedWhisper(server);
}
let config = {},
  configPath,
  shortcut,
  barReady = false,
  startedAtLogin = false;
let toBar = (...message) => bar.webContents.send(...message);
const ui = (name, data) => bar && !bar.isDestroyed() && toBar("ui", name, data);
// What the menu says while something happens.
let doingNow = "";
const status = (text) => {
  doingNow = text;
  ui("status", text);
};
function shouldSpeakReplies() {
  return (
    config.speakReplies === true ||
    (config.speakReplies !== false &&
      (voice || voiceSession.mode === "conversation"))
  );
}
function speechOptions() {
  const p = getPersonality(
    config.voicePersonality?.profile,
    config.voicePersonality,
  );
  return {
    rate: config.voiceRate ?? p.speakingSpeed,
    voice: config.voiceName || p.voice,
  };
}
// Show how a request ended: “done”, “reply”, “paused”, “missed” or “notice”.
function end(kind, data) {
  ui("end", {
    kind,
    ...(kind === "notice" ? { notice: data } : { text: data }),
  });
  // The practice in setup moves on when a request has worked.
  setup?.ended(kind);
  if (
    shouldSpeakReplies() &&
    typeof data === "string" &&
    data &&
    (kind === "done" || kind === "reply")
  ) {
    wakeListener.reset();
    speaker.flush(data, speechOptions());
  }
}
// Messages reach us translated. Keep the original to tell what went wrong.
const originals = new Map();
const trace = (text, values) => {
  const out = tr(text, values);
  if (originals.size > 200) originals.clear();
  originals.set(out, text);
  return out;
};
// Remember what the words meant when submitted. With numbers on screen,
// even a bare "click" is a numbered selection. Once the badges disappear
// a retry must never turn it into a plain click or a request to the AI.
let request,
  lastSpokenOrTypedRequest = "",
  acted = false;
function rememberRequest(text) {
  if (typeof text === "string" && text.trim()) {
    lastSpokenOrTypedRequest = text.trim();
  }
  request = {
    text,
    number: numberCommand(text, numbers.active, config.language),
  };
}
const paused = (message) => ({
  title: tr("Paused"),
  text: message.replace(/^[^·]+· /, ""),
  left: { label: tr("Stop"), act: "dismiss" },
  right: { label: tr("Carry on"), act: "carry" },
});
function problem(message) {
  const original = originals.get(message) || message;
  if (original === lostWindow || original === unsupported) {
    request = undefined;
    return end("note", tr(original));
  }
  if (original === "Action cancelled") {
    if (!answered || answered.why === "stop") return;
    return end("notice", unanswered(answered.why, answered.effect, tr));
  }
  if (original === "Paused · You took control")
    return end("paused", tr("Paused. You took over."));
  if (original === needsFocus && multiple())
    return end(
      "notice",
      paused(
        workScreen.automatic
          ? // It follows the person to that window, on any screen.
          tr("Click the window you want to use, then choose Carry on.")
          : tr(
            "Click the window you want to use on {screen}, then choose Carry on.",
            { screen: screenName() },
          ),
      ),
    );
  // There is nothing to carry on, set up or switch to in local-only mode.
  if (waylandOnly)
    return end("notice", {
      title: tr(
        original.startsWith("Paused · ") ? "Paused" : "That didn’t work",
      ),
      text: original.startsWith("Paused · ")
        ? tr(message).replace(/^[^·]+· /, "")
        : tr(message),
      right: { label: tr("OK"), act: "dismiss" },
    });
  if (original.startsWith("Paused · ") || original === "Cancelled")
    return end("notice", paused(tr(message)));
  end(
    "notice",
    trouble(message, {
      original,
      connection: provider(),
      platform: process.platform,
      tr,
    }),
  );
}
const primary = () => screen.getPrimaryDisplay();
const workScreen = new WorkScreen(screen, { x11: driver.x11 });
// The chosen screen by the number and size it has in Settings. The window that
// has focus may be the wrong one, so never name that as a target.
function screenName() {
  const screens = workScreen.options().filter((s) => s.id !== "auto");
  const index = screens.findIndex((s) => s.selected);
  if (index < 0) return tr("Main screen");
  const { main, width, height } = screens[index];
  const name = main
    ? tr("Main screen")
    : tr("Screen {number}", { number: index + 1 });
  return `${name} (${width} × ${height})`;
}
const windowSupported =
  !waylandOnly && !compositor && !(linux && process.env.WAYLAND_DISPLAY);
let candidate;
// A shortcut remembers the target before the bar takes focus. Releasing
// the bar to an unexpected window must never grant access to that window.
async function identifyWindow() {
  if (!windowSupported || bar?.isFocused()) return null;
  if (mac) {
    const identity = frontWindow();
    return identity && !identity.endsWith(":0") ? identity : null;
  }
  if (!linux) return frontNow()?.toString();
  return (await guard.access.focus())?.window;
}
async function foregroundWindow() {
  try {
    if (!windowSupported || bar?.isFocused()) return null;
    const before = linux ? null : await identifyWindow();
    const focused = await guard.access.focus();
    if (!focused?.window || !focused.frame || bar?.isFocused()) return null;
    const { frame } = focused;
    if (!linux && (!before || before !== (await identifyWindow()))) return null;
    const pid = mac ? Number(before.split(":")[0]) : undefined;
    if (mac && (!pid || pid === process.pid)) return null;
    const id = mac
      ? require("./controls/window-mac")(pid, frame)
      : linux
        ? focused.source
        : before;
    if (!id) return null;
    const bounds = mac || linux ? frame : screen.screenToDipRect(null, frame);
    const display = screen.getDisplayMatching(bounds);
    if (linux && display.scaleFactor !== 1) return null;
    return {
      id,
      pid,
      frame,
      token: mac ? before : focused.window,
      display: {
        id: "window:" + id + "/" + display.id,
        bounds,
        workArea: display.workArea,
        scaleFactor: display.scaleFactor,
        rotation: display.rotation,
      },
    };
  } catch {
    return null;
  }
}
const windowOnly = new WindowOnly(
  () => config.oneWindow === true,
  foregroundWindow,
  () =>
    desktopCapturer.getSources({
      types: ["window"],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    }),
);
// GNOME uses the portal's screen picker. Hyprland supports one output.
const manyScreens = !linux || driver.x11;
const multiple = () =>
  !windowOnly.active && manyScreens && workScreen.all().length > 1;
// On GNOME the person picks which display to share.
const shared = () => {
  if (windowOnly.active) return windowOnly.display();
  if (!driver.gnome) return workScreen.display();
  const display = portalDisplay(screen.getAllDisplays(), driver.portal.bounds);
  if (!display) throw Error("Can't verify the display selected in GNOME.");
  return display;
};
const apiKey = () => readKey(provider(), config, safeStorage, providerEnv);
const marks = new MarkVisibility(() => overlay);
const monitorPixels = (display) => {
  // A selected window already has a native frame. It needn't fill a monitor.
  if (windowOnly.active) {
    if (display !== windowOnly.display()) throw Error(lostWindow);
    return windowOnly.pin.frame;
  }
  return driver.monitorPixels(
    screen.dipToScreenRect(null, display.bounds),
    display.scaleFactor,
  );
};
// The shared screen in the units that windows and controls are measured in.
const sharedArea = () => areaOf(shared());
const areaOf = (display) => {
  if (windows) return monitorPixels(display);
  const scale = linux ? display.scaleFactor : 1;
  const { x, y, width, height } = display.bounds;
  return {
    x: x * scale,
    y: y * scale,
    width: width * scale,
    height: height * scale,
  };
};
// On X11, a file manager can draw the empty desktop as one window over every
// display. It says nothing about the one somebody is using.
const coversAll = (frame) =>
  workScreen.all().every((display) => {
    const { x, y, width, height } = areaOf(display);
    return (
      frame.x <= x &&
      frame.y <= y &&
      frame.x + frame.width >= x + width &&
      frame.y + frame.height >= y + height
    );
  });
// Undefined if no window in view has the keyboard. Some window managers park it
// on a dot outside every display when the last window closes.
async function x11Frame() {
  if (!driver.frame) return null;
  const frame = await driver.frame(guard.signal).catch(() => null);
  const inView = ({ x, y, width, height }) =>
    frame.x < x + width &&
    frame.y < y + height &&
    frame.x + frame.width > x &&
    frame.y + frame.height > y;
  if (frame && !workScreen.all().some((display) => inView(areaOf(display))))
    return;
  return frame;
}
// Where the window with the keyboard is. Windows and X11 can say it at once.
// Null on a Mac, where another way of asking also names the box with the keys.
// The desktop itself is on every screen, so it's on the shared one too.
async function windowFrame() {
  if (linux) {
    const frame = await x11Frame();
    // Without a window in view, keys can't reach one on another screen.
    const none = frame === undefined || (frame && coversAll(frame));
    return none ? sharedArea() : frame;
  }
  if (!windows) return null;
  const window = driver.active();
  if (driver.desktop?.(window)) return sharedArea();
  return driver.frameOf?.(window) ?? null;
}
// The window of the app in front that is on top, for a Mac app that doesn't say
// which one has the keyboard. Undefined if the app shows no window at all.
function topFrame() {
  if (!mac) return null;
  const pid = frontApp()?.pid;
  if (!pid || pid === process.pid) return null;
  try {
    const list = require("./controls/window-mac").windows(pid);
    return list && list[0]?.frame;
  } catch {
    return null;
  }
}
const guard = new Guard({
  access: platformAccess((read) => marks.behind(read)),
  scope: windowOnly,
  scrollChanged: scrollCheck(nativeImage),
  multiple,
  area: sharedArea,
  windowFrame,
  windowAt: () => driver.windowAt?.(guard.signal).catch(() => null),
  // Without any window in view, keys can't reach one on another screen.
  anyFrame: () => {
    const frame = topFrame();
    return frame === undefined ? sharedArea() : frame;
  },
  // GNOME can't count clicks, but it tells when somebody else presses a key or
  // a button, and that ends the request. A click elsewhere moves the mouse too.
  // X11 tells how long ago anyone used either of them. Hyprland doesn't.
  untouched: async (since) => {
    if (driver.x11) return unusedSince(since, guard.signal);
    if (!driver.gnome) return false;
    sawPointer(await cursor());
    return !driver.typing() && mouseMoved < since;
  },
  // Whether they surely pressed something since, and didn't just move the mouse.
  pressed: async (since) => {
    if (!driver.x11 || !parked) return false;
    const quiet = await unusedSince(since, guard.signal, { patient: false });
    return quiet === false && samePlace(await cursor(), parked);
  },
  bounds: () => {
    if (
      compositor ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    if (windowOnly.active) return windowOnly.pin?.frame ?? null;
    const display = shared();
    if (mac) return display.bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux ? display.bounds : monitorPixels(display);
  },
  showLabel: mark,
  read: () => media("frame"),
  front: frontApp,
  pauseOnlyOnHotkey: () => config.pauseOnlyOnHotkey !== false,
  approve: async (proposal) => {
    let keyboard = false,
      clicked = false,
      touched = false;
    const spoken = await canHearAnswer(proposal.signal);
    const globalKeys = driver.approvalKeys
      ? await driver.approvalKeys(proposal.signal).catch(() => false)
      : !driver.gnome;
    if (proposal.signal.aborted) return false;
    const front = mac ? keepFront({ read: frontApp, delay }) : null;
    const remoteId = `apr-${Date.now()}`;
    const approvalPayload = {
      approval: {
        id: remoteId,
        tool: proposal.kind || "desktop",
        action: String(proposal.title || proposal.detail || "Confirm desktop action"),
        risk: "HIGH",
        details: String(proposal.detail || proposal.title || ""),
      },
    };
    companionServer?.broadcast(approvalPayload);
    backendClient?.broadcast(approvalPayload);
    const remotePromise = new Promise((resolve) => {
      pendingRemoteApprovals.set(remoteId, resolve);
      proposal.signal?.addEventListener?.(
        "abort",
        () => {
          pendingRemoteApprovals.delete(remoteId);
          resolve(false);
        },
        { once: true },
      );
    });
    let allowed;
    try {
      allowed = await Promise.race([
        remotePromise,
        approve(proposal, tr, {
        locale,
        display: shared(),
        anchor:
          driver.gnome ||
            !workScreen.automatic ||
            (multiple() && barDisplay().id !== shared().id)
            ? undefined
            : layout.anchor(),
        globalKeys,
        listen: spoken ? listenForAnswer : undefined,
        onEnd: (why, question) => {
          answered = { why, question, effect: proposal.kind };
        },
        onStop: () => stop(),
        onVisible: (visible) => {
          ui("review", visible);
          visibility.review(visible);
        },
        onClick: (allow) => {
          touched = true;
          clicked = allow;
        },
        onShortcut: () => {
          keyboard = true;
        },
      }),
      ]);
      pendingRemoteApprovals.delete(remoteId);
      // Only a click in the question moves the keyboard. After a timeout the
      // person may be typing in the bar.
      // Clicking its text brings MidSky forward too, whatever answers it.
      const forward = () => !bar.isFocused() && frontApp()?.pid === process.pid;
      if (front && (touched || forward())) {
        await front.restore(proposal.signal);
        // The bar couldn't hide again while it had the keyboard.
        visibility.review(false);
      }
    } finally {
      // Also when the question couldn't be shown.
      front?.stop();
    }
    if (allowed && keyboard && driver.waitForApprovalRelease)
      await waitKeys(driver.waitForApprovalRelease, {
        signal: proposal.signal,
      });
    // The click on Allow belongs to the review. Subsequent input still pauses.
    if (allowed && driver.gnome && !proposal.signal.aborted)
      await driver.reviewed();
    return allowed && (clicked ? "click" : keyboard ? "keys" : true);
  },
  clicks: () => driver.clicks?.(),
  strokes: () => driver.strokes?.(),
  inFront: frontNow,
  reviewMode,
  patchMatches,
  leftText,
  movement,
});
function reviewMode() {
  return reviewLevel(config);
}
// The answer to a question is always recognized on this computer. Without a
// speech server here, people click or use the keys. It never goes to an AI.
let answer, answered;
async function canHearAnswer(signal) {
  if (!voice || !whisperLanguage(config.language)) return false;
  return Promise.race([
    ready("whisper", fetch, signal).then(
      () => true,
      () => false,
    ),
    delay(600).then(() => false),
  ]);
}
function listenForAnswer({ words, answer: reply, level }) {
  const language = languageCode(config.language);
  const heard = new Answer({
    rate: live?.rate || 24000,
    words,
    level,
    answer: reply,
    transcribe: (audio, signal) =>
      transcribe(audio, fetch, signal, language, tr),
  });
  answer = heard;
  return {
    close() {
      heard.close();
      if (answer === heard) answer = null;
    },
  };
}
const numbers = new Numbers({
  guard,
  size: () => shared().bounds,
  show: (points) => mark({ action: "numbers", points }),
  hide: clearOverlay,
  click: (step) => act([step]),
  expire: () => {
    if (!busy && !voice) globalShortcut.unregister("Escape");
    if (!busy) end("note", tr("Numbers hidden."));
  },
});
let numberedEpoch;
async function navigate(command) {
  shortcuts.reset();
  if (command === "show" && voice && !live?.speech?.recognize)
    return tr("Stop live sharing before showing numbers.");
  const token = (numberedEpoch = epoch);
  try {
    await followScreen();
    if (token !== epoch) throw Error("Cancelled");
    if (command === "show" || Number.isInteger(command)) visibility.park();
    return tr(await numbers.run(command));
  } finally {
    if (numberedEpoch === token) numberedEpoch = undefined;
  }
}
const permissionState = () =>
  permissions(
    process.platform,
    systemPreferences,
    driver.hypr,
    undefined,
    undefined,
    driver.gnome,
  );
const login = new Login({ app });
const updates = new Updates({
  tr,
  app,
  shell,
  busy: () => busy || voice,
  beforeRestart: () => stop(),
  // The bar asks, so the answer is one of its two buttons.
  ask: async ({ title, text, action }) => {
    await show();
    confirmUpdate?.(false);
    return new Promise((resolve) => {
      confirmUpdate = resolve;
      end("notice", {
        updateRequest: ++updateSequence,
        title,
        text,
        ...(action && { left: { label: tr("Later"), act: "dismiss" } }),
        right: action
          ? { label: action, act: "update" }
          : { label: tr("OK"), act: "dismiss" },
      });
    });
  },
  renamed: (file) => login.repair(file),
  // An update is waiting, or was taken back.
  offered: () => {
    presence?.refresh();
    if (bar?.isVisible()) updates.offer ? tellNews() : ui("offer");
  },
  progress: (text, percent) => {
    updateProgress = text;
    if (percent !== undefined)
      ui("update", { title: text, text: tr("You can keep working."), percent });
    refreshSettings();
  },
});
let updateProgress = "";
// What the bar mentions when it has nothing else to say, one at a time. That it
// asks less since the update, that it keeps itself up to date, and then each
// update that’s waiting.
let quietOpen = false;
function tellNews() {
  if (waylandOnly || !config.onboarded || setup?.active) return;
  // They’ve read enough when setup closes. It waits for the next time.
  if (quietOpen) return void (quietOpen = false);
  if (config.asksLess === false)
    return ui("offer", {
      title: tr("MidSky asks less now"),
      text: tr(
        "It checks with you only when it matters, like before paying or deleting. You can go back to approving every step.",
      ),
      seen: "asks:seen",
      left: { label: tr("Change"), act: "settings", page: "ask" },
      right: { label: tr("OK"), act: "dismiss" },
    });
  if (updates.shouldTell(config.automaticUpdates))
    return ui("offer", {
      ...(updates.installs()
        ? {
          title: tr("MidSky keeps itself up to date"),
          text: tr(
            "Once a day, it gets new versions from GitHub and installs them when you quit. GitHub sees your internet address, but nothing you say or do.",
          ),
        }
        : {
          title: tr("MidSky checks for updates"),
          text: tr(
            "Once a day, it asks GitHub if there’s a new version. GitHub sees your internet address, but nothing you say or do.",
          ),
        }),
      seen: "daily:on",
      left: { label: tr("Turn off"), act: "daily:off" },
      right: { label: tr("Keep on"), act: "dismiss" },
    });
  const update = updates.offer;
  if (!update) return;
  const { version } = update;
  ui("offer", {
    ...(updates.ready
      ? {
        title: tr("MidSky {version} is ready", { version }),
        text: tr("It restarts in a few seconds and keeps your settings."),
        right: { label: tr("Restart"), act: "update:restart" },
      }
      : {
        title: tr("MidSky {version} is available", { version }),
        text: tr("This copy can’t update itself. Download the new one."),
        right: { label: tr("View release"), act: "update:page" },
      }),
    close: "update:later",
    left: { label: tr("Later"), act: "update:later" },
  });
}
async function checkForUpdates() {
  await updates.check();
}
function write(next) {
  // A full disk must not truncate the previous shortcut, approvals or keys.
  // Keep the new file private and on the same volume for replacement.
  const data = JSON.stringify(next);
  const staged = configPath + "." + randomUUID();
  const fd = fs.openSync(staged, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(staged, configPath);
  } catch (error) {
    fs.rmSync(staged, { force: true });
    throw error;
  }
  config = next;
  setCustomApps(config.customApps);
}
// The text of a setting's window never decides more than that setting.
function change(name, value) {
  if (manyScreens && !windowOnly.active && name === "workScreen") {
    workScreen.choose(value);
    // Discard the old stream, pending shares, context and any Carry on.
    stop();
    request = undefined;
    refreshSettings();
    return settings();
  }
  const next = setOption(config, name, value);
  if (name === "autoListen" && value && config.voice === false)
    throw Error("Turn on Voice first.");
  write(next);
  if (name === "oneWindow" || name === "shareControls") request = undefined;
  if (name === "automaticUpdates") updates.schedule(value);
  if (name === "show") applyPresence();
  if (name === "wakeWord") ui("wake", !config.privacyMode && !!value);
  if (name === "privacyMode") {
    if (value) {
      stop();
      ui("wake", false);
      clearOverlay();
    } else if (config.wakeWord) {
      ui("wake", true);
    }
  }
  if (name === "cursorCompanion") {
    showCursorCompanion({ state: value ? "idle" : "off" });
  }
  // These shape a session, so the next request starts a new one.
  if (
    [
      "language",
      "preferences",
      "speed",
      "localVoice",
      "voice",
      "shareControls",
      "oneWindow",
    ].includes(name)
  )
    stop();
  refreshSettings();
  return settings();
}
function settings() {
  if (waylandOnly)
    return {
      wayland: true,
      locale,
      platform: process.platform,
      language: languageCode(config.language),
      languages: languageCatalog(),
    };
  // A broken autostart path must not stop the rest of Settings from loading.
  const loginStatus = login.status();
  const connection = provider();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    automaticUpdates: config.automaticUpdates !== false,
    updatesItself: updates.installs(),
    updateProgress,
    provider: connection,
    configured: configured(),
    model: modelSettings(config, providerEnv)[connection] || chosen,
    models: modelSettings(config, providerEnv),
    locale,
    credentials: credentials(config, providerEnv),
    customBaseUrl: config.customBaseUrl || "",
    // Who turns speech into text: this computer or the AI itself.
    hears: hearsDirectly() ? "ai" : "here",
    language: languageCode(config.language),
    languages: languageCatalog(),
    preferences: config.preferences || "",
    slow: !!config.slow,
    reviewMode: reviewMode(),
    shareControls: config.shareControls === true,
    // Only these desktops can name their buttons.
    controlNames: !driver.hypr && !driver.gnome,
    pointerMode: pointerMode(config.pointerMode),
    speed: config.speed || "",
    shortcut,
    shortcutKeys: labels(shortcut),
    shortcutFixed: !!driver.gnome,
    show: config.show || "both",
    screens: manyScreens && !windowOnly.active ? workScreen.options() : [],
    oneWindow: windowOnly.active,
    windowSupported,
    startAtLogin: loginStatus.enabled,
    startAtLoginAvailable: loginStatus.available,
    startAtLoginError: loginStatus.error,
    startedAtLogin,
    voice: config.voice !== false,
    speakReplies: !!config.speakReplies,
    wakeWord: !!config.wakeWord,
    noiseSuppression: config.noiseSuppression !== false,
    voiceMode: config.voiceMode || "command",
    voiceRate: config.voiceRate ?? 1,
    voiceName: config.voiceName || "",
    micDeviceId: config.micDeviceId || "",
    voicePersonality: config.voicePersonality?.profile || "professional",
    piperInstalled: tts.hasPiper(),
    shortcutTrainer: !!config.shortcutTrainer,
    cursorCompanion: !!config.cursorCompanion,
    privacyMode: !!config.privacyMode,
    pauseOnlyOnHotkey: config.pauseOnlyOnHotkey !== false,
    spendingLimitUsd: getTrustStores().usageMeter.load().limitUsd,
    autoListen: listensOnOpen(config, {
      voiceHere: !!whisper,
      direct: hearsDirectly(),
    }),
    packagedVoice: !!whisper,
    onboarded: !!config.onboarded,
    setupStep: config.setupStep || "",
    platform: process.platform,
    hypr: !!driver.hypr,
    gnome: !!driver.gnome,
    permissions: permissionState(),
  };
}
function hearsDirectly() {
  const id = provider();
  return (
    isLive(id) ||
    (id === "openrouter" && !!config.routerAudio) ||
    (id === "chatgpt" && !config.localVoice)
  );
}
function refreshSettings() {
  if (waylandOnly) return;
  const data = settings();
  ui("prefs", data);
  setup?.send("prefs", data);
}
// Handlers answer only MidSky's own bar and setup window, never a frame
// inside them.
const fromBar = (event) =>
  bar &&
  !bar.isDestroyed() &&
  event.sender === bar.webContents &&
  event.senderFrame === bar.webContents.mainFrame;
const ours = (event) => setup?.owns(event) || fromBar(event);
function handle(name, fn) {
  setupHandler(name, (event, ...args) => {
    if (!ours(event)) throw Error("Unknown window.");
    return fn(...args);
  });
}
setupHandler("set", (event, name, value) => {
  if (
    !ours(event) ||
    (name === "oneWindow" && (!fromBar(event) || (value && !windowSupported)))
  )
    throw Error("That setting couldn’t be changed.");
  return change(name, value);
});
handle("account", (login) => account(login === true));
handle("checkUpdates", checkForUpdates);
handle("startAtLogin", (enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  login.set(enabled);
  refreshSettings();
  return settings();
});
handle("openLink", (address) => {
  const url = URL.parse(address);
  if (url?.protocol !== "https:" || url.username || url.password)
    throw Error("MidSky only opens secure web addresses.");
  return shell.openExternal(url.href);
});
handle("openSetup", (step) => setup.open(step));
handle("pickFolder", async () => {
  const result = await dialog.showOpenDialog(bar, {
    properties: ["openDirectory"],
  });
  const search = getDesktopSearch();
  if (!result.canceled && result.filePaths[0]) {
    const current = search.getFolders();
    const next = [...new Set([...current, result.filePaths[0]])];
    search.setFolders(next, { approved: true });
    search.reindex();
  }
  return { folders: search.getFolders() };
});
handle("featureAction", async (kind, action, payload) => {
  if (kind === "voiceSettings") {
    const osName =
      { darwin: "mac", win32: "win", linux: "linux" }[process.platform] ||
      process.platform;
    const dirs = [
      path.join(
        __dirname,
        "..",
        "vendor",
        "piper",
        `${osName}-${process.arch}`,
      ),
      path.join(__dirname, "..", "vendor", "piper"),
    ];
    const piperVoices = [];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith(".onnx") && !piperVoices.includes(f))
          piperVoices.push(f);
      }
    }
    return {
      personalities: listPersonalities().map((p) => ({
        id: p.id,
        name: p.name,
      })),
      piperVoices,
    };
  }
  if (kind === "searchKb") {
    const search = getDesktopSearch();
    if (action === "reindex") search.reindex();
    if (action === "remove" && typeof payload === "string") {
      search.setFolders(
        search.getFolders().filter((f) => f !== payload),
        { approved: true },
      );
    }
    return {
      folders: search.getFolders(),
      kbCount: getKnowledgeBase().listCollections?.().length ?? 0,
    };
  }
  if (kind === "monitors") {
    const store = new MonitorStore(app.getPath("userData"));
    if (action === "pause" && payload) store.pause(payload);
    if (action === "resume" && payload) store.resume(payload);
    if (action === "remove" && payload) store.remove(payload);
    return { monitors: store.list() };
  }
  if (kind === "accounts") {
    if (action === "oauth" && payload?.provider) {
      const { startOAuthLoopbackFlow } = require("./connectors/oauth-wizard");
      const clientId =
        payload.clientId ||
        process.env[
        `MIDSKY_${String(payload.provider).toUpperCase()}_CLIENT_ID`
        ];
      if (!clientId) {
        throw Error(
          `Set MIDSKY_${String(payload.provider).toUpperCase()}_CLIENT_ID or provide an OAuth clientId.`,
        );
      }
      const tokens = await startOAuthLoopbackFlow({
        provider: payload.provider,
        clientId,
        openExternal: (url) => shell.openExternal(url),
      });
      if (payload.provider === "google_calendar") {
        write({ ...config, calendarAccount: payload.provider });
      } else {
        write({ ...config, emailAccount: payload.provider });
      }
      refreshSettings();
      return {
        emailConnected: !!config.emailAccount,
        calendarConnected: !!config.calendarAccount,
        oauthConnected: tokens.provider,
        approvalRequired: true,
      };
    }
    return {
      emailConnected: !!config.emailAccount,
      calendarConnected: !!config.calendarAccount,
      approvalRequired: true,
    };
  }
  if (kind === "account") {
    const client = getBackendClient();
    if (action === "login" && payload) {
      await ensureLocalBackendRunning(payload.backendUrl);
      const status = await client.login(payload);
      refreshSettings();
      return status;
    }
    if (action === "register" && payload) {
      await ensureLocalBackendRunning(payload.backendUrl);
      const status = await client.register(payload);
      refreshSettings();
      return status;
    }
    if (action === "logout") {
      const status = await client.logout();
      refreshSettings();
      return status;
    }
    if (action === "openPortal") {
      const rawUrl = String(
        payload?.backendUrl || client.getStatus().backendUrl || "http://127.0.0.1:9555",
      );
      const parsed = URL.parse(rawUrl);
      const isLocalHttp =
        parsed?.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(parsed.hostname);
      if (parsed && (parsed.protocol === "https:" || isLocalHttp)) {
        await shell.openExternal(parsed.href);
      }
      return client.getStatus();
    }
    return client.getStatus();
  }
  if (kind === "syncPlugins") {
    if (action === "toggleSync") {
      write({ ...config, encryptedSync: !config.encryptedSync });
      refreshSettings();
    }
    return {
      syncEnabled: !!config.encryptedSync,
      pluginsDir: path.join(app.getPath("userData"), "plugins"),
    };
  }
  if (kind === "trustControl") {
    const stores = getTrustStores();
    if (action === "setLimit" && payload !== undefined) {
      stores.usageMeter.setLimit(Number(payload));
      refreshSettings();
    }
    if (action === "clearActivity") {
      stores.activityLog.clear();
    }
    if (action === "deleteAllData") {
      const res = deleteAllUserData(app.getPath("userData"));
      memoryStore = null;
      knowledgeBase = null;
      desktopSearch = null;
      clipboardIntel.clear();
      return {
        deleted: res.deleted,
        usage: stores.usageMeter.load(),
        activity: [],
      };
    }
    return {
      usage: stores.usageMeter.load(),
      activity: stores.activityLog.list(8),
      policies: stores.permissionPolicy.load(),
    };
  }
  if (kind === "privacyDashboard") {
    const center = getPermissionCenter();
    if (action === "togglePerm" && payload?.id) {
      center.setPermission(payload.id, Boolean(payload.enabled));
    }
    if (action === "revokeExternal") {
      center.revokeAllExternal();
    }
    if (action === "terminateSession") {
      stop();
    }
    if (action === "exportData") {
      const out = path.join(
        app.getPath("downloads"),
        `midsky-privacy-export-${Date.now()}.json`,
      );
      fs.writeFileSync(out, exportPrivacyData(app.getPath("userData")), {
        mode: 0o600,
      });
      return { exportedFile: out };
    }
    if (action === "deleteAllData") {
      deletePrivacyData(app.getPath("userData"));
    }
    const conn = provider();
    return buildPrivacySnapshot({
      provider: conn || "none",
      isLocalProvider: conn === "local" || conn === "ollama",
      micActive: voice || (!!config.wakeWord && !config.privacyMode),
      screenActive: !!sharing?.active,
      accessibleFolders: getDesktopSearch().getFolders(),
      connectedIntegrations: [],
      userDataDir: app.getPath("userData"),
      permissionCenter: center,
    });
  }
  return {};
});
// Setup reports where it is. Once somebody reaches the practice, MidSky is
// ready to use, so closing the window there doesn't start it over next time.
const onboard = (next) => ({
  ...next,
  onboarded: true,
  reviewMode: next.reviewMode || reviewMode(),
});
function remember(step) {
  const next = setOption(config, "setupStep", step);
  write(["practice", "ready"].includes(step) ? onboard(next) : next);
  presence?.refresh();
}
handle("setup", async (action, value) => {
  if (action === "begin") return setup.begin();
  if (action === "checkWhisper" && linux && !waylandOnly) return whisperReady();
  if (action === "card") return setup.card;
  if (action === "helperKind") return setup.kind;
  if (action === "helper" && ["ctl", "scr"].includes(value))
    return setup.showHelper(value);
  if (action === "listen") {
    if (!whisperLanguage(config.language)) throw Error("Typing only.");
    return setup.startTrial(
      (signal) => ready("whisper", fetch, signal),
      (trialId) => {
        bar.showInactive();
        ui("listen", trialId);
      },
    );
  }
  if (action === "quiet") return setup.stopTrial();
  if (action === "showBar") return show();
  if (action === "finish") {
    const next = onboard(config);
    delete next.setupStep;
    write(next);
    setup.close();
    refreshSettings();
    quietOpen = true;
    return show();
  }
});
// ChatGPT's own sign-in program. People who already have one keep it.
handle("connector", async () => {
  try {
    return void codex.command();
  } catch {
    let last = 0;
    await installConnector({
      progress: (done, total) => {
        if (done < total && Date.now() - last < 150) return;
        last = Date.now();
        setup.send("connector", { done, total });
      },
    }).catch((error) => {
      throw Error(
        {
          space: "There isn’t enough free space for the ChatGPT connector.",
          changed:
            "The ChatGPT connector didn’t arrive intact, so MidSky threw it away. Try again.",
        }[error.kind] ||
        "The ChatGPT connector couldn’t be downloaded. Check your internet connection.",
      );
    });
  }
});
handle("onDevice", async (action) => {
  if (action === "download") onDevice.download();
  else if (action === "cancel") await onDevice.cancel();
  return onDevice.state();
});
handle("shortcut", async (action, value) => {
  if (action === "record") return hotkey.pause();
  let result;
  if (action === "cancel") hotkey.resume();
  else if (action === "change") {
    result = await hotkey.change(value, (next) => {
      if (next !== config.shortcut) write({ ...config, shortcut: next });
    });
  } else return;
  // A failed change or cancellation may also lose the original registration.
  if (shortcut !== hotkey.current) {
    shortcut = hotkey.current;
    refreshSettings();
  }
  return result?.error ? { ...result, keys: labels(value) } : result;
});
// Connect only after the service accepted the key. Until then, the AI that
// worked before stays in place. Only the latest choice can replace it.
let connectionRequest = 0;
handle("connect", async (choice) => {
  const request = ++connectionRequest;
  const { connection, model, key = "", address } = choice || {};
  if (typeof key !== "string" || typeof model !== "string")
    throw Error("Choose a model first.");
  const same = connection === provider() && config.provider;
  const prepare = () =>
    saveConfig(
      config,
      {
        ...config,
        provider: connection,
        model,
        key: key.trim(),
        baseUrl: address ?? config.customBaseUrl,
        preferences: config.preferences || "",
        reviewMode: reviewMode(),
        shareControls: same ? config.shareControls : false,
      },
      safeStorage,
      providerEnv,
    );
  // Check the form first, so a key is only ever sent to its own service.
  const original = config;
  let next = prepare();
  const secret = readKey(connection, next, safeStorage, providerEnv);
  // Setup chooses from the signed-in catalog. A ChatGPT shortcut in
  // Settings can name a model this account doesn't offer.
  const checkModel = same && connection === "chatgpt";
  // Setup tests the selection before sending the address. More models in
  // Settings reuses the saved address and has only fetched the catalogue.
  const checkLocal =
    connection === "custom" &&
    address === undefined &&
    localServer(next.customBaseUrl) &&
    model !== config.models?.custom;
  if (
    checkModel ||
    checkLocal ||
    (slots[connection] && connection !== "custom" && (key || !same))
  ) {
    try {
      if (checkModel) {
        const available = await account(false);
        if (!available.some((m) => m.id === model))
          throw Error("Select an available ChatGPT vision model in Settings.");
      } else if (checkLocal) {
        const { models } = await inspectServer(
          next.customBaseUrl,
          secret,
          fetch,
          model,
        );
        if (models[0]?.id !== model || !models[0].sees)
          throw Error(tr("Can’t see pictures, so it can’t help on screen."));
      } else await checkKey(connection, model, secret);
    } catch (error) {
      if (request !== connectionRequest) return null;
      throw error.text ? Error(tr(error.text, error.values)) : error;
    }
    if (request !== connectionRequest) return null;
    // Keep settings and setup progress saved during the check.
    if (config !== original) next = prepare();
  }
  // A new AI never inherits permission to be sent sound as soon as the
  // bar opens. A “no” to listening stays a no.
  if (!same && next.autoListen) delete next.autoListen;
  // Speech stays here whenever MidSky brings its own speech server.
  next.routerAudio =
    connection === "openrouter" &&
    !whisper &&
    !!routerList?.find((m) => m.id === model)?.audio;
  next.onboarded = !!config.onboarded;
  const before = reviewMode();
  write(next);
  chosen = "";
  stop();
  refreshSettings();
  // “Never ask” was a choice for the AI they had. Say that it ended.
  if (next.reviewMode !== before)
    end("notice", {
      title: tr("MidSky asks again"),
      text: tr(
        "You switched AI, so it checks with you before anything that matters.",
      ),
      left: { label: tr("Change"), act: "settings", page: "ask" },
      right: { label: tr("OK"), act: "dismiss" },
    });
  return settings();
});
handle("forgetKey", () => {
  const slot = slots[provider()];
  if (!slot) return settings();
  connectionRequest++;
  const next = { ...config };
  if (next.autoListen) delete next.autoListen;
  delete next[slot];
  write(next);
  stop();
  refreshSettings();
  return settings();
});
handle("inspectServer", (address, key, name) =>
  inspectServer(
    address,
    typeof key === "string" && key ? key.trim() : readSavedServerKey(address),
    fetch,
    name,
  ).catch((error) => {
    throw error.text ? Error(tr(error.text, error.values)) : error;
  }),
);
// A saved key belongs to one address and is never sent to another.
function readSavedServerKey(address) {
  const next = { ...config, customBaseUrl: normalizeBaseUrl(address) };
  return readKey("custom", next, safeStorage, providerEnv) || "";
}
let routerList;
// Everything the current service offers, for people who want another model.
handle("models", async () => {
  const id = provider();
  const list = {
    openrouter: async () => (routerList = await catalog()),
    trustedrouter: trustedRouterModels,
    vercel: gatewayModels,
    deepseek: async () =>
      deepseekModels(readKey("deepseek", config, safeStorage, providerEnv)),
    chatgpt: () => account(false),
    ollama: async () =>
      (await discover("ollama", fetch, false)).models.map((id) => ({ id })),
    custom: async () =>
      (
        await inspectServer(
          config.customBaseUrl,
          readSavedServerKey(config.customBaseUrl),
        )
      ).models.filter((m) => m.sees !== false),
  }[id];
  return list ? (await list()).map((m) => ({ id: m.id })) : [];
});
const openMicrophone = () =>
  shell.openExternal(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );
const oldAccess =
  mac && app.isPackaged
    ? new OldAccess(path.join(process.resourcesPath, "../Info.plist"))
    : null;
handle("permissions", async (action) => {
  // Only for something that's off, and only after a press on its button.
  const off = { input: "allow", screen: "allow", mic: "settings" }[action];
  const cleared =
    off && oldAccess && permissionState()[action] === off
      ? await oldAccess.clear(action)
      : false;
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  // GNOME grants input and screen access through the same portal.
  if (driver.gnome && (action === "input" || action === "screen"))
    await testSharing();
  if (action === "screen" && linux && !driver.gnome) {
    if ((!driver.hypr && !driver.x11) || windowOnly.active || !canCheck())
      throw Error("Stop the current task and check again.");
    checkingComputer = true;
    const { signal } = guard;
    try {
      if (!(await testFrame(signal)))
        throw Error("MidSky couldn’t see the screen.");
      signal.throwIfAborted();
    } finally {
      checkingComputer = false;
    }
  }
  if (action === "screen" && mac)
    shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  // Ask with the system's own prompt. A “no” comes back as the new state.
  if (action === "askMic" && mac)
    await requestMicrophone(systemPreferences, null).catch(() => { });
  if (action === "mic" && mac)
    // With the old entry gone, macOS can ask again in its own window.
    await requestMicrophone(
      systemPreferences,
      cleared && permissionState().mic === "allow" ? null : openMicrophone,
    ).catch(() => { });
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  if (action === "help" && linux)
    shell.openExternal(
      "https://github.com/praiseikebuwa/midsky/blob/main/docs/linux.md",
    );
  return permissionState();
});
// Both setup and Computer check discard the picture locally. Hyprland
// needs no stream. Release Electron's stream even if decoding fails.
let checkingComputer = false;
function canCheck() {
  return (
    !busy &&
    !voice &&
    !reviewing() &&
    !checkingComputer &&
    !numbers.active &&
    !setup?.trial
  );
}
async function testFrame(signal) {
  if (driver.hypr) {
    await capture(signal);
    return true;
  }
  const token = epoch;
  try {
    const frame = await media("frame");
    signal.throwIfAborted();
    return !nativeImage.createFromDataURL(frame).isEmpty();
  } finally {
    if (token === epoch && !busy && !voice) ui("release");
  }
}
// Only the bar can request the full report.
setupHandler("testAccess", async (event) => {
  if (!fromBar(event) || !canCheck())
    throw Error("Stop the current task and check again.");
  const { signal } = guard;
  checkingComputer = true;
  let portalMonitor, portalPointer;
  try {
    const report = await computerCheck({
      signal,
      permissions: permissionState(),
      restricted: windowOnly.active,
      capture: async () => {
        if (driver.gnome) {
          await testSharing(async () => {
            // These facts disappear when we release the portal. Either
            // check can fail without discarding a successful test image.
            const { bounds } = driver.portal;
            portalMonitor = portalDisplay(screen.getAllDisplays(), bounds);
            portalPointer = portalPoint(
              await driver.cursor().catch(() => null),
              bounds,
              portalMonitor,
            );
          });
          return true;
        }
        return testFrame(signal);
      },
      display: () =>
        windowOnly.active || driver.hypr
          ? primary()
          : driver.gnome
            ? portalMonitor
            : shared(),
      focus: compositor
        ? undefined
        : () =>
          mac
            ? frontWindow()?.match(/:[1-9]\d*$/)
            : linux
              ? driver.keyboardTarget?.(signal)
              : driver.active?.(),
      pointer: driver.gnome ? () => portalPointer : cursor,
      voice:
        config.voice === false ? "off" : hearsDirectly() ? "remote" : "local",
      speech: async () => {
        await ready("whisper", fetch, signal);
        return true;
      },
    });
    signal.throwIfAborted();
    refreshSettings();
    return report;
  } finally {
    checkingComputer = false;
  }
});
const layout = new BarBounds();
const trimBar = () => {
  if (!windows || !layout.last) return;
  const { scaleFactor } = screen.getDisplayMatching(bar.getBounds());
  trim(bar, layout.last, scaleFactor, driver.resize);
};
function position(size) {
  const bounds = bar.getBounds();
  const next = layout.fit(screen, bounds, size);
  if (Object.keys(next).some((key) => next[key] !== bounds[key])) {
    bar.setBounds(next);
    trimBar();
  }
  // macOS draws the shadow from the shape of the window's contents.
  if (mac) bar.invalidateShadow();
}
// The icon, the shortcut and a second launch all lead here.
function open() {
  if (waylandOnly || config.onboarded) return show();
  if (setup.active) return setup.returnToWindow();
  return setup.open(config.setupStep || "welcome");
}
// What the menu says. Trouble comes first, with the way to fix it.
function presenceState() {
  const state = {
    tr,
    keys: labels(shortcut),
    busy: busy || reviewing(),
    listening: waylandOnly || config.voice === false ? undefined : voice,
    updates: !waylandOnly,
    updateReady: !!updates.ready,
    settings: !waylandOnly,
    text: tr("Ready"),
  };
  if (waylandOnly) return state;
  const off = (text, label, id) =>
    Object.assign(state, { kind: "warn", text: tr(text), fix: { id, label } });
  const { mic, input, screen } = permissionState();
  if (reviewing())
    Object.assign(state, { kind: "warn", text: tr("Waiting for you") });
  else if (busy)
    Object.assign(state, { kind: "busy", text: doingNow || tr("Working") });
  else if (voice) Object.assign(state, { kind: "busy", text: tr("Listening") });
  else if (!config.onboarded)
    off("Setup isn’t finished", tr("Finish setup"), "setup");
  else if (config.voice !== false && ["settings", "restricted"].includes(mic)) {
    off("Microphone is off", tr("Turn on microphone"), "mic");
    state.listening = undefined;
  } else if (mac && (input !== "ready" || screen !== "ready"))
    off("Some access is off", tr("Turn on access"), "access");
  return state;
}
function applyPresence() {
  presence.apply(config.show || "both");
}
function choose(id) {
  if (id === "stop") return stop();
  if (id === "quit") return app.quit();
  if (id === "updates") return checkForUpdates();
  if (id === "setup") return open();
  if (id === "access") return setup.open("access");
  if (id === "mic") return openMicrophone();
  if (id === "show") return open();
  // Settings has boxes to type in, such as for a key. While MidSky listens,
  // the bar would give the keyboard back to another app at the first sound.
  if (id === "settings" && voice) stop();
  show({ listen: false });
  if (id === "listen") ui("listen");
  if (id === "settings") ui("open", "main");
}
// Opening the bar starts listening. Coming back to one that was only out of
// the way, or opening it for something else, doesn't.
async function show({ listen = true } = {}) {
  if (!bar || bar.isDestroyed()) return;
  const opened =
    listen && !bar.isVisible() && !visibility?.parked && !setup?.active;
  const away = !bar.isVisible() && !visibility?.parked;
  visibility?.cancelFocus?.();
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) {
    candidate = undefined;
    if (windowOnly.active && windowSupported && !busy) {
      const token = epoch;
      // On Windows the UI Automation token includes process start time.
      // A recycled handle alone cannot authorize a new selection.
      const intended = await (
        process.platform === "win32"
          ? Promise.resolve(guard.access.focus()).then((focus) => focus?.window)
          : identifyWindow()
      ).catch(() => null);
      if (bar.isDestroyed() || token !== epoch) return;
      candidate = intended;
    }
    if (waylandOnly) {
      if (busy) stop();
      const { signal } = guard;
      const target = await wayland.target(signal).catch((error) => ({ error }));
      if (signal.aborted || bar.isDestroyed()) return;
      previous = target;
    } else noteWindow();
  }
  // With one display there's nothing to find out, so it shows at once.
  if (away && manyScreens && workScreen.all().length > 1) await bringBar();
  if (bar.isDestroyed()) return;
  // Hyprland gives the keyboard to a window that appears, not to one that asks.
  if (driver.hypr && bar.isVisible() && !bar.isFocused()) bar.hide();
  bar.show();
  bar.focus();
  guard.access.warm?.();
  ui("focus");
  if (waylandOnly && previous?.error) problem(previous.error.message);
  tellNews();
  if (opened && !busy && !voice && !windowOnly.active) ui("opened");
}
// The app that gets the keyboard back on a Mac.
const lastApp =
  mac &&
  new LastApp({
    read: frontApp,
    top: () => require("./controls/window-mac").topApp(process.pid),
    delay,
  });
// Without this, the keyboard stays with MidSky after somebody clicked the bar.
function hideBar() {
  bar.hide();
  if (mac) lastApp.restore(guard.signal, 1).catch(() => { });
}
// The window that gets the keyboard back. A click on MidSky's icon puts the
// taskbar in front, and text typed there would go to Windows Search. People mean
// the window from before, unless that's gone.
function noteWindow() {
  const window = driver.active?.();
  if (!driver.passing?.(window)) previous = window;
  else if (!driver.standing(previous)) previous = undefined;
}
// Start and Windows Search close when the bar opens. If they got the keyboard,
// they'd open again and take the text. Left to choose, Windows takes the taskbar.
function origin() {
  if (!previous || driver.cloaked?.(previous))
    previous = driver.latest?.() ?? undefined;
  return previous;
}
// It opens on the screen in use, unless the person dragged it somewhere.
async function bringBar() {
  try {
    const display = (await windowDisplay()) ?? pointerDisplay();
    const place = layout.open(display.workArea, bar.getBounds());
    if (!place) return;
    bar.setBounds(place);
    // Between displays with another scale, Windows sizes it for the old one.
    if (windows) bar.setBounds(place);
    trimBar();
  } catch {
    // It opens where it was.
  }
}
// The bar stays above other windows, so it would cover GNOME's dialog.
async function share() {
  if (!driver.gnome) return;
  const token = epoch;
  if (!driver.ready() && bar.isVisible()) {
    visibility.parked = true;
    bar.hide();
  }
  try {
    await driver.open();
  } finally {
    // After Stop, the bar may be hidden for the next request instead.
    if (token === epoch) visibility.restore();
  }
}
// Checking the permission isn't a reason to keep sharing.
async function testSharing(inspect) {
  const token = epoch;
  try {
    await share();
    if (token !== epoch) throw Error("Cancelled");
    await capture();
    if (token !== epoch) throw Error("Cancelled");
    if (inspect) await inspect();
  } finally {
    if (token === epoch) {
      if (!busy && !voice) driver.close();
      show({ listen: false });
    }
  }
}
// While MidSky waits for the first words, the bar keeps the keyboard, so
// people can type instead. It hands it back as soon as they speak.
let holding = false;
// They're still speaking, so there's no work to pause yet.
let hearing = false;
// When a window gets the keyboard back, the ring around its text box fades in
// again. The first picture waits for that, or the next one looks different.
let handedBack = -Infinity;
const rested = () => delay(Math.max(0, handedBack + 250 - performance.now()));
let barFocusVersion = 0;
let voiceHandoff;
// Windows can report the destination before Electron reports the blur. Wait
// within the usual foreground deadline and only for this handoff.
async function voiceReleased(target, version, token) {
  const current = () =>
    token === epoch && version === barFocusVersion && !bar.isDestroyed();
  const active = () => {
    const window = driver.active();
    // Opened from an empty desktop, the bar has no window to go back to. Then
    // it only has to let go.
    const waits = !target || window === target;
    return waits && bar.isFocused() ? null : window;
  };
  try {
    const window = await foreground(
      active,
      () => {
        if (!current()) throw Error("Cancelled");
      },
      delay,
      { expected: target, passing: driver.passing },
    );
    return (
      current() &&
      !bar.isFocused() &&
      (!target || (window === target && driver.active() === target))
    );
  } catch {
    return false;
  }
}
function handBack() {
  if (!holding || holding === "interrupted") return;
  holding = false;
  if (!bar || bar.isDestroyed()) return;
  // macOS doesn't always tell MidSky that a click brought it forward.
  if (!bar.isFocused() && !(mac && lastApp.forward)) return;
  handedBack = performance.now();
  const version = barFocusVersion;
  if (driver.hypr) voiceHandoff = hyprlandReleased(version, guard.signal);
  else if (linux || mac) voiceHandoff = barReleased(version, epoch);
  else if (letGo(bar, origin(), driver.focus) && bar.isFocused())
    voiceHandoff = voiceReleased(previous, version, epoch);
}
// A Mac, X11 and GNOME give it back the way they do for a typed request.
async function barReleased(version, token) {
  const current = () =>
    token === epoch && version === barFocusVersion && !bar.isDestroyed();
  try {
    await release();
    for (let i = 0; i < 10 && current() && bar.isFocused(); i++)
      await delay(40);
    return current() && !bar.isFocused();
  } catch {
    return false;
  }
}
// Hyprland can report success before XWayland delivers the blur. Never
// release focus for a stale turn or dispatch a key on a successful exit
// code alone. The batch still checks its own target before each key.
async function hyprlandReleased(version, signal) {
  const current = () =>
    !signal.aborted && version === barFocusVersion && !bar.isDestroyed();
  try {
    const active = await driver.activeWindow(signal);
    if (!current() || !bar.isFocused() || active?.pid !== process.pid)
      return false;
    await driver.release(signal);
    for (let i = 0; i < 10 && current() && bar.isFocused(); i++)
      await delay(40);
    if (!current() || bar.isFocused()) return false;
    const target = await driver.activeWindow(signal);
    return (
      current() && !bar.isFocused() && !!target && target.pid !== process.pid
    );
  } catch {
    return false;
  }
}
// People can click the bar between two spoken requests, or while they speak.
// Nothing is running then, so it isn't a takeover. The bar keeps the keyboard
// until they speak again, or until the request they're saying starts. If
// they typed in it, such as in Settings, it stays there. Their next letters must
// not end up in another app, so the request pauses instead.
function barFocused() {
  // Hyprland did this while the bar came back, and it's being undone.
  if (visibility?.handoff?.expected) return;
  barFocusVersion++;
  // Refocusing during work must pause it. Remember the click for the
  // *next* spoken request only, if the person hasn't started typing.
  if (voice) holding = busy && !hearing ? "interrupted" : "clicked";
}
function barTyped({ type }) {
  if (driver.hypr && voiceHandoff && type === "keyDown") barFocusVersion++;
  if (
    type === "keyDown" &&
    (holding === "clicked" || holding === "interrupted")
  )
    holding = false;
}
async function release() {
  await share();
  if (!bar || bar.isDestroyed()) return;
  const focused = bar.isFocused();
  if (mac && (focused || lastApp.forward)) {
    handedBack = performance.now();
    if (focused) bar.blur();
    await lastApp.restore(guard.signal, 3);
    // macOS can take a while, and the ring only starts to fade in after that.
    handedBack = performance.now();
    return;
  }
  if (!focused) {
    if (driver.gnome) await driver.release();
    return;
  }
  handedBack = performance.now();
  if (driver.hypr) {
    await driver.release();
    // The bar hears about it a little later. Until then, it wouldn't hide, and
    // it would be in the picture.
    for (let i = 0; i < 25 && !bar.isDestroyed() && bar.isFocused(); i++)
      await delay(10);
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    if (driver.gnome) await driver.release();
    return;
  }
  // Remember the window only if Windows agreed to give it the keyboard.
  let window;
  const forced = letGo(bar, origin(), (target) => {
    window = driver.focus?.(target) ? target : undefined;
  });
  return { forced, window };
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => {
      const now = Date.now();
      if (now - escapeTime < 1000) {
        stop();
        hideBar();
      } else {
        stop();
        watchEscape();
        clearTimeout(escapeTimer);
        escapeTimer = setTimeout(() => {
          if (!busy && !voice && !numbers.active)
            globalShortcut.unregister("Escape");
        }, 1050);
        end("note", tr("Stopped. Press Esc again to hide."));
      }
      escapeTime = now;
    });
}
function showCursorCompanion({
  state = "idle",
  text = "",
  options = [],
  x = 500,
  y = 500,
} = {}) {
  if (!overlay || overlay.isDestroyed()) return;
  if (state === "off") {
    overlay.setIgnoreMouseEvents(true);
    overlay.webContents.send("mark", { action: "cursor:state", state: "off" });
    return;
  }
  coverScreen();
  marks.show();
  clearTimeout(clearMarks);
  clearTimeout(pointerTimer);
  if (options.length) {
    overlay.setIgnoreMouseEvents(true, { forward: true });
  } else {
    overlay.setIgnoreMouseEvents(true);
  }
  overlay.webContents.send("mark", {
    action: "cursor:state",
    state,
    text,
    options,
    x,
    y,
  });
}
ipcMain.on("overlay:hover", (event, hovering) => {
  if (
    event.sender !== overlay?.webContents ||
    !overlay ||
    overlay.isDestroyed()
  )
    return;
  if (!config.cursorCompanion) {
    overlay.setIgnoreMouseEvents(true);
    return;
  }
  overlay.setIgnoreMouseEvents(!hovering, { forward: true });
});
ipcMain.on("overlay:choose", (event, option) => {
  if (event.sender !== overlay?.webContents) return;
  overlay?.setIgnoreMouseEvents(true, { forward: true });
  const chosen =
    typeof option === "string"
      ? option
      : option?.command || option?.label || "";
  if (chosen) void run(chosen);
});
function clearOverlay() {
  if (config.cursorCompanion) {
    showCursorCompanion({ state: "idle" });
    return;
  }
  clearTimeout(clearMarks);
  clearTimeout(pointerTimer);
  if (overlay && !overlay.isDestroyed()) {
    marks.hide();
    if (pointing) overlay.setContentProtection(false);
    pointing = false;
    overlay.webContents.send("clear");
  }
}
const sharing = createShare(async () => {
  if (windowOnly.active) return windowOnly.source();
  const selected = driver.gnome && driver.portal.bounds;
  if (driver.gnome && !selected) return null;
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 0, height: 0 },
  });
  if (!driver.gnome)
    return workScreen.source(
      sources,
      windows
        ? (display) =>
          display.id === screen.getPrimaryDisplay().id
            ? driver.primaryScreen()
            : driver.screenNumber(monitorPixels(display))
        : undefined,
    );
  return selected === driver.portal.bounds
    ? portalSource(sources, screen.getAllDisplays(), selected)
    : null;
});
// Without a chosen screen, a request works on the one with the window the person
// is in, or with their pointer if there is none. It stays there until it ends,
// so the picture, the checks and the input are always about the same screen.
// Between requests, live video follows the window, and never the pointer alone.
let placed,
  displayVersion = 0;
const pointerDisplay = () =>
  screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
const barDisplay = () => screen.getDisplayMatching(bar.getBounds());
// Undefined without a window, and null if it's unclear which screen it's on.
async function windowDisplay(signal = guard.signal) {
  let frame;
  if (windows) {
    const window = bar.isFocused()
      ? previous
      : await inFront(() => signal.throwIfAborted());
    frame = window && driver.frameOf?.(window);
    // Only the desktop and the taskbar say nothing about a display.
    if (
      window &&
      !frame &&
      !driver.desktop?.(window) &&
      !driver.passing?.(window)
    )
      return null;
  } else if (mac) {
    frame = topFrame();
    if (frame === null) return null;
  } else {
    frame = await x11Frame();
    if (frame === null) return null;
    if (frame && coversAll(frame)) return;
  }
  if (!frame) return;
  // Compare in the window's own units, also when two screens have different
  // scales. More than half of it must be on one screen.
  const [found] = workScreen.all().filter((display) => {
    const rect = areaOf(display);
    const overlap = (start, size) =>
      Math.max(
        0,
        Math.min(frame[start] + frame[size], rect[start] + rect[size]) -
        Math.max(frame[start], rect[start]),
      );
    return (
      2 * overlap("x", "width") * overlap("y", "height") >
      frame.width * frame.height
    );
  });
  return found ?? null;
}
// A command at the pointer is about what's under it, whatever has the keyboard.
const atPointer = (steps) =>
  steps.length === 1 &&
  steps[0].x == null &&
  (steps[0].action === "scroll" || steps[0].action.includes("click"));
const idleDisplay = () => !busy && executing === undefined && !reviewing();
// Run this on the right screen, unless the request ends first.
async function inPlace(run) {
  const token = epoch;
  await followScreen();
  if (token !== epoch) throw Error("Cancelled");
  return run();
}
async function followScreen({ pointer = false, idle = false } = {}) {
  if (!multiple() || !workScreen.automatic || numbers.active) return;
  const token = epoch;
  if (!idle && placed === token) return;
  const { signal } = guard;
  if (voiceHandoff && !(await voiceHandoff)) return;
  // When it's unclear, stay where it was. The checks before each input still
  // decide.
  let display = pointer
    ? undefined
    : await windowDisplay(signal).catch(() => null);
  if (display === undefined && !idle) display = pointerDisplay();
  if (
    signal.aborted ||
    token !== epoch ||
    numbers.active ||
    reviewing() ||
    (idle && !idleDisplay())
  )
    return;
  if (display) workOn(display);
  if (!idle) placed = token;
}
// The last two pictures for an AI, and the last two of the display before. A
// live conversation can still answer one of those.
let pictures = [];
let left = { pictures };
function workOn(display) {
  const from = shared();
  if (!workScreen.follow(display.id)) return false;
  displayVersion++;
  left = { pictures, display: from };
  pictures = [];
  // An open picture, and anything read from it, is about the other screen.
  guard.moved();
  sharing.end();
  ui("release");
  clearOverlay();
  return true;
}
// An app can open on another screen, or a link can bring a window forward there.
// MidSky did that itself, so it goes on there, unless the person did something.
// It never opens or clicks anything again.
async function followedStep(action, { hand, atApp }) {
  const from = shared().id;
  const touched = () => {
    const now = guard.hands();
    return ["clicks", "strokes"].some(
      (k) => hand[k] != null && now[k] - hand[k] > (hand.own[k] ?? 0),
    );
  };
  // Linux doesn't say what the person clicked. Only an app that MidSky just
  // opened is surely its own doing.
  if (hand.clicks == null && action !== "open") return false;
  const { signal } = guard;
  // An app can take a moment to come forward.
  for (let i = 0; i < (action === "open" ? 12 : 1); i++) {
    if (i) await delay(100);
    signal.throwIfAborted();
    if (touched()) return false;
    if (atApp && !atApp()) continue;
    const display = await windowDisplay(signal);
    signal.throwIfAborted();
    if (display && display.id !== from)
      return !touched() && !bar.isFocused() && workOn(display);
    if (atApp) return false;
  }
  return false;
}
function cancel({ keepWarm = true } = {}) {
  clearThinkingBar();
  browser.cancel();
  // Words can interrupt before we know the whole command.
  guard.reset(numbers.active, { keepWarm });
  disarm();
  voiceHandoff = undefined;
  epoch++;
  placed = undefined;
  ui("cancel");
  if (!numbers.active) clearOverlay();
}
function stop(message = "") {
  speaker.stop();
  wakeListener.reset();
  voiceSession.stop();
  activityMonitor.stop();
  activeAgent?.stop();
  activeAgent = null;
  activeSupervisor?.stop();
  activeSupervisor = null;
  const blocked = message && guard.blocked && guard.reason;
  windowOnly.clear();
  candidate = undefined;
  forgetLesson();
  setup?.stopTrial();
  numbers.clear();
  shortcuts.reset();
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel({ keepWarm: false });
  sharing.end();
  pictures = [];
  left = { pictures };
  live?.close();
  live = null;
  // Ends GNOME's screen sharing. Only a new command or voice session opens it.
  driver.close?.();
  // Release the OCR pool with the session; a new one is built on demand.
  closeLabelWorker();
  voice = busy = holding = false;
  visibility?.cancelFocus?.();
  visibility?.restore(false);
  presence?.setToolTip("MidSky");
  globalShortcut.unregister("Escape");
  ui("reset");
  if (blocked) {
    const text = unsure(tr, blocked, false);
    request = null;
    end("notice", text);
    companionServer?.broadcast({
      activeTask: "Paused",
      chatReply: {
        conversationId: companionServer.lastConversationId,
        text,
        kind: "notice",
      },
    });
    backendClient?.broadcast({
      activeTask: "Paused",
      chatReply: {
        conversationId: companionServer?.lastConversationId,
        text,
        kind: "notice",
      },
    });
  } else if (message) {
    problem(message);
    companionServer?.broadcast({
      activeTask: "Paused",
      chatReply: {
        conversationId: companionServer.lastConversationId,
        text: message,
        kind: "error",
      },
    });
    backendClient?.broadcast({
      activeTask: "Paused",
      chatReply: {
        conversationId: companionServer?.lastConversationId,
        text: message,
        kind: "error",
      },
    });
  }
}
function listeningTip() {
  return liveModels[provider()] || provider() === "minicpm"
    ? tr("MidSky · Sharing screen and microphone")
    : tr("MidSky · Listening");
}
// Ran without the AI.
const ranHere = (request) =>
  !!request && (request.number !== undefined || isWorkflow(request.text));
function finish(message, kind = "done") {
  clearThinkingBar();
  if (
    config.pauseOnlyOnHotkey === false &&
    (guard.unverified || guard.unverifiedClick)
  ) {
    kind = "notice";
    // It held the rest back, because the keys would have gone somewhere else.
    const here =
      lesson || request === null || (!request && voice) || ranHere(request);
    if (here) request = null;
    else if (request) request.inspect = true;
    message =
      guard.lost && !here
        ? paused(tr("Paused · The target changed. Ask again."))
        : unsure(tr, guard.reason, !here);
  } else if (guard.unverifiedLaunch) {
    kind = "note";
    message = tr("Did that work?");
  }
  if (lesson && !lesson.editor) {
    request = null;
    if (
      guard.unverifiedLaunch ||
      kind === "notice" ||
      kind === "paused" ||
      (kind === "missed" && message)
    )
      forgetLesson();
    else if (lesson.failed) {
      forgetLesson();
      kind = "reply";
      message += "\n" + tr("Draft discarded. Use up to eight supported steps.");
    } else showProgress();
  }
  guard.reset(numbers.active, { keepWarm: true });
  restPointer();
  visibility?.restore();
  presence?.setToolTip(voice ? listeningTip() : "MidSky");
  disarm();
  voiceHandoff = undefined;
  placed = undefined;
  busy = false;
  if (holding === "interrupted") holding = "clicked";
  end(kind, message);
  if (message) {
    const wantsShot =
      /\b(?:screnshot|screenshot|screen\s*shot|capture\s*(?:screen|desktop|laptop)|show\s*(?:it|my\s*screen))\b/i.test(
        `${lastCompanionPrompt} ${message}`,
      );
    const sendReply = (imageBase64 = null) => {
      const payload = {
        activeTask: "Idle",
        chatReply: {
          conversationId: companionServer?.lastConversationId,
          text: message,
          kind,
          ...(imageBase64 ? { imageBase64 } : {}),
        },
      };
      companionServer?.broadcast(payload);
      backendClient?.broadcast(payload);
    };
    if (wantsShot) {
      lastCompanionPrompt = "";
      void captureDesktopJpegBase64()
        .then((b64) => sendReply(b64))
        .catch(() => sendReply(null));
    } else {
      lastCompanionPrompt = "";
      sendReply(null);
    }
  }
  if (message && (kind === "done" || kind === "reply")) {
    voiceSession.recordTurn({
      userText: request?.text || "",
      replyText: message,
    });
  }
  ui("busy", false);
  if (!voice) {
    if (!numbers.active) globalShortcut.unregister("Escape");
    ui("release");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      live?.close();
      live = null;
    }, 90000);
  }
}
// Only monitor physical input while a model is deciding what to do.
const cursor = () =>
  compositor ? driver.cursor() : screen.getCursorScreenPoint();
// On a Mac and on Windows, MidSky has its own pointer, so people can keep
// using their mouse. On Linux it still drives the only one there is. It waits
// until that rests, and a hand on the mouse during a click takes over.
const ownPointer = !linux;
const pointer = new Pointer({
  driver,
  cursor: () =>
    windows ? driver.cursorPixels() : screen.getCursorScreenPoint(),
});
const tookMouse = (from, to) =>
  config.pauseOnlyOnHotkey === false &&
  !ownPointer &&
  movedDuringAction(config.pointerMode, from, to);
// When the person last moved the shared pointer, as far as we saw.
let mouseMoved = -Infinity;
let strayed;
// Where the shared pointer was right after MidSky's last click.
let parked = null;
const samePlace = (a, b) => a.x === b.x && a.y === b.y;
// On X11, whether nobody used the mouse or keyboard since then.
const unusedSince = idleSince({
  exact: x11Idle(),
  seconds: () => powerMonitor.getSystemIdleTime(),
  delay,
});
// Its next move counts from here. MidSky's own moves aren't the person's.
function watchPointer(place) {
  strayed = watchMovement(config.pointerMode);
  strayed(place);
}
function sawPointer(place) {
  if (config.pauseOnlyOnHotkey !== false) return;
  // A first look can't tell a resting pointer from a moving one.
  if (strayed && !strayed(place)) return;
  mouseMoved = performance.now();
  watchPointer(place);
}
// Somebody can be dragging a file, and Linux doesn't say if a button is down.
// MidSky takes the pointer only once it rests, and gives up after 5 seconds.
async function pointerRests(check) {
  const deadline = performance.now() + 5000;
  for (; ;) {
    const place = await check();
    const now = performance.now();
    if (now - mouseMoved >= 250) return place;
    if (now >= deadline) throw Error("Paused · You took control");
    await delay(40);
  }
}
let monitor, voiceStrokes;
// A whole keystroke can fit between two timer ticks. Only compare counts
// while the model is working, never across our own keys or an approval.
const typedDuringVoice = () =>
  voiceStrokes != null && driver.strokes() !== voiceStrokes;
function disarm() {
  clearInterval(monitor);
  monitor = null;
  voiceStrokes = null;
  hearing = false;
}
function arm() {
  handBack();
  disarm();
  if (voice && ownPointer) {
    countInput();
    voiceStrokes = driver.strokes?.();
  }
  let reading = false;
  const id = (monitor = setInterval(
    async () => {
      if (reading) return;
      reading = true;
      let typing, failed;
      try {
        if (voiceHandoff) failed = !(await voiceHandoff);
        if (id !== monitor) return;
        const place = !ownPointer && (await cursor());
        if (id !== monitor) return;
        if (place) sawPointer(place);
        if (visibility?.handoff) {
          const attempt = visibility.handoff;
          failed ||= !(await attempt.promise);
          if (id !== monitor) return;
          if (attempt !== visibility.handoff) return;
          if (failed) visibility.cancelFocus();
        }
        if (bar.isDestroyed()) return disarm();
        typing = driver.typing() || typedDuringVoice();
        if (typing && ownPointer && !bar.isFocused()) {
          // Keep following the request, but reserve the keyboard for the
          // person until the turn ends, including gaps between keystrokes.
          const separate =
            guard.concurrent ||
            (voice
              ? (await guard.focused())?.frame
              : multiple() && (await guard.otherScreen()) === true);
          if (separate) {
            if (id !== monitor) return;
            guard.concurrent = true;
            typing = false;
          }
        }
      } catch (e) {
        if (id === monitor) stop(e.message);
        return;
      } finally {
        reading = false;
      }
      if (id !== monitor) return;
      if (bar.isDestroyed()) return disarm();
      if (failed || typing || bar.isFocused()) {
        // A local lookup can still be waiting before a client exists.
        if (live) live.interrupt();
        else cancel();
        if (typing && !bar.isFocused() && driver.keyStuck?.())
          finish(
            paused(
              tr(
                "A key is still held down. Press Ctrl, Shift and Alt once, then choose Carry on.",
              ),
            ),
            "notice",
          );
        else finish(tr("Paused. You took over."), "paused");
      }
    },
    driver.hypr ? 140 : 45,
  ));
}
// GNOME's latest picture can still show the bar after it's gone.
function barLeaves(seen) {
  let area = null;
  try {
    area = coverage(bar.getBounds(), shared());
    if (!area) return; // It's on another display.
  } catch {
    // Without its place, the next picture only waits for a moment.
  }
  driver.leaving(seen ? area : null);
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (event, id, value, error) => {
  if (fromBar(event)) requests.get(id)?.(value, error);
});
async function capture(signal) {
  const output = await driver.monitor(signal);
  signal?.throwIfAborted();
  const shot = await driver.screenshot(output.name, signal);
  signal?.throwIfAborted();
  const img = driver.gnome
    ? nativeImage.createFromBitmap(shot.image, {
      width: shot.width,
      height: shot.height,
    })
    : nativeImage.createFromBuffer(shot);
  if (img.isEmpty()) throw Error("No screen image from the desktop.");
  return img;
}
// Every picture of the screen, without MidSky's own pointer in it.
const media = (kind, arg) =>
  unseen && kind !== "record"
    ? unseen.read(() => takeMedia(kind, arg))
    : takeMedia(kind, arg);
async function takeMedia(kind, arg) {
  if (!windowOnly.active) return captureMedia(kind, arg);
  if (kind !== "frame" && kind !== "zoom") throw Error(unsupported);
  return windowOnly.read(() => captureMedia(kind, arg));
}
async function captureMedia(kind, arg) {
  if (driver.gnome && kind === "record") shared();
  if (compositor && kind !== "record") {
    const img = await capture();
    if (kind === "zoom") return compositorDetail(img, arg);
    const { width, height } = img.getSize();
    if (kind === "crop") {
      const x = Math.floor((width * arg.x) / 1000),
        y = Math.floor((height * arg.y) / 1000);
      return img
        .crop({
          x,
          y,
          width: Math.max(1, Math.floor((width * arg.w) / 1000)),
          height: Math.max(1, Math.floor((height * arg.h) / 1000)),
        })
        .toDataURL();
    }
    return jpeg(img);
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
    });
    ui("media", {
      id,
      kind,
      arg,
      windowOnly: windowOnly.active,
      fresh: driver.gnome && kind === "record",
    });
  });
}
// The overlay needs only the offset on its own screen. Keep the native
// desktop origin and any accessibility data in the main process.
function sendMark(step, point, bounds) {
  if (!point) return overlay.webContents.send("mark", step);
  const x = point.x - bounds.x,
    y = point.y - bounds.y;
  if (!(x >= 0 && y >= 0 && x < bounds.width && y < bounds.height))
    throw Error("Display changed. Ask again.");
  overlay.webContents.send("mark", step, { x, y });
}
// Marks from an earlier request can still be up on another screen.
function coverScreen() {
  const { bounds } = shared();
  const now = overlay.isVisible() && overlay.getBounds?.();
  if (now && ["x", "y"].every((k) => now[k] === bounds[k])) return;
  overlay.setBounds(bounds);
  // Between displays with another scale, Windows sizes a window for the old one.
  if (windows && multiple()) overlay.setBounds(bounds);
}
function mark(s, center) {
  if (!overlay || overlay.isDestroyed()) return;
  coverScreen();
  marks.show();
  if (windows && s.action === "label") {
    const bounds = monitorPixels(shared());
    sendMark(s, center ?? gridPoint(bounds, s), bounds);
  } else sendMark(s);
  clearTimeout(clearMarks);
  clearTimeout(pointerTimer);
  if (s.action !== "numbers") clearMarks = setTimeout(clearOverlay, 7000);
}
// MidSky's own pointer glides to where it's about to act. It's kept out of
// screenshots, or the check that nothing changed there would see it.
let pointing = false,
  pointerTimer,
  unseen;
async function showPointer({ x, y }, point, bounds) {
  if (!overlay || overlay.isDestroyed()) return;
  clearTimeout(pointerTimer);
  clearTimeout(clearMarks);
  coverScreen();
  pointing = true;
  overlay.setContentProtection(true);
  marks.show();
  const slow = !!config.slow;
  sendMark({ action: "pointer", x, y, slow }, windows && point, bounds);
  await delay(slow ? 720 : 220);
}
function tapPointer() {
  if (pointing) overlay.webContents.send("mark", { action: "tap" });
}
// It stays between steps and leaves soon after the work ends.
function restPointer() {
  if (!pointing) return;
  clearTimeout(pointerTimer);
  pointerTimer = setTimeout(clearOverlay, 900);
}
async function openProgram(name) {
  const custom = customAppPath(name);
  if (custom) {
    const error = await shell.openPath(custom);
    if (error) throw Error("Could not open " + name + ".");
    return;
  }
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return;
  }
  if (linux) {
    await driver.launch(name);
    return;
  }
  if (process.platform === "win32" && windowsApps.includes(name))
    return openWindowsApp(name);
  const target = programs[name][mac ? 0 : 1];
  if (mac) {
    await promisify(execFile)("/usr/bin/open", ["-a", target]);
    return target + ".app";
  }
  if (target.endsWith(".exe")) {
    await new Promise((resolve, reject) => {
      const child = require("node:child_process").spawn(target, [], {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
    // calc.exe hands off to a packaged app with a different executable.
    if (target !== "calc.exe") return target;
  } else await shell.openExternal(target);
}
function programInFront(expected) {
  const app = frontApp();
  return mac
    ? app?.file === expected
    : app?.id.toLowerCase() === expected.toLowerCase();
}
// A browser link, folder or Store app can be handed off without identifying
// the receiving app. Don't take a screenshot to confirm a local command.
async function openLocal(name, signal) {
  const expected = await openProgram(name);
  signal.throwIfAborted();
  // Give a cold start a moment. Only re-read the app in front, never launch
  // again or send input to find out whether the handoff worked.
  for (let i = 0; expected && i < 6; i++) {
    await delay(200);
    signal.throwIfAborted();
    if (programInFront(expected)) return;
  }
  guard.unverifiedLaunch = true;
}
// Whether opening this app brings back a window that's in front already. On
// Windows, most apps open another one, and text has to wait for that.
function alreadyThere(name) {
  const target = programs[name]?.[mac ? 0 : 1];
  const app = target && frontApp();
  if (!app) return false;
  if (mac) return app.file === target + ".app";
  return (
    app.id.toLowerCase() === target.replace(/:$/, ".exe") && /:$/.test(target)
  );
}
// What the bar says while something happens. Never the words being typed.
function doing({ action, text }) {
  if (action === "open")
    return tr("Opening {name}", {
      name: text.replace(/^\w/, (c) => c.toUpperCase()),
    });
  return tr(
    {
      move: "Moving the mouse",
      click: "Clicking",
      double_click: "Clicking",
      right_click: "Clicking",
      type: "Typing",
      press: "Pressing keys",
      scroll: "Scrolling",
      copy_region: "Taking a screenshot",
      record: "Recording",
    }[action] || "Working",
  );
}
// Connections report these steps in English. Anything else is a reply that
// is still being written.
const steps = {
  "Transcribing locally…": "Working",
  "Looking…": "Looking at your screen",
  "Thinking…": "Thinking",
  "Thinking locally…": "Thinking",
  "Checking…": "Checking the result",
  "Connecting to ChatGPT…": "Connecting to ChatGPT",
};
function progress(text) {
  if (text === "Listening…") return ui("listening");
  if (Object.hasOwn(steps, text)) return status(tr(steps[text]));
  ui("answering", text);
}
let executing;
// A foreground capture can hide Stop for the entire model round trip. Give
// quick replies a chance to finish, then restore only a bar we parked.
let thinkingTimer, beforeNextStep;
function clearThinkingBar() {
  clearTimeout(thinkingTimer);
  beforeNextStep = undefined;
}
function hideThinkingBar() {
  const hide = beforeNextStep;
  clearThinkingBar();
  return hide?.();
}
// Count the person's clicks and keys as they come, from the first picture until
// nothing is running and the microphone is off. A Mac does that itself. Windows forgets a short click that
// brought another window to the front.
let counting;
function countInput() {
  if (counting || process.platform !== "win32") return;
  counting = setInterval(() => {
    driver.clicks?.();
    driver.strokes?.();
    if (busy || voice || executing !== undefined) return;
    clearInterval(counting);
    counting = undefined;
  }, 10);
  counting.unref?.();
}
async function act(steps, localOnly = false, checkCapture) {
  validate(steps);
  if (!steps.every((s) => ["label", "line", "box", "wait"].includes(s.action)))
    acted = true;
  const current = lesson;
  if (!current || current.editor)
    return runBatch(steps, localOnly, undefined, checkCapture);
  const token = epoch;
  try {
    const result = await runBatch(steps, localOnly, undefined, checkCapture);
    if (current === lesson && token === epoch) {
      if (guard.unverified || guard.unverifiedClick || guard.skipped)
        current.failed = true;
      else current.add(steps);
    }
    return result;
  } catch (error) {
    current.failed = true;
    throw error;
  }
}
// A workflow resolves names as the desktop changes. Keep ownership of the
// desktop and the expected pointer for the entire sequence, including waits.
async function runBatch(steps, localOnly, resolveStep, checkCapture) {
  if (request?.readOnly) throw Error("Look again only checks the result.");
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  countInput();
  try {
    const hiding = hideThinkingBar();
    if (hiding) await hiding;
    if (token !== epoch || reviewing()) throw Error("Cancelled");
    const progress = { index: 0, result: "" };
    try {
      return await execute(
        steps,
        localOnly,
        resolveStep,
        checkCapture,
        progress,
      );
    } catch (error) {
      // Only an AI that looks at the result can decide again.
      const ai = !localOnly && !resolveStep && checkCapture;
      const again = ai && token === epoch && !reviewing();
      const ran = steps.slice(0, progress.index);
      const said = again && (await guard.lookAgain(error, ran));
      if (!said || token !== epoch) throw error;
      // What it learned about the steps before still counts.
      return [progress.result, said].filter(Boolean).join(" ");
    }
  } finally {
    if (executing === token) executing = undefined;
  }
}
const contains = ({ x, y, width, height }, point) =>
  point.x >= x && point.y >= y && point.x < x + width && point.y < y + height;
// The middle of the window in use, as a step has it. Null if that isn't clear.
async function windowMiddle(bounds) {
  const at = await guard.focused();
  const frame = at?.frame;
  if (!frame) return null;
  const middle = (from, size) =>
    (Math.max(0, from) + Math.min(1000, from + size)) / 2;
  const x = middle(frame.x, frame.w),
    y = middle(frame.y, frame.h);
  return contains(bounds, gridPoint(bounds, { x, y })) ? { x, y } : null;
}
const needsAccess = "Allow Accessibility in Settings to control apps.";
const trusted = () => systemPreferences.isTrustedAccessibilityClient(false);
// The same without waiting, or null. Only Windows can tell at once.
function frontNow() {
  const window = process.platform === "win32" && driver.active();
  return window && !driver.passing?.(window) ? window : null;
}
// The window that has the keyboard, once Windows has finished moving it.
const inFront = (check, expected) =>
  foreground(driver.active, check, delay, {
    expected,
    passing: driver.passing,
  });
async function keyboardTarget(signal, check, expected) {
  signal.throwIfAborted();
  let target;
  if (process.platform === "win32") target = await inFront(check, expected);
  else if (mac) target = await settledWindow(frontWindow, expected, delay);
  else if (driver.keyboardTarget) target = await driver.keyboardTarget(signal);
  else return null;
  signal.throwIfAborted();
  if (!target) {
    if (config.pauseOnlyOnHotkey === false)
      throw Error("Paused · The target changed. Ask again.");
    return null;
  }
  return target;
}
// Choosing a screen or pausing ends the previous Windows reader. A picture
// can't wait for a cold reader, but an input must get a fresh answer. Pausing
// immediately would close the new reader on every attempt to carry on.
async function screenForInput(signal) {
  const starting = windows && guard.access.warm?.(signal);
  // The reader is needed only if Windows can't tell by itself.
  if (!starting || (await windowFrame())) return guard.otherScreen();
  const version = barFocusVersion;
  const before = guard.hands();
  const target = await inFront(() => signal.throwIfAborted());
  const ready = await starting;
  signal.throwIfAborted();
  if (!ready) throw Error(needsFocus);
  const away = await guard.otherScreen();
  signal.throwIfAborted();
  const now = guard.hands();
  if (config.pauseOnlyOnHotkey !== false) {
    guard.concurrent = true;
    return away;
  }
  if (
    !voice &&
    (bar.isFocused() ||
      version !== barFocusVersion ||
      !target ||
      target !== driver.active() ||
      now.clicks !== before.clicks ||
      driver.pressing())
  )
    throw Error("Paused · You took control");
  if (voice && (now.clicks !== before.clicks || driver.pressing()))
    throw Error("Paused · You took control");
  if (now.strokes !== before.strokes || driver.typing()) {
    if (!voice) throw Error("Paused · You took control");
    guard.concurrent = true;
  }
  return away;
}
// Something was heard, and it could be “stop” or a door. Find out before the
// next step. A clip ends by itself, and so does turning it into text.
async function soundsClear(signal) {
  while (live?.speech?.unclear) {
    await delay(25);
    signal.throwIfAborted();
  }
}
async function execute(steps, localOnly, resolveStep, checkCapture, progress) {
  checkCapture?.();
  if (windowOnly.active) scopedBatch(steps);
  if (typedDuringVoice()) guard.concurrent = true;
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const { signal } = guard;
  if (voiceHandoff) {
    const ready = await voiceHandoff;
    signal.throwIfAborted();
    if (!ready) throw Error("Paused · You took control");
  }
  const usePixels =
    windows &&
    (!!resolveStep ||
      steps.some(
        ({ action }) =>
          action.includes("click") || action === "move" || action === "scroll",
      ));
  let inputDisplay = usePixels && shared();
  const area = () =>
    inputDisplay ? monitorPixels(inputDisplay) : shared().bounds;
  let bounds = compositor ? await driver.monitor() : area();
  const position = inputDisplay ? pointer.cursor : cursor;
  const checkDisplay = () => {
    if (!inputDisplay) return;
    const current = shared();
    const now = monitorPixels(current);
    if (
      current.id !== inputDisplay.id ||
      current.scaleFactor !== inputDisplay.scaleFactor ||
      current.rotation !== inputDisplay.rotation ||
      ["x", "y", "width", "height"].some((k) => bounds[k] !== now[k])
    )
      throw Error("Display changed. Ask again.");
  };
  const split = multiple();
  // “Click” and “scroll down” are about what's under the pointer. No keys are
  // sent, so it doesn't matter which screen the keyboard is on.
  const pointed =
    split && localOnly && workScreen.automatic && atPointer(steps);
  const checkPoint = (point) => {
    if (!contains(bounds, point)) throw Error(needsFocus);
  };
  let background = false,
    physical = false,
    away = false,
    // On Linux, the shared pointer is MidSky's until this step is done.
    steering = false;
  let atApp,
    typedIn,
    returned,
    last = await position(),
    result = "";
  const check = async (reviewed = false) => {
    checkCapture?.();
    if (token !== epoch) throw Error("Cancelled");
    // The question just closed. Its app may not have the keyboard back yet.
    if (reviewed && process.platform === "win32") await inFront(() => check());
    if (windowOnly.active) await windowOnly.verify();
    if (split && physical && !pointed && (await guard.otherScreen()) !== away)
      throw Error(needsFocus);
    // Read the pointer after any pending release, then verify which window
    // owns the keyboard. Both compositor lookups can take time.
    const attempt = visibility?.handoff;
    if (attempt) {
      await attempt.promise;
      signal.throwIfAborted();
    }
    const current = await position();
    checkDisplay();
    if (attempt !== visibility?.handoff)
      throw Error("Paused · You took control");
    if (attempt || returned) {
      const ready = await visibility.returned(signal, returned);
      signal.throwIfAborted();
      if (!ready) {
        if (attempt && attempt === visibility.handoff) visibility.cancelFocus();
        throw Error("Paused · You took control");
      }
      if (ready !== true) returned = ready;
    }
    if (!ownPointer && (reviewed || !steering)) last = current;
    if (!ownPointer && !steering) sawPointer(current);
    checkCapture?.();
    if (token !== epoch) throw Error("Cancelled");
    if (
      (steering && tookMouse(last, current)) ||
      bar.isFocused() ||
      (driver.typing() && !background && (physical || !guard.concurrent))
    )
      throw Error("Paused · You took control");
    return current;
  };
  // The work went on to another screen. An AI hasn't seen it yet, so it looks
  // before the next step. A workflow finds its next button there by itself.
  const relocated = (index) => {
    if (inputDisplay) inputDisplay = shared();
    bounds = area();
    if (!checkCapture) return false;
    result =
      "The window is on another display now, and the next image shows that display." +
      (index + 1 < steps.length ? " Remaining actions were skipped." : "");
    return true;
  };
  for (const [index, step] of steps.entries()) {
    Object.assign(progress, { index, result });
    await soundsClear(signal);
    away = background = physical = false;
    if (steering) watchPointer(last);
    steering = false;
    let s = step;
    if (resolveStep) {
      await check();
      s = await resolveStep(step, check);
      await check();
      if (!s) continue;
      validate([s]);
      if (windowOnly.active) scopedBatch([s]);
    }
    const a = s.action;
    if (token !== epoch) throw Error("Cancelled");
    const pointerInput = a.includes("click") || a === "scroll";
    physical = pointerInput || ["press", "type", "move", "open"].includes(a);
    if (voice && ownPointer && driver.typing()) guard.concurrent = true;
    // Without a place, it means where the person is pointing.
    if (!ownPointer && pointerInput && s.x == null) {
      await pointerRests(check);
      steering = true;
    }
    if (split && physical) {
      // Without it, a Mac can't say which window has the keyboard either.
      if (mac && a !== "open" && !trusted()) throw Error(needsAccess);
      away = !pointed && (await screenForInput(signal));
      signal.throwIfAborted();
      // On Linux there's only one pointer, and no way to press a button in a
      // window behind the one in use.
      if (away == null || (away && linux)) throw Error(needsFocus);
      if (pointerInput && s.x == null) {
        // The AI can ask to scroll while the pointer rests on another screen.
        const middle =
          !localOnly && a === "scroll" && !contains(bounds, last)
            ? await windowMiddle(bounds)
            : null;
        if (middle) s = { ...s, ...middle };
        else checkPoint(last);
      }
    }
    if (physical && (away || guard.concurrent || guard.backgroundWindow)) {
      if (windowOnly.active || localOnly || a !== "click" || s.x == null)
        throw Error(needsFocus);
      background = true;
    }
    if (
      (driver.hypr && a === "open") ||
      !["label", "line", "box", "open", "record"].includes(a)
    )
      await check();
    status(doing(s));
    // Approval may move the pointer. Preserve the original destination for
    // model clicks that omitted a position. Explicit built-in commands keep
    // their existing behavior, including the local scroll shortcut.
    if (!localOnly && a.includes("click") && s.x == null) {
      const x = ((last.x - bounds.x) * 1000) / bounds.width,
        y = ((last.y - bounds.y) * 1000) / bounds.height;
      if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
        throw Error("Pointer outside the shared display.");
      s = { ...s, x, y };
      steering = false;
    }
    // Bind each key step before review. An earlier click may legitimately
    // select a window, but approval must never transfer to another one.
    const target =
      a === "type" || a === "press"
        ? await keyboardTarget(signal, check)
        : null;
    // An AI's text there would open Windows Search.
    if (!localOnly && a === "type" && driver.passing?.(target))
      throw Error(needsFocus);
    // A redraw or wait after typing must not hand the next key to a new
    // X11 window. A click, launch or key can intentionally change focus.
    if (
      config.pauseOnlyOnHotkey === false &&
      typedIn &&
      target &&
      target !== typedIn
    )
      throw Error("Paused · The target changed. Ask again.");
    if (a.includes("click") || a === "open" || a === "press") typedIn = null;
    // A wait or a workflow lookup can separate the launch from the first
    // input. Check the app again once that input has its own target.
    if (physical && atApp) {
      if (config.pauseOnlyOnHotkey === false && !atApp())
        throw Error("Paused · The target changed. Ask again.");
      atApp = null;
    }
    const checkKeys = async () => {
      if (config.pauseOnlyOnHotkey !== false) return;
      const changed = "Paused · The target changed. Ask again.";
      if (
        target &&
        process.platform !== "win32" &&
        (await keyboardTarget(signal, check, target)) !== target
      )
        throw Error(changed);
      await stays?.();
      // A focus lookup can itself await a helper. Check takeover again.
      await check();
      // The window can be away for a moment. A click meanwhile still counts.
      const both = async () => {
        await check();
        await stays?.();
      };
      if (
        process.platform === "win32" &&
        (await inFront(both, target)) !== target
      )
        throw Error(changed);
      await stays?.();
      checkCapture?.();
    };
    // It arrives while the target is checked, and before any question.
    const p =
      s.x != null && (a === "move" || pointerInput) && gridPoint(bounds, s);
    const shown = ownPointer && p ? showPointer(s, p, bounds) : null;
    const before = localOnly
      ? {}
      : await guard.before(s, check, {
        requireReview: !!resolveStep,
        background,
      });
    if (token !== epoch) throw Error("Cancelled");
    if (windowOnly.active && a === "click" && !before.pressed)
      throw Error(unsupported);
    if (background && !before.pressed) throw Error(needsFocus);
    let arrived = false,
      still;
    // What the person does from here on isn't part of this step. `own` is what
    // MidSky is about to add to the counts. A Mac counts its shortcuts too.
    let hand;
    const starts = (own = {}) => {
      hand = {
        ...guard.hands(),
        scroll:
          a === "scroll"
            ? {
              x: s.x ?? ((last.x - bounds.x) * 1000) / bounds.width,
              y: s.y ?? ((last.y - bounds.y) * 1000) / bounds.height,
              // The person's own, which can be in the pictures too.
              mouse: ownPointer
                ? () => {
                  const at = pointer.cursor();
                  return {
                    x: ((at.x - bounds.x) * 1000) / bounds.width,
                    y: ((at.y - bounds.y) * 1000) / bounds.height,
                  };
                }
                : undefined,
            }
            : null,
        own,
        window: frontNow(),
        there: a === "open" && alreadyThere(s.text),
        // The next keys, if any. They must not go where the person just clicked.
        keys: steps
          .slice(index + 1)
          .find(({ action }) => action === "type" || action === "press"),
      };
    };
    const clicking = async (place) => {
      if (before.confirm) await before.confirm(place);
      signal.throwIfAborted();
      checkCapture?.();
      const double = a === "double_click" ? 2 : 1;
      // Windows tells that a button went down, not how often.
      starts({ clicks: mac ? double : 1 });
      await driver.click(place, a === "right_click" ? "right" : "left", double);
      hand.at = performance.now();
      // Look once, so the next press counts by itself.
      driver.clicks?.();
    };
    starts({ strokes: mac && a === "press" ? 1 : 0 });
    const stays = !localOnly && target ? guard.stays() : null;
    const verify = async () => {
      if (localOnly) return;
      if (token !== epoch) throw Error("Cancelled");
      if (a === "move") return guard.hover(s, before);
      const feedback = await guard.after(s, steps[index + 1], {
        arrived,
        settle: true,
        hand,
        target: before.target,
        // Another window can get the keyboard while the page still moves. So it
        // can between a click and the text for it.
        checkTakeover:
          !ownPointer &&
            (a === "scroll" || (a.includes("click") && hand.keys && still))
            ? check
            : null,
        still,
      });
      if (feedback) result = [result, feedback].filter(Boolean).join(" ");
    };
    if (before.pressed) {
      returned = null;
      Object.assign(hand, before.hands);
      tapPointer();
      await delay(55);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    sessionHistory.record(s);
    if (["label", "box", "line"].includes(a)) {
      mark(s);
      continue;
    }
    if (a === "copy_region") {
      if (visibility.park()) await delay(55);
      await check();
      const data = await media("crop", s);
      await check();
      const prefix = "data:image/png;base64,";
      if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
      const image = new Blob(
        [Buffer.from(data.slice(prefix.length), "base64")],
        {
          type: "image/png",
        },
      );
      await clipboard.write([new ClipboardItem({ "image/png": image })]);
      result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
      continue;
    }
    if (a === "record") {
      ui("record", s.seconds);
      const data = await media("record", s.seconds);
      if (token !== epoch) return;
      const file = path.join(
        app.getPath("videos"),
        "MidSky-" + Date.now() + ".webm",
      );
      await fs.promises.writeFile(file, Buffer.from(data));
      result = localOnly
        ? tr(mac ? "Saved to Movies" : "Saved to Videos")
        : "Saved " + path.basename(file);
      continue;
    }
    if (a === "open") {
      if (!localOnly) await check();
      signal.throwIfAborted();
      if (localOnly) {
        await openLocal(s.text, signal);
        returned = null;
        continue;
      }
      const expected = await openProgram(s.text);
      returned = null;
      if (expected) {
        atApp = () => programInFront(expected);
        hand.atApp = atApp;
      }
      await delay(220);
      if (
        split &&
        workScreen.automatic &&
        (await followedStep(a, { hand, atApp }))
      ) {
        if (relocated(index)) break;
        continue;
      }
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (a === "wait") {
      await delay(400);
      if (windowOnly.active) await check();
      continue;
    }
    if (mac && !trusted()) throw Error(needsAccess);
    if (ownPointer && (a === "move" || pointerInput)) {
      // Without a place, it means where the person is pointing.
      const at = p || (await check());
      if (p) last = p;
      await shown;
      await check();
      if (
        pointerInput &&
        visibility.park(windows ? screen.screenToDipPoint(at) : at)
      )
        await delay(35);
      if (a.includes("click") && !localOnly) await guard.recheck(before, s);
      const send = (place) => {
        checkCapture?.();
        checkDisplay();
        if (a === "scroll") return driver.scroll(s.dy ?? 0, s.dx ?? 0);
        if (a === "drag") {
          const to = point({ x: s.toX, y: s.toY });
          return driver.drag(
            place,
            compositor ? to : screen.dipToScreenPoint(to),
          );
        }
        tapPointer();
        return clicking(place);
      };
      if (p && pointerInput) {
        await pointer.borrow(
          at,
          before.verify ?? check,
          send,
          windows && a === "scroll" ? wheelRest : undefined,
        );
        arrived = true;
      } else {
        await pointer.free(check);
        // A command at the pointer can outlive a screen check or a drag.
        // Check the click position and the pointer that receives the wheel.
        if (split && pointerInput) {
          checkPoint(at);
          checkPoint(pointer.cursor());
        }
        // Hovering only works while the real pointer stays there.
        if (pointerInput) await send(pointer.toScreen(at));
        else await driver.move(pointer.toScreen(at));
      }
    } else if (p) {
      steering = false;
      const start = await pointerRests(check);
      steering = true;
      const frames = config.slow ? 16 : 1;
      const verifyClick = a.includes("click") && !localOnly;
      if (pointerInput && visibility.park(p)) await delay(35);
      for (let i = 1; i <= frames; i++) {
        const next = {
          x: Math.round(start.x + ((p.x - start.x) * i) / frames),
          y: Math.round(start.y + ((p.y - start.y) * i) / frames),
        };
        // Finish a checked click in one move across the comparison area.
        // An intermediate hover can otherwise light up the button before
        // we compare it. Still catch replacements during the approach.
        const landing =
          verifyClick &&
          (i === frames ||
            (Math.abs(p.x - next.x) <= clickPatch.width / 2 &&
              Math.abs(p.y - next.y) <= clickPatch.height / 2));
        if (landing) await guard.recheck(before, s);
        await check();
        last = landing ? p : next;
        await driver.move(compositor ? last : screen.dipToScreenPoint(last));
        if (landing) break;
        if (frames > 1) await delay(12);
      }
      if (a.includes("click")) await delay(15);
      if (a.includes("click")) await check();
    }
    if (!ownPointer && pointerInput) {
      if (!p && visibility.park(last)) {
        await delay(35);
        await check();
      }
      if (a.includes("click")) {
        if (!p && !localOnly) {
          await guard.recheck(before, s);
          await check();
        }
        await clicking(last);
        // Without a hand on the mouse meanwhile, that's where the click went.
        // Then typing can follow into a box that was selected already.
        const clicked = performance.now();
        const there = await position();
        parked = there;
        arrived = !tookMouse(last, there);
        still = async () => {
          if (driver.x11 && (await unusedSince(clicked, signal))) return true;
          const place = await position();
          sawPointer(place);
          if (mouseMoved >= clicked) return false;
          // GNOME tells when somebody else presses a key, and that ends the
          // request. Hyprland doesn't tell. On X11, only the mouse can have moved
          // a little, or it was something else.
          if (driver.gnome) return true;
          return driver.x11 && samePlace(place, there) ? "used" : null;
        };
      }
      if (a === "scroll") {
        await check();
        await driver.scroll(s.dy ?? 0, s.dx ?? 0);
      }
      if (a === "drag") {
        await check();
        const to = point({ x: s.toX, y: s.toY });
        await driver.drag(last, compositor ? to : screen.dipToScreenPoint(to));
      }
      // It arrived. Where the mouse goes now makes no difference to it.
      steering = false;
      watchPointer(last);
    }
    if (a === "press") {
      await checkKeys();
      // Otherwise our global stop shortcut intercepts Escape before it
      // reaches the active app (e.g. leaving a text box in Excalidraw).
      const sendEscape =
        s.text.trim().toLowerCase() === "escape" &&
        globalShortcut.isRegistered("Escape");
      if (sendEscape) globalShortcut.unregister("Escape");
      try {
        await driver.press(s.text, signal, target);
      } finally {
        if (sendEscape && token === epoch && (busy || voice)) watchEscape();
      }
    }
    if (a === "type" && driver.gnome && !(await driver.typable(s.text)))
      // Terminals paste from the selection, other apps from the clipboard.
      await paste(s.text, {
        places: [clipboard, clipboard.selection],
        ClipboardItem,
        signal,
        beforeSend: async () => {
          await delay(60);
          await checkKeys();
        },
        send: async () => {
          await driver.paste();
          await delay(250);
        },
      });
    else if (a === "type" && process.platform === "win32")
      await typeWindowsText(
        s.text,
        driver,
        async () => {
          await check();
          await stays?.();
          checkCapture?.();
        },
        (ms) => {
          if (!localOnly && token === epoch) live?.typingPause?.(ms);
          return delay(ms);
        },
        target,
      );
    else if (a === "type" && linux && driver.keyboardTarget) {
      // These desktops deliver each key to the current window. Never
      // queue the rest of the text while a focus change could redirect it.
      const gap = 12;
      for (const character of s.text) {
        const start = performance.now();
        await checkKeys();
        signal.throwIfAborted();
        await driver.type(character, signal, target, check);
        if (!localOnly && token === epoch)
          live?.typingPause?.(performance.now() - start + gap);
        await delay(gap);
      }
      // A switch during the last key must stop even a single-character step.
      await checkKeys();
      typedIn = target;
    } else if (a === "type") {
      for (const chunk of windowOnly.active
        ? scopedText(s.text, mac)
        : mac
          ? macText(s.text)
          : driver.gnome
            ? s.text.match(/.{1,60}/gsu)
            : [s.text]) {
        await checkKeys();
        await driver.type(chunk, signal);
        await delay(12);
      }
    }
    // A click or key can change focus. A wait, a move or a mark can't
    // authorize a different window to receive the next step.
    if (a.includes("click") || a === "press") returned = null;
    if (a === "type") {
      guard.wrote(s.text);
      // On X11, MidSky's own keys count as use too.
      hand.at = performance.now();
    }
    if (!localOnly) await delay(config.slow ? 250 : 55);
    await verify();
    if (
      split &&
      workScreen.automatic &&
      !localOnly &&
      !background &&
      !guard.concurrent &&
      (a.includes("click") || a === "press") &&
      (await followedStep(a, { hand })) &&
      relocated(index)
    )
      break;
    if (guard.unverified) break;
  }
  return result;
}
// The model ChatGPT picked when nobody chose one.
let chosen = "";
function configured() {
  return Boolean(config.provider || availableKey(config, providerEnv));
}
function connect() {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  if (!configured())
    throw Error(
      tr(
        "Choose a connection in Settings and save before sharing your screen.",
      ),
    );
  clearTimeout(idleTimer);
  if (live) return live;
  const mode = provider();
  const key = apiKey();
  if (slots[mode] && mode !== "custom" && !key)
    throw Error("Check your " + serviceName(mode) + " API key.");
  const Client = {
    chatgpt: Subscription,
    openai: OpenAI,
    google: Google,
    api: Live,
    gemini: Gemini,
    routerlive: Gemini,
    here: LocalVision,
    ollama: LocalVision,
    studio: LocalVision,
    minicpm: MiniCPM,
    openrouter: config.routerAudio ? OpenRouter : OpenRouterText,
    trustedrouter: TrustedRouter,
    vercel: Vercel,
    deepseek: DeepSeek,
    custom: CustomGateway,
  }[mode];
  let settled;
  // Only when a request is on its way. While somebody is still talking, the
  // bar stays, with Stop in reach.
  function prepare() {
    if (!reviewing() && visibility.park()) {
      presence?.setToolTip(voice ? listeningTip() : tr("MidSky · Working"));
      // A button's name shows below it, in a window of its own. Hyprland fades
      // that out for 0.15 seconds after the bar is gone.
      const named =
        driver.hypr && contains(bar.getBounds(), screen.getCursorScreenPoint());
      settled = delay(named ? 200 : 55);
    }
  }
  // The image stays bound to its original target while the bar is visible.
  // A click on the bar, even if focus later moves away, stops this request.
  function showStop() {
    if (!visibility?.parked || reviewing()) return;
    const token = epoch;
    const version = barFocusVersion;
    visibility.restore();
    const { handoff } = visibility;
    return async () => {
      // The bar can have the keyboard for a moment until Hyprland returns it.
      const returned = !handoff || (await handoff.promise);
      const check = () => {
        if (token !== epoch || bar.isDestroyed() || reviewing())
          throw Error("Cancelled");
        if (!returned || bar.isFocused() || version !== barFocusVersion)
          throw Error("Paused · You took control");
      };
      check();
      prepare();
      await settled;
      check();
    };
  }
  // The AI can answer before its last click shows. Hide the bar as for any other
  // picture, and look again.
  async function lookLate(token) {
    await hideThinkingBar();
    if (token !== epoch || reviewing()) return;
    prepare();
    await settled;
    if (token === epoch) await guard.late();
  }
  function offerStop(token) {
    if (token !== epoch || !visibility?.parked) return;
    clearTimeout(thinkingTimer);
    thinkingTimer = setTimeout(() => {
      if (token === epoch && !reviewing() && executing !== token)
        beforeNextStep = showStop();
    }, 600);
  }
  return (live = new Client(key, {
    prepare,
    tr: trace,
    provider: mode,
    model: modelSettings(config, providerEnv)[mode],
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    ...(mode === "here" ? { server: () => onDevice.start() } : {}),
    speed: config.speed,
    selected: (model) => {
      chosen = model;
      refreshSettings();
    },
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    preferences: [
      languageInstructions(config.language),
      config.preferences,
      windowOnly.active &&
      "Only the selected window is shared. Use single native buttons at their centers, plain text or navigation keys. Use Page Up and Page Down to scroll. No global shortcuts, pointer gestures, app launches, clipboard or recording.",
    ]
      .filter(Boolean)
      .join("\n"),
    cancel,
    working: () => busy,
    shortcuts,
    // Only current, final local transcripts reach this hook. Consume Stop
    // before remembering a request, running a workflow or taking a picture.
    workflow: (text) => {
      if (spokenStop(text)) {
        stop();
        return tr("Stopped");
      }
      if (request?.readOnly) return undefined;
      if (learningCommand(text)) {
        request = null;
        return tr("Type workflow learning commands in the bar.");
      }
      const volCmd = parseVolumeCommand(text);
      if (volCmd) {
        request = undefined;
        return setSystemVolume(volCmd);
      }
      if (desktopCommand(text)) {
        request = undefined;
        return tr("Type computer commands in the bar.");
      }
      if (browserCommand(text)) {
        request = undefined;
        return tr("Type browser commands in the bar.");
      }
      rememberRequest(text);
      acted = false;
      if (!isWorkflow(text)) return undefined;
      return inPlace(() => runWorkflow(text, true));
    },
    controlRefs: config.shareControls === true,
    observe: (frame, share = true) =>
      guard.observe(frame, share && config.shareControls === true),
    bind: (frame) =>
      bindScreen(frame, {
        display: left.pictures.includes(frame) ? left.display : shared(),
        guard,
        act,
        shared,
        reviewing,
        reviewCount,
        media,
        patchMatches,
      }),
    zoom: async (box, _frame, bound) => {
      const token = epoch;
      const hiding = hideThinkingBar();
      if (hiding) await hiding;
      if (token !== epoch || reviewing()) throw Error("Cancelled");
      const shot = await bound.zoom(box);
      offerStop(token);
      return shot;
    },
    point: (text) => inPlace(() => guard.point(text, config.language)),
    partial: (text) => {
      ui("partial", text);
      if (shouldSpeakReplies()) {
        wakeListener.reset();
        speaker.push(text, speechOptions());
      }
    },
    numbers: (text) => {
      const command = numberCommand(text, numbers.active, config.language);
      if (command !== undefined) return navigate(command);
      numbers.clear();
    },
    act: async (steps, localOnly) => {
      if (!localOnly) return act(steps);
      const token = epoch;
      await followScreen({ pointer: atPointer(steps) });
      if (token !== epoch) throw Error("Cancelled");
      if (!steps.some(needsReview)) return act(steps, true);
      // A sensitive spoken command goes straight to the desktop checks,
      // without a model frame to move the bar out of the review picture.
      prepare();
      await settled;
      if (token !== epoch) throw Error("Cancelled");
      return act(steps);
    },
    done: (message) => {
      if (message.startsWith("Paused · ")) return stop(message);
      // It ended without a word although a step is still missing.
      if (
        config.pauseOnlyOnHotkey === false &&
        guard.unfinished &&
        /^done[.!]?$/i.test(message)
      )
        return stop("Paused · The target changed. Ask again.");
      // After doing something, a few words are enough. An answer stays open.
      const end = () =>
        finish(
          tr(message),
          acted && message.length <= 48 && !/[\n?]/.test(message)
            ? "done"
            : "reply",
        );
      // A workflow stopped at the step it couldn't confirm. That stays so.
      if (!guard.uncertain || lesson || ranHere(request)) return end();
      const token = epoch;
      return lookLate(token)
        .catch(() => { })
        .then(() => token === epoch && end());
    },
    // A door or a cough isn't a request that went wrong.
    missed: (brief) =>
      finish(brief ? "" : tr("Didn’t catch that. Try again?"), "missed"),
    preview: () => visibility?.restore(),
    // Local models already request Stop immediately.
    showStop: () => {
      // Inspecting the picture may have taken long enough to show it already.
      // Keep the original focus check, including any click since then.
      const hide = beforeNextStep;
      clearThinkingBar();
      return hide ?? showStop();
    },
    error: stop,
    status: (text) => {
      if (text === "Listening…") {
        // New speech interrupts the previous task before it can finish and
        // return the bar. Restore it without taking the keyboard back.
        handBack();
        visibility?.restore();
        hearing = true;
      }
      busy = true;
      ui("busy", true);
      watchEscape();
      progress(text);
    },
    displayVersion: () => displayVersion,
    frame: async (background = false, working = false) => {
      const token = epoch;
      // A live conversation follows the person too, but only between requests.
      if (background !== true) await followScreen();
      else if (!working && idleDisplay()) await followScreen({ idle: true });
      if (token !== epoch || reviewing()) return "";
      const version = displayVersion;
      // Keep the sharing indicator and Stop button visible between commands.
      if (background !== true) {
        const hiding = hideThinkingBar();
        if (hiding) await hiding;
        if (token !== epoch || reviewing()) return "";
        prepare();
      }
      await settled;
      if (background !== true) {
        await voiceHandoff;
        await rested();
      }
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      countInput();
      // Only a continuous Live session has idle samples before a request.
      let phase;
      if (
        windows &&
        background === true &&
        liveModels[mode] &&
        !windowOnly.active
      )
        phase = working ? "request" : "listening";
      // A picture from a moment ago comes with the counts from back then.
      const { frame, hands } = (!windowOnly.active &&
        background !== true &&
        guard.takeFrame()) || {
        hands: guard.hands(),
        frame: await media("frame", phase),
      };
      if (version !== displayVersion) return "";
      if (token === epoch && (background !== true || working))
        guard.saw(frame, hands);
      if (token !== epoch || count !== reviewCount() || reviewing()) return "";
      if (background !== true) offerStop(token);
      pictures = [frame, ...pictures].slice(0, 2);
      return frame;
    },
    arm,
  }));
}
const links = {
  openai: "https://platform.openai.com/api-keys",
  google: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
  vercel:
    "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  trustedrouter: "https://trustedrouter.com/console/api-keys",
  voiceGuide:
    "https://github.com/praiseikebuwa/midsky/blob/main/docs/local.md#add-voice-with-whisper",
};
function warmCli() {
  // Stop ended the reader that tells where keys go. Starting it reads nothing.
  guard.access.warm?.();
  if (!configured() || provider() !== "chatgpt" || live || busy || voice)
    return;
  try {
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, 90000);
  } catch {
    // Reported when they send the request.
  }
}
registerBarIpc({
  ipcMain,
  ipcSecurity: serviceBridge.ensureCore().ipcSecurity,
  fromBar,
  ours,
  fromBarOrSetup: (event) => ours(event),
  getBar: () => bar,
  getSetup: () => setup,
  getConfig: () => config,
  getVoiceState: () => voice,
  getBusyState: () => busy,
  getWaylandOnly: () => waylandOnly,
  getLesson: () => lesson,
  getReviewing: () => reviewing(),
  getAnswer: () => answer,
  getLive: () => live,
  getWakeListener: () => wakeListener,
  getTts: () => tts,
  settings,
  position,
  stop,
  hideBar,
  app,
  shell,
  links,
  warmCli,
});
ipcMain.handle("voice", async (event, automatic = false, trialId) => {
  if (event.sender !== bar?.webContents) return;
  // A delayed trial request must never open a regular voice session.
  if (trialId !== undefined && (!setup?.trial || trialId !== setup.trialId))
    return;
  // Trying the voice in setup uses the same microphone, and nothing else.
  if (setup?.trial) {
    if (mac) {
      const { trial } = setup;
      const allowed = await requestMicrophone(systemPreferences, null).then(
        () => true,
        () => false,
      );
      if (setup.trial !== trial) return;
      if (!allowed) return setup.failedTrial("microphone");
    }
    return { capture: false, rate: 16000 };
  }
  const requested = epoch;
  try {
    return await startListening(requested, automatic === true);
  } catch (error) {
    if (requested === epoch) stop(error.message);
  }
});
async function startListening(requested, automatic) {
  if (config.privacyMode) {
    if (!automatic)
      end(
        "note",
        tr("Privacy mode is on. Turn it off to use voice or screen."),
      );
    return;
  }
  if (windowOnly.active) {
    if (!automatic)
      end("note", tr("Type your request while One window only is on."));
    return;
  }
  if (lesson) return;
  if (waylandOnly) throw Error(localOnlyMessage);
  if (config.voice === false) return;
  if (!configured()) {
    setup.open("ai");
    return;
  }
  if (!hearsDirectly() && !whisperLanguage(config.language))
    throw Error(
      "MidSky can’t turn this language into text on this computer yet. Type instead, or choose another language.",
    );
  if (mac)
    await requestMicrophone(systemPreferences, null).catch((error) => {
      // Opening at login shouldn't greet anyone with a problem.
      if (automatic) return Promise.reject(Error("Cancelled"));
      throw error;
    });
  if (requested !== epoch) return;
  request = undefined;
  driver.beginInput?.();
  guard.access.warm?.();
  const client = connect();
  if (requested !== epoch) return;
  if (!client.speech?.recognize) numbers.clear();
  if (client.voiceReady) {
    watchEscape();
    busy = true;
    ui("busy", true);
    status(
      hearsDirectly()
        ? tr("Connecting to {service}", { service: serviceName(provider()) })
        : tr("Starting voice…"),
    );
    try {
      await client.voiceReady();
    } catch (error) {
      if (requested !== epoch) return;
      // The voice handler reports other failures only while this request is
      // current. Stopping here would make the failure look like a cancellation.
      if (!(error instanceof WhisperUnavailable)) throw error;
      stop();
      end("notice", {
        title: tr("Voice couldn’t start"),
        text: tr(error.text, { url: endpoint("whisper") }),
        left: { label: tr("Type instead"), act: "dismiss" },
        right: { label: tr("Try again"), act: "listen" },
      });
      return;
    }
    busy = false;
  }
  if (requested !== epoch) return;
  const target = origin();
  holding = automatic && !linux && !hearsDirectly() && bar.isFocused();
  const version = barFocusVersion;
  let released = true;
  try {
    if (!holding && (await release())?.forced)
      released = await voiceReleased(target, version, requested);
  } catch (e) {
    // Stop closes the GNOME session that release() was waiting for.
    if (requested === epoch) throw e;
  }
  if (requested !== epoch) return;
  // Windows wouldn't let go of the bar at first. Make sure that the window
  // people came from has the keyboard. A later refocus still interrupts.
  if (!released) {
    stop("Paused · Click the window you want to use, then try again.");
    return;
  }
  voice = true;
  ui("busy", false);
  presence?.setToolTip(listeningTip());
  watchEscape();
  return { capture: !compositor, rate: client.rate || 24000 };
}
function runWorkflow(input, voice, failed) {
  shortcuts.reset();
  numbers.clear();
  return workflow(input, {
    directory: app.getPath("userData"),
    tr,
    voice,
    guard,
    run: (steps, resolveStep) => {
      // The bar can retain focus on Windows when no other window is open.
      // Pure labels use the same validated path as a direct overlay command.
      // Even one non-label step requires takeover checks from the start.
      if (steps.every((step) => step.action === "label")) return act(steps);
      return runBatch(steps, false, resolveStep);
    },
  }).catch((error) => {
    failed?.();
    return error.message;
  });
}
// Only direct bar submissions can run these commands. Never fall through
// to model requests, numbered controls or the normal desktop driver.
async function waylandCommand(event, input) {
  if (!bar?.isFocused() || event.sender !== bar.webContents) return;
  const step = shortcuts.match(input, config.language);
  if (!["scroll", "copy_region", "open", "label"].includes(step?.action))
    return end("note", tr(localOnlyMessage));
  cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    validate([step]);
    if (step.action === "open" || step.action === "label") {
      bar.hide();
      if (step.action === "open") await openLocal(step.text, guard.signal);
      else mark(step);
    } else {
      if (previous?.error) throw previous.error;
      if (!previous) throw Error("Focus a window before opening MidSky.");
      await wayland.send(step, previous, guard.signal, () => {
        if (!bar.isFocused() || !previous)
          throw Error("Paused · The target changed. Ask again.");
        bar.hide();
      });
    }
    if (token !== epoch) return;
    shortcuts.completed(step);
    finish(tr(step.action === "copy_region" ? "Screenshot copied" : "Done"));
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
// Wait until the keys that started this are up and a window has the keyboard.
// Windows can name none for a moment, or the taskbar, but another one, or
// anything else the person presses, is a takeover. `window` is the one that was
// given the keyboard. Without it, the first one that shows up has to stay.
async function waitKeys(lifted, { signal, window, releasing, ...options }) {
  const origin = screen.getCursorScreenPoint();
  // A forced Windows handoff may be acknowledged by the OS before Electron
  // reports the blur. Nothing can run until both agree. A new focus event
  // always wins, even if it comes between samples.
  let waitingForBlur = releasing !== undefined;
  const interrupted = () => {
    if (config.pauseOnlyOnHotkey !== false) return false;
    if (bar?.isDestroyed()) return true;
    const focused = bar?.isFocused();
    if (!focused) waitingForBlur = false;
    let now = driver.active();
    if (now && now !== window && driver.passing?.(now)) now = null;
    window ||= now;
    return (
      (focused && !waitingForBlur) ||
      (releasing !== undefined && releasing !== barFocusVersion) ||
      (!!now && now !== window) ||
      tookMouse(origin, screen.getCursorScreenPoint())
    );
  };
  await lifted({
    ...options,
    signal,
    interrupted,
    ready: () => !waitingForBlur,
  });
  const now = await inFront(() => {
    signal.throwIfAborted();
    if (interrupted() || driver.typing() || driver.pressing())
      throw Error("Paused · You took control");
  }, window);
  if (
    config.pauseOnlyOnHotkey === false &&
    (!now || (window && now !== window))
  )
    throw Error("Paused · The target changed. Ask again.");
}
// These commands are typed directly into the bar. They never enter the
// model conversation, workflow files, or the bar's retry path.
async function runBrowser(command) {
  if (reviewing()) return;
  request = undefined;
  stop();
  const { signal } = guard;
  const token = epoch;
  busy = true;
  ui("busy", true);
  watchEscape();
  countInput();
  let hands = guard.hands();
  const check = () => {
    signal.throwIfAborted();
    const now = guard.hands();
    return (
      token === epoch &&
      hands.clicks === now.clicks &&
      hands.strokes === now.strokes
    );
  };
  try {
    if (command.action === "invalid")
      return finish(tr(browserMessage("refused")), "reply");
    if (command.action === "open") await browser.open(command.url, { signal });
    else if (command.action === "close") browser.close();
    else if (["back", "forward", "reload"].includes(command.action))
      await browser.navigate(command.action, { signal });
    else if (command.action === "scroll")
      await browser.scroll(command.dy, { signal });
    else if (command.action === "copy_link")
      clipboard.writeText(browser.currentUrl());
    else
      await browser.perform(command, {
        signal,
        check,
        approve: async (control) => {
          const globalKeys = driver.approvalKeys
            ? await driver.approvalKeys(signal).catch(() => false)
            : !driver.gnome;
          if (!check()) return false;
          const accepted = await approve(browserProposal(control), tr, {
            locale,
            display: primary(),
            anchor: layout.anchor(),
            globalKeys,
            onStop: () => stop(),
            onVisible: (visible) => {
              ui("review", visible);
              visibility.review(visible);
            },
          });
          // The answer belongs to this review. Any click or key after it
          // invalidates the approval before dispatch in the isolated page.
          hands = guard.hands();
          return accepted === true && !signal.aborted;
        },
      });
    if (token === epoch && !signal.aborted) finish(tr("Done"));
  } catch (error) {
    if (token !== epoch || signal.aborted) return;
    finish(
      tr(browserMessage(error?.code)),
      error?.code === "cancelled" ? "note" : "reply",
    );
  }
}
// Learning is scoped to explicit typed tasks. Stop, a failed task and
// inactivity all discard the current lesson, including its retry request.
let lesson, lessonTimer;
let editorSequence = 0;
function forgetLesson() {
  if (!lesson) return;
  clearTimeout(lessonTimer);
  lesson = undefined;
  request = null;
  ui("lesson", null);
}
function showProgress() {
  ui("lesson", { count: lesson.lines.length });
  clearTimeout(lessonTimer);
  lessonTimer = setTimeout(
    () => {
      if (busy) return;
      forgetLesson();
      end("note", tr("Workflow draft discarded."));
    },
    5 * 60 * 1000,
  );
  lessonTimer.unref?.();
}
async function saveLesson(input, current) {
  current.saving = true;
  try {
    const saved = await workflow(input, {
      directory: app.getPath("userData"),
      tr,
      draft: true,
    });
    if (current !== lesson) return;
    forgetLesson();
    end("done", saved);
  } catch (error) {
    if (current !== lesson) return;
    current.saving = false;
    end(
      "reply",
      error.message === "This workflow already exists."
        ? tr(
          "That name is taken. Change it or press Escape to discard the draft.",
        )
        : error.code
          ? tr(
            "Couldn’t save the workflow. Check that MidSky can write to its data folder.",
          )
          : tr(
            "Check the name and steps. Use {{text}} for typing. Escape discards the draft.",
          ),
    );
  }
}
function manageLearning(input, editor) {
  // An edit in flight during Stop must never become a new task or a
  // submission for another draft, even if the entire prefix was deleted.
  if (editor !== lesson?.editor || lesson?.saving) return true;
  const command = learningCommand(input);
  if (!command && !lesson) return false;
  if (command?.action === "cancel") {
    request = null;
    stop();
    end("note", tr("Workflow draft discarded."));
    return true;
  }
  if (busy || reviewing()) return true;
  if (lesson?.editor) return saveLesson(input, lesson);
  if (!command && !isWorkflow(input)) return false;
  request = null;
  if (windowOnly.active && command?.action === "learn") {
    end("note", tr("Workflow learning is unavailable in One window only."));
    return true;
  }
  if (!lesson && command?.action === "learn") {
    stop();
    lesson = new WorkflowLesson(command.name);
    showProgress();
    const help = tr(
      "Type commands, then “review workflow”. Text and clicks become placeholders. Escape discards the draft.",
    );
    end(
      "reply",
      configured()
        ? help +
        "\n" +
        tr("Other requests can share your screen with {service}.", {
          service: tr(serviceName(provider())),
        })
        : help,
    );
  } else if (lesson && command?.action === "review") {
    const draft = lesson.draft();
    if (!draft) {
      end("reply", tr("Try a command like “scroll down” first."));
      return true;
    }
    const list = lesson.lines.map((line) => "- " + line).join("\n");
    stop();
    lesson = { editor: ++editorSequence };
    end(
      "reply",
      tr("Edit the command above. Enter saves it. Escape discards it.") +
      "\n" +
      list,
    );
    ui("lesson", { draft, editor: lesson.editor });
  } else {
    end(
      "reply",
      lesson
        ? tr("Type “review workflow” or “cancel workflow” first.")
        : tr("Type “learn workflow” followed by a short name."),
    );
  }
  return true;
}
async function computerCommand(task) {
  if (reviewing()) return;
  const intended = candidate;
  stop();
  request = undefined;
  if (task === "check") return ui("open", "access");
  if (task !== "window")
    return end("note", tr("Type “use this window” or “check my computer”."));
  if (!windowOnly.active)
    return end("note", tr("Turn on One window only in Settings → More."));
  if (!intended || !windowSupported) return end("note", tr(lostWindow));
  const token = epoch;
  busy = true;
  watchEscape();
  ui("busy", true);
  try {
    await release();
    await rested();
    if (token !== epoch) return;
    await windowOnly.select(intended);
    if (token === epoch) finish(tr("Using this window only."), "note");
  } catch {
    if (token === epoch) {
      stop();
      end("note", tr(lostWindow));
    }
  }
}
ipcMain.on("command", (event, input, editor) => {
  if (!fromBar(event) || typeof input !== "string") return;
  if (!input.trim()) return;
  if (waylandOnly) return waylandCommand(event, input);
  getTrustStores().activityLog.record({
    type: "command",
    summary: input.trim(),
  });
  const remCmd = parseReminderCommand(input);
  if (remCmd) {
    request = undefined;
    stop();
    const { reminderStore: rs } = getTrustStores();
    if (remCmd.action === "add") {
      const item = rs.add(remCmd);
      return end("note", `Reminder set (${item.id}): ${item.text}`);
    }
    if (remCmd.action === "cancel") {
      return end(
        "note",
        rs.cancel(remCmd.id)
          ? `Cancelled reminder ${remCmd.id}.`
          : `Reminder ${remCmd.id} not found.`,
      );
    }
    const list = rs.list();
    return end(
      "reply",
      list.length
        ? list
          .map(
            (r) =>
              `- **${r.id}**: ${r.text} (in ${Math.max(1, Math.round((r.dueAt - Date.now()) / 60000))}m)`,
          )
          .join("\n")
        : "No active reminders.",
    );
  }
  if (/^(?:activity|activity\s+history)$/i.test(input.trim())) {
    const items = getTrustStores().activityLog.list(8);
    return end(
      "reply",
      items.length
        ? items.map((i) => `- **${i.type}**: ${i.summary}`).join("\n")
        : "No activity recorded yet.",
    );
  }
  if (/^templates$/i.test(input.trim())) {
    return end(
      "reply",
      listTemplates()
        .map((t) => `- **${t.name}** (\`template ${t.id}\`) — ${t.description}`)
        .join("\n"),
    );
  }
  const tplMatch = /^template\s+([a-z0-9-]+)$/i.exec(input.trim());
  if (tplMatch) {
    const tpl = getTemplate(tplMatch[1]);
    if (!tpl) return end("reply", "Unknown template.");
    input = tpl.command;
  }
  const dryRunMatch = /^(?:dry-run|preview)\s+([\s\S]+)$/i.exec(input.trim());
  if (dryRunMatch) {
    const plan = planObjective(dryRunMatch[1].trim());
    return end("reply", previewPlan(plan));
  }
  const volCmd = parseVolumeCommand(input);
  if (volCmd) {
    request = undefined;
    stop();
    setSystemVolume(volCmd)
      .then((msg) => end("done", msg))
      .catch((err) => end("reply", err.message));
    return;
  }
  if (/^(?:carry\s+on|keep\s+going)$/i.test(input.trim()) && request) {
    const { text, number } = request;
    return run(
      number !== undefined ||
        shortcuts.match(text, config.language) ||
        isWorkflow(text)
        ? text
        : "Carry on with this request. Part of it may already be done, so look at the screen first: " +
        text,
      number,
    );
  }
  if (/^record\s+start(?:\s+(.+))?$/i.test(input.trim())) {
    const name = input.trim().replace(/^record\s+start\s*/i, "") || "workflow";
    workflowRecorder = new WorkflowRecorder({ name });
    workflowRecorder.start({ name, expectedApp: frontApp() });
    return end("note", `Recording started: ${name}`);
  }
  if (/^record\s+pause$/i.test(input.trim())) {
    if (!workflowRecorder) return end("reply", "No active recording.");
    workflowRecorder.pause();
    return end("note", "Recording paused.");
  }
  if (/^record\s+resume$/i.test(input.trim())) {
    if (!workflowRecorder) return end("reply", "No active recording.");
    workflowRecorder.resume();
    return end("note", "Recording resumed.");
  }
  if (/^record\s+stop$/i.test(input.trim())) {
    if (!workflowRecorder) return end("reply", "No active recording.");
    const res = workflowRecorder.stop();
    const preview = workflowRecorder.previewReplay({ currentApp: frontApp() });
    return end(
      "reply",
      `Stopped recording (${res.stepCount} steps).\n` +
      preview.steps.join("\n"),
    );
  }
  const buildWfMatch = /^build\s+workflow\s+([\s\S]+)$/i.exec(input.trim());
  if (buildWfMatch) {
    lastBuiltWorkflow = buildWorkflowFromText(buildWfMatch[1].trim());
    const nodes = lastBuiltWorkflow.visualGraph.nodes
      .map((n) => `[${n.kind}] ${n.label}`)
      .join(" -> ");
    return end(
      "reply",
      `**Workflow built** (${lastBuiltWorkflow.id})\n- Flow: ${nodes}\n- Permissions: ${lastBuiltWorkflow.permissions.join(", ") || "none"}\n- Approval required: ${lastBuiltWorkflow.requiresApproval ? "yes" : "no"}`,
    );
  }
  if (/^test\s+workflow$/i.test(input.trim())) {
    if (!lastBuiltWorkflow)
      return end("reply", "Run “build workflow <description>” first.");
    new WorkflowRunner()
      .run(lastBuiltWorkflow, {
        dryRun: true,
        sampleData: {
          name: "report.pdf",
          extension: ".pdf",
          projectFolder: "Projects",
        },
      })
      .then((res) =>
        end(
          "reply",
          `Dry-run ${res.status}: ${res.logs.length} step(s) simulated.`,
        ),
      )
      .catch((err) => end("reply", err.message));
    return;
  }
  const schedAddMatch = /^schedule\s+(daily|weekly|monthly)\s+([\s\S]+)$/i.exec(
    input.trim(),
  );
  if (schedAddMatch) {
    const task = getScheduler().add({
      name: schedAddMatch[2].trim().slice(0, 40),
      command: schedAddMatch[2].trim(),
      scheduleType: schedAddMatch[1].toLowerCase(),
      requiresApproval: /^(?:organize|move|delete|send|email)/i.test(
        schedAddMatch[2].trim(),
      ),
    });
    return end(
      "note",
      `Scheduled (${task.id}, ${task.scheduleType}): next at ${new Date(task.nextRunAt).toLocaleString()}`,
    );
  }
  if (/^schedules$/i.test(input.trim())) {
    const tasks = getScheduler().list();
    return end(
      "reply",
      tasks.length
        ? tasks
          .map(
            (t) =>
              `- **${t.name}** (${t.id}, ${t.scheduleType}, ${t.paused ? "paused" : "active"}) — next: ${new Date(t.nextRunAt).toLocaleString()} · perms: ${t.permissions.join(", ") || "none"}`,
          )
          .join("\n")
        : "No scheduled automations yet.",
    );
  }
  if (/^tools(?:\s+list)?$/i.test(input.trim())) {
    const tools = getToolRegistry().discover();
    return end(
      "reply",
      tools
        .map((t) => `- **${t.id}** (${t.category}) — ${t.description}`)
        .join("\n"),
    );
  }
  if (/^skills(?:\s+list)?$/i.test(input.trim())) {
    const list = getSkillRegistry().list();
    return end(
      "reply",
      list.length
        ? list
          .map(
            (s) =>
              `- **${s.name}** v${s.version} (${s.enabled ? "on" : "off"})`,
          )
          .join("\n")
        : "No skills installed yet.",
    );
  }
  if (/^plugins(?:\s+list)?$/i.test(input.trim())) {
    const list = [...pluginHost.plugins.values()];
    return end(
      "reply",
      list.length
        ? list.map((p) => `- **${p.name}** (${p.type})`).join("\n")
        : "No plugins loaded.",
    );
  }
  if (/^integrations$/i.test(input.trim())) {
    const list = integrationRegistry.listConnected();
    return end(
      "reply",
      list.length
        ? list.map((i) => `- **${i.name}** (${i.authMethod})`).join("\n")
        : "No external integrations connected.",
    );
  }
  if (/^email\s+list$/i.test(input.trim())) {
    const accs = [...emailAssistant.accounts.values()];
    return end(
      "reply",
      accs.length
        ? `${accs.length} email account(s) connected.`
        : "No email accounts connected yet.",
    );
  }
  if (/^calendar\s+(?:upcoming|summary)$/i.test(input.trim())) {
    return end("reply", calendarAssistant.summarizeUpcoming());
  }
  if (/^remote\s+pair$/i.test(input.trim())) {
    const code = remoteController.createPairingCode();
    return end("note", `Remote pairing code (expires in 5m): ${code}`);
  }
  if (/^remote\s+kill$/i.test(input.trim())) {
    remoteController.killAll();
    return end("note", "Remote cross-device control halted.");
  }
  if (/^workspaces$/i.test(input.trim())) {
    const list = getWorkspaceManager().list();
    return end(
      "reply",
      list.length
        ? list.map((w) => `- **${w.name}** (${w.id})`).join("\n")
        : "No saved workspaces yet.",
    );
  }
  const presMatch = /^presentation\s+([\s\S]+)$/i.exec(input.trim());
  if (presMatch) {
    lastPresentation = createOutline({ topic: presMatch[1].trim() });
    const prev = previewDeck(lastPresentation);
    return end(
      "reply",
      `**${prev.topic}** (${prev.slideCount} slides)\n` +
      prev.slides.join("\n"),
    );
  }
  if (
    /^(?:daily\s+plan|what\s+should\s+i\s+work\s+on\s+today\??)$/i.test(
      input.trim(),
    )
  ) {
    const plan = getProductivityAgent().dailyPlan();
    return end(
      "reply",
      plan.topTasks.length
        ? plan.topTasks.map((t) => `- [${t.priority}] ${t.title}`).join("\n")
        : "No pending tasks for today.",
    );
  }
  if (/^(?:weekly\s+review|unfinished\s+tasks)$/i.test(input.trim())) {
    return end("reply", getProductivityAgent().weeklyReview().summary);
  }
  if (/^open\s+workspace$/i.test(input.trim())) {
    openWorkspace();
    return end("note", "Workspace opened.");
  }
  if (/^app\s+context$/i.test(input.trim())) {
    const appInfo = frontApp();
    const winInfo = frontWindow();
    guard
      .map({ named: true })
      .catch(() => [])
      .then((controls) => {
        const intel = inspectApplication({
          app: appInfo,
          window: winInfo,
          controls: Array.isArray(controls) ? controls : [],
        });
        return end(
          "reply",
          `**App:** ${intel.app || "Unknown"} (${intel.type})\n- **Commands:** ${intel.contextualCommands.join(", ")}\n- **UI elements:** ${intel.uiElements
            .map((u) => u.label)
            .slice(0, 6)
            .join(", ") || "none detected"
          }`,
        );
      });
    return;
  }
  const addSmartMatch = /^when\s+i\s+say\s+(.+?),\s+([\s\S]+)$/i.exec(
    input.trim(),
  );
  if (addSmartMatch) {
    try {
      const alias = addSmartMatch[1].trim().replace(/^["']|["']$/g, "");
      const steps = addSmartMatch[2]
        .split(/\s+and\s+then\s+|\s*;\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);
      const item = getSmartShortcuts().add({
        name: alias,
        voiceAliases: [alias],
        textAliases: [alias],
        steps,
      });
      return end(
        "reply",
        `Created shortcut **${item.name}** (${item.id}). Type \`confirm shortcut ${item.id}\` to enable it.`,
      );
    } catch (err) {
      return end("reply", err.message);
    }
  }
  const confirmSmartMatch = /^confirm\s+shortcut\s+([a-z0-9-]+)$/i.exec(
    input.trim(),
  );
  if (confirmSmartMatch) {
    try {
      const item = getSmartShortcuts().confirm(confirmSmartMatch[1]);
      return end("note", `Shortcut "${item.name}" confirmed.`);
    } catch (err) {
      return end("reply", err.message);
    }
  }
  if (/^smart\s+shortcuts$/i.test(input.trim())) {
    const list = getSmartShortcuts().list();
    return end(
      "reply",
      list.length
        ? list
          .map(
            (s) =>
              `- **${s.name}** (${s.id}, ${s.confirmed ? "active" : "unconfirmed"}) — ${s.steps.join(" -> ")}`,
          )
          .join("\n")
        : "No smart shortcuts yet. Try: “When I say start coding, open coding”.",
    );
  }
  const resolvedSmart = getSmartShortcuts().resolve(input, {
    app: frontApp(),
    isVoice: voice,
  });
  if (resolvedSmart) {
    if (resolvedSmart.needsConfirmation) {
      return end(
        "reply",
        `${resolvedSmart.preview}\nType \`confirm shortcut ${resolvedSmart.shortcut.id}\` to run.`,
      );
    }
    input = resolvedSmart.steps[0];
  }
  const vsCmd = voiceShortcutCommand(input);
  if (vsCmd) {
    request = undefined;
    stop();
    try {
      return end("reply", runVoiceShortcut(vsCmd, app.getPath("userData")));
    } catch (error) {
      return end("reply", error.message);
    }
  }
  const boundCommand = resolveVoiceShortcut(input, app.getPath("userData"));
  if (boundCommand) input = boundCommand;
  const profCmd = profileCommand(input);
  if (profCmd) {
    request = undefined;
    stop();
    try {
      return end(
        "reply",
        runProfile(profCmd, {
          directory: app.getPath("userData"),
          config,
          apply: (next) => write(next),
        }),
      );
    } catch (error) {
      return end("reply", error.message);
    }
  }
  const searchCmd = searchCommand(input);
  if (searchCmd) {
    request = undefined;
    stop();
    const results = searchLocal({
      query: searchCmd.query,
      content: searchCmd.content,
      customApps: config.customApps,
      roots: ["documents", "desktop", "downloads"].map((n) => app.getPath(n)),
    });
    return end("reply", formatSearchResults(results));
  }
  const clipCmd = clipboardCommand(input);
  if (clipCmd) {
    request = undefined;
    stop();
    const text = clipboard.readText();
    if (clipCmd === "clear") {
      clipboardIntel.clear();
      return end("note", tr("Done"));
    }
    if (clipCmd === "history") return end("reply", clipboardIntel.history());
    if (clipCmd === "format") {
      try {
        const formatted = JSON.stringify(JSON.parse(text), null, 2);
        clipboard.writeText(formatted);
        clipboardIntel.remember(formatted);
        return end("note", tr("Done"));
      } catch {
        return end("reply", "Clipboard does not contain valid JSON.");
      }
    }
    clipboardIntel.remember(text);
    return end("reply", classifyClipboard(text).summary);
  }
  const dlCmd = downloadsCommand(input);
  if (dlCmd) {
    request = undefined;
    stop();
    const plan = planDownloads(app.getPath("downloads"));
    if (!plan.length) return end("reply", "No files to organize in Downloads.");
    if (dlCmd === "preview") {
      const counts = new Map();
      for (const item of plan)
        counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
      const summary = [...counts.entries()]
        .map(([cat, n]) => `${cat}: ${n}`)
        .join(" · ");
      return end(
        "reply",
        `Ready to organize ${plan.length} files (${summary}). Type “organize downloads apply” to move them.`,
      );
    }
    const moved = applyDownloadsPlan(plan);
    return end("reply", `Organized ${moved} files in Downloads.`);
  }
  if (/^(?:coding\s+mode|open\s+coding\s+workspace)$/i.test(input.trim())) {
    openCodingWorkspace(codingRoot);
    return end("note", tr("Done"));
  }
  const inspectProj = /^inspect\s+project(?:\s+([\s\S]+))?$/i.exec(
    input.trim(),
  );
  if (inspectProj) {
    try {
      const target = inspectProj[1]?.trim() || codingRoot;
      const info = inspectProject(target);
      codingRoot = info.root;
      return end(
        "reply",
        `${info.name}: ${info.languages.join(", ") || "unknown"} · ${info.frameworks.join(", ") || "no framework"} · ${info.testFiles.length} test files`,
      );
    } catch (error) {
      return end("reply", error.message);
    }
  }
  if (/^git\s+status$/i.test(input.trim())) {
    workingTreeStatus(codingRoot)
      .then((s) =>
        end(
          "reply",
          `Staged: ${s.staged.length} · Unstaged: ${s.unstaged.length} · Untracked: ${s.untracked.length} · Conflicts: ${s.conflicts.length}`,
        ),
      )
      .catch((e) => end("reply", e.message));
    return;
  }
  if (/^git\s+branches$/i.test(input.trim())) {
    inspectBranches(codingRoot)
      .then((b) =>
        end("reply", `Current: ${b.current} · Local: ${b.local.join(", ")}`),
      )
      .catch((e) => end("reply", e.message));
    return;
  }
  if (/^git\s+(?:log|history)$/i.test(input.trim())) {
    commitHistory(codingRoot, { limit: 5 })
      .then((logs) =>
        end(
          "reply",
          logs.length
            ? logs.map((c) => `${c.hash.slice(0, 7)} ${c.subject}`).join(" · ")
            : "No commits found.",
        ),
      )
      .catch((e) => end("reply", e.message));
    return;
  }
  if (/^git\s+conflicts$/i.test(input.trim())) {
    identifyMergeConflicts(codingRoot)
      .then((c) =>
        end(
          "reply",
          c.length
            ? c
              .map((x) => `${x.file} (lines ${x.markerLines.join(",")})`)
              .join(" · ")
            : "No merge conflicts.",
        ),
      )
      .catch((e) => end("reply", e.message));
    return;
  }
  if (/^git\s+commit\s+message$/i.test(input.trim())) {
    generateCommitMessage(codingRoot)
      .then((msg) => end("reply", msg))
      .catch((e) => end("reply", e.message));
    return;
  }
  if (/^(?:git\s+pr|prepare\s+pr)$/i.test(input.trim())) {
    preparePullRequest(codingRoot)
      .then((pr) =>
        end(
          "reply",
          `PR: ${pr.title} (${pr.head} → ${pr.base}) · Risks: ${pr.riskyModifications.length}`,
        ),
      )
      .catch((e) => end("reply", e.message));
    return;
  }
  const debugMatch = /^(?:debug|analyze)\s+error\s+([\s\S]+)$/i.exec(
    input.trim(),
  );
  if (debugMatch) {
    const info = analyzeError(debugMatch[1].trim(), codingRoot);
    return end(
      "reply",
      `[${info.category}] ${info.errorLine} · Causes: ${info.likelyCauses.join("; ")} · Fix: ${info.suggestedFixes.join("; ")}`,
    );
  }
  const symMatch = /^find\s+symbol\s+([A-Za-z0-9_]+)$/i.exec(input.trim());
  if (symMatch) {
    const hits = searchSymbols(codingRoot, symMatch[1], { limit: 5 });
    return end(
      "reply",
      hits.length
        ? hits.map((h) => `${h.symbol} (${h.file}:${h.line})`).join(" · ")
        : "No matching symbols found.",
    );
  }
  const kbSearch = /^(?:kb\s+search|ask\s+kb)\s+([\s\S]+)$/i.exec(input.trim());
  if (kbSearch) {
    getKnowledgeBase()
      .search(kbSearch[1].trim(), { limit: 4 })
      .then((hits) => {
        if (!hits.length)
          return end("reply", "No matching sources in knowledge base.");
        return end(
          "reply",
          hits
            .map((h, i) => `${i + 1}. ${h.title} (${h.section}): ${h.excerpt}`)
            .join(" · "),
        );
      })
      .catch((error) => end("reply", error.message));
    return;
  }
  const kbNote = /^kb\s+add\s+note\s+([^:]{1,80}):\s*([\s\S]+)$/i.exec(
    input.trim(),
  );
  if (kbNote) {
    getKnowledgeBase()
      .addNote({
        title: kbNote[1].trim(),
        content: kbNote[2].trim(),
        approved: true,
      })
      .then((doc) => end("note", `Indexed note “${doc.title}”.`))
      .catch((error) => end("reply", error.message));
    return;
  }
  if (/^kb\s+collections$/i.test(input.trim())) {
    const cols = getKnowledgeBase().listCollections();
    return end(
      "reply",
      cols.length
        ? cols.map((c) => `${c.name} (${c.paths.length})`).join(" · ")
        : "No approved knowledge collections.",
    );
  }
  if (/^kb\s+duplicates$/i.test(input.trim())) {
    const groups = getKnowledgeBase().findDuplicates();
    return end(
      "reply",
      groups.length
        ? groups.map((g) => g.map((d) => d.title).join(" = ")).join(" · ")
        : "No duplicate documents found.",
    );
  }
  if (/^(?:open\s+)?memory(?:\s+manager)?$/i.test(input.trim())) {
    openMemoryWindow();
    return end("note", tr("Done"));
  }
  const memSearch = /^search\s+memory\s+([\s\S]+)$/i.exec(input.trim());
  if (memSearch) {
    const items = getMemoryStore().search(memSearch[1].trim(), { limit: 5 });
    return end(
      "reply",
      items.length
        ? items
          .map((i, idx) => `${idx + 1}. [${i.category}] ${i.content}`)
          .join(" · ")
        : "No matching memories found.",
    );
  }
  if (/^memory\s+conflicts$/i.test(input.trim())) {
    const conflicts = getMemoryStore().findConflicts();
    return end(
      "reply",
      conflicts.length
        ? `${conflicts.length} conflicting memory group(s) found. Open memory manager to review.`
        : "No conflicting memories.",
    );
  }
  if (/^export\s+memory$/i.test(input.trim())) {
    clipboard.writeText(getMemoryStore().exportAll());
    return end("note", "Exported memory JSON to clipboard.");
  }
  if (/^(?:interrupted\s+tasks|persistent\s+status)$/i.test(input.trim())) {
    const summaries = getPersistentRunner().inspectInterrupted();
    if (!summaries.length)
      return end("reply", "No interrupted or pending persistent jobs.");
    return end(
      "reply",
      summaries
        .map(
          (s) =>
            `[${s.jobId}] ${s.objective} (${s.status}) · Done: ${s.completed.length} · Needs approval: ${s.requiresApprovalFor.length}`,
        )
        .join(" · "),
    );
  }
  const cancelJobMatch = /^cancel\s+job\s+([a-z0-9_-]+)$/i.exec(input.trim());
  if (cancelJobMatch) {
    const job = getPersistentRunner().cancelJob(cancelJobMatch[1]);
    return end("note", job ? `Cancelled job ${job.id}.` : "Job not found.");
  }
  const resumeJobMatch = /^resume\s+job\s+([a-z0-9_-]+)$/i.exec(input.trim());
  if (resumeJobMatch) {
    request = undefined;
    stop();
    const token = epoch;
    busy = true;
    ui("busy", true);
    watchEscape();
    getPersistentRunner()
      .executeJob(resumeJobMatch[1], {
        confirmResume: async (job, summary) => {
          const globalKeys = driver.approvalKeys
            ? await driver.approvalKeys(guard.signal).catch(() => false)
            : !driver.gnome;
          const accepted = await approve(
            {
              step: {
                action: "open",
                text: `Resume: ${summary.objective}`,
              },
              kind: "run",
              app: {
                name:
                  summary.requiresApprovalFor.join(", ") ||
                  summary.interrupted.join(", ") ||
                  job.objective,
              },
              hand: true,
              signal: guard.signal,
            },
            tr,
            {
              locale,
              display: primary(),
              anchor: layout.anchor(),
              globalKeys,
              onStop: () => stop(),
              onVisible: (visible) => {
                ui("review", visible);
                visibility.review(visible);
              },
            },
          );
          return accepted === true;
        },
        executeTask: async (task) => task.description,
      })
      .then((job) => {
        if (token !== epoch) return;
        finish(`Job ${job.id}: ${job.status}.`, "reply");
      })
      .catch((error) => {
        if (token !== epoch) return;
        finish(error?.message || "Could not resume job.", "reply");
      });
    return;
  }
  if (/^(?:open\s+)?agent\s+board$/i.test(input.trim())) {
    openAgentBoard();
    return end("note", tr("Done"));
  }
  const teamMatch = /^(?:team|agents)\s+([\s\S]+)$/i.exec(input.trim());
  if (teamMatch && teamMatch[1].trim()) {
    request = undefined;
    stop();
    const token = epoch;
    busy = true;
    ui("busy", true);
    watchEscape();
    openAgentBoard();
    activeSupervisor = new SupervisorAgent({
      memoryStore: getMemoryStore(),
      onUpdate: (state) => {
        if (token === epoch) {
          pushBoardState(state);
          status(state.currentActivity);
        }
      },
      approve: async (task, signal) => {
        const globalKeys = driver.approvalKeys
          ? await driver.approvalKeys(signal).catch(() => false)
          : !driver.gnome;
        const accepted = await approve(
          {
            step: { action: "open", text: task.description },
            kind:
              task.risk === "high" || task.risk === "critical" ? "run" : "move",
            app: { name: task.description },
            hand: true,
            signal,
          },
          tr,
          {
            locale,
            display: primary(),
            anchor: layout.anchor(),
            globalKeys,
            onStop: () => stop(),
            onVisible: (visible) => {
              ui("review", visible);
              visibility.review(visible);
            },
          },
        );
        return accepted === true && !signal.aborted;
      },
      handlers: {
        file: async (task) => {
          if (task.requiredTools.includes("file:search"))
            return planDownloads(app.getPath("downloads"));
          if (task.requiredTools.includes("file:organize"))
            return applyDownloadsPlan(planDownloads(app.getPath("downloads")));
          return { summary: task.description };
        },
        research: async () => ({
          summary: searchLocal({
            query: teamMatch[1].trim(),
            customApps: config.customApps,
            roots: ["documents", "desktop", "downloads"].map((n) =>
              app.getPath(n),
            ),
          }),
        }),
      },
    });
    activeSupervisor
      .runObjective(teamMatch[1].trim())
      .then((res) => {
        if (token !== epoch) return;
        activeSupervisor = null;
        finish(
          `Supervisor ${res.state}: ${res.completedTasks.length} completed, ${res.contradictions.length} contradictions.`,
          "reply",
        );
      })
      .catch((error) => {
        if (token !== epoch) return;
        activeSupervisor = null;
        finish(error?.message || "Supervisor failed.", "reply");
      });
    return;
  }
  const agentCmd = agentCommand(input);
  if (agentCmd) {
    request = undefined;
    if (agentCmd.action === "status") {
      if (!activeAgent) return end("reply", "No active agent objective.");
      const s = activeAgent.snapshot();
      return end(
        "reply",
        `${s.objective} · ${s.state} · Done: ${s.completedTasks.length} · Pending: ${s.pendingTasks.length} · Failed: ${s.failedTasks.length}`,
      );
    }
    if (agentCmd.action === "pause") {
      return end(
        "note",
        activeAgent?.pause() ? "Agent paused." : "No active agent objective.",
      );
    }
    if (agentCmd.action === "resume") {
      return end(
        "note",
        activeAgent?.resume() ? "Agent resumed." : "Agent is not paused.",
      );
    }
    if (agentCmd.action === "cancel_all") {
      activeAgent?.stop();
      activeAgent = null;
      return end("note", "Agent objective cancelled.");
    }
    if (agentCmd.action === "cancel_task") {
      return end(
        "note",
        activeAgent?.cancelTask(agentCmd.taskId)
          ? `Cancelled task ${agentCmd.taskId}.`
          : `Task ${agentCmd.taskId} not found.`,
      );
    }
    if (agentCmd.action === "clarify") {
      return end(
        "note",
        activeAgent?.provideClarification(agentCmd.answer)
          ? "Clarification received."
          : "No task is waiting for clarification.",
      );
    }
    if (agentCmd.action === "start") {
      stop();
      const token = epoch;
      busy = true;
      ui("busy", true);
      watchEscape();
      planObjective(agentCmd.objective, { memoryStore: getMemoryStore() })
        .then((plan) => {
          if (token !== epoch) return;
          activeAgent = new AgentOrchestrator({
            plan,
            getApp: () => frontApp()?.name || "",
            onUpdate: (snap) => {
              if (token === epoch) status(snap.currentActivity);
            },
            approve: async (task, signal) => {
              const globalKeys = driver.approvalKeys
                ? await driver.approvalKeys(signal).catch(() => false)
                : !driver.gnome;
              const accepted = await approve(
                {
                  step: { action: "open", text: task.description },
                  kind:
                    task.risk === "high" || task.risk === "critical"
                      ? "run"
                      : "move",
                  app: { name: task.description },
                  hand: true,
                  signal,
                },
                tr,
                {
                  locale,
                  display: primary(),
                  anchor: layout.anchor(),
                  globalKeys,
                  onStop: () => stop(),
                  onVisible: (visible) => {
                    ui("review", visible);
                    visibility.review(visible);
                  },
                },
              );
              return accepted === true && !signal.aborted;
            },
            executeTask: async (task) => {
              if (task.requiredTools.includes("smart-downloads:plan"))
                return planDownloads(app.getPath("downloads"));
              if (task.requiredTools.includes("smart-downloads:apply")) {
                const items = activeAgent?.results.get("scan-downloads") || [];
                return applyDownloadsPlan(items);
              }
              if (task.requiredTools.includes("search:local")) {
                return searchLocal({
                  query: plan.objective,
                  customApps: config.customApps,
                  roots: ["documents", "desktop", "downloads"].map((n) =>
                    app.getPath(n),
                  ),
                });
              }
              return task.expectedResult || "Done";
            },
          });
          return activeAgent.run();
        })
        .then((snap) => {
          if (!snap || token !== epoch) return;
          activeAgent = null;
          finish(
            `Agent ${snap.state}: ${snap.completedTasks.length} completed, ${snap.failedTasks.length} failed.`,
            "reply",
          );
        })
        .catch((error) => {
          if (token !== epoch) return;
          activeAgent = null;
          finish(error?.message || "Agent failed.", "reply");
        });
      return;
    }
  }
  const handled = manageLearning(input, editor);
  if (handled) return handled;
  const task = desktopCommand(input);
  if (task) return computerCommand(task);
  const historyAction = historyCommand(input);
  if (historyAction) {
    request = undefined;
    stop();
    if (historyAction === "clear") {
      sessionHistory.clear();
      return end("note", tr("Done"));
    }
    return end("reply", sessionHistory.format());
  }
  if (/^summarize\s+notifications$/i.test(input.trim())) {
    return end("reply", notificationCenter.summarize());
  }
  if (/^focus\s+mode\s+(on|off)$/i.test(input.trim())) {
    const on = /on$/i.test(input.trim());
    notificationCenter.setFocusMode(on);
    return end("note", `Focus mode ${on ? "on" : "off"}.`);
  }
  const shotSearch = /^search\s+screenshots\s+([\s\S]+)$/i.exec(input.trim());
  if (shotSearch) {
    if (!screenshotIndex.items.length)
      screenshotIndex.indexFolder(app.getPath("pictures"));
    const hits = screenshotIndex.search(shotSearch[1].trim(), { limit: 5 });
    return end(
      "reply",
      hits.length
        ? hits.map((h, i) => `${i + 1}. ${h.name} (${h.path})`).join(" · ")
        : "No matching screenshots found.",
    );
  }
  const transScreen = /^translate\s+screen(?:\s+to\s+([a-z]{2}))?$/i.exec(
    input.trim(),
  );
  if (transScreen) {
    const lang = transScreen[1] || "es";
    guard
      .map({ named: true })
      .catch(() => [])
      .then((controls) =>
        translateScreen({
          ocrLines: (Array.isArray(controls) ? controls : []).map((c) => ({
            text: c.name,
            x: c.x,
            y: c.y,
            w: c.w,
            h: c.h,
          })),
          targetLang: lang,
        }),
      )
      .then((res) => {
        clearOverlay();
        for (const ann of res.annotations) mark(ann);
        return end(
          "note",
          `Translated ${res.items.length} item(s) to ${lang}.`,
        );
      });
    return;
  }
  if (/^(?:suggest\s+next|what\s+next\??)$/i.test(input.trim())) {
    const appInfo = frontApp();
    const winInfo = frontWindow();
    const dlPlan = planDownloads(app.getPath("downloads"));
    const suggestion = proactiveEngine.suggest({
      app: appInfo?.name || appInfo?.id || "",
      windowTitle: winInfo?.title || "",
      recentActions: sessionHistory.list(10),
      downloadsCount: dlPlan.length,
    });
    return end(
      "reply",
      suggestion
        ? `Suggestion: ${suggestion.title} (${suggestion.reason}) — type “${suggestion.command}” or “dismiss suggestion”.`
        : "No proactive suggestions right now.",
    );
  }
  if (/^dismiss\s+suggestion$/i.test(input.trim())) {
    proactiveEngine.dismiss();
    return end("note", "Suggestion dismissed.");
  }
  if (
    /^(?:start\s+screen\s+activity|activity\s+monitor\s+on)$/i.test(
      input.trim(),
    )
  ) {
    const st = activityMonitor.start({ optIn: true });
    status(st.visibleIndicator);
    return end("note", st.visibleIndicator);
  }
  if (
    /^(?:stop\s+screen\s+activity|activity\s+monitor\s+off)$/i.test(
      input.trim(),
    )
  ) {
    activityMonitor.stop();
    return end("note", "Screen monitoring off.");
  }
  const visualQ =
    /^(?:where\s+is\s+|find\s+the\s+|explain\s+this\s+chart|tell\s+me\s+what\s+this\s+dialog\s+means|why\s+is\s+this\s+application\s+showing\s+an\s+error)/i.test(
      input.trim(),
    );
  if (
    visualQ &&
    !/^find\s+file\s+/i.test(input.trim()) &&
    !/^find\s+symbol\s+/i.test(input.trim())
  ) {
    const appInfo = frontApp();
    const winInfo = frontWindow();
    guard
      .map({ named: true })
      .catch(() => [])
      .then((controls) => {
        const result = interpretDesktop({
          question: input.trim(),
          app: appInfo,
          window: winInfo,
          controls: Array.isArray(controls) ? controls : [],
        });
        clearOverlay();
        for (const ann of result.annotations) mark(ann);
        return end("reply", result.explanation);
      });
    return;
  }
  if (/^(?:vision\s+inspect|what\s+is\s+on\s+screen\??)$/i.test(input.trim())) {
    const appInfo = frontApp();
    const winInfo = frontWindow();
    guard
      .map({ named: true })
      .catch(() => [])
      .then((controls) => {
        const list = Array.isArray(controls) ? controls : [];
        const state = understandScreen({
          app: appInfo,
          window: winInfo,
          controls: list,
        });
        const visual = interpretDesktop({
          question: input.trim(),
          app: appInfo,
          window: winInfo,
          controls: list,
        });
        clearOverlay();
        for (const ann of visual.annotations) mark(ann);
        return end("reply", state.viewing);
      });
    return;
  }
  const audioImportMatch = /^audio\s+import\s+([\s\S]+)$/i.exec(input.trim());
  if (audioImportMatch) {
    try {
      const rec = audioIntel.importAudioRecording(audioImportMatch[1].trim(), {
        approved: true,
      });
      return end("note", `Imported audio: ${rec.name} (${rec.size} bytes).`);
    } catch (error) {
      return end("reply", error.message);
    }
  }
  if (/^audio\s+summarize$/i.test(input.trim())) {
    if (!lastAudioTranscript?.segments?.length)
      return end("reply", "No audio transcript loaded yet.");
    const sum = audioIntel.summarizeMeeting(lastAudioTranscript.segments);
    return end(
      "reply",
      `${sum.summary} · Action items: ${sum.actionItems.length} · ${sum.speakerDisclaimer}`,
    );
  }
  const audioSearchMatch = /^audio\s+search\s+([\s\S]+)$/i.exec(input.trim());
  if (audioSearchMatch) {
    if (!lastAudioTranscript?.segments?.length)
      return end("reply", "No audio transcript loaded yet.");
    const hits = audioIntel.searchTranscript(
      lastAudioTranscript.segments,
      audioSearchMatch[1].trim(),
    );
    return end(
      "reply",
      hits.length
        ? hits
          .map((h) => `[${h.timestamp}] ${h.speaker}: ${h.text}`)
          .join(" · ")
        : "No matching transcript segments.",
    );
  }
  if (
    /^(?:cursor\s+on|(?:turn\s+on|enable|show)\s+(?:the\s+)?(?:visual\s+)?cursor(?:\s+(?:companion|overlay))?)$/i.test(
      input.trim(),
    )
  ) {
    change("cursorCompanion", true);
    showCursorCompanion({ state: "idle" });
    return end("note", "On-screen cursor companion enabled.");
  }
  if (
    /^(?:cursor\s+off|(?:turn\s+off|disable|hide|remove)\s+(?:the\s+)?(?:visual\s+)?cursor(?:\s+(?:companion|overlay))?)$/i.test(
      input.trim(),
    )
  ) {
    change("cursorCompanion", false);
    showCursorCompanion({ state: "off" });
    return end("note", "On-screen cursor companion disabled.");
  }
  const cursorAsk = /^cursor\s+ask\s+([\s\S]+)$/i.exec(input.trim());
  if (cursorAsk) {
    const [q, optsRaw = ""] = cursorAsk[1].split("|");
    const options = optsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    showCursorCompanion({
      state: "question",
      text: q.trim(),
      options: options.length ? options : ["Continue", "Cancel"],
    });
    return end("note", q.trim());
  }
  if (/^wake\s+word\s+on$/i.test(input.trim())) {
    change("wakeWord", true);
    ui("wake", true);
    return end("note", "Wake word “Hey MidSky” enabled.");
  }
  if (/^wake\s+word\s+off$/i.test(input.trim())) {
    change("wakeWord", false);
    ui("wake", false);
    wakeListener.reset();
    return end("note", "Wake word disabled.");
  }
  if (/^noise\s+suppression\s+(on|off)$/i.test(input.trim())) {
    const on = /on$/i.test(input.trim());
    change("noiseSuppression", on);
    voiceSession.setNoiseSuppression(on);
    return end("note", `Noise suppression ${on ? "on" : "off"}.`);
  }
  const wake = detectWakeWord(input);
  if (wake.matched) {
    if (!wake.command) {
      ui("listen");
      return end("note", "Listening…");
    }
    input = wake.command;
  }
  if (/^voice\s+personalities$/i.test(input.trim())) {
    return end(
      "reply",
      listPersonalities()
        .map((p) => `${p.id} (${p.name})`)
        .join(" · "),
    );
  }
  const vpMatch = /^voice\s+personality\s+([a-z]+)$/i.exec(input.trim());
  if (vpMatch) {
    const id = vpMatch[1].toLowerCase();
    if (!listPersonalities().some((p) => p.id === id))
      return end("reply", "Unknown voice personality.");
    const chosen = getPersonality(id);
    change("voicePersonality", {
      profile: chosen.profile,
      responseLength: chosen.responseLength,
      formality: chosen.formality,
      speakingSpeed: chosen.speakingSpeed,
      voice: chosen.voice,
      tone: chosen.tone,
      explanationLevel: chosen.explanationLevel,
    });
    return end("note", `Voice personality: ${chosen.name}.`);
  }
  if (/^(?:conversation\s+mode|natural\s+voice)$/i.test(input.trim())) {
    voiceSession.setMode("conversation");
    change("voiceMode", "conversation");
    return end("note", "Conversation mode on.");
  }
  if (/^command\s+mode$/i.test(input.trim())) {
    voiceSession.setMode("command");
    change("voiceMode", "command");
    return end("note", "Command mode on.");
  }
  if (/^voice\s+status$/i.test(input.trim())) {
    const st = voiceSession.status();
    return end(
      "reply",
      `Mic: ${st.micActive ? "active" : "off"} · Mode: ${st.mode} · Processing: ${st.processingLocation} · Device: ${st.micDeviceId}`,
    );
  }
  const voiceCtrl = parseVoiceControlPhrase(input);
  if (voiceCtrl) {
    if (voiceCtrl.action === "stop") {
      stop();
      return end("note", tr("Stopped"));
    }
    if (voiceCtrl.action === "pause") {
      activeAgent?.pause();
      activeSupervisor?.pause();
      return end("note", "Paused.");
    }
    if (voiceCtrl.action === "continue") {
      activeAgent?.resume();
      activeSupervisor?.resume();
      return end("note", "Resumed.");
    }
    if (voiceCtrl.action === "repeat") {
      const reply = voiceSession.lastReply || "Nothing to repeat yet.";
      if (config.speakReplies)
        tts.speak(reply, { rate: config.voiceRate, voice: config.voiceName });
      return end("reply", reply);
    }
    if (voiceCtrl.action === "cancel_task") {
      activeAgent?.stop();
      activeSupervisor?.stop();
      return end("note", "Cancelled current task.");
    }
    if (voiceCtrl.action === "replace" && voiceCtrl.replacement) {
      stop();
      input = voiceCtrl.replacement;
    }
  }
  if (/^index\s+desktop\s+search$/i.test(input.trim())) {
    const idx = getDesktopSearch();
    idx.setFolders(
      ["documents", "desktop", "downloads", "pictures"].map((n) =>
        app.getPath(n),
      ),
      { approved: true },
    );
    const stats = idx.reindex();
    return end(
      "note",
      `Indexed ${stats.total} files (${stats.indexedCount} updated).`,
    );
  }
  const desktopSearchMatch = /^desktop\s+search\s+([\s\S]+)$/i.exec(
    input.trim(),
  );
  if (desktopSearchMatch) {
    const idx = getDesktopSearch();
    if (!idx.getFolders().length) {
      idx.setFolders(
        ["documents", "desktop", "downloads", "pictures"].map((n) =>
          app.getPath(n),
        ),
        { approved: true },
      );
      idx.reindex();
    }
    const hits = idx.search(desktopSearchMatch[1].trim(), { limit: 5 });
    return end(
      "reply",
      hits.length
        ? hits
          .map((h, i) => `${i + 1}. ${h.name} (${h.path}): ${h.preview}`)
          .join(" · ")
        : "No matching files found.",
    );
  }
  if (/^(?:open\s+)?document\s+studio$/i.test(input.trim())) {
    openStudioWindow();
    return end("note", tr("Done"));
  }
  if (/^files\s+duplicates$/i.test(input.trim())) {
    const roots = ["documents", "desktop", "downloads", "pictures"].map((n) =>
      app.getPath(n),
    );
    const groups = fileAgent.findDuplicates(roots);
    return end(
      "reply",
      groups.length
        ? groups
          .map((g) => g.map((f) => path.basename(f)).join(" = "))
          .join(" · ")
        : "No duplicate files found.",
    );
  }
  if (/^files\s+similar$/i.test(input.trim())) {
    const roots = ["documents", "desktop", "downloads"].map((n) =>
      app.getPath(n),
    );
    const sim = fileAgent.findSimilarFiles(roots);
    return end(
      "reply",
      `Name-similar groups: ${sim.nameSimilar.length} · Content-similar pairs: ${sim.contentSimilar.length}`,
    );
  }
  if (/^files\s+undo$/i.test(input.trim())) {
    const roots = ["documents", "desktop", "downloads", "pictures"].map((n) =>
      app.getPath(n),
    );
    const res = fileAgent.undoLastChange(fileUndoStack, roots);
    return end("note", `Undid ${res.undone} file change(s).`);
  }
  const fileSummaryMatch = /^files\s+summary\s+([\s\S]+)$/i.exec(input.trim());
  if (fileSummaryMatch) {
    const roots = ["documents", "desktop", "downloads", "pictures"].map((n) =>
      app.getPath(n),
    );
    try {
      const p = fileAgent.previewDocument(fileSummaryMatch[1].trim(), roots);
      return end("reply", p.summary || p.preview);
    } catch (error) {
      return end("reply", error.message);
    }
  }
  const monAdd = /^monitor\s+page\s+(https:\/\/\S+)$/i.exec(input.trim());
  if (monAdd) {
    try {
      const m = getMonitorStore().register({ url: monAdd[1] });
      return end("note", `Monitoring [${m.id}] ${m.label}.`);
    } catch (error) {
      return end("reply", error.message);
    }
  }
  if (/^(?:monitor\s+list|monitors)$/i.test(input.trim())) {
    const list = getMonitorStore().list();
    return end(
      "reply",
      list.length
        ? list.map((m) => `[${m.id}] ${m.label} (${m.status})`).join(" · ")
        : "No monitored pages.",
    );
  }
  const monCheck = /^monitor\s+check\s+([a-z0-9_-]+)$/i.exec(input.trim());
  if (monCheck) {
    checkMonitor(getMonitorStore(), monCheck[1])
      .then((res) => {
        if (res.skipped) return end("note", `Skipped (${res.reason}).`);
        if (!res.changed) return end("note", "No changes detected.");
        if (res.notify && res.notificationMethod === "tts")
          tts.speak(res.summary);
        return end("reply", `Changed: ${res.summary}`);
      })
      .catch((error) => end("reply", error.message));
    return;
  }
  const monCtrl =
    /^monitor\s+(pause|resume|delete|history)\s+([a-z0-9_-]+)$/i.exec(
      input.trim(),
    );
  if (monCtrl) {
    const [, act, id] = monCtrl;
    const store = getMonitorStore();
    if (act === "pause") {
      const m = store.pause(id);
      return end("note", m ? `Paused ${id}.` : "Monitor not found.");
    }
    if (act === "resume") {
      const m = store.resume(id);
      return end("note", m ? `Resumed ${id}.` : "Monitor not found.");
    }
    if (act === "delete") {
      return end(
        "note",
        store.remove(id) ? `Deleted ${id}.` : "Monitor not found.",
      );
    }
    const m = store.get(id);
    if (!m) return end("reply", "Monitor not found.");
    return end(
      "reply",
      m.history.length
        ? m.history
          .slice(-5)
          .map((h) => h.summary)
          .join(" · ")
        : "No monitoring history yet.",
    );
  }
  const deepResearchMatch = /^deep\s+research\s+([\s\S]+)$/i.exec(input.trim());
  if (deepResearchMatch) {
    const question = deepResearchMatch[1].trim();
    getKnowledgeBase()
      .search(question, { limit: 6 })
      .then((hits) =>
        runDeepResearch({
          question,
          searchWeb: (q) => searchWebSources(q, { limit: 5 }),
          sources: hits.map((h) => ({
            title: h.title,
            path: h.path || "",
            text: h.excerpt,
          })),
        }),
      )
      .then((report) => {
        lastResearchReport = report;
        const links = (report.citations || [])
          .filter((c) => c.url)
          .slice(0, 4)
          .map((c) => c.url)
          .join(" ");
        return end(
          "reply",
          `${report.executiveSummary}${links ? "\nSources: " + links : ""} Type “export research md” or “export research pdf” to save.`,
        );
      })
      .catch((error) => end("reply", error.message));
    return;
  }
  const exportResearchMatch =
    /^export\s+research(?:\s+(md|markdown|html|json|pdf))?$/i.exec(
      input.trim(),
    );
  if (exportResearchMatch) {
    if (!lastResearchReport)
      return end("reply", "Run “deep research <question>” first.");
    const format = (exportResearchMatch[1] || "md").toLowerCase();
    const ext = format === "markdown" ? "md" : format;
    const outPath = path.join(
      app.getPath("documents"),
      `MidSky-Research-${Date.now()}.${ext}`,
    );
    try {
      exportReport(lastResearchReport, { format, outputPath: outPath });
      return end("note", `Saved research report to ${path.basename(outPath)}.`);
    } catch (error) {
      return end("reply", error.message);
    }
  }
  if (/^browser\s+tabs$/i.test(input.trim())) {
    const tabs = browserSessions.listTabs();
    return end(
      "reply",
      tabs.length
        ? tabs
          .map((t) => `${t.active ? "*" : ""}[${t.id}] ${t.title} (${t.url})`)
          .join(" · ")
        : "No tracked browser tabs.",
    );
  }
  const switchTabMatch = /^browser\s+switch\s+tab\s+([a-z0-9_-]+)$/i.exec(
    input.trim(),
  );
  if (switchTabMatch) {
    try {
      const tab = browserSessions.switchTab(switchTabMatch[1]);
      return end("note", `Switched to ${tab.title}.`);
    } catch (error) {
      return end("reply", error.message);
    }
  }
  const command = browserCommand(input);
  if (command) {
    if (windowOnly.active && command.action !== "close") {
      request = undefined;
      return end("note", tr(unsupported));
    }
    return runBrowser(command);
  }
  rememberRequest(input);
  return run(input, request.number);
});
// Buttons in the bar only name a step. They never carry a request or approve.
let confirmUpdate;
let updateSequence = 0;
ipcMain.on("next", (event, act, updateRequest) => {
  if (event.sender !== bar?.webContents || typeof act !== "string") return;
  if (act === "update" || act === "dismiss") {
    if (updateRequest !== updateSequence) return;
    const answer = confirmUpdate;
    confirmUpdate = null;
    return answer?.(act === "update");
  }
  if (waylandOnly) return;
  if (act === "asks:seen") return write({ ...config, asksLess: true });
  if (act === "daily:on") {
    // The message is on screen, so checks can start. Seeing an old one must
    // not undo a choice made in Settings since.
    if (typeof config.automaticUpdates !== "boolean")
      change("automaticUpdates", true);
    return;
  }
  if (act === "daily:off") return void change("automaticUpdates", false);
  if (act === "update:later") return updates.later();
  if (act === "update:page") return updates.page();
  if (act === "update:restart") return updates.restart();
  if (act === "practice" || act === "practice:last") {
    if (
      event.senderFrame === bar.webContents.mainFrame &&
      bar.isFocused() &&
      !busy &&
      !voice &&
      !reviewing()
    )
      setup.focusCoach(act === "practice:last");
    return;
  }
  if (act.startsWith("setup:")) return setup.open(act.slice(6));
  if (act === "listen") return ui("listen");
  if (act !== "retry" && act !== "carry") return;
  // Resume paused Agent Mode / Supervisor task from its last checkpoint
  // without restarting microphone listening or requesting the original instruction again.
  if (act === "carry") {
    if (activeAgent?.state === "paused") {
      activeAgent.continueFromCheckpoint();
      return;
    }
    if (activeSupervisor?.paused) {
      activeSupervisor.resume();
      return;
    }
  }
  // A stale retry for a local lesson must not reopen the microphone.
  if (lesson || request === null) return;
  // A live conversation has no words to repeat unless we saved the last request.
  if (!request) {
    if (act === "carry" && lastSpokenOrTypedRequest) {
      return run(
        "Carry on with this request. Part of it may already be done, so look at the screen first: " +
        lastSpokenOrTypedRequest,
      );
    }
    return ui("listen");
  }
  const { text, number } = request;
  if (request.inspect) {
    // Look again is a read-only turn. Never replay a workflow or numbered
    // choice, even if the request was originally routed locally.
    if (
      number !== undefined ||
      isWorkflow(text) ||
      browserCommand(text) ||
      desktopCommand(text) ||
      shortcuts.match(text, config.language)
    )
      return;
    request.readOnly = true;
    return run(
      "Check the visible result of this request. Describe what you can verify without taking any action: " +
      text,
    );
  }
  const local =
    number !== undefined ||
    shortcuts.match(text, config.language) ||
    isWorkflow(text);
  return run(
    act === "retry" || local
      ? text
      : "Carry on with this request. Part of it may already be done, so look at the screen first: " +
      text,
    number,
  );
});
async function run(input, command) {
  if (desktopCommand(input))
    return end("note", tr("Type computer commands in the bar."));
  if (windowOnly.active && !windowOnly.pin) {
    request = undefined;
    return end("note", tr(lostWindow));
  }
  if (browserCommand(input))
    return end("note", tr("Type browser commands in the bar."));
  acted = false;
  if (command === undefined) numbers.clear();
  const step =
    command === undefined
      ? shortcuts.match(input, config.language)
      : { action: "numbers", command };
  const target = !step && pointTarget(input, config.language);
  const saved = isWorkflow(input);
  // File operations stay local on GNOME. Replay still requests sharing.
  const localWorkflow = driver.gnome && saved && managesWorkflows(input);
  if (!saved && !step && !configured() && !target) {
    ui("draft", input);
    setup.open("ai");
    return;
  }
  if (live) live.interrupt();
  else cancel();
  watchEscape();
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    // Only grant a release window to Enter already held at submission.
    // A button submit or a later keypress must use the normal input guard.
    driver.beginInput?.();
    const enterHeld = driver.enterHeld?.();
    const keys = enterHeld ? driver.heldKeys?.() : [];
    let window, forced;
    const focusVersion = barFocusVersion;
    // Wayland has no local control map. Don't open GNOME's screen-sharing
    // dialog just to report that a number command has no matching control.
    if (!localWorkflow && (command === undefined || !compositor))
      ({ window, forced } = (await release()) ?? {});
    if (token !== epoch) return;
    // Keys must reach the window people came from, however they sent this.
    if (
      enterHeld ||
      (window && (forced || ["press", "type"].includes(step?.action)))
    ) {
      await waitKeys(driver.waitForEnterRelease, {
        signal: guard.signal,
        window,
        releasing: forced && window ? focusVersion : undefined,
        keys,
      });
      if (token !== epoch) return;
    }

    await followScreen({ pointer: !!step && atPointer([step]) });
    if (token !== epoch) return;
    if (windowOnly.active) {
      await rested();
      if (token !== epoch) return;
      await windowOnly.verify();
      if (token !== epoch) return;
    }
    if (saved) {
      await delay(35);
      if (token !== epoch) return;
      const { signal } = guard;
      let kind = "done";
      const result = await runWorkflow(input, false, () => (kind = "reply"));
      if (token !== epoch || signal.aborted) return;
      // Taking over pauses a workflow like any other request.
      if (result.startsWith("Paused · ")) stop(result);
      else finish(tr(result), kind);
    } else if (step) {
      if (!["label", "open", "record"].includes(step.action)) await delay(35);
      if (token !== epoch) return;
      const result =
        step.action === "numbers"
          ? await navigate(step.command)
          : await act([step], true);
      if (token === epoch) {
        shortcuts.completed(step);
        const trainerTip = config.shortcutTrainer
          ? shortcutTrainer.record({
            app: frontApp(),
            action: step.label || step.text || step.name || input,
          })
          : null;
        const done = tr("Done");
        // Advice about the numbers isn't a success. It goes in the bar.
        const note = step.action === "numbers" && result && result !== done;
        finish(
          trainerTip?.tip ||
          result ||
          (step.action === "scroll" ? tr("Scroll sent") : done),
          trainerTip || note ? "note" : "done",
        );
      }
    } else {
      if (target) {
        arm();
        status(tr("Looking at your screen"));
      }
      if (await guard.point(input, config.language)) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      const { inBlender, shouldHandle } = isBlenderCommand(input, frontApp());
      const blenderService = serviceBridge.ensureCore()?.blenderService;
      if (shouldHandle && blenderService) {
        const result = await handleBlenderCommand({
          input,
          inBlender,
          blenderService,
          documentsDir: app.getPath("documents"),
          signal: guard.signal,
          clipboard,
          driver,
          visibility,
          delay,
          mac,
          onStatus: (msg, meta) => {
            status(tr(msg));
            if (meta?.taskUpdate) {
              companionServer?.broadcast(meta);
              backendClient?.broadcast(meta);
            }
          },
        });
        if (token !== epoch) return;
        finish(tr(result.summary), "done");
        return;
      }
      if (!configured()) {
        finish(tr("Couldn’t find that on your screen."), "reply");
        return;
      }
      const client = connect();
      const request = client.ask(input);
      // Realtime starts its own epoch synchronously inside ask().
      const requestEpoch = epoch;
      await request.catch((e) => {
        if (requestEpoch === epoch) client.fail(e.message);
      });
    }
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
function windowFor(file, options) {
  const type = mac ? "panel" : driver.windowTypes?.[file];
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    ...(type && { type }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  onTop(win);
  everywhere(win);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function cleanup() {
  clearThinkingBar();
  visibility?.cancelFocus?.();
  browser.close();
  numbers.clear();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  updates.close();
  driver.close?.();
  closeLabelWorker();
  live?.close();
  live = null;
  auth?.close();
  auth = null;
  whisper?.close();
  onDevice?.close();
  setup?.close();
  companionServer?.close();
  companionServer = null;
  if (companionStreamTimer) {
    clearInterval(companionStreamTimer);
    companionStreamTimer = null;
  }
  if (companionHealthTimer) {
    clearInterval(companionHealthTimer);
    companionHealthTimer = null;
  }
  backendClient?.close();
  backendClient = null;
  localBackend?.close?.().catch(() => { });
  localBackend = null;
}
let localBackend = null;
let backendClient = null;
async function ensureLocalBackendRunning(url) {
  if (url && !/127\.0\.0\.1|localhost/i.test(url)) return;
  if (localBackend) return;
  try {
    const { createMidSkyBackend } = require("../backend/server");
    localBackend = createMidSkyBackend();
    await localBackend.start();
  } catch {
    localBackend = null;
  }
}
function getBackendClient() {
  if (backendClient) return backendClient;
  backendClient = new BackendClient({
    sessionPath: path.join(app.getPath("userData"), "account-session.json"),
    onCommand: async (cmd, payload) => {
      if (companionServer) {
        return companionServer._dispatch(cmd, payload);
      }
      return { ok: true };
    },
    onStatusChange: () => refreshSettings?.(),
  });
  return backendClient;
}
let companionServer = null;
let lastCompanionPrompt = "";
let companionStreamTimer = null;
let companionHealthTimer = null;
const pendingRemoteApprovals = new Map();

async function captureDesktopJpegBase64() {
  try {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: 1280, height: 720 },
    });
    const thumb = sources?.[0]?.thumbnail;
    if (thumb && !thumb.isEmpty()) {
      return thumb.toJPEG(75).toString("base64");
    }
  } catch {}
  try {
    const buf = await media("frame");
    if (buf && (Buffer.isBuffer(buf) || ArrayBuffer.isView(buf))) {
      return Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString(
        "base64",
      );
    }
    return buf?.imageBase64 || null;
  } catch {
    return null;
  }
}

function collectSystemHealth() {
  const osMod = require("node:os");
  const totalMem = osMod.totalmem();
  const freeMem = osMod.freemem();
  const ramPercent = totalMem
    ? Math.round(((totalMem - freeMem) / totalMem) * 100)
    : 0;
  let storagePercent = 0;
  try {
    const st = fs.statfsSync(app.getPath("home"));
    if (st.blocks > 0) {
      storagePercent = Math.round(((st.blocks - st.bfree) / st.blocks) * 100);
    }
  } catch {}
  const active = frontApp();
  const activeName = active?.name || active?.id || active?.file || "Desktop";
  return {
    name: osMod.hostname(),
    os:
      process.platform === "win32"
        ? "Windows"
        : process.platform === "darwin"
          ? "macOS"
          : "Linux",
    online: true,
    ramPercent,
    storagePercent,
    runningApps: [activeName, "MidSky Desktop"].filter(Boolean),
  };
}
function startCompanionServer() {
  if (companionServer) return;
  const tokenPath = path.join(app.getPath("userData"), "companion-token.txt");
  companionServer = new CompanionServer({
    getToken: () => {
      try {
        return fs.existsSync(tokenPath)
          ? fs.readFileSync(tokenPath, "utf8").trim()
          : null;
      } catch {
        return null;
      }
    },
    saveToken: (token) => {
      fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
      fs.writeFileSync(tokenPath, String(token), {
        encoding: "utf8",
        mode: 0o600,
      });
    },
    handlers: {
      isBusy: () => busy,
      onClipboardPush: (text) => clipboard.writeText(text),
      onLaunchApp: async (name, targetPath) => {
        const lower = name.toLowerCase();
        if (lower.includes("blender")) {
          const bSvc = serviceBridge.ensureCore()?.blenderService;
          if (bSvc && !bSvc.info) await bSvc.detect();
          const { launchBlender } = require("./blender/runner");
          launchBlender({ executable: bSvc?.info?.executable }).catch(() => { });
        } else if (targetPath) {
          shell.openPath(String(targetPath)).catch(() => { });
        }
      },
      onTypeText: (text) => driver.type?.(text),
      onRunPrompt: (text) => {
        lastCompanionPrompt = String(text || "");
        void run(text);
      },
      onKillAll: () => {
        cancel();
        stop("Stopped from MidSky Companion");
      },
      onListFiles: () => {
        const root = path.join(app.getPath("documents"), "MidSky");
        if (!fs.existsSync(root)) return [];
        const out = [];
        const walk = (dir) => {
          for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) walk(full);
            else {
              const st = fs.statSync(full);
              const ext = path.extname(ent.name).toLowerCase();
              const kind =
                ext === ".blend"
                  ? "blender"
                  : [".mp4", ".webm", ".mov"].includes(ext)
                    ? "video"
                    : [".png", ".jpg", ".jpeg", ".webp"].includes(ext)
                      ? "image"
                      : "document";
              out.push({
                id: full,
                name: ent.name,
                folder: path.relative(app.getPath("documents"), dir),
                kind,
                sizeLabel: `${Math.max(1, Math.round(st.size / 1024))} KB`,
                modifiedLabel: new Date(st.mtimeMs).toLocaleTimeString(),
              });
            }
          }
        };
        walk(root);
        return out.slice(0, 50);
      },
      onUploadFile: (name, content) => {
        const safeName = path.basename(name).replace(/[^\w.-]/g, "_");
        const dir = path.join(app.getPath("documents"), "MidSky", "Uploads");
        fs.mkdirSync(dir, { recursive: true });
        const dst = path.join(dir, safeName);
        if (Buffer.isBuffer(content)) {
          fs.writeFileSync(dst, content);
        } else {
          fs.writeFileSync(dst, String(content || ""), "utf8");
        }
        return { name: safeName, folder: "MidSky/Uploads" };
      },
      onSetVolume: (level) => {
        const clamped = Math.max(0, Math.min(100, Math.round(level)));
        void run(`set volume to ${clamped}%`);
      },
      onToggleStream: (enabled) => {
        if (companionStreamTimer) {
          clearInterval(companionStreamTimer);
          companionStreamTimer = null;
        }
        if (!enabled) return;
        const pushFrame = () => {
          void captureDesktopJpegBase64()
            .then((b64) => {
              if (b64) {
                companionServer?.broadcast({ screenFrame: b64 });
                backendClient?.broadcast({ screenFrame: b64 });
              }
            })
            .catch(() => {});
        };
        pushFrame();
        companionStreamTimer = setInterval(pushFrame, 900);
      },
      onPointer: async (payload) => {
        const bounds = screen.getPrimaryDisplay().bounds;
        const rawPt = {
          x: Math.round(
            bounds.x + Math.max(0, Math.min(1, Number(payload.x ?? 0.5))) * bounds.width,
          ),
          y: Math.round(
            bounds.y + Math.max(0, Math.min(1, Number(payload.y ?? 0.5))) * bounds.height,
          ),
        };
        const pt =
          process.platform === "win32" && typeof screen.dipToScreenPoint === "function"
            ? screen.dipToScreenPoint(rawPt)
            : rawPt;
        const act = String(payload.action || "move");
        if (act === "move") {
          await driver.move?.(pt);
        } else if (act === "click") {
          await driver.move?.(pt);
          await driver.click?.(pt, "left", 1);
        } else if (act === "doubleClick") {
          await driver.move?.(pt);
          await driver.click?.(pt, "left", 2);
        } else if (act === "rightClick") {
          await driver.move?.(pt);
          await driver.click?.(pt, "right", 1);
        } else if (act === "scroll") {
          await driver.move?.(pt);
          await driver.scroll?.(Number(payload.dy || 0), Number(payload.dx || 0));
        }
      },
      onSnapFrame: async () => {
        const b64 = await captureDesktopJpegBase64();
        if (b64) {
          companionServer?.broadcast({ screenFrame: b64 });
          backendClient?.broadcast({ screenFrame: b64 });
        }
      },
      onPressKey: async (key) => {
        const allowed = new Set([
          "enter",
          "escape",
          "tab",
          "backspace",
          "space",
          "up",
          "down",
          "left",
          "right",
          "ctrl+c",
          "ctrl+v",
          "ctrl+z",
          "ctrl+s",
          "alt+tab",
          "meta+d",
        ]);
        const clean = String(key || "").toLowerCase();
        if (allowed.has(clean)) {
          await driver.press?.(clean);
        }
      },
      onReadFile: (fileId) => {
        const root = path.resolve(app.getPath("documents"), "MidSky");
        const target = path.resolve(String(fileId || ""));
        if (!target.startsWith(root + path.sep) && target !== root) return null;
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) return null;
        const st = fs.statSync(target);
        if (st.size > 3.5 * 1024 * 1024) return null;
        const ext = path.extname(target).toLowerCase();
        const mime =
          ext === ".png"
            ? "image/png"
            : ext === ".jpg" || ext === ".jpeg"
              ? "image/jpeg"
              : ext === ".mp4"
                ? "video/mp4"
                : ext === ".pdf"
                  ? "application/pdf"
                  : "text/plain; charset=utf-8";
        return {
          name: path.basename(target),
          mime,
          base64: fs.readFileSync(target).toString("base64"),
        };
      },
      onApprovalDecision: (id, approved) => {
        const resolve = pendingRemoteApprovals.get(id);
        if (resolve) {
          pendingRemoteApprovals.delete(id);
          resolve(!!approved);
        }
      },
      onGetHealth: () => collectSystemHealth(),
      onVoiceAudio: async (payload) => {
        try {
          const buf = Buffer.from(String(payload.audioBase64 || ""), "base64");
          if (!buf.length) return { error: "Empty audio" };
          const text = await whisper?.transcribe?.(buf, {
            mimeType: payload.mimeType || "audio/webm",
          });
          if (text && text.trim()) {
            lastCompanionPrompt = text.trim();
            void run(text.trim());
            return { transcript: text.trim() };
          }
          return { error: "No speech detected" };
        } catch (err) {
          return { error: err?.message || "Transcription failed" };
        }
      },
    },
  });
  const info = companionServer.start();
  if (!companionHealthTimer) {
    companionHealthTimer = setInterval(() => {
      const health = { device: collectSystemHealth() };
      companionServer?.broadcast(health);
      backendClient?.broadcast(health);
    }, 5000);
  }
  console.log(
    `[MidSky Companion] Web UI: ${info.webUrl} | Pairing code: ${info.code}`,
  );
  const bc = getBackendClient();
  void ensureLocalBackendRunning(bc.getStatus().backendUrl).then(() => {
    if (bc.getStatus().signedIn) bc.connect();
  });
}
if (
  !app.requestSingleInstanceLock({ waylandOnly }) ||
  process.argv.includes("--stop")
)
  app.quit();
else
  app.whenReady().then(() => {
    startedAtLogin = login.launchedAtLogin();
    if (!waylandOnly) login.repair();
    void serviceBridge.init().catch((err) => {
      console.warn("Core service initialization error:", err?.message || err);
    });
    try {
      startCompanionServer();
    } catch (err) {
      console.warn("Companion server startup error:", err?.message || err);
    }
    locale = language(app.getPreferredSystemLanguages()[0] || app.getLocale());
    configPath = path.join(app.getPath("userData"), "preferences.json");
    if (driver.gnome) {
      const file = path.join(app.getPath("userData"), "gnome-session");
      driver.portal.token = {
        load: () => {
          try {
            return fs.readFileSync(file, "utf8");
          } catch {
            return null;
          }
        },
        save: (token) => fs.writeFileSync(file, token, { mode: 0o600 }),
        clear: () => fs.rmSync(file, { force: true }),
      };
      // GNOME has its own stop button. Stop listening too, not just sharing.
      driver.portal.ended = (message) => {
        if (busy || voice) stop(message);
      };
    }
    if (fs.existsSync(configPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
        if (saved && typeof saved === "object")
          config = waylandOnly ? { language: saved.language } : askLess(saved);
        setCustomApps(config.customApps);
        getPersistentRunner().inspectInterrupted();
      } catch {
        console.warn("Could not read preferences. Using defaults.");
      }
    }
    packagedWhisper();
    useConnectorFolder(path.join(app.getPath("userData"), "connector"));
    // Voice works with every model here. Keep the choice of anyone who made one.
    if (whisper) config = { localVoice: true, ...config };
    session.defaultSession.setDisplayMediaRequestHandler((req, callback) => {
      if (waylandOnly || req.frame !== bar.webContents.mainFrame)
        return callback(null);
      sharing.answer(callback);
    });
    overlay = windowFor("overlay", {
      focusable: false,
      ...primary().bounds,
    });
    overlay.setIgnoreMouseEvents(true);
    if (process.platform === "win32") {
      overlay.setContentProtection(true);
      const needed = !driver.leftOut(overlay.getNativeWindowHandle());
      overlay.setContentProtection(false);
      unseen = new Unseen({ win: overlay, needed, showing: () => pointing });
    }
    bar = windowFor("bar", compact);
    if (windows) trueFocus(bar, () => driver.active());
    toBar = mail(bar.webContents);
    visibility = new Visibility(bar, driver, driver.leaving && barLeaves);
    if (waylandOnly)
      bar.on("blur", () => {
        previous = undefined;
      });
    bar.on("focus", barFocused);
    if (linux && !waylandOnly)
      bar.on("show", () => {
        position();
        layout.appeared();
      });
    // Dragged to another display, Windows sizes it again.
    if (windows) bar.on("moved", trimBar);
    bar.webContents.on("before-input-event", (_, input) => barTyped(input));
    bar.setBounds(layout.place(primary().workArea, null));
    driver.steady?.().catch(() => { });
    if (mac)
      systemPreferences.subscribeWorkspaceNotification(
        "NSWorkspaceDidActivateApplicationNotification",
        () => lastApp.look(),
      );
    if (process.platform === "win32")
      stopActiveWatch = watchActiveWindow(bar, () => {
        if (!setup?.coach?.isFocused()) noteWindow();
      });
    if (!waylandOnly) {
      // Before the first connection, while the windows load.
      trustSystem();
      onDevice = new OnDevice({
        programs: packagedPrograms("llama"),
        folder: path.join(app.getPath("userData"), "models"),
        changed: (state) => setup?.send("onDevice", state),
      });
      setup = new Setup({
        permissions: permissionState,
        transcribe: (audio, signal) =>
          transcribe(audio, fetch, signal, languageCode(config.language), tr),
        isScroll: (text) =>
          shortcuts.match(text, config.language)?.action === "scroll",
        stopListening: () => {
          ui("reset");
          bar.hide();
        },
        showBar: show,
        guideBar: (card) =>
          ui(
            "practice",
            card && {
              title: card.title,
              text: card.text,
              button: card.done ? card.next : card.skip,
            },
          ),
        focusBar: (last) => {
          if (bar.isDestroyed() || busy || voice || reviewing()) return;
          bar.show();
          bar.focus();
          ui("focus", last ? "last" : undefined);
        },
        remember,
      });
    }
    const toggle = () => {
      if (!bar.isVisible() && setup?.pressed()) return;
      if (bar.isVisible() && bar.isFocused()) {
        stop();
        hideBar();
      } else {
        open();
      }
    };
    hotkey = new Hotkey(globalShortcut, toggle);
    // GNOME and the Wayland-only mode set their shortcut in the desktop.
    if (!driver.gnome && !waylandOnly)
      hotkey.start(config.shortcut).then((value) => {
        shortcut = value;
        refreshSettings();
        presence.refresh();
      });
    presence = new Presence({ state: presenceState, choose, open: show, tr });
    applyPresence();
    if (!waylandOnly) updates.schedule(config.automaticUpdates);
    // macOS activates the app on its first launch. That must not reveal a
    // login start; a later Dock click still opens the bar.
    app.on("activate", (_, visible) => {
      if (setup?.active) return visible ? undefined : setup.returnToWindow();
      if (!startedAtLogin || barReady) open();
    });
    app.on("second-instance", (_, argv, _cwd, data) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else if (argv.includes("--settings") && !waylandOnly)
        choose("settings");
      else if (
        !argv.includes(LOGIN_FLAG) &&
        Boolean(data?.waylandOnly) === waylandOnly
      )
        open();
    });
    const unchanged = watchDisplays(screen, mac);
    function displayChanged(_, display, metrics) {
      if (bar.isDestroyed()) return;
      if (unchanged(display, metrics)) return position();
      if (
        busy ||
        voice ||
        reviewing() ||
        numbers.active ||
        numberedEpoch === epoch ||
        windowOnly.pin
      )
        stop(tr("Display changed. Ask again."));
      if (manyScreens) refreshSettings();
      position();
    }
    screen.on("display-metrics-changed", displayChanged);
    screen.on("display-removed", (event, display) => {
      workScreen.removed(display.id);
      displayChanged(event, display);
    });
    if (manyScreens || waylandOnly) screen.on("display-added", displayChanged);
    // A login launch waits in the tray; the shortcut and tray menu still work.
    bar.webContents.once("did-finish-load", () => {
      refreshSettings();
      if (config.wakeWord && !config.privacyMode && !waylandOnly) {
        ready("whisper", fetch, AbortSignal.timeout(20000)).catch(() => { });
        ui("wake", true);
      }
    });
    bar.once("ready-to-show", () => {
      barReady = true;
      if (config.wakeWord && !config.privacyMode && !waylandOnly) {
        ready("whisper", fetch, AbortSignal.timeout(20000)).catch(() => { });
        ui("wake", true);
      }
      if (startedAtLogin) return;
      if (!waylandOnly && !config.onboarded)
        return setup.open(config.setupStep || "welcome");
      if (process.argv.includes("--settings") && !waylandOnly)
        return choose("settings");
      visibility.showOnReady(show, voice);
    });
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
app.on("will-quit", () => {
  void serviceBridge.shutdown().catch(() => { });
  cleanup();
  globalShortcut.unregisterAll();
});
