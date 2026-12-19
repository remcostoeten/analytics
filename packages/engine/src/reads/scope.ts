import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { botThreshold } from "@spoar/contract";
import type { TrafficFilter } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { projectIn } from "../db/sql";
import type { Dimension, DimensionJoin } from "../define";
import type { Environment, ReadFilter, ReadScope } from "../ports";
import { countedSession, countedVisitor } from "./server-visitor";

type TrafficColumns = {
  botScore: SQL;
  internal: SQL;
  localhost: Nullable<SQL>;
  preview: SQL;
};

const eventTraffic: TrafficColumns = {
  botScore: sql`e.bot_score`,
  internal: sql`COALESCE(e.is_internal, false)`,
  localhost: sql`COALESCE(e.is_localhost, false)`,
  preview: sql`COALESCE(e.is_preview, false)`,
};

/**
 * @name vitalTraffic
 * @description The traffic columns of `web_vitals w`, which are never null and have no localhost
 * flag, for `trafficCondition` and `environmentCondition`.
 *
 * @example
 * trafficCondition("human", vitalTraffic);
 */
export const vitalTraffic: TrafficColumns = {
  botScore: sql`w.bot_score`,
  internal: sql`w.is_internal`,
  localhost: null,
  preview: sql`w.is_preview`,
};

/**
 * @name trafficCondition
 * @description The one definition of each traffic filter: `human` is a bot score under 50 and not
 * internal or localhost traffic; `bots` is 50 or more; `internal` is the owner's own. Reads
 * `events e` unless other columns are given.
 *
 * @example
 * trafficCondition("human");
 */
export function trafficCondition(
  traffic: TrafficFilter,
  columns: TrafficColumns = eventTraffic,
): SQL {
  if (traffic === "bots") return sql`${columns.botScore} >= ${botThreshold}`;
  if (traffic === "internal") return columns.internal;
  if (traffic === "all") return sql`true`;
  const human = [sql`${columns.botScore} < ${botThreshold}`, sql`NOT ${columns.internal}`];
  if (columns.localhost) human.push(sql`NOT ${columns.localhost}`);
  return sql.join(human, sql` AND `);
}

/**
 * @name environmentCondition
 * @description The deployment filter, applied on top of the traffic filter: `production` leaves
 * preview deployments out, `preview` keeps only them, `all` keeps both. Reads `events e` unless
 * other columns are given.
 *
 * @example
 * environmentCondition("production");
 */
export function environmentCondition(
  environment: Environment,
  columns: TrafficColumns = eventTraffic,
): SQL {
  if (environment === "all") return sql`true`;
  return environment === "preview" ? columns.preview : sql`NOT ${columns.preview}`;
}

const sourceDimensions = new Set(["referrer_domain", "utm_source", "utm_medium", "utm_campaign"]);

/**
 * @name breakdownKey
 * @description Groups missing referrers and campaign tags with empty values in traffic reports.
 * @example
 * breakdownKey(dimension, scope.from)
 */
export function breakdownKey(dimension: Dimension, from: Date): SQL {
  const expression = dimension.expression({ from });
  return sourceDimensions.has(dimension.name) ? sql`COALESCE(${expression}, '')` : expression;
}

function filterCondition(filter: ReadFilter, scope: ReadScope): SQL {
  const value =
    filter.value === "(none)" && sourceDimensions.has(filter.dimension.name) ? "" : filter.value;
  const matches = filter.dimension.matches
    ? filter.dimension.matches(value, { from: scope.from })
    : sql`(${breakdownKey(filter.dimension, scope.from)}) = ${value}`;
  return filter.exclude ? sql`NOT COALESCE(${matches}, false)` : sql`COALESCE(${matches}, false)`;
}

function joins(needed: Set<DimensionJoin>): SQL {
  const parts: SQL[] = [];
  if (needed.has("session")) {
    parts.push(
      sql`LEFT JOIN sessions s ON s.project_id = e.project_id AND s.session_id = e.session_id`,
    );
  }
  if (needed.has("visitor")) {
    parts.push(
      sql`LEFT JOIN visitors v ON v.project_id = e.project_id AND v.fingerprint = e.visitor_id`,
    );
  }
  return sql.join(parts, sql` `);
}

/**
 * @name scopeParts
 * @description The joins and `WHERE` condition for the events one read covers: the projects, the
 * half-open range `[from, to)`, the traffic and environment filters and every dimension filter. Sessions and
 * visitors are joined only when a dimension needs them.
 *
 * @example
 * const { joins, where } = scopeParts(scope, []);
 */
export function scopeParts(
  scope: ReadScope,
  keyDimensions: Dimension[],
): { joins: SQL; where: SQL } {
  const needed = new Set<DimensionJoin>();
  for (const dimension of [...keyDimensions, ...scope.filters.map((filter) => filter.dimension)]) {
    if (dimension.join) needed.add(dimension.join);
  }
  const conditions = [
    projectIn(sql`e.project_id`, scope.projectIds),
    sql`e.ts >= ${scope.from.toISOString()}::timestamptz`,
    sql`e.ts < ${scope.to.toISOString()}::timestamptz`,
    trafficCondition(scope.traffic),
    environmentCondition(scope.environment),
    ...scope.filters.map((filter) => filterCondition(filter, scope)),
  ];
  return { joins: joins(needed), where: sql.join(conditions, sql` AND `) };
}

/**
 * @name scopedEvents
 * @description The events one read covers, as a `SELECT` for a `scoped` CTE, with each row's
 * group `key` and, given a `conversion` condition, whether the row's session converted. The shared
 * server visitor's events keep their row with a null `visitor_id` and `session_id`, so they count as
 * events but never as a visitor or a session.
 *
 * @example
 * sql`WITH scoped AS (${scopedEvents(scope, sql`1`, [])}) SELECT count(*) FROM scoped`;
 */
export function scopedEvents(
  scope: ReadScope,
  key: SQL,
  keyDimensions: Dimension[],
  conversion: SQL | null = null,
): SQL {
  const { joins: joined, where } = scopeParts(scope, keyDimensions);
  const converted = conversion
    ? sql`COALESCE(bool_or(${conversion}) OVER (PARTITION BY e.project_id, ${countedSession}), false)`
    : sql`false`;
  return sql`SELECT ${key} AS k, e.id, e.project_id, ${countedVisitor} AS visitor_id, ${countedSession} AS session_id, e.type, e.name, e.ts, e.meta, e.path, e.country, ${converted} AS converted FROM events e ${joined} WHERE ${where}`;
}

/**
 * @name conversionScope
 * @description For reads with `conversion_rate`: the `filter[event]` filters stop narrowing the
 * events and define the conversion instead, so the other metrics cover every event in scope and a
 * session counts as converted when any of its events matches. Null when there is no event filter.
 *
 * @example
 * const split = conversionScope(scope); // { scope: without filter[event], conversion: SQL }
 */
export function conversionScope(scope: ReadScope): { scope: ReadScope; conversion: SQL } | null {
  const events = scope.filters.filter(
    (filter) => filter.dimension.name === "event" && !filter.exclude,
  );
  if (events.length === 0) return null;
  return {
    scope: { ...scope, filters: scope.filters.filter((filter) => !events.includes(filter)) },
    conversion: sql.join(
      events.map((filter) => filterCondition(filter, scope)),
      sql` AND `,
    ),
  };
}
