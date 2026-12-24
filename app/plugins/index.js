const { fork } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");

const ALLOWED_PLUGIN_PERMS = new Set(["command", "panel", "read_kb"]);
const PLUGIN_TYPES = new Set([
  "ai_tool",
  "browser_integration",
  "desktop_adapter",
  "document_processor",
  "data_tool",
  "workflow_extension",
  "service_connector",
]);
const FORBIDDEN_PATHS_RE = /preferences\.json|secret|key|\.env/i;

class PluginHost {
  constructor() {
    this.plugins = new Map();
    this.commands = new Map();
  }

  register({
    id,
    name,
    version = "1.0.0",
    developer = "local",
    type = "ai_tool",
    description = "",
    permissions = [],
    dependencies = [],
    supportedPlatforms = ["win32", "darwin", "linux"],
    entryPoints = {},
    consent = true,
    handler,
  }) {
    if (consent !== true)
      throw Error("Installing a plugin requires explicit user consent.");
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(id))
      throw Error(`Invalid plugin ID: ${id}`);
    if (!PLUGIN_TYPES.has(type))
      throw Error(`Unsupported plugin type: ${type}`);
    for (const perm of permissions) {
      if (!ALLOWED_PLUGIN_PERMS.has(perm)) {
        throw Error(`Forbidden or unknown plugin permission: ${perm}`);
      }
    }
    const plugin = {
      id,
      name: String(name || id),
      description: String(description || ""),
      version,
      developer: String(developer || "local"),
      type,
      permissions: [...permissions],
      dependencies: [...dependencies],
      supportedPlatforms: [...supportedPlatforms],
      entryPoints: { ...entryPoints },
      enabled: true,
      handler,
    };
    this.plugins.set(id, plugin);
    return plugin;
  }

  disable(id) {
    const p = this.plugins.get(id);
    if (!p) throw Error(`Unknown plugin: ${id}`);
    p.enabled = false;
    return p;
  }

  enable(id) {
    const p = this.plugins.get(id);
    if (!p) throw Error(`Unknown plugin: ${id}`);
    p.enabled = true;
    return p;
  }

  update(id, patch = {}, { consent = false } = {}) {
    if (consent !== true)
      throw Error("Updating a plugin requires explicit user consent.");
    const p = this.plugins.get(id);
    if (!p) throw Error(`Unknown plugin: ${id}`);
    if (patch.version) p.version = String(patch.version);
    if (patch.description !== undefined)
      p.description = String(patch.description);
    return p;
  }

  remove(id) {
    for (const [cmd, entry] of this.commands.entries()) {
      if (entry.pluginId === id) this.commands.delete(cmd);
    }
    return this.plugins.delete(id);
  }

  registerCommand(pluginId, commandName, fn, { isolated = true } = {}) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || !plugin.permissions.includes("command"))
      throw Error(`Plugin ${pluginId} lacks "command" permission.`);
    this.commands.set(commandName.toLowerCase(), {
      pluginId,
      fn,
      isolated,
      code: typeof fn === "function" ? fn.toString() : String(fn),
    });
  }

  // Sandboxed context: zero access to API keys or preferences.json.
  createSandboxContext(pluginId, { readKb } = {}) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw Error(`Unknown plugin: ${pluginId}`);
    return Object.freeze({
      pluginId,
      readKb: (query) => {
        if (!plugin.permissions.includes("read_kb"))
          throw Error(`Plugin ${pluginId} lacks "read_kb" permission.`);
        if (FORBIDDEN_PATHS_RE.test(String(query || "")))
          throw Error("Access to secrets or preferences is forbidden.");
        return readKb ? readKb(query) : [];
      },
    });
  }

  runInWorker(entry, arg, contextDeps, { timeoutMs = 4000 } = {}) {
    const ctx = this.createSandboxContext(entry.pluginId, contextDeps);
    return new Promise((resolve, reject) => {
      const child = fork(path.join(__dirname, "worker.js"), [], {
        cwd: os.tmpdir(),
        env: {},
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill("SIGKILL");
        reject(Error("Plugin execution timed out."));
      }, timeoutMs);

      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          child.kill();
        } catch {}
        if (err) reject(err);
        else resolve(val);
      };

      child.once("error", (err) => finish(err));
      child.once("exit", (code) => {
        if (!settled && code !== 0)
          finish(Error(`Plugin worker exited (${code}).`));
      });
      child.on("message", async (msg) => {
        if (!msg) return;
        if (msg.type === "readKb") {
          try {
            const result = await ctx.readKb(msg.query);
            child.send({ type: "readKb:result", callId: msg.callId, result });
          } catch (err) {
            child.send({
              type: "readKb:result",
              callId: msg.callId,
              error: err?.message || "Forbidden",
            });
          }
          return;
        }
        if (msg.type === "exec:result") {
          if (msg.error) finish(Error(msg.error));
          else finish(null, msg.result);
        }
      });

      child.send({ type: "exec", id: 1, code: entry.code, arg });
    });
  }

  async runCommand(commandName, arg, contextDeps) {
    const entry = this.commands.get(String(commandName || "").toLowerCase());
    if (!entry) return null;
    const plugin = this.plugins.get(entry.pluginId);
    if (!plugin?.enabled) throw Error(`Plugin ${entry.pluginId} is disabled.`);
    if (entry.isolated) {
      return this.runInWorker(entry, arg, contextDeps);
    }
    const ctx = this.createSandboxContext(entry.pluginId, contextDeps);
    return entry.fn(arg, ctx);
  }
}

module.exports = { PluginHost, ALLOWED_PLUGIN_PERMS, PLUGIN_TYPES };
