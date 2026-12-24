const test = require("node:test");
const assert = require("node:assert/strict");
const { createHistory, historyCommand } = require("../app/history");

test("history records summaries without storing typed secrets and respects limit", () => {
  const history = createHistory(3);
  assert.equal(history.format(), "No actions in this session yet.");

  history.record({ action: "open", text: "chrome" });
  history.record({ action: "type", text: "my-secret-password" });
  history.record({ action: "scroll", dy: 600 });
  history.record({ action: "drag", x: 100, y: 200, toX: 300, toY: 400 });

  const items = history.list();
  assert.equal(items.length, 3);
  assert.equal(items[0].summary, "type (18 chars)");
  assert.ok(!JSON.stringify(items).includes("my-secret-password"));
  assert.equal(
    history.format(),
    "1. type (18 chars) · 2. scroll down 600 · 3. drag (100, 200) to (300, 400)",
  );

  history.clear();
  assert.equal(history.list().length, 0);
  assert.equal(history.format(), "No actions in this session yet.");
});

test("historyCommand matches show and clear phrases locally", () => {
  assert.equal(historyCommand("show history"), "show");
  assert.equal(historyCommand("Hey MidSky, session history?"), "show");
  assert.equal(historyCommand("what did you do"), "show");
  assert.equal(historyCommand("clear history"), "clear");
  assert.equal(historyCommand("open history"), null);
});
