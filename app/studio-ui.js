const docTitleEl = document.getElementById("doc-title");
const docStatusEl = document.getElementById("doc-status");
const docTypeEl = document.getElementById("doc-type");
const newTitleEl = document.getElementById("new-title");
const editorEl = document.getElementById("editor");
const previewEl = document.getElementById("preview");
const revisionsEl = document.getElementById("revisions");

let typesLoaded = false;

editorEl.addEventListener("input", () => {
  previewEl.textContent = editorEl.value;
});
document.getElementById("create").addEventListener("click", () => {
  window.studioUI.create(
    docTypeEl.value,
    newTitleEl.value.trim() || "Untitled Document",
  );
  newTitleEl.value = "";
});
document.getElementById("format").addEventListener("click", () => {
  window.studioUI.format(editorEl.value);
});
document.getElementById("save").addEventListener("click", () => {
  window.studioUI.saveDraft(editorEl.value, "Saved in studio");
});
document.getElementById("exp-md").addEventListener("click", () => {
  window.studioUI.exportDoc("md");
});
document.getElementById("exp-pdf").addEventListener("click", () => {
  window.studioUI.exportDoc("pdf");
});
document.getElementById("exp-docx").addEventListener("click", () => {
  window.studioUI.exportDoc("docx");
});

window.studioUI.onData((payload) => {
  if (payload.notice) docStatusEl.textContent = payload.notice;
  if (!typesLoaded && Array.isArray(payload.types)) {
    typesLoaded = true;
    for (const t of payload.types) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t.replaceAll("_", " ");
      docTypeEl.append(opt);
    }
  }
  if (payload.doc) {
    docTitleEl.textContent = `${payload.doc.title} (${payload.doc.type.replaceAll("_", " ")})`;
    editorEl.value = payload.doc.content;
    previewEl.textContent = payload.doc.content;
    revisionsEl.replaceChildren();
    for (const rev of [...(payload.doc.revisions || [])].reverse()) {
      const li = document.createElement("li");
      li.className = "rev-row";
      const label = document.createElement("span");
      label.textContent = `v${rev.version} · ${rev.note}`;
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.type = "button";
      btn.textContent = "Restore";
      btn.addEventListener("click", () => window.studioUI.restore(rev.version));
      li.append(label, btn);
      revisionsEl.append(li);
    }
  }
});

window.studioUI.ready();
