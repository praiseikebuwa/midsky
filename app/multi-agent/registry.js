const agents = Object.freeze({
  supervisor: {
    id: "supervisor",
    name: "Supervisor Agent",
    role: "Coordinates all agents, delegates subtasks, combines results, and verifies final output.",
    allowedTools: ["plan", "delegate", "aggregate", "verify"],
    exclusiveResource: null,
    timeoutMs: 30000,
  },
  research: {
    id: "research",
    name: "Research Agent",
    role: "Investigates topics, compares information, and prepares research findings.",
    allowedTools: ["search:web", "search:local", "summarize"],
    exclusiveResource: null,
    timeoutMs: 30000,
  },
  browser: {
    id: "browser",
    name: "Browser Agent",
    role: "Controls isolated browser sessions, navigates websites, and reads/interacts with pages.",
    allowedTools: [
      "browser:open",
      "browser:navigate",
      "browser:scroll",
      "browser:click",
      "browser:type",
      "browser:select",
      "browser:copy_link",
      "browser:close",
    ],
    exclusiveResource: "browser",
    timeoutMs: 30000,
  },
  desktop: {
    id: "desktop",
    name: "Desktop Agent",
    role: "Interacts with desktop applications using MidSky's safe desktop-control actions.",
    allowedTools: [
      "desktop:open",
      "desktop:click",
      "desktop:drag",
      "desktop:scroll",
      "desktop:type",
      "desktop:press",
      "desktop:label",
    ],
    exclusiveResource: "desktop",
    timeoutMs: 30000,
  },
  vision: {
    id: "vision",
    name: "Vision Agent",
    role: "Interprets screenshots, identifies interface elements, and understands visual context.",
    allowedTools: ["vision:inspect", "vision:ocr", "vision:locate"],
    exclusiveResource: null,
    timeoutMs: 20000,
  },
  coding: {
    id: "coding",
    name: "Coding Agent",
    role: "Inspects projects, writes code, fixes bugs, and runs tests.",
    allowedTools: ["code:read", "code:edit", "code:test"],
    exclusiveResource: null,
    timeoutMs: 60000,
  },
  file: {
    id: "file",
    name: "File Agent",
    role: "Searches, reads, organizes, and manages approved files.",
    allowedTools: ["file:search", "file:read", "file:organize", "file:write"],
    exclusiveResource: null,
    timeoutMs: 20000,
  },
  writing: {
    id: "writing",
    name: "Writing Agent",
    role: "Creates documents, reports, emails, and other written content.",
    allowedTools: ["write:report", "write:draft", "write:markdown"],
    exclusiveResource: null,
    timeoutMs: 25000,
  },
  data: {
    id: "data",
    name: "Data Agent",
    role: "Analyzes CSV, JSON, Excel, and other supported datasets.",
    allowedTools: [
      "data:parse_csv",
      "data:parse_json",
      "data:stats",
      "data:export_csv",
    ],
    exclusiveResource: null,
    timeoutMs: 25000,
  },
  memory: {
    id: "memory",
    name: "Memory Agent",
    role: "Retrieves and manages user-approved memory.",
    allowedTools: ["memory:read", "memory:write", "memory:search"],
    exclusiveResource: null,
    timeoutMs: 10000,
  },
  workflow: {
    id: "workflow",
    name: "Workflow Agent",
    role: "Creates, edits, and executes reusable workflows.",
    allowedTools: [
      "workflow:list",
      "workflow:save",
      "workflow:run",
      "workflow:export",
      "workflow:import",
    ],
    exclusiveResource: "desktop",
    timeoutMs: 30000,
  },
  security: {
    id: "security",
    name: "Security Agent",
    role: "Evaluates proposed actions, permission requirements, and security risks.",
    allowedTools: ["security:evaluate", "security:audit"],
    exclusiveResource: null,
    timeoutMs: 10000,
  },
  voice: {
    id: "voice",
    name: "Voice Agent",
    role: "Manages spoken instructions, interruptions, streaming TTS, and voice session context.",
    allowedTools: ["voice:listen", "voice:speak", "voice:session"],
    exclusiveResource: null,
    timeoutMs: 20000,
  },
  productivity: {
    id: "productivity",
    name: "Productivity Agent",
    role: "Organizes tasks, schedules, reminders, daily plans, and activity summaries.",
    allowedTools: ["tasks:manage", "calendar:read", "reminders:manage"],
    exclusiveResource: null,
    timeoutMs: 15000,
  },
  qa: {
    id: "qa",
    name: "Quality Assurance Agent",
    role: "Independently evaluates agent outputs, evidence, file existence, test results, and permission compliance.",
    allowedTools: ["qa:verify", "qa:audit_evidence"],
    exclusiveResource: null,
    timeoutMs: 15000,
  },
});

function getAgent(agentId) {
  if (!Object.hasOwn(agents, agentId)) throw Error(`Unknown agent: ${agentId}`);
  return agents[agentId];
}

function listAgents() {
  return Object.values(agents);
}

module.exports = { agents, getAgent, listAgents };
