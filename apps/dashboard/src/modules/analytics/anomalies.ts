import type { ProjectScope } from "@spoar/client";
import type { AnomalyDimension, AnomalyMetric, TrafficAnomaly } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { formatMetric } from "./format";
import { metricPath, metricView } from "./metrics";
import type { MetricView } from "./metrics";
import { dimensionLabel } from "./view-state";
import type { FilterDimension } from "./view-state";

export type PlacedAnomaly = { anomaly: TrafficAnomaly; index: number };

const anomalyLimit = 100;

const dayMs = 86_400_000;

const recentDays = 7;

const botShareStep = 0.05;

const anomalyFilters = {
  referrer_domain: "referrer_domain",
  utm_source: null,
  utm_campaign: null,
  channel: "channel",
  country: "country",
  page: "page",
  device: "device",
  browser: "browser",
  release: "release",
} as const satisfies { [Dimension in AnomalyDimension]: Nullable<FilterDimension> };

const utmLabels = { utm_source: "UTM source", utm_campaign: "UTM campaign" } as const;

/**
 * @name anomaliesQuery
 * @description The open traffic anomalies of a project in the scope's range, newest day first.
 *
 * @example
 * const anomalies = useReadOf(anomaliesQuery(scope));
 */
export function anomaliesQuery(scope: ProjectScope) {
  const options = { limit: anomalyLimit };
  return { queryKey: scope.key("anomalies", options), queryFn: () => scope.anomalies(options) };
}

/**
 * @name anomalyMetricOf
 * @description The anomaly metric a chart's metric matches, or `null` for the metrics that are
 * not checked for anomalies.
 *
 * @example
 * anomalyMetricOf(metricView("pageviews")); // "pageviews"
 */
export function anomalyMetricOf(view: MetricView): Nullable<AnomalyMetric> {
  if (view.series === "visitors" || view.series === "pageviews") return view.series;
  return null;
}

function bucketWidth(buckets: string[]) {
  const first = buckets[0];
  const second = buckets[1];
  if (first !== undefined && second !== undefined) return Date.parse(second) - Date.parse(first);
  return dayMs;
}

/**
 * @name placeAnomalies
 * @description Where each open anomaly of one metric sits on a chart whose x axis is a list of
 * bucket starts, as a fractional bucket index for the start of its UTC day. Dismissed anomalies,
 * other metrics and days outside the charted range are left out.
 *
 * @example
 * placeAnomalies(anomalies, series.data.map((point) => point.bucket), "visitors");
 * // [{ anomaly, index: 4 }]
 */
export function placeAnomalies(
  anomalies: readonly TrafficAnomaly[],
  buckets: string[],
  metric: AnomalyMetric,
): PlacedAnomaly[] {
  const first = buckets[0];
  if (first === undefined) return [];
  const start = Date.parse(first);
  const width = bucketWidth(buckets);
  const last = buckets.length - 1;
  const end = start + (last + 1) * width;
  const placed: PlacedAnomaly[] = [];
  for (const anomaly of anomalies) {
    if (anomaly.status !== "open" || anomaly.metric !== metric) continue;
    const at = Date.parse(anomaly.day);
    if (Number.isNaN(at) || at >= end || at + dayMs <= start) continue;
    placed.push({ anomaly, index: Math.min(last, Math.max(0, (at - start) / width)) });
  }
  return placed.sort((left, right) => left.index - right.index);
}

/**
 * @name anomalyFilter
 * @description The dashboard filter for an explanation dimension, or `null` where the dashboard
 * has none (the UTM dimensions).
 *
 * @example
 * anomalyFilter("referrer_domain"); // "referrer_domain"
 * anomalyFilter("utm_source"); // null
 */
export function anomalyFilter(dimension: AnomalyDimension): Nullable<FilterDimension> {
  return anomalyFilters[dimension];
}

/**
 * @name anomalyDimensionLabel
 * @description The display name of an explanation dimension.
 *
 * @example
 * anomalyDimensionLabel("utm_campaign"); // "UTM campaign"
 */
export function anomalyDimensionLabel(dimension: AnomalyDimension) {
  const filter = anomalyFilters[dimension];
  if (filter !== null) return dimensionLabel(filter);
  return dimension === "utm_source" ? utmLabels.utm_source : utmLabels.utm_campaign;
}

/**
 * @name formatShare
 * @description A share between 0 and 1 as a whole percentage.
 *
 * @example
 * formatShare(0.915); // "92%"
 */
export function formatShare(share: number) {
  return `${Math.round(share * 100)}%`;
}

/**
 * @name formatAnomalyDay
 * @description An anomaly's UTC day as a short date.
 *
 * @example
 * formatAnomalyDay("2026-12-05"); // "Dec 5, 2026"
 */
export function formatAnomalyDay(day: string) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * @name explainAnomaly
 * @description One plain sentence on what moved: how far the day was from expected and which
 * dimension explains it, or that the change was spread out.
 *
 * @example
 * explainAnomaly(anomaly);
 * // "Visitors were 4.5 times the usual level. Referrer explains 94% of the change."
 */
export function explainAnomaly(anomaly: TrafficAnomaly) {
  const label = metricView(anomaly.metric).label;
  const level = levelPhrase(anomaly);
  const { dimension, broad, contributors } = anomaly.explanation;
  if (dimension === null) return `${label} ${level}. No single dimension explains the change.`;
  const name = anomalyDimensionLabel(dimension);
  if (broad || contributors.length === 0)
    return `${label} ${level}. The change is spread out; no ${name.toLowerCase()} explains half of it.`;
  const share = contributors.reduce((total, contributor) => total + contributor.share, 0);
  return `${label} ${level}. ${name} explains ${formatShare(Math.min(1, share))} of the change.`;
}

function levelPhrase(anomaly: TrafficAnomaly) {
  if (anomaly.expected <= 0) return `came in at ${formatMetric(anomaly.observed, "count")}`;
  const ratio = anomaly.observed / anomaly.expected;
  if (anomaly.direction === "up" && ratio >= 2)
    return `were ${ratio.toFixed(1).replace(/\.0$/, "")} times the usual level`;
  const change = Math.round(Math.abs(ratio - 1) * 100);
  return `were ${change}% ${anomaly.direction === "up" ? "above" : "below"} the usual level`;
}

/**
 * @name botShareNote
 * @description A line on the bot share when it moved by 5 points or more, or `null` when it held.
 * A drop in human traffic with a rise in bot share points at bot scoring.
 *
 * @example
 * botShareNote({ ...anomaly, direction: "down", botShareBefore: 0.08, botShareAfter: 0.4 });
 * // "Bot share went from 8% to 40%, so part of the drop may be bot scoring rather than fewer visitors."
 */
export function botShareNote(anomaly: TrafficAnomaly) {
  const { botShareBefore: before, botShareAfter: after } = anomaly;
  if (Math.abs(after - before) < botShareStep) return null;
  const line = `Bot share went from ${formatShare(before)} to ${formatShare(after)}`;
  if (anomaly.direction === "down" && after > before)
    return `${line}, so part of the drop may be bot scoring rather than fewer visitors.`;
  return `${line}.`;
}

/**
 * @name recentAnomaly
 * @description The newest open anomaly whose day is within the last 7 days, or `undefined`.
 *
 * @example
 * recentAnomaly(anomalies, Date.parse("2026-12-06T10:00:00Z"))?.day; // "2026-12-05"
 */
export function recentAnomaly(anomalies: readonly TrafficAnomaly[], now = Date.now()) {
  const since = now - recentDays * dayMs;
  return anomalies
    .filter((anomaly) => anomaly.status === "open" && Date.parse(anomaly.day) + dayMs > since)
    .sort((left, right) => right.day.localeCompare(left.day))[0];
}

/**
 * @name anomalyHref
 * @description The web analytics view of a project on the anomaly's metric, with its explanation
 * panel open.
 *
 * @example
 * anomalyHref("skriuw", anomaly); // "/projects/skriuw/pageviews?anomaly=anm_..."
 */
export function anomalyHref(project: ProjectID, anomaly: TrafficAnomaly) {
  const base = metricPath(`/projects/${encodeURIComponent(project)}`, metricView(anomaly.metric));
  return `${base}?anomaly=${encodeURIComponent(anomaly.id)}`;
}

/**
 * @name withAnomaly
 * @description An open-anomaly list after one anomaly changed: a dismissed one leaves the list and
 * an open one takes its place by day, newest first.
 *
 * @example
 * withAnomaly(list, { ...anomaly, status: "dismissed" }); // the list without it
 */
export function withAnomaly(list: readonly TrafficAnomaly[], anomaly: TrafficAnomaly) {
  const rest = list.filter((entry) => entry.id !== anomaly.id);
  if (anomaly.status !== "open") return rest;
  return [...rest, anomaly].sort((left, right) => right.day.localeCompare(left.day));
}
