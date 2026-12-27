import { sql } from "drizzle-orm";

import type { SourceMapIndex, SourceMapKey, SourceMapRecord } from "../ports/source-maps";
import type { Database } from "./drizzle";
import { attempt, dated, numeric, selectRows, textual } from "./drizzle-rows";
import type { Row } from "./drizzle-rows";

function recordOf(row: Row): SourceMapRecord {
  return {
    projectId: textual(row.project_id),
    release: textual(row.release),
    file: textual(row.file),
    bytes: numeric(row.bytes),
    createdAt: dated(row.created_at),
  };
}

function tuples(maps: SourceMapKey[]) {
  return sql.join(
    maps.map((map) => sql`(${map.projectId}, ${map.release}, ${map.file})`),
    sql`, `,
  );
}

/**
 * @name drizzleSourceMaps
 * @description The `SourceMapIndex` on `source_maps`, one row per uploaded map. `due` lists the
 * maps of deleted projects and, for projects with automatic deletion on, those past retention.
 *
 * @example
 * await drizzleSourceMaps(db).has({ projectId: "shop", release: "1.2.0", file: "app.js" });
 */
export function drizzleSourceMaps(db: Database): SourceMapIndex {
  return {
    add: (map, at) =>
      attempt("Could not store the source map", async () => {
        await db.execute(
          sql`INSERT INTO source_maps (project_id, release, file, bytes, created_at)
            VALUES (${map.projectId}, ${map.release}, ${map.file}, ${map.bytes},
              ${at.toISOString()}::timestamptz)
            ON CONFLICT (project_id, release, file)
            DO UPDATE SET bytes = excluded.bytes, created_at = excluded.created_at`,
        );
      }),
    list: (project, release) =>
      attempt("Could not list the source maps", async () => {
        const only = release === null ? sql`` : sql`AND release = ${release}`;
        const rows = await selectRows(
          db,
          sql`SELECT * FROM source_maps WHERE project_id = ${project} ${only}
            ORDER BY created_at DESC, release, file LIMIT 500`,
        );
        return rows.map(recordOf);
      }),
    has: (map) =>
      attempt("Could not read the source map", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT 1 FROM source_maps WHERE project_id = ${map.projectId}
            AND release = ${map.release} AND file = ${map.file}`,
        );
        return rows.length > 0;
      }),
    due: (now, batch) =>
      attempt("Could not find expired source maps", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT m.* FROM source_maps m
            LEFT JOIN projects p ON p.id = m.project_id
            WHERE p.id IS NULL OR (p.retention_enabled
              AND m.created_at < ${now.toISOString()}::timestamptz - make_interval(days => p.retention_days))
            LIMIT ${batch}`,
        );
        return rows.map(recordOf);
      }),
    remove: (maps) =>
      attempt("Could not delete the source maps", async () => {
        if (maps.length === 0) return 0;
        const rows = await selectRows(
          db,
          sql`DELETE FROM source_maps WHERE (project_id, release, file) IN (${tuples(maps)})
            RETURNING file`,
        );
        return rows.length;
      }),
  };
}
