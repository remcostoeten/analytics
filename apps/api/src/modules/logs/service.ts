import { LineKind, LineLevel, LineSource, maxReportBytes } from "@spoar/contract";
import type { Choices, LogList } from "@spoar/contract";
import { engineError, invalid } from "@spoar/engine";
import type { EngineError, EngineReply, LogPage, LogQuery, LogStore, Wait } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import { pollStream } from "../reads/live";
import type { LiveOptions } from "../reads/live";
import { readChoice } from "../reads/params";

const pageSize = 100;
// A log cursor: the id of the last line, a bigint of up to 19 digits.
const cursorPattern = /^\d{1,19}$/;

function choice<Value extends string>(
  params: URLSearchParams,
  name: string,
  schema: Choices<Value>,
) {
  return readChoice(params, name, schema, null, (value) => `Unknown ${name} ${value}`);
}

/**
 * @name logQuery
 * @description Reads the log filters (`level`, `kind`, `source`, `visitor` and `q`, a substring of
 * the message) and the `after` cursor, or a reconnecting stream's `Last-Event-ID`, into a query
 * for the last 100 lines or the lines after the cursor.
 *
 * @example
 * logQuery(params, "docs", null);
 */
export function logQuery(
  params: URLSearchParams,
  project: string,
  lastEventId: Nullable<string>,
): Result<LogQuery, EngineError> {
  const level = choice(params, "level", LineLevel);
  if (!level.ok) return level;
  const kind = choice(params, "kind", LineKind);
  if (!kind.ok) return kind;
  const source = choice(params, "source", LineSource);
  if (!source.ok) return source;
  const after = params.get("after") ?? lastEventId;
  if (after !== null && !cursorPattern.test(after)) return invalid("after is not a valid cursor");
  return ok({
    filter: {
      project,
      level: level.value,
      kind: kind.value,
      source: source.value,
      visitor: params.get("visitor"),
      search: params.get("q"),
    },
    after,
    limit: pageSize,
  });
}

function shape(page: LogPage): LogList {
  return {
    data: page.lines.map((line) => ({
      id: line.id,
      ts: line.ts.toISOString(),
      level: line.level,
      kind: line.kind,
      source: line.source,
      message: line.message,
      data: line.data,
      visitor: line.visitor,
      session: line.session,
    })),
    nextCursor: page.cursor,
  };
}

/**
 * @name logLines
 * @description One long-poll of the log: without `after` the last 100 lines at once, with it the
 * lines after the cursor as soon as there are any, or none when the wait ends.
 *
 * @example
 * await logLines(store, query, { ms: 25_000, signal: null });
 */
export async function logLines(store: LogStore, query: LogQuery, wait: Wait): EngineReply<LogList> {
  const page = await store.next(query, wait);
  return page.ok ? ok(shape(page.value)) : page;
}

/**
 * @name logStream
 * @description The log as server-sent events, like the live feed: a `logs` message per batch with
 * the cursor as its id, a comment when a wait ends empty, and an `error` message if a read fails.
 * The stream closes after `streamMs` and the browser reconnects with `Last-Event-ID`.
 *
 * @example
 * return logStream(store, query, { waitMs: 25_000, streamMs: 55_000 }, request.signal);
 */
export function logStream(
  store: LogStore,
  query: LogQuery,
  options: LiveOptions,
  signal: AbortSignal,
): Response {
  return pollStream(
    "logs",
    (after: Nullable<string>, wait) => store.next({ ...query, after }, wait),
    query.after,
    (page) => {
      const body = shape(page);
      return { id: body.nextCursor, body, empty: page.lines.length === 0, cursor: page.cursor };
    },
    options,
    signal,
  );
}

/**
 * @name readReport
 * @description Reads a raw client report body: over 16 KB is `PAYLOAD_TOO_LARGE`, text that is not
 * JSON is `VALIDATION_FAILED`, and anything else is the parsed value for the schema to check.
 *
 * @example
 * readReport('{"logs":[]}');
 */
export function readReport(text: string): Result<unknown, EngineError> {
  if (new TextEncoder().encode(text).length > maxReportBytes) {
    return err(engineError("PAYLOAD_TOO_LARGE", `The body is over ${maxReportBytes / 1024} KB`));
  }
  try {
    return ok(JSON.parse(text));
  } catch {
    return invalid("The body is not valid JSON");
  }
}
