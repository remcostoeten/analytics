"use client";

import { notify } from "@remcostoeten/notifier";
import type { ProjectScope } from "@spoar/client";
import type { AnomalyList, Interval, TrafficAnomaly } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { Link } from "@/shared/ui/link";
import { Tabs } from "@/shared/ui/tabs";

import { useSession } from "@/modules/session/use-session";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ReadFailure } from "@/modules/session/components/read-failure";
import { invalidateRoute, readyValue, useReadOf } from "@/shared/query/read";
import type { Prefetchable, ReadState } from "@/shared/query/read";
import { siteUrl } from "@/shared/config/site";
import { ChartIllustration, EmptyState, SearchIllustration } from "@/shared/ui/empty-state";

import { anomaliesQuery, anomalyMetricOf, withAnomaly } from "../anomalies";
import { formatDimensionValue, formatMetric } from "../format";
import { hasObservations } from "../metrics";
import type { MetricView } from "../metrics";
import { annotationsQuery, comparedSeriesQuery, splitSeriesQuery, statsQuery } from "../queries";
import { isQuiet } from "../series";
import { clearFiltersHref, dimensionLabel, hasFilters, viewQuery, withFilter } from "../view-state";
import type { FilterDimension, ViewProps, ViewState } from "../view-state";
import { AddAnnotation } from "./add-annotation";
import { AnomalyPanel } from "./anomaly-panel";
import { ChangeBadge } from "./change-badge";
import { SeriesChart } from "./series-chart";
import type { ChartPoint, ChartSeries } from "./series-chart";
import { SplitMenu } from "./split-menu";

type Props = ViewProps & { view: MetricView; project: ProjectID };

type Split = { value: Nullable<FilterDimension>; label: string };

type Drawn = {
  series: ChartSeries[];
  previous: ChartPoint[];
  totals: Nullable<number>[];
  interval: Interval;
};

function splitsOf(values: readonly FilterDimension[]): Split[] {
  return values.map((value) => ({ value, label: dimensionLabel(value) }));
}

const splits = [
  { value: null, label: "All" },
  ...splitsOf(["referrer_domain", "host", "country", "page", "browser"]),
] satisfies readonly Split[];

const moreSplits = splitsOf([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "entry_page",
  "exit_page",
  "os",
  "device",
  "channel",
]);

/**
 * @name summaryReads
 * @description The summary chart's reads for a view: the headline stats, the series (whole or
 * split) and the annotations, for warming the cache before a navigation to it.
 *
 * @example
 * prefetchReads(queryClient, summaryReads(scope, view, state.split));
 */
export function summaryReads(
  scope: ProjectScope,
  view: MetricView,
  split: Nullable<FilterDimension>,
  comparison?: "year",
): Prefetchable[] {
  return [
    statsQuery(scope, comparison),
    split === null
      ? comparedSeriesQuery(scope, view.series, comparison)
      : splitSeriesQuery(scope, view, split),
    annotationsQuery(scope),
    ...(split === null && anomalyMetricOf(view) !== null ? [anomaliesQuery(scope)] : []),
  ];
}

function updateAnomalyReads(
  queryClient: ReturnType<typeof useQueryClient>,
  anomaly: TrafficAnomaly,
) {
  queryClient.setQueriesData<AnomalyList>(
    { predicate: (query) => query.queryKey[2] === "anomalies" },
    (list) => (list ? { ...list, data: withAnomaly(list.data, anomaly) } : list),
  );
}

function useAnomalies(
  scope: ProjectScope,
  view: MetricView,
  state: ViewState,
  path: string,
  project: ProjectID,
) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const linked = useSearchParams().get("anomaly");
  const metric = state.split === null ? anomalyMetricOf(view) : null;
  const read = useReadOf(anomaliesQuery(scope), { enabled: metric !== null });
  const [panel, setPanel] = useState<Nullable<TrafficAnomaly>>(null);
  const [closedLink, setClosedLink] = useState(false);
  const list = readyValue(read)?.data ?? [];
  const fromLink = closedLink ? null : (list.find((anomaly) => anomaly.id === linked) ?? null);
  const open = panel ?? fromLink;
  const shown = metric !== null && open !== null && open.metric === metric ? open : null;

  function close() {
    setPanel(null);
    setClosedLink(true);
  }

  async function change(anomaly: TrafficAnomaly, action: "dismiss" | "restore") {
    const next: TrafficAnomaly =
      action === "dismiss"
        ? { ...anomaly, status: "dismissed", dismissedAt: new Date().toISOString() }
        : { ...anomaly, status: "open", dismissedAt: null };
    setPanel(next);
    updateAnomalyReads(queryClient, next);
    const admin = browserClient().anomalies;
    const result =
      action === "dismiss"
        ? await admin.dismiss(project, anomaly.id)
        : await admin.restore(project, anomaly.id);
    if (!result.ok) {
      setPanel(anomaly);
      updateAnomalyReads(queryClient, anomaly);
      notify.error(failureMessage(result.error, `${action} the anomaly`));
      return;
    }
    setPanel((current) => (current?.id === result.value.id ? result.value : current));
    await invalidateRoute(queryClient, "anomalies");
  }

  return {
    metric,
    list,
    shown,
    select: (anomaly: TrafficAnomaly) => {
      if (shown?.id === anomaly.id) close();
      else setPanel(anomaly);
    },
    close,
    filter: (dimension: FilterDimension, value: string) => {
      if (shown !== null) setPanel(shown);
      router.push(`${path}${viewQuery(withFilter(state, dimension, value))}`, { scroll: false });
    },
    dismiss: (anomaly: TrafficAnomaly) => void change(anomaly, "dismiss"),
    restore: (anomaly: TrafficAnomaly) => void change(anomaly, "restore"),
  };
}

function useSeries(
  scope: ProjectScope,
  view: MetricView,
  split: Nullable<FilterDimension>,
  comparison?: "year",
): ReadState<Drawn> {
  const whole = useReadOf(comparedSeriesQuery(scope, view.series, comparison), {
    enabled: split === null,
  });
  const splitRead = useReadOf(splitSeriesQuery(scope, view, split ?? "page"), {
    enabled: split !== null,
  });
  if (split === null) {
    if (whole.status !== "ready") return whole;
    const points = whole.value.data;
    return {
      ...whole,
      value: {
        series: [{ label: view.label, points }],
        previous: points.map((point) => ({ bucket: point.bucket, value: point.previous ?? null })),
        totals: [],
        interval: whole.value.interval,
      },
    };
  }
  if (splitRead.status !== "ready") return splitRead;
  return {
    ...splitRead,
    value: {
      series: splitRead.value.map((entry) => ({
        label: formatDimensionValue(split, entry.value),
        filterValue: entry.value || "(none)",
        points: entry.series.data,
      })),
      previous: [],
      totals: splitRead.value.map((entry) => (view.format === "count" ? entry.total : null)),
      interval: splitRead.value[0]?.series.interval ?? "day",
    },
  };
}

export function SummarySection({ scope, view, state, path, project }: Props) {
  const read = useSeries(scope, view, state.split, state.comparison);
  const stats = useReadOf(statsQuery(scope, state.comparison));
  const annotations = useReadOf(annotationsQuery(scope));
  const session = useSession();
  const editable = session.isAdmin;
  const [selection, setSelection] = useState<{ key: string; bucket: string } | null>(null);
  const selectionKey = path + viewQuery(state);
  const selected = selection?.key === selectionKey ? selection.bucket : null;
  const range = readyValue(stats)?.range;
  const anomalies = useAnomalies(scope, view, state, path, project);
  if (read.status === "loading" || stats.status === "loading")
    return <GhostSection kind="summary" height={ghostSizes.summary} />;
  const shown = anomalies.shown;
  const headline = readyValue(stats)?.data[view.stat] ?? null;
  const total = headline?.value ?? null;
  const change = headline?.change ?? null;
  return (
    <section className="panel-section grid gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="text-base font-semibold">{view.label} summary</h2>
          <p className="text-sm text-muted">{view.description}</p>
        </div>
        {editable ? <AddAnnotation project={project} /> : null}
      </header>

      <Tabs label="Split by">
        {splits.map((split) => (
          <Link
            key={split.label}
            href={`${path}${viewQuery({ ...state, split: split.value })}`}
            aria-current={state.split === split.value ? "page" : undefined}
            className="tab"
            scroll={false}
          >
            {split.label}
          </Link>
        ))}
        <SplitMenu
          options={moreSplits.map((split) => ({
            label: split.label,
            href: `${path}${viewQuery({ ...state, split: split.value })}`,
            active: state.split === split.value,
          }))}
        />
      </Tabs>

      {read.status === "failed" ? (
        <ReadFailure
          read={read}
          what={`${view.label.toLowerCase()} over time`}
          clear={clearFiltersHref(path, state)}
          className="min-h-60"
        />
      ) : !hasObservations(
          view,
          readyValue(stats)?.data.sessions.value,
          !isQuiet(read.value.series),
        ) ? (
        <EmptyState
          title={`No ${view.label.toLowerCase()} in this range`}
          description={
            hasFilters(state)
              ? "Remove a filter or widen the time range to see traffic."
              : "Once the site sends events they show up here."
          }
          illustration={hasFilters(state) ? <SearchIllustration /> : <ChartIllustration />}
        >
          {hasFilters(state) ? (
            <Link href={clearFiltersHref(path, state)} className="ghost-button">
              Clear filters
            </Link>
          ) : (
            <a href={`${siteUrl()}/docs/getting-started/quick-start`} className="solid-button">
              Install the SDK
            </a>
          )}
        </EmptyState>
      ) : (
        <>
          <ul className="legend" aria-label="Legend">
            <li className="legend-cell">
              <span className="flex items-center gap-1.5 text-xs text-muted">
                {state.split === null ? (
                  <span className="size-2 rounded-full bg-(--series-1)" />
                ) : null}
                Total {view.label.toLowerCase()}
              </span>
              <span className="flex items-baseline gap-2">
                <span className="metric-value">
                  {total === null ? "–" : formatMetric(total, view.format)}
                </span>
                <ChangeBadge change={change} lowerIsBetter={view.lowerIsBetter} />
              </span>
            </li>
            {read.value.previous.some((point) => point.value) ? (
              <li className="legend-cell self-end">
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <span className="h-0 w-3 border-t border-dashed border-muted" />
                  {state.comparison ? "Previous year" : "Previous period"}
                </span>
              </li>
            ) : null}
            {state.split !== null
              ? read.value.series.map((entry, order) => {
                  const value = read.value.totals[order] ?? null;
                  return (
                    <li key={entry.label} className="legend-cell">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: `var(--series-${order + 1})` }}
                        />
                        <span className="truncate">{entry.label}</span>
                      </span>
                      {value !== null ? (
                        <span className="metric-value">{formatMetric(value, view.format)}</span>
                      ) : null}
                    </li>
                  );
                })
              : null}
          </ul>
          {read.value.series.length === 0 ? (
            <EmptyState
              title="No data in this range"
              description="Widen the time range to see the series."
              illustration={<ChartIllustration />}
            />
          ) : (
            <SeriesChart
              comparisonLabel={state.comparison ? "Previous year" : "Previous period"}
              onBucket={
                session.user && session.role !== "viewer" && range
                  ? (bucket) => setSelection({ bucket, key: selectionKey })
                  : undefined
              }
              series={read.value.series}
              format={view.format}
              interval={read.value.interval}
              previous={read.value.previous}
              label={view.label}
              annotations={readyValue(annotations)?.data ?? []}
              project={project}
              editable={editable}
              anomalies={anomalies.list}
              anomalyMetric={anomalies.metric}
              activeAnomaly={anomalies.shown?.id ?? null}
              onAnomaly={anomalies.select}
            />
          )}
          {selected && range ? (
            <div className="flex flex-wrap gap-3 text-sm">
              <span>Visitors · {selected.slice(0, 16).replace("T", " ")} UTC</span>
              {read.value.series.map((entry) => {
                const start = Date.parse(selected);
                const end = start + (read.value.interval === "hour" ? 3600000 : 86400000);
                const next =
                  state.split && entry.filterValue
                    ? withFilter(state, state.split, entry.filterValue)
                    : state;
                const bucketRange = {
                  from: new Date(Math.max(start, Date.parse(range.from))).toISOString(),
                  to: new Date(Math.min(end, Date.parse(range.to))).toISOString(),
                };
                return (
                  <Link
                    key={entry.label}
                    className="text-link underline"
                    href={`/projects/${encodeURIComponent(project)}/visitors${viewQuery({ ...next, range: bucketRange })}`}
                  >
                    {state.split ? entry.label : "View visitors and sessions"}
                  </Link>
                );
              })}
              <button className="ghost-button" onClick={() => setSelection(null)}>
                Close
              </button>
            </div>
          ) : null}
          {shown === null ? null : (
            <AnomalyPanel
              anomaly={shown}
              admin={editable}
              onFilter={anomalies.filter}
              onDismiss={() => anomalies.dismiss(shown)}
              onRestore={() => anomalies.restore(shown)}
              onClose={anomalies.close}
            />
          )}
        </>
      )}
    </section>
  );
}
