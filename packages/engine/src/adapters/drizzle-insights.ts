import { and, asc, eq, ne, sql } from "drizzle-orm";

import { boards, insights } from "../db/schema";
import type { InsightStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";

/**
 * @name drizzleInsights
 * @description The `InsightStore` on the `insights` and `boards` tables. Making a board public
 * first takes the flag off the project's other board, and removing an insight takes it off every
 * board.
 *
 * @example
 * await drizzleInsights(db).boards("skriuw");
 */
export function drizzleInsights(db: Database): InsightStore {
  function oneInsight(project: string, id: string) {
    return and(eq(insights.projectId, project), eq(insights.id, id));
  }

  function oneBoard(project: string, id: string) {
    return and(eq(boards.projectId, project), eq(boards.id, id));
  }

  async function unpublishOthers(project: string, id: string) {
    await db
      .update(boards)
      .set({ public: false })
      .where(and(eq(boards.projectId, project), ne(boards.id, id)));
  }

  return {
    insights: (project) =>
      attempt("Could not list the insights", () =>
        db
          .select()
          .from(insights)
          .where(eq(insights.projectId, project))
          .orderBy(asc(insights.name), asc(insights.id)),
      ),
    insight: (project, id) =>
      attempt("Could not read the insight", async () => {
        const [row] = await db.select().from(insights).where(oneInsight(project, id));
        return row ?? null;
      }),
    createInsight: (project, insight) =>
      attempt("Could not save the insight", async () => {
        const [row] = await db
          .insert(insights)
          .values({ id: `ins_${crypto.randomUUID()}`, projectId: project, ...insight })
          .returning();
        if (!row) throw new Error("The insight was not stored");
        return row;
      }),
    updateInsight: (project, id, patch) =>
      attempt("Could not update the insight", async () => {
        const [row] = await db
          .update(insights)
          .set({ ...patch, updatedAt: sql`now()` })
          .where(oneInsight(project, id))
          .returning();
        return row ?? null;
      }),
    removeInsight: (project, id) =>
      attempt("Could not delete the insight", async () => {
        const rows = await db
          .delete(insights)
          .where(oneInsight(project, id))
          .returning({ id: insights.id });
        if (rows.length === 0) return false;
        await db.execute(sql`UPDATE boards SET items = COALESCE((
            SELECT jsonb_agg(item ORDER BY position)
            FROM jsonb_array_elements(items) WITH ORDINALITY AS listed(item, position)
            WHERE item->>'insight' <> ${id}
          ), '[]'::jsonb)
          WHERE project_id = ${project}`);
        return true;
      }),
    boards: (project) =>
      attempt("Could not list the boards", () =>
        db
          .select()
          .from(boards)
          .where(eq(boards.projectId, project))
          .orderBy(asc(boards.name), asc(boards.id)),
      ),
    board: (project, id) =>
      attempt("Could not read the board", async () => {
        const [row] = await db.select().from(boards).where(oneBoard(project, id));
        return row ?? null;
      }),
    createBoard: (project, board) =>
      attempt("Could not save the board", async () => {
        const id = `brd_${crypto.randomUUID()}`;
        if (board.public) await unpublishOthers(project, id);
        const [row] = await db
          .insert(boards)
          .values({ id, projectId: project, ...board })
          .returning();
        if (!row) throw new Error("The board was not stored");
        return row;
      }),
    updateBoard: (project, id, patch) =>
      attempt("Could not update the board", async () => {
        if (patch.public) await unpublishOthers(project, id);
        const [row] = await db
          .update(boards)
          .set({ ...patch, updatedAt: sql`now()` })
          .where(oneBoard(project, id))
          .returning();
        return row ?? null;
      }),
    removeBoard: (project, id) =>
      attempt("Could not delete the board", async () => {
        const rows = await db
          .delete(boards)
          .where(oneBoard(project, id))
          .returning({ id: boards.id });
        return rows.length > 0;
      }),
  };
}
