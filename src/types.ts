export type AnalyticsGrain = "hour" | "day";

export interface TimeRange {
  startTime: string;
  endTime: string;
}

export interface WarehouseUsageRequest extends TimeRange {
  signal?: AbortSignal;
  warehouse?: string;
  grain?: AnalyticsGrain;
  /** Maximum report rows, an integer from 1 through 10,000. Defaults to 1,000. */
  limit?: number;
}

export interface QueryPerformanceRequest extends TimeRange {
  signal?: AbortSignal;
  warehouse?: string;
  user?: string;
  queryTag?: string;
  grain?: AnalyticsGrain;
  /** Maximum report rows, an integer from 1 through 10,000. Defaults to 1,000. */
  limit?: number;
}

export interface WarehouseUsageRow {
  periodStart: string;
  warehouseName: string;
  creditsUsed: number;
  computeCredits: number;
  cloudServicesCredits: number;
  queryAttributedComputeCredits: number | null;
  estimatedIdleComputeCredits: number | null;
  hoursWithoutQueryAttribution: number;
}

export interface QueryPerformanceRow {
  periodStart: string;
  warehouseName: string;
  queryCount: number;
  successfulQueries: number;
  nonSuccessfulQueries: number;
  successRatePct: number;
  averageExecutionTimeMs: number | null;
  p50ExecutionTimeMs: number | null;
  p95ExecutionTimeMs: number | null;
  averageCacheReadPct: number | null;
  queuedTimeMs: number;
  bytesScanned: number;
  bytesSpilledLocal: number;
  bytesSpilledRemote: number;
}

export interface AnalyticsSummary {
  creditsUsed: number;
  queryCount: number;
  successRatePct: number | null;
  peakWarehouseP95Ms: number | null;
  warehouseCount: number;
}

export interface AnalyticsResponse extends TimeRange {
  usage: WarehouseUsageRow[];
  performance: QueryPerformanceRow[];
  resultsMayBeCapped: boolean;
  summary: AnalyticsSummary;
}
