import type { AnalyticsResponse, CreditPoint, PerformancePoint } from "./types";

const MAX_CHART_POINTS = 180;

export function creditPoints(data: AnalyticsResponse | null): CreditPoint[] {
  if (!data) return [];
  const periods = new Map<string, CreditPoint>();
  for (const row of data.usage) {
    const point = periods.get(row.periodStart) ?? {
      periodStart: row.periodStart,
      computeCredits: 0,
      cloudServicesCredits: 0,
      hoursWithoutCloudServices: 0,
      creditsUsed: 0
    };
    point.computeCredits += row.computeCredits;
    point.cloudServicesCredits += row.cloudServicesCredits;
    point.hoursWithoutCloudServices += row.hoursWithoutCloudServices;
    point.creditsUsed += row.creditsUsed;
    periods.set(row.periodStart, point);
  }
  const ordered = Array.from(periods.values()).sort((left, right) =>
    Date.parse(left.periodStart) - Date.parse(right.periodStart)
  );
  if (ordered.length <= MAX_CHART_POINTS) return ordered;
  const bucketSize = Math.ceil(ordered.length / MAX_CHART_POINTS);
  const compacted: CreditPoint[] = [];
  for (let index = 0; index < ordered.length; index += bucketSize) {
    const bucket = ordered.slice(index, index + bucketSize);
    const first = bucket[0]!;
    const last = bucket[bucket.length - 1]!;
    compacted.push({
      periodStart: first.periodStart,
      periodEnd: last.periodStart,
      computeCredits: bucket.reduce((total, point) => total + point.computeCredits, 0),
      cloudServicesCredits: bucket.reduce((total, point) => total + point.cloudServicesCredits, 0),
      hoursWithoutCloudServices: bucket.reduce((total, point) => total + point.hoursWithoutCloudServices, 0),
      creditsUsed: bucket.reduce((total, point) => total + point.creditsUsed, 0)
    });
  }
  return compacted;
}

export function performancePoints(data: AnalyticsResponse | null): PerformancePoint[] {
  if (!data) return [];
  const periods = new Map<string, PerformancePoint>();
  for (const row of data.performance) {
    const point = periods.get(row.periodStart) ?? {
      periodStart: row.periodStart,
      p95ExecutionTimeMs: null
    };
    if (row.p95ExecutionTimeMs !== null) {
      point.p95ExecutionTimeMs = point.p95ExecutionTimeMs === null
        ? row.p95ExecutionTimeMs
        : Math.max(point.p95ExecutionTimeMs, row.p95ExecutionTimeMs);
    }
    periods.set(row.periodStart, point);
  }
  const ordered = Array.from(periods.values()).sort((left, right) =>
    Date.parse(left.periodStart) - Date.parse(right.periodStart)
  );
  if (ordered.length <= MAX_CHART_POINTS) return ordered;
  const bucketSize = Math.ceil(ordered.length / MAX_CHART_POINTS);
  const compacted: PerformancePoint[] = [];
  for (let index = 0; index < ordered.length; index += bucketSize) {
    const bucket = ordered.slice(index, index + bucketSize);
    const first = bucket[0]!;
    const last = bucket[bucket.length - 1]!;
    compacted.push({
      periodStart: first.periodStart,
      periodEnd: last.periodStart,
      p95ExecutionTimeMs: bucket.reduce<number | null>((peak, point) =>
        point.p95ExecutionTimeMs === null
          ? peak
          : peak === null ? point.p95ExecutionTimeMs : Math.max(peak, point.p95ExecutionTimeMs),
      null)
    });
  }
  return compacted;
}
