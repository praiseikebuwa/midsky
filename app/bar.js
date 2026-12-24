const $ = (id) => document.getElementById(id);
const input = $("prompt");
const panel = $("bar");
const closeReply = $("close-reply");
let practice = "";
const lastBarButton = () => ($("go").hidden ? $("gear") : $("go"));
const wave = new Wave($("wave"));
closeReply.append(draw("close"));
$("go").append(draw("mic"));
$("stop").append(draw("stop"));

let prefs,
  lesson,
  // What the bar is doing. Only the main process changes it, except for a
  // voice session that is starting here.
  mode = "idle",
  said = "",
  hint = "",
  over = false,
  voice = false,
  audioReady = false,
  busy = false,
  stream,
  context,
  audioTimer,
  doneTimer,
  recordTimer,
  recorder,
  display,
  opening,
  displayVersion = 0,
  version = 0;
const video = document.createElement("video");
video.muted = true;

// The window is transparent, so it must never be larger than what is drawn.
// Grow it before the bar grows and shrink it after, or the edges are cut off.
let size = { width: 240, height: 42 },
  shrink;
const measure = document.createElement("canvas").getContext("2d");
function wantedWidth() {
  if (!$("settings").hidden) return 560;
  if (!$("sheet").hidden || !$("palette").hidden) return 352;
  // Pointing at the bar shows Settings in the field's room. Growing from the
  // center would move the microphone out from under the pointer.
  if (mode === "idle" && (!hint || input.value)) {
    const idleW = input.value ? 320 : 240;
    return voice ? Math.max(idleW, 320) : idleW;
  }
  if (mode === "listening" && !said) return 336;
  const style = getComputedStyle(input);
  measure.font = style.font || style.fontSize + " sans-serif";
  const voiceExtra = voice
    ? ($("mic-pill")?.offsetWidth || 86) +
      ($("mic-pause")?.offsetWidth || 58) +
      24
    : 0;
  const extra = {
    listening: 260,
    paused: 88 + $("carry").offsetWidth,
    working: 132 + voiceExtra,
    waiting: 132 + voiceExtra,
  };
  const minW = Math.max(220, 132 + voiceExtra);
  return Math.min(
    520,
    Math.max(
      minW,
      Math.ceil(measure.measureText(said || hint).width) +
        (extra[mode] || 118 + voiceExtra),
    ),
  );
}
function resize(width, height) {
  if (width === size.width && height === size.height) return;
  size = { width, height };
  sky.send("resize", width, height);
}
function fit() {
  setRoom();
  const width = wantedWidth();
  panel.style.width = width + "px";
  const height = panel.offsetHeight;
  if (!height) return;
  resize(Math.max(width, size.width), Math.max(height, size.height));
  clearTimeout(shrink);
  shrink = setTimeout(() => resize(width, panel.offsetHeight || height), 430);
}
new ResizeObserver(fit).observe(panel);
// Moving to a shorter display can leave the panel itself unchanged. Fit
// open pages on a screen change and read the work area when opening one.
function setRoom() {
  const room = Math.max(160, (screen.availHeight || 800) - 24);
  panel.style.setProperty("--room", room + "px");
}
setRoom();
screen.addEventListener?.("change", fit);

function announce(text) {
  if ($("live").textContent !== text) $("live").textContent = text;
}
function refresh() {
  const typed = !!input.value.trim();
  const idle = mode === "idle";
  const running =
    voice || busy || ["listening", "working", "waiting"].includes(mode);
  const recording = mode === "recording";
  renderPalette();
  panel.classList.toggle(
    "wide",
    idle && (over || typed || !$("settings").hidden || !$("palette").hidden),
  );
  panel.classList.toggle("listening", mode === "listening");
  panel.classList.toggle("heard", mode === "listening" && !!said);
  input.hidden = !idle;
  const hasReply = !$("sheet").hidden && $("sheet").dataset.kind === "reply";
  input.placeholder = lesson
    ? lesson.editor
      ? tr("Edit workflow…")
      : tr("Learning · {count}/8", { count: lesson.count })
    : hasReply
      ? tr("Ask a follow-up…")
      : hint || (prefs?.oneWindow ? tr("One window only") : tr("Ask MidSky…"));
  closeReply.hidden = !!lesson || !hasReply || !idle || running;
  closeReply.title = tr("Close");
  closeReply.setAttribute("aria-label", closeReply.title);
  const micPill = $("mic-pill");
  const micPause = $("mic-pause");
  if (micPill) {
    micPill.hidden = !voice;
    micPill.textContent = tr(
      mode === "working"
        ? "Processing"
        : micState === "Stopped"
          ? "Listening"
          : micState,
    );
  }
  if (micPause) {
    micPause.hidden = !voice;
    micPause.textContent = micPaused ? tr("Resume") : tr("Pause");
    micPause.setAttribute(
      "aria-label",
      micPaused ? tr("Resume microphone") : tr("Pause microphone"),
    );
    micPause.onclick = () => (micPaused ? resumeMic() : pauseMic());
  }
  $("words").hidden = idle || (mode === "listening" && !said);
  $("words").textContent = said;
  $("rec").hidden = !recording;
  $("wave").hidden = mode !== "listening";
  $("gear").hidden = !idle || !!prefs?.wayland;
  const open = !$("settings").hidden;
  $("gear").replaceChildren(draw(open ? "close" : "gear"));
  $("gear").title = tr(open ? "Close" : "Settings");
  $("gear").setAttribute("aria-label", $("gear").title);
  $("carry").hidden = mode !== "paused";
  $("mark").hidden = !["working", "done"].includes(mode);
  $("mark").className = "st " + (mode === "done" ? "ok" : "go");
  $("stop").hidden = !(running || recording || lesson);
  // Typing works without a microphone. The button then sends what's written.
  const voiceOff =
    !!lesson || prefs?.oneWindow || prefs?.wayland || prefs?.voice === false;
  $("go").hidden =
    running || recording || ["paused", "done"].includes(mode)
      ? true
      : voiceOff && !typed;
  $("go").classList.toggle("mic", !typed);
  $("go").classList.toggle("stop", typed);
  $("go").replaceChildren(draw(typed ? "send" : "mic"));
  $("go").title = tr(typed ? "Send" : "Start listening");
  $("go").setAttribute("aria-label", $("go").title);
  if (mode === "listening") wave.start();
  else wave.stop();
  fit();
}
function show(next, text = "") {
  clearTimeout(doneTimer);
  clearInterval(recordTimer);
  mode = next;
  said = text;
  hint = "";
  if (!["idle", "listening"].includes(next)) closeSheet();
  announce(next === "listening" ? tr("Listening") : text);
  refresh();
}
let updateRequest;
function answerUpdate(action = "dismiss") {
  if (updateRequest === undefined) return;
  sky.send("next", action, updateRequest);
  updateRequest = undefined;
}
function closeSheet() {
  answerUpdate();
  $("sheet").hidden = true;
  $("sheet").dataset.kind = "";
  $("sheet").replaceChildren();
}
function openSheet(kind, ...nodes) {
  // A replacement can arrive without first closing the old sheet.
  answerUpdate();
  palettePinned = false;
  $("palette").hidden = true;
  if (!$("settings").hidden) closeSettings();
  $("sheet").replaceChildren(...nodes.filter(Boolean));
  $("sheet").dataset.kind = kind;
  $("sheet").hidden = false;
  $("sheet").scrollTop = 0;
  refresh();
}

// Replies are data. Only bold, lists and web addresses get any formatting.
function inline(text) {
  return text
    .split(/(\*\*[^*\n]+\*\*|https:\/\/[^\s<>"”)\]]+[^\s<>"”)\].,;:!?])/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4
        ? h("b", null, part.slice(2, -2))
        : part.startsWith("https://")
          ? h(
              "a",
              {
                role: "link",
                tabindex: "0",
                onclick: () => sky.invoke("openLink", part).catch(fail),
                onkeydown: (e) => e.key === "Enter" && e.currentTarget.click(),
              },
              part,
            )
          : part,
    );
}
function reply(text) {
  const node = h(".reply", { tabindex: "0", dir: "auto", lang: input.lang });
  let list;
  for (const line of text.split("\n")) {
    const item = /^\s*(?:([-*•])|\d+[.)])\s+(.+)/.exec(line);
    if (item) {
      const kind = item[1] ? "ul" : "ol";
      if (list?.localName !== kind) node.append((list = h(kind)));
      list.append(h("li", null, ...inline(item[2])));
      continue;
    }
    list = null;
    const plain = line.trim().replace(/^#{1,6}\s+/, "");
    if (plain) node.append(h("p", null, ...inline(plain)));
  }
  return node;
}
// Keep the scroll container and unchanged paragraphs while the answer grows.
// Replacing the sheet on each update drops keyboard focus and text selection.
function showReply(text) {
  const next = reply(text);
  const current = document.querySelector("#sheet .reply");
  if (!current) return openSheet("reply", next);
  const top = current.scrollTop;
  const focused = current.contains(document.activeElement);
  current.lang = next.lang;
  let index = 0;
  for (const child of [...next.children]) {
    const old = current.children[index++];
    if (!old) current.append(child);
    else if (!old.isEqualNode(child)) old.replaceWith(child);
  }
  while (current.children.length > index) current.lastChild.remove();
  if (focused && !current.contains(document.activeElement))
    current.focus({ preventScroll: true });
  current.scrollTop = top;
  refresh();
}
// A problem or a decision. The main process sends the words and names the
// action behind each button. Nothing here can approve anything.
function notice({
  title,
  text,
  left,
  right,
  progress,
  updateRequest: request,
}) {
  mode = "idle";
  said = "";
  const button = (kind, b) =>
    btn(kind, b.label, () => {
      if (request !== undefined) {
        if (request !== updateRequest) return;
        answerUpdate(b.act);
      }
      closeSheet();
      refresh();
      if (request !== undefined) return;
      if (b.act === "settings") openSettings(b.page);
      else if (b.act === "mic") sky.invoke("permissions", "mic").catch(fail);
      else sky.send("next", b.act);
    });
  const buttons = [left && button("sec", left), right && button("pri", right)];
  openSheet(
    "notice",
    h("b.sh", null, title),
    h("p.sp2", { dir: "auto" }, text),
    progress !== undefined &&
      h(".prog", null, h("i", { style: `width:${progress}%` })),
    (left || right) && two(...buttons.filter(Boolean)),
  );
  updateRequest = request;
  announce(title + ". " + text);
}
// Something to say when the bar has nothing else to show. It never covers a
// reply, a problem or Settings, and never interrupts listening.
let offered,
  closing,
  settled = false;
function offer(data = offered) {
  offered = data;
  if (!data || !settled) return;
  if (lesson || voice || busy || starting !== undefined || mode !== "idle")
    return;
  if (!$("settings").hidden || !$("sheet").hidden || input.value.trim()) return;
  offered = undefined;
  notice(data);
  $("sheet").dataset.kind = "offer";
  closing = data.close;
  if (data.seen) sky.send("next", data.seen);
}
function fail(e) {
  notice({
    title: tr("That didn’t work"),
    text: tr(reason(e)),
    right: { label: tr("OK"), act: "dismiss" },
  });
}
function finish({ kind, text, notice: problem }) {
  clearTimeout(startErrorTimer);
  if (kind === "notice") return notice(problem);
  if (kind === "paused") return show("paused", text);
  if (kind === "missed" && !text) return show(voice ? "listening" : "idle");
  if (kind === "missed" || kind === "note") {
    show("idle");
    hint = text;
    announce(text);
    doneTimer = setTimeout(() => {
      show(voice ? "listening" : "idle");
    }, 5000);
    return refresh();
  }
  if (kind === "reply") {
    show(voice ? "listening" : "idle");
    showReply(text);
    return announce(text);
  }
  show("done", text);
  doneTimer = setTimeout(() => {
    if (mode === "done") show(voice ? "listening" : "idle");
  }, 2000);
}

panel.onmouseenter = () => {
  over = true;
  refresh();
};
panel.onmouseleave = () => {
  over = false;
  refresh();
};
const SLASH_COMMANDS = [
  {
    cmd: "/agent",
    label: "Agent Mode",
    desc: "Plan & run multi-step objectives",
    value: "agent ",
  },
  {
    cmd: "/agents",
    label: "Agent Board",
    desc: "Open Multi-Agent board",
    value: "open agents",
    run: true,
  },
  {
    cmd: "/coding",
    label: "Coding Mode",
    desc: "Open Coding workspace",
    value: "open coding",
    run: true,
  },
  {
    cmd: "/memory",
    label: "Memory",
    desc: "Open Memory manager",
    value: "open memory",
    run: true,
  },
  {
    cmd: "/studio",
    label: "Document Studio",
    desc: "Create & edit documents",
    value: "open studio",
    run: true,
  },
  {
    cmd: "/search",
    label: "Desktop Search",
    desc: "Find files & content locally",
    value: "search ",
  },
  {
    cmd: "/kb",
    label: "Knowledge Base",
    desc: "Search indexed documents",
    value: "kb search ",
  },
  {
    cmd: "/clipboard",
    label: "AI Clipboard",
    desc: "View smart clipboard history",
    value: "clipboard history",
    run: true,
  },
  {
    cmd: "/profile",
    label: "Profiles",
    desc: "List & switch desktop profiles",
    value: "profile list",
    run: true,
  },
  {
    cmd: "/email",
    label: "Email",
    desc: "Check connected inbox",
    value: "email list",
    run: true,
  },
  {
    cmd: "/calendar",
    label: "Calendar",
    desc: "View upcoming events",
    value: "calendar upcoming",
    run: true,
  },
  {
    cmd: "/notifications",
    label: "Notifications",
    desc: "Summarize incoming alerts",
    value: "summarize notifications",
    run: true,
  },
  {
    cmd: "/monitor",
    label: "Web Monitors",
    desc: "List tracked webpages",
    value: "monitor list",
    run: true,
  },
  {
    cmd: "/translate",
    label: "Screen Translator",
    desc: "Translate text on screen",
    value: "translate screen ",
  },
  {
    cmd: "/shortcuts",
    label: "Voice Shortcuts",
    desc: "List custom voice phrases",
    value: "voice shortcut list",
    run: true,
  },
  {
    cmd: "/wake",
    label: "Wake Word",
    desc: "Toggle Hey MidSky listener",
    value: "wake word on",
    run: true,
  },
  {
    cmd: "/cursor",
    label: "Cursor Companion",
    desc: "Toggle on-screen interactive cursor",
    value: "cursor on",
    run: true,
  },
  {
    cmd: "/templates",
    label: "Workflow Templates",
    desc: "e.g. template morning-brief",
    value: "templates",
    run: true,
  },
  {
    cmd: "/remind",
    label: "Reminders",
    desc: "e.g. remind me in 10m to stretch",
    value: "remind me in ",
  },
  {
    cmd: "/dryrun",
    label: "Dry-Run Preview",
    desc: "Preview steps before running",
    value: "dry-run ",
  },
  {
    cmd: "/activity",
    label: "Activity History",
    desc: "Show recent assistant actions",
    value: "activity",
    run: true,
  },
  {
    cmd: "/undo",
    label: "Undo File Change",
    desc: "Revert last file move or rename",
    value: "undo file",
    run: true,
  },
  {
    cmd: "/record",
    label: "Workflow Recorder",
    desc: "record start / pause / resume / stop",
    value: "record start ",
  },
  {
    cmd: "/build",
    label: "Workflow Builder",
    desc: "Describe a workflow in plain English",
    value: "build workflow ",
  },
  {
    cmd: "/schedule",
    label: "Scheduled Tasks",
    desc: "e.g. schedule daily summarize notifications",
    value: "schedules",
    run: true,
  },
  {
    cmd: "/appcontext",
    label: "App Intelligence",
    desc: "Inspect active app & contextual commands",
    value: "app context",
    run: true,
  },
  {
    cmd: "/smartshortcuts",
    label: "Smart Shortcuts",
    desc: "List or create custom app shortcuts",
    value: "smart shortcuts",
    run: true,
  },
  {
    cmd: "/workspace",
    label: "Workspace",
    desc: "Open full 18-section AI Workspace",
    value: "open workspace",
    run: true,
  },
];
const QUICK_CHIPS = [
  { label: "Agents", value: "open agents", run: true },
  { label: "Coding", value: "open coding", run: true },
  { label: "Memory", value: "open memory", run: true },
  { label: "Studio", value: "open studio", run: true },
  { label: "Search", value: "search ", run: false },
  { label: "Clipboard", value: "clipboard history", run: true },
  { label: "Email", value: "email list", run: true },
  { label: "Calendar", value: "calendar upcoming", run: true },
];
let palettePinned = false,
  paletteIndex = 0;
function filteredPaletteCommands() {
  const raw = input.value.trim();
  const q = raw.startsWith("/") ? raw.slice(1).toLowerCase() : "";
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (c) =>
      c.cmd.slice(1).includes(q) ||
      c.label.toLowerCase().includes(q) ||
      c.desc.toLowerCase().includes(q),
  );
}
function applyPaletteItem(item) {
  palettePinned = false;
  $("palette").hidden = true;
  if (item.run) {
    input.value = "";
    sky.send("command", item.value);
  } else {
    input.value = item.value;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  refresh();
}
function renderPalette() {
  const palette = $("palette");
  if (!palette) return;
  const open =
    mode === "idle" &&
    $("sheet").hidden &&
    $("settings").hidden &&
    !lesson &&
    !prefs?.wayland &&
    (input.value.startsWith("/") || palettePinned);
  if (!open) {
    palette.hidden = true;
    palette.replaceChildren();
    paletteIndex = 0;
    return;
  }
  const items = filteredPaletteCommands();
  if (paletteIndex >= items.length) paletteIndex = 0;
  const chips = h(
    ".chips",
    null,
    ...QUICK_CHIPS.map((chip) =>
      h(
        "button.chip",
        { type: "button", onclick: () => applyPaletteItem(chip) },
        tr(chip.label),
      ),
    ),
  );
  const list = h(
    ".cmd-list",
    null,
    ...items.map((item, idx) =>
      h(
        "button.cmd" + (idx === paletteIndex ? ".active" : ""),
        { type: "button", onclick: () => applyPaletteItem(item) },
        h("span.cmd-name", null, item.cmd + " · " + tr(item.label)),
        h("span.cmd-desc", null, tr(item.desc)),
      ),
    ),
  );
  palette.replaceChildren(chips, list);
  palette.hidden = false;
}
input.oninput = () => {
  if (!input.value.startsWith("/")) palettePinned = false;
  paletteIndex = 0;
  refresh();
  if (!lesson && !prefs?.wayland && input.value.length === 1) sky.send("warm");
};
input.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "/") {
    e.preventDefault();
    palettePinned = !palettePinned;
    refresh();
    return;
  }
  if (e.key === "ArrowDown" && !$("palette").hidden) {
    e.preventDefault();
    const items = filteredPaletteCommands();
    if (items.length) paletteIndex = (paletteIndex + 1) % items.length;
    renderPalette();
    return;
  }
  if (e.key === "ArrowDown" && !input.value && mode === "idle") {
    e.preventDefault();
    palettePinned = true;
    refresh();
    return;
  }
  if (e.key === "ArrowUp" && !$("palette").hidden) {
    e.preventDefault();
    const items = filteredPaletteCommands();
    if (items.length)
      paletteIndex = (paletteIndex - 1 + items.length) % items.length;
    renderPalette();
    return;
  }
  if (e.key === "Escape" && !$("palette").hidden) {
    e.preventDefault();
    palettePinned = false;
    if (input.value.startsWith("/")) input.value = "";
    refresh();
    return;
  }
  if (
    e.key === "Enter" &&
    !$("palette").hidden &&
    input.value.startsWith("/")
  ) {
    const items = filteredPaletteCommands();
    if (items[paletteIndex]) {
      e.preventDefault();
      applyPaletteItem(items[paletteIndex]);
    }
  }
});
$("gear").onfocus = () => {
  over = true;
  refresh();
};
$("gear").onblur = () => {
  over = panel.matches(":hover");
  refresh();
};
function releaseDisplay() {
  displayVersion++;
  lastSample = null;
  pendingFrame?.finish();
  if (recorder?.state === "recording") recorder.stop();
  const current = display;
  display = null;
  opening = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  current?.getTracks().forEach((t) => t.stop());
}
const MAX_MIC_SESSION_MS = 24 * 60 * 60 * 1000;
let micState = "Stopped";
let micSessionStart = 0;
let micPaused = false;
let micRecovering = false;
let onDeviceChangeHandler = null;

function setMicState(next) {
  micState = next;
  const micPill = $("mic-pill");
  if (micPill && voice) {
    micPill.hidden = false;
    micPill.textContent = tr(next === "Stopped" ? "Listening" : next);
  }
}

function pauseMic() {
  if (!voice || micState !== "Listening") return;
  micPaused = true;
  setMicState("Paused");
  if (context?.state === "running") void context.suspend().catch(() => {});
  statusText(tr("Microphone paused"));
  refresh();
}

function resumeMic() {
  if (!voice || micState !== "Paused") return;
  micPaused = false;
  setMicState("Listening");
  if (context?.state === "suspended") void context.resume().catch(() => {});
  statusText(tr("Listening…"));
  refresh();
}

function reset() {
  version++;
  releaseDisplay();
  clearTimeout(audioTimer);
  if (onDeviceChangeHandler && navigator.mediaDevices?.removeEventListener) {
    navigator.mediaDevices.removeEventListener(
      "devicechange",
      onDeviceChangeHandler,
    );
    onDeviceChangeHandler = null;
  }
  context?.close();
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  voice = audioReady = busy = waiting = micPaused = micRecovering = false;
  micSessionStart = 0;
  setMicState("Stopped");
  if (!["idle", "done", "paused"].includes(mode)) show("idle");
  refresh();
}
let wakeStream, wakeContext;
function stopWakeCapture() {
  wakeStream?.getTracks().forEach((t) => t.stop());
  wakeStream = null;
  wakeContext?.close().catch(() => {});
  wakeContext = null;
}
async function startWakeCapture() {
  if (wakeStream || voice) return;
  try {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    if (voice || (prefs && !prefs.wakeWord)) {
      mic.getTracks().forEach((t) => t.stop());
      return;
    }
    wakeStream = mic;
    wakeContext = new AudioContext({ sampleRate: 16000 });
    await wakeContext.audioWorklet.addModule("audio.js");
    const processor = new AudioWorkletNode(wakeContext, "pcm");
    processor.port.onmessage = ({ data }) => {
      if (!voice && wakeStream) sky.send("audio", data);
    };
    const source = wakeContext.createMediaStreamSource(wakeStream);
    const mute = wakeContext.createGain();
    mute.gain.value = 0;
    source.connect(processor).connect(mute).connect(wakeContext.destination);
    await wakeContext.resume();
  } catch {
    stopWakeCapture();
  }
}

async function startVoice(automatic, trialId) {
  stopWakeCapture();
  const v = version;
  const session = await sky.invoke("voice", automatic, trialId);
  if (v !== version || !session) return;
  voice = true;
  micPaused = false;
  micRecovering = false;
  micSessionStart = Date.now();
  setMicState("Listening");
  show("listening");
  const rate = session.rate || 24000;
  let lastBlock = performance.now();

  function audioFailed() {
    if (v !== version) return;
    sky.send("stop", "microphone");
    // Drop queued audio and release capture before the main process replies.
    reset();
  }

  async function attachMicStream() {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    if (v !== version) {
      mic.getTracks().forEach((t) => t.stop());
      return false;
    }
    stream?.getTracks().forEach((t) => t.stop());
    stream = mic;
    const track = mic.getAudioTracks()[0];
    if (!track || track.readyState === "ended") return false;
    track.onended = () => void attemptMicRecovery("track_ended");

    context?.close().catch(() => {});
    context = new AudioContext({ sampleRate: rate });
    await context.audioWorklet.addModule("audio.js");
    if (v !== version) return false;
    const processor = new AudioWorkletNode(context, "pcm");
    processor.onprocessorerror = () =>
      void attemptMicRecovery("processor_error");
    processor.port.onmessage = ({ data }) => {
      if (!voice || v !== version || micPaused || micState === "Reconnecting") {
        lastBlock = performance.now();
        return;
      }
      if (data?.byteLength !== rate / 25) return audioFailed();
      lastBlock = performance.now();
      if (!audioReady) {
        audioReady = true;
        refresh();
      }
      wave.set(loudness(data));
      sky.send("audio", data);
    };
    const source = context.createMediaStreamSource(stream);
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(processor).connect(mute).connect(context.destination);
    await context.resume();
    return true;
  }

  async function attemptMicRecovery(reason) {
    if (v !== version || !voice || micRecovering) return;
    micRecovering = true;
    setMicState("Reconnecting");
    statusText(tr("Reconnecting microphone…"));
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (v !== version || !voice) {
        micRecovering = false;
        return;
      }
      try {
        await new Promise((r) => setTimeout(r, attempt * 400));
        if (v !== version || !voice) return;
        const ok = await attachMicStream();
        if (ok) {
          micRecovering = false;
          lastBlock = performance.now();
          setMicState(micPaused ? "Paused" : "Listening");
          statusText(micPaused ? tr("Microphone paused") : tr("Listening…"));
          return;
        }
      } catch (err) {
        if (
          err?.name === "NotAllowedError" ||
          err?.name === "PermissionDeniedError"
        ) {
          micRecovering = false;
          return audioFailed();
        }
      }
    }
    micRecovering = false;
    audioFailed();
  }

  onDeviceChangeHandler = () => {
    if (v === version && voice && !micRecovering) {
      void attemptMicRecovery("device_change");
    }
  };
  navigator.mediaDevices?.addEventListener?.(
    "devicechange",
    onDeviceChangeHandler,
  );

  // Even complete silence produces a block every 20 ms. Support up to 4 hours
  // of continuous streaming without terminating on silence.
  function checkAudio() {
    if (v !== version) return;
    if (Date.now() - micSessionStart >= MAX_MIC_SESSION_MS) {
      sky.send("stop");
      reset();
      return;
    }
    if (micPaused || micState === "Reconnecting") {
      lastBlock = performance.now();
      audioTimer = setTimeout(checkAudio, 1000);
      return;
    }
    const remaining = 5000 - (performance.now() - lastBlock);
    if (remaining <= 0) return void attemptMicRecovery("stream_stalled");
    audioTimer = setTimeout(checkAudio, remaining);
  }
  const attached = await attachMicStream();
  if (!attached) return audioFailed();
  checkAudio();
  if (v === version && session.capture) {
    try {
      await capture();
    } catch (error) {
      // Cancelling one screen request leaves the microphone running.
      if (error !== screenCancelled) throw error;
    }
  }
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (input.value.trim()) {
    clearTimeout(startErrorTimer);
    closeSheet();
    // Keep a rejected edit in place. Only the main process can end review.
    if (lesson?.editor) sky.send("command", input.value, lesson.editor);
    else {
      sky.send("command", input.value);
      input.value = "";
    }
    refresh();
  } else if (lesson || prefs?.wayland || prefs?.voice === false) return;
  else if (voice) sky.send("stop");
  else await beginVoice();
};
// A second press while voice is still connecting would open another
// microphone that Stop never releases.
let starting;
// Stop clears the bar before a startup error shows. Only a new message or
// request may replace that error.
let startErrorTimer;
async function beginVoice(automatic = false, trialId) {
  if (lesson || starting === version) return;
  clearTimeout(startErrorTimer);
  if ($("sheet").dataset.kind === "offer") closeSheet();
  const requested = (starting = version);
  try {
    await startVoice(automatic, trialId);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send("stop");
    startErrorTimer = setTimeout(() => fail(e), 60);
  } finally {
    if (starting === requested) starting = undefined;
  }
}
// The bar was just opened. Listen, unless there's something to read first or
// the microphone isn't allowed yet. Opening the bar never asks for that.
let opened = false,
  // From opening until the first words. Typing is still possible then.
  waiting = false;
async function listenOnOpen() {
  if (!opened || !settled) return;
  opened = false;
  if (
    lesson ||
    prefs.oneWindow ||
    !prefs.onboarded ||
    !prefs.configured ||
    !prefs.autoListen
  )
    return;
  if (!["ready", "test"].includes(prefs.permissions.mic)) return;
  if (voice || busy || mode !== "idle" || input.value) return;
  if (!$("settings").hidden || !$("sheet").hidden) return;
  waiting = true;
  await beginVoice(true);
}
// Typing instead of speaking goes into the bar and stops listening.
function typeInstead(e) {
  const paused = mode === "paused";
  if (!waiting && !paused && !(mode === "listening" && !said)) return;
  if (e.metaKey || e.ctrlKey || e.altKey || [...e.key].length !== 1) return;
  if (e.key === " " && e.target.closest?.("button")) return;
  e.preventDefault();
  if (paused) show("idle");
  // After a pause the microphone can still be on.
  if (!paused || voice) {
    reset();
    sky.send("stop");
  }
  input.value += e.key;
  refresh();
  input.focus();
}
closeReply.onclick = () => {
  if (closeReply.hidden || $("sheet").dataset.kind !== "reply") return;
  closeSheet();
  refresh();
  input.focus();
};
$("stop").onclick = () => sky.send("stop");
$("carry").onclick = () => sky.send("next", "carry");
document.onkeydown = (e) => {
  if (e.isComposing) return;
  // Sending clears the prompt and turns Send into the microphone button.
  // A held Enter on either control must not toggle voice.
  if (
    e.key === "Enter" &&
    e.repeat &&
    (e.target === input || e.target === $("go"))
  )
    return e.preventDefault();
  // The practice buttons are in a separate window. Cross over only at
  // the ends of the idle bar, leaving the usual Tab order intact inside it.
  if (
    practice &&
    e.key === "Tab" &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    mode === "idle" &&
    !voice &&
    !busy &&
    $("settings").hidden &&
    $("sheet").hidden &&
    e.target === (e.shiftKey ? input : lastBarButton())
  ) {
    e.preventDefault();
    return sky.send("next", e.shiftKey ? "practice:last" : "practice");
  }
  if (e.key !== "Escape") return typeInstead(e);
  if (!$("settings").hidden) settingsBack();
  else if (!$("palette").hidden) {
    palettePinned = false;
    if (input.value.startsWith("/")) input.value = "";
    refresh();
  } else if (lesson || voice || busy || mode !== "idle") {
    sky.send("stop");
    reset();
    show("idle");
  } else if (!$("sheet").hidden) {
    const { kind } = $("sheet").dataset;
    if (kind === "notice" && updateRequest === undefined)
      sky.send("next", "dismiss");
    if (kind === "offer" && closing) sky.send("next", closing);
    closeSheet();
    refresh();
  } else sky.send("hide");
};
const screenCancelled = Error("Cancelled");
function capture() {
  if (opening) return opening;
  if (display) return Promise.resolve();
  const v = displayVersion;
  opening = (async () => {
    // Chromium keeps to a frame rate by dropping frames, even the last one
    // before the screen goes still. Then every picture is an old one.
    const s = await navigator.mediaDevices
      .getDisplayMedia({ video: true, audio: false })
      .catch((cause) => {
        // The source can fail even when Windows already allows sharing.
        throw Error(
          prefs?.platform === "win32" && cause?.name === "NotReadableError"
            ? "MidSky couldn’t see the screen. Check screen capture in Windows Settings."
            : "MidSky couldn’t see the screen.",
          { cause },
        );
      });
    if (v !== displayVersion) {
      s.getTracks().forEach((t) => t.stop());
      throw screenCancelled;
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      if (s === display) sky.send("stop");
    };
    video.srcObject = s;
    await video.play();
    if (v !== displayVersion) throw screenCancelled;
    opening = null;
  })().catch((error) => {
    if (v !== displayVersion) throw screenCancelled;
    releaseDisplay();
    throw error;
  });
  return opening;
}
const frameCanvas = document.createElement("canvas");
let lastSample,
  pendingFrame,
  captureEpoch = 0;

// Live samples about once a second. A burst of video frames is a hint
// that the monitor may still be presenting a scroll when the user asks.
function noteSample(track, previous) {
  try {
    if (
      track.getSettings().displaySurface !== "monitor" ||
      track.readyState !== "live" ||
      track.muted
    )
      return;
    const count = video.getVideoPlaybackQuality().totalVideoFrames;
    if (!Number.isSafeInteger(count) || count < 1) return;
    const at = performance.now();
    const elapsed = previous && at - previous.at;
    const moving =
      previous?.track === track &&
      elapsed >= 800 &&
      elapsed <= 1500 &&
      count - previous.count >= 8;
    lastSample = { track, at, count, moving };
  } catch {
    // Missing playback metadata leaves ordinary sampling unchanged.
  }
}

// The first callback can still present the old page. A still desktop
// might never produce another frame, so bound the wait before drawing.
function waitForMonitor(track) {
  const { promise, resolve } = Promise.withResolvers();
  const wait = { track, promise, finish };
  pendingFrame = wait;
  let callback,
    remaining = 2;
  const timer = setTimeout(finish, 120);
  function finish() {
    if (pendingFrame !== wait) return;
    pendingFrame = null;
    clearTimeout(timer);
    try {
      if (callback != null) video.cancelVideoFrameCallback(callback);
    } catch {
      // A track can disappear before the timer fires. Ignore late callbacks.
    }
    resolve();
  }
  function next() {
    if (pendingFrame !== wait) return;
    try {
      callback = video.requestVideoFrameCallback(() =>
        --remaining ? next() : finish(),
      );
    } catch {
      finish();
    }
  }
  next();
  return wait;
}
async function media(kind, arg, fresh = false, windowOnly = false) {
  if (fresh) {
    // Bind every GNOME recording to a new verified source. Leave the voice
    // session and any newer recording alone on failure or cancellation.
    releaseDisplay();
    const current = displayVersion;
    try {
      return await media(kind, arg);
    } finally {
      if (current === displayVersion) releaseDisplay();
    }
  }
  const current = displayVersion,
    epoch = captureEpoch;
  await capture();
  if (current !== displayVersion) throw screenCancelled;
  if (
    windowOnly &&
    display.getVideoTracks()[0]?.getSettings?.().displaySurface !== "window"
  ) {
    releaseDisplay();
    throw Error(
      "Focus the window, open the bar with your shortcut and type “use this window”.",
    );
  }
  const previous = lastSample;
  lastSample = null;
  if (!windowOnly && kind === "frame" && arg === "listening")
    noteSample(display.getVideoTracks()[0], previous);
  if (!windowOnly && kind === "frame" && arg === "request") {
    if (epoch !== captureEpoch) throw screenCancelled;
    let wait = pendingFrame;
    if (
      !wait &&
      previous?.moving &&
      performance.now() - previous.at <= 1500 &&
      previous.track === display.getVideoTracks()[0] &&
      typeof video.requestVideoFrameCallback === "function" &&
      typeof video.cancelVideoFrameCallback === "function"
    )
      wait = waitForMonitor(previous.track);
    if (wait) {
      await wait.promise;
      if (
        current !== displayVersion ||
        epoch !== captureEpoch ||
        display?.getVideoTracks()[0] !== wait.track ||
        wait.track.readyState !== "live" ||
        wait.track.muted
      )
        throw screenCancelled;
    }
  }
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  if (kind === "zoom") return detailSample(frameCanvas, video, arg);
  if (kind !== "crop")
    return drawScreen(frameCanvas, video, { x: 0, y: 0, width: w, height: h });
  const c = document.createElement("canvas");
  const r = arg;
  c.width = Math.max(1, Math.round((w * r.w) / 1000));
  c.height = Math.max(1, Math.round((h * r.h) / 1000));
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  return c.toDataURL();
}
function record(seconds) {
  const started = performance.now();
  const clock = (s) =>
    Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  const tick = () => {
    said = tr("Recording, {now} of {total}", {
      now: clock(
        Math.min(seconds, Math.floor((performance.now() - started) / 1000)),
      ),
      total: clock(seconds),
    });
    refresh();
  };
  show("recording");
  tick();
  announce(said);
  recordTimer = setInterval(tick, 500);
}
sky.on("ui", async (name, data) => {
  switch (name) {
    case "prefs":
      applyPrefs(data);
      break;
    case "open":
      openSettings(data);
      break;
    case "practice":
      if (!data) {
        if ($("live").textContent === practice) announce("");
        input.removeAttribute("aria-description");
        practice = "";
        break;
      }
      practice = [
        data.title,
        data.text,
        tr("Press Shift+Tab for {button}.", { button: data.button }),
      ].join(" ");
      input.setAttribute("aria-description", practice);
      announce(practice);
      break;
    case "focus":
      if ($("settings").hidden)
        (practice && data === "last" ? lastBarButton() : input).focus();
      break;
    case "opened":
      // Opening the bar again starts something new.
      if (mode === "paused") show("idle");
      opened = true;
      listenOnOpen();
      break;
    case "draft":
      input.value = data;
      refresh();
      break;
    case "lesson":
      if (!data) {
        if (lesson?.editor) input.value = "";
        if ($("sheet").dataset.kind === "reply") closeSheet();
      }
      lesson = data;
      if (lesson?.editor) {
        input.value = lesson.draft;
        input.focus();
      }
      refresh();
      break;
    case "listen":
      if (!voice) beginVoice(false, data);
      // Carry on can arrive before the first transcript, with the mic still on.
      else if (mode === "paused") show("listening");
      break;
    case "wake":
      if (data) {
        if (prefs) prefs.wakeWord = true;
        startWakeCapture();
      } else {
        if (prefs) prefs.wakeWord = false;
        stopWakeCapture();
      }
      break;
    case "wake:command":
      input.value = data;
      $("command").requestSubmit();
      break;
    case "review":
      // The question has its own window, right on top of the bar.
      if (data) show("waiting", tr("Waiting for you"));
      else if (mode === "waiting") show(voice ? "listening" : "working");
      break;
    case "status":
      clearTimeout(startErrorTimer);
      if (mode === "waiting" || mode === "recording") break;
      if (voice) waiting = false;
      show("working", data);
      break;
    case "listening":
      if (voice) show("listening");
      break;
    case "answering": {
      clearTimeout(startErrorTimer);
      // A reply that is still being written.
      mode = "working";
      said = tr("Answering");
      showReply(data);
      break;
    }
    case "partial":
      if (mode === "listening") {
        waiting = false;
        said = data;
        refresh();
      }
      break;
    case "record":
      record(data);
      break;
    case "end":
      finish(data);
      break;
    case "busy":
      busy = data;
      if (!busy && ["working", "recording", "waiting"].includes(mode))
        show(voice ? "listening" : "idle");
      refresh();
      break;
    case "offer":
      // Nothing to offer any more, for example after a rejected update.
      if (!data && $("sheet").dataset.kind === "offer") closeSheet();
      offer(data ?? null);
      break;
    case "update":
      // Progress stays where it is. Closing it doesn't stop the download.
      if ($("sheet").dataset.kind === "update")
        $("sheet").querySelector(".prog i").style.width = data.percent + "%";
      else if (!data.percent) {
        notice({ ...data, progress: 0 });
        $("sheet").dataset.kind = "update";
      }
      break;
    case "reset":
      reset();
      break;
    case "release":
      // A previous task can finish while the microphone is opening.
      releaseDisplay();
      break;
    case "cancel":
      captureEpoch++;
      pendingFrame?.finish();
      // Keep a ready stream for this voice session. A pending open belongs
      // to the cancelled command and must not hold up its replacement.
      if (opening) releaseDisplay();
      else if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send(
          "result",
          data.id,
          await media(data.kind, data.arg, data.fresh, data.windowOnly),
        );
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
