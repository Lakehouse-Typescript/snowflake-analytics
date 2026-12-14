interface MetricCardProps {
  label: string;
  value: string;
  detail: string;
  accent: "mint" | "blue" | "amber" | "violet";
}

export function MetricCard({ label, value, detail, accent }: MetricCardProps) {
  return (
    <article className={"metric-card metric-card--" + accent}>
      <div className="metric-card__top">
        <p className="metric-card__label">{label}</p>
        <span className="metric-card__mark" aria-hidden="true" />
      </div>
      <p className="metric-card__value">{value}</p>
      <p className="metric-card__detail">{detail}</p>
    </article>
  );
}
