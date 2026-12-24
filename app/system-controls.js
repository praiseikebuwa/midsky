const { execFile: execFileCb } = require("node:child_process");

function parseVolumeCommand(input) {
  let text = String(input || "")
    .trim()
    .replace(/[.!?。]+$/u, "")
    .replace(
      /^(?:hey\s+midsky[,\s]+|please\s+|can\s+you\s+|could\s+you\s+|would\s+you\s+)+/i,
      "",
    )
    .trim();
  if (!text) return null;

  if (/^(?:mute(?:\s+(?:the\s+)?(?:volume|sound|audio))?)$/i.test(text)) {
    return { action: "mute", muted: true };
  }
  if (/^(?:unmute(?:\s+(?:the\s+)?(?:volume|sound|audio))?)$/i.test(text)) {
    return { action: "mute", muted: false };
  }

  const setMatch =
    /^(?:(?:set|change|adjust|reduce|lower|raise|increase|turn|make|put)\s+(?:my\s+|the\s+)?(?:volume|sound|audio)(?:\s+(?:down|up))?\s+(?:to\s+|at\s+)?|volume\s+(?:to\s+|at\s+)?)(\d{1,3})\s*%?$/i.exec(
      text,
    );
  if (setMatch) {
    const level = Math.max(0, Math.min(100, Number(setMatch[1])));
    return { action: "set", level };
  }

  if (
    /^(?:turn\s+up|increase|raise)\s+(?:my\s+|the\s+)?(?:volume|sound|audio)|^volume\s+up$/i.test(
      text,
    )
  ) {
    return { action: "delta", delta: 10 };
  }
  if (
    /^(?:turn\s+down|decrease|lower|reduce)\s+(?:my\s+|the\s+)?(?:volume|sound|audio)|^volume\s+down$/i.test(
      text,
    )
  ) {
    return { action: "delta", delta: -10 };
  }

  return null;
}

function windowsVolumeScript(cmd) {
  const core = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr pNotify);
  int UnregisterControlChangeNotify(IntPtr pNotify);
  int GetChannelCount(out uint pnChannelCount);
  int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int GetMasterVolumeLevel(out float pfLevelDB);
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int NotImpl(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
public class AudioVol {
  static IAudioEndpointVolume Ep() {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice dev; en.GetDefaultAudioEndpoint(0, 1, out dev);
    var iid = typeof(IAudioEndpointVolume).GUID; object o;
    dev.Activate(ref iid, 23, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
  public static void Set(float v) { Ep().SetMasterVolumeLevelScalar(v, Guid.Empty); }
  public static float Get() { float v; Ep().GetMasterVolumeLevelScalar(out v); return v; }
  public static void Mute(bool m) { Ep().SetMute(m, Guid.Empty); }
}
"@
`;
  if (cmd.action === "mute") {
    return `${core}; [AudioVol]::Mute($${cmd.muted ? "true" : "false"})`;
  }
  if (cmd.action === "set") {
    const scalar = (cmd.level / 100).toFixed(2);
    return `${core}; [AudioVol]::Mute($false); [AudioVol]::Set(${scalar})`;
  }
  const d = (cmd.delta / 100).toFixed(2);
  return `${core}; $cur = [AudioVol]::Get(); $next = [Math]::Max(0.0, [Math]::Min(1.0, $cur + (${d}))); [AudioVol]::Set([float]$next); [Math]::Round($next * 100)`;
}

function setSystemVolume(
  cmd,
  { platform = process.platform, execFile = execFileCb } = {},
) {
  return new Promise((resolve, reject) => {
    if (!cmd) return reject(Error("Invalid volume command."));
    if (platform === "win32") {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-Command", windowsVolumeScript(cmd)],
        { windowsHide: true },
        (err, stdout) => {
          if (err) return reject(err);
          if (cmd.action === "mute")
            return resolve(cmd.muted ? "Volume muted." : "Volume unmuted.");
          if (cmd.action === "set")
            return resolve(`Volume set to ${cmd.level}%.`);
          const pct = Number(String(stdout || "").trim());
          return resolve(
            Number.isFinite(pct) ? `Volume set to ${pct}%.` : "Volume updated.",
          );
        },
      );
      return;
    }
    if (platform === "darwin") {
      const script =
        cmd.action === "mute"
          ? `set volume output muted ${cmd.muted}`
          : cmd.action === "set"
            ? `set volume output volume ${cmd.level}`
            : `set volume output volume ((output volume of (get volume settings)) + (${cmd.delta}))`;
      execFile("osascript", ["-e", script], (err) => {
        if (err) return reject(err);
        if (cmd.action === "mute")
          return resolve(cmd.muted ? "Volume muted." : "Volume unmuted.");
        if (cmd.action === "set")
          return resolve(`Volume set to ${cmd.level}%.`);
        return resolve("Volume updated.");
      });
      return;
    }
    if (platform === "linux") {
      const args =
        cmd.action === "mute"
          ? ["set-sink-mute", "@DEFAULT_SINK@", cmd.muted ? "1" : "0"]
          : cmd.action === "set"
            ? ["set-sink-volume", "@DEFAULT_SINK@", `${cmd.level}%`]
            : [
                "set-sink-volume",
                "@DEFAULT_SINK@",
                `${cmd.delta >= 0 ? "+" : ""}${cmd.delta}%`,
              ];
      execFile("pactl", args, (err) => {
        if (err) return reject(err);
        if (cmd.action === "mute")
          return resolve(cmd.muted ? "Volume muted." : "Volume unmuted.");
        if (cmd.action === "set")
          return resolve(`Volume set to ${cmd.level}%.`);
        return resolve("Volume updated.");
      });
      return;
    }
    reject(Error("Volume control is not supported on this platform."));
  });
}

module.exports = { parseVolumeCommand, setSystemVolume };
