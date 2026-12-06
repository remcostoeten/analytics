import { botThreshold, builtInEvents, catalogSampleLimit, catalogScanLimit } from "@spoar/contract";
import type { PropType } from "@spoar/contract";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { groupsKey } from "../groups";
import type {
  CatalogEntry,
  CatalogOptions,
  CatalogPage,
  CatalogScope,
  DiscoveryPage,
  DiscoveryScope,
  ReadStore,
} from "../ports";
import type { Database } from "./drizzle";
import { attempt, numeric, selectRows, textual } from "./drizzle-rows";
import type { Row } from "./drizzle-rows";

const nameScanLimit = 100_000;
const keyScanLimit = 20_000;
const eventKeyScanLimit = 5_000;
// The characters `propDimension` accepts, so every listed key can be used in `prop:<key>`.
const propKeyPattern = "^[\\w.-]{1,64}$";
const systemKeys = [
  "eventName",
  "screenSize",
  "viewport",
  "timezone",
  "connectionType",
  "release",
  "utmSource",
  "utmMedium",
  "utmCampaign",
  "utmTerm",
  "utmContent",
  "browser",
  "browserVersion",
  "os",
  "osVersion",
  groupsKey,
];

function humanEvents() {
  // The literal threshold and flags let Postgres prove the events_human_idx partial predicate.
  return sql.raw(
    `e.bot_score < ${botThreshold} AND e.is_internal = false AND e.is_localhost = false AND e.is_preview = false`,
  );
}

function hiddenKeys() {
  return sql.join(
    systemKeys.map((key) => sql`${key}`),
    sql`, `,
  );
}

function newestEvents(scope: DiscoveryScope, condition: SQL, scanLimit: number) {
  const human = humanEvents();
  return sql`SELECT e.name, e.type, e.meta FROM events e
    WHERE e.project_id = ${scope.projectId}
      AND e.ts >= ${scope.from.toISOString()}::timestamptz
      AND e.ts < ${scope.to.toISOString()}::timestamptz
      AND ${human} AND ${condition}
    ORDER BY e.ts DESC LIMIT ${sql.raw(String(scanLimit))}`;
}

function ranked(scanned: SQL, limit: number) {
  return sql`SELECT ${scanned} AS scanned, (SELECT count(*) FROM counted) AS total, top.value, top.n
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (
      SELECT value, n FROM counted ORDER BY n DESC, value ASC LIMIT ${limit}
    ) top ON true`;
}

function toPage(rows: Row[], scanLimit: number): DiscoveryPage {
  const [first] = rows;
  return {
    rows: rows
      .filter((row) => row.value !== null && row.value !== undefined)
      .map((row) => ({ value: textual(row.value), count: numeric(row.n) })),
    total: numeric(first?.total),
    sampled: numeric(first?.scanned) >= scanLimit,
  };
}

function keptEvents(scope: DiscoveryScope, event: string | null) {
  if (event === null) {
    return {
      sources: sql`recent AS MATERIALIZED (${newestEvents(scope, sql`true`, keyScanLimit)}),
        kept AS (SELECT meta FROM recent)`,
      scanned: sql`(SELECT count(*) FROM recent)`,
      scanLimit: keyScanLimit,
    };
  }
  return {
    sources: sql`named AS MATERIALIZED (${newestEvents(scope, sql`e.name = ${event}`, eventKeyScanLimit)}),
      legacy AS MATERIALIZED (${newestEvents(scope, sql`e.name IS NULL`, eventKeyScanLimit)}),
      kept AS (
        SELECT meta FROM named
        UNION ALL
        SELECT meta FROM legacy WHERE COALESCE(meta->>'eventName', type) = ${event}
      )`,
    scanned: sql`GREATEST((SELECT count(*) FROM named), (SELECT count(*) FROM legacy))`,
    scanLimit: eventKeyScanLimit,
  };
}

const emptyTypes: { [type in PropType]: number } = {
  string: 0,
  number: 0,
  boolean: 0,
  null: 0,
  object: 0,
  array: 0,
};

function isPropType(value: string): value is PropType {
  return value in emptyTypes;
}

function catalogQuery(scope: CatalogScope, options: CatalogOptions, scanLimit: number) {
  const builtins = sql.join(
    builtInEvents.map((name) => sql`${name}`),
    sql`, `,
  );
  const kept = options.builtin ? sql`true` : sql`event NOT IN (${builtins})`;
  const samples = options.samples
    ? sql`UNION ALL
      SELECT 'sample', event, key, text, n, NULL, NULL FROM (
        SELECT event, key, text, count(*) AS n,
          row_number() OVER (PARTITION BY event, key ORDER BY count(*) DESC, text ASC) AS rank
        FROM pairs WHERE kind = 'string' GROUP BY event, key, text
      ) ranked WHERE rank <= ${catalogSampleLimit}`
    : sql``;
  return sql`WITH recent AS MATERIALIZED (
      SELECT COALESCE(e.name, e.meta->>'eventName', e.type) AS event, e.ts,
        CASE WHEN jsonb_typeof(e.meta) = 'object' THEN e.meta END AS meta
      FROM events e
      WHERE e.project_id = ${scope.projectId}
        AND e.ts >= ${scope.from.toISOString()}::timestamptz
        AND e.ts < ${scope.to.toISOString()}::timestamptz
        AND ${humanEvents()}
      ORDER BY e.ts DESC LIMIT ${sql.raw(String(scanLimit))}
    ),
    kept AS (SELECT * FROM recent WHERE ${kept}),
    pairs AS (
      SELECT kept.event, prop.key, jsonb_typeof(prop.value) AS kind, prop.value #>> '{}' AS text
      FROM kept CROSS JOIN LATERAL jsonb_each(kept.meta) prop
      WHERE prop.key NOT IN (${hiddenKeys()}) AND prop.key ~ ${propKeyPattern}
    )
    SELECT 'event'::text AS row, event, NULL::text AS key, NULL::text AS value, count(*) AS n,
      min(ts) AS first_seen, max(ts) AS last_seen
    FROM kept GROUP BY event
    UNION ALL
    SELECT 'type', event, key, kind, count(*), NULL, NULL FROM pairs GROUP BY event, key, kind
    ${samples}
    UNION ALL
    SELECT 'scanned', NULL, NULL, NULL, (SELECT count(*) FROM recent), NULL, NULL`;
}

function isoDate(value: unknown) {
  return value instanceof Date ? value : new Date(String(value));
}

function catalogPage(rows: Row[], scanLimit: number): CatalogPage {
  const events = new Map<string, CatalogEntry>();
  const props = new Map<string, CatalogEntry["props"][number]>();
  function prop(row: Row) {
    const event = events.get(textual(row.event));
    if (!event) return null;
    const id = `${event.name}\u0000${textual(row.key)}`;
    const found = props.get(id);
    if (found) return found;
    const created = { key: textual(row.key), types: { ...emptyTypes }, samples: [] };
    props.set(id, created);
    event.props.push(created);
    return created;
  }
  for (const row of rows.filter((candidate) => candidate.row === "event")) {
    const name = textual(row.event);
    events.set(name, {
      name,
      count: numeric(row.n),
      firstSeen: isoDate(row.first_seen),
      lastSeen: isoDate(row.last_seen),
      props: [],
    });
  }
  for (const row of rows.filter((candidate) => candidate.row === "type")) {
    const kind = textual(row.value);
    const found = prop(row);
    if (found && isPropType(kind)) found.types[kind] = numeric(row.n);
  }
  const samples = rows
    .filter((candidate) => candidate.row === "sample")
    .sort(
      (a, b) => numeric(b.n) - numeric(a.n) || textual(a.value).localeCompare(textual(b.value)),
    );
  for (const row of samples) prop(row)?.samples.push(textual(row.value));
  function total(entry: CatalogEntry["props"][number]) {
    return Object.values(entry.types).reduce((sum, count) => sum + count, 0);
  }
  const sorted = [...events.values()]
    .map((event) => ({
      ...event,
      props: [...event.props].sort((a, b) => total(b) - total(a) || a.key.localeCompare(b.key)),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const scanned = rows.find((row) => row.row === "scanned");
  return { events: sorted, truncated: numeric(scanned?.n) >= scanLimit };
}

/**
 * @name catalogReads
 * @description The `eventCatalog` read of the `ReadStore`: every event name of the newest
 * `scanLimit` (100,000 by default) human production events in the range, with counts, first and
 * last seen, and per prop key the value types from `jsonb_typeof` and, when `samples` is set, up to
 * five distinct string values, most frequent first. The SDK's own events are left out unless
 * `builtin` is set, and `truncated` reports that the cap was reached.
 *
 * @example
 * const reads = { ...catalogReads(db) };
 * await reads.eventCatalog(scope, { builtin: false, samples: true });
 */
export function catalogReads(
  db: Database,
  scanLimit = catalogScanLimit,
): Pick<ReadStore, "eventCatalog"> {
  return {
    eventCatalog: (scope, options) =>
      attempt("Could not read the event catalog", async () => {
        const rows = await selectRows(db, catalogQuery(scope, options, scanLimit));
        return catalogPage(rows, scanLimit);
      }),
  };
}

/**
 * @name discoveryReads
 * @description The autocomplete reads of the `ReadStore`: distinct event names and prop keys with
 * counts. Names read at most the newest 100,000 human production events of the window, keys the
 * newest 20,000, and keys of one event the newest 5,000 with that name plus 5,000 legacy rows
 * without one, through `events_human_idx` or `events_project_name_ts_idx`. `sampled` reports that
 * a cap was reached, so the cost stays bounded however many events a project has.
 *
 * @example
 * const reads = { ...discoveryReads(db) };
 */
export function discoveryReads(db: Database): Pick<ReadStore, "eventNames" | "propKeys"> {
  return {
    eventNames: (scope) =>
      attempt("Could not read the event names", async () => {
        const rows = await selectRows(
          db,
          sql`WITH recent AS MATERIALIZED (${newestEvents(scope, sql`true`, nameScanLimit)}),
            counted AS (
              SELECT COALESCE(name, meta->>'eventName', type) AS value, count(*) AS n
              FROM recent GROUP BY 1
            )
            ${ranked(sql`(SELECT count(*) FROM recent)`, scope.limit)}`,
        );
        return toPage(rows, nameScanLimit);
      }),
    propKeys: (scope, event) =>
      attempt("Could not read the prop keys", async () => {
        const { sources, scanned, scanLimit } = keptEvents(scope, event);
        const hidden = hiddenKeys();
        const rows = await selectRows(
          db,
          sql`WITH ${sources},
            keys AS (
              SELECT key, count(*) AS n
              FROM (
                SELECT jsonb_object_keys(
                  CASE WHEN jsonb_typeof(meta) = 'object' THEN meta END
                ) AS key
                FROM kept
              ) expanded
              GROUP BY 1
            ),
            counted AS (
              SELECT key AS value, n FROM keys
              WHERE key NOT IN (${hidden}) AND key ~ ${propKeyPattern}
            )
            ${ranked(scanned, scope.limit)}`,
        );
        return toPage(rows, scanLimit);
      }),
  };
}
