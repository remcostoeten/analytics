import type { AllScope, ClientError, ProjectScope } from "@spoar/client";
import type { BreakdownResponse, TimeseriesResponse } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import type { ChartSeries } from "./components/series-chart";
import type { MetricView } from "./metrics";
import type { FilterDimension } from "./view-state";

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
 * @description One series per top value of a dimension, for the summary chart's split view.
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
  const top = await scope.breakdown(dimension, {
    limit,
    metrics: [view.count],
    series: view.series,
  });
  if (!top.ok) return top;
  const { range, traffic, environment, filters, interval } = top.value;
  return ok(
    top.value.data.map((row) => ({
      value: row.value,
      total: row[view.count] ?? null,
      series: {
        range,
        traffic,
        environment,
        filters,
        interval: interval ?? "day",
        metric: view.series,
        data: row.points ?? [],
      },
    })),
  );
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
  return scope.breakdown(dimension, {
    limit,
    metrics: count === "sessions" ? [count, "bounce_rate", "session_duration"] : [count],
  });
}
