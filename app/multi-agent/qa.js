const fs = require("node:fs");

class QualityAssuranceAgent {
  constructor({ fsCheck = (p) => fs.existsSync(p) } = {}) {
    this.fsCheck = fsCheck;
  }

  evaluate({
    objective = "",
    tasks = [],
    messages = [],
    contradictions = [],
  } = {}) {
    const issues = [];
    const checks = {
      objectiveCompletion: true,
      evidencePresent: true,
      filesExist: true,
      testsPassed: true,
      sourceQuality: true,
      permissionCompliance: true,
    };

    const incomplete = tasks.filter(
      (t) => t.status !== "completed" && t.status !== "skipped",
    );
    if (incomplete.length > 0) {
      checks.objectiveCompletion = false;
      issues.push(
        `${incomplete.length} task(s) did not complete: ${incomplete.map((t) => t.id).join(", ")}`,
      );
    }

    if (contradictions.length > 0) {
      checks.evidencePresent = false;
      issues.push(
        `${contradictions.length} unresolved agent contradiction(s) detected.`,
      );
    }

    for (const msg of messages) {
      if (msg.security?.selfApproved === true) {
        checks.permissionCompliance = false;
        issues.push(
          `Permission violation: task "${msg.taskId}" self-approved.`,
        );
      }
      const out = msg.output;
      if (!out || typeof out !== "object") continue;

      if (typeof out.filePath === "string" && out.filePath) {
        if (!this.fsCheck(out.filePath)) {
          checks.filesExist = false;
          issues.push(`Claimed output file missing: ${out.filePath}`);
        }
      }

      if (out.testResults && typeof out.testResults === "object") {
        if (
          out.testResults.passed === false ||
          Number(out.testResults.failed || 0) > 0
        ) {
          checks.testsPassed = false;
          issues.push(`Test failures reported in task "${msg.taskId}".`);
        }
      }

      if (msg.agentId === "research" && Array.isArray(out.sources)) {
        if (out.sources.length === 0) {
          checks.sourceQuality = false;
          issues.push(`Research task "${msg.taskId}" returned no sources.`);
        }
      }
    }

    const passed = Object.values(checks).every(Boolean);
    return {
      agentId: "qa",
      objective,
      passed,
      checks,
      issues,
      // QA Agent can never approve actions or override security controls.
      canApproveActions: false,
      verifiedAt: Date.now(),
    };
  }
}

module.exports = { QualityAssuranceAgent };
