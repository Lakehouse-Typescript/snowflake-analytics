import type { AnalyticsGrain, CreditPoint } from "../types";

interface UsageChartProps {
  data: CreditPoint[];
  grain: AnalyticsGrain;
}

const WIDTH = 720;
const HEIGHT = 258;
const LEFT = 56;
const RIGHT = 12;
const TOP = 16;
const BOTTOM = 42;

function axisNumber(value: number): string {
  if (value >= 1000) return (value / 1000).toFixed(value >= 10_000 ? 0 : 1) + "k";
  if (value >= 10) return value.toFixed(0);
  return value.toFixed(1);
}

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

export function UsageChart({ data, grain }: UsageChartProps) {
  const plotWidth = WIDTH - LEFT - RIGHT;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const maximum = Math.max(0, ...data.map((point) => point.creditsUsed));
  const scaleMaximum = maximum === 0 ? 1 : maximum * 1.12;
  const slotWidth = data.length === 0 ? plotWidth : plotWidth / data.length;
  const barWidth = Math.max(2, Math.min(22, slotWidth * 0.62));
  const tickCount = 4;
  const labelIndices = new Set<number>();
  if (data.length > 0) {
    const labels = Math.min(5, data.length);
    for (let index = 0; index < labels; index += 1) {
      labelIndices.add(labels === 1 ? 0 : Math.round(index * (data.length - 1) / (labels - 1)));
    }
  }

  return (
    <section className="panel chart-panel" aria-labelledby="usage-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">WAREHOUSE METERING</p>
          <h2 id="usage-heading">Credit usage</h2>
          <p className="panel-subtitle">Compute and cloud services credits across each plotted time bucket</p>
        </div>
        <span className="chart-unit">CREDITS</span>
      </div>
      {data.length === 0 ? (
        <div className="empty-chart">No warehouse usage in this date range.</div>
      ) : (
        <div className="chart-frame">
          <svg
            className="chart-svg"
            viewBox={"0 0 " + WIDTH + " " + HEIGHT}
            role="img"
            aria-label="Stacked bar chart of warehouse compute and cloud services credits over time"
          >
            <title>Warehouse credit usage</title>
            <desc>Each bar shows compute credits and cloud services credits for the selected period.</desc>
            {Array.from({ length: tickCount + 1 }, (_, index) => {
              const ratio = index / tickCount;
              const y = TOP + ratio * plotHeight;
              const tickValue = scaleMaximum * (1 - ratio);
              return (
                <g key={index}>
                  <line x1={LEFT} x2={WIDTH - RIGHT} y1={y} y2={y} className="chart-grid-line" />
                  <text x={LEFT - 10} y={y + 4} textAnchor="end" className="chart-axis-label">
                    {axisNumber(tickValue)}
                  </text>
                </g>
              );
            })}
            {data.map((point, index) => {
              const x = LEFT + index * slotWidth + (slotWidth - barWidth) / 2;
              const computeHeight = point.computeCredits / scaleMaximum * plotHeight;
              const cloudHeight = point.cloudServicesCredits / scaleMaximum * plotHeight;
              const baseline = TOP + plotHeight;
              return (
                <g key={point.periodStart}>
                  <title>
                    {periodLabel(point.periodStart, grain, point.periodEnd) + ": " + point.computeCredits.toFixed(2) +
                      " compute credits, " + point.cloudServicesCredits.toFixed(2) + " cloud services credits" +
                      (point.hoursWithoutCloudServices ? " (partial cloud data)" : "")}
                  </title>
                  <rect
                    x={x}
                    y={baseline - computeHeight}
                    width={barWidth}
                    height={computeHeight}
                    rx={Math.min(3, barWidth / 2)}
                    className="chart-bar-compute"
                  />
                  <rect
                    x={x}
                    y={baseline - computeHeight - cloudHeight}
                    width={barWidth}
                    height={cloudHeight}
                    rx={Math.min(3, barWidth / 2)}
                    className="chart-bar-cloud"
                  />
                </g>
              );
            })}
            {data.map((point, index) => labelIndices.has(index) ? (
              <text
                key={point.periodStart}
                x={LEFT + index * slotWidth + slotWidth / 2}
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
      <div className="chart-legend" aria-label="Chart legend">
        <span><i className="legend-swatch legend-swatch--compute" />Compute</span>
        <span><i className="legend-swatch legend-swatch--cloud" />Cloud services</span>
      </div>
    </section>
  );
}
