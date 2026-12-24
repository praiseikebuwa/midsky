const searchEl = document.getElementById("search");
const categoryEl = document.getElementById("category");
const newCategoryEl = document.getElementById("new-category");
const newKeyEl = document.getElementById("new-key");
const newContentEl = document.getElementById("new-content");
const noticeEl = document.getElementById("notice");
const conflictsPanel = document.getElementById("conflicts-panel");
const conflictsEl = document.getElementById("conflicts");
const itemsEl = document.getElementById("items");

let initializedCategories = false;

function refresh() {
  window.memoryUI.search(searchEl.value, categoryEl.value);
}

searchEl.addEventListener("input", refresh);
categoryEl.addEventListener("change", refresh);

document.getElementById("add").addEventListener("click", () => {
  if (!newContentEl.value.trim()) return;
  window.memoryUI.save({
    category: newCategoryEl.value,
    key: newKeyEl.value,
    content: newContentEl.value,
  });
  newKeyEl.value = "";
  newContentEl.value = "";
});

document.getElementById("export").addEventListener("click", () => {
  window.memoryUI.exportAll();
});

document.getElementById("clear").addEventListener("click", () => {
  window.memoryUI.clearAll();
});

window.memoryUI.onData((payload) => {
  if (payload.notice) noticeEl.textContent = payload.notice;
  if (!initializedCategories && Array.isArray(payload.categories)) {
    initializedCategories = true;
    for (const cat of payload.categories) {
      const opt1 = document.createElement("option");
      opt1.value = cat;
      opt1.textContent = cat.replaceAll("_", " ");
      categoryEl.append(opt1);

      const opt2 = document.createElement("option");
      opt2.value = cat;
      opt2.textContent = cat.replaceAll("_", " ");
      newCategoryEl.append(opt2);
    }
  }

  const conflicts = payload.conflicts || [];
  conflictsPanel.hidden = conflicts.length === 0;
  conflictsEl.replaceChildren();
  for (const c of conflicts) {
    const li = document.createElement("li");
    li.className = "item-row";
    li.textContent = `Conflict on ${c.key}: ${c.items.map((i) => i.content).join(" vs. ")}`;
    conflictsEl.append(li);
  }

  itemsEl.replaceChildren();
  for (const item of payload.items || []) {
    const li = document.createElement("li");
    li.className = "item-row";

    const body = document.createElement("div");
    const title = document.createElement("div");
    title.textContent = item.content;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = [item.category, item.key, item.app]
      .filter(Boolean)
      .join(" · ");
    body.append(title, meta);

    const del = document.createElement("button");
    del.className = "btn danger";
    del.type = "button";
    del.textContent = "Delete";
    del.addEventListener("click", () => window.memoryUI.remove(item.id));

    li.append(body, del);
    itemsEl.append(li);
  }
});

window.memoryUI.ready();
