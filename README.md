# Snowflake Analytics — Warehouse credits and query performance

Track Snowflake credit usage, query latency and queue time from a TypeScript application, the CLI or a local dashboard. Compare metered warehouse credits with query compute and estimated idle compute.

Node.js 22.15+ · [`snowflake-analytics` on npm](https://www.npmjs.com/package/snowflake-analytics) · [Quick start](#quick-start) · [Features](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/FEATURES.md) · [Reports and access guide](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

## Quick start

Preview a query locally with `--compile`. The command prints SQL and parameters before connecting to Snowflake.

```sh
npm install snowflake-analytics
npx snowflake-analytics query-performance --start-time 2026-01-01 --end-time 2026-02-01 --compile
```

Look for `sqlText` and `binds` in the JSON. The report covers January in UTC, starting on January 1 and stopping just before February 1. Use February 1 as the next start date to count each query once.

## Local dashboard

Use a checkout and a Snowflake role with access to warehouse metering and query history.

```sh
git clone https://github.com/Lakehouse-Typescript/snowflake-analytics.git
cd snowflake-analytics
npm install
cp .env.example .env
```

Set your account, username and [authentication settings](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#authentication) in `.env`. Run `npm run dev` and open [the local dashboard](http://127.0.0.1:5173). The first view groups the last 30 UTC calendar days by day.

Credentials stay on the local server. See the [access guide](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#snowflake-access) for the Snowflake views and roles.

[Credit breakdown](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#read-the-credit-breakdown) · [CLI](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#cli) · [TypeScript library](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#typescript-library) · [Report limits](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#check-whether-a-report-reached-its-limit)
