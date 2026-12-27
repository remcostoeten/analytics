import { AlertEventName, valuesOf } from "@spoar/contract";
import type {
  ActionAlert,
  AlertEvent,
  AnomalyAlert,
  ExternalAlert,
  IssueAlert,
  ReleaseAlert,
  ReportAlert,
  SpeedAlert,
} from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { dayMs, dayStart } from "../utilities/days";

export type AlertEvents = {
  "issue.new": IssueAlert;
  "issue.regression": IssueAlert;
  "speed.drop": SpeedAlert;
  "release.regression": ReleaseAlert;
  "traffic.anomaly": AnomalyAlert;
  external: ExternalAlert;
  "action.triggered": ActionAlert;
  "report.daily": ReportAlert;
  "report.weekly": ReportAlert;
};

export type AlertOf<Name extends AlertEventName> = AlertEvents[Name] & { name: Name };

export const alertEventNames = valuesOf(AlertEventName);

/**
 * @name defaultAlertEvents
 * @description The events a target subscribes to when it names none: every issue event. Speed
 * drops, release regressions and traffic anomalies are opt-in.
 *
 * @example
 * const on = input.on ?? [...defaultAlertEvents];
 */
export const defaultAlertEvents = [
  "issue.new",
  "issue.regression",
] as const satisfies readonly AlertEventName[];

export const alertLabels: { [Name in AlertEventName]: { one: string; many: string; tag: string } } =
  {
    "issue.new": { one: "new issue", many: "new issues", tag: "NEW" },
    "issue.regression": { one: "regression", many: "regressions", tag: "REGRESSION" },
    "speed.drop": { one: "speed drop", many: "speed drops", tag: "SLOWER" },
    "release.regression": { one: "release regression", many: "release regressions", tag: "WORSE" },
    "traffic.anomaly": { one: "traffic change", many: "traffic changes", tag: "TRAFFIC" },
    external: { one: "external alert", many: "external alerts", tag: "EXTERNAL" },
    "action.triggered": { one: "action", many: "actions", tag: "ACTION" },
    "report.daily": { one: "daily report", many: "daily reports", tag: "DAILY" },
    "report.weekly": { one: "weekly report", many: "weekly reports", tag: "WEEKLY" },
  };

const metricNames = { lcp: "LCP", inp: "INP", cls: "CLS", fcp: "FCP", ttfb: "TTFB" };

const reasonNames = {
  score: "Real Experience Score",
  errors: "errors per 1,000 pageviews",
  issues: "new issues",
};

const dimensionNames = {
  referrer_domain: "referrer",
  utm_source: "UTM source",
  utm_campaign: "campaign",
  channel: "channel",
  country: "country",
  page: "page",
  device: "device",
  browser: "browser",
  release: "release",
};

const metricLabels = { visitors: "Visitors", pageviews: "Pageviews" };

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const botShareStep = 10;

function times(count: number) {
  return count === 1 ? "once" : `${count} times`;
}

function amount(value: number) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function percent(share: number) {
  return Math.round(share * 100);
}

function dayLabel(day: string) {
  return `${Number(day.slice(8, 10))} ${monthNames[Number(day.slice(5, 7)) - 1]}`;
}

function nextDay(day: string) {
  return new Date(dayStart(day).getTime() + dayMs).toISOString();
}

function anomalyChange({ observed, expected, direction }: AnomalyAlert["anomaly"]) {
  if (expected <= 0) return null;
  if (direction === "up" && observed >= expected * 2) {
    return `${(observed / expected).toFixed(1)}x higher`;
  }
  const change = Math.round((Math.abs(observed - expected) / expected) * 100);
  return `${change}% ${direction === "up" ? "higher" : "lower"}`;
}

function anomalyTitle(anomaly: AnomalyAlert["anomaly"]) {
  const metric = metricLabels[anomaly.metric];
  const day = dayLabel(anomaly.day);
  const change = anomalyChange(anomaly);
  const headline = change
    ? `${metric} ${change} than usual on ${day}`
    : `${metric} at ${amount(anomaly.observed)} on ${day}, usually 0`;
  const [top] = anomaly.explanation.contributors;
  return !anomaly.explanation.broad && top ? `${headline}, mostly ${top.value}` : headline;
}

function anomalyDetail(anomaly: AnomalyAlert["anomaly"]) {
  const { explanation } = anomaly;
  const listed = explanation.contributors
    .map(({ value, before, after }) => `${value} ${amount(before)} to ${amount(after)}`)
    .join(", ");
  const dimension = explanation.dimension ? dimensionNames[explanation.dimension] : null;
  const before = percent(anomaly.botShareBefore);
  const after = percent(anomaly.botShareAfter);
  const parts: Nullable<string>[] = [
    `${amount(anomaly.observed)} ${anomaly.metric} against ${amount(anomaly.expected)} expected`,
    dimension && listed
      ? `${explanation.broad ? "spread out, top " : ""}${dimension}: ${listed}`
      : explanation.broad
        ? "spread out"
        : null,
    Math.abs(after - before) > botShareStep ? `bot share ${before}% to ${after}%` : null,
  ];
  return parts.filter((part) => part !== null).join(" · ");
}

function isReport(event: AlertEvent): event is ReportAlert {
  return event.name === "report.daily" || event.name === "report.weekly";
}

function versus(now: number, before: number) {
  if (before === 0) return "";
  const change = Math.round(((now - before) / before) * 100);
  return ` (${change > 0 ? "+" : ""}${change}%)`;
}

function reportTitle({ name, project, report }: ReportAlert) {
  const period = name === "report.daily" ? dayLabel(report.from.slice(0, 10)) : "last week";
  const change = versus(report.visitors, report.previousVisitors);
  return `${project}, ${period}: ${amount(report.visitors)} visitors${change}`;
}

function listedRows(rows: ReportAlert["report"]["pages"]) {
  return rows.map((row) => `${row.value} ${amount(row.visitors)}`).join(", ");
}

function reportDetail({ report }: ReportAlert) {
  return [
    `${amount(report.pageviews)} pageviews${versus(report.pageviews, report.previousPageviews)}`,
    `${amount(report.sessions)} visits, ${percent(report.bounceRate)}% bounced`,
    report.pages.length > 0 ? `pages: ${listedRows(report.pages)}` : null,
    report.referrers.length > 0 ? `referrers: ${listedRows(report.referrers)}` : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

/**
 * @name alertTag
 * @description The short tag in front of an alert event: `UP` or `DOWN` for a traffic anomaly,
 * the severity for an external alert, otherwise the event's tag from `alertLabels`.
 *
 * @example
 * alertTag(event); // "UP"
 */
export function alertTag(event: AlertEvent): string {
  if (event.name === "traffic.anomaly") return event.anomaly.direction.toUpperCase();
  if (event.name === "external") return event.alert.severity.toUpperCase();
  return alertLabels[event.name].tag;
}

/**
 * @name alertTime
 * @description When an alert event happened: the issue's last sighting, the end of the window
 * a speed drop was measured over, the first sighting of a regressed release, or the end of the
 * day a traffic anomaly was found on.
 *
 * @example
 * alertTime(event); // "2026-09-30T00:00:00.000Z"
 */
export function alertTime(event: AlertEvent): string {
  if (isReport(event)) return event.report.to;
  if (event.name === "traffic.anomaly") return nextDay(event.anomaly.day);
  if (event.name === "external") return event.alert.occurredAt;
  if (event.name === "action.triggered") return event.action.to;
  if (event.name === "release.regression") return event.release.firstSeen;
  return event.name === "speed.drop" ? event.speed.to : event.issue.lastSeen;
}

/**
 * @name alertTitle
 * @description The headline of an alert event: the issue title, the project's Real Experience
 * Score before and after a speed drop, the regressed release and the one before it, or how far a
 * day's traffic moved and the value that explains most of it.
 *
 * @example
 * alertTitle(event); // "Real Experience Score 92 to 74"
 */
export function alertTitle(event: AlertEvent): string {
  if (isReport(event)) return reportTitle(event);
  if (event.name === "traffic.anomaly") return anomalyTitle(event.anomaly);
  if (event.name === "external") return event.alert.title;
  if (event.name === "action.triggered") {
    const { name, mode, matches } = event.action;
    if (mode === "each") return `${name} on ${event.action.event?.path ?? "a page"}`;
    return mode === "daily"
      ? `First ${name} of the day`
      : `${name} matched ${times(matches)} in an hour`;
  }
  if (event.name === "release.regression") {
    return `Release ${event.release.name} is worse than ${event.release.previous}`;
  }
  if (event.name === "speed.drop") {
    return `Real Experience Score ${event.speed.previous} to ${event.speed.score}`;
  }
  return event.issue.title;
}

/**
 * @name alertUrl
 * @description Where an alert event links to: the issue, the project's speed read, the
 * comparison of a regressed release with the one before it, the project's anomalies on the day,
 * or the link an external alert carries, which is null when it has none.
 *
 * @example
 * alertUrl(event); // "https://api.analytics.remcostoeten.nl/v2/projects/remcostoeten.nl/speed"
 */
export function alertUrl(event: AlertEvent): Nullable<string> {
  if (isReport(event)) return event.report.url;
  if (event.name === "traffic.anomaly") return event.anomaly.url;
  if (event.name === "external") return event.alert.url;
  if (event.name === "action.triggered") return event.action.url;
  if (event.name === "release.regression") return event.release.url;
  return event.name === "speed.drop" ? event.speed.url : event.issue.url;
}

/**
 * @name alertDetail
 * @description The second line of an alert event: for an issue its culprit, count and release,
 * for a speed drop the rating, the metric that fell most and the sample count, for a release
 * regression each reason with its value before and after, for a traffic anomaly the count against
 * the expected one, the top values with their counts before and after, and the bot share when it
 * moved more than 10 points.
 *
 * @example
 * alertDetail(event); // "needs improvement · LCP fell most · 1,240 samples"
 */
export function alertDetail(event: AlertEvent): string {
  if (isReport(event)) return reportDetail(event);
  if (event.name === "traffic.anomaly") return anomalyDetail(event.anomaly);
  if (event.name === "action.triggered") {
    const { matches, from, event: match } = event.action;
    if (match) return `${match.name} at ${match.at.slice(0, 16).replace("T", " ")} UTC`;
    return `${times(matches)} since ${from.slice(0, 16).replace("T", " ")} UTC`;
  }
  if (event.name === "external") {
    const { source, kind, detail } = event.alert;
    return [detail, `${source} · ${kind}`]
      .filter((part) => part !== null && part !== "")
      .join(" · ");
  }
  if (event.name === "release.regression") {
    return event.release.reasons
      .map(
        ({ reason, before, after }) =>
          `${reasonNames[reason]} ${before.toLocaleString("en-US")} to ${after.toLocaleString("en-US")}`,
      )
      .join(" · ");
  }
  if (event.name === "speed.drop") {
    const { rating, worst, samples } = event.speed;
    const parts: Nullable<string>[] = [
      rating.replace("-", " "),
      worst ? `${metricNames[worst]} fell most` : null,
      `${samples.toLocaleString("en-US")} samples`,
    ];
    return parts.filter((part) => part !== null).join(" · ");
  }
  const release = event.issue.lastRelease;
  const parts = [event.issue.culprit, times(event.issue.count)];
  if (event.name === "issue.regression") {
    parts.push(release ? `resolved, seen again in ${release}` : "resolved, seen again");
  } else if (release) {
    parts.push(`release ${release}`);
  }
  return parts.filter((part) => part !== null).join(" · ");
}

/**
 * @name newestFirst
 * @description Alert events ordered by when they happened, newest first.
 *
 * @example
 * newestFirst(batch.deliveries.map((delivery) => delivery.event));
 */
export function newestFirst(events: AlertEvent[]): AlertEvent[] {
  return [...events].sort((a, b) => alertTime(b).localeCompare(alertTime(a)));
}
