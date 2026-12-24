const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("memoryUI", {
  onData: (fn) => {
    const listener = (_event, payload) => fn(payload);
    ipcRenderer.on("memory:data", listener);
    return () => ipcRenderer.removeListener("memory:data", listener);
  },
  ready: () => ipcRenderer.send("memory:ready"),
  search: (query, category) =>
    ipcRenderer.send("memory:search", { query, category }),
  save: (entry) => ipcRenderer.send("memory:save", entry),
  update: (id, patch) => ipcRenderer.send("memory:update", { id, patch }),
  remove: (id) => ipcRenderer.send("memory:remove", id),
  exportAll: () => ipcRenderer.send("memory:export"),
  clearAll: () => ipcRenderer.send("memory:clear"),
});
