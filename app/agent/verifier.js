const fs = require("node:fs");

// Independent verification: never mark a task completed simply because a tool
// returned success. Each verification checks the actual post-condition.
async function verifyTask(task, context = {}) {
  const spec = task.verification;
  if (!spec) return { verified: true, detail: "No verification required." };

  if (typeof spec === "function") {
    const ok = await spec(task, context);
    return {
      verified: Boolean(ok),
      detail: ok
        ? "Custom verification passed."
        : "Custom verification failed.",
    };
  }

  const target =
    typeof spec.target === "function"
      ? spec.target(task, context)
      : spec.target;

  if (spec.type === "folder_exists") {
    if (
      !target ||
      !fs.existsSync(target) ||
      !fs.statSync(target).isDirectory()
    ) {
      return {
        verified: false,
        detail: `Expected folder does not exist: ${target}`,
      };
    }
    return { verified: true, detail: `Verified folder exists: ${target}` };
  }

  if (spec.type === "file_readable") {
    if (!target || !fs.existsSync(target)) {
      return {
        verified: false,
        detail: `Expected file does not exist: ${target}`,
      };
    }
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size === 0) {
      return {
        verified: false,
        detail: `Expected non-empty file: ${target}`,
      };
    }
    try {
      const fd = fs.openSync(target, "r");
      try {
        const buf = Buffer.alloc(Math.min(64, stat.size));
        fs.readSync(fd, buf, 0, buf.length, 0);
      } finally {
        fs.closeSync(fd);
      }
      return { verified: true, detail: `Verified readable file: ${target}` };
    } catch {
      return {
        verified: false,
        detail: `File is not readable: ${target}`,
      };
    }
  }

  if (spec.type === "files_moved") {
    const items = Array.isArray(target) ? target : [];
    for (const item of items) {
      if (!fs.existsSync(item.to) || fs.existsSync(item.from)) {
        return {
          verified: false,
          detail: `File move not verified for ${item.file || item.to}`,
        };
      }
    }
    return {
      verified: true,
      detail: `Verified ${items.length} moved files.`,
    };
  }

  if (spec.type === "check" && typeof spec.check === "function") {
    const ok = await spec.check(task, context);
    return {
      verified: Boolean(ok),
      detail: ok ? "Verification check passed." : "Verification check failed.",
    };
  }

  return {
    verified: false,
    detail: `Unsupported verification type: ${spec.type}`,
  };
}

module.exports = { verifyTask };
