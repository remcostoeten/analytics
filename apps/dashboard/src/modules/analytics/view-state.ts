import type { BuiltInDimension, ProjectScope } from "@spoar/client";
import { percentiles } from "@spoar/contract/values";
import type { IssueStatus, Percentile, Period } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { isOption, labelOf } from "../../shared/options";

export const dimensions = [
  { value: "referrer_domain", label: "Referrer" },
  { value: "page", label: "Path" },
  { value: "route", label: "Route" },
  { value: "host", label: "Host" },
  { value: "country", label: "Country" },
  { value: "browser", label: "Browser" },
  { value: "os", label: "Operating system" },
  { value: "device", label: "Device type" },
  { value: "channel", label: "Channel" },
  { value: "release", label: "Release" },
  { value: "utm_source", label: "UTM source" },
  { value: "utm_medium", label: "UTM medium" },
  { value: "utm_campaign", label: "UTM campaign" },
  { value: "entry_page", label: "Entry page" },
  { value: "exit_page", label: "Exit page" },
  { value: "action", label: "Action" },
  { value: "prop:kind", label: "Interaction kind" },
  { value: "prop:selector", label: "Element selector" },
  { value: "prop:text", label: "Element text" },
] as const satisfies readonly { value: BuiltInDimension | `prop:${string}`; label: string }[];

export type FilterDimension = (typeof dimensions)[number]["value"];

export type ViewFilters = { [Name in FilterDimension]?: string };

export type ViewState = {
  period: Period;
  range?: { from: string; to: string } | undefined;
  comparison?: "year" | undefined;
  bots: boolean;
  split: Nullable<FilterDimension>;
  filters: ViewFilters;
  segment?: string | undefined;
  percentile: Percentile;
  status: IssueStatus;
  items: ListSize;
};

export type ListSize = 5 | 10 | 15;

export type SearchParams = { [key: string]: string | string[] | undefined };

export type ControlProps = { path: string; state: ViewState };

export type ViewProps = ControlProps & { scope: ProjectScope };

export const periods = [
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "12mo", label: "Last 12 months" },
] as const satisfies readonly { value: Period; label: string }[];

export const listSizes = [5, 10, 15] as const satisfies readonly ListSize[];

export const issueStatuses = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "ignored", label: "Ignored" },
] as const satisfies readonly { value: IssueStatus; label: string }[];

const defaults = {
  period: "30d",
  percentile: 75,
  status: "open",
  items: 5,
} as const satisfies Pick<ViewState, "period" | "percentile" | "status" | "items">;

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const isPeriod = isOption(periods);

const isDimension = isOption(dimensions);

const isPercentile = isOption(percentiles);

const isListSize = isOption(listSizes);

const isIssueStatus = isOption(issueStatuses);

/**
 * @name readViewState
 * @description Reads the analytics view from the URL: `period`, `bots=include`, `split` for the
 * summary chart, one parameter per filtered dimension (a leading `!` excludes the value), and
 * `percentile` and `status` for the speed and issue views, and `items` for the length of the
 * source lists. Unknown or empty values fall
 * back to the defaults.
 *
 * @example
 * readViewState({ period: "30d", country: "!NL" }).filters; // { country: "!NL" }
 */
export function readViewState(params: SearchParams): ViewState {
  const from = Date.parse(single(params.from) ?? "");
  const to = Date.parse(single(params.to) ?? "");
  const period = single(params.period);
  const split = single(params.split);
  const percentile = Number(single(params.percentile));
  const status = single(params.status);
  const items = Number(single(params.items));
  const filters: ViewFilters = {};
  for (const { value } of dimensions) {
    const filter = single(params[value]);
    if (filter && filter !== "!") filters[value] = filter;
  }
  return {
    range:
      from < to && to - from <= 367 * 86400000
        ? { from: new Date(from).toISOString(), to: new Date(to).toISOString() }
        : undefined,
    comparison: single(params.compare) === "year" ? "year" : undefined,
    period: isPeriod(period) ? period : defaults.period,
    bots: single(params.bots) === "include",
    split: isDimension(split) ? split : null,
    filters,
    segment: single(params.segment) || undefined,
    percentile: isPercentile(percentile) ? percentile : defaults.percentile,
    status: isIssueStatus(status) ? status : defaults.status,
    items: isListSize(items) ? items : defaults.items,
  };
}

/**
 * @name viewQuery
 * @description Writes a view back to a query string, leaving defaults out so links stay short.
 * Returns an empty string or one starting with `?`.
 *
 * @example
 * viewQuery(readViewState({ page: "/" })); // "?page=%2F"
 */
export function viewQuery(state: ViewState) {
  const query = new URLSearchParams();
  if (state.range) {
    query.set("from", state.range.from);
    query.set("to", state.range.to);
  }
  if (state.comparison) query.set("compare", state.comparison);
  if (state.period !== defaults.period) query.set("period", state.period);
  if (state.bots) query.set("bots", "include");
  if (state.split) query.set("split", state.split);
  if (state.segment) query.set("segment", state.segment);
  for (const { value } of dimensions) {
    const filter = state.filters[value];
    if (filter) query.set(value, filter);
  }
  if (state.percentile !== defaults.percentile) query.set("percentile", String(state.percentile));
  if (state.status !== defaults.status) query.set("status", state.status);
  if (state.items !== defaults.items) query.set("items", String(state.items));
  const text = query.toString();
  return text ? `?${text}` : "";
}

/**
 * @name clearFiltersHref
 * @description The link to the same view on `path` with every filter removed.
 *
 * @example
 * clearFiltersHref("/projects/site/visitors", state); // "/projects/site/visitors?period=30d"
 */
export function clearFiltersHref(path: string, state: ViewState) {
  return `${path}${viewQuery({ ...state, filters: {}, segment: undefined })}`;
}

/**
 * @name cursorHref
 * @description The link to the next page of a list: `path` with its view query and the cursor the
 * API returned.
 *
 * @example
 * cursorHref("/projects/site/issues", viewQuery(state), page.nextCursor);
 */
export function cursorHref(path: string, query: string, cursor: string) {
  return `${path}${query}${query ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`;
}

/**
 * @name withFilter
 * @description The same view with one dimension filtered to a value, or cleared with `null`.
 *
 * @example
 * withFilter(state, "country", "NL");
 * withFilter(state, "country", null);
 */
export function withFilter(
  state: ViewState,
  dimension: FilterDimension,
  value: Nullable<string>,
): ViewState {
  const filters = { ...state.filters };
  if (value === null) delete filters[dimension];
  else filters[dimension] = value;
  return { ...state, filters };
}

/**
 * @name hasFilters
 * @description Whether the view is filtered on at least one dimension.
 *
 * @example
 * hasFilters(withFilter(state, "country", "NL")); // true
 */
export function hasFilters(state: ViewState) {
  return Object.keys(state.filters).length > 0 || state.segment !== undefined;
}

/**
 * @name dimensionLabel
 * @description The display name of a filterable dimension.
 *
 * @example
 * dimensionLabel("referrer_domain"); // "Referrer"
 */
export function dimensionLabel(dimension: FilterDimension) {
  return labelOf(dimensions, dimension);
}
