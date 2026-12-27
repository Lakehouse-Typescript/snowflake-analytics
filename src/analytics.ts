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
  const numeric = typeof value === "number" || typeof value === "bigint" ||
    (typeof value === "string" && value.trim().length > 0);
  const result = numeric ? Number(value) : NaN;
  if (!Number.isFinite(result)) {
    throw new SnowflakeAnalyticsError(`Snowflake returned an invalid numeric value for ${field}`, "INVALID_RESULT");
  }
  return result;
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return numberValue(value, field);
}

function dateValue(value: unknown, field: string): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value === "string") {
    const epoch = Date.parse(value);
    if (Number.isFinite(epoch)) return new Date(epoch).toISOString();
  }
  throw new SnowflakeAnalyticsError(`Snowflake returned an invalid timestamp for ${field}`, "INVALID_RESULT");
}

function warehouseUsageRow(row: Record<string, unknown>): WarehouseUsageRow {
  const meteredHours = numberValue(row.metered_hours, "metered_hours");
  const hoursWithoutQueryAttribution = numberValue(row.hours_without_query_attribution, "hours_without_query_attribution");
  const hoursWithoutCloudServices = numberValue(row.hours_without_cloud_services, "hours_without_cloud_services");
  if (!Number.isSafeInteger(meteredHours) || meteredHours < 1 ||
      [hoursWithoutQueryAttribution, hoursWithoutCloudServices].some(
        hours => !Number.isSafeInteger(hours) || hours < 0 || hours > meteredHours
      )) {
    throw new SnowflakeAnalyticsError("Snowflake returned inconsistent metering hour counts", "INVALID_RESULT");
  }
  return {
    periodStart: dateValue(row.period_start, "period_start"),
    warehouseName: String(row.warehouse_name ?? "(unknown warehouse)"),
    creditsUsed: numberValue(row.credits_used, "credits_used"),
    computeCredits: numberValue(row.compute_credits, "compute_credits"),
    cloudServicesCredits: hoursWithoutCloudServices === meteredHours
      ? 0 : numberValue(row.cloud_services_credits, "cloud_services_credits"),
    queryAttributedComputeCredits: hoursWithoutQueryAttribution > 0
      ? null : numberValue(row.query_attributed_compute_credits, "query_attributed_compute_credits"),
    estimatedIdleComputeCredits: hoursWithoutQueryAttribution > 0
      ? null : numberValue(row.estimated_idle_compute_credits, "estimated_idle_compute_credits"),
    meteredHours,
    hoursWithoutCloudServices,
    hoursWithoutQueryAttribution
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
    queuedTimeMs: numberValue(row.queued_time_ms ?? 0, "queued_time_ms"),
    bytesScanned: numberValue(row.bytes_scanned ?? 0, "bytes_scanned"),
    bytesSpilledLocal: numberValue(row.bytes_spilled_local ?? 0, "bytes_spilled_local"),
    bytesSpilledRemote: numberValue(row.bytes_spilled_remote ?? 0, "bytes_spilled_remote")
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

function creditTotals(usage: WarehouseUsageRow[]) {
  let creditsUsed = 0;
  let computeCredits = 0;
  let cloudServicesCredits = 0;
  let attributed = 0;
  let idle = 0;
  let meteredHours = 0;
  let hoursWithoutQueryAttribution = 0;
  let hoursWithoutCloudServices = 0;
  for (const row of usage) {
    creditsUsed += row.creditsUsed;
    computeCredits += row.computeCredits;
    cloudServicesCredits += row.cloudServicesCredits;
    attributed += row.queryAttributedComputeCredits ?? 0;
    idle += row.estimatedIdleComputeCredits ?? 0;
    meteredHours += row.meteredHours;
    hoursWithoutQueryAttribution += row.hoursWithoutQueryAttribution;
    hoursWithoutCloudServices += row.hoursWithoutCloudServices;
  }
  const attributedInFull = meteredHours > 0 && hoursWithoutQueryAttribution === 0;
  return {
    creditsUsed,
    computeCredits,
    cloudServicesCredits: meteredHours > 0 && hoursWithoutCloudServices === 0 ? cloudServicesCredits : null,
    queryAttributedComputeCredits: attributedInFull ? attributed : null,
    estimatedIdleComputeCredits: attributedInFull ? idle : null,
    meteredHours,
    hoursWithoutQueryAttribution,
    hoursWithoutCloudServices
  };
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
  let queryCount = 0;
  let successfulQueries = 0;
  let peakWarehouseP95Ms: number | null = null;
  for (const row of performance) {
    queryCount += row.queryCount;
    successfulQueries += row.successfulQueries;
    const p95 = row.p95ExecutionTimeMs;
    if (p95 !== null && (peakWarehouseP95Ms === null || p95 > peakWarehouseP95Ms)) {
      peakWarehouseP95Ms = p95;
    }
  }
  return {
    ...range,
    usage,
    performance,
    resultsMayBeCapped: usage.length >= (request.limit ?? 1_000) || performance.length >= (request.limit ?? 1_000),
    summary: {
      ...creditTotals(usage),
      queryCount,
      successRatePct: queryCount === 0 ? null : successfulQueries * 100 / queryCount,
      peakWarehouseP95Ms,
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
