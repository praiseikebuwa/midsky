function registerBarIpc({
  ipcMain,
  ipcSecurity,
  fromBar,
  ours,
  fromBarOrSetup,
  getBar,
  getSetup,
  getConfig,
  getVoiceState,
  getBusyState,
  getWaylandOnly,
  getLesson,
  getReviewing,
  getAnswer,
  getLive,
  getWakeListener,
  getTts,
  settings,
  position,
  stop,
  hideBar,
  app,
  shell,
  links,
  warmCli,
}) {
  ipcSecurity.registerHandle(
    ipcMain,
    "settings",
    { allow: (event) => ours(event) },
    () => settings(),
  );

  ipcSecurity.registerHandle(
    ipcMain,
    "getKey",
    { allow: (event) => ours(event), maxBytes: 1024 },
    (_event, id) => {
      if (typeof id === "string" && Object.hasOwn(links, id)) {
        return shell.openExternal(links[id]);
      }
      return undefined;
    },
  );

  ipcSecurity.registerOn(
    ipcMain,
    "resize",
    { allow: (event) => fromBar(event), maxBytes: 512, maxPerSecond: 120 },
    (_event, width, height) => {
      const bar = getBar();
      if (
        !bar ||
        bar.isDestroyed() ||
        !Number.isFinite(width) ||
        !Number.isFinite(height)
      ) {
        return;
      }
      position({ width, height });
    },
  );

  ipcSecurity.registerOn(
    ipcMain,
    "stop",
    { allow: (event) => fromBarOrSetup(event), maxBytes: 1024 },
    (event, reason) => {
      const setup = getSetup();
      if (setup?.trial) return setup.failedTrial();
      const bar = getBar();
      if (event.sender === bar?.webContents && reason === "microphone") {
        return stop("Voice stopped. Check your microphone and try again.");
      }
      stop();
    },
  );

  ipcSecurity.registerOn(
    ipcMain,
    "quit",
    { allow: (event) => fromBar(event), maxBytes: 512 },
    () => {
      app.quit();
    },
  );

  ipcSecurity.registerOn(
    ipcMain,
    "hide",
    { allow: (event) => fromBarOrSetup(event), maxBytes: 512 },
    () => {
      stop();
      const bar = getBar();
      if (bar && !bar.isDestroyed()) hideBar();
    },
  );

  ipcSecurity.registerOn(
    ipcMain,
    "audio",
    {
      allow: (event) => fromBarOrSetup(event),
      maxBytes: 512 * 1024,
      maxPerSecond: 120,
    },
    (_event, bytes) => {
      const setup = getSetup();
      if (setup?.trial) return setup.audio(bytes);
      const config = getConfig();
      const tts = getTts();
      const wakeListener = getWakeListener();
      if (config.privacyMode || tts.isBusyOrCooling()) {
        wakeListener.reset();
        return;
      }
      if (!getVoiceState()) {
        if (config.wakeWord && !getBusyState() && !getWaylandOnly()) {
          wakeListener.pushAudio(bytes);
        }
        return;
      }
      if (getReviewing()) getAnswer()?.audio(bytes);
      else getLive()?.audio(bytes);
    },
  );

  ipcSecurity.registerOn(
    ipcMain,
    "warm",
    { allow: (event) => fromBar(event), maxBytes: 512 },
    () => {
      if (getLesson() || getWaylandOnly()) return;
      warmCli?.();
    },
  );
}

module.exports = { registerBarIpc };
