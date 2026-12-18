import type { ProjectScope } from "@spoar/client";
import type { Issue, Release, ReleaseComparison, ReleaseMetric } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { formatMetric } from "./format";
import type { MetricFormat } from "./metrics";
import { vitalViews } from "./speed";
import { viewQuery, withFilter } from "./view-state";
import type { SearchParams, ViewState } from "./view-state";

export type ReleasePair = { base: string | undefined; head: string | undefined };

export type DeltaTone = "good" | "bad" | "flat";

export type Better = "lower" | "higher" | "neither";

export type ReleaseValueFormat = MetricFormat | "rate";

export type ReleaseMetricRow = {
  key: string;
  label: string;
  format: ReleaseValueFormat;
  better: Better;
  metric: ReleaseMetric;
  samples: Nullable<{ base: number; head: number }>;
  missing: string;
};

const releasePageSize = 50;

const releaseIssueLimit = 100;

const notEnoughSamples = "not enough samples";

const counts = [
  { key: "visitors", label: "Visitors" },
  { key: "sessions", label: "Sessions" },
  { key: "pageviews", label: "Pageviews" },
] as const;

function single(value: string | string[] | undefined) {
  const first = Array.isArray(value) ? value[0] : value;
  return first ? first : undefined;
}

/**
 * @name readReleasePair
 * @description The two releases a comparison shows, read from the `base` and `head` search
 * params. A missing side is `undefined`, so the API picks the newest release for `head` and the
 * one before it for `base`.
 *
 * @example
 * readReleasePair({ head: "v1.4.0" }); // { base: undefined, head: "v1.4.0" }
 */
export function readReleasePair(params: SearchParams): ReleasePair {
  return { base: single(params.base), head: single(params.head) };
}

/**
 * @name releasesQuery
 * @description The releases of a project in the scope's range, newest first, one page at a time.
 *
 * @example
 * useReadOf(releasesQuery(scope, cursor));
 */
export function releasesQuery(scope: ProjectScope, cursor: string | undefined) {
  const options = { limit: releasePageSize, cursor };
  return { queryKey: scope.key("releases", options), queryFn: () => scope.releases(options) };
}

/**
 * @name compareReleasesQuery
 * @description The comparison of two releases, with the API's defaults for a missing side.
 *
 * @example
 * useReadOf(compareReleasesQuery(scope, { base: "v1.4.0", head: "4f2c9a1" }));
 */
export function compareReleasesQuery(scope: ProjectScope, pair: ReleasePair) {
  const options = { base: pair.base, head: pair.head };
  return {
    queryKey: scope.key("compareReleases", options),
    queryFn: () => scope.compareReleases(options),
  };
}

/**
 * @name releaseIssuesQuery
 * @description The most recently seen issues of every status, to pick out the ones a release
 * introduced with `newIssuesOf`. The issues route has no release filter, so this reads one page.
 *
 * @example
 * const issues = useReadOf(releaseIssuesQuery(scope));
 */
export function releaseIssuesQuery(scope: ProjectScope) {
  const options = { limit: releaseIssueLimit };
  return { queryKey: scope.key("issues", options), queryFn: () => scope.issues(options) };
}

/**
 * @name newIssuesOf
 * @description The issues first seen in a release.
 *
 * @example
 * newIssuesOf(issues, "4f2c9a1").map((issue) => issue.title);
 */
export function newIssuesOf(issues: readonly Issue[], release: string) {
  return issues.filter((issue) => issue.firstRelease === release);
}

/**
 * @name previousRelease
 * @description The release first seen just before the one at `index` in a newest-first list, or
 * `undefined` for the last row, where the API picks it.
 *
 * @example
 * previousRelease(releases, 0)?.name; // "v1.4.0"
 */
export function previousRelease(releases: readonly Release[], index: number) {
  return releases[index + 1];
}

/**
 * @name releaseQuery
 * @description The query string of the releases page for a comparison, keeping the period of the
 * view. Returns an empty string or one starting with `?`.
 *
 * @example
 * releaseQuery(state, { base: "v1.4.0", head: "4f2c9a1" }); // "?base=v1.4.0&head=4f2c9a1"
 */
export function releaseQuery(state: ViewState, pair: ReleasePair) {
  const query = new URLSearchParams(viewQuery({ ...state, filters: {} }));
  if (pair.base) query.set("base", pair.base);
  if (pair.head) query.set("head", pair.head);
  const text = query.toString();
  return text ? `?${text}` : "";
}

/**
 * @name releaseAnalyticsHref
 * @description The web analytics view of a project filtered on one release.
 *
 * @example
 * releaseAnalyticsHref("/projects/skriuw", state, "v1.4.0"); // "/projects/skriuw?release=v1.4.0"
 */
export function releaseAnalyticsHref(base: string, state: ViewState, release: string) {
  return `${base}${viewQuery(withFilter(state, "release", release))}`;
}

/**
 * @name deltaTone
 * @description Whether a change between two releases is good, bad or neither, given which
 * direction is better for the metric. `null` when there is no change to rate.
 *
 * @example
 * deltaTone(120, "lower"); // "bad"
 * deltaTone(-3, "higher"); // "bad"
 */
export function deltaTone(delta: Nullable<number>, better: Better): Nullable<DeltaTone> {
  if (delta === null) return null;
  if (delta === 0 || better === "neither") return "flat";
  return delta < 0 === (better === "lower") ? "good" : "bad";
}

/**
 * @name formatReleaseValue
 * @description One release value for display: counts with separators, the error rate per 1,000
 * pageviews, the score as a whole number and vitals in their own unit.
 *
 * @example
 * formatReleaseValue(6.44, "rate"); // "6.44 per 1k"
 */
export function formatReleaseValue(value: number, format: ReleaseValueFormat) {
  if (format === "rate") return `${value.toFixed(2)} per 1k`;
  return formatMetric(value, format);
}

/**
 * @name formatReleaseDelta
 * @description The change between two releases with its sign, plus the relative change when the
 * base is not zero.
 *
 * @example
 * formatReleaseDelta({ base: 2480, head: 2600, delta: 120, deltaPercent: 4.8 }, "millis");
 * // "+120 ms (+4.8%)"
 */
export function formatReleaseDelta(metric: ReleaseMetric, format: ReleaseValueFormat) {
  if (metric.delta === null) return null;
  const sign = metric.delta > 0 ? "+" : metric.delta < 0 ? "-" : "";
  const amount = `${sign}${formatReleaseValue(Math.abs(metric.delta), format)}`;
  if (metric.deltaPercent === null) return amount;
  const percentSign = metric.deltaPercent > 0 ? "+" : "";
  return `${amount} (${percentSign}${metric.deltaPercent}%)`;
}

/**
 * @name releaseMetricRows
 * @description The rows of a release comparison in display order: traffic, errors, the score and
 * each web vital, with which direction is better and what an empty value means.
 *
 * @example
 * releaseMetricRows(comparison.data).map((row) => row.label);
 */
export function releaseMetricRows(data: ReleaseComparison["data"]): ReleaseMetricRow[] {
  const { metrics } = data;
  return [
    ...counts.map((count) => ({
      key: count.key,
      label: count.label,
      format: "count" as const,
      better: "neither" as const,
      metric: metrics[count.key],
      samples: null,
      missing: "–",
    })),
    {
      key: "errors",
      label: "Errors",
      format: "count",
      better: "lower",
      metric: metrics.errors,
      samples: null,
      missing: "–",
    },
    {
      key: "errorRate",
      label: "Error rate",
      format: "rate",
      better: "lower",
      metric: metrics.errorRate,
      samples: null,
      missing: "no pageviews",
    },
    {
      key: "newIssues",
      label: "New issues",
      format: "count",
      better: "lower",
      metric: metrics.newIssues,
      samples: null,
      missing: "–",
    },
    {
      key: "score",
      label: "Real Experience Score",
      format: "count",
      better: "higher",
      metric: metrics.score,
      samples: null,
      missing: notEnoughSamples,
    },
    ...vitalViews.map((vital) => {
      const { samples, ...metric } = data.vitals[vital.slug];
      return {
        key: vital.slug,
        label: vital.short,
        format: vital.format,
        better: "lower" as const,
        metric,
        samples,
        missing: notEnoughSamples,
      };
    }),
  ];
}
