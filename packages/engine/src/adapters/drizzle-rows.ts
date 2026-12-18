import { BotReason, DeviceType, isOneOf, VitalMetric } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { engineError, messageOf } from "../errors";
import type { Counted, Offset, Wait } from "../ports/paging";
import type { Database } from "./drizzle";

export type Row = { [column: string]: unknown };

const isDeviceType = isOneOf(DeviceType);
const isVitalMetric = isOneOf(VitalMetric);
const isBotReason = isOneOf(BotReason);

function unavailable(message: string, error: unknown) {
  return err({ ...engineError("UNAVAILABLE", message), cause: new Error(messageOf(error)) });
}

/**
 * @name selectRows
 * @description Runs a raw query and returns its rows, whichever shape the driver answers with.
 *
 * @example
 * const rows = await selectRows(db, sql`SELECT 1 AS one`);
 */
export async function selectRows(db: Database, query: SQL): Promise<Row[]> {
  const result: unknown = await db.execute(query);
  if (Array.isArray(result)) return result;
  if (
    typeof result === "object" &&
    result !== null &&
    "rows" in result &&
    Array.isArray(result.rows)
  ) {
    return result.rows;
  }
  return [];
}

/**
 * @name countedRows
 * @description Reads one page of a listing: `count` answers a single row with a `total` column,
 * `select` the ordered rows, which get `LIMIT` and `OFFSET` from the page and are shaped one by one.
 *
 * @example
 * await countedRows(db, sql`SELECT count(*) AS total FROM issues`, sql`SELECT * FROM issues ORDER BY id`, page, toIssue);
 */
export async function countedRows<Shaped>(
  db: Database,
  count: SQL,
  select: SQL,
  page: Offset,
  shape: (row: Row) => Shaped,
): Promise<Counted<Shaped>> {
  const [counted] = await selectRows(db, count);
  const rows = await selectRows(db, sql`${select} LIMIT ${page.limit} OFFSET ${page.offset}`);
  return { rows: rows.map(shape), total: numeric(counted?.total) };
}

/**
 * @name numeric
 * @description A column value as a finite number, zero when missing or not a number.
 *
 * @example
 * numeric("12"); // 12
 */
export function numeric(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * @name textual
 * @description A column value as text, with dates as ISO timestamps.
 *
 * @example
 * textual(new Date(0)); // "1970-01-01T00:00:00.000Z"
 */
export function textual(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * @name nullableText
 * @description A column value as text, or null when the column is null or missing.
 *
 * @example
 * nullableText(null); // null
 */
export function nullableText(value: unknown): Nullable<string> {
  return value === null || value === undefined ? null : textual(value);
}

/**
 * @name nullableNumber
 * @description A column value as a number, or null when the column is null or missing.
 *
 * @example
 * nullableNumber("1.5"); // 1.5
 */
export function nullableNumber(value: unknown): Nullable<number> {
  return value === null || value === undefined ? null : numeric(value);
}

/**
 * @name dated
 * @description A timestamp column value as a `Date`.
 *
 * @example
 * dated("2026-12-01T00:00:00.000Z"); // 2026-12-01T00:00:00.000Z
 */
export function dated(value: unknown): Date {
  return new Date(textual(value));
}

/**
 * @name nullableDate
 * @description A timestamp column value as a `Date`, or null when the column is null or missing.
 *
 * @example
 * nullableDate(null); // null
 */
export function nullableDate(value: unknown): Nullable<Date> {
  return value === null || value === undefined ? null : dated(value);
}

/**
 * @name record
 * @description A JSON column value as a plain object, empty when it is not one.
 *
 * @example
 * record({ browser: "Firefox" }).browser; // "Firefox"
 */
export function record(value: unknown): { [key: string]: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

/**
 * @name device
 * @description A stored device type as the contract's `DeviceType`, `unknown` for anything else.
 *
 * @example
 * device("mobile"); // "mobile"
 */
export function device(value: unknown): DeviceType {
  return typeof value === "string" && isDeviceType(value) ? value : "unknown";
}

/**
 * @name vitalMetric
 * @description A stored web vital metric name, or null when it is not one the contract knows.
 *
 * @example
 * vitalMetric("lcp"); // "lcp"
 */
export function vitalMetric(value: unknown): Nullable<VitalMetric> {
  return typeof value === "string" && isVitalMetric(value) ? value : null;
}

/**
 * @name botReason
 * @description A stored bot reason, or null when it is not one the contract knows.
 *
 * @example
 * botReason("ua_crawler"); // "ua_crawler"
 */
export function botReason(value: unknown): Nullable<BotReason> {
  return typeof value === "string" && isBotReason(value) ? value : null;
}

/**
 * @name rounded
 * @description Rounds to a number of decimal places.
 *
 * @example
 * rounded(0.12345, 3); // 0.123
 */
export function rounded(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * @name attempt
 * @description Runs a read and turns a thrown database error into an `UNAVAILABLE` result.
 *
 * @example
 * await attempt("Could not read the stats", () => selectRows(db, query));
 */
export async function attempt<Value>(message: string, run: () => Promise<Value>) {
  try {
    return ok(await run());
  } catch (error) {
    return unavailable(message, error);
  }
}

/**
 * @name pause
 * @description Waits `ms` milliseconds, or less when the signal aborts first.
 *
 * @example
 * await pause(2000, request.signal);
 */
export function pause(ms: number, signal: Nullable<AbortSignal>) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * @name longPoll
 * @description Reads a page and, until `settled` accepts one, reads again every `pollMs` while the
 * wait lasts and is not aborted. Answers the last page read.
 *
 * @example
 * await longPoll(() => read(query), (page) => page.lines.length > 0, wait, 2000);
 */
export async function longPoll<Page>(
  read: () => Promise<Page>,
  settled: (page: Page) => boolean,
  wait: Wait,
  pollMs: number,
): Promise<Page> {
  const deadline = Date.now() + wait.ms;
  async function poll(): Promise<Page> {
    const page = await read();
    const left = deadline - Date.now();
    if (settled(page) || left <= 0 || wait.signal?.aborted) return page;
    await pause(Math.min(pollMs, left), wait.signal);
    return poll();
  }
  return poll();
}
