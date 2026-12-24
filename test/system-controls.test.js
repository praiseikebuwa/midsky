const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseVolumeCommand,
  setSystemVolume,
} = require("../app/system-controls");

test("parseVolumeCommand parses set, delta, and mute commands", () => {
  assert.deepEqual(parseVolumeCommand("reduce my volume to 20%"), {
    action: "set",
    level: 20,
  });
  assert.deepEqual(parseVolumeCommand("can you set my volume to 50%"), {
    action: "set",
    level: 50,
  });
  assert.deepEqual(parseVolumeCommand("set volume to 75"), {
    action: "set",
    level: 75,
  });
  assert.deepEqual(parseVolumeCommand("volume up"), {
    action: "delta",
    delta: 10,
  });
  assert.deepEqual(parseVolumeCommand("lower the volume"), {
    action: "delta",
    delta: -10,
  });
  assert.deepEqual(parseVolumeCommand("mute"), {
    action: "mute",
    muted: true,
  });
  assert.equal(parseVolumeCommand("open chrome"), null);
});

test("setSystemVolume invokes platform command cleanly", async () => {
  const calls = [];
  const execFile = (cmd, args, optsOrCb, maybeCb) => {
    const cb = typeof optsOrCb === "function" ? optsOrCb : maybeCb;
    calls.push({ cmd, args });
    cb(null, "20");
  };
  const msg = await setSystemVolume(
    { action: "set", level: 20 },
    { platform: "win32", execFile },
  );
  assert.equal(msg, "Volume set to 20%.");
  assert.equal(calls[0].cmd, "powershell.exe");
});
