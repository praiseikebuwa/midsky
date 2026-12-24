const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { randomUUID } = require("node:crypto");

const execFileAsync = promisify(execFile);

const FORBIDDEN_SCRIPT_PATTERNS = [
  /\bos\.system\s*\(/,
  /\bsubprocess\b/,
  /\bsocket\b/,
  /\burllib\b/,
  /\brequests\b/,
  /\bhttp\.client\b/,
  /\bctypes\b/,
  /\bshutil\.rmtree\s*\(/,
  /\b__import__\s*\(/,
  /\beval\s*\(/,
  /\bexec\s*\(/,
];

function validateBlenderScript(script) {
  const code = String(script || "");
  if (!code.trim()) throw Error("Blender script cannot be empty.");
  if (code.length > 200_000) throw Error("Blender script exceeds 200KB limit.");
  for (const re of FORBIDDEN_SCRIPT_PATTERNS) {
    if (re.test(code)) {
      throw Error(`Unsafe Python construct rejected in Blender script: ${re}`);
    }
  }
  return true;
}

function assertApprovedPath(targetPath, approvedDirs = []) {
  if (!targetPath) return null;
  const resolved = path.resolve(String(targetPath));
  if (/(?:^|[\\/])\.\.(?:$|[\\/])/.test(String(targetPath))) {
    throw Error("Path traversal sequence rejected.");
  }
  if (approvedDirs.length > 0) {
    const allowed = approvedDirs.some((dir) => {
      const base = path.resolve(dir);
      return resolved === base || resolved.startsWith(base + path.sep);
    });
    if (!allowed) {
      throw Error(`Path "${resolved}" is outside approved directories.`);
    }
  }
  return resolved;
}

function candidateBlenderPaths() {
  if (process.platform === "win32") {
    const roots = [
      "C:\\Program Files\\Blender Foundation",
      "C:\\Program Files (x86)\\Blender Foundation",
      path.join(
        process.env.LOCALAPPDATA || "",
        "Programs",
        "Blender Foundation",
      ),
    ].filter(Boolean);
    const found = [];
    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      try {
        for (const entry of fs.readdirSync(root)) {
          const exe = path.join(root, entry, "blender.exe");
          if (fs.existsSync(exe)) found.push(exe);
        }
      } catch {}
    }
    return found.sort().reverse();
  }
  if (process.platform === "darwin") {
    return ["/Applications/Blender.app/Contents/MacOS/Blender"];
  }
  return ["/usr/bin/blender", "/usr/local/bin/blender", "/snap/bin/blender"];
}

async function detectBlender() {
  const candidates = ["blender", ...candidateBlenderPaths()];
  for (const cmd of candidates) {
    if (cmd !== "blender" && !fs.existsSync(cmd)) continue;
    try {
      const { stdout } = await execFileAsync(cmd, ["--version"], {
        timeout: 5000,
        windowsHide: true,
      });
      const match = /Blender\s+(\d+\.\d+(?:\.\d+)?)/i.exec(stdout || "");
      if (match) {
        return {
          installed: true,
          executable: cmd,
          version: match[1],
        };
      }
    } catch {}
  }
  return { installed: false, executable: null, version: null };
}

async function executeBlenderScript({
  executable = null,
  script,
  blendFile = null,
  background = true,
  timeoutMs = 90_000,
  signal = null,
  approvedDirs = [],
} = {}) {
  validateBlenderScript(script);
  signal?.throwIfAborted?.();

  const resolvedBlend = blendFile
    ? assertApprovedPath(blendFile, approvedDirs)
    : null;

  const exe = executable || (await detectBlender()).executable;
  if (!exe) {
    throw Error("Blender is not installed or could not be located.");
  }

  const tmpScript = path.join(
    os.tmpdir(),
    `midsky-bpy-${randomUUID().slice(0, 8)}.py`,
  );
  fs.writeFileSync(tmpScript, script, { encoding: "utf8", mode: 0o600 });

  const args = [];
  if (background) args.push("-b");
  if (resolvedBlend && fs.existsSync(resolvedBlend)) args.push(resolvedBlend);
  args.push("--python-exit-code", "1", "--python", tmpScript);

  try {
    const { stdout, stderr } = await execFileAsync(exe, args, {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      ...(signal ? { signal } : {}),
      windowsHide: true,
    });
    let result = null;
    const lines = String(stdout || "").split(/\r?\n/);
    for (const line of lines) {
      if (line.startsWith("MIDSKY_RESULT:")) {
        try {
          result = JSON.parse(line.slice("MIDSKY_RESULT:".length));
        } catch {}
      }
    }
    return {
      ok: true,
      executable: exe,
      result,
      stdout: String(stdout || "").slice(-4000),
      stderr: String(stderr || "").slice(-2000),
    };
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      throw Error("Blender operation cancelled.");
    }
    throw Error(
      `Blender execution failed: ${err?.stderr || err?.message || err}`,
    );
  } finally {
    fs.rmSync(tmpScript, { force: true });
  }
}

async function launchBlender({
  executable = null,
  blendFile = null,
  approvedDirs = [],
} = {}) {
  const exe = executable || (await detectBlender()).executable;
  if (!exe) throw Error("Blender is not installed.");
  const args = [];
  if (blendFile) {
    args.push(assertApprovedPath(blendFile, approvedDirs));
  }
  const child = spawn(exe, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
  return { launched: true, pid: child.pid, executable: exe };
}

module.exports = {
  validateBlenderScript,
  assertApprovedPath,
  detectBlender,
  executeBlenderScript,
  launchBlender,
};
