#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvironment } from "./environment.js";
import { getQueryPerformance, getWarehouseUsage } from "./analytics.js";
import { SnowflakeAnalyticsError } from "./errors.js";
import { buildQueryPerformanceQuery, buildWarehouseUsageQuery } from "./sql.js";
import type { AnalyticsGrain, QueryPerformanceRequest, WarehouseUsageRequest } from "./types.js";

type Command = "warehouse-usage" | "query-performance";
type OutputFormat = "table" | "json" | "csv";

interface CliOptions {
  command: Command;
  startTime?: string;
  endTime?: string;
  warehouse?: string;
  user?: string;
  queryTag?: string;
  grain: AnalyticsGrain;
  limit: number;
  output: OutputFormat;
  csvFile?: string;
  compile: boolean;
  help: boolean;
  version: boolean;
}

const HELP = `Snowflake Analytics

Usage: snowflake-analytics <command> [options]

Commands:
  warehouse-usage       Summarize warehouse credits by period
  query-performance     Summarize query health and performance by warehouse

Options:
  --start-time <time>   Inclusive ISO date or timezone-qualified timestamp
  --end-time <time>     Exclusive ISO date or timezone-qualified timestamp
  --warehouse <name>    Filter to a warehouse
  --user <name>         Filter query-performance rows to a user
  --query-tag <tag>     Filter query-performance rows to a query tag
  --grain <hour|day>    Report period (default: day)
  --limit <count>       Maximum result rows from 1 to 10000 (default: 1000)
  --output <format>     table, json, or csv (default: table)
  --csv <filename>      Write CSV output to a file
  --compile             Print SQL and bind values without connecting
  -h, --help            Display this help
  -V, --version         Display the package version

Example:
  snowflake-analytics warehouse-usage --start-time 2026-01-01 --end-time 2026-01-02 --compile`;

function parseArguments(argv: string[]): CliOptions {
  const help = argv.length === 0 || argv[0] === "--help" || argv[0] === "-h";
  const version = argv[0] === "--version" || argv[0] === "-V";
  const command = help || version ? "warehouse-usage" : argv[0];
  if (command !== "warehouse-usage" && command !== "query-performance") {
    throw new SnowflakeAnalyticsError(`Unknown command ${JSON.stringify(command)}; run snowflake-analytics --help`, "CLI_USAGE");
  }
  const result: CliOptions = {
    command,
    grain: "day",
    limit: 1_000,
    output: "table",
    compile: false,
    help,
    version
  };
  const optionNames: Record<string, keyof CliOptions> = {
    "--start-time": "startTime",
    "--end-time": "endTime",
    "--warehouse": "warehouse",
    "--user": "user",
    "--query-tag": "queryTag",
    "--grain": "grain",
    "--limit": "limit",
    "--output": "output"
  };
  for (let index = 1; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument) continue;
    if (argument === "--help" || argument === "-h") {
      result.help = true;
      continue;
    }
    if (argument === "--version" || argument === "-V") {
      result.version = true;
      continue;
    }
    if (argument === "--compile") {
      result.compile = true;
      continue;
    }
    const equalsIndex = argument.indexOf("=");
    const option = equalsIndex > 0 ? argument.slice(0, equalsIndex) : argument;
    const inlineValue = equalsIndex > 0 ? argument.slice(equalsIndex + 1) : undefined;
    if (option === "--csv") {
      const value = inlineValue ?? argv[++index];
      if (!value || value.startsWith("-")) throw new SnowflakeAnalyticsError("--csv requires an output filename", "CLI_USAGE");
      result.csvFile = value;
      result.output = "csv";
      continue;
    }
    const key = optionNames[option];
    if (!key) throw new SnowflakeAnalyticsError(`Unknown option ${option}`, "CLI_USAGE");
    const value = inlineValue ?? argv[++index];
    if (!value || value.startsWith("--")) throw new SnowflakeAnalyticsError(`${option} requires a value`, "CLI_USAGE");
    if (key === "grain") {
      if (value !== "day" && value !== "hour") throw new SnowflakeAnalyticsError("--grain must be day or hour", "CLI_USAGE");
      result.grain = value;
    } else if (key === "limit") {
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 10_000) throw new SnowflakeAnalyticsError("--limit must be an integer from 1 to 10000", "CLI_USAGE");
      result.limit = parsed;
    } else if (key === "output") {
      if (value !== "table" && value !== "json" && value !== "csv") throw new SnowflakeAnalyticsError("--output must be table, json, or csv", "CLI_USAGE");
      result.output = value;
    } else {
      (result as unknown as Record<string, unknown>)[key] = value;
    }
  }
  if ((result.user !== undefined || result.queryTag !== undefined) && result.command !== "query-performance") {
    throw new SnowflakeAnalyticsError("--user and --query-tag are available for query-performance", "CLI_USAGE");
  }
  if (result.csvFile !== undefined && result.output !== "csv") throw new SnowflakeAnalyticsError("--csv requires --output csv", "CLI_USAGE");
  if (result.compile && (result.csvFile !== undefined || result.output !== "table")) {
    throw new SnowflakeAnalyticsError("--compile prints SQL and cannot be combined with result output options", "CLI_USAGE");
  }
  return result;
}

function timeRange(options: CliOptions): { startTime: string; endTime: string } {
  const now = new Date();
  const endTime = options.endTime ?? now.toISOString();
  const endEpoch = Date.parse(endTime);
  const startTime = options.startTime ?? new Date((Number.isFinite(endEpoch) ? endEpoch : now.getTime()) - 7 * 24 * 60 * 60 * 1000).toISOString();
  return { startTime, endTime };
}

function request(options: CliOptions): WarehouseUsageRequest | QueryPerformanceRequest {
  return {
    ...timeRange(options),
    ...(options.warehouse === undefined ? {} : { warehouse: options.warehouse }),
    ...(options.user === undefined ? {} : { user: options.user }),
    ...(options.queryTag === undefined ? {} : { queryTag: options.queryTag }),
    grain: options.grain,
    limit: options.limit
  };
}

function csvValue(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function printRows(rows: Array<Record<string, unknown>>, output: OutputFormat, fileName?: string): Promise<void> {
  const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
  const csv = [columns.map(csvValue).join(","), ...rows.map((row) => columns.map((column) => csvValue(row[column])).join(","))].join("\n");
  if (fileName) {
    await writeFile(path.resolve(fileName), `${csv}\n`, "utf8");
    console.log(`Wrote ${rows.length} rows to ${fileName}`);
  } else if (output === "json") {
    console.log(JSON.stringify(rows, null, 2));
  } else if (output === "csv") {
    console.log(csv);
  } else if (rows.length === 0) {
    console.log("(no rows)");
  } else {
    console.table(rows);
  }
}

async function main(): Promise<void> {
  loadEnvironment();
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  if (options.version) {
    const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
    console.log("Snowflake Analytics " + (packageJson.version ?? "unknown"));
    return;
  }
  const report = request(options);
  const plan = options.command === "warehouse-usage"
    ? buildWarehouseUsageQuery(report as WarehouseUsageRequest)
    : buildQueryPerformanceQuery(report as QueryPerformanceRequest);
  if (options.compile) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  const { default: snowflake } = await import("snowflake-sdk");
  const { SnowflakeAnalyticsClient, snowflakeConnectionFromEnv } = await import("./client.js");
  snowflake.configure({ logLevel: "OFF" });
  const client = new SnowflakeAnalyticsClient(snowflakeConnectionFromEnv());
  try {
    const rows = options.command === "warehouse-usage"
      ? await getWarehouseUsage(client, report as WarehouseUsageRequest)
      : await getQueryPerformance(client, report as QueryPerformanceRequest);
    if (rows.length >= options.limit) {
      console.error(`Report reached the ${options.limit}-row limit. Narrow the range to check for more groups.`);
    }
    await printRows(rows as unknown as Array<Record<string, unknown>>, options.output, options.csvFile);
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  if (error instanceof SnowflakeAnalyticsError) {
    console.error(`Error [${error.code}]: ${error.message}`);
    process.exitCode = error.code === "CLI_USAGE" ? 2 : 1;
  } else {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Snowflake analytics failed: ${message}`);
    process.exitCode = 1;
  }
});
