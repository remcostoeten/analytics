import type {
  BreakdownResponse,
  BreakdownRow,
  RealtimeResponse,
  StatsResponse,
  TimeseriesResponse,
} from "@spoar/contract";
import { findDimension, invalid } from "@spoar/engine";
import type { EngineError, EngineReply, Metric, ReadScope, ReadStore } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import {
  isoRange,
  nextCursor,
  previousRange,
  readFilters,
  readInterval,
  readMetric,
  readMetrics,
  readPage,
  readRange,
  readEnvironment,
  readTraffic,
} from "./params";
import type { Scoped } from "./params";
import { round } from "../../lib/numbers";

export type ReadScoped = Scoped<ReadScope, { echo: { [name: string]: string } }>;

const realtimeMs = 5 * 60 * 1000;
const responseKeys: { [name: string]: string } = {
  bounce_rate: "bounceRate",
  session_duration: "sessionDurationMs",
  pages_per_session: "pagesPerSession",
  time_on_page: "avgTimeMs",
  scroll_depth: "scrollDepth",
  conversion_rate: "conversionRate",
};
const defaultMetrics: { [dimension: string]: string[] } = {
  page: ["visitors", "pageviews", "bounce_rate", "time_on_page"],
};

function compared(value: number, previous: number) {
  return {
    value,
    previous,
    change: previous === 0 ? null : round((value - previous) / previous, 3),
  };
}

function convertible(metrics: Metric[], scope: ReadScope): Result<null, EngineError> {
  const wanted = metrics.some(
    (metric) => metric.kind === "built-in" && metric.name === "conversion_rate",
  );
  const defined = scope.filters.some(
    (filter) => filter.dimension.name === "event" && !filter.exclude,
  );
  return wanted && !defined
    ? invalid("conversion_rate needs filter[event] for the conversion")
    : ok(null);
}

function metricKey(metric: Metric) {
  return metric.kind === "built-in" ? (responseKeys[metric.name] ?? metric.name) : metric.name;
}

function metricValue(metric: Metric, value: number) {
  if (metric.kind !== "built-in") return round(value, 2);
  if (metric.name === "bounce_rate") return round(value, 3);
  if (metric.name === "pages_per_session") return round(value, 2);
  if (metric.name === "scroll_depth" || metric.name === "conversion_rate") return round(value, 3);
  return Math.round(value);
}

/**
 * @name readScope
 * @description Reads the shared query parameters (range, traffic, filters) into the scope every
 * read uses, or a `VALIDATION_FAILED` error naming the bad parameter.
 *
 * @example
 * readScope(new URL(request.url).searchParams, ["remcostoeten.nl"], new Date());
 */
export function readScope(
  params: URLSearchParams,
  projectIds: string[],
  now: Date,
): Result<ReadScoped, EngineError> {
  const range = readRange(params, now);
  if (!range.ok) return range;
  const traffic = readTraffic(params);
  if (!traffic.ok) return traffic;
  const environment = readEnvironment(params);
  if (!environment.ok) return environment;
  const filters = readFilters(params);
  if (!filters.ok) return filters;
  return ok({
    scope: {
      projectIds,
      ...range.value,
      traffic: traffic.value,
      environment: environment.value,
      filters: filters.value.filters,
    },
    range: range.value,
    echo: filters.value.echo,
  });
}

/**
 * @name stats
 * @description Headline numbers for the range, each with the previous range of the same length
 * and the relative change, null when the previous value is zero.
 *
 * @example
 * await stats(store, scoped);
 */
export async function stats(
  store: ReadStore,
  scoped: ReadScoped,
  params?: URLSearchParams,
): EngineReply<StatsResponse> {
  const before = previousRange(scoped.range, params?.get("baseline"));
  const [current, previous] = await Promise.all([
    store.headline(scoped.scope),
    store.headline({ ...scoped.scope, ...before }),
  ]);
  if (!current.ok) return current;
  if (!previous.ok) return previous;
  const now = current.value;
  const then = previous.value;
  return ok({
    data: {
      visitors: compared(now.visitors, then.visitors),
      sessions: compared(now.sessions, then.sessions),
      pageviews: compared(now.pageviews, then.pageviews),
      pagesPerSession: compared(now.pagesPerSession, then.pagesPerSession),
      bounceRate: compared(now.bounceRate, then.bounceRate),
      sessionDurationMs: compared(now.sessionDurationMs, then.sessionDurationMs),
    },
    range: isoRange(scoped.range),
    previousRange: isoRange(before),
    traffic: scoped.scope.traffic,
    environment: scoped.scope.environment,
    filters: scoped.echo,
  });
}

/**
 * @name timeseries
 * @description One metric per hour, day, week or month across the range, with empty buckets as
 * zero, and with `compare=previous` the previous range's value in each bucket.
 *
 * @example
 * await timeseries(store, scoped, params);
 */
export async function timeseries(
  store: ReadStore,
  scoped: ReadScoped,
  params: URLSearchParams,
): EngineReply<TimeseriesResponse> {
  const name = params.get("metric");
  if (!name) return invalid("metric is required");
  const metric = readMetric(name);
  if (!metric.ok) return metric;
  const ready = convertible([metric.value], scoped.scope);
  if (!ready.ok) return ready;
  const interval = readInterval(params, scoped.range);
  if (!interval.ok) return interval;
  const current = await store.timeseries(scoped.scope, metric.value, interval.value);
  if (!current.ok) return current;
  const shared = {
    metric: name,
    interval: interval.value,
    range: isoRange(scoped.range),
    traffic: scoped.scope.traffic,
    environment: scoped.scope.environment,
    filters: scoped.echo,
  };
  const points = current.value.map((point) => ({
    bucket: point.bucket.toISOString(),
    value: point.value,
  }));
  if (params.get("compare") !== "previous" && params.get("baseline") !== "year")
    return ok({ data: points, ...shared });
  const before = previousRange(scoped.range, params.get("baseline"));
  const previous = await store.timeseries(
    { ...scoped.scope, ...before },
    metric.value,
    interval.value,
  );
  if (!previous.ok) return previous;
  return ok({
    data: points.map((point, index) => ({ ...point, previous: previous.value[index]?.value ?? 0 })),
    previousRange: isoRange(before),
    ...shared,
  });
}

/**
 * @name breakdown
 * @description The top values of one dimension with the requested metrics (default visitors and
 * pageviews, plus bounce rate and time on page for `page`) and each value's share of the range's
 * visitors, paged with a cursor.
 *
 * @example
 * await breakdown(store, scoped, "page", params);
 */
export async function breakdown(
  store: ReadStore,
  scoped: ReadScoped,
  name: string,
  params: URLSearchParams,
): EngineReply<BreakdownResponse> {
  const dimension = findDimension(name);
  if (!dimension) return invalid(`Unknown dimension ${name}`);
  const metrics = readMetrics(
    params.get("metrics"),
    defaultMetrics[name] ?? ["visitors", "pageviews"],
  );
  if (!metrics.ok) return metrics;
  const ready = convertible(metrics.value, scoped.scope);
  if (!ready.ok) return ready;
  const page = readPage(params);
  if (!page.ok) return page;
  const series = params.get("series");
  const changes = params.get("changes");
  const interval = readInterval(new URLSearchParams(), scoped.range);
  if (!interval.ok) return interval;
  if (
    series &&
    (changes ||
      page.value.limit > 20 ||
      scoped.range.to.getTime() - scoped.range.from.getTime() > 367 * 86400000)
  )
    return invalid("Series support up to 20 rows and 367 days without changes");
  const metric = readMetric(series ?? "visitors");
  if (!metric.ok) return metric;
  const report = series
    ? { series: metric.value, interval: interval.value }
    : changes
      ? { before: { ...scoped.scope, ...previousRange(scoped.range, changes) } }
      : undefined;
  const found = await store.breakdown(scoped.scope, dimension, metrics.value, page.value, report);
  if (!found.ok) return found;
  const { rows, total, scopeVisitors } = found.value;
  return ok({
    interval: series ? interval.value : undefined,
    data: rows.map((row) => {
      const result: BreakdownRow = {
        value: row.value,
        ...Object.fromEntries(
          metrics.value.map((metric, index) => [
            metricKey(metric),
            metricValue(metric, row.metrics[index] ?? 0),
          ]),
        ),
        share: scopeVisitors > 0 ? round(row.visitors / scopeVisitors, 3) : 0,
      };
      if (row.previous !== undefined) result.previous = row.previous;
      if (row.points)
        result.points = row.points.map((point) => ({
          bucket: point.bucket.toISOString(),
          value: point.value,
        }));
      return result;
    }),
    dimension: name,
    total,
    nextCursor: nextCursor(page.value.offset, rows.length, total),
    range: isoRange(scoped.range),
    traffic: scoped.scope.traffic,
    environment: scoped.scope.environment,
    filters: scoped.echo,
  });
}

/**
 * @name realtime
 * @description Human visitors and pageviews in the last five minutes, with the top pages and
 * countries.
 *
 * @example
 * await realtime(store, ["remcostoeten.nl"], new Date());
 */
export async function realtime(
  store: ReadStore,
  projectIds: string[],
  now: Date,
): EngineReply<RealtimeResponse> {
  const from = new Date(now.getTime() - realtimeMs);
  const found = await store.realtime(projectIds, from, now);
  if (!found.ok) return found;
  return ok({
    data: {
      visitors: found.value.visitors,
      pageviewsPerMinute: round(found.value.pageviews / 5, 1),
      pages: found.value.pages,
      countries: found.value.countries,
    },
    window: { from: from.toISOString(), to: now.toISOString() },
  });
}
