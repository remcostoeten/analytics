"use client";

import type { ProjectScope } from "@spoar/client";
import { useState } from "react";
import { ReadFailure } from "@/modules/session/components/read-failure";
import { useReadOf } from "@/shared/query/read";
import { Link } from "@/shared/ui/link";
import { formatDimensionValue, formatMetric } from "../format";
import { annotationsQuery, statsQuery } from "../queries";
import { releasesQuery } from "../releases";
import { dimensionLabel, viewQuery, withFilter } from "../view-state";
import type { ViewState } from "../view-state";
import type { MetricView } from "../metrics";

type Props = { scope: ProjectScope; state: ViewState; path: string; view: MetricView };
const dimensions = ["page", "referrer_domain", "country"] as const;
type Dimension = (typeof dimensions)[number];

function Contributors({ scope, state, path, view, dimension }: Props & { dimension: Dimension }) {
  const options = {
    limit: 10,
    metrics: [view.count],
    changes: state.comparison ?? "previous",
  } as const;
  const read = useReadOf({
    queryKey: scope.key("breakdown", dimension, options),
    queryFn: () => scope.breakdown(dimension, options),
  });
  if (read.status === "loading") return <p>Loading changes…</p>;
  if (read.status === "failed") return <ReadFailure read={read} what="traffic changes" />;
  return (
    <div className="grid gap-3">
      {[true, false].map((increase) => {
        const rows = read.value.data
          .filter((row) =>
            increase
              ? (row[view.count] ?? 0) > (row.previous ?? 0)
              : (row[view.count] ?? 0) < (row.previous ?? 0),
          )
          .slice(0, 5);
        return (
          <div key={String(increase)}>
            <h4 className="text-xs font-medium text-muted">
              {increase ? "Increases" : "Decreases"}
            </h4>
            {!rows.length ? (
              <p className="text-sm">None</p>
            ) : (
              rows.map((row) => {
                const now = row[view.count] ?? 0;
                const before = row.previous ?? 0;
                return (
                  <Link
                    key={row.value}
                    className="top-row top-row-link"
                    scroll={false}
                    href={path + viewQuery(withFilter(state, dimension, row.value || "(none)"))}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {formatDimensionValue(dimension, row.value)}
                    </span>
                    <span className="tabular-nums">
                      {before} → {now} ({increase ? "+" : ""}
                      {now - before})
                    </span>
                  </Link>
                );
              })
            )}
          </div>
        );
      })}
    </div>
  );
}

function Changes(props: Props) {
  const { scope, state } = props;
  const [dimension, setDimension] = useState<Dimension>("page");
  const stats = useReadOf(statsQuery(scope, state.comparison));
  const annotations = useReadOf(annotationsQuery(scope));
  const releases = useReadOf(releasesQuery(scope, undefined));
  return (
    <div className="mt-3 grid gap-3">
      {stats.status === "ready" ? (
        <p className="text-xs text-muted">
          Compared with {stats.value.previousRange.from.slice(0, 16).replace("T", " ")} to{" "}
          {stats.value.previousRange.to.slice(0, 16).replace("T", " ")} UTC. Visitors can appear in
          several rows.
        </p>
      ) : null}
      <div className="flex gap-2">
        {dimensions.map((item) => (
          <button
            key={item}
            aria-pressed={dimension === item}
            className="tab"
            aria-current={dimension === item ? "page" : undefined}
            onClick={() => setDimension(item)}
          >
            {dimensionLabel(item)}
          </button>
        ))}
      </div>
      <Contributors {...props} dimension={dimension} />
      <div className="grid gap-1 text-xs text-muted">
        {releases.status === "failed" ? (
          <ReadFailure read={releases} what="releases" />
        ) : releases.status === "ready" ? (
          releases.value.data.slice(0, 5).map((item) => (
            <p key={item.name}>
              {item.firstSeen.slice(0, 10)} · Release {item.name}
            </p>
          ))
        ) : null}
        {annotations.status === "failed" ? (
          <ReadFailure read={annotations} what="annotations" />
        ) : annotations.status === "ready" ? (
          annotations.value.data.slice(0, 5).map((item) => (
            <p key={item.id}>
              {item.date.slice(0, 10)} · {item.title}
            </p>
          ))
        ) : null}
      </div>
    </div>
  );
}

function Audience({ scope }: Pick<Props, "scope">) {
  const types = useReadOf({
    queryKey: scope.key("breakdown", "visitor_type", { metrics: ["visitors"] }),
    queryFn: () => scope.breakdown("visitor_type", { metrics: ["visitors"] }),
  });
  const cohorts = useReadOf({ queryKey: scope.key("retention"), queryFn: () => scope.retention() });
  return (
    <div className="mt-3 grid min-w-0 gap-3">
      {types.status === "failed" ? (
        <ReadFailure read={types} what="visitor types" />
      ) : types.status === "ready" ? (
        <div className="flex gap-6">
          {["new", "returning"].map((kind) => (
            <span key={kind} className="capitalize">
              {kind} · {types.value.data.find((row) => row.value === kind)?.visitors ?? 0}
            </span>
          ))}
        </div>
      ) : (
        <p>Loading visitors…</p>
      )}
      <p className="text-xs text-muted">
        Returning visitors were first seen before this range. Cleared browser storage or limited
        history can make a visitor look new.
      </p>
      {cohorts.status === "failed" ? (
        <ReadFailure read={cohorts} what="retention" />
      ) : cohorts.status === "ready" ? (
        cohorts.value.data.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
              <caption className="pb-2 text-left text-xs text-muted">
                Grouped by first active week in this range. Each column shows the share back that
                many weeks later. A dash marks an unfinished week.
              </caption>
              <thead>
                <tr>
                  <th className="text-left">Week of</th>
                  <th>Visitors</th>
                  {cohorts.value.data[0]?.periods.slice(1).map((period) => (
                    <th key={period.offset} className="px-2">
                      +{period.offset}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohorts.value.data.map((row) => (
                  <tr key={row.cohort}>
                    <td className="text-left">{row.cohort.slice(0, 10)}</td>
                    <td>{row.visitors}</td>
                    {row.periods.slice(1).map((period) => (
                      <td key={period.offset} className="px-2 py-1">
                        {Date.parse(row.cohort) + (period.offset + 1) * 604800000 >
                        Math.min(Date.parse(cohorts.value.range.to), Date.now())
                          ? "–"
                          : formatMetric(period.share, "percent")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No visitors in this range.</p>
        )
      ) : (
        <p>Loading retention…</p>
      )}
    </div>
  );
}

export function TrafficReports(props: Props) {
  const [changes, setChanges] = useState(false);
  const [audience, setAudience] = useState(false);
  return (
    <>
      {props.view.count !== "sessions" ? (
        <details
          className="panel-section min-w-0"
          onToggle={(event) => setChanges(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-semibold">
            What changed in {props.view.label.toLowerCase()}?
          </summary>
          {changes ? <Changes {...props} /> : null}
        </details>
      ) : null}
      {props.view.series === "visitors" ? (
        <details
          className="panel-section min-w-0"
          onToggle={(event) => setAudience(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-semibold">New and returning visitors</summary>
          {audience ? <Audience scope={props.scope} /> : null}
        </details>
      ) : null}
    </>
  );
}
