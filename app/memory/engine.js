const { randomUUID } = require("node:crypto");
const { MemoryStore, containsSecret } = require("./store");
const { localEmbed, cosine } = require("../knowledge/store");

const MEMORY_TIERS = Object.freeze([
  "short_term",
  "long_term",
  "project",
  "workflow",
  "contextual",
]);

class MemoryEngine {
  constructor({ userDataDir = null, memoryStore = null } = {}) {
    this.store =
      memoryStore || (userDataDir ? new MemoryStore(userDataDir) : null);
    this.shortTerm = [];
  }

  remember({
    tier = "long_term",
    category = "user_preferences",
    content,
    projectId = "",
    confidence = 0.9,
    source = "user",
    ttlMs = 0,
    approved = false,
  }) {
    if (!MEMORY_TIERS.includes(tier)) {
      throw Error(`Unsupported memory tier: ${tier}`);
    }
    const text = String(content || "").trim();
    if (!text) throw Error("Memory content cannot be empty.");
    if (containsSecret(text)) {
      throw Error(
        "Refusing to store sensitive credentials or secrets in memory.",
      );
    }

    if (tier === "short_term") {
      const entry = {
        id: `stm_${randomUUID().slice(0, 8)}`,
        tier,
        category,
        content: text,
        projectId,
        confidence: Number(confidence) || 0.8,
        source,
        createdAt: Date.now(),
        expiresAt: ttlMs > 0 ? Date.now() + ttlMs : Date.now() + 30 * 60_000,
      };
      this.shortTerm.push(entry);
      if (this.shortTerm.length > 100) this.shortTerm.shift();
      return entry;
    }

    if (!this.store) throw Error("Persistent MemoryStore is not configured.");
    if (approved !== true) {
      throw Error("Persistent memory requires explicit user approval.");
    }

    const cat =
      tier === "project"
        ? "project_info"
        : tier === "workflow"
          ? "reusable_workflows"
          : category;

    return this.store.save({
      category: cat,
      content: projectId ? `[project:${projectId}] ${text}` : text,
      confidence,
      source,
      expiresAt: ttlMs > 0 ? Date.now() + ttlMs : null,
      approved: true,
    });
  }

  pruneExpired(now = Date.now()) {
    const before = this.shortTerm.length;
    this.shortTerm = this.shortTerm.filter(
      (m) => !m.expiresAt || m.expiresAt > now,
    );
    return before - this.shortTerm.length;
  }

  retrieve({ query = "", projectId = "", limit = 10 } = {}) {
    this.pruneExpired();
    const q = String(query || "").trim();
    const qVec = q ? localEmbed(q) : null;
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);

    const persistent = (this.store ? this.store.list() : []).map((m) => ({
      ...m,
      tier:
        m.category === "project_info"
          ? "project"
          : m.category === "reusable_workflows"
            ? "workflow"
            : "long_term",
    }));

    const all = [...this.shortTerm, ...persistent].filter((m) => {
      if (projectId && m.tier === "project") {
        return (
          m.projectId === projectId ||
          String(m.content || "").includes(`[project:${projectId}]`)
        );
      }
      return true;
    });

    const scored = all.map((m) => {
      const text = String(m.content || "");
      let score = Number(m.confidence || 0.7) * 0.2;
      if (qVec) {
        score += cosine(qVec, localEmbed(text)) * 0.6;
      }
      if (terms.length) {
        const lower = text.toLowerCase();
        const hits = terms.filter((t) => lower.includes(t)).length;
        score += (hits / terms.length) * 0.4;
      }
      return { ...m, relevance: Number(score.toFixed(4)) };
    });

    return scored
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, Math.max(1, Number(limit) || 10));
  }
}

module.exports = { MemoryEngine, MEMORY_TIERS };
