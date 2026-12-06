import type { AnomalyList, AnomalyResponse, TrafficAnomaly } from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type {
  AnomalyRecord,
  AnomalySource,
  AnomalyStatus,
  AnomalyStore,
  EngineError,
} from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { nextCursor, readPage, readRange } from "../reads/params";

export type AnomaliesDeps = { store: AnomalyStore; source: AnomalySource };

type Reply<Value> = Promise<Result<Value, EngineError>>;

const statuses = new Set<string>(["open", "dismissed", "all"]);

function shape(record: AnomalyRecord): TrafficAnomaly {
  return {
    id: record.id,
    project: record.projectId,
    day: record.day,
    metric: record.metric,
    direction: record.direction,
    observed: record.observed,
    expected: record.expected,
    low: record.low,
    high: record.high,
    score: record.score,
    explanation: record.explanation,
    botShareBefore: record.botShareBefore,
    botShareAfter: record.botShareAfter,
    status: record.status,
    dismissedAt: record.dismissedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  };
}

function statusFilter(value: Nullable<string>): Result<AnomalyStatus | "all", EngineError> {
  const status = value ?? "open";
  if (status === "open" || status === "dismissed" || status === "all") return ok(status);
  return err(engineError("VALIDATION_FAILED", `status must be one of ${[...statuses].join(", ")}`));
}

function unavailable() {
  return err(engineError("UNAVAILABLE", "The anomaly store is not set"));
}

/**
 * @name listAnomalies
 * @description A project's traffic anomalies whose day falls in the read range (`from` and `to`,
 * or `period`, `90d` by default), newest day first, filtered by `status` (`open` by default,
 * `dismissed` or `all`) and paged with `limit` and `cursor`.
 *
 * @example
 * await listAnomalies(deps, "skriuw", new URLSearchParams("status=all"), new Date());
 */
export async function listAnomalies(
  deps: Nullable<AnomaliesDeps>,
  project: ProjectID,
  params: URLSearchParams,
  now: Date,
): Reply<AnomalyList> {
  if (!deps) return unavailable();
  const ranged = new URLSearchParams(params);
  if (!ranged.has("period") && !ranged.has("from") && !ranged.has("to")) {
    ranged.set("period", "90d");
  }
  const range = readRange(ranged, now);
  if (!range.ok) return range;
  const status = statusFilter(params.get("status"));
  if (!status.ok) return status;
  const page = readPage(params);
  if (!page.ok) return page;
  const listed = await deps.store.list(project, {
    from: range.value.from.toISOString().slice(0, 10),
    to: new Date(range.value.to.getTime() - 1).toISOString().slice(0, 10),
    status: status.value,
    ...page.value,
  });
  if (!listed.ok) return listed;
  return ok({
    data: listed.value.rows.map(shape),
    nextCursor: nextCursor(page.value.offset, listed.value.rows.length, listed.value.total),
  });
}

/**
 * @name setAnomalyStatus
 * @description Dismisses or restores one anomaly and answers the changed row. Dismissing keeps the
 * first `dismissedAt`; restoring clears it. `NOT_FOUND` when the project has no anomaly with this
 * id.
 *
 * @example
 * await setAnomalyStatus(deps, "skriuw", "anm_0f8c...", "dismissed");
 */
export async function setAnomalyStatus(
  deps: Nullable<AnomaliesDeps>,
  project: ProjectID,
  id: string,
  status: AnomalyStatus,
): Reply<AnomalyResponse> {
  if (!deps) return unavailable();
  const changed = await deps.store.setStatus(project, id, status);
  if (!changed.ok) return changed;
  return changed.value
    ? ok({ data: shape(changed.value) })
    : err(engineError("NOT_FOUND", `No anomaly ${id} in this project`));
}
