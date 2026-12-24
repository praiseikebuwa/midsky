const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("agentBoard", {
  onUpdate: (fn) => {
    const listener = (_event, state) => fn(state);
    ipcRenderer.on("agent:update", listener);
    return () => ipcRenderer.removeListener("agent:update", listener);
  },
  control: (action) => ipcRenderer.send("agent:control", action),
  ready: () => ipcRenderer.send("agent:board-ready"),
});
