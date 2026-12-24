const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const {
  createSpeech,
  createStreamingSpeaker,
  sanitize,
} = require("../app/tts");
const { setOption } = require("../app/options");

function mockSpawn() {
  const calls = [];
  const spawn = (command, args, opts) => {
    const child = new EventEmitter();
    child.stdin = opts.stdio?.[0] === "pipe" ? new PassThrough() : null;
    child.killed = false;
    child.kill = () => {
      child.killed = true;
      child.emit("exit", 0);
    };
    calls.push({ command, args, opts, child });
    return child;
  };
  return { spawn, calls };
}

test("sanitize strips control characters and caps length", () => {
  assert.equal(sanitize("  Hello\u001b[2K\nworld\t! "), "Hello [2K world !");
  assert.equal(sanitize(""), "");
  assert.equal(sanitize(null), "");
  assert.equal(sanitize("a".repeat(1500)).length, 1000);
});

test("createSpeech spawns platform speech safely and stops previous utterance", () => {
  const win = mockSpawn();
  const winTts = createSpeech({
    spawn: win.spawn,
    platform: "win32",
    exists: () => false,
  });
  assert.equal(winTts.speak("Hello world"), true);
  assert.equal(win.calls.length, 1);
  assert.equal(win.calls[0].command, "powershell.exe");
  assert.equal(win.calls[0].child.stdin.read().toString(), "Hello world");

  assert.equal(winTts.speak("Second"), true);
  assert.equal(win.calls[0].child.killed, true);
  assert.equal(win.calls.length, 2);
  winTts.stop();
  assert.equal(win.calls[1].child.killed, true);

  const mac = mockSpawn();
  const macTts = createSpeech({ spawn: mac.spawn, platform: "darwin" });
  assert.equal(macTts.speak("Hello Mac"), true);
  assert.equal(mac.calls[0].command, "say");
  assert.deepEqual(mac.calls[0].args, ["--", "Hello Mac"]);

  const linux = mockSpawn();
  const linuxTts = createSpeech({ spawn: linux.spawn, platform: "linux" });
  assert.equal(linuxTts.speak("Hello Linux"), true);
  assert.equal(linux.calls[0].command, "spd-say");
  assert.deepEqual(linux.calls[0].args, ["--", "Hello Linux"]);
});

test("speakReplies option validates boolean values", () => {
  assert.deepEqual(setOption({}, "speakReplies", true), { speakReplies: true });
  assert.throws(() => setOption({}, "speakReplies", "yes"));
});

test("createSpeech uses Piper TTS when available and cleans up WAV", () => {
  const { spawn, calls } = mockSpawn();
  const piperDir = path.join("C:", "midsky", "vendor", "piper", "win-x64");
  const unlinked = [];
  const tts = createSpeech({
    spawn,
    platform: "win32",
    piperDir,
    exists: (p) =>
      p === path.join(piperDir, "piper.exe") ||
      p === path.join(piperDir, "en_US-lessac-medium.onnx"),
    readdir: () => ["en_US-lessac-medium.onnx"],
    unlink: (file) => unlinked.push(file),
  });

  assert.equal(tts.hasPiper(), true);
  assert.equal(tts.speak("Hello Piper", { rate: 1.25 }), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, path.join(piperDir, "piper.exe"));
  assert.ok(calls[0].args.includes("--model"));
  assert.ok(calls[0].args.includes("--length_scale"));
  assert.equal(calls[0].child.stdin.read().toString(), "Hello Piper");

  calls[0].child.emit("exit", 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].command, "powershell.exe");
  assert.match(calls[1].args[2], /SoundPlayer/);

  calls[1].child.emit("exit", 0);
  assert.equal(unlinked.length, 1);
  assert.equal(tts.isSpeaking(), false);
});

test("createSpeech invokes onDone on clean exit and skips it on stop()", () => {
  const { spawn, calls } = mockSpawn();
  const tts = createSpeech({ spawn, platform: "win32", exists: () => false });
  let doneCount = 0;
  tts.speak("Finished", { onDone: () => doneCount++ });
  calls[0].child.emit("exit", 0);
  assert.equal(doneCount, 1);

  tts.speak("Interrupted", { onDone: () => doneCount++ });
  tts.stop();
  assert.equal(doneCount, 1);
});

test("createStreamingSpeaker speaks sentences incrementally while typing without repeating", () => {
  const { spawn, calls } = mockSpawn();
  const tts = createSpeech({ spawn, platform: "win32", exists: () => false });
  const speaker = createStreamingSpeaker(tts);

  speaker.push("Hello world. ");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].child.stdin.read().toString(), "Hello world.");
  assert.equal(tts.isBusyOrCooling(), true);

  // Simulate partial streaming adding a second sentence while first is speaking
  speaker.push("Hello world. Second part");
  assert.equal(calls.length, 1);

  calls[0].child.emit("exit", 0);
  speaker.flush("Hello world. Second part done!");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].child.stdin.read().toString(), "Second part done!");

  speaker.stop();
  assert.equal(calls[1].child.killed, true);
});

test("createSpeech falls back to System.Speech when Piper is missing or fails", () => {
  const missing = mockSpawn();
  const fallbackTts = createSpeech({
    spawn: missing.spawn,
    platform: "win32",
    piperDir: "C:\\missing-piper",
    exists: () => false,
  });
  assert.equal(fallbackTts.hasPiper(), false);
  assert.equal(fallbackTts.speak("Fallback voice"), true);
  assert.equal(missing.calls[0].command, "powershell.exe");
  assert.match(missing.calls[0].args[2], /SpeechSynthesizer/);

  const failing = mockSpawn();
  const piperDir = path.join("C:", "midsky", "vendor", "piper", "win-x64");
  const unlinked = [];
  const retryTts = createSpeech({
    spawn: failing.spawn,
    platform: "win32",
    piperDir,
    exists: (p) =>
      p === path.join(piperDir, "piper.exe") ||
      p === path.join(piperDir, "en_US-lessac-medium.onnx"),
    readdir: () => ["en_US-lessac-medium.onnx"],
    unlink: (file) => unlinked.push(file),
  });
  assert.equal(retryTts.speak("Recover"), true);
  failing.calls[0].child.emit("exit", 1);
  assert.equal(failing.calls.length, 2);
  assert.equal(failing.calls[1].command, "powershell.exe");
  assert.match(failing.calls[1].args[2], /SpeechSynthesizer/);
  assert.equal(unlinked.length, 1);
});
