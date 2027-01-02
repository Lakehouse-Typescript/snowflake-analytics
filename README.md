# Snowflake Analytics - Track warehouse credits and query performance

Track how long Snowflake queries wait in the queue and how long they run. Compare metered warehouse credits with the credits attributed to queries and the estimated credits spent idle. Use the local dashboard, CLI or TypeScript API.

Node.js 22.15+ · [`snowflake-analytics` on npm](https://www.npmjs.com/package/snowflake-analytics) · [Quick start](#quick-start) · [Install from source](#install-from-source) · [CLI](#command-line) · [Features](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/FEATURES.md) · [Reports and access guide](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

## Quick start

Preview the January 2026 report and check both date parameters in `binds`. With `--compile`, the CLI builds the report query locally using just Node.js and npm.

```sh
npm install snowflake-analytics
npx snowflake-analytics query-performance --start-time 2026-01-01 --end-time 2026-02-01 --compile
```

The JSON output pairs the SQL in `sqlText` with two dates in `binds`. The report includes January 1–31 in UTC. February 1 is the first day of the next report.

## Local dashboard

To view live results, use a Snowflake role with access to warehouse metering and query history. Start from a source checkout.

```sh
git clone https://github.com/Lakehouse-Typescript/snowflake-analytics.git
cd snowflake-analytics
npm install
cp .env.example .env
```

Set your account, username and [authentication settings](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#authentication) in `.env`. Run `npm run dev` and open [the local dashboard](http://127.0.0.1:5173) to see daily results for the last 30 UTC calendar days.

Credentials stay on the local server. See the [access guide](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#snowflake-access) for the Snowflake views and roles.

## Command line

Run `npx snowflake-analytics --help` to see available options. Run `npx snowflake-analytics --version` to check the installed version.

Try `npx snowflake-analytics warehouse-usage --start-time 2026-01-01 --end-time 2026-01-02 --compile`. The end date is exclusive, so the SQL covers one day. Compare its grouping with the query performance report.

[Credit breakdown](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#read-the-credit-breakdown) · [CLI](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#cli) · [TypeScript library](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#typescript-library) · [Report limits](https://github.com/Lakehouse-Typescript/snowflake-analytics/blob/main/GUIDE.md#check-whether-a-report-reached-its-limit)

## Install from source

### Run the local CLI

After `npm install` and `npm run build` in the repository root, use these commands to see the options and version for `snowflake-analytics`.

```sh
npm run --silent cli -- --help
npm run --silent cli -- --version
```

### Test the npm archive

Pack the checkout and install the archive in a temporary project. The final command prints the version of `snowflake-analytics` from that project.

```sh
npm install
app=$(mktemp -d)
npm pack --silent --pack-destination "$app"
npm --prefix "$app" install "$app"/*.tgz
"$app/node_modules/.bin/snowflake-analytics" --version
```
