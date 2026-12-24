const objectiveEl = document.getElementById("objective");
const statusEl = document.getElementById("status");
const agentsEl = document.getElementById("agents");
const tasksEl = document.getElementById("tasks");
const messagesEl = document.getElementById("messages");

document.getElementById("pause").addEventListener("click", () => {
  window.agentBoard.control("pause");
});
document.getElementById("resume").addEventListener("click", () => {
  window.agentBoard.control("resume");
});
document.getElementById("stop").addEventListener("click", () => {
  window.agentBoard.control("stop");
});

function render(state) {
  if (!state) return;
  objectiveEl.textContent = state.objective || "Waiting for an objective";
  statusEl.textContent =
    `${state.state} · ${state.currentActivity || ""}`.trim();

  agentsEl.replaceChildren();
  for (const agent of state.agents || []) {
    const pill = document.createElement("span");
    pill.className = agent.active ? "agent-pill active" : "agent-pill";
    pill.textContent = agent.name;
    pill.title = (agent.allowedTools || []).join(", ");
    agentsEl.append(pill);
  }

  tasksEl.replaceChildren();
  for (const task of state.tasks || []) {
    const row = document.createElement("li");
    row.className = "task-row";
    const info = document.createElement("span");
    info.textContent = `${task.agentName}: ${task.description}`;
    const badge = document.createElement("span");
    badge.className = `badge ${task.status}`;
    badge.textContent = task.status;
    row.append(info, badge);
    tasksEl.append(row);
  }

  messagesEl.replaceChildren();
  for (const msg of (state.messages || []).slice(-12)) {
    const row = document.createElement("li");
    row.className = "msg-row";
    const text = document.createElement("span");
    text.textContent = `${msg.agentName} [${msg.taskId}] (${msg.toolUsage.join(", ") || "none"})`;
    const badge = document.createElement("span");
    badge.className = `badge ${msg.status}`;
    badge.textContent = msg.error || msg.status;
    row.append(text, badge);
    messagesEl.append(row);
  }
}

window.agentBoard.onUpdate(render);
window.agentBoard.ready();
