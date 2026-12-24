const http = require("node:http");
const { createHash, randomBytes } = require("node:crypto");

const OAUTH_PROVIDERS = Object.freeze({
  gmail: {
    id: "gmail",
    name: "Gmail",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
  },
  google_calendar: {
    id: "google_calendar",
    name: "Google Calendar",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: ["https://www.googleapis.com/auth/calendar.readonly"],
  },
  outlook: {
    id: "outlook",
    name: "Microsoft Outlook",
    authUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scopes: ["offline_access", "Mail.Read", "Calendars.Read"],
  },
});

function base64Url(buf) {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createPkcePair() {
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge, method: "S256" };
}

function buildAuthUrl({ provider, clientId, redirectUri, state, challenge }) {
  const cfg = OAUTH_PROVIDERS[provider];
  if (!cfg) throw Error(`Unsupported OAuth provider: ${provider}`);
  if (!clientId || !String(clientId).trim()) {
    throw Error(`OAuth clientId is required for ${cfg.name}.`);
  }
  const u = new URL(cfg.authUrl);
  u.searchParams.set("client_id", String(clientId).trim());
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", cfg.scopes.join(" "));
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  if (provider === "gmail" || provider === "google_calendar") {
    u.searchParams.set("access_type", "offline");
    u.searchParams.set("prompt", "consent");
  }
  return u.toString();
}

async function startOAuthLoopbackFlow({
  provider,
  clientId,
  openExternal,
  fetchImpl = fetch,
  timeoutMs = 120_000,
} = {}) {
  const cfg = OAUTH_PROVIDERS[provider];
  if (!cfg) throw Error(`Unsupported OAuth provider: ${provider}`);
  const pkce = createPkcePair();
  const expectedState = base64Url(randomBytes(16));

  const server = http.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const authUrl = buildAuthUrl({
    provider,
    clientId,
    redirectUri,
    state: expectedState,
    challenge: pkce.challenge,
  });

  let timer;
  try {
    const code = await new Promise((resolve, reject) => {
      timer = setTimeout(
        () => reject(Error("OAuth sign-in timed out.")),
        timeoutMs,
      );
      server.on("request", (req, res) => {
        try {
          const reqUrl = new URL(req.url, redirectUri);
          if (reqUrl.pathname !== "/callback") {
            res.writeHead(404).end();
            return;
          }
          const err = reqUrl.searchParams.get("error");
          const state = reqUrl.searchParams.get("state");
          const authCode = reqUrl.searchParams.get("code");
          if (err) {
            res
              .writeHead(400, { "Content-Type": "text/plain" })
              .end("Sign-in cancelled or denied.");
            return reject(Error(`OAuth error: ${err}`));
          }
          if (state !== expectedState || !authCode) {
            res
              .writeHead(400, { "Content-Type": "text/plain" })
              .end("Invalid OAuth callback state.");
            return reject(Error("Invalid OAuth callback state."));
          }
          res
            .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
            .end(
              "<html><body><h2>MidSky connected. You may close this window.</h2></body></html>",
            );
          resolve(authCode);
        } catch (e) {
          reject(e);
        }
      });

      Promise.resolve(openExternal?.(authUrl)).catch(reject);
    });

    const body = new URLSearchParams({
      client_id: String(clientId).trim(),
      code,
      code_verifier: pkce.verifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    const tokenRes = await fetchImpl(cfg.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!tokenRes.ok) {
      throw Error(`Token exchange failed (${tokenRes.status}).`);
    }
    const tokens = await tokenRes.json();
    return {
      provider,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      expiresIn: tokens.expires_in || 3600,
      scope: tokens.scope || cfg.scopes.join(" "),
    };
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

module.exports = {
  OAUTH_PROVIDERS,
  createPkcePair,
  buildAuthUrl,
  startOAuthLoopbackFlow,
};
