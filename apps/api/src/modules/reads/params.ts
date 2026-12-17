import {
  builtInMetrics,
  Environment,
  ExportFormat,
  Interval,
  isOneOf,
  TrafficFilter,
} from "@spoar/contract";
import type { Choices } from "@spoar/contract";
import { findDimension, invalid } from "@spoar/engine";
import type { Counted, EngineError, Metric, Offset, Range, ReadFilter } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import { exportPageSize } from "./export";

export type { Range };

export type Scoped<Scope, Extra = Record<never, never>> = { scope: Scope; range: Range } & Extra;

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
const periods = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 } as const;
const builtIns = new Set<string>(builtInMetrics);
// A filter parameter such as filter[country] or filter[prop:plan].
const filterParameter = /^filter\[([^\]]+)\]$/;
// A custom metric such as sum:prop.revenue or avg:prop.duration.
const customMetric = /^(sum|avg):prop\.([\w.-]{1,64})$/;
const earliest = new Date("2020-01-01T00:00:00.000Z");
export const maxLimit = 100;
const defaultLimit = 20;
const isExportFormat = isOneOf(ExportFormat);

function isBuiltIn(name: string): name is (typeof builtInMetrics)[number] {
  return builtIns.has(name);
}

function startOfHour(at: Date) {
  return new Date(Math.floor(at.getTime() / hourMs) * hourMs);
}

/**
 * @name readRange
 * @description The range a read covers: `from` and `to` when both are given, otherwise the
 * `period` (default `30d`) ending at the start of the current UTC hour, so today's traffic is
 * included and every caller in the same hour shares one window. `all` starts at 2020-01-01.
 *
 * @example
 * readRange(url.searchParams, new Date()); // the 30 days up to the start of this hour
 */
export function readRange(params: URLSearchParams, now: Date): Result<Range, EngineError> {
  const from = params.get("from");
  const to = params.get("to");
  if (from || to) {
    if (!from || !to) return invalid("Send both from and to, or neither");
    const range = { from: new Date(from), to: new Date(to) };
    if (Number.isNaN(range.from.getTime()) || Number.isNaN(range.to.getTime())) {
      return invalid("from and to must be ISO 8601 timestamps");
    }
    return range.from < range.to ? ok(range) : invalid("from must be before to");
  }
  const period = params.get("period") ?? "30d";
  const end = startOfHour(now);
  if (period === "24h") return ok({ from: new Date(end.getTime() - dayMs), to: end });
  if (period === "all") return ok({ from: earliest, to: end });
  if (period === "12mo") {
    const start = new Date(end);
    start.setUTCFullYear(start.getUTCFullYear() - 1);
    return ok({ from: start, to: end });
  }
  const days = periods[period as keyof typeof periods];
  if (!days) return invalid(`Unknown period ${period}`);
  return ok({ from: new Date(end.getTime() - days * dayMs), to: end });
}

/**
 * @name previousRange
 * @description The range of the same length just before this one, for comparisons.
 *
 * @example
 * previousRange({ from, to });
 */
export function previousRange(range: Range): Range {
  const length = range.to.getTime() - range.from.getTime();
  return { from: new Date(range.from.getTime() - length), to: range.from };
}

/**
 * @name readTraffic
 * @description The `traffic` parameter, `human` by default.
 *
 * @example
 * readTraffic(params); // ok("human")
 */
export function readTraffic(params: URLSearchParams): Result<TrafficFilter, EngineError> {
  return readChoice(
    params,
    "traffic",
    TrafficFilter,
    "human",
    (traffic) => `Unknown traffic ${traffic}`,
  );
}

/**
 * @name readEnvironment
 * @description The `environment` parameter: `production` (the default) leaves preview
 * deployments out, `preview` keeps only them, `all` keeps both.
 *
 * @example
 * readEnvironment(params); // ok("production")
 */
export function readEnvironment(params: URLSearchParams): Result<Environment, EngineError> {
  return readChoice(
    params,
    "environment",
    Environment,
    "production",
    () => "environment must be production, preview or all",
  );
}

/**
 * @name readFilters
 * @description Every `filter[<dimension>]=value` parameter, with `!value` meaning exclude. An
 * unknown dimension is `VALIDATION_FAILED`. Also returns the filters as sent, for the response.
 *
 * @example
 * readFilters(new URLSearchParams("filter[country]=NL&filter[page]=!/admin"));
 */
export function readFilters(
  params: URLSearchParams,
): Result<{ filters: ReadFilter[]; echo: { [name: string]: string } }, EngineError> {
  const filters: ReadFilter[] = [];
  const echo: { [name: string]: string } = {};
  for (const [name, raw] of params) {
    const match = filterParameter.exec(name);
    if (!match?.[1]) continue;
    const dimension = findDimension(match[1]);
    if (!dimension) return invalid(`Unknown filter dimension ${match[1]}`);
    const exclude = raw.startsWith("!");
    filters.push({ dimension, value: exclude ? raw.slice(1) : raw, exclude });
    echo[match[1]] = raw;
  }
  return ok({ filters, echo });
}

/**
 * @name readMetric
 * @description One metric name: a built-in such as `visitors` or `bounce_rate`, or
 * `sum:prop.<key>` and `avg:prop.<key>` for numeric props.
 *
 * @example
 * readMetric("sum:prop.revenue");
 */
export function readMetric(name: string): Result<Metric, EngineError> {
  if (isBuiltIn(name)) return ok({ kind: "built-in", name });
  const custom = customMetric.exec(name);
  if (custom?.[1] && custom[2]) {
    return ok({ kind: custom[1] === "sum" ? "sum" : "avg", name, key: custom[2] });
  }
  return invalid(`Unknown metric ${name}`);
}

/**
 * @name readMetrics
 * @description A comma-separated `metrics` list, or the given defaults.
 *
 * @example
 * readMetrics("visitors,sum:prop.revenue", ["visitors"]);
 */
export function readMetrics(
  list: string | null,
  defaults: string[],
): Result<Metric[], EngineError> {
  const metrics: Metric[] = [];
  for (const name of list ? list.split(",") : defaults) {
    const metric = readMetric(name.trim());
    if (!metric.ok) return metric;
    metrics.push(metric.value);
  }
  return metrics.length > 0 ? ok(metrics) : invalid("metrics is empty");
}

/**
 * @name readInterval
 * @description The timeseries `interval`: `hour` for a 24-hour range by default, `day` otherwise.
 *
 * @example
 * readInterval(params, range);
 */
export function readInterval(params: URLSearchParams, range: Range): Result<Interval, EngineError> {
  const fallback = range.to.getTime() - range.from.getTime() <= dayMs ? "hour" : "day";
  return readChoice(
    params,
    "interval",
    Interval,
    fallback,
    (interval) => `Unknown interval ${interval}`,
  );
}

/**
 * @name limitCap
 * @description The largest `limit` a list accepts: 100 for a page, and the export page size when
 * the request is a `format=csv|json|sql` download.
 *
 * @example
 * limitCap(new URLSearchParams("format=csv")); // 1000
 */
export function limitCap(params: URLSearchParams): number {
  return isExportFormat(params.get("format") ?? "") ? exportPageSize : maxLimit;
}

/**
 * @name readPage
 * @description `limit` (1 to 100, default 20) and the offset in an opaque `cursor`.
 *
 * @example
 * readPage(params); // ok({ limit: 20, offset: 0 })
 */
export function readPage(params: URLSearchParams): Result<Offset, EngineError> {
  const limit = Number(params.get("limit") ?? defaultLimit);
  const cap = limitCap(params);
  if (!Number.isInteger(limit) || limit < 1 || limit > cap) {
    return invalid(`limit must be a whole number from 1 to ${cap}`);
  }
  const cursor = params.get("cursor");
  if (!cursor) return ok({ limit, offset: 0 });
  try {
    const decoded: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const offset =
      typeof decoded === "object" && decoded !== null && "o" in decoded ? decoded.o : null;
    if (typeof offset === "number" && Number.isInteger(offset) && offset >= 0)
      return ok({ limit, offset });
  } catch {
    return invalid("cursor is not valid");
  }
  return invalid("cursor is not valid");
}

/**
 * @name nextCursor
 * @description The cursor for the page after this one, or null on the last page.
 *
 * @example
 * nextCursor(0, 3, 64); // "eyJvIjozfQ"
 */
export function nextCursor(offset: number, count: number, total: number): string | null {
  const next = offset + count;
  return next < total ? Buffer.from(JSON.stringify({ o: next })).toString("base64url") : null;
}

/**
 * @name readChoice
 * @description One query parameter that must be a value of a finite set built with `oneOf`, or
 * the fallback when it is missing. Any other value is `VALIDATION_FAILED` with the message built
 * from the value that was sent.
 *
 * @example
 * readChoice(params, "group", SpeedGroup, "route", (group) => `Unknown group ${group}`);
 */
export function readChoice<Value extends string, Fallback extends Value | null>(
  params: URLSearchParams,
  name: string,
  schema: Choices<Value>,
  fallback: Fallback,
  message: (value: string) => string,
): Result<Value | Fallback, EngineError> {
  const value = params.get(name);
  if (value === null) return ok(fallback);
  return isOneOf(schema)(value) ? ok(value) : invalid(message(value));
}

/**
 * @name pageOut
 * @description The `{ data, nextCursor }` answer of a list route: each row of a counted page in
 * its response shape, and the cursor for the page after it.
 *
 * @example
 * return ok(pageOut(page.value, listed.value, shapeIssue));
 */
export function pageOut<Row, Shaped>(
  page: Offset,
  found: Counted<Row>,
  shape: (row: Row) => Shaped,
): { data: Shaped[]; nextCursor: string | null } {
  return {
    data: found.rows.map((row) => shape(row)),
    nextCursor: nextCursor(page.offset, found.rows.length, found.total),
  };
}

/**
 * @name isoRange
 * @description A range as ISO timestamps, the way responses echo it.
 *
 * @example
 * isoRange({ from, to }); // { from: "2026-01-01T00:00:00.000Z", to: "2026-01-31T00:00:00.000Z" }
 */
export function isoRange(range: Range) {
  return { from: range.from.toISOString(), to: range.to.toISOString() };
}
