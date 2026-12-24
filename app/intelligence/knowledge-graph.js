const fs = require("node:fs");
const path = require("node:path");

const NODE_TYPES = new Set([
  "project",
  "task",
  "agent",
  "file",
  "document",
  "memory",
  "workflow",
  "integration",
  "research",
]);

class KnowledgeGraph {
  constructor(userDataDir = null, { filename = "knowledge-graph.json" } = {}) {
    this.file = userDataDir ? path.join(userDataDir, filename) : null;
    this.nodes = new Map();
    this.edges = [];
    if (this.file && fs.existsSync(this.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
        if (Array.isArray(parsed.nodes)) {
          for (const n of parsed.nodes) this.nodes.set(n.id, n);
        }
        if (Array.isArray(parsed.edges)) {
          this.edges = parsed.edges;
        }
      } catch {}
    }
  }

  _persist() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(
      this.file,
      JSON.stringify(
        { nodes: [...this.nodes.values()], edges: this.edges },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  }

  upsertNode({ id, type, label, metadata = {} }) {
    if (!id || !NODE_TYPES.has(type)) {
      throw Error(`Invalid graph node (${id}, ${type}).`);
    }
    const prev = this.nodes.get(id) || {};
    const node = {
      id: String(id),
      type,
      label: String(label || prev.label || id),
      metadata: { ...(prev.metadata || {}), ...metadata },
      updatedAt: Date.now(),
    };
    this.nodes.set(node.id, node);
    this._persist();
    return node;
  }

  link({ from, to, relation = "relates_to" }) {
    if (!this.nodes.has(from) || !this.nodes.has(to)) {
      throw Error(`Both nodes must exist before linking (${from} -> ${to}).`);
    }
    const exists = this.edges.some(
      (e) => e.from === from && e.to === to && e.relation === relation,
    );
    if (!exists) {
      this.edges.push({ from, to, relation, createdAt: Date.now() });
      this._persist();
    }
    return { from, to, relation };
  }

  neighbors(nodeId, { relation = "" } = {}) {
    const out = [];
    for (const e of this.edges) {
      if (relation && e.relation !== relation) continue;
      if (e.from === nodeId && this.nodes.has(e.to)) {
        out.push({
          direction: "out",
          relation: e.relation,
          node: this.nodes.get(e.to),
        });
      } else if (e.to === nodeId && this.nodes.has(e.from)) {
        out.push({
          direction: "in",
          relation: e.relation,
          node: this.nodes.get(e.from),
        });
      }
    }
    return out;
  }

  query({ type = "", text = "" } = {}) {
    const q = String(text || "")
      .trim()
      .toLowerCase();
    return [...this.nodes.values()].filter((n) => {
      if (type && n.type !== type) return false;
      if (
        q &&
        !n.label.toLowerCase().includes(q) &&
        !n.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }

  summarize() {
    return {
      nodeCount: this.nodes.size,
      edgeCount: this.edges.length,
    };
  }
}

module.exports = { KnowledgeGraph, NODE_TYPES };
