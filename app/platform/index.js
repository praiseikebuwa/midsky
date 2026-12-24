const PLATFORM_ADAPTERS = Object.freeze({
  win32: {
    platform: "win32",
    name: "Windows",
    capabilities: {
      screenCapture: { supported: true, mechanism: "desktopCapturer / DXGI" },
      accessibility: {
        supported: true,
        mechanism: "UI Automation (midsky-controls.exe)",
      },
      keyboardInput: { supported: true, mechanism: "SendInput (native.js)" },
      mouseInput: {
        supported: true,
        mechanism: "SendInput + ClipCursor (native.js)",
      },
      windowManagement: {
        supported: true,
        mechanism: "Win32 HWND (native.js)",
      },
      permissions: {
        supported: true,
        mechanism: "Windows Privacy Settings + ACLs",
      },
      audioDevices: {
        supported: true,
        mechanism: "WebAudio + CoreAudio + Piper/Whisper",
      },
      browserIntegration: { supported: true, mechanism: "Playwright / CDP" },
      appDiscovery: {
        supported: true,
        mechanism: "Start Menu / Registry / Path",
      },
    },
    limitations: [
      "POSIX 0o600 file modes do not restrict Windows ACLs; use icacls and safeStorage.",
    ],
  },
  darwin: {
    platform: "darwin",
    name: "macOS",
    capabilities: {
      screenCapture: {
        supported: true,
        mechanism: "ScreenCaptureKit / desktopCapturer",
      },
      accessibility: { supported: true, mechanism: "AXUIElement (native.js)" },
      keyboardInput: { supported: true, mechanism: "CGEvent (native.js)" },
      mouseInput: { supported: true, mechanism: "CGEvent (native.js)" },
      windowManagement: { supported: true, mechanism: "NSWorkspace / Quartz" },
      permissions: {
        supported: true,
        mechanism: "TCC (Accessibility, Screen, Mic)",
      },
      audioDevices: {
        supported: true,
        mechanism: "CoreAudio + say / Piper / Whisper",
      },
      browserIntegration: { supported: true, mechanism: "Playwright / CDP" },
      appDiscovery: { supported: true, mechanism: "/Applications + Spotlight" },
    },
    limitations: [
      "Requires explicit macOS TCC grants for Accessibility, Screen Recording, and Microphone.",
    ],
  },
  linux: {
    platform: "linux",
    name: "Linux",
    capabilities: {
      screenCapture: {
        supported: true,
        mechanism: "X11 / PipeWire Portal (gnome.js)",
      },
      accessibility: {
        supported: true,
        mechanism: "AT-SPI (X11); partial on Wayland",
      },
      keyboardInput: {
        supported: true,
        mechanism: "XTest (X11) / wtype (Wayland)",
      },
      mouseInput: {
        supported: true,
        mechanism: "XTest (X11) / ydotool (Wayland)",
      },
      windowManagement: {
        supported: true,
        mechanism: "EWMH (X11) / compositor IPC (Hyprland/Sway/niri)",
      },
      permissions: {
        supported: true,
        mechanism: "XDG Portal + file mode 0o600",
      },
      audioDevices: {
        supported: true,
        mechanism: "PulseAudio/PipeWire + spd-say / Piper",
      },
      browserIntegration: { supported: true, mechanism: "Playwright / CDP" },
      appDiscovery: { supported: true, mechanism: ".desktop entries" },
    },
    limitations: [
      "Wayland numbered-control parity and bundled whisper-server packaging require X11 or external server setup.",
    ],
  },
});

function getPlatformAdapter(platform = process.platform) {
  return PLATFORM_ADAPTERS[platform] || null;
}

module.exports = { PLATFORM_ADAPTERS, getPlatformAdapter };
