import { and, asc, eq, sql } from "drizzle-orm";

import { segments } from "../db/schema";
import type { SegmentStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";

/**
 * @name drizzleSegments
 * @description The `SegmentStore` on the `segments` table. `create` answers null when the project
 * already has a segment by that name.
 *
 * @example
 * await drizzleSegments(db).byName("skriuw", "dutch-mobile");
 */
export function drizzleSegments(db: Database): SegmentStore {
  function scoped(project: string, id: string) {
    return and(eq(segments.projectId, project), eq(segments.id, id));
  }

  return {
    list: (project) =>
      attempt("Could not list the segments", () =>
        db
          .select()
          .from(segments)
          .where(eq(segments.projectId, project))
          .orderBy(asc(segments.name)),
      ),
    byName: (project, name) =>
      attempt("Could not read the segment", async () => {
        const [row] = await db
          .select()
          .from(segments)
          .where(and(eq(segments.projectId, project), eq(segments.name, name)));
        return row ?? null;
      }),
    get: (project, id) =>
      attempt("Could not read the segment", async () => {
        const [row] = await db.select().from(segments).where(scoped(project, id));
        return row ?? null;
      }),
    create: (project, segment) =>
      attempt("Could not save the segment", async () => {
        const [row] = await db
          .insert(segments)
          .values({ id: `seg_${crypto.randomUUID()}`, projectId: project, ...segment })
          .onConflictDoNothing()
          .returning();
        return row ?? null;
      }),
    update: (project, id, patch) =>
      attempt("Could not update the segment", async () => {
        const [row] = await db
          .update(segments)
          .set({ ...patch, updatedAt: sql`now()` })
          .where(scoped(project, id))
          .returning();
        return row ?? null;
      }),
    remove: (project, id) =>
      attempt("Could not delete the segment", async () => {
        const rows = await db
          .delete(segments)
          .where(scoped(project, id))
          .returning({ id: segments.id });
        return rows.length > 0;
      }),
  };
}
