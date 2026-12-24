const { spawn: spawnProcess } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function sanitize(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/(?![\n\t ])[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1000);
}

function clampRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n)) return 1;
  return Math.min(2, Math.max(0.5, n));
}

function safeVoiceName(voice) {
  if (typeof voice !== "string") return "";
  const clean = voice.trim();
  return /^[a-zA-Z0-9 ._-]{1,64}$/.test(clean) ? clean : "";
}

function resolvePiper({
  platform = process.platform,
  arch = process.arch,
  piperDir,
  voice = "",
  exists = fs.existsSync,
  readdir = fs.readdirSync,
} = {}) {
  const osName =
    { darwin: "mac", win32: "win", linux: "linux" }[platform] || platform;
  const binName = platform === "win32" ? "piper.exe" : "piper";
  let userDataPiper = null;
  try {
    const electron = require("electron");
    if (electron?.app?.getPath) {
      userDataPiper = path.join(electron.app.getPath("userData"), "piper");
    }
  } catch {}
  const candidates = [
    piperDir,
    userDataPiper,
    process.resourcesPath ? path.join(process.resourcesPath, "piper") : null,
    path.join(__dirname, "..", "vendor", "piper", `${osName}-${arch}`),
    path.join(__dirname, "..", "vendor", "piper"),
  ].filter(Boolean);

  for (const dir of candidates) {
    const exe = path.join(dir, binName);
    if (!exists(exe)) continue;
    let model = "";
    const chosen = safeVoiceName(voice);
    if (chosen) {
      const named = path.join(
        dir,
        chosen.endsWith(".onnx") ? chosen : `${chosen}.onnx`,
      );
      if (exists(named)) model = named;
    }
    if (!model) {
      try {
        const onnx = readdir(dir).find((f) => f.endsWith(".onnx"));
        if (onnx) model = path.join(dir, onnx);
      } catch {}
    }
    if (model) return { exe, model, dir };
  }
  return null;
}

// Local OS speech synthesis with optional Piper TTS neural voice support.
// Falls back automatically to platform TTS when Piper is not installed.
function createSpeech({
  spawn = spawnProcess,
  platform = process.platform,
  arch = process.arch,
  piperDir,
  exists = fs.existsSync,
  readdir = fs.readdirSync,
  unlink = (file) => {
    try {
      fs.unlinkSync(file);
    } catch {}
  },
} = {}) {
  let active = null;
  let pendingWav = null;
  let lastEndedAt = 0;

  function cleanupWav() {
    if (!pendingWav) return;
    const file = pendingWav;
    pendingWav = null;
    unlink(file);
  }

  function stop() {
    if (active) {
      const child = active;
      active = null;
      lastEndedAt = Date.now();
      try {
        child.kill();
      } catch {}
    }
    cleanupWav();
  }

  function speakNative(clean, speed, chosenVoice, onDone) {
    let command, args, stdinText;
    if (platform === "darwin") {
      command = "say";
      args = speed !== 1 ? ["-r", String(Math.round(175 * speed))] : [];
      if (chosenVoice) args.push("-v", chosenVoice);
      args.push("--", clean);
    } else if (platform === "win32") {
      command = "powershell.exe";
      const winRate = Math.round((speed - 1) * 5); // -3 to +5
      const rateStmt = speed !== 1 ? `$s.Rate = ${winRate};` : "";
      const voiceStmt = chosenVoice ? `$s.SelectVoice('${chosenVoice}');` : "";
      args = [
        "-NoProfile",
        "-Command",
        `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ${rateStmt} ${voiceStmt} $s.Speak([Console]::In.ReadToEnd())`,
      ];
      stdinText = clean;
    } else if (platform === "linux") {
      command = "spd-say";
      const spdRate = Math.round((speed - 1) * 50);
      args = speed !== 1 ? ["-r", String(spdRate)] : [];
      if (chosenVoice) args.push("-y", chosenVoice);
      args.push("--", clean);
    } else {
      return false;
    }
    try {
      const child = spawn(command, args, {
        stdio: [
          stdinText !== undefined ? "pipe" : "ignore",
          "ignore",
          "ignore",
        ],
        windowsHide: true,
      });
      active = child;
      child.once("error", () => {
        if (active === child) active = null;
      });
      child.once("exit", (code) => {
        const finished = active === child;
        if (finished) {
          active = null;
          lastEndedAt = Date.now();
        }
        if (finished && code === 0) onDone?.();
      });
      if (stdinText !== undefined && child.stdin) {
        child.stdin.on("error", () => {});
        child.stdin.end(stdinText);
      }
      return true;
    } catch {
      active = null;
      return false;
    }
  }

  function playWavCommand(wavPath) {
    if (platform === "win32") {
      const escaped = wavPath.replace(/'/g, "''");
      return {
        command: "powershell.exe",
        args: [
          "-NoProfile",
          "-Command",
          `$p = New-Object System.Media.SoundPlayer('${escaped}'); $p.PlaySync()`,
        ],
      };
    }
    if (platform === "darwin") return { command: "afplay", args: [wavPath] };
    if (platform === "linux") return { command: "aplay", args: [wavPath] };
    return null;
  }

  function speakPiper(piper, clean, speed, chosenVoice, onDone) {
    const wavPath = path.join(
      os.tmpdir(),
      `midsky-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`,
    );
    const args = ["--model", piper.model, "--output_file", wavPath];
    if (speed !== 1) args.push("--length_scale", (1 / speed).toFixed(2));
    try {
      const synth = spawn(piper.exe, args, {
        cwd: piper.dir,
        stdio: ["pipe", "ignore", "ignore"],
        windowsHide: true,
      });
      active = synth;
      pendingWav = wavPath;
      let fellBack = false;
      const fallback = () => {
        if (fellBack || active !== synth) return;
        fellBack = true;
        active = null;
        cleanupWav();
        speakNative(clean, speed, chosenVoice, onDone);
      };
      synth.once("error", fallback);
      synth.once("exit", (code) => {
        if (active !== synth) return cleanupWav();
        if (code !== 0) return fallback();
        const playerSpec = playWavCommand(wavPath);
        if (!playerSpec) return fallback();
        try {
          const player = spawn(playerSpec.command, playerSpec.args, {
            stdio: ["ignore", "ignore", "ignore"],
            windowsHide: true,
          });
          active = player;
          player.once("error", () => {
            if (active === player) active = null;
            cleanupWav();
          });
          player.once("exit", (playCode) => {
            const finished = active === player;
            if (finished) {
              active = null;
              lastEndedAt = Date.now();
            }
            cleanupWav();
            if (finished && playCode === 0) onDone?.();
          });
        } catch {
          active = null;
          cleanupWav();
        }
      });
      if (synth.stdin) {
        synth.stdin.on("error", () => {});
        synth.stdin.end(clean);
      }
      return true;
    } catch {
      active = null;
      cleanupWav();
      return speakNative(clean, speed, chosenVoice, onDone);
    }
  }

  function hasPiper(voice = "") {
    return !!resolvePiper({ platform, arch, piperDir, voice, exists, readdir });
  }

  function speak(text, { rate = 1, voice = "", onDone } = {}) {
    const clean = sanitize(text);
    if (!clean) return false;
    stop();
    const speed = clampRate(rate);
    const chosenVoice = safeVoiceName(voice);
    const piper = resolvePiper({
      platform,
      arch,
      piperDir,
      voice: chosenVoice,
      exists,
      readdir,
    });
    if (piper) return speakPiper(piper, clean, speed, chosenVoice, onDone);
    return speakNative(clean, speed, chosenVoice, onDone);
  }

  function isSpeaking() {
    return active !== null;
  }

  function isBusyOrCooling(cooldownMs = 550) {
    return active !== null || Date.now() - lastEndedAt < cooldownMs;
  }

  return {
    speak,
    stop,
    isSpeaking,
    isBusyOrCooling,
    hasPiper,
    sanitize,
    clampRate,
    safeVoiceName,
  };
}

// Speaks completed sentences incrementally as text streams in, without
// repeating already-spoken text when the final reply arrives.
function createStreamingSpeaker(tts) {
  let spokenOffset = 0;
  let queue = [];
  let draining = false;
  let lastOpts = {};

  function drain() {
    if (draining || !queue.length) return;
    draining = true;
    const chunk = queue.shift();
    const ok = tts.speak(chunk, {
      ...lastOpts,
      onDone: () => {
        draining = false;
        drain();
      },
    });
    if (!ok) {
      draining = false;
      drain();
    }
  }

  function push(fullText, opts = {}) {
    if (typeof fullText !== "string" || !fullText) return;
    lastOpts = opts;
    if (fullText.length < spokenOffset) spokenOffset = 0;
    const tail = fullText.slice(spokenOffset);
    const match = /^([\s\S]*?(?:[.!?](?:\s+|$)|\n+))/.exec(tail);
    if (match && match[1].trim().length >= 8) {
      spokenOffset += match[1].length;
      queue.push(match[1].trim());
      drain();
    }
  }

  function flush(finalText, opts = {}) {
    lastOpts = opts;
    if (typeof finalText === "string" && finalText) {
      if (finalText.length < spokenOffset) spokenOffset = 0;
      const rest = finalText.slice(spokenOffset).trim();
      if (rest) {
        queue.push(rest);
        drain();
      }
    }
    spokenOffset = 0;
  }

  function stop() {
    spokenOffset = 0;
    queue = [];
    draining = false;
    tts.stop();
  }

  return { push, flush, stop };
}

module.exports = {
  createSpeech,
  createStreamingSpeaker,
  resolvePiper,
  sanitize,
  clampRate,
  safeVoiceName,
};
