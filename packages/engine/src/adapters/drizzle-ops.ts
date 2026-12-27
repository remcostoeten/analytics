import { ok } from "@spoar/shared/result";
import { sql } from "drizzle-orm";
import { botThreshold, CruxMetric, isOneOf, JobName } from "@spoar/contract";

import { scoreSessions } from "../jobs/session-signals";
import type { OpsStore } from "../ports";
import { dayMs } from "../utilities/days";
import type { Database } from "./drizzle";
import {
  attempt,
  botReason,
  dated,
  nullableNumber,
  nullableText,
  numeric,
  selectRows,
  textual,
} from "./drizzle-rows";

const isJobName = isOneOf(JobName);
const isCruxMetric = isOneOf(CruxMetric);
const topReasons = 5;
const rateLimitDays = 1;

function hourOf(at: Date) {
  const hour = new Date(at);
  hour.setUTCMinutes(0, 0, 0);
  return hour.toISOString();
}

const batchedTables = ["events", "visitors", "sessions", "rollup_daily", "web_vitals", "issues"];
const wholeTables = [
  "rollup_vitals",
  "error_rules",
  "speed_checks",
  "actions",
  "segments",
  "insights",
  "boards",
  "share_links",
];

async function purgeDeletedProjects(db: Database, batch: number) {
  const gone = sql`SELECT id FROM deleted_projects`;
  let deleted = 0;
  for (const table of batchedTables) {
    const name = sql.raw(table);
    const rows = await selectRows(
      db,
      sql`DELETE FROM ${name} WHERE id IN (
          SELECT id FROM ${name} WHERE project_id IN (${gone}) LIMIT ${batch})
        RETURNING id`,
    );
    deleted += rows.length;
  }
  const lines = await selectRows(
    db,
    sql`DELETE FROM logs WHERE id IN (
        SELECT id FROM logs WHERE project IN (${gone}) LIMIT ${batch})
      RETURNING id`,
  );
  deleted += lines.length;
  for (const table of wholeTables) {
    const name = sql.raw(table);
    const rows = await selectRows(
      db,
      sql`DELETE FROM ${name} WHERE project_id IN (${gone}) RETURNING project_id`,
    );
    deleted += rows.length;
  }
  await db.execute(
    sql`DELETE FROM deleted_projects d
      WHERE NOT EXISTS (SELECT 1 FROM events WHERE project_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM visitors WHERE project_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM sessions WHERE project_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM rollup_daily WHERE project_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM web_vitals WHERE project_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM issues WHERE project_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM logs WHERE project = d.id)`,
  );
  return deleted;
}

/**
 * @name drizzleOps
 * @description The `OpsStore` on Postgres: hourly ingest counters, the job history, bot and
 * ingest numbers since a moment, retention cleanup in batches of events, sessions, speed
 * rows, log lines, traffic anomalies and finished alert deliveries past `retention_days` for projects with
 * `retention_enabled` on (others keep them), expired widget tokens, rate limit rows older than a day, and the
 * rows of deleted projects until none are left, the session layer of bot detection over a range, and the Chrome UX Report checks.
 *
 * @example
 * await drizzleOps(db).metrics(new Date(Date.now() - 86_400_000));
 */
export function drizzleOps(db: Database): OpsStore {
  return {
    countIngest: (at, count) =>
      attempt("Could not count the ingest request", async () => {
        await db.execute(
          sql`INSERT INTO ingest_counts (hour_start, requests, accepted, duplicates, rejected, rate_limited)
            VALUES (${hourOf(at)}::timestamptz, ${count.requests}, ${count.accepted}, ${count.duplicates},
              ${count.rejected}, ${count.rateLimited})
            ON CONFLICT (hour_start) DO UPDATE SET
              requests = ingest_counts.requests + excluded.requests,
              accepted = ingest_counts.accepted + excluded.accepted,
              duplicates = ingest_counts.duplicates + excluded.duplicates,
              rejected = ingest_counts.rejected + excluded.rejected,
              rate_limited = ingest_counts.rate_limited + excluded.rate_limited`,
        );
        return null;
      }),
    recordJob: (run) =>
      attempt("Could not record the job run", async () => {
        await db.execute(
          sql`INSERT INTO job_runs (job, started_at, status, duration_ms, rows_written, rows_deleted, message)
            VALUES (${run.job}, ${run.startedAt.toISOString()}::timestamptz, ${run.status},
              ${Math.round(run.durationMs)}, ${run.rowsWritten}, ${run.rowsDeleted}, ${run.message})`,
        );
        return null;
      }),
    metrics: (since) =>
      attempt("Could not read the operations metrics", async () => {
        const from = since.toISOString();
        const [ingest] = await selectRows(
          db,
          sql`SELECT coalesce(sum(requests), 0) AS requests, coalesce(sum(accepted), 0) AS accepted,
              coalesce(sum(duplicates), 0) AS duplicates, coalesce(sum(rejected), 0) AS rejected,
              coalesce(sum(rate_limited), 0) AS rate_limited
            FROM ingest_counts WHERE hour_start >= date_trunc('hour', ${from}::timestamptz)`,
        );
        const [bots] = await selectRows(
          db,
          sql`SELECT count(*) AS events FROM events
            WHERE received_at >= ${from}::timestamptz AND bot_score >= ${botThreshold}`,
        );
        const reasons = await selectRows(
          db,
          sql`SELECT reason, count(*) AS events
            FROM events, unnest(bot_reasons) AS reason
            WHERE received_at >= ${from}::timestamptz AND bot_score >= ${botThreshold}
            GROUP BY reason ORDER BY count(*) DESC, reason LIMIT ${topReasons}`,
        );
        const jobs = await selectRows(
          db,
          sql`SELECT DISTINCT ON (job) job, started_at, status, duration_ms, rows_written, rows_deleted, message
            FROM job_runs ORDER BY job, started_at DESC`,
        );
        const checks = await selectRows(
          db,
          sql`SELECT project_id, metric, checked_at, ours, crux, gap, flagged
            FROM speed_checks ORDER BY flagged DESC, project_id, metric`,
        );
        return {
          ingest: {
            requests: numeric(ingest?.requests),
            accepted: numeric(ingest?.accepted),
            duplicates: numeric(ingest?.duplicates),
            rejected: numeric(ingest?.rejected),
            rateLimited: numeric(ingest?.rate_limited),
          },
          bots: {
            scoredAbove50: numeric(bots?.events),
            topReasons: reasons.flatMap((row) => {
              const reason = botReason(row.reason);
              return reason === null ? [] : [{ reason, events: numeric(row.events) }];
            }),
          },
          jobs: jobs.flatMap((row) => {
            const job = textual(row.job);
            if (!isJobName(job)) return [];
            return [
              {
                job,
                startedAt: dated(row.started_at),
                status: row.status === "failed" ? ("failed" as const) : ("ok" as const),
                durationMs: numeric(row.duration_ms),
                rowsWritten: nullableNumber(row.rows_written),
                rowsDeleted: nullableNumber(row.rows_deleted),
                message: nullableText(row.message),
              },
            ];
          }),
          speedChecks: checks.flatMap((row) => {
            const metric = textual(row.metric);
            if (!isCruxMetric(metric)) return [];
            return [
              {
                projectId: textual(row.project_id),
                metric,
                checkedAt: dated(row.checked_at),
                ours: nullableNumber(row.ours),
                crux: nullableNumber(row.crux),
                gap: nullableNumber(row.gap),
                flagged: row.flagged === true,
              },
            ];
          }),
        };
      }),
    scoreSessions: (from, to) =>
      attempt("Could not score the sessions", () => scoreSessions(db, { from, to }, false)),
    cleanup: (now, batch) =>
      attempt("Could not clean up expired rows", async () => {
        const at = now.toISOString();
        const events = await selectRows(
          db,
          sql`DELETE FROM events WHERE id IN (
              SELECT e.id FROM events e JOIN projects p ON p.id = e.project_id
              WHERE p.retention_enabled AND e.ts < ${at}::timestamptz - make_interval(days => p.retention_days)
              LIMIT ${batch})
            RETURNING id`,
        );
        const sessions = await selectRows(
          db,
          sql`DELETE FROM sessions WHERE id IN (
              SELECT s.id FROM sessions s JOIN projects p ON p.id = s.project_id
              WHERE p.retention_enabled AND s.last_event_at < ${at}::timestamptz - make_interval(days => p.retention_days)
              LIMIT ${batch})
            RETURNING id`,
        );
        const vitals = await selectRows(
          db,
          sql`DELETE FROM web_vitals WHERE id IN (
              SELECT w.id FROM web_vitals w JOIN projects p ON p.id = w.project_id
              WHERE p.retention_enabled AND w.ts < ${at}::timestamptz - make_interval(days => p.retention_days)
              LIMIT ${batch})
            RETURNING id`,
        );
        const limits = await selectRows(
          db,
          sql`DELETE FROM rate_limits
            WHERE window_start < ${at}::timestamptz - make_interval(days => ${rateLimitDays})
            RETURNING key`,
        );
        const signIns = await selectRows(
          db,
          sql`DELETE FROM auth_rate_limit
            WHERE last_request < ${now.getTime() - rateLimitDays * dayMs}
            RETURNING id`,
        );
        const deliveries = await selectRows(
          db,
          sql`DELETE FROM alert_deliveries WHERE id IN (
              SELECT d.id FROM alert_deliveries d
              JOIN alert_targets t ON t.id = d.target_id
              JOIN projects p ON p.id = t.project_id
              WHERE p.retention_enabled AND d.status IN ('sent', 'failed')
                AND d.created_at < ${at}::timestamptz - make_interval(days => p.retention_days)
              LIMIT ${batch})
            RETURNING id`,
        );
        const lines = await selectRows(
          db,
          sql`DELETE FROM logs WHERE id IN (
              SELECT l.id FROM logs l JOIN projects p ON p.id = l.project
              WHERE p.retention_enabled
                AND l.ts < ${at}::timestamptz - make_interval(days => p.retention_days)
              LIMIT ${batch})
            RETURNING id`,
        );
        const anomalies = await selectRows(
          db,
          sql`DELETE FROM traffic_anomalies WHERE id IN (
              SELECT a.id FROM traffic_anomalies a JOIN projects p ON p.id = a.project_id
              WHERE p.retention_enabled
                AND a.day < ((${at}::timestamptz - make_interval(days => p.retention_days)) AT TIME ZONE 'UTC')::date
              LIMIT ${batch})
            RETURNING id`,
        );
        const tokens = await selectRows(
          db,
          sql`DELETE FROM api_tokens WHERE kind = 'widget' AND expires_at < ${at}::timestamptz
            RETURNING id`,
        );
        const purged = await purgeDeletedProjects(db, batch);
        return {
          rowsDeleted:
            events.length +
            sessions.length +
            vitals.length +
            limits.length +
            signIns.length +
            deliveries.length +
            lines.length +
            anomalies.length +
            tokens.length +
            purged,
        };
      }),
    checkTargets: () =>
      attempt("Could not read the projects to check", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT id, domain FROM projects WHERE domain IS NOT NULL AND domain <> '' ORDER BY id`,
        );
        return rows.map((row) => ({ projectId: textual(row.id), domain: textual(row.domain) }));
      }),
    saveChecks: async (checks) => {
      if (checks.length === 0) return ok(null);
      return attempt("Could not save the speed checks", async () => {
        await db.execute(
          sql`INSERT INTO speed_checks (project_id, metric, checked_at, ours, crux, gap, flagged)
            VALUES ${sql.join(
              checks.map(
                (check) =>
                  sql`(${check.projectId}, ${check.metric}, ${check.checkedAt.toISOString()}::timestamptz,
                    ${check.ours}, ${check.crux}, ${check.gap}, ${check.flagged})`,
              ),
              sql`, `,
            )}
            ON CONFLICT (project_id, metric) DO UPDATE SET checked_at = excluded.checked_at,
              ours = excluded.ours, crux = excluded.crux, gap = excluded.gap, flagged = excluded.flagged`,
        );
        return null;
      });
    },
  };
}
