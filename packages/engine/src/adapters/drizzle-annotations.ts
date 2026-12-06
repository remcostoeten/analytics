import { and, asc, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { botThreshold } from "@spoar/contract";

import { annotations } from "../db/schema";
import type { AnnotationRecord, AnnotationStore } from "../ports";
import { maxReleaseTitleName, releaseTitlePrefix } from "../releases/title";
import type { Database } from "./drizzle";
import { attempt, selectRows, textual } from "./drizzle-rows";

const human = sql.raw(
  `e.bot_score < ${botThreshold} AND NOT COALESCE(e.is_preview, false) AND NOT COALESCE(e.is_internal, false) AND NOT COALESCE(e.is_localhost, false)`,
);

function toRecord(row: typeof annotations.$inferSelect): AnnotationRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    date: row.date,
    endDate: row.endDate,
    kind: row.kind,
    note: row.note,
    url: row.url,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * @name drizzleAnnotations
 * @description The `AnnotationStore` on the `annotations` table. Every call is scoped to one
 * project; `list` answers the annotations that overlap `[from, to)`, by date, and new ids are
 * `ann_` plus a random UUID. Any update turns an automatic annotation into a manual one, so it is
 * never recreated or overwritten. `createAuto` inserts with `source = 'auto'` and answers null
 * when the unique index already holds that release title; `releaseSightings` lists the releases on
 * production human events in `[from, to)` that have no release annotation by that title yet, with
 * the first time each was seen.
 *
 * @example
 * await drizzleAnnotations(db).create("skriuw", { title: "v2.0", date, endDate: null, kind: "release", note: null, url: null });
 */
export function drizzleAnnotations(db: Database): AnnotationStore {
  function scoped(project: string, id: string) {
    return and(eq(annotations.projectId, project), eq(annotations.id, id));
  }

  return {
    list: (project, window) =>
      attempt("Could not list the annotations", async () => {
        const overlaps = and(
          eq(annotations.projectId, project),
          lt(annotations.date, window.to),
          gte(sql`coalesce(${annotations.endDate}, ${annotations.date})`, window.from),
        );
        const [total] = await db.select({ total: count() }).from(annotations).where(overlaps);
        const rows = await db
          .select()
          .from(annotations)
          .where(overlaps)
          .orderBy(asc(annotations.date), asc(annotations.id))
          .limit(window.limit)
          .offset(window.offset);
        return { rows: rows.map(toRecord), total: total?.total ?? 0 };
      }),
    get: (project, id) =>
      attempt("Could not read the annotation", async () => {
        const [row] = await db.select().from(annotations).where(scoped(project, id));
        return row ? toRecord(row) : null;
      }),
    create: (project, annotation) =>
      attempt("Could not save the annotation", async () => {
        const [row] = await db
          .insert(annotations)
          .values({ id: `ann_${crypto.randomUUID()}`, projectId: project, ...annotation })
          .returning();
        if (!row) throw new Error("The annotation was not stored");
        return toRecord(row);
      }),
    update: (project, id, patch) =>
      attempt("Could not update the annotation", async () => {
        const [row] = await db
          .update(annotations)
          .set({ ...patch, source: "manual", updatedAt: sql`now()` })
          .where(scoped(project, id))
          .returning();
        return row ? toRecord(row) : null;
      }),
    remove: (project, id) =>
      attempt("Could not delete the annotation", async () => {
        const rows = await db
          .delete(annotations)
          .where(scoped(project, id))
          .returning({ id: annotations.id });
        return rows.length > 0;
      }),
    findRelease: (project, title) =>
      attempt("Could not read the release annotation", async () => {
        const [row] = await db
          .select()
          .from(annotations)
          .where(
            and(
              eq(annotations.projectId, project),
              eq(annotations.kind, "release"),
              eq(annotations.title, title),
            ),
          )
          .orderBy(desc(sql`${annotations.source} = 'manual'`), asc(annotations.createdAt))
          .limit(1);
        return row ? toRecord(row) : null;
      }),
    createAuto: (project, annotation) =>
      attempt("Could not save the release annotation", async () => {
        const [row] = await db
          .insert(annotations)
          .values({
            id: `ann_${crypto.randomUUID()}`,
            projectId: project,
            ...annotation,
            source: "auto",
          })
          .onConflictDoNothing({
            target: [annotations.projectId, annotations.title],
            where: sql`source = 'auto' AND kind = 'release'`,
          })
          .returning();
        return row ? toRecord(row) : null;
      }),
    releaseSightings: (from, to) =>
      attempt("Could not read new releases", async () => {
        const rows = await selectRows(
          db,
          sql`WITH seen AS (
              SELECT DISTINCT e.project_id, e.meta->>'release' AS release
              FROM events e
              WHERE e.ts >= ${from.toISOString()}::timestamptz AND e.ts < ${to.toISOString()}::timestamptz
                AND e.meta->>'release' IS NOT NULL AND ${human}
            ), fresh AS (
              SELECT s.project_id, s.release FROM seen s
              JOIN projects p ON p.id = s.project_id
              WHERE btrim(s.release) <> '' AND char_length(s.release) <= ${maxReleaseTitleName}
                AND NOT EXISTS (
                  SELECT 1 FROM annotations a
                  WHERE a.project_id = s.project_id AND a.kind = 'release'
                    AND a.title = ${releaseTitlePrefix} || s.release
                )
            )
            SELECT f.project_id, f.release,
              (SELECT min(e.ts) FROM events e
                WHERE e.project_id = f.project_id AND e.meta->>'release' = f.release AND ${human}) AS first_seen
            FROM fresh f ORDER BY 1, 3`,
        );
        return rows.map((row) => ({
          projectId: textual(row.project_id),
          release: textual(row.release),
          firstSeen: new Date(textual(row.first_seen)),
        }));
      }),
  };
}
