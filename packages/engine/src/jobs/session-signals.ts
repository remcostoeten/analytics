import { botThreshold } from "@spoar/contract";
import { and, gte, lt, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../adapters/drizzle";
import { events, sessions } from "../db/schema";
import type { Signal } from "../define";
import type { Range } from "../ports/paging";
import { serverVisitor } from "../reads/server-visitor";
import { ipFanout, sessionVelocity } from "../signals";

export type { Range };

export type SessionReport = {
  velocity: number;
  fanout: number;
};

const pageviewsPerMinute = 30;
const minimumPageviews = 10;
const steadyPageviews = 6;
const steadyJitterMs = 100;
const visitorsPerIpDay = 20;

function inRange(range: Range) {
  return and(gte(events.ts, range.from), lt(events.ts, range.to));
}

function fastSessions(range: Range): SQL {
  return sql`(${events.projectId}, ${events.sessionId}) IN (
    SELECT project_id, session_id FROM (
      SELECT project_id, session_id, ts,
        EXTRACT(EPOCH FROM ts - LAG(ts) OVER (PARTITION BY project_id, session_id ORDER BY ts)) * 1000 AS gap
      FROM events
      WHERE name = 'pageview' AND session_id IS NOT NULL AND ${inRange(range)}
        AND visitor_id IS DISTINCT FROM ${serverVisitor} AND session_id <> ${serverVisitor}
    ) AS pageviews
    GROUP BY project_id, session_id
    HAVING (
      COUNT(*) >= ${minimumPageviews}
      AND COUNT(*) * 60000 > ${pageviewsPerMinute} * GREATEST(EXTRACT(EPOCH FROM MAX(ts) - MIN(ts)) * 1000, 1)
    ) OR (
      COUNT(*) >= ${steadyPageviews} AND STDDEV_POP(gap) < ${steadyJitterMs}
    )
  )`;
}

function wholeDays(range: Range): Range {
  const from = new Date(range.from);
  from.setUTCHours(0, 0, 0, 0);
  const to = new Date(range.to.getTime() - 1);
  to.setUTCHours(24, 0, 0, 0);
  return { from, to };
}

function crowdedAddresses(range: Range): SQL {
  return sql`${inRange(range)} AND (${events.projectId}, ${events.ipHash}, (${events.ts} AT TIME ZONE 'UTC')::date) IN (
    SELECT project_id, ip_hash, (ts AT TIME ZONE 'UTC')::date
    FROM events
    WHERE ip_hash IS NOT NULL AND ${inRange(wholeDays(range))}
    GROUP BY 1, 2, 3
    HAVING COUNT(DISTINCT visitor_id) > ${visitorsPerIpDay}
  )`;
}

async function apply(db: Database, signal: Signal, target: SQL, dryRun: boolean) {
  const missing = sql`NOT (${signal.name} = ANY(${events.botReasons}))`;
  const where = and(target, missing);
  if (dryRun) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(events)
      .where(where);
    return row?.count ?? 0;
  }
  const raised = sql`LEAST(100, ${events.botScore} + ${signal.weight})`;
  const rows = await db
    .update(events)
    .set({
      botScore: raised,
      botReasons: sql`array_append(${events.botReasons}, ${signal.name})`,
      botDetected: sql`${raised} >= ${botThreshold}`,
      deviceType: sql`CASE WHEN ${raised} >= ${botThreshold} THEN 'bot' ELSE ${events.deviceType} END`,
      botSignals:
        signal.name === sessionVelocity.name
          ? sql`jsonb_set(COALESCE(${events.botSignals}, '{}'::jsonb), '{uniformDwell}', 'true'::jsonb)`
          : undefined,
    })
    .where(where)
    .returning({ projectId: events.projectId, sessionId: events.sessionId });
  return rows.length;
}

/**
 * @name syncSessionScores
 * @description Sets the `bot_score` of every session with events in the range to the highest score
 * of its events, so a rescore that lowers events lowers their sessions too, and copies it onto the
 * session's `web_vitals` rows so speed reads leave out sessions found to be bots later.
 *
 * @example
 * await syncSessionScores(db, { from, to });
 */
export async function syncSessionScores(db: Database, range: Range): Promise<void> {
  await db
    .update(sessions)
    .set({
      botScore: sql`COALESCE((
        SELECT MAX(bot_score) FROM events
        WHERE events.project_id = ${sessions.projectId} AND events.session_id = ${sessions.sessionId}
      ), 0)`,
    })
    .where(
      sql`(${sessions.projectId}, ${sessions.sessionId}) IN (
        SELECT project_id, session_id FROM events WHERE session_id IS NOT NULL AND ${inRange(range)}
      )`,
    );
  await db.execute(sql`UPDATE web_vitals w SET bot_score = s.bot_score
    FROM sessions s
    WHERE s.project_id = w.project_id AND s.session_id = w.session_id
      AND w.bot_score IS DISTINCT FROM s.bot_score
      AND (w.project_id, w.session_id) IN (
        SELECT project_id, session_id FROM events WHERE session_id IS NOT NULL AND ${inRange(range)}
      )`);
}

/**
 * @name scoreSessions
 * @description The session layer of bot detection, run by the daily job over a time range. It adds
 * `session_velocity` to every event of a session with more than 30 pageviews a minute or
 * near-identical gaps between pageviews (never the shared server visitor or session), adds `ip_fanout` to events in the range from an IP hash
 * that showed more than 20 visitor ids over its whole UTC day, and updates the sessions'
 * `bot_score`. A reason is added
 * once, so rerunning over the same range changes nothing.
 *
 * @example
 * await scoreSessions(db, { from: new Date("2026-09-20"), to: new Date("2026-09-28") }, false);
 */
export async function scoreSessions(
  db: Database,
  range: Range,
  dryRun: boolean,
): Promise<SessionReport> {
  const velocity = await apply(db, sessionVelocity, fastSessions(range), dryRun);
  const fanout = await apply(db, ipFanout, crowdedAddresses(range), dryRun);
  if (!dryRun) await syncSessionScores(db, range);
  return { velocity, fanout };
}
