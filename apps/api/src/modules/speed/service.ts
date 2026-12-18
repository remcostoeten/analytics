import {
  isOneOf,
  Percentile,
  SpeedDevice,
  SpeedGroup,
  SpeedInterval,
  VitalMetric,
} from "@spoar/contract";
import type {
  SpeedElementList,
  SpeedResponse,
  SpeedRouteList,
  SpeedTimeseries,
} from "@spoar/contract";
import {
  experienceScore,
  invalid,
  metricScore,
  rawVitalsFrom,
  scoreRating,
  vitalRating,
} from "@spoar/engine";
import type { EngineError, EngineReply, SpeedScope, SpeedStore, VitalStat } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import {
  isoRange,
  pageOut,
  nextCursor,
  readChoice,
  readEnvironment,
  readPage,
  readRange,
} from "../reads/params";
import type { Scoped } from "../reads/params";
import { dayMs } from "../../lib/days";
import { round } from "../../lib/numbers";

export type SpeedScoped = Scoped<SpeedScope, { percentile: Percentile }>;

const isVital = isOneOf(VitalMetric);
const maxHourlyMs = 7 * dayMs;
const defaultShare = 0.005;
const percentiles = new Set<number>(Percentile.anyOf.map((literal) => literal.const));
const filterNames: { [name: string]: "route" | "path" | "country" } = {
  "filter[route]": "route",
  "filter[page]": "path",
  "filter[country]": "country",
};

export const minSamples = 20;

function isPercentile(value: number): value is Percentile {
  return percentiles.has(value);
}

/**
 * @name vitalDigits
 * @description The decimals a vital is shown with: three for CLS, none for the timings.
 *
 * @example
 * round(0.12345, vitalDigits("cls")); // 0.123
 */
export function vitalDigits(metric: VitalMetric) {
  return metric === "cls" ? 3 : 0;
}

function roundVital(value: number, metric: VitalMetric) {
  return round(value, vitalDigits(metric));
}

function share(part: number, whole: number) {
  return whole > 0 ? round(part / whole, 2) : 0;
}

/**
 * @name readSpeedScope
 * @description The speed parameters: the date range, `device` (`mobile`, which includes tablets,
 * `desktop` or `all`, the default), `environment` (`production`, the default, `preview` or
 * `all`), `percentile` (50, 75, 90, 95 or 99, default 75), `release` and the `filter[route]`,
 * `filter[page]` and `filter[country]` filters; other filters answer 400. A `release` reads raw
 * samples only, since the daily rollup has no release.
 *
 * @example
 * readSpeedScope(params, ["remcostoeten.nl"], new Date());
 */
export function readSpeedScope(
  params: URLSearchParams,
  projectIds: string[],
  now: Date,
): Result<SpeedScoped, EngineError> {
  const range = readRange(params, now);
  if (!range.ok) return range;
  const device = readChoice(
    params,
    "device",
    SpeedDevice,
    "all",
    (value) => `Unknown device ${value}`,
  );
  if (!device.ok) return device;
  const environment = readEnvironment(params);
  if (!environment.ok) return environment;
  const percentile = Number(params.get("percentile") ?? 75);
  if (!isPercentile(percentile)) return invalid("percentile must be 50, 75, 90, 95 or 99");
  const release = params.get("release");
  if (release !== null && release.length === 0) return invalid("release must not be empty");
  const filters: { route: string | null; path: string | null; country: string | null } = {
    route: null,
    path: null,
    country: null,
  };
  for (const [key, value] of params) {
    if (!key.startsWith("filter[")) continue;
    const field = filterNames[key];
    if (!field) return invalid(`${key} is not available for speed`);
    filters[field] = value;
  }
  return ok({
    scope: {
      projectIds,
      ...range.value,
      device: device.value,
      environment: environment.value,
      ...filters,
      release,
      rawFrom: rawVitalsFrom(now),
    },
    range: range.value,
    percentile,
  });
}

function summarize(stat: VitalStat | undefined, metric: VitalMetric) {
  const samples = stat?.samples ?? 0;
  const enough = stat !== undefined && samples >= minSamples;
  const value = enough ? roundVital(stat.value, metric) : null;
  return {
    value,
    rating: value === null ? null : vitalRating(metric, value),
    score: value === null ? null : metricScore(metric, value),
    samples,
    shares: {
      good: share(stat?.good ?? 0, samples),
      needsImprovement: share(stat?.needsImprovement ?? 0, samples),
      poor: share(stat?.poor ?? 0, samples),
    },
  };
}

/**
 * @name speedSummary
 * @description The Real Experience Score and, per metric, the chosen percentile, its rating and
 * score, and the good, needs-improvement and poor shares. Metrics under 20 samples show no value
 * and are left out of the score.
 *
 * @example
 * await speedSummary(store, scoped);
 */
export async function speedSummary(
  store: SpeedStore,
  scoped: SpeedScoped,
): EngineReply<SpeedResponse> {
  const found = await store.summary(scoped.scope, scoped.percentile);
  if (!found.ok) return found;
  const stats = new Map(found.value.map((stat) => [stat.metric, stat]));
  const metrics = {
    lcp: summarize(stats.get("lcp"), "lcp"),
    inp: summarize(stats.get("inp"), "inp"),
    cls: summarize(stats.get("cls"), "cls"),
    fcp: summarize(stats.get("fcp"), "fcp"),
    ttfb: summarize(stats.get("ttfb"), "ttfb"),
  };
  const score = experienceScore({
    lcp: metrics.lcp.score,
    inp: metrics.inp.score,
    cls: metrics.cls.score,
    fcp: metrics.fcp.score,
  });
  return ok({
    data: {
      score,
      rating: score === null ? null : scoreRating(score),
      samples: Math.max(0, ...found.value.map((stat) => stat.samples)),
      metrics,
    },
    percentile: scoped.percentile,
    device: scoped.scope.device,
    environment: scoped.scope.environment,
    range: isoRange(scoped.range),
    traffic: "human",
  });
}

/**
 * @name speedTimeseries
 * @description One metric's percentile per UTC hour or day (`interval`, default `day`), null in
 * buckets under 20 samples. Hourly series cover at most 7 days and only the raw retention window.
 *
 * @example
 * await speedTimeseries(store, scoped, params);
 */
export async function speedTimeseries(
  store: SpeedStore,
  scoped: SpeedScoped,
  params: URLSearchParams,
): EngineReply<SpeedTimeseries> {
  const metric = params.get("metric");
  if (!metric || !isVital(metric)) return invalid("metric must be lcp, inp, cls, fcp or ttfb");
  const chosen = readChoice(
    params,
    "interval",
    SpeedInterval,
    "day",
    () => "interval must be hour or day",
  );
  if (!chosen.ok) return chosen;
  const interval = chosen.value;
  const span = scoped.range.to.getTime() - scoped.range.from.getTime();
  if (interval === "hour" && span > maxHourlyMs) {
    return invalid("interval=hour covers at most 7 days");
  }
  const found = await store.series(scoped.scope, scoped.percentile, metric, interval);
  if (!found.ok) return found;
  return ok({
    data: found.value.map((point) => ({
      bucket: point.bucket.toISOString(),
      value:
        point.value !== null && point.samples >= minSamples
          ? roundVital(point.value, metric)
          : null,
      samples: point.samples,
    })),
    metric,
    percentile: scoped.percentile,
    device: scoped.scope.device,
    environment: scoped.scope.environment,
    interval,
    range: isoRange(scoped.range),
  });
}

/**
 * @name speedRoutes
 * @description Every route, or every path with `group=path`, with its score and metric values,
 * worst score first, entries without a score last; values under 20 samples are null. Entries
 * with under `minShare` of the samples (default 0.005, so 0.5%) are left out; `minShare=0`
 * keeps them all.
 *
 * @example
 * await speedRoutes(store, scoped, params);
 */
export async function speedRoutes(
  store: SpeedStore,
  scoped: SpeedScoped,
  params: URLSearchParams,
): EngineReply<SpeedRouteList> {
  const page = readPage(params);
  if (!page.ok) return page;
  const group = readChoice(
    params,
    "group",
    SpeedGroup,
    "route",
    () => "group must be route or path",
  );
  if (!group.ok) return group;
  const minShare = Number(params.get("minShare") ?? defaultShare);
  if (!Number.isFinite(minShare) || minShare < 0 || minShare > 1) {
    return invalid("minShare must be a number from 0 to 1");
  }
  const found = await store.routes(scoped.scope, scoped.percentile, group.value);
  if (!found.ok) return found;
  const byRoute = new Map<string, Map<VitalMetric, { samples: number; value: number }>>();
  for (const stat of found.value) {
    const metrics = byRoute.get(stat.route) ?? new Map();
    metrics.set(stat.metric, { samples: stat.samples, value: stat.value });
    byRoute.set(stat.route, metrics);
  }
  const rows = [...byRoute.entries()].map(([route, metrics]) => {
    function value(metric: VitalMetric) {
      const stat = metrics.get(metric);
      return stat && stat.samples >= minSamples ? roundVital(stat.value, metric) : null;
    }
    function scored(metric: VitalMetric) {
      const shown = value(metric);
      return shown === null ? null : metricScore(metric, shown);
    }
    return {
      route,
      score: experienceScore({
        lcp: scored("lcp"),
        inp: scored("inp"),
        cls: scored("cls"),
        fcp: scored("fcp"),
      }),
      samples: Math.max(0, ...[...metrics.values()].map((stat) => stat.samples)),
      lcp: value("lcp"),
      inp: value("inp"),
      cls: value("cls"),
      fcp: value("fcp"),
      ttfb: value("ttfb"),
    };
  });
  const total = rows.reduce((sum, row) => sum + row.samples, 0);
  const shown = rows.filter((row) => total === 0 || row.samples / total >= minShare);
  shown.sort(
    (left, right) =>
      (left.score ?? 101) - (right.score ?? 101) ||
      right.samples - left.samples ||
      left.route.localeCompare(right.route),
  );
  const slice = shown.slice(page.value.offset, page.value.offset + page.value.limit);
  return ok({ data: slice, nextCursor: nextCursor(page.value.offset, slice.length, shown.length) });
}

/**
 * @name speedElements
 * @description The selectors most often behind needs-improvement and poor values of one metric,
 * with the route and the chosen percentile of those values, each with at least 20 samples.
 *
 * @example
 * await speedElements(store, scoped, params);
 */
export async function speedElements(
  store: SpeedStore,
  scoped: SpeedScoped,
  params: URLSearchParams,
): EngineReply<SpeedElementList> {
  const metric = params.get("metric");
  if (!metric || !isVital(metric)) return invalid("metric must be lcp, inp, cls, fcp or ttfb");
  const page = readPage(params);
  if (!page.ok) return page;
  const found = await store.elements(
    scoped.scope,
    scoped.percentile,
    metric,
    minSamples,
    page.value,
  );
  if (!found.ok) return found;
  return ok({
    ...pageOut(page.value, found.value, (row) => ({
      ...row,
      value: roundVital(row.value, metric),
    })),
    metric,
  });
}
