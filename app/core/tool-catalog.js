function registerDefaultTools(toolRegistry, deps = {}) {
  const {
    setSystemVolume = async () => ({ ok: false, error: "Not configured" }),
    searchWebSources = async () => [],
    desktopAction = async () => ({ ok: false, error: "Not configured" }),
    mouseEngine = null,
    browserManager = null,
    fileAgent = null,
    codingEngine = null,
    visionEngine = null,
    tts = null,
    memoryService = null,
    documentStudio = null,
    dataAgent = null,
    emailAssistant = null,
    calendarAssistant = null,
    workflowRunner = null,
    meetingAssistant = null,
    blenderService = null,
  } = deps;

  const catalog = [
    // DESKTOP
    {
      id: "desktop.volume",
      name: "System Volume",
      category: "desktop",
      description: "Adjust OS master volume or mute state",
      inputSchema: { action: "string" },
      outputSchema: { ok: "boolean" },
      permissions: ["application_access"],
      risk: "LOW",
      handler: (params) => setSystemVolume(params),
    },
    {
      id: "desktop.action",
      name: "Desktop Control",
      category: "desktop",
      description: "Perform validated mouse, keyboard, or window action",
      inputSchema: { type: "string" },
      outputSchema: { ok: "boolean" },
      permissions: ["mouse_input"],
      risk: "MEDIUM",
      handler: (params) => desktopAction(params),
    },
    {
      id: "desktop.mouse",
      name: "Mouse Interaction",
      category: "desktop",
      description:
        "Precision mouse movement, clicking, dragging, and scrolling with vision targeting and verification",
      inputSchema: { action: "string" },
      outputSchema: { ok: "boolean" },
      permissions: ["mouse_input"],
      risk: "MEDIUM",
      handler: (params, ctx) =>
        mouseEngine
          ? mouseEngine.execute({ ...params, signal: ctx?.signal })
          : desktopAction(params),
    },
    // BROWSER
    {
      id: "browser.navigate",
      name: "Browser Navigate",
      category: "browser",
      description: "Open or navigate to a URL in an isolated browser session",
      inputSchema: { url: "string" },
      permissions: ["browser_access"],
      risk: "LOW",
      handler: async ({ url }) =>
        browserManager
          ? browserManager.open(url)
          : { url, status: "unavailable" },
    },
    // FILES
    {
      id: "files.search",
      name: "File Search",
      category: "files",
      description: "Search files within user-approved folders",
      inputSchema: { query: "string" },
      permissions: ["file_access"],
      risk: "LOW",
      handler: async ({ query }) =>
        fileAgent ? fileAgent.search(query) : { matches: [] },
    },
    {
      id: "files.organize",
      name: "Organize Files",
      category: "files",
      description: "Preview or organize files inside an approved directory",
      inputSchema: { directory: "string" },
      permissions: ["file_access"],
      risk: "MEDIUM",
      handler: async ({ directory }) =>
        fileAgent ? fileAgent.previewOrganize(directory) : { plan: [] },
    },
    // CODING
    {
      id: "coding.inspect",
      name: "Inspect Project",
      category: "coding",
      description: "Inspect repository structure, languages, and dependencies",
      inputSchema: { rootDir: "string" },
      permissions: ["file_access"],
      risk: "LOW",
      handler: async ({ rootDir }) =>
        codingEngine ? codingEngine.inspect(rootDir) : { rootDir },
    },
    // VISION
    {
      id: "vision.understand",
      name: "Understand Screen",
      category: "vision",
      description: "Analyze active screen or OCR text locally",
      inputSchema: { question: "string?" },
      permissions: ["screen_capture"],
      risk: "LOW",
      handler: async (params) =>
        visionEngine ? visionEngine.analyze(params) : { summary: "" },
    },
    // VOICE
    {
      id: "voice.speak",
      name: "Speak Reply",
      category: "voice",
      description: "Speak text through configured TTS engine",
      inputSchema: { text: "string" },
      permissions: ["microphone"],
      risk: "LOW",
      handler: async ({ text }) => (tts ? tts.speak(text) : { spoken: false }),
    },
    // MEMORY
    {
      id: "memory.search",
      name: "Search Memory",
      category: "memory",
      description: "Search user-approved local memories",
      inputSchema: { query: "string" },
      permissions: ["memory_storage"],
      risk: "LOW",
      handler: async ({ query }) =>
        memoryService ? memoryService.search(query) : [],
    },
    {
      id: "memory.store",
      name: "Store Memory",
      category: "memory",
      description: "Store user-approved preference or context locally",
      inputSchema: { content: "string", category: "string?" },
      permissions: ["memory_storage"],
      risk: "MEDIUM",
      handler: async (params) =>
        memoryService ? memoryService.save(params) : { saved: false },
    },
    // RESEARCH
    {
      id: "research.web",
      name: "Web Search",
      category: "research",
      description: "Search live web sources with citations",
      inputSchema: { query: "string" },
      permissions: ["network_access"],
      risk: "LOW",
      handler: ({ query }) => searchWebSources(query),
    },
    // DOCUMENTS
    {
      id: "documents.create",
      name: "Create Document",
      category: "documents",
      description: "Create or draft a document in Document Studio",
      inputSchema: { title: "string", type: "string?" },
      permissions: ["file_access"],
      risk: "MEDIUM",
      handler: async (params) =>
        documentStudio ? documentStudio.create(params) : { created: false },
    },
    // DATA
    {
      id: "data.analyze",
      name: "Analyze Dataset",
      category: "data",
      description: "Inspect and summarize CSV, JSON, or SQLite datasets",
      inputSchema: { filePath: "string" },
      permissions: ["file_access"],
      risk: "LOW",
      handler: async ({ filePath }) =>
        dataAgent ? dataAgent.analyze(filePath) : { rows: 0 },
    },
    // INTEGRATIONS
    {
      id: "integrations.email.summary",
      name: "Summarize Emails",
      category: "integrations",
      description: "List and summarize recent authorized emails",
      inputSchema: { limit: "number?" },
      permissions: ["external_integrations"],
      risk: "LOW",
      handler: async () =>
        emailAssistant ? emailAssistant.summarizeInbox() : { items: [] },
    },
    {
      id: "integrations.calendar.upcoming",
      name: "Upcoming Calendar Events",
      category: "integrations",
      description: "Summarize upcoming authorized calendar events",
      inputSchema: {},
      permissions: ["external_integrations"],
      risk: "LOW",
      handler: async () =>
        calendarAssistant ? calendarAssistant.summarizeUpcoming() : "",
    },
    {
      id: "integrations.meeting.summary",
      name: "Meeting Summary",
      category: "integrations",
      description: "Summarize consented meeting notes and action items",
      inputSchema: {},
      permissions: ["microphone"],
      risk: "LOW",
      handler: async () =>
        meetingAssistant ? meetingAssistant.summarize() : { segmentCount: 0 },
    },
    // WORKFLOWS
    {
      id: "workflows.run",
      name: "Run Workflow",
      category: "workflows",
      description: "Execute a saved workflow with approval checkpoints",
      inputSchema: { name: "string" },
      permissions: ["workflow_execution"],
      risk: "MEDIUM",
      handler: async (params) =>
        workflowRunner ? workflowRunner(params) : { executed: false },
    },
    // BLENDER (integrated into existing workflows/application tools)
    {
      id: "blender.inspect",
      name: "Inspect Blender Scene",
      category: "workflows",
      description:
        "Detect Blender and inspect objects, materials, cameras, and timeline",
      inputSchema: { blendFile: "string?" },
      permissions: ["application_access"],
      risk: "LOW",
      handler: async (params, ctx) =>
        blenderService
          ? blenderService.inspectScene(params, { signal: ctx?.signal })
          : { installed: false },
    },
    {
      id: "blender.scene",
      name: "Create or Edit Blender Scene",
      category: "workflows",
      description:
        "Execute validated bpy scene modelling, rigging, animation, or rendering",
      inputSchema: {},
      permissions: ["file_access"],
      risk: "MEDIUM",
      handler: async (params, ctx) =>
        blenderService
          ? blenderService.createScene(params, { signal: ctx?.signal })
          : { ok: false },
    },
    {
      id: "blender.export",
      name: "Export Blender 3D Asset",
      category: "workflows",
      description: "Export Blender project to OBJ, GLB, FBX, or STL",
      inputSchema: { outputPath: "string", format: "string?" },
      permissions: ["file_access"],
      risk: "HIGH",
      handler: async (params, ctx) =>
        blenderService
          ? blenderService.exportAsset(params, { signal: ctx?.signal })
          : { ok: false },
    },
  ];

  // Preserve legacy aliases used in earlier code paths
  const aliases = [
    {
      id: "system.volume",
      name: "System Volume",
      category: "desktop",
      description: "Adjust OS master volume",
      inputSchema: { action: "string" },
      permissions: ["application_access"],
      risk: "LOW",
      handler: (cmd) => setSystemVolume(cmd),
    },
  ];

  for (const spec of [...catalog, ...aliases]) {
    if (!toolRegistry.get(spec.id)) {
      toolRegistry.register(spec);
    }
  }
  return toolRegistry.discover();
}

module.exports = { registerDefaultTools };
