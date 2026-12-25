import { useMemo } from "react";
import type { AnalyticsResponse } from "../types";

interface WarehouseSummary {
  name: string;
  credits: number | null;
  idle: number | null;
  queryCount: number;
  successfulQueries: number;
  p95ExecutionTimeMs: number | null;
}

interface WarehouseTableProps {
  data: AnalyticsResponse | null;
  loading: boolean;
}

const MAX_VISIBLE_WAREHOUSES = 100;

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);
}

function formatCredits(value: number): string {
  return new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatLatency(value: number | null): string {
  if (value === null) return "—";
  if (value >= 1000) return (value / 1000).toFixed(1) + " s";
  return Math.round(value) + " ms";
}

function warehouseRows(data: AnalyticsResponse): WarehouseSummary[] {
  const byName = new Map<string, WarehouseSummary>();
  function warehouse(name: string): WarehouseSummary {
    const existing = byName.get(name);
    if (existing) return existing;
    const row = { name, credits: null, idle: null, queryCount: 0, successfulQueries: 0, p95ExecutionTimeMs: null };
    byName.set(name, row);
    return row;
  }
  for (const row of data.usage) {
    const current = warehouse(row.warehouseName);
    if (current.credits === null) current.idle = 0;
    current.credits = (current.credits ?? 0) + row.creditsUsed;
    current.idle = current.idle === null || row.estimatedIdleComputeCredits === null
      ? null : current.idle + row.estimatedIdleComputeCredits;
  }
  for (const row of data.performance) {
    const current = warehouse(row.warehouseName);
    current.queryCount += row.queryCount;
    current.successfulQueries += row.successfulQueries;
    if (row.p95ExecutionTimeMs !== null) {
      current.p95ExecutionTimeMs = current.p95ExecutionTimeMs === null
        ? row.p95ExecutionTimeMs
        : Math.max(current.p95ExecutionTimeMs, row.p95ExecutionTimeMs);
    }
  }
  return Array.from(byName.values()).sort((left, right) =>
    (right.credits ?? 0) - (left.credits ?? 0) || right.queryCount - left.queryCount
  );
}

export function WarehouseTable({ data, loading }: WarehouseTableProps) {
  const rows = useMemo(() => data ? warehouseRows(data) : [], [data]);
  const visibleRows = rows.slice(0, MAX_VISIBLE_WAREHOUSES);
  return (
    <section className="panel table-panel" id="warehouses" aria-labelledby="warehouse-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">WAREHOUSE BREAKDOWN</p>
          <h2 id="warehouse-heading">Warehouse activity</h2>
          <p className="panel-subtitle">Idle compute estimates use fully attributed warehouse hours.</p>
        </div>
        <span className="table-count">
          {rows.length > MAX_VISIBLE_WAREHOUSES
            ? MAX_VISIBLE_WAREHOUSES + " of " + rows.length + " warehouses"
            : rows.length + " " + (rows.length === 1 ? "warehouse" : "warehouses")}
        </span>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Warehouse</th>
              <th scope="col" className="numeric">Credits</th>
              <th scope="col" className="numeric">Est. idle credits</th>
              <th scope="col" className="numeric">Queries</th>
              <th scope="col" className="numeric">Success</th>
              <th scope="col" className="numeric">Peak P95</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.name}>
                <th scope="row">
                  <span className="warehouse-name"><i className="warehouse-dot" aria-hidden="true" />{row.name}</span>
                </th>
                <td className="numeric">{row.credits === null ? "—" : formatCredits(row.credits)}</td>
                <td className="numeric">{row.idle === null ? "—" : formatCredits(row.idle)}</td>
                <td className="numeric">{formatNumber(row.queryCount)}</td>
                <td className="numeric">
                  {row.queryCount === 0 ? "—" : ((row.successfulQueries / row.queryCount) * 100).toFixed(1) + "%"}
                </td>
                <td className="numeric">{formatLatency(row.p95ExecutionTimeMs)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="table-empty">
                  {loading ? "Loading warehouse activity…" : "No warehouse activity for this date range."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
