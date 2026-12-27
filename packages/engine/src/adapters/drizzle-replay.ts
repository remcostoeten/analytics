import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { ReplayChunk, ReplayFilters, ReplayIndex, ReplayRecord } from "../ports/replay";
import { startOfDay } from "../utilities/days";
import type { Database } from "./drizzle";
import { attempt, dated, numeric, selectRows, textual } from "./drizzle-rows";
import type { Row } from "./drizzle-rows";

const recording = sql`c.session_id, min(c.visitor_id) AS visitor_id, min(c.created_at) AS started_at,
  max(c.created_at) AS ended_at, count(*) AS chunks, sum(c.bytes) AS bytes`;

function recordOf(row: Row): ReplayRecord {
  return {
    session: textual(row.session_id),
    visitor: textual(row.visitor_id),
    startedAt: dated(row.started_at),
    endedAt: dated(row.ended_at),
    chunks: numeric(row.chunks),
    bytes: numeric(row.bytes),
  };
}

function chunkOf(row: Row): ReplayChunk {
  return {
    projectId: textual(row.project_id),
    session: textual(row.session_id),
    seq: numeric(row.seq),
  };
}

// Whether any stored event of the recording's session matches.
function sessionHas(condition: SQL) {
  return sql`AND EXISTS (SELECT 1 FROM events e
    WHERE e.project_id = c.project_id AND e.session_id = c.session_id AND ${condition})`;
}

function conditions({ visitor, sessions, page, country, errors }: ReplayFilters) {
  const parts: SQL[] = [];
  if (visitor !== null) parts.push(sql`AND c.visitor_id = ${visitor}`);
  if (sessions?.length) {
    const listed = sql.join(
      sessions.map((session) => sql`${session}`),
      sql`, `,
    );
    parts.push(sql`AND c.session_id IN (${listed})`);
  }
  if (page) parts.push(sessionHas(sql`e.path = ${page}`));
  if (country) parts.push(sessionHas(sql`e.country = ${country}`));
  if (errors) parts.push(sessionHas(sql`e.name = 'error'`));
  return sql.join(parts, sql` `);
}

function longerThan({ minSeconds }: ReplayFilters) {
  if (!minSeconds) return sql``;
  return sql`HAVING max(c.created_at) - min(c.created_at) >= make_interval(secs => ${minSeconds})`;
}

function tuples(chunks: ReplayChunk[]): SQL {
  return sql.join(
    chunks.map((chunk) => sql`(${chunk.projectId}, ${chunk.session}, ${chunk.seq}::int)`),
    sql`, `,
  );
}

/**
 * @name drizzleReplays
 * @description The `ReplayIndex` on `replay_chunks`, one row per stored chunk. A recording is the
 * rows of its session, so a retried chunk never counts twice.
 *
 * @example
 * await drizzleReplays(db).find("docs", "s1");
 */
export function drizzleReplays(db: Database): ReplayIndex {
  return {
    add: (chunk, at, dailyBytes) =>
      attempt("Could not store the replay chunk", async () => {
        const day = startOfDay(at).toISOString();
        const [state] = await selectRows(
          db,
          sql`SELECT
              coalesce(sum(bytes) FILTER (WHERE created_at >= ${day}::timestamptz
                AND NOT (session_id = ${chunk.session} AND seq = ${chunk.seq})), 0) AS used,
              bool_or(session_id = ${chunk.session} AND visitor_id <> ${chunk.visitor}) AS taken
            FROM replay_chunks WHERE project_id = ${chunk.projectId}
              AND (created_at >= ${day}::timestamptz OR session_id = ${chunk.session})`,
        );
        if (state?.taken === true) return "taken" as const;
        if (numeric(state?.used) + chunk.bytes > dailyBytes) return "full" as const;
        await db.execute(
          sql`INSERT INTO replay_chunks (project_id, session_id, seq, visitor_id, bytes, created_at)
            VALUES (${chunk.projectId}, ${chunk.session}, ${chunk.seq}, ${chunk.visitor},
              ${chunk.bytes}, ${at.toISOString()}::timestamptz)
            ON CONFLICT (project_id, session_id, seq) DO UPDATE SET bytes = excluded.bytes`,
        );
        return "added" as const;
      }),
    list: (project, { limit, offset, ...filters }) =>
      attempt("Could not list the replays", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT ${recording}, count(*) OVER () AS total FROM replay_chunks c
            WHERE c.project_id = ${project} ${conditions(filters)}
            GROUP BY c.session_id ${longerThan(filters)} ORDER BY started_at DESC, c.session_id
            LIMIT ${limit} OFFSET ${offset}`,
        );
        return { rows: rows.map(recordOf), total: numeric(rows[0]?.total) };
      }),
    find: (project, session) =>
      attempt("Could not read the replay", async () => {
        const [row] = await selectRows(
          db,
          sql`SELECT ${recording}, array_agg(c.seq ORDER BY c.seq) AS seqs FROM replay_chunks c
            WHERE c.project_id = ${project} AND c.session_id = ${session} GROUP BY c.session_id`,
        );
        if (!row) return null;
        return { ...recordOf(row), seqs: Array.isArray(row.seqs) ? row.seqs.map(numeric) : [] };
      }),
    due: (now, batch) =>
      attempt("Could not find expired replays", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT c.project_id, c.session_id, c.seq FROM replay_chunks c
            LEFT JOIN projects p ON p.id = c.project_id
            WHERE p.id IS NULL OR (p.retention_enabled
              AND c.created_at < ${now.toISOString()}::timestamptz - make_interval(days => p.retention_days))
            LIMIT ${batch}`,
        );
        return rows.map(chunkOf);
      }),
    remove: (chunks) =>
      attempt("Could not delete the replay rows", async () => {
        if (chunks.length === 0) return 0;
        const rows = await selectRows(
          db,
          sql`DELETE FROM replay_chunks WHERE (project_id, session_id, seq) IN (${tuples(chunks)})
            RETURNING seq`,
        );
        return rows.length;
      }),
  };
}
