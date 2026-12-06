import { err, ok } from "@spoar/shared/result";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { botThreshold } from "@spoar/contract";

import { releaseDimension } from "../dimensions/release";
import { engineError } from "../errors";
import type { ReleaseFacts, ReleaseScope, ReleaseSpan, ReleaseStore } from "../ports";
import { scopeParts } from "../reads/scope";
import { countedSession, countedVisitor } from "../reads/server-visitor";
import { releasePair } from "../releases/pair";
import type { VitalName } from "../speed/score";
import type { Database } from "./drizzle";
import { attempt, numeric, selectRows, textual } from "./drizzle-rows";
import type { Row } from "./drizzle-rows";

type Page = { limit: number; offset: number };

function listOf(values: string[]) {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

function releaseOf(scope: ReleaseScope) {
  return releaseDimension.expression({ from: scope.from });
}

function eventsWhere(scope: ReleaseScope, names: string[] | null) {
  const parts = scopeParts(
    { ...scope, traffic: "human", environment: "production", filters: [] },
    [],
  );
  const release = releaseOf(scope);
  const conditions: SQL[] = [parts.where, sql`NULLIF(${release}, '') IS NOT NULL`];
  if (names !== null) conditions.push(sql`${release} IN (${listOf(names)})`);
  return { joins: parts.joins, where: sql.join(conditions, sql` AND `) };
}

function projectsIn(column: SQL, scope: ReleaseScope) {
  return scope.projectIds.length > 0 ? sql`${column} IN (${listOf(scope.projectIds)})` : sql`false`;
}

function sighting(row: Row): ReleaseSpan {
  return {
    name: textual(row.name),
    firstSeen: new Date(textual(row.first_seen)),
    lastSeen: new Date(textual(row.last_seen)),
  };
}

/**
 * @name drizzleReleases
 * @description The `ReleaseStore` read at query time: releases come from `events.meta->>'release'`
 * over human production traffic, like the aggregate reads, with visitors, sessions, pageviews and
 * events named `error`; new issues from `issues.first_release`; and the p75 per vital from raw
 * `web_vitals` rows with that release, human and production only. Events without a release count
 * in no release.
 *
 * @example
 * await drizzleReleases(db).list(scope, { limit: 20, offset: 0 });
 */
export function drizzleReleases(db: Database): ReleaseStore {
  async function sightings(scope: ReleaseScope) {
    const { joins, where } = eventsWhere(scope, null);
    const rows = await selectRows(
      db,
      sql`SELECT ${releaseOf(scope)} AS name, min(e.ts) AS first_seen, max(e.ts) AS last_seen
        FROM events e ${joins} WHERE ${where} GROUP BY 1`,
    );
    return rows.map(sighting);
  }

  async function facts(scope: ReleaseScope, names: string[] | null, page: Page | null) {
    const { joins, where } = eventsWhere(scope, names);
    const paged = page ? sql`LIMIT ${page.limit} OFFSET ${page.offset}` : sql``;
    const rows = await selectRows(
      db,
      sql`SELECT ${releaseOf(scope)} AS name, min(e.ts) AS first_seen, max(e.ts) AS last_seen,
          count(DISTINCT ${countedVisitor}) AS visitors, count(DISTINCT ${countedSession}) AS sessions,
          count(*) FILTER (WHERE e.type = 'pageview') AS pageviews,
          count(*) FILTER (WHERE e.name = 'error') AS errors,
          count(*) OVER () AS total
        FROM events e ${joins} WHERE ${where}
        GROUP BY 1 ORDER BY first_seen DESC, name ${paged}`,
    );
    const found = rows.map((row) => sighting(row).name);
    const issues = new Map<string, number>();
    const vitals = new Map<string, ReleaseFacts["vitals"]>();
    if (found.length > 0) {
      const issueRows = await selectRows(
        db,
        sql`SELECT i.first_release AS name, count(*) AS issues FROM issues i
          WHERE ${projectsIn(sql`i.project_id`, scope)} AND i.first_release IN (${listOf(found)})
          GROUP BY 1`,
      );
      for (const row of issueRows) issues.set(textual(row.name), numeric(row.issues));
      const vitalRows = await selectRows(
        db,
        sql`SELECT w.release AS name, w.metric, count(*) AS samples,
            percentile_cont(0.75) WITHIN GROUP (ORDER BY w.value) AS value
          FROM web_vitals w
          WHERE ${projectsIn(sql`w.project_id`, scope)}
            AND w.ts >= ${scope.from.toISOString()}::timestamptz
            AND w.ts < ${scope.to.toISOString()}::timestamptz
            AND w.bot_score < ${botThreshold} AND NOT w.is_internal AND NOT w.is_preview
            AND w.release IN (${listOf(found)})
          GROUP BY 1, 2`,
      );
      for (const row of vitalRows) {
        const name = textual(row.name);
        vitals.set(name, [
          ...(vitals.get(name) ?? []),
          {
            metric: textual(row.metric) as VitalName,
            samples: numeric(row.samples),
            value: numeric(row.value),
          },
        ]);
      }
    }
    return {
      rows: rows.map((row): ReleaseFacts => {
        const seen = sighting(row);
        return {
          ...seen,
          visitors: numeric(row.visitors),
          sessions: numeric(row.sessions),
          pageviews: numeric(row.pageviews),
          errors: numeric(row.errors),
          newIssues: issues.get(seen.name) ?? 0,
          vitals: vitals.get(seen.name) ?? [],
        };
      }),
      total: numeric(rows[0]?.total),
    };
  }

  return {
    list: (scope, page) => attempt("Could not read the releases", () => facts(scope, null, page)),
    compare: async (scope, base, head) => {
      const seen = await attempt("Could not read the releases", () => sightings(scope));
      if (!seen.ok) return seen;
      const pair = releasePair(seen.value, base, head);
      if (!pair.ok) return pair;
      const found = await attempt("Could not compare the releases", () =>
        facts(scope, [pair.value.base, pair.value.head], null),
      );
      if (!found.ok) return found;
      const byName = new Map(found.value.rows.map((row) => [row.name, row]));
      const baseFacts = byName.get(pair.value.base);
      const headFacts = byName.get(pair.value.head);
      if (!baseFacts || !headFacts) {
        return err(engineError("NOT_FOUND", "The release has no events in the range"));
      }
      return ok({ base: baseFacts, head: headFacts });
    },
  };
}
