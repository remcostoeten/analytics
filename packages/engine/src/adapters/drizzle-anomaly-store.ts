import { and, count, desc, eq, getTableColumns, gte, lte, sql } from "drizzle-orm";
import type { Nullable } from "@spoar/shared/semantic";

import type { Anomaly } from "../anomalies/run";
import { trafficAnomalies } from "../db/schema";
import type { AnomalyRecord, AnomalyStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";

const idPrefix = "anm_";
// A lowercase or uppercase UUID in its 8-4-4-4-12 hex form.
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toRecord(row: typeof trafficAnomalies.$inferSelect): AnomalyRecord {
  return {
    id: `${idPrefix}${row.id}`,
    projectId: row.projectId,
    day: row.day,
    metric: row.metric,
    direction: row.direction,
    observed: row.observed,
    expected: row.expected,
    low: row.low,
    high: row.high,
    score: row.score,
    explanation: row.explanation,
    botShareBefore: row.botShareBefore,
    botShareAfter: row.botShareAfter,
    status: row.status,
    dismissedAt: row.dismissedAt,
    createdAt: row.createdAt,
  };
}

function storedId(id: string): Nullable<string> {
  const uuid = id.startsWith(idPrefix) ? id.slice(idPrefix.length) : "";
  return uuidPattern.test(uuid) ? uuid : null;
}

function measured(anomaly: Anomaly) {
  return {
    direction: anomaly.direction,
    observed: anomaly.observed,
    expected: anomaly.expected,
    low: anomaly.low,
    high: anomaly.high,
    score: anomaly.score,
    explanation: anomaly.explanation,
    botShareBefore: anomaly.botShareBefore,
    botShareAfter: anomaly.botShareAfter,
  };
}

/**
 * @name drizzleAnomalyStore
 * @description The `AnomalyStore` on the `traffic_anomalies` table (decision 47). `save` upserts on
 * `(project_id, day, metric)`: a rerun for a day updates the numbers and the explanation and keeps
 * `status` and `dismissed_at`, so a dismissed anomaly stays dismissed, and `created` tells a new
 * row from an updated one. `list` answers a project's
 * anomalies between two UTC days, newest day first, and ids read `anm_` plus the row's UUID.
 *
 * @example
 * const store = drizzleAnomalyStore(db);
 * await store.setStatus("skriuw", "anm_0f8c...", "dismissed");
 */
export function drizzleAnomalyStore(db: Database): AnomalyStore {
  return {
    save: (project, anomalies) =>
      attempt("Could not save the anomalies", async () => {
        if (anomalies.length === 0) return [];
        const rows = await db
          .insert(trafficAnomalies)
          .values(
            anomalies.map((anomaly) => ({
              projectId: project,
              day: anomaly.day,
              metric: anomaly.metric,
              ...measured(anomaly),
            })),
          )
          .onConflictDoUpdate({
            target: [trafficAnomalies.projectId, trafficAnomalies.day, trafficAnomalies.metric],
            set: {
              direction: sql`excluded.direction`,
              observed: sql`excluded.observed`,
              expected: sql`excluded.expected`,
              low: sql`excluded.low`,
              high: sql`excluded.high`,
              score: sql`excluded.score`,
              explanation: sql`excluded.explanation`,
              botShareBefore: sql`excluded.bot_share_before`,
              botShareAfter: sql`excluded.bot_share_after`,
            },
          })
          .returning({ ...getTableColumns(trafficAnomalies), created: sql<boolean>`xmax = 0` });
        return rows.map(({ created, ...row }) => ({ ...toRecord(row), created }));
      }),
    list: (project, window) =>
      attempt("Could not list the anomalies", async () => {
        const matching = and(
          eq(trafficAnomalies.projectId, project),
          gte(trafficAnomalies.day, window.from),
          lte(trafficAnomalies.day, window.to),
          window.status === "all" ? undefined : eq(trafficAnomalies.status, window.status),
        );
        const [total] = await db.select({ total: count() }).from(trafficAnomalies).where(matching);
        const rows = await db
          .select()
          .from(trafficAnomalies)
          .where(matching)
          .orderBy(desc(trafficAnomalies.day), trafficAnomalies.metric, trafficAnomalies.id)
          .limit(window.limit)
          .offset(window.offset);
        return { rows: rows.map(toRecord), total: total?.total ?? 0 };
      }),
    setStatus: (project, id, status) =>
      attempt("Could not change the anomaly", async () => {
        const uuid = storedId(id);
        if (!uuid) return null;
        const [row] = await db
          .update(trafficAnomalies)
          .set({
            status,
            dismissedAt:
              status === "dismissed" ? sql`coalesce(${trafficAnomalies.dismissedAt}, now())` : null,
          })
          .where(and(eq(trafficAnomalies.projectId, project), eq(trafficAnomalies.id, uuid)))
          .returning();
        return row ? toRecord(row) : null;
      }),
  };
}
