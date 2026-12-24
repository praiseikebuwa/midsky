const ADAPTERS = {
  browser: {
    type: "browser",
    match: /\b(?:chrome|edge|firefox|safari|brave|arc|opera|browser)\b/i,
    consequential: new Set([
      "submit_form",
      "download",
      "close_all",
      "clear_data",
    ]),
    identifyWindow(title = "") {
      return {
        category: "browser",
        pageTitle: String(title)
          .replace(
            /\s*[-–—]\s*(Google Chrome|Microsoft Edge|Mozilla Firefox|Brave|Arc).*$/i,
            "",
          )
          .trim(),
      };
    },
    roles: {
      address_bar: /address|url|search with|omnibox/i,
      new_tab: /new tab/i,
      back: /\bback\b/i,
      refresh: /reload|refresh/i,
    },
    commands: ["new tab", "refresh page", "summarize page", "extract links"],
    workflows: ["research-export"],
  },
  code_editor: {
    type: "code_editor",
    match:
      /\b(?:visual studio code|vscode|code|cursor|webstorm|intellij|pycharm|antigravity|sublime|neovim)\b/i,
    consequential: new Set([
      "commit",
      "push",
      "delete_file",
      "run_destructive",
    ]),
    identifyWindow(title = "") {
      const parts = String(title).split(/\s+[-–—]\s+/);
      return {
        category: "code_editor",
        file: parts[0]?.trim() || "",
        project: parts[1]?.trim() || "",
      };
    },
    roles: {
      explorer: /explorer|files/i,
      terminal: /terminal/i,
      search: /search|find/i,
      run_button: /run|debug/i,
    },
    commands: [
      "open coding",
      "run approved tests",
      "refresh git",
      "find symbol",
    ],
    workflows: ["code-review"],
  },
  terminal: {
    type: "terminal",
    match:
      /\b(?:windows terminal|powershell|cmd|command prompt|iterm|terminal|wezterm|alacritty|bash|zsh)\b/i,
    consequential: new Set(["execute_destructive", "kill_process"]),
    identifyWindow(title = "") {
      return { category: "terminal", shell: String(title).trim() };
    },
    roles: {
      new_tab: /new tab/i,
      split_pane: /split/i,
    },
    commands: ["explain last error", "check git status"],
    workflows: [],
  },
  file_manager: {
    type: "file_manager",
    match: /\b(?:explorer|file explorer|finder|files|nautilus|dolphin)\b/i,
    consequential: new Set(["delete", "move", "rename", "overwrite"]),
    identifyWindow(title = "") {
      return { category: "file_manager", folder: String(title).trim() };
    },
    roles: {
      search_box: /search/i,
      address_bar: /address|location/i,
      new_folder: /new folder/i,
    },
    commands: ["organize downloads", "find duplicates", "undo file"],
    workflows: ["organize-downloads"],
  },
  office: {
    type: "office",
    match:
      /\b(?:word|excel|powerpoint|libreoffice|onenote|docs|sheets|slides)\b/i,
    consequential: new Set(["send", "overwrite", "delete", "export"]),
    identifyWindow(title = "") {
      return { category: "office", document: String(title).trim() };
    },
    roles: {
      save_button: /\bsave\b/i,
      export_button: /export|share/i,
      insert_menu: /insert/i,
    },
    commands: ["open studio", "summarize document", "export pdf"],
    workflows: [],
  },
  image_editor: {
    type: "image_editor",
    match:
      /\b(?:photoshop|gimp|figma|paint|krita|affinity photo|illustrator)\b/i,
    consequential: new Set(["export", "overwrite", "flatten"]),
    identifyWindow(title = "") {
      return { category: "image_editor", canvas: String(title).trim() };
    },
    roles: {
      export_button: /export/i,
      layers_panel: /layers/i,
    },
    commands: ["export image", "find export button"],
    workflows: [],
  },
  video_editor: {
    type: "video_editor",
    match:
      /\b(?:premiere|davinci resolve|capcut|final cut|shotcut|kdenlive|obs)\b/i,
    consequential: new Set(["render", "export", "delete_clip"]),
    identifyWindow(title = "") {
      return { category: "video_editor", project: String(title).trim() };
    },
    roles: {
      export_button: /export|render/i,
      timeline: /timeline/i,
      record_button: /record/i,
    },
    commands: ["export video", "audio summarize"],
    workflows: [],
  },
  communication: {
    type: "communication",
    match:
      /\b(?:slack|discord|teams|zoom|outlook|thunderbird|mail|telegram|whatsapp)\b/i,
    consequential: new Set([
      "send_message",
      "send_email",
      "start_call",
      "leave_meeting",
    ]),
    identifyWindow(title = "") {
      return { category: "communication", channel: String(title).trim() };
    },
    roles: {
      message_box: /message|reply|compose/i,
      send_button: /\bsend\b/i,
      mute_button: /\bmute\b/i,
    },
    commands: ["email list", "summarize notifications", "calendar upcoming"],
    workflows: ["inbox-triage", "morning-brief"],
  },
};

function detectAdapter(appName = "", windowTitle = "") {
  const combined = `${appName} ${windowTitle}`.trim();
  for (const adapter of Object.values(ADAPTERS)) {
    if (adapter.match.test(combined)) return adapter;
  }
  return null;
}

function identifyUiElements(adapter, controls = []) {
  if (!adapter || !Array.isArray(controls)) return [];
  const matched = [];
  for (const ctrl of controls) {
    const label = String(ctrl?.name || ctrl?.label || "").trim();
    if (!label) continue;
    for (const [role, re] of Object.entries(adapter.roles || {})) {
      if (re.test(label)) {
        matched.push({
          role,
          label,
          source: ctrl.id ? "accessibility_id" : "accessibility_name",
        });
        break;
      }
    }
  }
  return matched;
}

function inspectApplication({ app = "", window = "", controls = [] } = {}) {
  const adapter = detectAdapter(app, window);
  if (!adapter) {
    return {
      recognized: false,
      app: String(app || ""),
      window: String(window || ""),
      type: "generic",
      context: { window: String(window || "") },
      uiElements: [],
      contextualCommands: ["what is on screen?", "translate screen"],
      workflows: [],
      requiresApproval: (action) =>
        /^(?:delete|send|submit|overwrite|pay)/i.test(String(action || "")),
    };
  }
  return {
    recognized: true,
    app: String(app || ""),
    window: String(window || ""),
    type: adapter.type,
    context: adapter.identifyWindow(window),
    uiElements: identifyUiElements(adapter, controls),
    contextualCommands: [...adapter.commands],
    workflows: [...adapter.workflows],
    requiresApproval: (action) =>
      adapter.consequential.has(String(action || "").toLowerCase()),
  };
}

module.exports = {
  ADAPTERS,
  detectAdapter,
  identifyUiElements,
  inspectApplication,
};
