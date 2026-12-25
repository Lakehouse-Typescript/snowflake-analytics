import assert from "node:assert/strict";
import { test } from "node:test";
import snowflake from "snowflake-sdk";
import {
  SnowflakeAnalyticsClient, buildQueryPerformanceQuery, buildWarehouseUsageQuery,
  defaultTimeRange, getAnalytics, getWarehouseUsage, normalizeTimeRange
} from "../dist/index.js";

const range = { startTime: "2024-02-29", endTime: "2024-03-01" };
const metering = {
  period_start: new Date("2024-02-29T00:00:00Z"), warehouse_name: "DATA", credits_used: "12.25",
  compute_credits: "12", cloud_services_credits: "0.25", query_attributed_compute_credits: "10",
  estimated_idle_compute_credits: "2", metered_hours: "12", hours_without_query_attribution: "0",
  hours_without_cloud_services: "0"
};

test("combined reports use UTC, scope filters separately and weight success by query count", async t => {
  const statements = [];
  const period = "2024-02-29T01:00:00+01:00";
  const performance = [
    { PERIOD_START: period, WAREHOUSE_NAME: "DATA", QUERY_COUNT: "9", SUCCESSFUL_QUERIES: "9",
      NON_SUCCESSFUL_QUERIES: 0, SUCCESS_RATE_PCT: 100, P95_EXECUTION_TIME_MS: "42.5" },
    { PERIOD_START: "2024-02-29T02:00:00+01:00", WAREHOUSE_NAME: "DATA", QUERY_COUNT: 1,
      SUCCESSFUL_QUERIES: 0, NON_SUCCESSFUL_QUERIES: 1, SUCCESS_RATE_PCT: 0, P95_EXECUTION_TIME_MS: null }
  ];
  t.mock.method(snowflake, "createConnection", () => ({
    connect(done) { done(); },
    destroy(done) { done(); },
    execute({ sqlText, binds, complete }) {
      statements.push({ sqlText, binds });
      const rows = sqlText.startsWith("ALTER") ? [] :
        sqlText.includes("WAREHOUSE_METERING_HISTORY") ? [metering] : performance;
      const statement = { getQueryId: () => "fixture" };
      complete(null, statement, rows);
      return statement;
    }
  }));
  const client = new SnowflakeAnalyticsClient({ account: "fixture", username: "fixture" });
  t.after(() => client.close());
  const request = { ...range, grain: "hour", warehouse: "DATA", user: " analyst ", queryTag: "Load's X", limit: 2 };
  const report = await getAnalytics(client, request);
  const dates = [report.startTime, report.endTime];
  assert.equal(statements.length, 3);
  assert.equal(statements[0].sqlText, "ALTER SESSION SET TIMEZONE = UTC");
  assert.deepEqual(statements[1].binds, [...dates, "DATA"]);
  assert.deepEqual(statements[2].binds, [...dates, "DATA", "analyst", "Load's X"]);
  assert.doesNotMatch(statements[1].sqlText, /query_tag|user_name/i);
  assert.match(statements[2].sqlText, /query_tag = \?/);
  assert.ok(!statements[2].sqlText.includes(request.queryTag));
  assert.equal(report.performance[0].periodStart, report.startTime);
  assert.equal(report.summary.creditsUsed, 12.25);
  assert.equal(report.summary.queryCount, 10);
  assert.equal(report.summary.successRatePct, 90);
  assert.equal(report.summary.peakWarehouseP95Ms, 42.5);
  assert.equal(report.resultsMayBeCapped, true);
});

test("validates time windows on the UTC timeline, including leap days and repeated local hours", () => {
  assert.deepEqual(normalizeTimeRange({
    startTime: "2026-10-25T02:00:00+02:00", endTime: "2026-10-25T02:00:00+01:00"
  }), { startTime: "2026-10-25T00:00:00.000Z", endTime: "2026-10-25T01:00:00.000Z" });
  const year = defaultTimeRange(new Date("2025-02-28T00:00:00Z"), 365);
  assert.deepEqual(normalizeTimeRange(year), year);
  for (const startTime of ["2023-02-29", "2024-02-30", "2024-02-29T01:00", "2024-03-01", "2024-03-02", "2023-03-01"]) {
    assert.throws(() => normalizeTimeRange({ ...range, startTime }), { code: "INVALID_TIME_RANGE" });
  }
});

test("both report plans validate the grain and limits before issuing SQL", () => {
  for (const build of [buildWarehouseUsageQuery, buildQueryPerformanceQuery]) {
    for (const limit of [0, 1.5, 10001, Infinity]) {
      assert.throws(() => build({ ...range, limit }), { code: "INVALID_LIMIT" });
    }
    assert.throws(() => build({ ...range, grain: "week" }), { code: "INVALID_GRAIN" });
    assert.match(build(range).sqlText, /LIMIT 1000$/);
    assert.match(build({ ...range, limit: 10000 }).sqlText, /LIMIT 10000$/);
  }
});

test("malformed metering values report INVALID_RESULT instead of producing plausible totals", async () => {
  for (const patch of [
    { period_start: new Date(NaN) }, { credits_used: "" }, { compute_credits: null },
    { credits_used: false }, { cloud_services_credits: "Infinity" }, { estimated_idle_compute_credits: null },
    { metered_hours: 0 }, { hours_without_query_attribution: -1 }, { hours_without_cloud_services: 13 },
    { metered_hours: 0.5 }
  ]) {
    const client = { async query() { return { rows: [{ ...metering, ...patch }] }; } };
    await assert.rejects(getWarehouseUsage(client, range), { code: "INVALID_RESULT" });
  }
});
