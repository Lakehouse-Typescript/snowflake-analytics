import { SnowflakeAnalyticsError } from "./errors.js";
import { buildQueryPerformanceQuery, buildWarehouseUsageQuery, normalizeTimeRange } from "./sql.js";
import type { SnowflakeAnalyticsClient } from "./client.js";
import type {
  AnalyticsResponse,
  QueryPerformanceRequest,
  QueryPerformanceRow,
  TimeRange,
  WarehouseUsageRequest,
  WarehouseUsageRow
} from "./types.js";

function numberValue(value: unknown, field: string): number {
  if (value === null || value === undefined) return 0;
  const result = Number(value);
  if (!Number.isFinite(result)) throw new SnowflakeAnalyticsError(`Snowflake returned an invalid numeric value for ${field}`, "INVALID_RESULT");
  return result;
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return numberValue(value, field);
}

function dateValue(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const epoch = Date.parse(value);
    if (Number.isFinite(epoch)) return new Date(epoch).toISOString();
  }
  throw new SnowflakeAnalyticsError(`Snowflake returned an invalid timestamp for ${field}`, "INVALID_RESULT");
}

function warehouseUsageRow(row: Record<string, unknown>): WarehouseUsageRow {
  return {
    periodStart: dateValue(row.period_start, "period_start"),
    warehouseName: String(row.warehouse_name ?? "(unknown warehouse)"),
    creditsUsed: numberValue(row.credits_used, "credits_used"),
    computeCredits: numberValue(row.compute_credits, "compute_credits"),
    cloudServicesCredits: numberValue(row.cloud_services_credits, "cloud_services_credits"),
    queryAttributedComputeCredits: nullableNumber(row.query_attributed_compute_credits, "query_attributed_compute_credits"),
    estimatedIdleComputeCredits: nullableNumber(row.estimated_idle_compute_credits, "estimated_idle_compute_credits"),
    hoursWithoutQueryAttribution: numberValue(row.hours_without_query_attribution, "hours_without_query_attribution")
  };
}

function queryPerformanceRow(row: Record<string, unknown>): QueryPerformanceRow {
  return {
    periodStart: dateValue(row.period_start, "period_start"),
    warehouseName: String(row.warehouse_name ?? "(no warehouse)"),
    queryCount: numberValue(row.query_count, "query_count"),
    successfulQueries: numberValue(row.successful_queries, "successful_queries"),
    nonSuccessfulQueries: numberValue(row.non_successful_queries, "non_successful_queries"),
    successRatePct: numberValue(row.success_rate_pct, "success_rate_pct"),
    averageExecutionTimeMs: nullableNumber(row.average_execution_time_ms, "average_execution_time_ms"),
    p50ExecutionTimeMs: nullableNumber(row.p50_execution_time_ms, "p50_execution_time_ms"),
    p95ExecutionTimeMs: nullableNumber(row.p95_execution_time_ms, "p95_execution_time_ms"),
    averageCacheReadPct: nullableNumber(row.average_cache_read_pct, "average_cache_read_pct"),
    queuedTimeMs: numberValue(row.queued_time_ms, "queued_time_ms"),
    bytesScanned: numberValue(row.bytes_scanned, "bytes_scanned"),
    bytesSpilledLocal: numberValue(row.bytes_spilled_local, "bytes_spilled_local"),
    bytesSpilledRemote: numberValue(row.bytes_spilled_remote, "bytes_spilled_remote")
  };
}

function optionalFilters<T extends { warehouse?: string }>(request: T): { warehouse?: string } {
  return request.warehouse === undefined ? {} : { warehouse: request.warehouse };
}

export async function getWarehouseUsage(
  client: SnowflakeAnalyticsClient,
  request: WarehouseUsageRequest
): Promise<WarehouseUsageRow[]> {
  const query = buildWarehouseUsageQuery(request);
  const result = await client.query(query.sqlText, { binds: query.binds, ...(request.signal && { signal: request.signal }) });
  return result.rows.map(warehouseUsageRow);
}

export async function getQueryPerformance(
  client: SnowflakeAnalyticsClient,
  request: QueryPerformanceRequest
): Promise<QueryPerformanceRow[]> {
  const query = buildQueryPerformanceQuery(request);
  const result = await client.query(query.sqlText, { binds: query.binds, ...(request.signal && { signal: request.signal }) });
  return result.rows.map(queryPerformanceRow);
}

export async function getAnalytics(
  client: SnowflakeAnalyticsClient,
  request: QueryPerformanceRequest
): Promise<AnalyticsResponse> {
  const range = normalizeTimeRange(request);
  const usageRequest: WarehouseUsageRequest = {
    ...range,
    ...optionalFilters(request),
    ...(request.signal && { signal: request.signal }),
    ...(request.grain === undefined ? {} : { grain: request.grain }),
    ...(request.limit === undefined ? {} : { limit: request.limit })
  };
  const [usage, performance] = await Promise.all([
    getWarehouseUsage(client, usageRequest),
    getQueryPerformance(client, { ...request, ...range })
  ]);
  const queryCount = performance.reduce((total, row) => total + row.queryCount, 0);
  const successfulQueries = performance.reduce((total, row) => total + row.successfulQueries, 0);
  const p95Values = performance.flatMap((row) => row.p95ExecutionTimeMs === null ? [] : [row.p95ExecutionTimeMs]);
  return {
    ...range,
    usage,
    performance,
    resultsMayBeCapped: usage.length >= (request.limit ?? 1_000) || performance.length >= (request.limit ?? 1_000),
    summary: {
      creditsUsed: usage.reduce((total, row) => total + row.creditsUsed, 0),
      queryCount,
      successRatePct: queryCount === 0 ? null : successfulQueries * 100 / queryCount,
      peakWarehouseP95Ms: p95Values.length === 0 ? null : Math.max(...p95Values),
      warehouseCount: new Set(usage.map((row) => row.warehouseName)).size
    }
  };
}

export function defaultTimeRange(now = new Date(), days = 7): TimeRange {
  if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
    throw new SnowflakeAnalyticsError("days must be an integer between 1 and 365", "INVALID_TIME_RANGE");
  }
  return {
    startTime: new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString(),
    endTime: now.toISOString()
  };
}
