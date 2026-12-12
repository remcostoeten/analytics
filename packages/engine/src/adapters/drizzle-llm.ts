import type { LlmGroup, LlmTotals } from "@spoar/contract";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { llmEvent } from "../llm/admit";
import type { LlmScope, LlmStore } from "../ports/llm";
import type { Database } from "./drizzle";
import { attempt, numeric, rounded, selectRows, textual } from "./drizzle-rows";
import type { Row } from "./drizzle-rows";

const groupLimit = 50;

function amount(key: string) {
  return sql`CASE WHEN jsonb_typeof(e.meta -> ${key}) = 'number' THEN (e.meta ->> ${key})::float8 END`;
}

const cost = amount("costUsd");
const failed = sql`e.meta ->> 'status' = 'error'`;
const totals = sql`count(*) AS calls,
  count(*) FILTER (WHERE ${failed}) AS errors,
  coalesce(sum(${cost}), 0) AS cost,
  count(*) FILTER (WHERE ${cost} IS NULL AND NOT (${failed})) AS unpriced,
  coalesce(sum(${amount("inputTokens")}), 0) AS input,
  coalesce(sum(${amount("outputTokens")}), 0) AS output,
  coalesce(sum(${amount("cachedTokens")}), 0) AS cached,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY ${amount("durationMs")}) AS p50,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY ${amount("durationMs")}) AS p95,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY ${amount("firstTokenMs")}) AS first_token`;

function millis(value: unknown) {
  return value === null || value === undefined ? null : Math.round(numeric(value));
}

function dollars(value: unknown) {
  return rounded(numeric(value), 6);
}

function totalsOf(row: Row): LlmTotals {
  return {
    calls: numeric(row.calls),
    errors: numeric(row.errors),
    costUsd: dollars(row.cost),
    unpricedCalls: numeric(row.unpriced),
    inputTokens: numeric(row.input),
    outputTokens: numeric(row.output),
    cachedTokens: numeric(row.cached),
    durationP50: millis(row.p50),
    durationP95: millis(row.p95),
    firstTokenP50: millis(row.first_token),
  };
}

function groupOf(row: Row): LlmGroup {
  return { name: row.name === null ? null : textual(row.name), ...totalsOf(row) };
}

/**
 * @name drizzleLlm
 * @description The `LlmStore` read at query time from `llm_generation` events, whoever sent them:
 * totals, one row per UTC day and the most expensive models and features. Cost is the `costUsd`
 * stored at ingest, rounded to a millionth of a dollar.
 *
 * @example
 * await drizzleLlm(db).usage({ projectId: "docs", from, to });
 */
export function drizzleLlm(db: Database): LlmStore {
  function calls({ projectId, from, to }: LlmScope) {
    return sql`FROM events e WHERE e.project_id = ${projectId} AND e.name = ${llmEvent}
      AND e.ts >= ${from.toISOString()}::timestamptz AND e.ts < ${to.toISOString()}::timestamptz`;
  }

  function grouped(scope: LlmScope, label: SQL) {
    return selectRows(
      db,
      sql`SELECT ${label} AS name, ${totals} ${calls(scope)}
        GROUP BY 1 ORDER BY cost DESC, calls DESC, name LIMIT ${groupLimit}`,
    );
  }

  return {
    usage: (scope) =>
      attempt("Could not read the LLM calls", async () => {
        const last = new Date(scope.to.getTime() - 1).toISOString();
        const [all, days, models, features] = await Promise.all([
          selectRows(db, sql`SELECT ${totals} ${calls(scope)}`),
          selectRows(
            db,
            sql`SELECT to_char(d.day, 'YYYY-MM-DD') AS bucket, coalesce(c.calls, 0) AS calls,
                coalesce(c.cost, 0) AS cost
              FROM generate_series(
                date_trunc('day', ${scope.from.toISOString()}::timestamptz AT TIME ZONE 'UTC'),
                date_trunc('day', ${last}::timestamptz AT TIME ZONE 'UTC'),
                interval '1 day') AS d(day)
              LEFT JOIN (SELECT date_trunc('day', e.ts AT TIME ZONE 'UTC') AS day,
                count(*) AS calls, sum(${cost}) AS cost ${calls(scope)} GROUP BY 1) c USING (day)
              ORDER BY d.day`,
          ),
          grouped(scope, sql`e.meta ->> 'model'`),
          grouped(scope, sql`nullif(e.meta ->> 'feature', '')`),
        ]);
        return {
          totals: totalsOf(all[0] ?? {}),
          days: days.map((row) => ({
            bucket: textual(row.bucket),
            calls: numeric(row.calls),
            costUsd: dollars(row.cost),
          })),
          models: models.map(groupOf),
          features: features.map(groupOf),
        };
      }),
  };
}
