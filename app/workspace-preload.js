const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("workspaceApi", {
  ready: () => ipcRenderer.send("workspace:ready"),
  runCommand: (payload) => ipcRenderer.send("workspace:command", payload),
  stop: () => ipcRenderer.send("workspace:stop"),
  getSnapshot: () => ipcRenderer.invoke("workspace:snapshot"),
  globalSearch: (query, source = "all") =>
    ipcRenderer.invoke("workspace:search", query, source),
  performAction: (action, payload = {}) =>
    ipcRenderer.invoke("workspace:action", action, payload),
  queryTimeline: (filter) =>
    ipcRenderer.invoke("workspace:timeline-query", filter),
  exportTimeline: (format) =>
    ipcRenderer.invoke("workspace:timeline-export", format),
  clearTimeline: () => ipcRenderer.invoke("workspace:timeline-clear"),
  onData: (fn) => {
    const listener = (_e, data) => fn(data);
    ipcRenderer.on("workspace:data", listener);
    return () => ipcRenderer.removeListener("workspace:data", listener);
  },
});
