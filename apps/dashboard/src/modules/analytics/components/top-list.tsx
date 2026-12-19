import type { BreakdownRow } from "@spoar/contract";
import { Link } from "@/shared/ui/link";

import { formatDimensionValue, formatMetric } from "../format";
import type { CountMetric, MetricView } from "../metrics";
import type { FilterDimension } from "../view-state";

type Props = {
  title?: string;
  view?: MetricView;
  dimension: FilterDimension;
  rows: BreakdownRow[];
  count: CountMetric;
  hrefFor: (value: string) => string;
};

export function TopList({ view, title, dimension, rows, count, hrefFor }: Props) {
  const max = Math.max(1, ...rows.map((row) => row[count] ?? 0));
  return (
    <div className="grid content-start gap-2">
      {title ? <h3 className="text-sm font-semibold">{title}</h3> : null}
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-muted">No data in this range</p>
      ) : (
        <ul className="grid gap-0.5">
          {rows.map((row) => {
            const value = row[count] ?? 0;
            const measure =
              view?.series === "bounce_rate"
                ? row.bounceRate
                : view?.series === "session_duration"
                  ? row.sessionDurationMs
                  : undefined;
            const label = formatDimensionValue(dimension, row.value);
            const cells = (
              <>
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {measure !== undefined && view ? (
                  <span className="tabular-nums">{formatMetric(measure, view.format)}</span>
                ) : null}
                <span className="tabular-nums">{formatMetric(value, "count")}</span>
                <span className="bar-track" aria-hidden="true">
                  <span className="bar-fill" style={{ width: `${(value / max) * 100}%` }} />
                </span>
              </>
            );
            return (
              <li key={row.value}>
                {row.value === "" &&
                dimension !== "referrer_domain" &&
                !dimension.startsWith("utm_") ? (
                  <div className="top-row">{cells}</div>
                ) : (
                  <Link
                    href={hrefFor(row.value || "(none)")}
                    title={`Filter by ${label}`}
                    className="top-row top-row-link"
                  >
                    {cells}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
