export type { AnalyticsGrain, AnalyticsResponse, WarehouseUsageRow, QueryPerformanceRow } from "../../src/types";

export interface CreditPoint {
  periodStart: string;
  periodEnd?: string;
  computeCredits: number;
  cloudServicesCredits: number;
  hoursWithoutCloudServices: number;
  creditsUsed: number;
}

export interface PerformancePoint {
  periodStart: string;
  periodEnd?: string;
  p95ExecutionTimeMs: number | null;
}
