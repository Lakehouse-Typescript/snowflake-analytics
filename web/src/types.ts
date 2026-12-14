export type AnalyticsGrain = "hour" | "day";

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

export interface AnalyticsResponse {
  startTime: string;
  endTime: string;
  usage: WarehouseUsageRow[];
  performance: QueryPerformanceRow[];
  resultsMayBeCapped: boolean;
  summary: {
    creditsUsed: number;
    queryCount: number;
    successRatePct: number | null;
    peakWarehouseP95Ms: number | null;
    warehouseCount: number;
  };
}

export interface CreditPoint {
  periodStart: string;
  periodEnd?: string;
  computeCredits: number;
  cloudServicesCredits: number;
  creditsUsed: number;
}

export interface PerformancePoint {
  periodStart: string;
  periodEnd?: string;
  p95ExecutionTimeMs: number | null;
}
