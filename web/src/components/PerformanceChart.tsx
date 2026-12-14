import type { AnalyticsGrain, PerformancePoint } from "../types";

interface PerformanceChartProps {
  data: PerformancePoint[];
  grain: AnalyticsGrain;
}

const WIDTH = 720;
const HEIGHT = 258;
const LEFT = 58;
const RIGHT = 14;
const TOP = 16;
const BOTTOM = 42;

function periodLabel(value: string, grain: AnalyticsGrain, endValue?: string): string {
  const date = new Date(value);
  const startLabel = new Intl.DateTimeFormat("en", grain === "hour"
    ? { month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
  if (!endValue || endValue === value) return startLabel;
  const endLabel = new Intl.DateTimeFormat("en", grain === "hour"
    ? { month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(endValue));
  return startLabel + " – " + endLabel;
}

function latencyLabel(value: number): string {
  if (value >= 1000) return (value / 1000).toFixed(1) + " s";
  return Math.round(value) + " ms";
}

export function PerformanceChart({ data, grain }: PerformanceChartProps) {
  const plotWidth = WIDTH - LEFT - RIGHT;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const values = data.flatMap((point) => point.p95ExecutionTimeMs === null ? [] : [point.p95ExecutionTimeMs]);
  const maximum = Math.max(0, ...values);
  const scaleMaximum = maximum === 0 ? 1 : maximum * 1.12;
  const tickCount = 4;
  const xFor = (index: number) => data.length <= 1
    ? LEFT + plotWidth / 2
    : LEFT + index / (data.length - 1) * plotWidth;
  const yFor = (value: number) => TOP + plotHeight - value / scaleMaximum * plotHeight;
  const segments: string[] = [];
  let openSegment = false;
  data.forEach((point, index) => {
    if (point.p95ExecutionTimeMs === null) {
      openSegment = false;
      return;
    }
    const command = openSegment ? "L" : "M";
    segments.push(command + xFor(index).toFixed(1) + "," + yFor(point.p95ExecutionTimeMs).toFixed(1));
    openSegment = true;
  });
  const labelIndices = new Set<number>();
  if (data.length > 0) {
    const labels = Math.min(5, data.length);
    for (let index = 0; index < labels; index += 1) {
      labelIndices.add(labels === 1 ? 0 : Math.round(index * (data.length - 1) / (labels - 1)));
    }
  }

  return (
    <section className="panel chart-panel" aria-labelledby="performance-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">QUERY HEALTH</p>
          <h2 id="performance-heading">Query latency</h2>
          <p className="panel-subtitle">Highest warehouse P95 within each plotted time bucket</p>
        </div>
        <span className="chart-unit">P95 · MS</span>
      </div>
      {data.length === 0 || values.length === 0 ? (
        <div className="empty-chart">No query performance data in this date range.</div>
      ) : (
        <div className="chart-frame">
          <svg
            className="chart-svg"
            viewBox={"0 0 " + WIDTH + " " + HEIGHT}
            role="img"
            aria-label="Line chart of highest warehouse P95 query execution time over time"
          >
            <title>Query latency</title>
            <desc>Each point shows the highest warehouse P95 execution time for the selected period.</desc>
            {Array.from({ length: tickCount + 1 }, (_, index) => {
              const ratio = index / tickCount;
              const y = TOP + ratio * plotHeight;
              return (
                <g key={index}>
                  <line x1={LEFT} x2={WIDTH - RIGHT} y1={y} y2={y} className="chart-grid-line" />
                  <text x={LEFT - 10} y={y + 4} textAnchor="end" className="chart-axis-label">
                    {latencyLabel(scaleMaximum * (1 - ratio))}
                  </text>
                </g>
              );
            })}
            <path d={segments.join(" ")} className="chart-performance-line" />
            {data.map((point, index) => point.p95ExecutionTimeMs === null ? null : (
              <g key={point.periodStart}>
                <circle cx={xFor(index)} cy={yFor(point.p95ExecutionTimeMs)} r="3.4" className="chart-performance-point" />
                <title>{periodLabel(point.periodStart, grain, point.periodEnd) + ": P95 " + latencyLabel(point.p95ExecutionTimeMs)}</title>
              </g>
            ))}
            {data.map((point, index) => labelIndices.has(index) ? (
              <text
                key={point.periodStart}
                x={xFor(index)}
                y={HEIGHT - 14}
                textAnchor="middle"
                className="chart-axis-label"
              >
                {periodLabel(point.periodStart, grain, point.periodEnd)}
              </text>
            ) : null)}
          </svg>
        </div>
      )}
      <div className="chart-legend"><span><i className="legend-line" />Highest warehouse P95</span></div>
    </section>
  );
}
