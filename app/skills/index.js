const fs = require("node:fs");
const path = require("node:path");
const { ALLOWED_PLUGIN_PERMS } = require("../plugins");

const VALID_RISKS = new Set(["LOW", "MEDIUM", "HIGH"]);

function validateSkillManifest(manifest) {
  if (!manifest || typeof manifest !== "object")
    throw Error("Skill manifest must be an object.");
  for (const field of ["name", "description", "instructions", "version"]) {
    if (!manifest[field] || typeof manifest[field] !== "string") {
      throw Error(`Skill manifest missing "${field}".`);
    }
  }
  if (!/^[a-z][a-z0-9-]{1,47}$/.test(manifest.name)) {
    throw Error("Invalid skill name.");
  }
  const risk = String(manifest.risk || "LOW").toUpperCase();
  if (!VALID_RISKS.has(risk)) throw Error(`Invalid skill risk: ${risk}`);
  const perms = Array.isArray(manifest.requiredPermissions)
    ? manifest.requiredPermissions
    : [];
  for (const p of perms) {
    if (!ALLOWED_PLUGIN_PERMS.has(p)) {
      throw Error(`Forbidden skill permission: ${p}`);
    }
  }
  return {
    name: manifest.name,
    description: manifest.description,
    instructions: manifest.instructions,
    inputSchema: manifest.inputSchema || {},
    outputSchema: manifest.outputSchema || {},
    requiredTools: Array.isArray(manifest.requiredTools)
      ? manifest.requiredTools
      : [],
    requiredPermissions: perms,
    risk,
    version: manifest.version,
    dependencies: Array.isArray(manifest.dependencies)
      ? manifest.dependencies
      : [],
  };
}

class SkillRegistry {
  constructor(directory, { filename = "skills.json" } = {}) {
    this.file = path.join(directory, filename);
  }

  load() {
    if (!fs.existsSync(this.file)) return { skills: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return data && Array.isArray(data.skills) ? data : { skills: [] };
    } catch {
      return { skills: [] };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  reviewSkill(manifest) {
    const clean = validateSkillManifest(manifest);
    return {
      name: clean.name,
      version: clean.version,
      risk: clean.risk,
      requestedPermissions: clean.requiredPermissions,
      dependencies: clean.dependencies,
      autoGrantedPermissions: [], // Skills must never gain permissions automatically.
    };
  }

  install(manifest, { approved = false, grantedPermissions = [] } = {}) {
    if (approved !== true)
      throw Error("Installing a skill requires explicit review and approval.");
    const clean = validateSkillManifest(manifest);
    const data = this.load();
    if (data.skills.some((s) => s.name === clean.name)) {
      throw Error(`Skill "${clean.name}" is already installed.`);
    }
    const granted = clean.requiredPermissions.filter((p) =>
      grantedPermissions.includes(p),
    );
    const entry = {
      ...clean,
      grantedPermissions: granted,
      enabled: true,
      installedAt: Date.now(),
    };
    data.skills.push(entry);
    this.save(data);
    return entry;
  }

  disable(name) {
    const data = this.load();
    const s = data.skills.find((x) => x.name === name);
    if (!s) throw Error(`Skill "${name}" not found.`);
    s.enabled = false;
    this.save(data);
    return s;
  }

  enable(name) {
    const data = this.load();
    const s = data.skills.find((x) => x.name === name);
    if (!s) throw Error(`Skill "${name}" not found.`);
    s.enabled = true;
    this.save(data);
    return s;
  }

  update(manifest, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Updating a skill requires explicit review and approval.");
    const clean = validateSkillManifest(manifest);
    const data = this.load();
    const idx = data.skills.findIndex((x) => x.name === clean.name);
    if (idx === -1) throw Error(`Skill "${clean.name}" not installed.`);
    data.skills[idx] = {
      ...data.skills[idx],
      ...clean,
      // Never auto-grant new permissions on update.
      grantedPermissions: data.skills[idx].grantedPermissions.filter((p) =>
        clean.requiredPermissions.includes(p),
      ),
      updatedAt: Date.now(),
    };
    this.save(data);
    return data.skills[idx];
  }

  remove(name) {
    const data = this.load();
    const before = data.skills.length;
    data.skills = data.skills.filter((x) => x.name !== name);
    this.save(data);
    return data.skills.length < before;
  }

  list() {
    return this.load().skills;
  }
}

module.exports = { SkillRegistry, validateSkillManifest };
