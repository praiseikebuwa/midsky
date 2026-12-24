const { randomUUID } = require("node:crypto");

const DOCUMENT_TYPES = Object.freeze([
  "business_report",
  "research_paper",
  "project_proposal",
  "technical_docs",
  "meeting_report",
  "invoice",
  "letter",
  "resume",
  "project_plan",
]);

const TEMPLATES = {
  business_report: (title) =>
    `# ${title}\n\n## Executive Summary\n\n## Key Metrics\n\n## Findings\n\n## Recommendations\n`,
  research_paper: (title) =>
    `# ${title}\n\n## Abstract\n\n## Introduction\n\n## Methodology\n\n## Results\n\n## Conclusion\n\n## References\n`,
  project_proposal: (title) =>
    `# ${title}\n\n## Problem Statement\n\n## Proposed Solution\n\n## Scope & Milestones\n\n## Budget & Resources\n`,
  technical_docs: (title) =>
    `# ${title}\n\n## Overview\n\n## Architecture\n\n## API / Usage\n\n## Configuration\n\n## Troubleshooting\n`,
  meeting_report: (title) =>
    `# ${title}\n\n## Attendees\n\n## Agenda\n\n## Decisions Made\n\n## Action Items\n- [ ] Owner — Task — Due Date\n`,
  invoice: (title) =>
    `# Invoice: ${title}\n\n**Invoice #:** INV-001\n**Date:** ${new Date().toISOString().slice(0, 10)}\n\n| Item | Qty | Unit Price | Total |\n| --- | --- | --- | --- |\n| Service | 1 | $0.00 | $0.00 |\n\n**Total Due:** $0.00\n`,
  letter: (title) =>
    `# ${title}\n\n${new Date().toISOString().slice(0, 10)}\n\nDear Recipient,\n\n\n\nSincerely,\n\nSender\n`,
  resume: (title) =>
    `# ${title}\n\n## Summary\n\n## Experience\n\n## Skills\n\n## Education\n`,
  project_plan: (title) =>
    `# ${title}\n\n## Objectives\n\n## Phases & Deliverables\n\n| Phase | Deliverable | Owner | Status |\n| --- | --- | --- | --- |\n| Phase 1 | Initial milestone | TBD | Pending |\n\n## Risks & Mitigations\n`,
};

function createDocument({
  type = "business_report",
  title = "Untitled Document",
  content = null,
}) {
  if (!DOCUMENT_TYPES.includes(type))
    throw Error(`Unsupported document type: ${type}`);
  const cleanTitle = String(title || "Untitled Document").trim();
  const body =
    typeof content === "string" ? content : TEMPLATES[type](cleanTitle);
  const now = Date.now();
  return {
    id: randomUUID().slice(0, 8),
    type,
    title: cleanTitle,
    content: body,
    citations: [],
    revisions: [
      {
        version: 1,
        content: body,
        note: "Initial draft",
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

module.exports = { DOCUMENT_TYPES, TEMPLATES, createDocument };
