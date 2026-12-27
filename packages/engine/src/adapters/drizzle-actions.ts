import type { ActionMatcher } from "@spoar/contract";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { actions } from "../db/schema";
import type { ActionStore } from "../ports";
import { environmentCondition, trafficCondition } from "../reads/scope";
import type { Database } from "./drizzle";
import { attempt, dated, numeric, selectRows, textual } from "./drizzle-rows";

const human = sql`${trafficCondition("human")} AND ${environmentCondition("production")}`;

// The event names the matchers can hit, so a count walks the (project_id, name, ts) index.
function namesOf(matchers: ActionMatcher[]) {
  const names = matchers.map((matcher) => {
    if ("event" in matcher) return matcher.event;
    return "autocapture" in matcher ? "autocapture" : "pageview";
  });
  return [...new Set(names)];
}

/**
 * @name drizzleActions
 * @description The `ActionStore` on the `actions` table. `create` answers null when the project
 * already has an action by that name, `triggered` lists the actions of those projects that alert,
 * and `countMatches` counts human production events in `[from, to)` that any matcher hits.
 *
 * @example
 * await drizzleActions(db).countMatches("skriuw", [{ event: "signup" }], from, to);
 */
export function drizzleActions(db: Database): ActionStore {
  function matching(project: string, matchers: ActionMatcher[], from: Date, to: Date) {
    const names = sql.join(
      namesOf(matchers).map((name) => sql`${name}`),
      sql`, `,
    );
    return sql`FROM events e
      WHERE e.project_id = ${project} AND e.name IN (${names})
        AND e.ts >= ${from.toISOString()}::timestamptz AND e.ts < ${to.toISOString()}::timestamptz
        AND ${human}
        AND action_matches(${JSON.stringify(matchers)}::jsonb, e.name, e.meta, e.path)`;
  }

  function scoped(project: string, id: string) {
    return and(eq(actions.projectId, project), eq(actions.id, id));
  }

  return {
    list: (project) =>
      attempt("Could not list the actions", () =>
        db.select().from(actions).where(eq(actions.projectId, project)).orderBy(asc(actions.name)),
      ),
    get: (project, id) =>
      attempt("Could not read the action", async () => {
        const [row] = await db.select().from(actions).where(scoped(project, id));
        return row ?? null;
      }),
    create: (project, action) =>
      attempt("Could not save the action", async () => {
        const [row] = await db
          .insert(actions)
          .values({ id: `act_${crypto.randomUUID()}`, projectId: project, ...action })
          .onConflictDoNothing()
          .returning();
        return row ?? null;
      }),
    update: (project, id, patch) =>
      attempt("Could not update the action", async () => {
        const [row] = await db
          .update(actions)
          .set({ ...patch, updatedAt: sql`now()` })
          .where(scoped(project, id))
          .returning();
        return row ?? null;
      }),
    remove: (project, id) =>
      attempt("Could not delete the action", async () => {
        const rows = await db
          .delete(actions)
          .where(scoped(project, id))
          .returning({ id: actions.id });
        return rows.length > 0;
      }),
    nameTaken: (project, name) =>
      attempt("Could not read the actions", async () => {
        const rows = await db
          .select({ id: actions.id })
          .from(actions)
          .where(and(eq(actions.projectId, project), eq(actions.name, name)));
        return rows.length > 0;
      }),
    triggered: (projects) =>
      attempt("Could not list the alerting actions", async () => {
        if (projects.length === 0) return [];
        return db
          .select()
          .from(actions)
          .where(and(inArray(actions.projectId, projects), isNotNull(actions.trigger)));
      }),
    matches: (project, matchers, from, to, limit) =>
      attempt("Could not read the matches", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT e.id, e.name, e.path, e.ts ${matching(project, matchers, from, to)}
            ORDER BY e.ts, e.id LIMIT ${limit}`,
        );
        return rows.map((row) => ({
          id: textual(String(row.id)),
          name: textual(row.name),
          path: textual(row.path ?? ""),
          at: dated(row.ts),
        }));
      }),
    countMatches: (project, matchers, from, to) =>
      attempt("Could not count the matches", async () => {
        const [row] = await selectRows(
          db,
          sql`SELECT count(*) AS matches ${matching(project, matchers, from, to)}`,
        );
        return numeric(row?.matches ?? 0);
      }),
  };
}
