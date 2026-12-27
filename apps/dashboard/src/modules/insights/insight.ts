import type { Client, ClientError, Metric, ProjectScope } from "@spoar/client";
import type {
  BreakdownResponse,
  Insight,
  InsightKind,
  InsightQuery,
  Interval,
  LifecycleResponse,
  PathsResponse,
  QueryResult,
  RetentionResponse,
  StickinessResponse,
  TimeseriesResponse,
} from "@spoar/contract";
import { err } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { viewQuery } from "../analytics/view-state";
import type { ViewState } from "../analytics/view-state";

export type InsightData =
  | { kind: "trend"; response: TimeseriesResponse }
  | { kind: "breakdown"; response: BreakdownResponse }
  | { kind: "paths"; response: PathsResponse }
  | { kind: "retention"; response: RetentionResponse }
  | { kind: "stickiness"; response: StickinessResponse }
  | { kind: "lifecycle"; response: LifecycleResponse }
  | { kind: "sql"; response: QueryResult };

export type Runnable = Pick<Insight, "kind" | "query" | "savedQuery">;

export const metricOptions = [
  { value: "visitors", label: "Visitors" },
  { value: "sessions", label: "Sessions" },
  { value: "pageviews", label: "Pageviews" },
  { value: "events", label: "Events" },
  { value: "bounce_rate", label: "Bounce rate" },
  { value: "session_duration", label: "Visit duration" },
  { value: "pages_per_session", label: "Pages per visit" },
  { value: "time_on_page", label: "Time on page" },
  { value: "scroll_depth", label: "Scroll depth" },
  { value: "conversion_rate", label: "Conversion rate" },
] as const satisfies readonly { value: Metric; label: string }[];

export const kindLabels: { [Kind in InsightKind]: string } = {
  trend: "Trend over time",
  breakdown: "Breakdown",
  paths: "Paths from a page",
  retention: "Retention",
  stickiness: "Stickiness",
  lifecycle: "Lifecycle",
  sql: "Saved SQL query",
};

const filterKey = /^filter\[(.+)\]$/;

/**
 * @name pageOverride
 * @description The shared date range, filters and segment of a board as query parameters, which
 * replace those an insight stored.
 *
 * @example
 * pageOverride(state); // { period: "7d", "filter[country]": "NL" }
 */
export function pageOverride(state: ViewState): InsightQuery {
  const override: InsightQuery = state.range
    ? { from: state.range.from, to: state.range.to }
    : { period: state.period };
  for (const [name, value] of new URLSearchParams(viewQuery(state))) {
    if (name in state.filters) override[`filter[${name}]`] = value;
  }
  if (state.segment) override.segment = state.segment;
  return override;
}

/**
 * @name mergedQuery
 * @description An insight's parameters with the board's on top; a board date range also drops the
 * insight's own `from`, `to` and `period`.
 *
 * @example
 * mergedQuery({ period: "30d", metric: "visitors" }, { period: "7d" });
 */
export function mergedQuery(query: InsightQuery, override: InsightQuery): InsightQuery {
  const ranged = "period" in override || "from" in override;
  const own = Object.entries(query).filter(
    ([name]) => !ranged || !["period", "from", "to"].includes(name),
  );
  return { ...Object.fromEntries(own), ...override };
}

const periods = ["24h", "7d", "30d", "90d", "12mo"] as const;
const intervals = ["day", "week", "month"] as const;
const traffics = ["human", "bots", "internal", "all"] as const;

function among<Value extends string>(list: readonly Value[], value: string | undefined) {
  return list.find((entry) => entry === value);
}

function scopeOfQuery(
  api: Client<ProjectID>,
  project: ProjectID,
  query: InsightQuery,
): ProjectScope {
  const filters: { [dimension: string]: string } = {};
  for (const [name, value] of Object.entries(query)) {
    const dimension = filterKey.exec(name)?.[1];
    if (dimension) filters[dimension] = value;
  }
  let scope = api.project(project);
  const period = among(periods, query.period);
  if (query.from && query.to) scope = scope.between(query.from, query.to);
  else scope = scope.period(period ?? "30d");
  const traffic = among(traffics, query.traffic);
  if (traffic) scope = scope.traffic(traffic);
  if (query.segment) scope = scope.segment(query.segment);
  return scope.where(filters);
}

function metricOf(name: string | undefined) {
  return metricOptions.find((metric) => metric.value === name)?.value ?? "visitors";
}

function intervalOf(name: string | undefined): Interval | undefined {
  return name === "hour" || name === "day" ? name : undefined;
}

function of<Kind extends InsightData["kind"], Response>(
  kind: Kind,
  result: Result<Response, ClientError>,
) {
  return result.ok ? { ok: true as const, value: { kind, response: result.value } } : result;
}

/**
 * @name runInsight
 * @description Calls the read an insight's kind names, with its query and the board's on top. A
 * saved SQL query is fetched and run over the query's range.
 *
 * @example
 * await runInsight(api, "skriuw", insight, {});
 */
export async function runInsight(
  api: Client<ProjectID>,
  project: ProjectID,
  insight: Runnable,
  override: InsightQuery,
): Promise<Result<InsightData, ClientError>> {
  const query = mergedQuery(insight.query, override);
  const scope = scopeOfQuery(api, project, query);
  if (insight.kind === "trend") {
    const options = { interval: intervalOf(query.interval) };
    return of("trend", await scope.timeseries(metricOf(query.metric), options));
  }
  if (insight.kind === "breakdown") {
    const metrics = [metricOf(query.metric)];
    const dimension = query.dimension ?? "page";
    // The API validated the dimension when the insight was saved.
    return of("breakdown", await scope.breakdown(dimension as "page", { metrics, limit: 10 }));
  }
  if (insight.kind === "paths") {
    const direction = query.direction === "previous" ? "previous" : "next";
    return of("paths", await scope.paths(query.page ?? "/", { direction, limit: 10 }));
  }
  if (insight.kind === "retention") {
    const interval = query.interval === "month" ? "month" : "week";
    return of("retention", await scope.retention({ interval }));
  }
  if (insight.kind === "stickiness") return of("stickiness", await scope.stickiness());
  if (insight.kind === "lifecycle") {
    const interval = among(intervals, query.interval) ?? "week";
    return of("lifecycle", await scope.lifecycle({ interval }));
  }
  if (!insight.savedQuery) {
    return err({
      code: "VALIDATION_FAILED",
      message: "The saved query is missing",
      status: null,
      details: null,
      requestId: null,
    });
  }
  const saved = await api.sql.get(insight.savedQuery);
  return saved.ok ? of("sql", await scope.query(saved.value.data.sql)) : saved;
}
