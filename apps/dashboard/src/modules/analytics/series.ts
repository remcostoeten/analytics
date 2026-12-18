import type { AllScope, ClientError, ProjectScope } from "@spoar/client";
import type { BreakdownResponse, TimeseriesResponse } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import type { ChartSeries } from "./components/series-chart";
import type { MetricView } from "./metrics";
import type { FilterDimension, ViewFilters } from "./view-state";

export type SplitSeries = { value: string; total: Nullable<number>; series: TimeseriesResponse };

/**
 * @name isQuiet
 * @description Whether every point of every chart series is empty or zero, so the chart shows its
 * empty state instead of a flat line.
 *
 * @example
 * isQuiet([{ label: "Visitors", points: [{ bucket: "2026-10-01", value: 0 }] }]); // true
 */
export function isQuiet(series: readonly ChartSeries[]) {
  return series.every((entry) => entry.points.every((point) => !point.value));
}

/**
 * @name readSplitSeries
 * @description One series per top value of a dimension, for the summary chart's split view. Empty
 * values are skipped, because the API cannot filter on them.
 *
 * @example
 * const split = await readSplitSeries(scope, metricView("visitors"), "country", 5);
 */
export async function readSplitSeries(
  scope: ProjectScope,
  view: MetricView,
  dimension: FilterDimension,
  limit: number,
): Promise<Result<SplitSeries[], ClientError>> {
  const top = await scope.breakdown(dimension, { limit, metrics: [view.count] });
  if (!top.ok) return top;
  const rows = top.value.data.filter((row) => row.value !== "");
  const series = await Promise.all(
    rows.map(async (row) => {
      const filter: ViewFilters = {};
      filter[dimension] = row.value;
      const read = await scope.where(filter).timeseries(view.series);
      const total = row[view.count] ?? null;
      return read.ok ? ok({ value: row.value, total, series: read.value }) : err(read.error);
    }),
  );
  const failed = series.find((entry) => !entry.ok);
  if (failed && !failed.ok) return err(failed.error);
  return ok(series.flatMap((entry) => (entry.ok ? [entry.value] : [])));
}

/**
 * @name readTopList
 * @description The top values of one dimension, ranked by the metric's count, on a project scope
 * or on the combined scope across every project.
 *
 * @example
 * const pages = await readTopList(scope, "page", "visitors", 5);
 */
export async function readTopList(
  scope: Pick<AllScope, "breakdown">,
  dimension: FilterDimension,
  count: MetricView["count"],
  limit: number,
): Promise<Result<BreakdownResponse, ClientError>> {
  return scope.breakdown(dimension, { limit, metrics: [count] });
}
