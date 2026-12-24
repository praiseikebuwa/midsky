const {
  sanitizeWebContent,
  detectSecurityGate,
  extractStructured,
  compareItems,
} = require("../browser/intelligence");

function decomposeQuestion(question) {
  const clean = String(question || "").trim();
  if (!clean) throw Error("Research question is required.");
  return [
    { id: "overview", title: `Core overview of: ${clean}` },
    { id: "comparison", title: `Comparison and alternatives for: ${clean}` },
    { id: "limitations", title: `Limitations, risks, and gaps for: ${clean}` },
  ];
}

function evaluateCredibility(source) {
  const url = String(source.url || "").toLowerCase();
  const kind = String(source.kind || "").toLowerCase();
  if (
    kind === "official" ||
    kind === "peer_reviewed" ||
    /\.(?:gov|edu)\b/.test(url)
  ) {
    return {
      score: 0.9,
      tier: "high",
      rationale: "Official documentation, government, or academic source.",
    };
  }
  if (url.startsWith("https://") || source.path) {
    return {
      score: 0.7,
      tier: "medium",
      rationale: source.path
        ? "Local approved document."
        : "HTTPS web source; verify primary claims.",
    };
  }
  return {
    score: 0.4,
    tier: "low",
    rationale: "Unverified or non-HTTPS source.",
  };
}

// Search the live web (DuckDuckGo Instant Answer + HTML Lite) over HTTPS.
// Returns sanitized source descriptors; never fabricates URLs or snippets.
async function searchWebSources(
  query,
  { fetchImpl = fetch, limit = 5, timeoutMs = 8000 } = {},
) {
  const clean = String(query || "").trim();
  if (!clean) return [];
  const results = [];
  const seen = new Set();
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(clean)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetchImpl(apiUrl, { signal });
    if (res?.ok) {
      const data = await res.json();
      if (data.AbstractURL && data.AbstractText) {
        seen.add(data.AbstractURL);
        results.push({
          title: data.Heading || clean,
          url: data.AbstractURL,
          text: sanitizeWebContent(data.AbstractText),
        });
      }
      for (const topic of data.RelatedTopics || []) {
        if (results.length >= limit) break;
        if (topic?.FirstURL && topic?.Text && !seen.has(topic.FirstURL)) {
          seen.add(topic.FirstURL);
          results.push({
            title: topic.Text.split(" - ")[0].slice(0, 80),
            url: topic.FirstURL,
            text: sanitizeWebContent(topic.Text),
          });
        }
      }
    }
  } catch {}

  if (results.length < limit) {
    try {
      const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(clean)}`;
      const res = await fetchImpl(htmlUrl, {
        signal,
        headers: { "User-Agent": "MidSky/1.0" },
      });
      if (res?.ok) {
        const html = await res.text();
        const links = [
          ...html.matchAll(
            /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
          ),
        ];
        for (const m of links) {
          if (results.length >= limit) break;
          let href = m[1];
          const uddg = /[?&]uddg=([^&]+)/.exec(href);
          if (uddg) href = decodeURIComponent(uddg[1]);
          if (!/^https:\/\//i.test(href) || seen.has(href)) continue;
          seen.add(href);
          const title = sanitizeWebContent(m[2].replace(/<[^>]+>/g, ""));
          results.push({ title: title || href, url: href, text: title });
        }
      }
    } catch {}
  }

  return results.slice(0, limit);
}

// Never fabricate sources, quotations, statistics, or citations. Only claims
// directly observed in provided/fetched sources appear in the report.
async function runDeepResearch({
  question,
  subtopics,
  sources = [],
  searchWeb = null,
  fetchSource,
  itemsToCompare = [],
}) {
  const cleanQuestion = String(question || "").trim();
  if (!cleanQuestion) throw Error("Research question is required.");

  const topics =
    Array.isArray(subtopics) && subtopics.length
      ? subtopics
      : decomposeQuestion(cleanQuestion);

  let allSources = [...sources];
  if (typeof searchWeb === "function") {
    const webHits = await Promise.resolve(searchWeb(cleanQuestion)).catch(
      () => [],
    );
    if (Array.isArray(webHits)) {
      allSources = [...allSources, ...webHits];
    }
  }

  const citations = [];
  const claimMap = new Map();
  const topicClaims = new Map();
  const blockedSources = [];
  const coveredSubtopics = new Set();

  for (const src of allSources) {
    const raw =
      typeof fetchSource === "function"
        ? await fetchSource(src)
        : src.html || src.text || "";
    const gate = detectSecurityGate(raw);
    if (gate.blocked) {
      blockedSources.push({
        url: src.url || src.title || "",
        reason: gate.reason,
      });
      continue;
    }

    const extracted = extractStructured(raw);
    const credibility = evaluateCredibility(src);
    const sourceId = `S${citations.length + 1}`;
    const citation = {
      id: sourceId,
      title: src.title || extracted.title || src.url || src.path || sourceId,
      url: src.url || "",
      path: src.path || "",
      credibility,
      subtopic: src.subtopic || topics[0].id,
      injectionWarnings: extracted.injectionWarnings,
    };
    citations.push(citation);
    coveredSubtopics.add(citation.subtopic);

    const claims = Array.isArray(src.claims)
      ? src.claims
      : extracted.text
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 20)
          .slice(0, 5)
          .map((text) => ({ topic: citation.subtopic, text }));

    for (const claim of claims) {
      const text = typeof claim === "string" ? claim : claim.text;
      const topic =
        typeof claim === "string"
          ? citation.subtopic
          : claim.topic || citation.subtopic;
      const value = typeof claim === "object" ? claim.value : undefined;
      if (!text) continue;

      const norm = text.trim().toLowerCase();
      const existing = claimMap.get(norm) || {
        text: text.trim(),
        topic,
        sources: new Set(),
      };
      existing.sources.add(sourceId);
      claimMap.set(norm, existing);

      if (value !== undefined) {
        const list = topicClaims.get(topic) || [];
        list.push({ sourceId, text: text.trim(), value });
        topicClaims.set(topic, list);
      }
    }
  }

  const verifiedFindings = [];
  const singleSourceFindings = [];
  for (const entry of claimMap.values()) {
    const refs = [...entry.sources];
    if (refs.length >= 2)
      verifiedFindings.push({
        finding: entry.text,
        sources: refs,
        verified: true,
      });
    else
      singleSourceFindings.push({
        finding: entry.text,
        sources: refs,
        verified: false,
      });
  }

  const disagreements = [];
  for (const [topic, entries] of topicClaims) {
    const distinct = new Set(entries.map((e) => JSON.stringify(e.value)));
    if (distinct.size > 1) {
      disagreements.push({
        topic,
        positions: entries.map((e) => ({
          sourceId: e.sourceId,
          value: e.value,
          claim: e.text,
        })),
      });
    }
  }

  const missingInformation = topics
    .filter((t) => !coveredSubtopics.has(t.id))
    .map((t) => `No sources covered subtopic: ${t.title}`);
  if (blockedSources.length) {
    missingInformation.push(
      `${blockedSources.length} source(s) were behind security gates and not bypassed.`,
    );
  }

  const comparison = compareItems(itemsToCompare);
  const tables = [];
  if (comparison.count > 0) {
    tables.push({
      title: "Source-backed comparison",
      headers: ["Item", ...comparison.attributes],
      rows: comparison.matrix.map((row) => [
        row.name,
        ...comparison.attributes.map((a) => String(row.values[a] ?? "—")),
      ]),
    });
  }
  if (citations.length > 0) {
    tables.push({
      title: "Source credibility evaluation",
      headers: ["ID", "Source", "Credibility", "Rationale"],
      rows: citations.map((c) => [
        c.id,
        c.title,
        `${c.credibility.tier} (${c.credibility.score})`,
        c.credibility.rationale,
      ]),
    });
  }

  const executiveSummary = citations.length
    ? `Researched "${cleanQuestion}" across ${citations.length} observed source(s): ${verifiedFindings.length} corroborated finding(s), ${singleSourceFindings.length} single-source finding(s), and ${disagreements.length} disagreement(s).`
    : `No sources were available for "${cleanQuestion}".`;

  return {
    question: cleanQuestion,
    generatedAt: new Date().toISOString(),
    executiveSummary,
    methodology: {
      subtopics: topics,
      sourcesEvaluated: citations.length,
      blockedSources,
    },
    keyFindings: {
      verified: verifiedFindings,
      singleSource: singleSourceFindings,
    },
    comparisons: comparison,
    disagreements,
    tables,
    citations,
    limitations: missingInformation,
    recommendations: verifiedFindings.length
      ? [
          "Base decisions on findings corroborated across multiple high-credibility sources.",
        ]
      : [
          "Gather additional primary or official sources before acting on uncorroborated claims.",
        ],
    furtherResearch: topics
      .filter((t) => !coveredSubtopics.has(t.id))
      .map((t) => `Investigate: ${t.title}`),
  };
}

module.exports = {
  decomposeQuestion,
  evaluateCredibility,
  searchWebSources,
  runDeepResearch,
};
