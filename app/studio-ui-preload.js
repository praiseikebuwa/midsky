const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("studioUI", {
  onData: (fn) => {
    const listener = (_event, payload) => fn(payload);
    ipcRenderer.on("studio:data", listener);
    return () => ipcRenderer.removeListener("studio:data", listener);
  },
  ready: () => ipcRenderer.send("studio:ready"),
  create: (type, title) => ipcRenderer.send("studio:create", { type, title }),
  saveDraft: (content, note) =>
    ipcRenderer.send("studio:save", { content, note }),
  format: (content) => ipcRenderer.send("studio:format", content),
  restore: (version) => ipcRenderer.send("studio:restore", version),
  exportDoc: (format) => ipcRenderer.send("studio:export", format),
});
