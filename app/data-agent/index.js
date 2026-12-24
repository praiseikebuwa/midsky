const fs = require("node:fs");
const path = require("node:path");

function parseDelimited(text, delimiter) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const splitRow = (line) => {
    const cells = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };
  const headers = splitRow(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = splitRow(line);
    const row = {};
    headers.forEach((h, i) => {
      const raw = vals[i] ?? "";
      const num = Number(raw);
      row[h] = raw !== "" && Number.isFinite(num) ? num : raw;
    });
    return row;
  });
}

function loadDataset(filePath, { table = null } = {}) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw Error(`Dataset not found: ${abs}`);
  const ext = path.extname(abs).toLowerCase();

  if (ext === ".csv") {
    return parseDelimited(fs.readFileSync(abs, "utf8"), ",");
  }
  if (ext === ".tsv") {
    return parseDelimited(fs.readFileSync(abs, "utf8"), "\t");
  }
  if (ext === ".json") {
    const parsed = JSON.parse(fs.readFileSync(abs, "utf8"));
    return Array.isArray(parsed)
      ? parsed
      : parsed.rows || parsed.data || [parsed];
  }
  if (ext === ".sqlite" || ext === ".db") {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(abs, { readOnly: true });
    try {
      const tbl =
        table ||
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1",
          )
          .get()?.name;
      if (!tbl || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tbl))
        throw Error("Valid SQLite table name is required.");
      return db.prepare(`SELECT * FROM "${tbl}" LIMIT 5000`).all();
    } finally {
      db.close();
    }
  }
  if (ext === ".xlsx") {
    try {
      const xlsx = require("xlsx");
      const wb = xlsx.readFile(abs);
      const sheetName = table || wb.SheetNames[0];
      return xlsx.utils.sheet_to_json(wb.Sheets[sheetName]);
    } catch {
      throw Error(
        "XLSX parsing requires the optional 'xlsx' package or export to CSV.",
      );
    }
  }
  throw Error(`Unsupported dataset format: ${ext}`);
}

function inspectDataset(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return {
      rowCount: 0,
      columns: [],
      missingCounts: {},
      cleaningSuggestions: ["Dataset is empty."],
      limitations: ["No rows available for statistical inference."],
    };
  }
  const columns = [...new Set(list.flatMap((r) => Object.keys(r || {})))];
  const missingCounts = {};
  for (const col of columns) {
    missingCounts[col] = list.filter(
      (r) => r[col] === undefined || r[col] === null || r[col] === "",
    ).length;
  }
  const cleaningSuggestions = [];
  for (const [col, count] of Object.entries(missingCounts)) {
    if (count > 0) {
      cleaningSuggestions.push(
        `Column "${col}" has ${count} missing value(s); consider imputing or filtering.`,
      );
    }
  }
  const limitations = [];
  if (list.length < 10) {
    limitations.push("Small sample size (< 10 rows); trends may be noisy.");
  }
  return {
    rowCount: list.length,
    columns,
    missingCounts,
    cleaningSuggestions,
    limitations,
  };
}

function summarizeColumn(rows, column) {
  const nums = rows
    .map((r) => Number(r?.[column]))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (!nums.length) throw Error(`No numeric values in column "${column}".`);
  const count = nums.length;
  const sum = nums.reduce((a, b) => a + b, 0);
  const mean = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / count;
  const stdDev = Math.sqrt(variance);
  const outliers =
    stdDev > 0 ? nums.filter((v) => Math.abs(v - mean) > 2 * stdDev) : [];
  return {
    column,
    count,
    min: nums[0],
    max: nums[count - 1],
    sum,
    mean,
    median,
    stdDev,
    outliers,
    explanation: `Computed over ${count} valid numeric rows (mean = sum / ${count}, outliers > 2 stdDev).`,
  };
}

function groupAggregate(rows, { groupBy, valueCol, op = "sum" }) {
  const groups = new Map();
  for (const row of rows) {
    const key = String(row?.[groupBy] ?? "Unknown");
    const val = Number(row?.[valueCol]);
    if (!groups.has(key)) groups.set(key, []);
    if (Number.isFinite(val)) groups.get(key).push(val);
  }
  const out = [];
  for (const [key, vals] of groups.entries()) {
    const sum = vals.reduce((a, b) => a + b, 0);
    const result =
      op === "count"
        ? vals.length
        : op === "avg"
          ? vals.length
            ? sum / vals.length
            : 0
          : op === "max"
            ? vals.length
              ? Math.max(...vals)
              : 0
            : sum;
    out.push({ group: key, value: result, count: vals.length });
  }
  return out.sort((a, b) => b.value - a.value);
}

function correlation(rows, colA, colB) {
  const pairs = rows
    .map((r) => [Number(r?.[colA]), Number(r?.[colB])])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  if (pairs.length < 2)
    return { r: 0, explanation: "Insufficient numeric pairs." };
  const n = pairs.length;
  const meanA = pairs.reduce((s, [a]) => s + a, 0) / n;
  const meanB = pairs.reduce((s, [, b]) => s + b, 0) / n;
  let num = 0,
    denA = 0,
    denB = 0;
  for (const [a, b] of pairs) {
    num += (a - meanA) * (b - meanB);
    denA += (a - meanA) ** 2;
    denB += (b - meanB) ** 2;
  }
  const den = Math.sqrt(denA * denB);
  const r = den === 0 ? 0 : num / den;
  return {
    r: Number(r.toFixed(4)),
    explanation: `Pearson correlation over ${n} paired observations.`,
  };
}

function trend(rows, valueCol) {
  const vals = rows.map((r) => Number(r?.[valueCol])).filter(Number.isFinite);
  if (vals.length < 2) return { direction: "flat", delta: 0 };
  const delta = vals[vals.length - 1] - vals[0];
  return {
    direction: delta > 0 ? "increasing" : delta < 0 ? "decreasing" : "flat",
    delta,
  };
}

function generateChartSvg({ title = "Chart", labels = [], values = [] }) {
  const max = Math.max(1, ...values.map((v) => Math.abs(Number(v) || 0)));
  const bars = labels
    .map((lbl, i) => {
      const v = Number(values[i]) || 0;
      const w = Math.round((Math.abs(v) / max) * 260);
      const y = 36 + i * 28;
      return `<text x="8" y="${y + 14}" font-size="12" fill="#e2e8f0">${String(lbl).slice(0, 14)}</text><rect x="120" y="${y}" width="${w}" height="18" rx="4" fill="#38bdf8"/><text x="${128 + w}" y="${y + 14}" font-size="12" fill="#94a3b8">${v}</text>`;
    })
    .join("");
  const height = Math.max(80, 48 + labels.length * 28);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="${height}" style="background:#0f172a;font-family:sans-serif"><text x="8" y="22" font-size="14" font-weight="bold" fill="#f8fafc">${title}</text>${bars}</svg>`;
}

function saveDatasetOutput(
  outPath,
  content,
  { originalPath = "", approved = false } = {},
) {
  const absOut = path.resolve(outPath);
  const absOrig = originalPath ? path.resolve(originalPath) : "";
  if ((absOrig && absOut === absOrig) || fs.existsSync(absOut)) {
    if (approved !== true) {
      throw Error(
        "Overwriting the original or existing file requires explicit user approval.",
      );
    }
  }
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, content, "utf8");
  return { saved: true, path: absOut };
}

module.exports = {
  loadDataset,
  inspectDataset,
  summarizeColumn,
  groupAggregate,
  correlation,
  trend,
  generateChartSvg,
  saveDatasetOutput,
};
