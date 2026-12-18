import type { BuiltInMetric } from "@spoar/client";
import type { StatsResponse } from "@spoar/contract";

export type MetricFormat = "count" | "percent" | "duration" | "millis" | "shift" | "dollars";

export type CountMetric = "visitors" | "pageviews" | "sessions";

export type MetricView = {
  slug: string;
  label: string;
  stat: keyof StatsResponse["data"];
  series: Extract<
    BuiltInMetric,
    "visitors" | "pageviews" | "sessions" | "bounce_rate" | "session_duration"
  >;
  format: MetricFormat;
  lowerIsBetter: boolean;
  count: CountMetric;
  description: string;
};

export const metricViews = [
  {
    slug: "visitors",
    label: "Visitors",
    stat: "visitors",
    series: "visitors",
    format: "count",
    lowerIsBetter: false,
    count: "visitors",
    description: "Unique visitors in the range. One visitor can have several sessions.",
  },
  {
    slug: "pageviews",
    label: "Page views",
    stat: "pageviews",
    series: "pageviews",
    format: "count",
    lowerIsBetter: false,
    count: "pageviews",
    description: "Every page load and client-side navigation that sent a pageview.",
  },
  {
    slug: "visits",
    label: "Sessions",
    stat: "sessions",
    series: "sessions",
    format: "count",
    lowerIsBetter: false,
    count: "sessions",
    description: "A session ends after 30 minutes without an event, or when the tab closes.",
  },
  {
    slug: "bounce-rate",
    label: "Bounce rate",
    stat: "bounceRate",
    series: "bounce_rate",
    format: "percent",
    lowerIsBetter: true,
    count: "sessions",
    description: "The share of sessions with a single pageview.",
  },
  {
    slug: "duration",
    label: "Visit duration",
    stat: "sessionDurationMs",
    series: "session_duration",
    format: "duration",
    lowerIsBetter: false,
    count: "sessions",
    description: "Average time from a session's first event to its last.",
  },
] as const satisfies readonly MetricView[];

/**
 * @name metricView
 * @description The metric a URL slug names, or the first metric for an unknown slug.
 *
 * @example
 * metricView("bounce-rate").series; // "bounce_rate"
 */
export function metricView(slug: string | undefined): MetricView {
  return metricViews.find((view) => view.slug === slug) ?? metricViews[0];
}

/**
 * @name metricPath
 * @description The URL of a metric's view under a project. The first metric lives at the project
 * root, because `/visitors` under a project is the visitor list; for the same reason the sessions
 * metric's slug is `visits`, since `/sessions` holds the session trails.
 *
 * @example
 * metricPath("/projects/skriuw", metricView("visitors")); // "/projects/skriuw"
 * metricPath("/projects/skriuw", metricView("visits")); // "/projects/skriuw/visits"
 */
export function metricPath(base: string, view: MetricView) {
  return view.slug === metricViews[0].slug ? base : `${base}/${view.slug}`;
}

/**
 * @name hasObservations
 * @description Zero rates and durations are observations when the range contains sessions.
 * @example
 * hasObservations(metricView("duration"), 2, false)
 */
export function hasObservations(view: MetricView, sessions: number | undefined, nonzero: boolean) {
  if (view.series === "bounce_rate" || view.series === "session_duration")
    return sessions === undefined ? nonzero : sessions > 0;
  return nonzero;
}
