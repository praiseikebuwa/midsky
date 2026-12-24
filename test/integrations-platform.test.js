const test = require("node:test");
const assert = require("node:assert/strict");
const {
  INTEGRATION_CATALOG,
  IntegrationRegistry,
  DeveloperIntegrations,
} = require("../app/integrations");
const { EmailAssistant } = require("../app/connectors/email");
const { CalendarAssistant } = require("../app/connectors/calendar");

test("IntegrationRegistry registers 17 connectors, hides tokens, validates schemas, and gates approvals", async () => {
  assert.equal(Object.keys(INTEGRATION_CATALOG).length, 17);
  const reg = new IntegrationRegistry();

  assert.throws(
    () =>
      reg.connect({
        connectorId: "github",
        token: "ghp_abc",
        authorized: false,
      }),
    /explicit authorization/,
  );

  let refreshed = false;
  let revoked = false;
  const meta = reg.connect({
    connectorId: "github",
    token: "tok-old",
    refreshToken: "ref-1",
    expiresAt: Date.now() - 10,
    authorized: true,
    onRefresh: async () => {
      refreshed = true;
      return { token: "tok-new" };
    },
    onRevoke: async () => {
      revoked = true;
    },
  });
  assert.equal(JSON.stringify(meta).includes("tok-old"), false);
  assert.equal(JSON.stringify(reg.listConnected()).includes("tok-old"), false);

  await assert.rejects(
    () =>
      reg.execute({
        connectorId: "github",
        action: "inspect_repo",
        params: { owner: 123, repo: "midsky" },
      }),
    /must be of type string/,
  );

  await assert.rejects(
    () =>
      reg.execute({
        connectorId: "github",
        action: "merge_pr",
        params: { owner: "o", repo: "r", pullNumber: 1 },
        approved: false,
      }),
    /explicit user approval/,
  );

  let sawToken = "";
  await reg.execute({
    connectorId: "github",
    action: "inspect_repo",
    params: { owner: "o", repo: "r" },
    executor: async ({ token }) => {
      sawToken = token;
      return { ok: true };
    },
  });
  assert.equal(refreshed, true);
  assert.equal(sawToken, "tok-new");

  await reg.disconnect("github");
  assert.equal(revoked, true);
  assert.equal(reg.listConnected().length, 0);
});

test("EmailAssistant & CalendarAssistant support search, triage, briefs, previews, and deletion gates", async () => {
  const sampleMsgs = [
    {
      id: "m1",
      from: "boss@co.com",
      subject: "Urgent: Review Q4 report",
      body: "Please review the attached PDF before Friday.",
      attachments: [{ filename: "q4.pdf" }],
    },
    {
      id: "m2",
      from: "news@digest.com",
      subject: "Weekly newsletter",
      body: "Click to unsubscribe.",
    },
  ];
  const email = new EmailAssistant({
    adapter: { list: async () => sampleMsgs },
  });
  const acc = email.connectAccount({
    provider: "gmail",
    address: "me@co.com",
    authorized: true,
  });

  const hits = await email.searchMessages(acc.id, {
    sender: "boss@co.com",
    hasAttachment: true,
  });
  assert.equal(hits.length, 1);
  assert.equal(email.identifyImportant(sampleMsgs).length, 1);
  assert.equal(email.extractActionItems(sampleMsgs).length, 1);
  assert.equal(email.findAttachments(sampleMsgs)[0].filename, "q4.pdf");

  const draft = email.createDraft({
    accountId: acc.id,
    to: "boss@co.com",
    subject: "Re: Q4",
    body: "Reviewed.",
  });
  assert.equal(email.previewDraft(draft.id).recipient, "boss@co.com");
  await assert.rejects(
    () => email.deleteMessage(acc.id, "m1", { approved: false }),
    /explicit user approval/,
  );

  const cal = new CalendarAssistant();
  const inv = cal.draftInvitation({
    title: "Sprint Planning",
    attendees: ["a@co.com"],
    startMs: 1000,
    endMs: 2000,
  });
  assert.throws(
    () => cal.sendInvitation(inv.id, { approved: false }),
    /approval/,
  );
  const ev = cal.sendInvitation(inv.id, { approved: true });
  assert.equal(cal.searchMeetings("sprint").length, 1);
  assert.match(
    cal.prepareMeetingBrief(ev.id, { relatedNotes: ["Note 1"] }).summary,
    /Sprint Planning/,
  );
  assert.throws(() => cal.deleteEvent(ev.id, { approved: false }), /approval/);
  assert.equal(cal.deleteEvent(ev.id, { approved: true }), true);
});

test("DeveloperIntegrations inspects repos, issues, PRs, builds, commits, releases, deps, and gates merges", async () => {
  const dev = new DeveloperIntegrations({
    getToken: async () => "tok",
    fetchImpl: async (url) => {
      if (url.includes("/actions/runs")) {
        return {
          ok: true,
          json: async () => ({
            workflow_runs: [{ id: 1, name: "CI", conclusion: "success" }],
          }),
        };
      }
      if (url.includes("/pulls")) {
        return {
          ok: true,
          json: async () => [
            { number: 7, title: "Fix bug", user: { login: "alice" } },
          ],
        };
      }
      if (url.includes("registry.npmjs.org")) {
        return { ok: true, json: async () => ({ version: "2.0.0" }) };
      }
      return {
        ok: true,
        json: async () => ({
          full_name: "o/r",
          description: "sk-1234567890abcdef1234567890",
        }),
      };
    },
  });

  const repo = await dev.inspectRepository({ owner: "o", repo: "r" });
  assert.equal(repo.description, "[REDACTED_SECRET]");
  const prs = await dev.summarizePullRequests({ owner: "o", repo: "r" });
  assert.equal(prs[0].number, 7);
  const builds = await dev.getBuildStatus({ owner: "o", repo: "r" });
  assert.equal(builds[0].status, "success");
  const deps = await dev.checkDependencies({
    dependencies: { express: "1.0.0" },
  });
  assert.equal(deps[0].outdated, true);

  await assert.rejects(
    () =>
      dev.mergePullRequest({
        owner: "o",
        repo: "r",
        pullNumber: 7,
        approved: false,
      }),
    /explicit authorization/,
  );
  await assert.rejects(
    () =>
      dev.triggerDeployment({
        project: "r",
        environment: "prod",
        approved: false,
      }),
    /explicit authorization/,
  );
});
