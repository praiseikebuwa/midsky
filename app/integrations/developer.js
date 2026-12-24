const { containsSecret } = require("../memory/store");

function redactText(text) {
  const s = String(text || "");
  return containsSecret(s) ? "[REDACTED_SECRET]" : s;
}

class DeveloperIntegrations {
  constructor({ fetchImpl = fetch, getToken = null } = {}) {
    this.fetch = fetchImpl;
    this.getToken = getToken;
  }

  async _headers(provider) {
    const token = await this.getToken?.(provider);
    return {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  async inspectRepository({ provider = "github", owner, repo }) {
    if (!owner || !repo) throw Error("owner and repo are required.");
    const headers = await this._headers(provider);
    const url =
      provider === "gitlab"
        ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${owner}/${repo}`)}`
        : `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const res = await this.fetch(url, { headers });
    if (!res.ok) throw Error(`Repository lookup failed (${res.status})`);
    const data = await res.json();
    return {
      name: data.full_name || data.path_with_namespace || `${owner}/${repo}`,
      description: redactText(data.description || ""),
      defaultBranch: data.default_branch || "main",
      stars: data.stargazers_count ?? data.star_count ?? 0,
      openIssues: data.open_issues_count ?? 0,
    };
  }

  async searchIssues({ provider = "github", owner, repo, query = "" }) {
    const headers = await this._headers(provider);
    const url =
      provider === "gitlab"
        ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${owner}/${repo}`)}/issues?search=${encodeURIComponent(query)}`
        : `https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${owner}/${repo} ${query}`.trim())}`;
    const res = await this.fetch(url, { headers });
    if (!res.ok) throw Error(`Issue search failed (${res.status})`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : data.items || [];
    return list.slice(0, 15).map((i) => ({
      number: i.number || i.iid,
      title: redactText(i.title),
      state: i.state,
      url: i.html_url || i.web_url || "",
    }));
  }

  async summarizePullRequests({ provider = "github", owner, repo }) {
    const headers = await this._headers(provider);
    const url =
      provider === "gitlab"
        ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${owner}/${repo}`)}/merge_requests?state=opened`
        : `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=open`;
    const res = await this.fetch(url, { headers });
    if (!res.ok) throw Error(`PR fetch failed (${res.status})`);
    const list = await res.json();
    return (Array.isArray(list) ? list : []).slice(0, 15).map((pr) => ({
      number: pr.number || pr.iid,
      title: redactText(pr.title),
      author: pr.user?.login || pr.author?.username || "",
      url: pr.html_url || pr.web_url || "",
    }));
  }

  async getBuildStatus({ provider = "github", owner, repo }) {
    const headers = await this._headers(provider);
    const url =
      provider === "gitlab"
        ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${owner}/${repo}`)}/pipelines?per_page=5`
        : `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?per_page=5`;
    const res = await this.fetch(url, { headers });
    if (!res.ok) throw Error(`Build lookup failed (${res.status})`);
    const data = await res.json();
    const runs = Array.isArray(data) ? data : data.workflow_runs || [];
    return runs.map((r) => ({
      id: r.id,
      name: r.name || r.ref || "pipeline",
      status: r.conclusion || r.status,
      url: r.html_url || r.web_url || "",
    }));
  }

  async getCommitAnalysis({ owner, repo, limit = 10 }) {
    const headers = await this._headers("github");
    const res = await this.fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=${limit}`,
      { headers },
    );
    if (!res.ok) throw Error(`Commits fetch failed (${res.status})`);
    const list = await res.json();
    return (Array.isArray(list) ? list : []).map((c) => ({
      sha: String(c.sha || "").slice(0, 7),
      message: redactText(c.commit?.message?.split("\n")[0] || ""),
      author: c.commit?.author?.name || "",
    }));
  }

  async summarizeReleases({ owner, repo }) {
    const headers = await this._headers("github");
    const res = await this.fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=5`,
      { headers },
    );
    if (!res.ok) throw Error(`Releases fetch failed (${res.status})`);
    const list = await res.json();
    return (Array.isArray(list) ? list : []).map((r) => ({
      tag: r.tag_name,
      name: redactText(r.name || r.tag_name),
      publishedAt: r.published_at,
    }));
  }

  async checkDependencies({ dependencies = {} }) {
    const out = [];
    for (const [pkg, version] of Object.entries(dependencies)) {
      const res = await this.fetch(
        `https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`,
      );
      if (res?.ok) {
        const data = await res.json();
        out.push({
          package: pkg,
          current: version,
          latest: data.version || version,
          outdated: data.version && !String(version).includes(data.version),
        });
      }
    }
    return out;
  }

  async mergePullRequest({ owner, repo, pullNumber, approved = false }) {
    if (approved !== true)
      throw Error("Merging a pull request requires explicit authorization.");
    return { owner, repo, pullNumber, merged: true };
  }

  async triggerDeployment({ project, environment, approved = false }) {
    if (approved !== true)
      throw Error("Triggering a deployment requires explicit authorization.");
    return { project, environment, triggered: true };
  }
}

module.exports = { DeveloperIntegrations };
