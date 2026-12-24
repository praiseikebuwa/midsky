const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  EmailAssistant,
  OAuthEmailAdapter,
  ImapAdapter,
} = require("../app/connectors/email");
const {
  CalendarAssistant,
  CalDavAdapter,
  parseIcsEvents,
} = require("../app/connectors/calendar");
const {
  NotificationCenter,
  OSNotificationListener,
  parseDbusNotify,
} = require("../app/notifications");
const {
  CrossDeviceController,
  createTlsRemoteTransport,
  createTlsRemoteServer,
} = require("../app/remote");

test("OAuthEmailAdapter lists and sends via Gmail/Outlook APIs", async () => {
  const calls = [];
  const adapter = new OAuthEmailAdapter({
    provider: "gmail",
    getToken: async () => "tok-123",
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      if (url.includes("/messages/send")) {
        return { ok: true, json: async () => ({ id: "sent-1" }) };
      }
      return {
        ok: true,
        json: async () => ({ messages: [{ id: "m1", snippet: "Hello!" }] }),
      };
    },
  });
  const email = new EmailAssistant({ adapter });
  const acc = email.connectAccount({
    provider: "gmail",
    address: "user@example.com",
    authorized: true,
  });
  const msgs = await email.listMessages(acc.id, { query: "invoice" });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].body, "Hello!");
  const draft = email.createDraft({
    accountId: acc.id,
    to: "a@b.com",
    subject: "Hi",
    body: "Body",
  });
  await email.sendDraft(draft.id, { approved: true });
  assert.equal(calls.length, 2);
});

test("ImapAdapter authenticates and parses SEARCH results over TLS", async () => {
  const sent = [];
  const adapter = new ImapAdapter({
    host: "imap.example.com",
    user: "me@example.com",
    pass: "secret",
    connect: () => {
      const sock = new EventEmitter();
      sock.write = (data) => {
        sent.push(data);
        if (data.startsWith("A001 ")) sock.emit("data", "A001 OK LOGIN\r\n");
        if (data.startsWith("A002 ")) sock.emit("data", "A002 OK SELECT\r\n");
        if (data.startsWith("A003 "))
          sock.emit("data", "* SEARCH 10 11\r\nA003 OK SEARCH\r\n");
      };
      sock.end = () => {};
      sock.destroy = () => {};
      queueMicrotask(() => sock.emit("data", "* OK IMAP4rev1 ready\r\n"));
      return sock;
    },
  });
  const msgs = await adapter.list("acc-1", { limit: 5 });
  assert.deepEqual(
    msgs.map((m) => m.id),
    ["10", "11"],
  );
  assert.ok(sent.some((s) => s.includes("LOGIN")));
});

test("CalDavAdapter parses ICS events and CalendarAssistant.sync imports them", async () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:evt-1",
    "SUMMARY:Standup",
    "DTSTART:20261224T090000Z",
    "DTEND:20261224T093000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  assert.equal(parseIcsEvents(ics).length, 1);

  const adapter = new CalDavAdapter({
    baseUrl: "https://cal.example.com/dav",
    getAuthHeader: async () => "Bearer cal-tok",
    fetchImpl: async () => ({ ok: true, text: async () => ics }),
  });
  const cal = new CalendarAssistant({ adapter });
  await cal.sync();
  assert.equal(cal.events.length, 1);
  assert.equal(cal.events[0].title, "Standup");
});

test("OSNotificationListener parses Windows and D-Bus notifications and deduplicates", () => {
  const nc = new NotificationCenter();
  const listener = new OSNotificationListener({
    platform: "win32",
    spawn: () => {
      const proc = new EventEmitter();
      proc.stdout = new EventEmitter();
      queueMicrotask(() => {
        proc.stdout.emit(
          "data",
          JSON.stringify([
            { id: 42, app: "Mail", title: "Urgent payment", body: "Due" },
          ]),
        );
        proc.emit("exit", 0);
      });
      return proc;
    },
  });
  nc.attachListener(listener);
  listener.pollOnce();
  return new Promise((resolve) =>
    setTimeout(() => {
      assert.equal(nc.items.length, 1);
      assert.equal(nc.items[0].priority, "high");
      const parsed = parseDbusNotify(
        'member=Notify\nstring "Slack"\nuint32 0\nstring ""\nstring "Alert"\nstring "Server down"',
      );
      assert.deepEqual(parsed, {
        app: "Slack",
        title: "Alert",
        body: "Server down",
      });
      resolve();
    }, 20),
  );
});

test("createTlsRemoteTransport & createTlsRemoteServer execute verified remote commands", async () => {
  let handler;
  const server = createTlsRemoteServer({
    createServer: (_opts, onConn) => {
      handler = onConn;
      return { close: () => {} };
    },
    verifyToken: (hash) => Boolean(hash),
    onCommand: async (cmd) => ({ ran: cmd }),
  });
  assert.ok(server);

  const transport = createTlsRemoteTransport({
    tlsConnect: () => {
      const client = new EventEmitter();
      const srv = new EventEmitter();
      client.write = (d) => srv.emit("data", d);
      srv.write = (d) => client.emit("data", d);
      client.end = () => {};
      client.destroy = () => {};
      handler(srv);
      queueMicrotask(() => client.emit("secureConnect"));
      return client;
    },
  });

  const remote = new CrossDeviceController({ transport });
  const code = remote.createPairingCode();
  remote.pairDevice({
    id: "pc-2",
    name: "Workstation",
    address: "192.168.1.25:8443",
    pairingCode: code,
    expectedCode: code,
  });
  const res = await remote.sendCommand("pc-2", "open terminal", {
    approved: true,
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.result, { ran: "open terminal" });
});
