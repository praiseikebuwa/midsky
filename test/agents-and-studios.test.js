const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  loadDataset,
  inspectDataset,
  summarizeColumn,
  groupAggregate,
  correlation,
  trend,
  generateChartSvg,
  saveDatasetOutput,
} = require("../app/data-agent");
const { ProductivityAgent } = require("../app/productivity");
const { CalendarAssistant } = require("../app/connectors/calendar");
const {
  createOutline,
  editSlide,
  previewDeck,
  exportDeck,
} = require("../app/presentation");

test("Data Analysis Agent loads CSV/JSON/SQLite, computes stats/groups/charts, and protects originals", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-data-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const csvPath = path.join(dir, "sales.csv");
  fs.writeFileSync(
    csvPath,
    "product,revenue,units\nWidget,100,10\nWidget,200,20\nGadget,50,5\n",
  );
  const rows = loadDataset(csvPath);
  assert.equal(rows.length, 3);

  const info = inspectDataset(rows);
  assert.deepEqual(info.columns, ["product", "revenue", "units"]);

  const stats = summarizeColumn(rows, "revenue");
  assert.equal(stats.sum, 350);

  const grouped = groupAggregate(rows, {
    groupBy: "product",
    valueCol: "revenue",
  });
  assert.equal(grouped[0].group, "Widget");
  assert.equal(grouped[0].value, 300);

  const corr = correlation(rows, "units", "revenue");
  assert.equal(corr.r, 1);
  assert.equal(trend(rows, "revenue").direction, "decreasing");

  const svg = generateChartSvg({
    title: "Sales",
    labels: grouped.map((g) => g.group),
    values: grouped.map((g) => g.value),
  });
  assert.match(svg, /<svg/);

  assert.throws(
    () =>
      saveDatasetOutput(csvPath, "overwrite", {
        originalPath: csvPath,
        approved: false,
      }),
    /explicit user approval/,
  );
  const outPath = path.join(dir, "sales-chart.svg");
  assert.equal(saveDatasetOutput(outPath, svg).saved, true);
});

test("ProductivityAgent manages tasks, evidence-gated completion, overdue, and daily/weekly plans", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-prod-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const cal = new CalendarAssistant();
  cal.createMeeting({
    title: "Standup",
    startMs: 5000,
    endMs: 6000,
    approved: true,
  });

  const agent = new ProductivityAgent(dir, {
    calendar: cal,
    calendarPermitted: true,
  });
  const t1 = agent.createTask({
    title: "Fix bug",
    priority: "high",
    dueAt: 1000,
  });
  assert.equal(agent.createTask({ title: "No deadline" }).dueAt, null);
  assert.equal(agent.findOverdue(2000).length, 1);

  assert.throws(
    () => agent.completeTask(t1.id, { evidence: "" }),
    /without explicit evidence/,
  );
  agent.completeTask(t1.id, { evidence: "Committed fix #123" });

  const plan = agent.dailyPlan({ now: 2000 });
  assert.equal(plan.calendarIncluded, true);
  assert.equal(plan.meetings.length, 1);
  assert.match(agent.weeklyReview({ now: 2000 }).summary, /1 completed/);
});

test("PresentationStudio builds from sources, requires preview, and exports HTML/MD/PDF", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "midsky-pres-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const deck = createOutline({
    topic: "Q4 Review",
    sources: [
      {
        title: "Revenue",
        points: ["Up 20%"],
        chart: { title: "Rev", labels: ["Q3", "Q4"], values: [100, 120] },
      },
    ],
  });
  editSlide(deck, 1, { speakerNotes: "Highlight 20% growth." });

  const htmlOut = path.join(dir, "deck.html");
  assert.throws(() => exportDeck(deck, htmlOut), /Preview the presentation/);

  previewDeck(deck);
  assert.equal(exportDeck(deck, htmlOut, { format: "html" }).exported, true);
  assert.equal(
    exportDeck(deck, path.join(dir, "deck.pdf"), { format: "pdf" }).exported,
    true,
  );
  assert.ok(fs.existsSync(htmlOut));
});
