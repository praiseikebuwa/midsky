const fs = require("node:fs");
const path = require("node:path");

const LANGUAGE_EXTENSIONS = new Map([
  [".js", "JavaScript"],
  [".mjs", "JavaScript"],
  [".cjs", "JavaScript"],
  [".jsx", "JavaScript"],
  [".ts", "TypeScript"],
  [".tsx", "TypeScript"],
  [".py", "Python"],
  [".dart", "Dart"],
  [".java", "Java"],
  [".cpp", "C++"],
  [".cc", "C++"],
  [".cxx", "C++"],
  [".hpp", "C++"],
  [".h", "C++"],
  [".cs", "C#"],
  [".go", "Go"],
  [".rs", "Rust"],
  [".php", "PHP"],
  [".html", "HTML"],
  [".htm", "HTML"],
  [".css", "CSS"],
  [".sql", "SQL"],
]);

const IGNORE_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "target",
  ".dart_tool",
  "__pycache__",
  ".venv",
  "venv",
  "vendor",
]);

const SENSITIVE_FILE_RE =
  /(?:^\.env(?:\.|$)|\.pem$|\.key$|\.pfx$|credentials|secrets)/i;

function isSensitiveFile(filePath) {
  return SENSITIVE_FILE_RE.test(path.basename(filePath));
}

function redactSecrets(text) {
  return String(text || "")
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED]")
    .replace(
      /\b(password|passwd|secret|api[_-]?key|auth[_-]?token|access[_-]?token)\s*[:=]\s*\S+/gi,
      "$1=[REDACTED]",
    );
}

function walkProject(rootDir, { maxFiles = 1000, maxDepth = 5 } = {}) {
  const files = [];
  function visit(dir, depth) {
    if (depth > maxDepth || files.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (IGNORE_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full, depth + 1);
      else if (entry.isFile()) files.push(full);
    }
  }
  visit(rootDir, 0);
  return files;
}

function inspectProject(rootDir) {
  const root = path.resolve(rootDir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory())
    throw Error(`Project folder not found: ${root}`);

  const files = walkProject(root);
  const relFiles = files.map((f) => path.relative(root, f));
  const languageCounts = new Map();
  const testFiles = [];
  const configFiles = [];

  for (const rel of relFiles) {
    const ext = path.extname(rel).toLowerCase();
    const lang = LANGUAGE_EXTENSIONS.get(ext);
    if (lang) languageCounts.set(lang, (languageCounts.get(lang) ?? 0) + 1);
    if (
      /(?:^|[\\/])(?:test|tests|__tests__)[\\/]/i.test(rel) ||
      /\.(?:test|spec)\.[^.]+$/i.test(rel) ||
      /_test\.[^.]+$/i.test(rel)
    )
      testFiles.push(rel);
    if (
      /^(?:package\.json|tsconfig\.json|pyproject\.toml|requirements\.txt|pubspec\.yaml|pom\.xml|build\.gradle|CMakeLists\.txt|go\.mod|Cargo\.toml|composer\.json)$/i.test(
        path.basename(rel),
      ) ||
      /\.csproj$/i.test(rel)
    )
      configFiles.push(rel);
  }

  const packageManagers = [];
  const buildSystems = [];
  const frameworks = [];
  const entryPoints = [];
  const dependencies = {};

  const has = (name) => fs.existsSync(path.join(root, name));
  if (has("package.json")) {
    packageManagers.push(
      has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm",
    );
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(root, "package.json"), "utf8"),
      );
      if (pkg.main) entryPoints.push(pkg.main);
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
      };
      dependencies.node = Object.keys(allDeps);
      if (allDeps.electron) frameworks.push("Electron");
      if (allDeps.react) frameworks.push("React");
      if (allDeps.next) frameworks.push("Next.js");
      if (allDeps.express) frameworks.push("Express");
    } catch {}
  }
  if (has("tsconfig.json")) buildSystems.push("tsc");
  if (has("pyproject.toml") || has("requirements.txt")) {
    packageManagers.push(has("poetry.lock") ? "poetry" : "pip");
    try {
      const py = has("pyproject.toml")
        ? fs.readFileSync(path.join(root, "pyproject.toml"), "utf8")
        : fs.readFileSync(path.join(root, "requirements.txt"), "utf8");
      if (/fastapi/i.test(py)) frameworks.push("FastAPI");
      if (/django/i.test(py)) frameworks.push("Django");
    } catch {}
  }
  if (has("pubspec.yaml")) {
    packageManagers.push("pub");
    try {
      const pub = fs.readFileSync(path.join(root, "pubspec.yaml"), "utf8");
      if (/flutter:/i.test(pub)) {
        frameworks.push("Flutter");
        languageCounts.set("Flutter", languageCounts.get("Dart") ?? 1);
      }
    } catch {}
  }
  if (has("go.mod")) {
    packageManagers.push("go");
    buildSystems.push("go");
  }
  if (has("Cargo.toml")) {
    packageManagers.push("cargo");
    buildSystems.push("cargo");
  }
  if (has("pom.xml")) {
    packageManagers.push("maven");
    buildSystems.push("maven");
  }
  if (has("build.gradle") || has("build.gradle.kts")) {
    packageManagers.push("gradle");
    buildSystems.push("gradle");
  }
  if (has("CMakeLists.txt")) buildSystems.push("cmake");
  if (has("composer.json")) packageManagers.push("composer");
  if (relFiles.some((f) => /\.csproj$/i.test(f))) {
    packageManagers.push("nuget");
    buildSystems.push("dotnet");
  }

  const languages = [...languageCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([lang]) => lang);

  return {
    root,
    name: path.basename(root),
    fileCount: relFiles.length,
    languages,
    packageManagers,
    buildSystems,
    frameworks,
    entryPoints,
    configFiles,
    dependencies,
    testFiles,
    sampleFiles: relFiles.slice(0, 50),
  };
}

function safeReadSource(rootDir, relPath, { maxBytes = 64 * 1024 } = {}) {
  const root = path.resolve(rootDir);
  const abs = path.resolve(root, relPath);
  if (!abs.startsWith(root + path.sep) && abs !== root)
    throw Error("Path escapes project root.");
  if (isSensitiveFile(abs))
    throw Error("Refused to read sensitive credential or environment file.");
  const stat = fs.statSync(abs);
  if (!stat.isFile()) throw Error("Not a file.");
  const raw = fs.readFileSync(abs, "utf8").slice(0, maxBytes);
  return redactSecrets(raw);
}

const SYMBOL_RE =
  /^\s*(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|enum|struct|trait|impl|def|fn|func|public\s+class|private\s+class)\s+([A-Za-z_][A-Za-z0-9_]*)/;

function searchSymbols(rootDir, query, { limit = 25 } = {}) {
  const needle = String(query || "")
    .trim()
    .toLowerCase();
  if (!needle) return [];
  const root = path.resolve(rootDir);
  const hits = [];

  for (const file of walkProject(root)) {
    const ext = path.extname(file).toLowerCase();
    if (!LANGUAGE_EXTENSIONS.has(ext) || isSensitiveFile(file)) continue;
    let lines;
    try {
      lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    } catch {
      continue;
    }
    for (let i = 0; i < lines.length; i++) {
      const m = SYMBOL_RE.exec(lines[i]);
      if (!m) continue;
      if (m[1].toLowerCase().includes(needle)) {
        hits.push({
          file: path.relative(root, file),
          line: i + 1,
          symbol: m[1],
          preview: lines[i].trim().slice(0, 120),
        });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}

module.exports = {
  LANGUAGE_EXTENSIONS,
  isSensitiveFile,
  redactSecrets,
  inspectProject,
  safeReadSource,
  searchSymbols,
};
