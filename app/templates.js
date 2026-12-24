const WORKFLOW_TEMPLATES = Object.freeze([
  {
    id: "morning-brief",
    name: "Morning Brief",
    description:
      "Summarize upcoming calendar events, emails, and notifications.",
    command: "summarize notifications",
  },
  {
    id: "organize-downloads",
    name: "Organize Downloads",
    description:
      "Preview and sort Downloads into Documents, Images, and Archives.",
    command: "organize downloads",
  },
  {
    id: "code-review",
    name: "Code Review & Tests",
    description: "Open Coding workspace, inspect Git status, and run tests.",
    command: "open coding",
  },
  {
    id: "research-export",
    name: "Web Research Report",
    description:
      "Search the web and local KB to build a cited research report.",
    command: "deep research ",
  },
  {
    id: "inbox-triage",
    name: "Inbox Triage",
    description: "List recent emails and summarize priority threads.",
    command: "email list",
  },
]);

function listTemplates() {
  return WORKFLOW_TEMPLATES;
}

function getTemplate(id) {
  const clean = String(id || "")
    .trim()
    .toLowerCase();
  return WORKFLOW_TEMPLATES.find((t) => t.id === clean) || null;
}

module.exports = { WORKFLOW_TEMPLATES, listTemplates, getTemplate };
