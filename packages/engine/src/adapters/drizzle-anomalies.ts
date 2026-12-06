import { err, ok } from "@spoar/shared/result";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Day, ProjectID } from "@spoar/shared/semantic";

import { dayStart, shiftDay } from "../anomalies/days";
import type { Dimension } from "../define";
import { findDimension } from "../dimensions";
import { engineError } from "../errors";
import type { AnomalySource } from "../ports/anomalies";
import type { Metric, ReadScope, Traffic } from "../ports";
import { aggregateQuery } from "../reads/aggregate";
import { scopedEvents } from "../reads/scope";
import type { Database } from "./drizzle";
import { attempt, numeric, selectRows, textual } from "./drizzle-rows";

const visitors: Metric = { kind: "built-in", name: "visitors" };
const pageviews: Metric = { kind: "built-in", name: "pageviews" };
const valueLimit = 50;
const utcDay = sql`to_char(e.ts AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;

function scope(project: ProjectID, from: Day, to: Day, traffic: Traffic): ReadScope {
  return {
    projectIds: [project],
    from: dayStart(from),
    to: dayStart(shiftDay(to, 1)),
    traffic,
    environment: "production",
    filters: [],
  };
}

function aggregated(read: ReadScope, key: SQL, dimensions: Dimension[], metrics: Metric[]) {
  return sql`WITH scoped AS (${scopedEvents(read, key, dimensions)})${aggregateQuery(metrics)}`;
}

function daysFrom(from: Day, to: Day) {
  const days: Day[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(day);
  return days;
}

function dayList(days: Day[]) {
  return sql.join(
    days.map((day) => sql`${day}`),
    sql`, `,
  );
}

/**
 * @name drizzleAnomalies
 * @description The `AnomalySource` on any Drizzle Postgres database, read from `events` through the
 * same scope, dimension expressions and metric definitions as the aggregate reads. `dailySeries` is
 * one query for human, production visitors and pageviews per UTC day plus the share of all
 * production visitors the human filter removes; `breakdown` is one query per dimension for both
 * metrics per value and day, limited to the 50 values with the most visitors on any of the days.
 * `activeProjects` lists the projects in `projects` with any event between two UTC days, both
 * included.
 *
 * @example
 * const source = drizzleAnomalies(db);
 * await source.dailySeries("remcostoeten.nl", "2026-11-07", "2026-12-05");
 */
export function drizzleAnomalies(db: Database): AnomalySource {
  return {
    activeProjects: (from, to) =>
      attempt("Could not list the projects with events", async () => {
        const rows = await selectRows(
          db,
          sql`SELECT p.id FROM projects p
            WHERE EXISTS (
              SELECT 1 FROM events e WHERE e.project_id = p.id
                AND e.ts >= ${dayStart(from).toISOString()}::timestamptz
                AND e.ts < ${dayStart(shiftDay(to, 1)).toISOString()}::timestamptz)
            ORDER BY p.id`,
        );
        return rows.map((row) => textual(row.id));
      }),
    dailySeries: (project, from, to) =>
      attempt("Could not read the anomaly series", async () => {
        const human = aggregated(
          scope(project, from, to, "human"),
          utcDay,
          [],
          [visitors, pageviews],
        );
        const all = aggregated(scope(project, from, to, "all"), utcDay, [], [visitors]);
        const rows = await selectRows(
          db,
          sql`SELECT 'human' AS traffic, h.k, h.m0, h.m1 FROM (${human}) h
            UNION ALL SELECT 'all' AS traffic, a.k, a.m0, 0 AS m1 FROM (${all}) a`,
        );
        function counts(traffic: string) {
          return new Map(
            rows
              .filter((row) => row.traffic === traffic)
              .map((row) => [
                textual(row.k),
                { visitors: numeric(row.m0), pageviews: numeric(row.m1) },
              ]),
          );
        }
        const humans = counts("human");
        const everyone = counts("all");
        return daysFrom(from, to).map((day) => {
          const counted = humans.get(day) ?? { visitors: 0, pageviews: 0 };
          const total = everyone.get(day)?.visitors ?? 0;
          return {
            day,
            visitors: counted.visitors,
            pageviews: counted.pageviews,
            botShare: total === 0 ? 0 : Math.max(total - counted.visitors, 0) / total,
          };
        });
      }),
    breakdown: async (project, name, days) => {
      const dimension = findDimension(name);
      if (!dimension) return err(engineError("VALIDATION_FAILED", `No dimension ${name}`));
      const sorted = [...days].sort();
      const first = sorted[0];
      const last = sorted.at(-1);
      if (!first || !last) return ok([]);
      const read = scope(project, first, last, "human");
      const key = sql`${utcDay} || '|' || (${dimension.expression({ from: read.from })})::text`;
      return attempt("Could not read the anomaly breakdown", async () => {
        const rows = await selectRows(
          db,
          sql`WITH counted AS (
              SELECT left(a.k, 10) AS day, substr(a.k, 12) AS value, a.m0 AS visitors, a.m1 AS pageviews
              FROM (${aggregated(read, key, [dimension], [visitors, pageviews])}) a
              WHERE a.k IS NOT NULL AND left(a.k, 10) IN (${dayList(days)})
            ),
            picked AS (
              SELECT value FROM counted GROUP BY value
              ORDER BY max(visitors) DESC, max(pageviews) DESC, value ASC LIMIT ${valueLimit}
            )
            SELECT c.day, c.value, c.visitors, c.pageviews FROM counted c JOIN picked p ON p.value = c.value`,
        );
        return rows.map((row) => ({
          day: textual(row.day),
          value: textual(row.value),
          visitors: numeric(row.visitors),
          pageviews: numeric(row.pageviews),
        }));
      });
    },
  };
}
