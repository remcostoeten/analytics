import type {
  ActiveVisitors,
  AnnotationList,
  AnomaliesQuery,
  EventCatalog,
  AnomalyList,
  EventNamesQuery,
  EventNamesResponse,
  LogsQuery,
  LiveSessions,
  LogList,
  Overview,
  PrivacyPage,
  ProjectBreakdownResponse,
  PropKeysQuery,
  PropKeysResponse,
  QueryParams,
  QueryResult,
  SearchConsole,
  SearchIndex,
  SeoAudit,
} from "@spoar/contract";

import type { Result } from "@spoar/shared/result";

import { toBody } from "../body";
import { basePath, toQuery } from "../scope";
import type { ClientError, ClientResult, Page, ScopeState, Send } from "../types";
import type { BreakdownOptions } from "./aggregate";

export type LiveRowsOptions = { limit?: number };

export type AnomaliesOptions = Page & Pick<AnomaliesQuery, "status">;

export type LogsOptions = Pick<LogsQuery, "level" | "kind" | "q">;

export type EventNamesOptions = EventNamesQuery;

export type PropKeysOptions = PropKeysQuery;

export type EventCatalogOptions = { builtin?: boolean };

export type LiveVisitorsOptions = LiveRowsOptions & { everyMs?: number; signal?: AbortSignal };

const defaultEveryMs = 5000;

const slowTimeoutMs = 60_000;

function pause(ms: number, signal: AbortSignal | undefined) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    function stop() {
      clearTimeout(timer);
      resolve();
    }
    signal?.addEventListener("abort", stop, { once: true });
  });
}

export type ProjectOnlyReads = {
  realtimeVisitors: (options?: LiveRowsOptions) => ClientResult<ActiveVisitors>;
  liveVisitors: (
    options?: LiveVisitorsOptions,
  ) => AsyncGenerator<Result<ActiveVisitors, ClientError>>;
  realtimeSessions: (options?: LiveRowsOptions) => ClientResult<LiveSessions>;
  overview: () => ClientResult<Overview>;
  logs: (options?: LogsOptions) => ClientResult<LogList>;
  annotations: (options?: Page) => ClientResult<AnnotationList>;
  anomalies: (options?: AnomaliesOptions) => ClientResult<AnomalyList>;
  eventNames: (options?: EventNamesOptions) => ClientResult<EventNamesResponse>;
  propKeys: (options?: PropKeysOptions) => ClientResult<PropKeysResponse>;
  eventCatalog: (options?: EventCatalogOptions) => ClientResult<EventCatalog>;
  query: (sql: string, params?: QueryParams) => ClientResult<QueryResult>;
  privacy: () => ClientResult<PrivacyPage>;
  seo: () => ClientResult<SeoAudit>;
  searchConsole: () => ClientResult<SearchConsole>;
  searchIndex: () => ClientResult<SearchIndex>;
};

export type AllOnlyReads = {
  projectBreakdown: (options?: BreakdownOptions) => ClientResult<ProjectBreakdownResponse>;
  query: (sql: string, params?: QueryParams) => ClientResult<QueryResult>;
};

/**
 * @name projectOnlyReads
 * @description The terminals that exist only under `/v2/projects/:project`: the live visitor and
 * session rows, `liveVisitors` as an async iterable that reads `realtime/visitors` every
 * `everyMs` (5 seconds by default) until the signal aborts or a call fails, the dev widget's
 * `overview` and `logs` (the last 100 engine decisions, filtered by level, kind or message text), the `annotations` that overlap the scope's range, the traffic `anomalies` in it (`open` by default, newest day first), the `eventNames` and `propKeys` of the last 30 days for autocomplete, the `eventCatalog` of event names and prop types over the scope's `period` (with `builtin` for the SDK's own events), SQL over the project's views, the public `privacy` page facts, which answer `NOT_FOUND` while the project's `privacyPage` switch is off, and for project admins the live `seo` site check, the `searchConsole` numbers over the scope's range and the `searchIndex` status per page. Those three wait up to 60 seconds for an answer.
 *
 * @example
 * const reads = projectOnlyReads(send, { project: "skriuw", period: "7d", filter: {} });
 * await reads.query("select route, count(*) from pageviews group by 1 order by 2 desc limit 10");
 */
export function projectOnlyReads(send: Send, state: ScopeState): ProjectOnlyReads {
  const base = basePath(state);
  const { from, to, period } = toQuery(state);

  function realtimeVisitors(options: LiveRowsOptions = {}): ClientResult<ActiveVisitors> {
    return send.json<ActiveVisitors>({
      method: "GET",
      path: `${base}/realtime/visitors`,
      query: { limit: options.limit },
    });
  }

  async function* liveVisitors(options: LiveVisitorsOptions = {}) {
    while (!options.signal?.aborted) {
      const rows = await realtimeVisitors({ limit: options.limit });
      if (!rows.ok && rows.error.code !== "TIMEOUT") {
        yield rows;
        return;
      }
      if (rows.ok) yield rows;
      await pause(options.everyMs ?? defaultEveryMs, options.signal);
    }
  }

  return {
    realtimeVisitors,
    liveVisitors,
    realtimeSessions: (options = {}) =>
      send.json<LiveSessions>({
        method: "GET",
        path: `${base}/realtime/sessions`,
        query: { limit: options.limit },
      }),
    overview: () => send.json<Overview>({ method: "GET", path: `${base}/overview` }),
    logs: (options = {}) =>
      send.json<LogList>({
        method: "GET",
        path: `${base}/logs`,
        query: { level: options.level, kind: options.kind, q: options.q },
      }),
    annotations: (options = {}) =>
      send.json<AnnotationList>({
        method: "GET",
        path: `${base}/annotations`,
        query: { from, to, period, limit: options.limit, cursor: options.cursor },
      }),
    anomalies: (options = {}) =>
      send.json<AnomalyList>({
        method: "GET",
        path: `${base}/anomalies`,
        query: {
          from,
          to,
          period,
          status: options.status,
          limit: options.limit,
          cursor: options.cursor,
        },
      }),
    eventNames: (options = {}) =>
      send.json<EventNamesResponse>({
        method: "GET",
        path: `${base}/events/names`,
        query: { limit: options.limit },
      }),
    propKeys: (options = {}) =>
      send.json<PropKeysResponse>({
        method: "GET",
        path: `${base}/props/keys`,
        query: { limit: options.limit, event: options.event },
      }),
    eventCatalog: (options = {}) =>
      send.json<EventCatalog>({
        method: "GET",
        path: `${base}/events/catalog`,
        query: { period, builtin: options.builtin },
      }),
    query: (sql, params) =>
      send.json<QueryResult>({
        method: "POST",
        path: `${base}/query`,
        body: toBody(params ? { sql, params } : { sql }),
      }),
    privacy: () => send.json<PrivacyPage>({ method: "GET", path: `${base}/privacy` }),
    seo: () =>
      send.json<SeoAudit>({ method: "GET", path: `${base}/seo`, timeoutMs: slowTimeoutMs }),
    searchConsole: () =>
      send.json<SearchConsole>({
        method: "GET",
        path: `${base}/search-console`,
        query: { from, to, period },
        timeoutMs: slowTimeoutMs,
      }),
    searchIndex: () =>
      send.json<SearchIndex>({
        method: "GET",
        path: `${base}/search-console/index`,
        timeoutMs: slowTimeoutMs,
      }),
  };
}

/**
 * @name allOnlyReads
 * @description The terminals that exist only on the combined routes: the per-project breakdown
 * with each project's change and speed score, and SQL across every project the caller may read.
 *
 * @example
 * await allOnlyReads(send, { project: null, period: "7d", filter: {} }).projectBreakdown();
 */
export function allOnlyReads(send: Send, state: ScopeState): AllOnlyReads {
  const query = toQuery(state);

  return {
    projectBreakdown: (options = {}) =>
      send.json<ProjectBreakdownResponse>({
        method: "GET",
        path: "/v2/breakdown/project",
        query: {
          ...query,
          metrics: options.metrics?.join(","),
          limit: options.limit,
          cursor: options.cursor,
        },
      }),
    query: (sql, params) =>
      send.json<QueryResult>({
        method: "POST",
        path: "/v2/query",
        body: toBody(params ? { sql, params } : { sql }),
      }),
  };
}
