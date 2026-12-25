import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { getAnalytics, getWarehouseUsage } from "../dist/index.js";

const day = { startTime: "2026-03-29", endTime: "2026-03-30" };

// Run the generated grouping, predicates and credit expressions over hourly input.
// Only the catalog name and Snowflake-specific scalar functions need adapters.
function metering(t, hours) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.function("TO_TIMESTAMP_TZ", value => new Date(value).toISOString());
  db.function("DATE_TRUNC", (grain, value) => {
    const date = new Date(value);
    if (grain === "day") date.setUTCHours(0, 0, 0, 0);
    else if (grain === "hour") date.setUTCMinutes(0, 0, 0);
    else assert.fail(grain);
    return date.toISOString();
  });
  db.function("GREATEST", (a, b) => a === null || b === null ? null : Math.max(a, b));
  db.exec(`CREATE TABLE metering (
    start_time TEXT, warehouse_name TEXT, credits_used REAL, credits_used_compute REAL,
    credits_used_cloud_services REAL, credits_attributed_compute_queries REAL
  )`);
  const insert = db.prepare("INSERT INTO metering VALUES (?, ?, ?, ?, ?, ?)");
  for (const [time, warehouse, total, compute, cloud, attributed] of hours) {
    insert.run(new Date(time).toISOString(), warehouse, total, compute, cloud, attributed);
  }
  return {
    async query(sql, { binds }) {
      if (sql.includes("SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY")) return { rows: [] };
      const statement = db.prepare(sql.replace("SNOWFLAKE.ACCOUNT_USAGE.WAREHOUSE_METERING_HISTORY", "metering"));
      return { rows: statement.all(...binds) };
    }
  };
}

test("daily credits reconcile to hourly compute and cloud usage at UTC boundaries", async t => {
  const client = metering(t, [
    ["2026-03-29T00:00:00+01:00", "A", 99, 99, 0, 0],
    ["2026-03-29T01:00:00+01:00", "A", 2.25, 2, 0.25, 1.5],
    ["2026-03-29T03:00:00+02:00", "A", 1.125, 1, 0.125, 0],
    ["2026-03-30T01:00:00+02:00", "B", 4, 4, 0, 4],
    ["2026-03-30T02:00:00+02:00", "B", 99, 99, 0, 0]
  ]);
  const { usage, summary } = await getAnalytics(client, day);
  assert.deepEqual(usage.map(row => row.warehouseName), ["B", "A"]);
  assert.deepEqual(usage[1], {
    periodStart: "2026-03-29T00:00:00.000Z", warehouseName: "A",
    creditsUsed: 3.375, computeCredits: 3, cloudServicesCredits: 0.375,
    queryAttributedComputeCredits: 1.5, estimatedIdleComputeCredits: 1.5,
    meteredHours: 2, hoursWithoutQueryAttribution: 0, hoursWithoutCloudServices: 0
  });
  assert.equal(summary.creditsUsed, 7.375);
  assert.equal(summary.computeCredits, 7);
  assert.equal(summary.cloudServicesCredits, 0.375);
  assert.equal(summary.estimatedIdleComputeCredits, 1.5);
  assert.equal(summary.queryAttributedComputeCredits, 5.5);
  assert.equal(summary.warehouseCount, 2);
  assert.equal(summary.meteredHours, 3);
  const hourly = await getAnalytics(client, {
    startTime: "2026-03-29T01:00:00+01:00", endTime: "2026-03-30T02:00:00+02:00", grain: "hour"
  });
  assert.equal(hourly.usage.length, 3);
  assert.deepEqual(hourly.summary, summary);
});

test("a missing hour hides partial attribution while preserving metered totals and other warehouses", async t => {
  const client = metering(t, [
    ["2026-03-29T00:00Z", "A", 2.5, 2, 0.5, 1],
    ["2026-03-29T01:00Z", "A", 3, 3, null, null],
    ["2026-03-29T01:00Z", "B", 1, 1, 0, 0]
  ]);
  for (const grain of ["day", "hour"]) {
    const { usage, summary } = await getAnalytics(client, { ...day, grain });
    const partial = usage.find(row => row.hoursWithoutQueryAttribution);
    assert.equal(partial.estimatedIdleComputeCredits, null);
    assert.equal(partial.queryAttributedComputeCredits, null);
    assert.equal(usage.find(row => row.warehouseName === "B").estimatedIdleComputeCredits, 1);
    assert.equal(summary.creditsUsed, 6.5);
    assert.equal(summary.computeCredits, 6);
    assert.equal(summary.meteredHours, 3);
    assert.equal(summary.hoursWithoutQueryAttribution, 1);
    assert.equal(summary.hoursWithoutCloudServices, 1);
    assert.equal(summary.estimatedIdleComputeCredits, null);
    assert.equal(summary.queryAttributedComputeCredits, null);
    assert.equal(summary.cloudServicesCredits, null);
  }
});

test("unavailable attribution stays distinct from zero idle and zero attributed compute", async t => {
  const client = metering(t, [
    ["2026-03-29T00:00Z", "Adaptive", 4, 4, 0, null],
    ["2026-03-29T00:00Z", "Busy", 2, 2, 0, 2],
    ["2026-03-29T00:00Z", "Idle", 1, 1, 0, 0]
  ]);
  const { usage, summary } = await getAnalytics(client, day);
  assert.deepEqual(usage.map(row => row.estimatedIdleComputeCredits), [null, 0, 1]);
  assert.equal(summary.cloudServicesCredits, 0);
  assert.equal(summary.hoursWithoutQueryAttribution, 1);
  assert.equal(summary.estimatedIdleComputeCredits, null);
});

test("credit ties use a stable warehouse order and bound names match literally", async t => {
  const client = metering(t, ["Z", "A's Warehouse", "B"].map(name => ["2026-03-29T00:00Z", name, 1, 1, 0, 0]));
  const result = await getAnalytics(client, { ...day, limit: 1 });
  assert.equal(result.resultsMayBeCapped, true);
  assert.equal(result.usage[0].warehouseName, "A's Warehouse");
  assert.equal(result.summary.creditsUsed, 1);
  const rows = await getWarehouseUsage(client, { ...day, warehouse: " a's warehouse " });
  assert.deepEqual(rows, result.usage);
});

test("an empty range has no idle estimate or query rate", async t => {
  const { summary, resultsMayBeCapped } = await getAnalytics(metering(t, []), day);
  assert.equal(summary.creditsUsed, 0);
  assert.equal(summary.meteredHours, 0);
  assert.equal(summary.estimatedIdleComputeCredits, null);
  assert.equal(summary.queryAttributedComputeCredits, null);
  assert.equal(summary.successRatePct, null);
  assert.equal(summary.peakWarehouseP95Ms, null);
  assert.equal(resultsMayBeCapped, false);
});

test("cloud delays leave complete query and idle estimates available", async t => {
  const client = metering(t, [
    ["2026-03-29T00:00Z", "A", 2, 2, null, 1.5],
    ["2026-03-29T01:00Z", "A", 1.25, 1, 0.25, 1]
  ]);
  const { summary, usage } = await getAnalytics(client, day);
  assert.equal(usage[0].cloudServicesCredits, 0.25);
  assert.equal(summary.cloudServicesCredits, null);
  assert.equal(summary.hoursWithoutCloudServices, 1);
  assert.equal(summary.queryAttributedComputeCredits, 2.5);
  assert.equal(summary.estimatedIdleComputeCredits, 0.5);
  assert.equal(summary.creditsUsed, 3.25);
});

test("missing required credits cannot disappear into a grouped sum", async t => {
  for (const [total, compute] of [[null, 2], [2, null]]) {
    const client = metering(t, [
      ["2026-03-29T00:00Z", "A", total, compute, 0, 1],
      ["2026-03-29T01:00Z", "A", 2, 2, 0, 2]
    ]);
    await assert.rejects(getAnalytics(client, day), { code: "INVALID_RESULT" });
  }
});

test("a partial-hour range selects complete records by their start time", async t => {
  const client = metering(t, [
    ["2026-03-29T00:00Z", "A", 2, 2, 0, 1],
    ["2026-03-29T01:00Z", "A", 3, 3, 0, 2],
    ["2026-03-29T02:00Z", "A", 4, 4, 0, 2]
  ]);
  const rows = await getWarehouseUsage(client, {
    startTime: "2026-03-29T00:30Z", endTime: "2026-03-29T02:00Z", grain: "hour"
  });
  assert.deepEqual(rows.map(row => [row.periodStart, row.creditsUsed]), [["2026-03-29T01:00:00.000Z", 3]]);
});
