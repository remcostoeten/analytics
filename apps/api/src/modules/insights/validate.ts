import type { InsightKind, InsightQuery } from "@spoar/contract";
import { findDimension, invalid } from "@spoar/engine";
import type { EngineError, EngineReply, InsightRecord, SavedQueryStore } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import { readMetric, readMetrics } from "../reads/params";
import { readScope } from "../reads/service";

export type Stored = Pick<InsightRecord, "kind" | "query" | "savedQueryId">;

function needs(params: URLSearchParams, name: string, kind: InsightKind) {
  const value = params.get(name);
  return value ? ok(value) : invalid(`A ${kind} insight needs ${name}`, `/query/${name}`);
}

function checkRoute(
  kind: InsightKind,
  params: URLSearchParams,
  now: Date,
): Result<unknown, EngineError> {
  const scope = readScope(params, [], now);
  if (!scope.ok) return scope;
  if (kind === "trend") {
    const metric = needs(params, "metric", kind);
    return metric.ok ? readMetric(metric.value) : metric;
  }
  if (kind === "paths") return needs(params, "page", kind);
  if (kind !== "breakdown") return ok(null);
  const dimension = needs(params, "dimension", kind);
  if (!dimension.ok) return dimension;
  if (!findDimension(dimension.value)) return invalid(`Unknown dimension ${dimension.value}`);
  const metrics = params.get("metrics");
  return metrics ? readMetrics(metrics, []) : ok(null);
}

/**
 * @name checkQuery
 * @description Whether an insight's stored parameters are accepted by the route its kind runs,
 * read with the same parsers as the route: the range and filters of every read, the `metric` of a
 * trend, the `dimension` of a breakdown and the `page` of paths. A `sql` insight needs a saved query that exists.
 *
 * @example
 * await checkQuery(saved, { kind: "trend", query: { metric: "visitors" }, savedQueryId: null }, now);
 */
export async function checkQuery(
  saved: Nullable<SavedQueryStore>,
  insight: Stored,
  now: Date,
): EngineReply<null> {
  if (insight.kind !== "sql") {
    const params = new URLSearchParams(Object.entries(insight.query satisfies InsightQuery));
    const checked = checkRoute(insight.kind, params, now);
    return checked.ok ? ok(null) : checked;
  }
  if (!insight.savedQueryId || !saved) return invalid("A sql insight needs savedQuery");
  const found = await saved.get(insight.savedQueryId);
  if (!found.ok) return found;
  return found.value ? ok(null) : invalid("The saved query does not exist", "/savedQuery");
}
