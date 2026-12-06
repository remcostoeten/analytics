import { builtInEvents } from "@spoar/contract";
import type { BuiltInEvent } from "@spoar/contract";
import { sql } from "drizzle-orm";

import type { PrivacyStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt, selectRows } from "./drizzle-rows";

const known = new Set<string>(builtInEvents);

function isBuiltIn(name: unknown): name is BuiltInEvent {
  return typeof name === "string" && known.has(name);
}

/**
 * @name drizzlePrivacy
 * @description The `PrivacyStore` on `events`: which of the given built-in event names arrived for
 * a project since a moment, one indexed existence check per name on `(project_id, name, ts)`.
 *
 * @example
 * const seen = await drizzlePrivacy(db).observed("docs", ["error", "web_vital"], since);
 */
export function drizzlePrivacy(db: Database): PrivacyStore {
  return {
    observed: (project, names, since) =>
      attempt("Could not read the observed events", async () => {
        if (names.length === 0) return [];
        const list = sql.join(
          names.map((name) => sql`(${name})`),
          sql`, `,
        );
        const rows = await selectRows(
          db,
          sql`SELECT wanted.name FROM (VALUES ${list}) AS wanted(name)
            WHERE EXISTS (
              SELECT 1 FROM events
              WHERE events.project_id = ${project}
                AND events.name = wanted.name
                AND events.ts >= ${since.toISOString()}
            )`,
        );
        return rows.map((row) => row.name).filter(isBuiltIn);
      }),
  };
}
