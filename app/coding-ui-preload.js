const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("codingUI", {
  onData: (fn) => {
    const listener = (_event, payload) => fn(payload);
    ipcRenderer.on("coding:data", listener);
    return () => ipcRenderer.removeListener("coding:data", listener);
  },
  ready: () => ipcRenderer.send("coding:ready"),
  inspect: (root) => ipcRenderer.send("coding:inspect", root),
  searchSymbol: (query) => ipcRenderer.send("coding:symbol", query),
  runTests: (command) => ipcRenderer.send("coding:run-tests", command),
  refreshGit: () => ipcRenderer.send("coding:git"),
});
