import { SnowflakeAnalyticsError } from "./errors.js";
import type { QueryPerformanceRequest, WarehouseUsageRequest } from "./types.js";

export interface SqlQuery {
  sqlText: string;
  binds: Array<string | number>;
}

export interface NormalizedTimeRange {
  startTime: string;
  endTime: string;
}

const MAX_RANGE_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_LIMIT = 10_000;
const ZONED_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;

function normalizeTime(value: string, field: string): { iso: string; epoch: number } {
  if (typeof value !== "string") throw new SnowflakeAnalyticsError(`${field} must be an ISO date or timezone-qualified timestamp`, "INVALID_TIME_RANGE");
  const candidate = value.trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(candidate);
  if (!dateOnly && !ZONED_TIMESTAMP.test(candidate)) {
    throw new SnowflakeAnalyticsError(`${field} must be an ISO date or timezone-qualified timestamp`, "INVALID_TIME_RANGE");
  }
  const epoch = Date.parse(candidate);
  if (!Number.isFinite(epoch)) throw new SnowflakeAnalyticsError(`${field} must be a valid ISO date or timestamp`, "INVALID_TIME_RANGE");
  const datePart = candidate.slice(0, 10);
  const calendarDate = new Date(`${datePart}T00:00:00.000Z`);
  if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== datePart) {
    throw new SnowflakeAnalyticsError(`${field} must contain a valid calendar date`, "INVALID_TIME_RANGE");
  }
  return { iso: new Date(epoch).toISOString(), epoch };
}

export function normalizeTimeRange(request: { startTime: string; endTime: string }): NormalizedTimeRange {
  const start = normalizeTime(request.startTime, "startTime");
  const end = normalizeTime(request.endTime, "endTime");
  if (start.epoch >= end.epoch) throw new SnowflakeAnalyticsError("startTime must be earlier than endTime", "INVALID_TIME_RANGE");
  if (end.epoch - start.epoch > MAX_RANGE_MS) {
    throw new SnowflakeAnalyticsError("Snowflake Account Usage reports support a maximum 365-day range", "INVALID_TIME_RANGE");
  }
  return { startTime: start.iso, endTime: end.iso };
}

function grain(value: WarehouseUsageRequest["grain"]): "hour" | "day" {
  const result = value ?? "day";
  if (result !== "hour" && result !== "day") throw new SnowflakeAnalyticsError("grain must be hour or day", "INVALID_GRAIN");
  return result;
}

function limit(value: number | undefined): number {
  const result = value ?? 1_000;
  if (!Number.isSafeInteger(result) || result < 1 || result > MAX_LIMIT) {
    throw new SnowflakeAnalyticsError(`limit must be an integer between 1 and ${MAX_LIMIT}`, "INVALID_LIMIT");
  }
  return result;
}

function equalsFilter(column: string, value: string | undefined, binds: Array<string | number>): string[] {
  const normalized = value?.trim();
  if (!normalized) return [];
  binds.push(normalized);
  return [`UPPER(${column}) = UPPER(?)`];
}

function exactFilter(column: string, value: string | undefined, binds: Array<string | number>): string[] {
  const normalized = value?.trim();
  if (!normalized) return [];
  binds.push(normalized);
  return [`${column} = ?`];
}

function basePredicates(request: { startTime: string; endTime: string }, binds: Array<string | number>): string[] {
  const range = normalizeTimeRange(request);
  binds.push(range.startTime, range.endTime);
  return ["start_time >= TO_TIMESTAMP_TZ(?)", "start_time < TO_TIMESTAMP_TZ(?)"];
}

export function buildWarehouseUsageQuery(request: WarehouseUsageRequest): SqlQuery {
  const binds: Array<string | number> = [];
  const predicates = basePredicates(request, binds);
  predicates.push(...equalsFilter("warehouse_name", request.warehouse, binds));
  const reportLimit = limit(request.limit);
  const reportGrain = grain(request.grain);
  return {
    sqlText: [
      "SELECT",
      `  DATE_TRUNC('${reportGrain}', start_time) AS period_start,`,
      "  warehouse_name,",
      "  CASE WHEN COUNT(credits_used) = COUNT(*) THEN SUM(credits_used) END AS credits_used,",
      "  CASE WHEN COUNT(credits_used_compute) = COUNT(*) THEN SUM(credits_used_compute) END AS compute_credits,",
      "  SUM(credits_used_cloud_services) AS cloud_services_credits,",
      "  COUNT(*) AS metered_hours,",
      "  COUNT(*) - COUNT(credits_used_cloud_services) AS hours_without_cloud_services,",
      "  COUNT(*) - COUNT(credits_attributed_compute_queries) AS hours_without_query_attribution,",
      "  CASE WHEN COUNT(credits_attributed_compute_queries) = COUNT(*)",
      "    THEN SUM(credits_attributed_compute_queries) END AS query_attributed_compute_credits,",
      "  CASE WHEN COUNT(credits_attributed_compute_queries) = COUNT(*)",
      "    THEN SUM(GREATEST(credits_used_compute - credits_attributed_compute_queries, 0)) END AS estimated_idle_compute_credits",
      "FROM SNOWFLAKE.ACCOUNT_USAGE.WAREHOUSE_METERING_HISTORY",
      `WHERE ${predicates.join("\n  AND ")}`,
      "GROUP BY 1, 2",
      "ORDER BY period_start DESC, credits_used DESC NULLS LAST, warehouse_name ASC NULLS LAST",
      `LIMIT ${reportLimit}`
    ].join("\n"),
    binds
  };
}

export function buildQueryPerformanceQuery(request: QueryPerformanceRequest): SqlQuery {
  const binds: Array<string | number> = [];
  const predicates = basePredicates(request, binds);
  predicates.push(...equalsFilter("warehouse_name", request.warehouse, binds));
  predicates.push(...equalsFilter("user_name", request.user, binds));
  predicates.push(...exactFilter("query_tag", request.queryTag, binds));
  const reportLimit = limit(request.limit);
  const reportGrain = grain(request.grain);
  return {
    sqlText: [
      "SELECT",
      `  DATE_TRUNC('${reportGrain}', start_time) AS period_start,`,
      "  COALESCE(warehouse_name, '(no warehouse)') AS warehouse_name,",
      "  COUNT(*) AS query_count,",
      "  COALESCE(COUNT_IF(UPPER(execution_status) = 'SUCCESS'), 0) AS successful_queries,",
      "  COALESCE(COUNT_IF(UPPER(execution_status) <> 'SUCCESS'), 0) AS non_successful_queries,",
      "  ROUND(COALESCE(COUNT_IF(UPPER(execution_status) = 'SUCCESS'), 0) * 100.0 / NULLIF(COUNT(*), 0), 2) AS success_rate_pct,",
      "  ROUND(AVG(execution_time), 2) AS average_execution_time_ms,",
      "  APPROX_PERCENTILE(execution_time, 0.50) AS p50_execution_time_ms,",
      "  APPROX_PERCENTILE(execution_time, 0.95) AS p95_execution_time_ms,",
      "  ROUND(AVG(percentage_scanned_from_cache) * 100, 2) AS average_cache_read_pct,",
      "  SUM(COALESCE(queued_provisioning_time, 0) + COALESCE(queued_repair_time, 0) + COALESCE(queued_overload_time, 0)) AS queued_time_ms,",
      "  SUM(bytes_scanned) AS bytes_scanned,",
      "  SUM(bytes_spilled_to_local_storage) AS bytes_spilled_local,",
      "  SUM(bytes_spilled_to_remote_storage) AS bytes_spilled_remote",
      "FROM SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY",
      `WHERE ${predicates.join("\n  AND ")}`,
      "GROUP BY 1, 2",
      "ORDER BY p95_execution_time_ms DESC NULLS LAST, query_count DESC, period_start DESC, warehouse_name ASC",
      `LIMIT ${reportLimit}`
    ].join("\n"),
    binds
  };
}
