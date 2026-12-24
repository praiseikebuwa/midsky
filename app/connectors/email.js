const { randomUUID } = require("node:crypto");
const tls = require("node:tls");

const EMAIL_PROVIDERS = new Set(["gmail", "outlook", "imap"]);
const EMAIL_ADDRESS_RE =
  /^[^\s@<>()[\]\\,;:"\r\n]+@[^\s@<>()[\]\\,;:"\r\n]+\.[^\s@<>()[\]\\,;:"\r\n]+$/;
const HAS_LINE_BREAK_RE = /[\r\n]/;

function validateEmailAddress(address) {
  const clean = String(address || "").trim();
  if (HAS_LINE_BREAK_RE.test(clean) || !EMAIL_ADDRESS_RE.test(clean)) {
    throw Error("Invalid recipient email address.");
  }
  return clean;
}

function encodeEmailSubject(subject) {
  const clean = String(subject || "");
  if (HAS_LINE_BREAK_RE.test(clean)) {
    throw Error("Invalid email subject: line breaks are not allowed.");
  }
  if (/[^\x20-\x7E]/.test(clean)) {
    return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
  }
  return clean;
}

function encodeXOAuth2(user, token) {
  return Buffer.from(`user=${user}\x01auth=Bearer ${token}\x01\x01`).toString(
    "base64",
  );
}

class OAuthEmailAdapter {
  constructor({ fetchImpl = fetch, getToken, provider = "gmail" } = {}) {
    this.fetch = fetchImpl;
    this.getToken = getToken;
    this.provider = provider;
  }

  async _headers(accountId) {
    const token = await this.getToken?.(accountId);
    if (!token) throw Error("OAuth access token missing.");
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }

  async list(accountId, { query = "", limit = 20 } = {}) {
    const headers = await this._headers(accountId);
    if (this.provider === "outlook") {
      const url = new URL("https://graph.microsoft.com/v1.0/me/messages");
      url.searchParams.set("$top", String(limit));
      if (query) url.searchParams.set("$search", `"${query}"`);
      const res = await this.fetch(url.toString(), { headers });
      if (!res.ok) throw Error(`Outlook API failed (${res.status})`);
      const data = await res.json();
      return (data.value || []).map((m) => ({
        id: m.id,
        from: m.from?.emailAddress?.address || "",
        subject: m.subject || "",
        body: m.bodyPreview || "",
      }));
    }
    const url = new URL(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages",
    );
    url.searchParams.set("maxResults", String(limit));
    if (query) url.searchParams.set("q", query);
    const res = await this.fetch(url.toString(), { headers });
    if (!res.ok) throw Error(`Gmail API failed (${res.status})`);
    const data = await res.json();
    return (data.messages || []).map((m) => ({
      id: m.id,
      from: "",
      subject: "",
      body: m.snippet || "",
    }));
  }

  async send(draft) {
    const headers = await this._headers(draft.accountId);
    if (this.provider === "outlook") {
      const res = await this.fetch(
        "https://graph.microsoft.com/v1.0/me/sendMail",
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            message: {
              subject: draft.subject,
              body: { contentType: "Text", content: draft.body },
              toRecipients: [{ emailAddress: { address: draft.to } }],
            },
          }),
        },
      );
      if (!res.ok) throw Error(`Outlook send failed (${res.status})`);
      return;
    }
    const safeTo = validateEmailAddress(draft.to);
    const safeSubject = encodeEmailSubject(draft.subject);
    const raw = Buffer.from(
      `To: ${safeTo}\r\nSubject: ${safeSubject}\r\n\r\n${draft.body}`,
    ).toString("base64url");
    const res = await this.fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ raw }),
      },
    );
    if (!res.ok) throw Error(`Gmail send failed (${res.status})`);
  }

  async move(accountId, messageId, folder) {
    const headers = await this._headers(accountId);
    if (this.provider === "outlook") {
      const res = await this.fetch(
        `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}/move`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ destinationId: folder }),
        },
      );
      if (!res.ok) throw Error(`Outlook move failed (${res.status})`);
    }
  }
}

class ImapAdapter {
  constructor({
    connect = tls.connect,
    host,
    port = 993,
    user,
    pass = "",
    getToken = null,
  } = {}) {
    this.connect = connect;
    this.host = host;
    this.port = port;
    this.user = user;
    this.pass = pass;
    this.getToken = getToken;
  }

  _runSession(commands) {
    return new Promise((resolve, reject) => {
      if (!this.host || !this.user)
        return reject(Error("IMAP host and user are required."));
      const socket = this.connect({
        host: this.host,
        port: this.port,
        servername: this.host,
      });
      let buffer = "";
      let idx = 0;
      const responses = [];
      const sendNext = () => {
        if (idx >= commands.length) {
          socket.write("ZZZ LOGOUT\r\n");
          socket.end();
          return resolve(responses);
        }
        const tag = `A${String(idx + 1).padStart(3, "0")}`;
        socket.write(`${tag} ${commands[idx]}\r\n`);
      };
      socket.on("error", reject);
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const lines = buffer.split("\r\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (line.startsWith("* OK") && idx === 0 && responses.length === 0) {
            sendNext();
            continue;
          }
          const tag = `A${String(idx + 1).padStart(3, "0")}`;
          if (line.startsWith(`${tag} `)) {
            if (line.includes(" BAD ") || line.includes(" NO ")) {
              socket.destroy();
              return reject(Error(`IMAP error: ${line}`));
            }
            responses.push(line);
            idx++;
            sendNext();
          } else {
            responses.push(line);
          }
        }
      });
    });
  }

  async _authCommand(accountId) {
    if (this.getToken) {
      const token = await this.getToken(accountId);
      return `AUTHENTICATE XOAUTH2 ${encodeXOAuth2(this.user, token)}`;
    }
    const cleanPass = String(this.pass || "").replace(/"/g, '\\"');
    const cleanUser = String(this.user || "").replace(/"/g, '\\"');
    return `LOGIN "${cleanUser}" "${cleanPass}"`;
  }

  async list(accountId, { query = "", folder = "INBOX", limit = 20 } = {}) {
    const auth = await this._authCommand(accountId);
    const searchCmd = query ? `SEARCH TEXT "${query}"` : "SEARCH ALL";
    const lines = await this._runSession([
      auth,
      `SELECT "${folder}"`,
      searchCmd,
    ]);
    const searchLine = lines.find((l) => l.startsWith("* SEARCH"));
    if (!searchLine) return [];
    const ids = searchLine
      .replace("* SEARCH", "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(-limit);
    return ids.map((id) => ({
      id,
      from: "",
      subject: `Message #${id}`,
      body: "",
    }));
  }

  async move(accountId, messageId, folder) {
    const auth = await this._authCommand(accountId);
    await this._runSession([
      auth,
      `COPY ${messageId} "${folder}"`,
      `STORE ${messageId} +FLAGS (\\Deleted)`,
      "EXPUNGE",
    ]);
  }
}

class EmailAssistant {
  constructor({ adapter = null } = {}) {
    this.adapter = adapter;
    this.accounts = new Map();
    this.drafts = new Map();
  }

  connectAccount({ provider, address, authorized = false, adapter = null }) {
    if (authorized !== true)
      throw Error(
        "Connecting an email account requires explicit user authorization.",
      );
    if (!EMAIL_PROVIDERS.has(provider))
      throw Error(`Unsupported email provider: ${provider}`);
    const cleanAddr = String(address || "")
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAddr))
      throw Error("Valid email address is required.");
    const account = {
      id: randomUUID().slice(0, 8),
      provider,
      address: cleanAddr,
      adapter,
      connectedAt: Date.now(),
    };
    this.accounts.set(account.id, account);
    return {
      id: account.id,
      provider: account.provider,
      address: account.address,
      connectedAt: account.connectedAt,
    };
  }

  _adapterFor(accountId) {
    return this.accounts.get(accountId)?.adapter || this.adapter;
  }

  async listMessages(
    accountId,
    { query = "", folder = "INBOX", limit = 20 } = {},
  ) {
    if (!this.accounts.has(accountId))
      throw Error("Email account not connected.");
    const adapter = this._adapterFor(accountId);
    if (!adapter?.list) return [];
    return adapter.list(accountId, { query, folder, limit });
  }

  async searchMessages(
    accountId,
    {
      sender = "",
      subject = "",
      hasAttachment = false,
      query = "",
      limit = 20,
    } = {},
  ) {
    const parts = [query];
    if (sender) parts.push(`from:${sender}`);
    if (subject) parts.push(`subject:${subject}`);
    if (hasAttachment) parts.push("has:attachment");
    const list = await this.listMessages(accountId, {
      query: parts.filter(Boolean).join(" "),
      limit,
    });
    return list.filter((m) => {
      if (
        sender &&
        !String(m.from || "")
          .toLowerCase()
          .includes(sender.toLowerCase())
      )
        return false;
      if (
        subject &&
        !String(m.subject || "")
          .toLowerCase()
          .includes(subject.toLowerCase())
      )
        return false;
      if (hasAttachment && !m.attachments?.length) return false;
      return true;
    });
  }

  categorizeMessage(msg = {}) {
    const text = `${msg.subject || ""} ${msg.body || ""}`.toLowerCase();
    if (/\b(?:security|2fa|verification|password|alert)\b/.test(text))
      return "security";
    if (/\b(?:invoice|payment|receipt|billing)\b/.test(text)) return "finance";
    if (/\b(?:meeting|calendar|invite|agenda)\b/.test(text)) return "meeting";
    if (/\b(?:unsubscribe|newsletter|digest)\b/.test(text)) return "newsletter";
    return "general";
  }

  identifyImportant(messages = []) {
    return messages.filter((m) => {
      const cat = this.categorizeMessage(m);
      return (
        cat === "security" ||
        cat === "finance" ||
        /\b(?:urgent|asap|action required|deadline)\b/i.test(
          `${m.subject || ""} ${m.body || ""}`,
        )
      );
    });
  }

  extractActionItems(messages = []) {
    const items = [];
    for (const m of messages) {
      const sentences = String(m.body || "").split(/(?<=[.!?])\s+/);
      for (const s of sentences) {
        if (/\b(?:please|todo|action|review|send|confirm|reply)\b/i.test(s)) {
          items.push(s.trim());
        }
      }
    }
    return items;
  }

  findAttachments(messages = []) {
    return messages.flatMap((m) =>
      (m.attachments || []).map((att) => ({
        messageId: m.id,
        subject: m.subject || "",
        filename: att.filename || att.name || String(att),
      })),
    );
  }

  previewDraft(draftId) {
    const draft = this.drafts.get(draftId);
    if (!draft) throw Error(`Draft ${draftId} not found.`);
    return {
      action: "send_email",
      recipient: draft.to,
      subject: draft.subject,
      body: draft.body,
    };
  }

  summarizeThread(messages = []) {
    if (!messages.length) return { count: 0, summary: "Empty thread." };
    const participants = [
      ...new Set(messages.map((m) => m.from).filter(Boolean)),
    ];
    const latest = messages[messages.length - 1];
    return {
      count: messages.length,
      participants,
      subject: latest.subject || "(no subject)",
      summary: `${messages.length} message(s) among ${participants.join(", ") || "unknown"}. Latest: ${String(latest.body || "").slice(0, 140)}`,
    };
  }

  createDraft({ accountId, to, subject, body }) {
    if (!this.accounts.has(accountId))
      throw Error("Email account not connected.");
    const safeTo = validateEmailAddress(to);
    const cleanSubject = String(subject || "").trim();
    if (HAS_LINE_BREAK_RE.test(cleanSubject))
      throw Error("Invalid email subject: line breaks are not allowed.");
    const draft = {
      id: randomUUID().slice(0, 8),
      accountId,
      to: safeTo,
      subject: cleanSubject,
      body: String(body || ""),
      status: "draft",
      createdAt: Date.now(),
    };
    this.drafts.set(draft.id, draft);
    return draft;
  }

  async sendDraft(draftId, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Sending an email requires explicit user approval.");
    const draft = this.drafts.get(draftId);
    if (!draft) throw Error(`Draft ${draftId} not found.`);
    const adapter = this._adapterFor(draft.accountId);
    if (adapter?.send) await adapter.send(draft);
    draft.status = "sent";
    draft.sentAt = Date.now();
    return draft;
  }

  async moveMessage(accountId, messageId, folder, { approved = false } = {}) {
    if (!this.accounts.has(accountId))
      throw Error("Email account not connected.");
    if (approved !== true)
      throw Error("Organizing emails requires explicit user approval.");
    const adapter = this._adapterFor(accountId);
    if (adapter?.move) await adapter.move(accountId, messageId, folder);
    return { messageId, folder, moved: true };
  }

  async deleteMessage(accountId, messageId, { approved = false } = {}) {
    if (!this.accounts.has(accountId))
      throw Error("Email account not connected.");
    if (approved !== true)
      throw Error("Deleting an email requires explicit user approval.");
    return { accountId, messageId, deleted: true };
  }
}

module.exports = {
  EmailAssistant,
  OAuthEmailAdapter,
  ImapAdapter,
  EMAIL_PROVIDERS,
};
