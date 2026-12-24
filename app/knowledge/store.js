const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  SUPPORTED_EXTENSIONS,
  extractDocument,
  splitSections,
  summarizeText,
  categorizeDocument,
  sha256,
} = require("./extract");

// Local deterministic hashed-token + trigram embedding (128 dims) for
// zero-dependency semantic similarity, with optional custom embedder hook.
function localEmbed(text, dims = 128) {
  const vec = new Array(dims).fill(0);
  const words = String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  const addFeature = (feat, weight = 1) => {
    let h = 2166136261;
    for (let i = 0; i < feat.length; i++) {
      h ^= feat.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    vec[Math.abs(h) % dims] += weight;
  };
  for (const w of words) {
    addFeature(w, 1.5);
    for (let i = 0; i <= w.length - 3; i++) addFeature(w.slice(i, i + 3), 0.5);
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return norm > 0 ? vec.map((v) => v / norm) : vec;
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

class KnowledgeBase {
  constructor(directory, { filename = "knowledge-base.json", embedder } = {}) {
    this.file = path.join(directory, filename);
    this.embedder = embedder || localEmbed;
  }

  load() {
    if (!fs.existsSync(this.file)) return { collections: {}, docs: [] };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (data && typeof data === "object" && Array.isArray(data.docs))
        return { collections: data.collections || {}, docs: data.docs };
    } catch {}
    return { collections: {}, docs: [] };
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const next = this.file + "." + randomUUID();
    try {
      fs.writeFileSync(next, JSON.stringify(data, null, 2), {
        mode: 0o600,
        flag: "wx",
      });
      fs.renameSync(next, this.file);
    } finally {
      fs.rmSync(next, { force: true });
    }
  }

  addCollection({ name, paths = [], approved = false }) {
    if (approved !== true)
      throw Error("Collections must be explicitly approved by the user.");
    const cleanName = String(name || "").trim();
    if (!cleanName) throw Error("Collection name is required.");
    const data = this.load();
    data.collections[cleanName] = {
      name: cleanName,
      paths: paths.map((p) => path.resolve(p)),
      approvedAt: Date.now(),
    };
    this.save(data);
    return data.collections[cleanName];
  }

  removeCollection(name) {
    const data = this.load();
    if (!Object.hasOwn(data.collections, name)) return false;
    delete data.collections[name];
    data.docs = data.docs.filter((d) => d.collection !== name);
    this.save(data);
    return true;
  }

  listCollections() {
    return Object.values(this.load().collections);
  }

  async indexFile(filePath, { collection = "default", approved = false } = {}) {
    if (approved !== true)
      throw Error("Document indexing requires explicit user approval.");
    const abs = path.resolve(filePath);
    const stat = fs.statSync(abs);
    const extracted = extractDocument(abs);
    const sections = splitSections(extracted.text, extracted.ext);
    const embeddedSections = [];
    for (const sec of sections) {
      embeddedSections.push({
        heading: sec.heading,
        text: sec.text,
        vector: await this.embedder(sec.text),
      });
    }
    const summary = summarizeText(extracted.text);
    const doc = {
      id: randomUUID().slice(0, 8),
      path: abs,
      title: path.basename(abs),
      collection,
      category: categorizeDocument(abs, extracted.text),
      ext: extracted.ext,
      size: extracted.size,
      mtimeMs: stat.mtimeMs,
      sha256: extracted.sha256,
      summary,
      summaryVector: await this.embedder(summary || path.basename(abs)),
      sections: embeddedSections,
      indexedAt: Date.now(),
    };

    const data = this.load();
    const existingIdx = data.docs.findIndex((d) => d.path === abs);
    if (existingIdx >= 0) data.docs[existingIdx] = doc;
    else data.docs.push(doc);
    this.save(data);
    return doc;
  }

  async addNote({ title, content, collection = "notes", approved = false }) {
    if (approved !== true)
      throw Error("Adding a note requires explicit user approval.");
    const cleanTitle = String(title || "").trim();
    const cleanContent = String(content || "").trim();
    if (!cleanTitle || !cleanContent)
      throw Error("Note title and content are required.");
    const sections = splitSections(cleanContent, ".md");
    const embeddedSections = [];
    for (const sec of sections) {
      embeddedSections.push({
        heading: sec.heading,
        text: sec.text,
        vector: await this.embedder(sec.text),
      });
    }
    const summary = summarizeText(cleanContent);
    const doc = {
      id: randomUUID().slice(0, 8),
      path: null,
      title: cleanTitle,
      collection,
      category: "notes",
      ext: ".md",
      size: Buffer.byteLength(cleanContent),
      mtimeMs: Date.now(),
      sha256: sha256(Buffer.from(cleanContent)),
      summary,
      summaryVector: await this.embedder(summary),
      sections: embeddedSections,
      indexedAt: Date.now(),
    };
    const data = this.load();
    data.docs.push(doc);
    this.save(data);
    return doc;
  }

  async indexCollection(name) {
    const data = this.load();
    const col = data.collections[name];
    if (!col) throw Error(`Collection ${name} not found.`);
    const indexed = [];
    const walk = (target) => {
      if (!fs.existsSync(target)) return;
      const st = fs.statSync(target);
      if (st.isFile()) {
        if (SUPPORTED_EXTENSIONS.has(path.extname(target).toLowerCase()))
          indexed.push(target);
      } else if (st.isDirectory()) {
        for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
          if (entry.name.startsWith(".") || entry.name === "node_modules")
            continue;
          walk(path.join(target, entry.name));
        }
      }
    };
    for (const p of col.paths) walk(p);
    const docs = [];
    for (const file of indexed) {
      docs.push(
        await this.indexFile(file, { collection: name, approved: true }),
      );
    }
    return docs;
  }

  findDuplicates() {
    const { docs } = this.load();
    const byHash = new Map();
    for (const doc of docs) {
      const list = byHash.get(doc.sha256) || [];
      list.push(doc);
      byHash.set(doc.sha256, list);
    }
    return [...byHash.values()].filter((group) => group.length > 1);
  }

  async search(query, { collection, category, limit = 5 } = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const qVec = await this.embedder(q);
    const qTerms = q
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2);
    const { docs } = this.load();
    const hits = [];

    for (const doc of docs) {
      if (collection && doc.collection !== collection) continue;
      if (category && doc.category !== category) continue;
      for (const sec of doc.sections) {
        const sim = cosine(qVec, sec.vector);
        const lower = sec.text.toLowerCase();
        const termHits = qTerms.filter((t) => lower.includes(t)).length;
        const score = sim + termHits * 0.35;
        if (score > 0.1) {
          hits.push({
            docId: doc.id,
            title: doc.title,
            path: doc.path,
            collection: doc.collection,
            category: doc.category,
            section: sec.heading,
            excerpt: sec.text.slice(0, 200),
            score,
          });
        }
      }
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit);
  }

  relatedDocuments(docId, { limit = 3 } = {}) {
    const { docs } = this.load();
    const target = docs.find((d) => d.id === docId);
    if (!target) return [];
    return docs
      .filter((d) => d.id !== docId)
      .map((d) => ({
        docId: d.id,
        title: d.title,
        path: d.path,
        similarity: cosine(target.summaryVector, d.summaryVector),
      }))
      .filter((r) => r.similarity > 0.1)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);
  }
}

module.exports = { KnowledgeBase, localEmbed, cosine };
