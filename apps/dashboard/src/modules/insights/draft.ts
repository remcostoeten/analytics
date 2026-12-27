import type { CreateInsight, Insight, InsightKind, InsightQuery } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

export type InsightDraft = {
  name: string;
  kind: InsightKind;
  metric: string;
  dimension: string;
  page: string;
  direction: string;
  interval: string;
  period: string;
  event: string;
  action: string;
  segment: string;
  chart: "line" | "table";
  savedQuery: string;
};

export function emptyDraft(): InsightDraft {
  return {
    name: "",
    kind: "trend",
    metric: "visitors",
    dimension: "page",
    page: "/",
    direction: "next",
    interval: "week",
    period: "30d",
    event: "",
    action: "",
    segment: "",
    chart: "line",
    savedQuery: "",
  };
}

const intervalKinds = new Set<InsightKind>(["retention", "lifecycle"]);

function queryOf(draft: InsightDraft): InsightQuery {
  if (draft.kind === "sql") return { period: draft.period };
  const query: InsightQuery = { period: draft.period };
  if (draft.kind === "trend" || draft.kind === "breakdown") query.metric = draft.metric;
  if (draft.kind === "breakdown") query.dimension = draft.dimension;
  if (draft.kind === "paths") {
    query.page = draft.page.trim();
    query.direction = draft.direction;
  }
  if (intervalKinds.has(draft.kind)) query.interval = draft.interval;
  if (draft.event.trim()) query["filter[event]"] = draft.event.trim();
  if (draft.action) query["filter[action]"] = draft.action;
  if (draft.segment) query.segment = draft.segment;
  return query;
}

/**
 * @name insightOf
 * @description The insight a builder form describes, with only the parameters its kind uses.
 *
 * @example
 * insightOf({ ...emptyDraft(), name: "Visitors" }).query; // { period: "30d", metric: "visitors" }
 */
export function insightOf(draft: InsightDraft): CreateInsight {
  const savedQuery: Nullable<string> = draft.kind === "sql" ? draft.savedQuery || null : null;
  return {
    name: draft.name.trim(),
    kind: draft.kind,
    query: queryOf(draft),
    chart: draft.kind === "trend" ? draft.chart : "table",
    savedQuery,
  };
}

/**
 * @name draftOf
 * @description A saved insight as a builder form, so it reopens with its settings.
 *
 * @example
 * draftOf(insight).kind;
 */
export function draftOf(insight: Insight): InsightDraft {
  const { query } = insight;
  const base = emptyDraft();
  return {
    ...base,
    name: insight.name,
    kind: insight.kind,
    metric: query.metric ?? base.metric,
    dimension: query.dimension ?? base.dimension,
    page: query.page ?? base.page,
    direction: query.direction ?? base.direction,
    interval: query.interval ?? base.interval,
    period: query.period ?? base.period,
    event: query["filter[event]"] ?? "",
    action: query["filter[action]"] ?? "",
    segment: query.segment ?? "",
    chart: insight.chart === "table" ? "table" : "line",
    savedQuery: insight.savedQuery ?? "",
  };
}
