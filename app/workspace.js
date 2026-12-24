const SECTIONS = [
  ["home", "Home"],
  ["chat", "AI Chat"],
  ["agent", "Agent Mode"],
  ["multi-agent", "Multi-Agent Center"],
  ["tasks", "Task Manager"],
  ["browser", "Browser"],
  ["coding", "Coding"],
  ["files", "Files"],
  ["studio", "Document Studio"],
  ["research", "Research"],
  ["workflows", "Workflows"],
  ["memory", "Memory"],
  ["kb", "Knowledge Base"],
  ["brain", "Project Brain & Graph"],
  ["analytics", "Analytics & Replay"],
  ["apps", "Applications"],
  ["integrations", "Integrations"],
  ["activity", "Activity History"],
  ["security", "Security Center"],
  ["settings", "Settings"],
];

let currentSection = "home";
let loadingSnapshot = false;
let lastError = "";
let notifOpen = false;
let stateData = {
  provider: "none",
  model: "default",
  activeTask: "Idle",
  busy: false,
  voice: false,
  privacyMode: false,
  permissionsOk: true,
  settings: {},
  agents: [],
  board: null,
  tasks: [],
  conversations: [],
  browser: { tabs: [] },
  coding: { rootDir: "", project: null },
  files: { folders: [], recentFiles: [] },
  studio: { doc: null, templates: [] },
  research: { lastReport: null },
  workflows: { saved: [], templates: [] },
  memory: [],
  kb: { collections: [], documents: [] },
  apps: { customApps: {} },
  integrations: [],
  security: { permissions: [], approvalHistory: [], auditLogs: [] },
  notifications: [],
  timeline: [],
  intelligence: {
    projects: [],
    graph: { summary: { nodeCount: 0, edgeCount: 0 }, nodes: [], edges: [] },
    replays: [],
    analytics: {
      totalTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      cancelledTasks: 0,
      completionRate: 0,
      avgDurationMs: 0,
      verificationFailures: 0,
      approvalRequests: 0,
      toolUsage: {},
    },
    proactive: [],
  },
};

const navList = document.getElementById("nav-list");
const view = document.getElementById("view");
const statusStrip = document.getElementById("status-strip");
const liveExec = document.getElementById("live-exec");
const notifBtn = document.getElementById("notif-btn");
const notifPanel = document.getElementById("notif-panel");
const searchPanel = document.getElementById("search-panel");
const proactiveBanner = document.getElementById("proactive-banner");

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) node[k] = v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat().filter(Boolean)) {
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function renderBanner(kind, message) {
  return el("div", { class: `state-banner ${kind}`, role: "status" }, message);
}

async function runAction(action, payload = {}) {
  try {
    lastError = "";
    const res = await window.workspaceApi.performAction(action, payload);
    await refreshSnapshot();
    return res;
  } catch (err) {
    lastError = err?.message || String(err);
    renderView();
    return null;
  }
}

async function refreshSnapshot() {
  if (!window.workspaceApi.getSnapshot) return;
  loadingSnapshot = true;
  try {
    const snap = await window.workspaceApi.getSnapshot();
    if (snap && typeof snap === "object") {
      stateData = { ...stateData, ...snap };
    }
    lastError = "";
  } catch (err) {
    lastError = err?.message || String(err);
  } finally {
    loadingSnapshot = false;
    renderStatus();
    renderNotifications();
    renderProactiveBanner();
    renderView();
  }
}

let dismissedSuggestions = new Set();
function renderProactiveBanner() {
  if (!proactiveBanner) return;
  const items = (stateData.intelligence?.proactive || []).filter(
    (s) => !dismissedSuggestions.has(`${s.type}:${s.title}`),
  );
  if (!items.length) {
    proactiveBanner.hidden = true;
    return;
  }
  proactiveBanner.hidden = false;
  proactiveBanner.replaceChildren(
    el("strong", null, `Proactive Suggestions (${items.length})`),
    el(
      "ul",
      { class: "list" },
      items.map((s) =>
        el(
          "li",
          null,
          el("span", null, `[${s.type}] ${s.title}`),
          el(
            "div",
            { class: "status-strip" },
            el(
              "button",
              {
                class: "btn primary",
                onclick: () =>
                  runAction("intelligence.runSuggestion", {
                    ...s,
                    approved: true,
                  }),
              },
              "Approve & Run",
            ),
            el(
              "button",
              {
                class: "btn",
                onclick: () => {
                  dismissedSuggestions.add(`${s.type}:${s.title}`);
                  renderProactiveBanner();
                },
              },
              "Dismiss",
            ),
          ),
        ),
      ),
    ),
  );
}

function renderNav() {
  navList.replaceChildren(
    ...SECTIONS.map(([id, label]) =>
      el(
        "button",
        {
          type: "button",
          class: "nav-item",
          "aria-current": currentSection === id ? "page" : "false",
          onclick: () => navigate(id),
        },
        label,
      ),
    ),
  );
}

function navigate(id) {
  currentSection = id;
  searchPanel.hidden = true;
  renderNav();
  renderView();
}

function renderStatus() {
  statusStrip.replaceChildren(
    el("span", { class: "pill" }, `Provider: ${stateData.provider}`),
    el("span", { class: "pill" }, `Model: ${stateData.model}`),
    el("span", { class: "pill" }, `Task: ${stateData.activeTask}`),
    el("span", { class: "pill" }, `Agents: ${stateData.agents.length}`),
    el(
      "span",
      { class: `pill ${stateData.permissionsOk ? "ok" : "warn"}` },
      stateData.privacyMode
        ? "Privacy Mode: ON"
        : stateData.permissionsOk
          ? "Permissions: Active"
          : "Permissions: Restricted",
    ),
  );

  if (stateData.busy || stateData.board?.state === "running") {
    liveExec.hidden = false;
    liveExec.replaceChildren(
      el(
        "div",
        null,
        el("strong", null, "Live Execution: "),
        stateData.board?.currentActivity || stateData.activeTask,
      ),
      el(
        "button",
        {
          type: "button",
          class: "btn danger",
          onclick: () => window.workspaceApi.stop(),
        },
        "Stop Immediately",
      ),
    );
  } else {
    liveExec.hidden = true;
  }
}

function renderNotifications() {
  const count = stateData.notifications.length;
  notifBtn.textContent = `Notifications (${count})`;
  notifBtn.setAttribute("aria-expanded", notifOpen ? "true" : "false");
  notifPanel.hidden = !notifOpen;
  if (!notifOpen) return;
  notifPanel.replaceChildren(
    el(
      "div",
      { class: "cc-row" },
      el("strong", { class: "grow" }, "Notification Center"),
      el(
        "button",
        {
          type: "button",
          class: "btn",
          onclick: () => {
            notifOpen = false;
            renderNotifications();
          },
        },
        "Close",
      ),
    ),
    count
      ? el(
          "ul",
          { class: "list" },
          stateData.notifications.map((n) =>
            el(
              "li",
              null,
              el(
                "span",
                null,
                `${n.type} · ${n.payload?.action || n.payload?.toolId || "Event"}`,
              ),
              el(
                "span",
                { class: "muted" },
                new Date(n.timestamp).toLocaleTimeString(),
              ),
            ),
          ),
        )
      : renderBanner("empty", "No recent notifications."),
  );
}

function renderHome() {
  const openTasks = stateData.tasks.filter((t) => t.status !== "done");
  const connected = stateData.integrations.filter((i) => i.connected);
  return [
    el(
      "div",
      { class: "grid-3" },
      el(
        "div",
        { class: "card" },
        el("h2", null, "Active & Pending Tasks"),
        el("div", { class: "kpi" }, String(openTasks.length)),
        el("span", { class: "muted" }, `Current: ${stateData.activeTask}`),
      ),
      el(
        "div",
        { class: "card" },
        el("h2", null, "Registered Agents"),
        el("div", { class: "kpi" }, String(stateData.agents.length)),
        el(
          "span",
          { class: "muted" },
          `Active: ${stateData.agents.filter((a) => a.active).length}`,
        ),
      ),
      el(
        "div",
        { class: "card" },
        el("h2", null, "Connected Integrations"),
        el("div", { class: "kpi" }, String(connected.length)),
        el("span", { class: "muted" }, `Provider: ${stateData.provider}`),
      ),
    ),
    el(
      "div",
      { class: "card" },
      el("h2", null, "Quick Actions"),
      el(
        "div",
        { class: "status-strip" },
        el(
          "button",
          {
            class: "btn primary",
            onclick: () => runAction("window.open", { target: "agentBoard" }),
          },
          "Open Agent Board",
        ),
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("window.open", { target: "coding" }),
          },
          "Open Coding Window",
        ),
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("window.open", { target: "memory" }),
          },
          "Open Memory Window",
        ),
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("window.open", { target: "studio" }),
          },
          "Open Studio Window",
        ),
        el(
          "button",
          { class: "btn", onclick: () => navigate("security") },
          "Review Permissions",
        ),
      ),
    ),
    el(
      "div",
      { class: "grid-2" },
      el(
        "div",
        { class: "card" },
        el("h2", null, "Recent Tasks"),
        stateData.tasks.length
          ? el(
              "ul",
              { class: "list" },
              stateData.tasks
                .slice(0, 6)
                .map((t) =>
                  el(
                    "li",
                    null,
                    `${t.name}`,
                    el("span", { class: "pill" }, t.status),
                  ),
                ),
            )
          : renderBanner("empty", "No recent tasks yet."),
      ),
      el(
        "div",
        { class: "card" },
        el("h2", null, "Recent Conversations"),
        stateData.conversations.length
          ? el(
              "ul",
              { class: "list" },
              stateData.conversations
                .slice(-6)
                .reverse()
                .map((c) => el("li", null, `${c.action} → ${c.result}`)),
            )
          : renderBanner("empty", "No recent conversations yet."),
      ),
    ),
  ];
}

function renderChat() {
  const input = el("input", {
    class: "input grow",
    placeholder: "Message MidSky…",
  });
  const form = el(
    "form",
    {
      class: "cc-row",
      onsubmit: async (e) => {
        e.preventDefault();
        if (!input.value.trim()) return;
        const msg = input.value.trim();
        input.value = "";
        await runAction("command.run", { text: msg });
      },
    },
    input,
    el("button", { class: "btn primary", type: "submit" }, "Send"),
  );
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, `AI Chat (${stateData.provider} · ${stateData.model})`),
      form,
    ),
    el(
      "div",
      { class: "card" },
      el("h2", null, "Conversation History"),
      stateData.conversations.length
        ? el(
            "ul",
            { class: "list" },
            stateData.conversations
              .slice()
              .reverse()
              .map((c) =>
                el(
                  "li",
                  null,
                  el("span", null, c.action),
                  el("span", { class: "muted" }, c.result),
                ),
              ),
          )
        : renderBanner(
            "empty",
            "Start a conversation above or via the floating command bar.",
          ),
    ),
  ];
}

function renderAgentMode() {
  const objInput = el("input", {
    class: "input grow",
    placeholder:
      "Describe high-level objective (e.g., Organize my Downloads folder)…",
  });
  const form = el(
    "form",
    {
      class: "cc-row",
      onsubmit: async (e) => {
        e.preventDefault();
        if (!objInput.value.trim()) return;
        const obj = objInput.value.trim();
        objInput.value = "";
        window.workspaceApi.runCommand({ mode: "agent", text: obj });
      },
    },
    objInput,
    el("button", { class: "btn primary", type: "submit" }, "Plan & Run"),
  );
  const b = stateData.board;
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, "Agent Mode Orchestration"),
      form,
      el(
        "div",
        { class: "status-strip" },
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("agent.control", { control: "pause" }),
          },
          "Pause",
        ),
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("agent.control", { control: "resume" }),
          },
          "Resume",
        ),
        el(
          "button",
          {
            class: "btn danger",
            onclick: () => runAction("agent.control", { control: "stop" }),
          },
          "Stop",
        ),
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("window.open", { target: "agentBoard" }),
          },
          "Open Agent Board",
        ),
      ),
    ),
    el(
      "div",
      { class: "card" },
      el("h2", null, "Execution Plan & Verification"),
      b?.tasks?.length
        ? el(
            "ul",
            { class: "list" },
            b.tasks.map((t) =>
              el(
                "li",
                null,
                `${t.description || t.id}`,
                el("span", { class: "pill" }, t.status),
              ),
            ),
          )
        : renderBanner(
            "empty",
            b?.objective
              ? `Objective: ${b.objective} (${b.state})`
              : "No active agent plan.",
          ),
    ),
  ];
}

function renderMultiAgent() {
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, "Multi-Agent Center"),
      stateData.agents.length
        ? el(
            "ul",
            { class: "list" },
            stateData.agents.map((a) =>
              el(
                "li",
                null,
                el(
                  "div",
                  null,
                  el("strong", null, a.name || a.id),
                  el(
                    "div",
                    { class: "muted" },
                    `${a.role} · Tools: ${a.allowedTools.join(", ") || "scoped"}`,
                  ),
                ),
                el(
                  "span",
                  { class: `pill ${a.active ? "ok" : ""}` },
                  a.active ? "Active" : "Standby",
                ),
              ),
            ),
          )
        : renderBanner("empty", "No specialized agents registered."),
    ),
  ];
}

function renderTasks() {
  const titleInput = el("input", {
    class: "input grow",
    placeholder: "New task title…",
  });
  const prioritySel = el(
    "select",
    { class: "input", "aria-label": "Priority" },
    el("option", { value: "high" }, "High"),
    el("option", { value: "medium", selected: true }, "Medium"),
    el("option", { value: "low" }, "Low"),
  );
  const form = el(
    "form",
    {
      class: "cc-row",
      onsubmit: async (e) => {
        e.preventDefault();
        if (!titleInput.value.trim()) return;
        const title = titleInput.value.trim();
        titleInput.value = "";
        await runAction("task.create", { title, priority: prioritySel.value });
      },
    },
    titleInput,
    prioritySel,
    el("button", { class: "btn primary", type: "submit" }, "Add Task"),
  );
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, "Create Persistent Task"),
      form,
    ),
    el(
      "div",
      { class: "card" },
      el("h2", null, "Task Manager"),
      stateData.tasks.length
        ? el(
            "ul",
            { class: "list" },
            stateData.tasks.map((t) =>
              el(
                "li",
                null,
                el(
                  "span",
                  null,
                  `${t.name} · ${t.status} · ${t.progress || 0}% · Agent: ${t.agent || "Supervisor"}`,
                ),
                t.status !== "done" && t.id
                  ? el(
                      "button",
                      {
                        class: "btn",
                        onclick: () => runAction("task.complete", { id: t.id }),
                      },
                      "Complete",
                    )
                  : el("span", { class: "pill ok" }, "Done"),
              ),
            ),
          )
        : renderBanner("empty", "No active or completed tasks yet."),
    ),
  ];
}

function renderMemory() {
  const contentInput = el("input", {
    class: "input grow",
    placeholder:
      "Save an approved memory (preferences, workflow, project note)…",
  });
  const catSel = el(
    "select",
    { class: "input", "aria-label": "Memory category" },
    el("option", { value: "user_preferences" }, "User Preferences"),
    el("option", { value: "project_information" }, "Project Information"),
    el("option", { value: "approved_instructions" }, "Approved Instructions"),
  );
  const form = el(
    "form",
    {
      class: "cc-row",
      onsubmit: async (e) => {
        e.preventDefault();
        if (!contentInput.value.trim()) return;
        const content = contentInput.value.trim();
        contentInput.value = "";
        await runAction("memory.save", { content, category: catSel.value });
      },
    },
    contentInput,
    catSel,
    el("button", { class: "btn primary", type: "submit" }, "Save Memory"),
    el(
      "button",
      {
        class: "btn",
        type: "button",
        onclick: () => runAction("window.open", { target: "memory" }),
      },
      "Full Manager",
    ),
  );
  return [
    el("div", { class: "card" }, el("h2", null, "Memory Center"), form),
    el(
      "div",
      { class: "card" },
      el("h2", null, `Stored Memories (${stateData.memory.length})`),
      stateData.memory.length
        ? el(
            "ul",
            { class: "list" },
            stateData.memory.slice(0, 25).map((m) =>
              el(
                "li",
                null,
                el("span", null, `[${m.category}] ${m.content}`),
                el(
                  "button",
                  {
                    class: "btn danger",
                    onclick: () => runAction("memory.remove", { id: m.id }),
                  },
                  "Delete",
                ),
              ),
            ),
          )
        : renderBanner("empty", "No memories stored yet."),
    ),
  ];
}

function renderIntegrations() {
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, "Connected & Available Integrations"),
      stateData.integrations.length
        ? el(
            "ul",
            { class: "list" },
            stateData.integrations.map((i) =>
              el(
                "li",
                null,
                el(
                  "div",
                  null,
                  el("strong", null, i.name),
                  el(
                    "div",
                    { class: "muted" },
                    `${i.authMethod} · Scopes: ${(i.requiredPermissions || []).join(", ")}`,
                  ),
                ),
                i.connected
                  ? el(
                      "button",
                      {
                        class: "btn danger",
                        onclick: () =>
                          runAction("integrations.disconnect", { id: i.id }),
                      },
                      "Disconnect",
                    )
                  : el(
                      "button",
                      {
                        class: "btn primary",
                        onclick: () =>
                          runAction("integrations.connect", { id: i.id }),
                      },
                      "Connect",
                    ),
              ),
            ),
          )
        : renderBanner("empty", "No integrations available."),
    ),
  ];
}

function renderSecurity() {
  const perms = stateData.security?.permissions || [];
  const activeProfile =
    stateData.security?.permissionProfile?.profile || "standard";
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, `Execution Permission Profile (${activeProfile})`),
      el(
        "div",
        { class: "status-strip" },
        ["standard", "smart", "turbo"].map((p) =>
          el(
            "button",
            {
              class: `btn ${activeProfile === p ? "primary" : ""}`,
              onclick: () => runAction("security.setProfile", { profile: p }),
            },
            p === "standard"
              ? "Standard"
              : p === "smart"
                ? "Smart Permission"
                : "Turbo",
          ),
        ),
      ),
    ),
    el(
      "div",
      { class: "card" },
      el("h2", null, "Security & Permission Center"),
      el(
        "div",
        { class: "status-strip" },
        el(
          "button",
          {
            class: "btn primary",
            onclick: () =>
              runAction("settings.set", {
                name: "privacyMode",
                value: !stateData.privacyMode,
              }),
          },
          stateData.privacyMode
            ? "Disable Privacy Mode"
            : "Enable Privacy Mode",
        ),
        el(
          "button",
          {
            class: "btn danger",
            onclick: () => runAction("security.revokeExternal"),
          },
          "Revoke All External Access",
        ),
      ),
    ),
    el(
      "div",
      { class: "card" },
      el("h2", null, "Permission Categories"),
      perms.length
        ? el(
            "ul",
            { class: "list" },
            perms.map((p) =>
              el(
                "li",
                null,
                el(
                  "div",
                  null,
                  el("strong", null, p.label),
                  el(
                    "div",
                    { class: "muted" },
                    `${p.whatItAllows} (${p.scope})`,
                  ),
                ),
                el(
                  "button",
                  {
                    class: `btn ${p.enabled ? "" : "primary"}`,
                    onclick: () =>
                      runAction("security.togglePerm", {
                        id: p.id,
                        enabled: !p.enabled,
                      }),
                  },
                  p.enabled ? "Revoke" : "Allow",
                ),
              ),
            ),
          )
        : renderBanner("empty", "No permission entries loaded."),
    ),
  ];
}

function renderActivity() {
  const search = el("input", {
    class: "input grow",
    placeholder: "Filter activity timeline…",
  });
  const list = el("ul", { class: "list" });
  const refreshList = async () => {
    const events = await window.workspaceApi.queryTimeline({
      search: search.value,
    });
    list.replaceChildren(
      ...(events.length
        ? events.map((e) =>
            el(
              "li",
              null,
              `[${new Date(e.timestamp).toLocaleTimeString()}] ${e.type} · ${e.component}: ${e.action} → ${e.result}`,
            ),
          )
        : [renderBanner("empty", "No matching activity events.")]),
    );
  };
  search.oninput = refreshList;
  void refreshList();
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, "Activity Timeline"),
      el(
        "div",
        { class: "cc-row" },
        search,
        el(
          "button",
          {
            class: "btn",
            onclick: () => window.workspaceApi.exportTimeline("md"),
          },
          "Export MD",
        ),
        el(
          "button",
          {
            class: "btn danger",
            onclick: async () => {
              await window.workspaceApi.clearTimeline();
              await refreshList();
            },
          },
          "Clear",
        ),
      ),
    ),
    el("div", { class: "card" }, list),
  ];
}

function renderSettings() {
  const s = stateData.settings || {};
  const toggle = (label, key, current) =>
    el(
      "li",
      null,
      el("span", null, label),
      el(
        "button",
        {
          class: `btn ${current ? "primary" : ""}`,
          onclick: () =>
            runAction("settings.set", { name: key, value: !current }),
        },
        current ? "On" : "Off",
      ),
    );
  return [
    el(
      "div",
      { class: "card" },
      el("h2", null, "Workspace & Assistant Settings"),
      el(
        "ul",
        { class: "list" },
        el(
          "li",
          null,
          "Active AI Provider",
          el(
            "span",
            { class: "pill" },
            `${stateData.provider} (${stateData.model})`,
          ),
        ),
        toggle(
          "Speak replies (Piper / OS TTS)",
          "speakReplies",
          Boolean(s.speakReplies),
        ),
        toggle(
          "Hey MidSky wake-word detection",
          "wakeWord",
          Boolean(s.wakeWord),
        ),
        toggle(
          "Privacy Mode (pause mic & screen)",
          "privacyMode",
          Boolean(stateData.privacyMode),
        ),
        toggle(
          "On-Screen Cursor Companion",
          "cursorCompanion",
          Boolean(s.cursorCompanion),
        ),
      ),
      el(
        "div",
        { class: "status-strip" },
        el(
          "button",
          {
            class: "btn",
            onclick: () => runAction("window.open", { target: "bar" }),
          },
          "Open Full Bar Settings",
        ),
      ),
    ),
  ];
}

function renderView() {
  const nodes = [];
  if (loadingSnapshot)
    nodes.push(renderBanner("loading", "Refreshing workspace state…"));
  if (lastError) nodes.push(renderBanner("error", `Error: ${lastError}`));

  switch (currentSection) {
    case "home":
      nodes.push(...renderHome());
      break;
    case "chat":
      nodes.push(...renderChat());
      break;
    case "agent":
      nodes.push(...renderAgentMode());
      break;
    case "multi-agent":
      nodes.push(...renderMultiAgent());
      break;
    case "tasks":
      nodes.push(...renderTasks());
      break;
    case "browser": {
      const urlIn = el("input", {
        class: "input grow",
        placeholder: "Open URL in isolated browser session (https://…)…",
      });
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "Browser Intelligence"),
          el(
            "form",
            {
              class: "cc-row",
              onsubmit: (e) => {
                e.preventDefault();
                if (!urlIn.value.trim()) return;
                runAction("command.run", {
                  text: `open ${urlIn.value.trim()}`,
                });
                urlIn.value = "";
              },
            },
            urlIn,
            el("button", { class: "btn primary", type: "submit" }, "Open"),
          ),
          stateData.browser.tabs.length
            ? el(
                "ul",
                { class: "list" },
                stateData.browser.tabs.map((t) =>
                  el("li", null, `${t.title || t.url || t.id}`),
                ),
              )
            : renderBanner("empty", "No active browser research sessions."),
        ),
      );
      break;
    }
    case "coding":
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "Coding Workspace"),
          el(
            "p",
            { class: "muted" },
            `Project Root: ${stateData.coding.rootDir || "Not selected"}`,
          ),
          el(
            "button",
            {
              class: "btn primary",
              onclick: () => runAction("window.open", { target: "coding" }),
            },
            "Launch Coding Workspace Window",
          ),
        ),
      );
      break;
    case "files": {
      const fq = el("input", {
        class: "input grow",
        placeholder: "Search approved folders…",
      });
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "File Manager & Approved Folders"),
          el(
            "form",
            {
              class: "cc-row",
              onsubmit: (e) => {
                e.preventDefault();
                if (!fq.value.trim()) return;
                runAction("command.run", {
                  text: `find file ${fq.value.trim()}`,
                });
              },
            },
            fq,
            el(
              "button",
              { class: "btn primary", type: "submit" },
              "Search Files",
            ),
          ),
          stateData.files.folders.length
            ? el(
                "ul",
                { class: "list" },
                stateData.files.folders.map((f) => el("li", null, f)),
              )
            : renderBanner("empty", "No indexed folders configured yet."),
        ),
      );
      break;
    }
    case "studio":
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "AI Document Studio"),
          el(
            "p",
            { class: "muted" },
            `Available templates: ${stateData.studio.templates.join(", ") || "standard"}`,
          ),
          el(
            "button",
            {
              class: "btn primary",
              onclick: () => runAction("window.open", { target: "studio" }),
            },
            "Open Document Studio Window",
          ),
        ),
        stateData.blender?.lastPreview
          ? el(
              "div",
              { class: "card" },
              el("h2", null, "Latest 3D Viewport Preview"),
              el(
                "p",
                { class: "muted" },
                `Rendered: ${stateData.blender.lastPreview.path}`,
              ),
            )
          : null,
      );
      break;
    case "research": {
      const rq = el("input", {
        class: "input grow",
        placeholder: "Enter deep research topic…",
      });
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "Deep Research Center"),
          el(
            "form",
            {
              class: "cc-row",
              onsubmit: (e) => {
                e.preventDefault();
                if (!rq.value.trim()) return;
                runAction("command.run", {
                  text: `research ${rq.value.trim()}`,
                });
                rq.value = "";
              },
            },
            rq,
            el(
              "button",
              { class: "btn primary", type: "submit" },
              "Start Research",
            ),
          ),
          stateData.research.lastReport
            ? el(
                "div",
                { class: "state-banner" },
                stateData.research.lastReport.summary || "Report ready.",
              )
            : renderBanner(
                "empty",
                "No research reports generated in this session.",
              ),
        ),
      );
      break;
    }
    case "workflows":
      nodes.push(
        el(
          "div",
          { class: "card" },
          el(
            "h2",
            null,
            `Workflows (${stateData.workflows.saved.length} saved · ${stateData.workflows.templates.length} templates)`,
          ),
          stateData.workflows.templates.length
            ? el(
                "ul",
                { class: "list" },
                stateData.workflows.templates.map((t) =>
                  el(
                    "li",
                    null,
                    el("span", null, `${t.name} — ${t.description || ""}`),
                    el(
                      "button",
                      {
                        class: "btn",
                        onclick: () =>
                          runAction("command.run", {
                            text: t.prompt || t.name,
                          }),
                      },
                      "Run",
                    ),
                  ),
                ),
              )
            : renderBanner("empty", "No workflow templates found."),
        ),
      );
      break;
    case "kb":
      nodes.push(
        el(
          "div",
          { class: "card" },
          el(
            "h2",
            null,
            `Knowledge Base (${stateData.kb.documents.length} documents)`,
          ),
          stateData.kb.collections.length
            ? el(
                "ul",
                { class: "list" },
                stateData.kb.collections.map((c) => el("li", null, c)),
              )
            : renderBanner(
                "empty",
                "No Knowledge Base collections indexed yet.",
              ),
        ),
      );
      break;
    case "brain": {
      const intel = stateData.intelligence || {};
      const projects = intel.projects || [];
      const graph = intel.graph || {
        summary: { nodeCount: 0, edgeCount: 0 },
        nodes: [],
        edges: [],
      };
      const projInput = el("input", {
        class: "input grow",
        placeholder: "Project folder path to index into Project Brain…",
      });
      const neighborBox = el("ul", { class: "list" });
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "Project Brain"),
          el(
            "form",
            {
              class: "cc-row",
              onsubmit: async (e) => {
                e.preventDefault();
                if (!projInput.value.trim()) return;
                const dir = projInput.value.trim();
                projInput.value = "";
                await runAction("intelligence.indexProject", { rootDir: dir });
              },
            },
            projInput,
            el(
              "button",
              { class: "btn primary", type: "submit" },
              "Index Project",
            ),
          ),
          projects.length
            ? el(
                "ul",
                { class: "list" },
                projects.map((p) =>
                  el(
                    "li",
                    null,
                    el(
                      "div",
                      null,
                      el("strong", null, p.name),
                      el(
                        "div",
                        { class: "muted" },
                        `Tech: ${(p.technologies || []).join(", ") || "n/a"} · Branch: ${p.gitBranch || "n/a"} · Tests: ${p.testStatus?.status || (p.testStatus?.passed === false ? "failing" : "unknown")}`,
                      ),
                    ),
                    el(
                      "span",
                      { class: "pill" },
                      `${(p.importantFiles || []).length} files`,
                    ),
                  ),
                ),
              )
            : renderBanner(
                "empty",
                "No projects indexed in Project Brain yet.",
              ),
        ),
        el(
          "div",
          { class: "card" },
          el(
            "h2",
            null,
            `Knowledge Graph (${graph.summary?.nodeCount || 0} nodes · ${graph.summary?.edgeCount || 0} edges)`,
          ),
          graph.nodes.length
            ? el(
                "ul",
                { class: "list" },
                graph.nodes.map((n) =>
                  el(
                    "li",
                    null,
                    el("span", null, `[${n.type}] ${n.label}`),
                    el(
                      "button",
                      {
                        class: "btn",
                        onclick: async () => {
                          const res = await runAction(
                            "intelligence.neighbors",
                            {
                              nodeId: n.id,
                            },
                          );
                          const nbrs = res?.neighbors || [];
                          neighborBox.replaceChildren(
                            ...(nbrs.length
                              ? nbrs.map((nb) =>
                                  el(
                                    "li",
                                    null,
                                    `${nb.direction} (${nb.relation}) → [${nb.node.type}] ${nb.node.label}`,
                                  ),
                                )
                              : [renderBanner("empty", "No connected nodes.")]),
                          );
                        },
                      },
                      "Inspect Links",
                    ),
                  ),
                ),
              )
            : renderBanner("empty", "Knowledge Graph has no nodes yet."),
          neighborBox,
        ),
      );
      break;
    }
    case "analytics": {
      const a = stateData.intelligence?.analytics || {};
      const replays = stateData.intelligence?.replays || [];
      const replayDetail = el(
        "div",
        { class: "state-banner" },
        "Select a task replay to inspect steps, tools, and verification.",
      );
      nodes.push(
        el(
          "div",
          { class: "grid-3" },
          el(
            "div",
            { class: "card" },
            el("h2", null, "Completion Rate"),
            el("div", { class: "kpi" }, `${a.completionRate || 0}%`),
            el(
              "span",
              { class: "muted" },
              `${a.completedTasks || 0}/${a.totalTasks || 0} tasks`,
            ),
          ),
          el(
            "div",
            { class: "card" },
            el("h2", null, "Avg Duration"),
            el("div", { class: "kpi" }, `${a.avgDurationMs || 0} ms`),
            el(
              "span",
              { class: "muted" },
              `Verification failures: ${a.verificationFailures || 0}`,
            ),
          ),
          el(
            "div",
            { class: "card" },
            el("h2", null, "Approval Requests"),
            el("div", { class: "kpi" }, `${a.approvalRequests || 0}`),
            el(
              "span",
              { class: "muted" },
              `Tools tracked: ${Object.keys(a.toolUsage || {}).length}`,
            ),
          ),
        ),
        el(
          "div",
          { class: "card" },
          el("h2", null, `Visual Task Replay (${replays.length})`),
          replays.length
            ? el(
                "ul",
                { class: "list" },
                replays.map((r) =>
                  el(
                    "li",
                    null,
                    el(
                      "span",
                      null,
                      `${r.objective || r.taskId} · ${r.outcome} (${r.durationMs} ms)`,
                    ),
                    el(
                      "button",
                      {
                        class: "btn",
                        onclick: () => {
                          replayDetail.textContent = `Objective: ${r.objective} | Agents: ${(r.assignedAgents || []).join(", ") || "none"} | Tools: ${(r.toolsUsed || []).join(", ") || "none"} | Verified: ${r.verification?.passed ? "Yes" : "No"}`;
                        },
                      },
                      "Inspect Replay",
                    ),
                  ),
                ),
              )
            : renderBanner("empty", "No task replays recorded yet."),
          replayDetail,
        ),
      );
      break;
    }
    case "apps": {
      const custom = Object.entries(stateData.apps.customApps || {});
      nodes.push(
        el(
          "div",
          { class: "card" },
          el("h2", null, "Application Intelligence & Custom Aliases"),
          custom.length
            ? el(
                "ul",
                { class: "list" },
                custom.map(([alias, target]) =>
                  el("li", null, `${alias} → ${target}`),
                ),
              )
            : renderBanner(
                "empty",
                "Built-in desktop app adapters active. Add custom aliases in Settings.",
              ),
        ),
      );
      break;
    }
    case "memory":
      nodes.push(...renderMemory());
      break;
    case "integrations":
      nodes.push(...renderIntegrations());
      break;
    case "activity":
      nodes.push(...renderActivity());
      break;
    case "security":
      nodes.push(...renderSecurity());
      break;
    case "settings":
      nodes.push(...renderSettings());
      break;
    default:
      nodes.push(...renderHome());
  }

  view.replaceChildren(...nodes);
}

document.getElementById("cc-form").onsubmit = (e) => {
  e.preventDefault();
  const input = document.getElementById("cc-input");
  const mode = document.getElementById("cc-mode").value;
  if (!input.value.trim()) return;
  window.workspaceApi.runCommand({ mode, text: input.value.trim() });
  input.value = "";
};
document.getElementById("cc-stop").onclick = () => window.workspaceApi.stop();
document.getElementById("refresh-btn").onclick = () => void refreshSnapshot();
document.getElementById("profile-settings-btn").onclick = () =>
  navigate("settings");
document.getElementById("open-bar-btn").onclick = () =>
  void runAction("window.open", { target: "bar" });
notifBtn.onclick = () => {
  notifOpen = !notifOpen;
  renderNotifications();
};

document.getElementById("global-search-form").onsubmit = async (e) => {
  e.preventDefault();
  const q = document.getElementById("global-search-input").value.trim();
  const src = document.getElementById("global-search-source").value;
  if (!q || !window.workspaceApi.globalSearch) {
    searchPanel.hidden = true;
    return;
  }
  const results = await window.workspaceApi.globalSearch(q, src);
  searchPanel.hidden = false;
  searchPanel.replaceChildren(
    el(
      "div",
      { class: "cc-row" },
      el(
        "strong",
        { class: "grow" },
        `Search Results for "${q}" (${results.length})`,
      ),
      el(
        "button",
        {
          class: "btn",
          type: "button",
          onclick: () => {
            searchPanel.hidden = true;
          },
        },
        "Close",
      ),
    ),
    results.length
      ? el(
          "ul",
          { class: "list" },
          results.map((r) =>
            el(
              "li",
              null,
              el("span", null, `[${r.source}] ${r.title} — ${r.detail}`),
              el(
                "button",
                { class: "btn", onclick: () => navigate(r.section) },
                "Open",
              ),
            ),
          ),
        )
      : renderBanner("empty", "No matching items in authorized sources."),
  );
};

window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    document.getElementById("global-search-input").focus();
  } else if (e.key === "Escape") {
    searchPanel.hidden = true;
    notifOpen = false;
    renderNotifications();
  }
});

window.workspaceApi.onData((data) => {
  stateData = { ...stateData, ...data };
  renderStatus();
  renderNotifications();
  renderProactiveBanner();
  renderView();
});

renderNav();
renderStatus();
renderNotifications();
renderProactiveBanner();
renderView();
window.workspaceApi.ready();
void refreshSnapshot();
