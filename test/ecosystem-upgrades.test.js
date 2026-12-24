const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const {
  createPkcePair,
  buildAuthUrl,
  startOAuthLoopbackFlow,
} = require("../app/connectors/oauth-wizard");
const {
  detectRepeatedSequences,
  exportLearnedWorkflowBundle,
} = require("../app/workflow-learning");

test("Live OAuth PKCE wizard completes loopback callback and token exchange", async () => {
  const pkce = createPkcePair();
  assert.equal(pkce.method, "S256");
  assert.ok(pkce.verifier.length >= 43);

  const url = buildAuthUrl({
    provider: "gmail",
    clientId: "client-123",
    redirectUri: "http://127.0.0.1:1234/callback",
    state: "st-1",
    challenge: pkce.challenge,
  });
  assert.match(url, /accounts\.google\.com/);
  assert.match(url, /code_challenge_method=S256/);

  const tokens = await startOAuthLoopbackFlow({
    provider: "outlook",
    clientId: "client-outlook",
    openExternal: (authUrl) => {
      const parsed = new URL(authUrl);
      const redirect = parsed.searchParams.get("redirect_uri");
      const state = parsed.searchParams.get("state");
      http.get(
        `${redirect}?code=auth_code_99&state=${encodeURIComponent(state)}`,
      );
    },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        access_token: "at-123",
        refresh_token: "rt-456",
        expires_in: 3600,
      }),
    }),
  });

  assert.equal(tokens.provider, "outlook");
  assert.equal(tokens.accessToken, "at-123");
  assert.equal(tokens.refreshToken, "rt-456");
});

test("detectRepeatedSequences finds repeated ActivityTimeline patterns and packages .midsky-workflow.json bundles", () => {
  const events = [
    { action: "open chrome" },
    { action: "scroll down" },
    { action: "open chrome" },
    { action: "scroll down" },
    { action: "open notes" },
  ];

  const suggestions = detectRepeatedSequences(events);
  assert.ok(suggestions.length >= 1);
  assert.deepEqual(suggestions[0].steps, ["open chrome", "scroll down"]);
  assert.equal(suggestions[0].occurrences, 2);

  const bundle = exportLearnedWorkflowBundle({
    name: suggestions[0].name,
    steps: suggestions[0].steps,
  });
  assert.equal(bundle.format, "midsky-workflow-bundle");
  assert.ok(bundle.sha256);
});
