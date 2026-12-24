const nameEl = document.getElementById("project-name");
const metaEl = document.getElementById("project-meta");
const filesEl = document.getElementById("files");
const symbolsEl = document.getElementById("symbols");
const gitEl = document.getElementById("git-diff");
const testOutputEl = document.getElementById("test-output");
const symbolQueryEl = document.getElementById("symbol-query");
const testCmdEl = document.getElementById("test-cmd");

document.getElementById("search-btn").addEventListener("click", () => {
  window.codingUI.searchSymbol(symbolQueryEl.value);
});
document.getElementById("run-tests").addEventListener("click", () => {
  window.codingUI.runTests(testCmdEl.value);
});
document.getElementById("refresh-git").addEventListener("click", () => {
  window.codingUI.refreshGit();
});

window.codingUI.onData((payload) => {
  if (payload.project) {
    const p = payload.project;
    nameEl.textContent = p.name;
    metaEl.textContent = [
      p.languages.join(", "),
      p.frameworks.join(", "),
      p.packageManagers.join(", "),
      `${p.fileCount} files · ${p.testFiles.length} test files`,
    ]
      .filter(Boolean)
      .join(" · ");
    filesEl.replaceChildren();
    for (const f of p.sampleFiles || []) {
      const li = document.createElement("li");
      li.textContent = f;
      filesEl.append(li);
    }
  }
  if (Array.isArray(payload.symbols)) {
    symbolsEl.replaceChildren();
    for (const s of payload.symbols) {
      const li = document.createElement("li");
      li.textContent = `${s.symbol} — ${s.file}:${s.line}`;
      symbolsEl.append(li);
    }
  }
  if (payload.git) {
    gitEl.textContent =
      [payload.git.status, payload.git.diffStat].filter(Boolean).join("\n\n") ||
      "Working tree clean.";
  }
  if (payload.testResult) {
    const r = payload.testResult;
    const debugText = r.debugSummary
      ? `\n\n--- Debug Analysis ---\nWhat failed: ${r.debugSummary.whatFailed}\nWhy: ${r.debugSummary.whyFailed.join("; ")}\nFiles: ${r.debugSummary.filesInvolved.join(", ") || "none"}\nProposed: ${r.debugSummary.proposedChange.join("; ")}\nVerify: ${r.debugSummary.howToVerify}\n`
      : "";
    testOutputEl.textContent =
      (r.ok ? "PASSED\n" : `FAILED\n${r.explanation || ""}${debugText}\n`) +
      (r.output || "");
  }
});

window.codingUI.ready();
