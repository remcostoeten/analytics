"use client";

import type { ProjectScope } from "@spoar/client";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostCard, GhostKpi } from "@/modules/shell/components/ghost";
import { Link } from "@/shared/ui/link";

import { ReadFailure } from "@/modules/session/components/read-failure";
import { readyValue, useReadOf, useReads } from "@/shared/query/read";
import type { Prefetchable } from "@/shared/query/read";
import { ChartIllustration, EmptyState } from "@/shared/ui/empty-state";

import { formatMetric } from "../format";
import { sumPoints } from "../logs";
import { metricPath, metricViews } from "../metrics";
import { outcomesQuery, statsQuery, timeseriesQuery, topListQuery } from "../queries";
import { viewQuery, withFilter } from "../view-state";
import type { FilterDimension, ViewState } from "../view-state";
import { useTopList } from "./breakdown-sections";
import { ChangeBadge } from "./change-badge";
import { DeviceDonut } from "./device-donut";
import { SeriesChart } from "./series-chart";
import { Sparkline } from "./sparkline";
import { TopList } from "./top-list";

type Props = { scope: ProjectScope; state: ViewState; base: string; path: string };

const tileViews = metricViews.slice(0, 4);

const topLists = [
  { dimension: "page", title: "Top paths" },
  { dimension: "host", title: "Top hosts" },
  { dimension: "referrer_domain", title: "Top referrers" },
  { dimension: "browser", title: "Top browsers" },
  { dimension: "os", title: "Top operating systems" },
  { dimension: "channel", title: "Top channels" },
] as const satisfies readonly { dimension: FilterDimension; title: string }[];

const topRows = 12;
const countryRows = 10;
const deviceRows = 5;

function filterHref(path: string, state: ViewState, dimension: FilterDimension) {
  return (value: string) => `${path}${viewQuery(withFilter(state, dimension, value))}`;
}

/**
 * @name useOutcomes
 * @description Page views over time once per traffic outcome, on a key beside the scope's
 * page view series, shared by the overview bar and the log's outcome chart.
 *
 * @example
 * const outcomes = useOutcomes(scope);
 */
export function useOutcomes(scope: ProjectScope) {
  return useReadOf(outcomesQuery(scope));
}

/**
 * @name overviewReads
 * @description Every read the traffic overview makes on a scope, for warming the cache before a
 * navigation to it.
 *
 * @example
 * prefetchReads(queryClient, overviewReads(scope));
 */
export function overviewReads(scope: ProjectScope): Prefetchable[] {
  return [
    statsQuery(scope),
    ...tileViews.map((view) => timeseriesQuery(scope, view.series)),
    timeseriesQuery(scope, "pageviews"),
    topListQuery(scope, "device", "pageviews", deviceRows),
    topListQuery(scope, "country", "pageviews", countryRows),
    outcomesQuery(scope),
    ...topLists.map((list) => topListQuery(scope, list.dimension, "pageviews", topRows)),
  ];
}

export function KpiTiles({ scope, state, base }: Pick<Props, "scope" | "state" | "base">) {
  const stats = useReadOf(statsQuery(scope));
  const series = useReads(tileViews.map((view) => timeseriesQuery(scope, view.series)));
  if (stats.status === "loading") {
    return (
      <div className="kpi-row">
        {tileViews.map((view) => (
          <GhostKpi key={view.slug} />
        ))}
      </div>
    );
  }
  const data = readyValue(stats)?.data ?? null;
  return (
    <div className="grid gap-2">
      <div className="kpi-row">
        {tileViews.map((view, index) => {
          const stat = data ? data[view.stat] : null;
          const read = readyValue(series[index]);
          return (
            <Link
              key={view.slug}
              href={`${metricPath(base, view)}${viewQuery(state)}`}
              className="kpi-tile"
            >
              <span className="text-xs text-muted">{view.label}</span>
              <span className="flex items-baseline gap-2">
                <span className="kpi-value">
                  {stat ? formatMetric(stat.value, view.format, true) : "–"}
                </span>
                <ChangeBadge change={stat?.change ?? null} lowerIsBetter={view.lowerIsBetter} />
              </span>
              <Sparkline points={read?.data ?? []} />
            </Link>
          );
        })}
      </div>
      {stats.status === "failed" ? (
        <ReadFailure read={stats} what="the totals" layout="inline" />
      ) : null}
    </div>
  );
}

export function TrafficSection({ scope }: Pick<Props, "scope">) {
  const series = useReadOf(timeseriesQuery(scope, "pageviews"));
  if (series.status === "loading")
    return <GhostCard kind="chart" height={ghostSizes.overviewChart} head="title" framed={false} />;
  const read = series;
  const total = read.status === "ready" ? sumPoints(read.value.data) : 0;
  return (
    <section className="card-section">
      <h2 className="card-title">Page views over time</h2>
      {read.status === "failed" ? (
        <ReadFailure read={read} what="page views" className="min-h-60" />
      ) : total === 0 ? (
        <EmptyState
          title="No page views in this range"
          description="Page views appear here once the site sends events."
          illustration={<ChartIllustration />}
        />
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-xs">
            <span className="size-2 rounded-full bg-[var(--series-1)]" />
            <span className="text-muted">Page views</span>
            <span className="font-medium tabular-nums">{formatMetric(total, "count")}</span>
          </p>
          <SeriesChart
            series={[{ label: "Page views", points: read.value.data }]}
            format="count"
            interval={read.value.interval}
            label="Page views"
          />
        </>
      )}
    </section>
  );
}

export function DeviceSection({ scope, state, path }: Omit<Props, "base">) {
  const devices = useTopList(scope, "device", "pageviews", deviceRows);
  if (devices.status === "loading")
    return (
      <GhostCard
        kind="list"
        height={ghostSizes.overviewSplit}
        rows={5}
        head="title"
        framed={false}
      />
    );
  return (
    <section className="card-section">
      <h2 className="card-title">Page views by device type</h2>
      {devices.status === "ready" ? (
        <DeviceDonut rows={devices.value.data} hrefFor={filterHref(path, state, "device")} />
      ) : (
        <ReadFailure read={devices} what="device types" />
      )}
    </section>
  );
}

export function CountrySection({ scope, state, path, base }: Props) {
  const countries = useTopList(scope, "country", "pageviews", countryRows);
  if (countries.status === "loading")
    return (
      <GhostCard
        kind="list"
        height={ghostSizes.overviewSplit}
        rows={5}
        head="title"
        framed={false}
      />
    );
  return (
    <section className="card-section">
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="card-title">Page views by country</h2>
        <Link href={`${base}${viewQuery(state)}`} className="text-xs text-link underline">
          Open map
        </Link>
      </header>
      {countries.status === "ready" ? (
        <TopList
          dimension="country"
          rows={countries.value.data}
          count="pageviews"
          hrefFor={filterHref(path, state, "country")}
        />
      ) : (
        <ReadFailure read={countries} what="countries" />
      )}
    </section>
  );
}

export function OutcomeBar({ scope }: Pick<Props, "scope">) {
  const outcomes = useOutcomes(scope);
  if (outcomes.status === "loading")
    return <GhostCard kind="outcome" height={ghostSizes.overviewOutcome} framed={false} />;
  if (outcomes.status === "failed") {
    return (
      <section className="card-section">
        <h2 className="card-title">Traffic outcomes</h2>
        <ReadFailure read={outcomes} what="traffic outcomes" layout="inline" />
      </section>
    );
  }
  const read = outcomes;
  const parts = read.value.series.map((entry) => ({ ...entry, total: sumPoints(entry.points) }));
  const total = parts.reduce((sum, part) => sum + part.total, 0);
  return (
    <section className="card-section">
      <h2 className="card-title">Traffic outcomes</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Legend">
        {parts.map((part, order) => (
          <li key={part.outcome} className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-full"
              style={{ background: `var(--series-${order + 1})` }}
            />
            <span className="text-muted">{part.label}</span>
            <span className="font-medium tabular-nums">{formatMetric(part.total, "count")}</span>
          </li>
        ))}
      </ul>
      <div className="outcome-bar" aria-hidden="true">
        {total > 0
          ? parts.map((part, order) => (
              <span
                key={part.outcome}
                style={{
                  width: `${(part.total / total) * 100}%`,
                  background: `var(--series-${order + 1})`,
                }}
              />
            ))
          : null}
      </div>
    </section>
  );
}

type TopCardProps = Omit<Props, "base"> & { dimension: FilterDimension; title: string };

function TopCard({ scope, state, path, dimension, title }: TopCardProps) {
  const list = useTopList(scope, dimension, "pageviews", topRows);
  if (list.status === "loading")
    return <GhostCard kind="list" height={ghostSizes.overviewTop} rows={8} head="title" />;
  return (
    <section className="card card-section">
      {list.status === "ready" ? (
        <TopList
          title={title}
          dimension={dimension}
          rows={list.value.data}
          count="pageviews"
          hrefFor={filterHref(path, state, dimension)}
        />
      ) : (
        <>
          <h3 className="text-sm font-semibold">{title}</h3>
          <ReadFailure read={list} what={title.toLowerCase()} />
        </>
      )}
    </section>
  );
}

export function TopGrid(props: Omit<Props, "base">) {
  return (
    <div className="top-grid">
      {topLists.map((list) => (
        <TopCard key={list.dimension} {...props} dimension={list.dimension} title={list.title} />
      ))}
    </div>
  );
}
