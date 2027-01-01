# Snowflake Analytics — Reports and access guide

[Project overview](README.md) · [Quick start](README.md#quick-start) · [CLI](README.md#command-line) · [Features](FEATURES.md)

## Run the built dashboard

After [configuring the dashboard](README.md#local-dashboard), build the app and start its combined server.

```sh
npm run build
npm start
```

Then open http://127.0.0.1:3010.

Snowflake credentials stay exclusively on the local dashboard server.

## Snowflake access

The reports query SNOWFLAKE.ACCOUNT_USAGE.WAREHOUSE_METERING_HISTORY and SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY. Grant the read-only Snowflake database roles to a role used by the application:

```sql
USE ROLE ACCOUNTADMIN;
GRANT DATABASE ROLE SNOWFLAKE.USAGE_VIEWER TO ROLE ANALYTICS_APP;
GRANT DATABASE ROLE SNOWFLAKE.GOVERNANCE_VIEWER TO ROLE ANALYTICS_APP;
GRANT USAGE ON WAREHOUSE ANALYTICS_WH TO ROLE ANALYTICS_APP;
```

Set SNOWFLAKE_ROLE=ANALYTICS_APP and SNOWFLAKE_WAREHOUSE=ANALYTICS_WH in .env. Assign ANALYTICS_APP to the Snowflake user used by this tool.

Account Usage provides historical data for up to 365 days. Query history can take up to 45 minutes to appear. Warehouse metering can take up to 3 hours, and cloud services and query-attributed credits can take up to 6 hours. Credit usage is sourced from CREDITS_USED; Snowflake describes it as metering usage that can differ from billed credits after cloud services adjustments. For billing reconciliation, use Snowflake's METERING_DAILY_HISTORY view.

See the Snowflake documentation for [Account Usage views and role grants](https://docs.snowflake.com/en/sql-reference/account-usage), [query history](https://docs.snowflake.com/en/sql-reference/account-usage/query_history), and [warehouse metering history](https://docs.snowflake.com/en/sql-reference/account-usage/warehouse_metering_history).

## Read the credit breakdown

The dashboard includes both selected UTC calendar dates. The library and CLI use an inclusive start and exclusive end. A metering row belongs to the range when its hour starts within that range. Use whole UTC hours to align the report with Snowflake metering. User and query tag filters apply to query performance. Warehouse filters apply to both reports.

For example, a warehouse uses 2 compute credits and 0.25 cloud services credits in an hour. Queries use 1.5 of those compute credits. The report shows 2.25 metered credits and estimates 0.5 idle compute credits. It calculates idle compute for each hour as `max(compute − query compute, 0)`, then sums the hourly estimates.

| Field | How to read it |
| --- | --- |
| `meteredHours` | Count of hourly records across warehouses. Two warehouses metered in one hour count as two. |
| `hoursWithoutQueryAttribution` | Count of records with a null attributed value. Query and idle compute totals remain `null` until every record has an attributed value. A measured zero counts as complete. |
| `hoursWithoutCloudServices` | Count of records whose cloud services data is pending or absent. Usage rows and bars sum available credits. The summary shows `null` until all cloud services values are available. |
| `creditsUsed` | Metered credits from Snowflake before billing adjustments. |

A dash marks estimates that need more data. Each warehouse with complete attribution shows its own estimate independently. Attribution coverage can vary for adaptive warehouses. See [Snowflake warehouse metering](https://docs.snowflake.com/en/sql-reference/account-usage/warehouse_metering_history) and [daily billed credits](https://docs.snowflake.com/en/sql-reference/account-usage/metering_daily_history).

## Authentication

The environment variables are documented in .env.example.

Password authentication uses SNOWFLAKE_PASSWORD. Browser SSO uses SNOWFLAKE_AUTHENTICATOR=EXTERNALBROWSER. OAuth uses SNOWFLAKE_AUTHENTICATOR=OAUTH and SNOWFLAKE_TOKEN. Key-pair authentication uses SNOWFLAKE_PRIVATE_KEY_PATH and optionally SNOWFLAKE_PRIVATE_KEY_PASSPHRASE; the driver selects Snowflake JWT authentication automatically.

The account and username are required for every authentication method. SNOWFLAKE_AUTHENTICATOR can also be set for driver-supported authentication flows.

## CLI

Run these commands in the directory where you installed the package. The CLI and dashboard use Node.js to read `.env` from the working directory. Values set in the shell take precedence.

```sh
npx snowflake-analytics --help
```

Summarize daily warehouse usage:

```sh
npx snowflake-analytics warehouse-usage --start-time 2026-01-01 --end-time 2026-02-01 --grain day --output json
```

Inspect query performance for one warehouse and user:

```sh
npx snowflake-analytics query-performance --start-time 2026-01-01 --end-time 2026-02-01 --warehouse ANALYTICS_WH --user REPORTING_USER --output csv
```

Save CSV results to a file:

```sh
npx snowflake-analytics warehouse-usage --start-time 2026-01-01 --end-time 2026-02-01 --csv warehouse-usage.csv
```

Print a parameterized SQL plan without opening a Snowflake connection:

```sh
npx snowflake-analytics query-performance --start-time 2026-01-01 --end-time 2026-02-01 --compile
```

Each end time is exclusive. The reporting range can span at most 365 days. SQL values use Snowflake bind parameters.

## TypeScript library

Import the typed client and reports in Node.js.

```ts
import {
  SnowflakeAnalyticsClient,
  getAnalytics,
} from "snowflake-analytics";

const { SNOWFLAKE_ACCOUNT: account, SNOWFLAKE_USERNAME: username } = process.env;
if (!account || !username) throw new Error("Set SNOWFLAKE_ACCOUNT and SNOWFLAKE_USERNAME");

const client = new SnowflakeAnalyticsClient({
  account,
  username,
  ...(process.env.SNOWFLAKE_PASSWORD ? { password: process.env.SNOWFLAKE_PASSWORD } : {}),
  ...(process.env.SNOWFLAKE_WAREHOUSE ? { warehouse: process.env.SNOWFLAKE_WAREHOUSE } : {}),
  ...(process.env.SNOWFLAKE_ROLE ? { role: process.env.SNOWFLAKE_ROLE } : {}),
});

try {
  const report = await getAnalytics(client, {
    startTime: "2026-01-01",
    endTime: "2026-02-01",
    grain: "day",
    warehouse: "ANALYTICS_WH",
  });
  console.log(report.summary);
} finally {
  await client.close();
}
```

getWarehouseUsage, getQueryPerformance, defaultTimeRange, and SQL plan builders are also available from the package root.

## Check whether a report reached its limit

A `limit` of 250 requests up to 250 grouped rows per query. For a combined
report, `resultsMayBeCapped` is true when either result reaches that limit.
Exactly 250 rows can also be a complete result. Narrow the time range or
raise the limit up to 10,000 to check for additional groups. Summaries cover
the returned rows. The CLI sends a limit notice to standard error so JSON and
CSV stay ready for processing.

## Cancel a query

Pass `client.query("SELECT ? AS n", { binds: [1], signal: AbortSignal.timeout(5000) })`. Report requests also accept `signal`. The deadline includes queue time and connection setup. Aborting rejects with the signal reason immediately and skips a queued statement. For an active query the client asks the driver to cancel. Later queries and `close()` wait for the driver's completion callback before reusing or releasing the session. Check server history when the outcome of a write matters.

## Resource cleanup

Use `await using` with `SnowflakeAnalyticsClient` to call `close()` on scope exit.

Keep the client in scope through the last report. Cleanup waits for queued operations
before closing the connection.

## Check error types

Import `isSnowflakeAnalyticsError` from `snowflake-analytics` or
`snowflake-analytics/errors`. `isSnowflakeAnalyticsError(error, '002003')`
narrows `error.code` to `'002003'`. Pass `error` alone to match the class. Pass several values to match any one of them.

## Development

```sh
npm test
npm run lint
npm run build
npm run dev
```

`npm test` compiles the library and runs offline. Fixed hourly records exercise the generated metering SQL in Node’s in-memory SQLite engine with adapters for timestamps, date truncation and `GREATEST`. Driver fixtures cover session setup, report filters, query metrics and cancellation. A live Snowflake account provides the final check for dialect and account-specific behavior.

The Vite dashboard is available on port 5173 in development. The local API listens on port 3010. Set PORT to choose a different API port.

### Cancel a queued statement

The cancellation fixture shares one session between several statements. It
checks that queued work can be skipped, an active statement can be cancelled
and the session can run another query.

```sh
npm run build
node --test test/cancellation.test.mjs
```
