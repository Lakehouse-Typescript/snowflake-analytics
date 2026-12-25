import { useEffect, useMemo, useState } from "react";
import { MetricCard } from "./components/MetricCard";
import { PerformanceChart } from "./components/PerformanceChart";
import { UsageChart } from "./components/UsageChart";
import { WarehouseTable } from "./components/WarehouseTable";
import type {
  AnalyticsGrain,
  AnalyticsResponse,
  CreditPoint,
  PerformancePoint
} from "./types";
import "./styles.css";

const MAX_CHART_POINTS = 180;

interface DashboardFilters {
  startDate: string;
  endDate: string;
  grain: AnalyticsGrain;
  warehouse: string;
}

interface ConnectionStatus {
  configured: boolean;
  connected: boolean;
}

interface ApiErrorBody {
  error?: string;
}

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function shiftDate(date: string, days: number): string {
  const value = new Date(date + "T00:00:00.000Z");
  value.setUTCDate(value.getUTCDate() + days);
  return dateString(value);
}

function isDateValue(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function initialFilters(): DashboardFilters {
  const endDate = dateString(new Date());
  return {
    startDate: shiftDate(endDate, -29),
    endDate,
    grain: "day",
    warehouse: ""
  };
}

function toIsoRange(filters: DashboardFilters): { startTime: string; endTime: string } {
  return {
    startTime: new Date(filters.startDate + "T00:00:00.000Z").toISOString(),
    endTime: new Date(shiftDate(filters.endDate, 1) + "T00:00:00.000Z").toISOString()
  };
}

function formatInteger(value: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);
}

function formatCredits(value: number | null): string {
  if (value === null) return "—";
  return new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : value.toFixed(1) + "%";
}

function formatLatency(value: number | null): string {
  if (value === null) return "—";
  if (value >= 1000) return (value / 1000).toFixed(1) + " s";
  return Math.round(value) + " ms";
}

function formatShortDate(value: string, grain: AnalyticsGrain): string {
  const date = new Date(value);
  return new Intl.DateTimeFormat("en", grain === "hour"
    ? { month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

function creditPoints(data: AnalyticsResponse | null): CreditPoint[] {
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

function performancePoints(data: AnalyticsResponse | null): PerformancePoint[] {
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

function App() {
  const [draft, setDraft] = useState<DashboardFilters>(initialFilters);
  const [applied, setApplied] = useState<DashboardFilters>(initialFilters);
  const [refreshCount, setRefreshCount] = useState(0);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);
  const [knownWarehouses, setKnownWarehouses] = useState<string[]>([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const rangeDays = isDateValue(draft.startDate) && isDateValue(draft.endDate)
    ? (Date.parse(shiftDate(draft.endDate, 1) + "T00:00:00.000Z") -
      Date.parse(draft.startDate + "T00:00:00.000Z")) / 86_400_000
    : Number.POSITIVE_INFINITY;
  const rangeError = !isDateValue(draft.startDate) || !isDateValue(draft.endDate)
    ? "Choose a valid start and end date."
    : rangeDays <= 0
      ? "Choose an end date after the start date."
      : rangeDays > 365
        ? "Choose a date range of up to 365 days."
        : "";

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("The local analytics service is unavailable.");
        return response.json() as Promise<ConnectionStatus>;
      })
      .then(setConnection)
      .catch(() => {
        if (controller.signal.aborted) return;
        setConnection(null);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const range = toIsoRange(applied);
    const params = new URLSearchParams({
      startTime: range.startTime,
      endTime: range.endTime,
      grain: applied.grain,
      limit: "10000"
    });
    if (applied.warehouse) params.set("warehouse", applied.warehouse);

    setLoading(true);
    setData(null);
    setLastUpdated(null);
    setError("");
    fetch("/api/analytics?" + params.toString(), { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as AnalyticsResponse | ApiErrorBody;
        if (!response.ok) {
          const message = "error" in body && body.error ? body.error : "Snowflake could not load this report.";
          throw new Error(message);
        }
        return body as AnalyticsResponse;
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setLastUpdated(new Date());
        setKnownWarehouses((current) => Array.from(new Set([
          ...current,
          ...result.usage.map((row) => row.warehouseName),
          ...result.performance.map((row) => row.warehouseName)
        ])).sort((left, right) => left.localeCompare(right)).slice(0, 500));
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        setError(requestError instanceof Error ? requestError.message : "Snowflake could not load this report.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applied, refreshCount]);

  const credits = useMemo(() => creditPoints(data), [data]);
  const performance = useMemo(() => performancePoints(data), [data]);
  const dateLabel = applied.startDate === applied.endDate
    ? applied.startDate
    : applied.startDate + " — " + applied.endDate;
  const statusLabel = connection === null
    ? "Service unavailable"
    : !connection.configured
      ? "Setup required"
      : connection.connected
        ? "Connected"
        : "Connection check";
  const statusClass = connection?.connected
    ? "connection-status connection-status--connected"
    : connection === null || !connection.configured
      ? "connection-status connection-status--setup"
      : "connection-status connection-status--checking";

  function setFilter<K extends keyof DashboardFilters>(key: K, value: DashboardFilters[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function applyFilters() {
    if (rangeError) return;
    setApplied({ ...draft });
  }

  const summary = data?.summary;
  const activeError = error && !connection?.configured
    ? "Copy .env.example to .env, add your Snowflake connection details, then restart the local server."
    : error;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Snowflake Analytics home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span className="brand-name">Snowflake<span>Analytics</span></span>
        </a>
        <nav className="topnav" aria-label="Main navigation">
          <a className="topnav__link topnav__link--active" href="#overview">Overview</a>
          <a className="topnav__link" href="#performance-heading">Query health</a>
          <a className="topnav__link" href="#warehouses">Warehouses</a>
        </nav>
        <div className={statusClass} role="status">
          <span className="connection-status__dot" aria-hidden="true" />
          {statusLabel}
        </div>
      </header>

      <main id="top" className="page-content">
        <section className="page-heading" id="overview">
          <div>
            <p className="eyebrow page-kicker">ACCOUNT OVERVIEW</p>
            <h1>Warehouse performance</h1>
            <p className="page-subtitle">Metered credits and query health across your Snowflake account.</p>
          </div>
          <div className="report-stamp">
            <span className="report-stamp__label">REPORTING WINDOW · UTC</span>
            <span className="report-stamp__value">{dateLabel}</span>
          </div>
        </section>

        <section className="filter-panel" aria-label="Report filters">
          <div className="filter-fields">
            <label className="filter-control">
              <span>From</span>
              <input
                type="date"
                value={draft.startDate}
                max={draft.endDate}
                onChange={(event) => setFilter("startDate", event.target.value)}
              />
            </label>
            <label className="filter-control">
              <span>Through</span>
              <input
                type="date"
                value={draft.endDate}
                min={draft.startDate}
                max={dateString(new Date())}
                onChange={(event) => setFilter("endDate", event.target.value)}
              />
            </label>
            <label className="filter-control filter-control--select">
              <span>Warehouse</span>
              <input
                type="text"
                list="warehouse-options"
                value={draft.warehouse}
                placeholder="All warehouses"
                autoComplete="off"
                onChange={(event) => setFilter("warehouse", event.target.value)}
              />
              <datalist id="warehouse-options">
                {knownWarehouses.filter((name) => name !== "(no warehouse)").map((name) => (
                  <option value={name} key={name} />
                ))}
              </datalist>
            </label>
            <label className="filter-control filter-control--grain">
              <span>Interval</span>
              <select value={draft.grain} onChange={(event) => setFilter("grain", event.target.value as AnalyticsGrain)}>
                <option value="day">Daily</option>
                <option value="hour">Hourly</option>
              </select>
            </label>
          </div>
          <div className="filter-actions">
            {rangeError ? <span className="filter-error" role="alert">{rangeError}</span> : null}
            <button className="button button--primary" type="button" onClick={applyFilters} disabled={Boolean(rangeError) || loading}>
              {loading ? <span className="button-spinner" aria-hidden="true" /> : null}
              {loading ? "Loading" : "Apply filters"}
            </button>
            <button
              className="button button--quiet"
              type="button"
              onClick={() => setRefreshCount((count) => count + 1)}
              disabled={loading}
              aria-label="Refresh report"
              title="Refresh report"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M16.4 8A6.6 6.6 0 0 0 4.7 5.3L3 7m0 0V3.8M3 7h3.2M3.6 12A6.6 6.6 0 0 0 15.3 14.7L17 13m0 0v3.2M17 13h-3.2" />
              </svg>
              <span className="visually-hidden">Refresh report</span>
            </button>
          </div>
        </section>

        {activeError ? (
          <section className="notice notice--error" role="alert">
            <span className="notice-icon" aria-hidden="true">!</span>
            <div>
              <h2>Analytics is ready when Snowflake is connected</h2>
              <p>{activeError}</p>
              <p className="notice-command">npm run dev</p>
            </div>
          </section>
        ) : null}
        {data?.resultsMayBeCapped && !activeError ? (
          <section className="notice notice--info" role="status">
            <span className="notice-icon" aria-hidden="true">i</span>
            <div>
              <h2>This report reached its row limit</h2>
              <p>Summary values may be partial. Narrow the date range or choose a warehouse for a complete view.</p>
            </div>
          </section>
        ) : null}

        <section className="metric-grid" aria-label="Account metrics" aria-busy={loading}>
          <MetricCard
            label="Warehouse credits"
            value={summary ? formatCredits(summary.creditsUsed) : "—"}
            detail="Before billing adjustments"
            accent="mint"
          />
          <MetricCard
            label="Queries captured"
            value={summary ? formatInteger(summary.queryCount) : "—"}
            detail="Across the selected window"
            accent="blue"
          />
          <MetricCard
            label="Successful queries"
            value={summary ? formatPercent(summary.successRatePct) : "—"}
            detail="Completed with success status"
            accent="amber"
          />
          <MetricCard
            label="Highest warehouse P95"
            value={summary ? formatLatency(summary.peakWarehouseP95Ms) : "—"}
            detail="Peak grouped P95 execution time"
            accent="violet"
          />
        </section>

        {summary && summary.meteredHours > 0 ? (
          <section className="panel credit-breakdown" aria-label="Metered credit breakdown">
            <dl>
              <div><dt>Compute</dt><dd>{formatCredits(summary.computeCredits)}</dd></div>
              <div><dt>Query compute</dt><dd>{formatCredits(summary.queryAttributedComputeCredits)}</dd></div>
              <div><dt>Estimated idle compute</dt><dd>{formatCredits(summary.estimatedIdleComputeCredits)}</dd></div>
              <div><dt>Cloud services</dt><dd>{formatCredits(summary.cloudServicesCredits)}</dd></div>
            </dl>
            <p>
              {formatInteger(summary.meteredHours)} metered warehouse-hours. Compute includes query and idle credits.
              {summary.hoursWithoutQueryAttribution > 0 ? (
                <span> Query attribution is unavailable for {formatInteger(summary.hoursWithoutQueryAttribution)} of these hours.</span>
              ) : null}
              {summary.hoursWithoutCloudServices > 0 ? (
                <span> Cloud services data is pending or unavailable for {formatInteger(summary.hoursWithoutCloudServices)} of these hours. Bars show available credits.</span>
              ) : null}
            </p>
          </section>
        ) : null}

        <section className="chart-grid" aria-label="Usage and performance charts" aria-busy={loading}>
          <UsageChart data={credits} grain={applied.grain} />
          <PerformanceChart data={performance} grain={applied.grain} />
        </section>

        <WarehouseTable data={data} loading={loading} />

        <footer className="page-footer">
          <div className="footer-note">
            <span className="footer-note__icon" aria-hidden="true">i</span>
            <p>Account Usage data is historical and can arrive with a delay. Cloud services credits and query-attributed credits can take up to 6 hours to appear.</p>
          </div>
          <div className="footer-meta">
            <span>{summary?.warehouseCount ?? 0} warehouses</span>
            <span className="footer-divider" aria-hidden="true" />
            <span>{lastUpdated ? "Updated " + lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Waiting for data"}</span>
            <span className="footer-divider" aria-hidden="true" />
            <span>{formatShortDate(applied.startDate + "T00:00:00.000Z", "day")} – {formatShortDate(applied.endDate + "T00:00:00.000Z", "day")}</span>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default App;
