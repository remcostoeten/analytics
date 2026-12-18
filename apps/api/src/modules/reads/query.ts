import {
  AnomaliesQuery,
  BreakdownQuery,
  EventNamesQuery,
  ExportFormat,
  FilterQuery,
  HeatmapQuery,
  IssueStatus,
  LifecycleQuery,
  LiveEventsQuery,
  MapQuery,
  oneOf,
  PathsQuery,
  ProjectParams,
  PropKeysQuery,
  RangeQuery,
  RetentionQuery,
  SpeedDevice,
  SpeedEnvironment,
  SpeedGroup,
  SpeedInterval,
  SpeedRelease,
  StickinessQuery,
  TimeseriesQuery,
  VitalMetric,
} from "@spoar/contract";
import { Type } from "@sinclair/typebox";
import type { TInteger } from "@sinclair/typebox";
import { t } from "elysia";

import { exportPageSize } from "./export";

const limit = t.Integer({
  minimum: 1,
  maximum: exportPageSize,
  description: `Rows per page, 1 to 100 (default 20), or up to ${exportPageSize} with \`format\`.`,
});
const cursor = Type.String({
  minLength: 1,
  description: "The opaque `nextCursor` of the previous page.",
});
const format = Type.Union(ExportFormat.anyOf, {
  description:
    "Returns every row as one download instead of a page, up to 1,000,000 rows: `csv` with a header row and nested fields as dotted columns, `json` as the normal answer with all rows in `data`, `sql` as `CREATE TABLE` and `INSERT` statements for Postgres or SQLite. `Accept: text/csv` also asks for CSV.",
});

function queryInteger(schema: TInteger) {
  return t.Integer({
    minimum: schema.minimum,
    maximum: schema.maximum,
    description: schema.description,
  });
}

const pageFields = { limit: Type.Optional(limit), cursor: Type.Optional(cursor) };
const listFields = { ...pageFields, format: Type.Optional(format) };

const speedFilters = Type.Object({
  filter: Type.Optional(
    Type.Record(Type.String(), Type.String(), {
      description:
        "`filter[route]`, `filter[page]` and `filter[country]`; a value, or `!value` to exclude.",
    }),
  ),
});

/**
 * @name scopeQuery
 * @description The query every aggregate read takes: the contract's `RangeQuery` and
 * `FilterQuery`, so `from`, `to`, `period`, `traffic` and `filter[<dimension>]` are in the OpenAPI
 * document. Parsing stays in `readScope`, which also reads each `filter[...]` key.
 *
 * @example
 * Type.Composite([scopeQuery, Type.Pick(TimeseriesQuery, ["compare"])]);
 */
const scopeQuery = Type.Composite([RangeQuery, FilterQuery]);
export const statsQuery = Type.Composite([scopeQuery, Type.Pick(TimeseriesQuery, ["baseline"])]);

/**
 * @name timeseriesQuery
 * @description `scopeQuery` plus the contract's `TimeseriesQuery`: `metric`, `interval` and
 * `compare`. `metric` is optional here so a missing one answers the API's own 400.
 *
 * @example
 * app.get("/projects/:project/timeseries", handler, { query: timeseriesQuery });
 */
export const timeseriesQuery = Type.Composite([scopeQuery, Type.Partial(TimeseriesQuery)]);

/**
 * @name breakdownQuery
 * @description `scopeQuery` plus the contract's `BreakdownQuery` (`metrics`), paging and the
 * `format` download.
 *
 * @example
 * app.get("/projects/:project/breakdown/:dimension", handler, { query: breakdownQuery });
 */
export const breakdownQuery = Type.Composite([scopeQuery, BreakdownQuery, Type.Object(listFields)]);

/**
 * @name pathsQuery
 * @description `scopeQuery` plus the contract's `PathsQuery` (`page` and `direction`), paging and
 * `format`.
 *
 * @example
 * app.get("/projects/:project/paths", handler, { query: pathsQuery });
 */
export const pathsQuery = Type.Composite([scopeQuery, PathsQuery, Type.Object(listFields)]);

/**
 * @name retentionQuery
 * @description `scopeQuery` plus the cohort `interval`, `week` or `month`.
 *
 * @example
 * app.get("/projects/:project/retention", handler, { query: retentionQuery });
 */
export const retentionQuery = Type.Composite([scopeQuery, RetentionQuery]);

/**
 * @name lifecycleQuery
 * @description `scopeQuery` plus the period `interval`, `day`, `week` or `month`.
 *
 * @example
 * app.get("/projects/:project/lifecycle", handler, { query: lifecycleQuery });
 */
export const lifecycleQuery = Type.Composite([scopeQuery, LifecycleQuery]);

/**
 * @name stickinessQuery
 * @description `scopeQuery` plus the optional `interval`, `week` or `month`, which adds one
 * histogram per period.
 *
 * @example
 * app.get("/projects/:project/stickiness", handler, { query: stickinessQuery });
 */
export const stickinessQuery = Type.Composite([scopeQuery, StickinessQuery]);

const discoveryLimit = queryInteger(EventNamesQuery.properties.limit);

/**
 * @name eventNamesQuery
 * @description The event name list's query: `limit`. The window is always the last 30 days.
 *
 * @example
 * app.get("/projects/:project/events/names", handler, { query: eventNamesQuery });
 */
export const eventNamesQuery = Type.Object({ limit: Type.Optional(discoveryLimit) });

/**
 * @name propKeysQuery
 * @description The prop key list's query: `limit` and an optional `event` name.
 *
 * @example
 * app.get("/projects/:project/props/keys", handler, { query: propKeysQuery });
 */
export const propKeysQuery = Type.Object({
  limit: Type.Optional(discoveryLimit),
  event: PropKeysQuery.properties.event,
});

/**
 * @name heatmapQuery
 * @description `scopeQuery` plus the heatmap `metric` and the IANA `timezone` to bucket in.
 *
 * @example
 * app.get("/projects/:project/heatmap", handler, { query: heatmapQuery });
 */
export const heatmapQuery = Type.Composite([scopeQuery, HeatmapQuery]);

/**
 * @name mapQuery
 * @description `scopeQuery` plus the map `level`, paging and `format`.
 *
 * @example
 * app.get("/projects/:project/map", handler, { query: mapQuery });
 */
export const mapQuery = Type.Composite([scopeQuery, MapQuery, Type.Object(listFields)]);

/**
 * @name liveEventsQuery
 * @description The live feed's query: `traffic`, `filter[<dimension>]`, `limit` and `after`, the
 * id of the last event seen.
 *
 * @example
 * app.get("/projects/:project/realtime/events", handler, { query: liveEventsQuery });
 */
export const liveEventsQuery = Type.Composite([
  FilterQuery,
  Type.Object({
    limit: Type.Optional(queryInteger(LiveEventsQuery.properties.limit)),
    after: LiveEventsQuery.properties.after,
  }),
]);

/**
 * @name eventsQuery
 * @description The raw events list: `scopeQuery`, one event `name`, paging and `format`.
 *
 * @example
 * app.get("/projects/:project/events", handler, { query: eventsQuery });
 */
export const eventsQuery = Type.Composite([
  scopeQuery,
  Type.Object({
    name: Type.Optional(Type.String({ minLength: 1, description: "Keep one event name." })),
    ...listFields,
  }),
]);

/**
 * @name listQuery
 * @description A visitor or session list: `scopeQuery`, paging and `format`.
 *
 * @example
 * app.get("/projects/:project/visitors", handler, { query: listQuery });
 */
export const listQuery = Type.Composite([scopeQuery, Type.Object(listFields)]);

/**
 * @name pageQuery
 * @description Paging and `format` alone, for lists of one visitor or session.
 *
 * @example
 * app.get("/projects/:project/sessions/:session/events", handler, { query: pageQuery });
 */
export const pageQuery = Type.Object(listFields);

/**
 * @name speedQuery
 * @description The speed reads' query: the date range, `device`, `environment`, `percentile`,
 * `metric` where the route needs one, `interval` for the series, `group` and `minShare` for the
 * routes, `release`, the route, page and country filters, and paging.
 *
 * @example
 * app.get("/projects/:project/speed", handler, { query: speedQuery });
 */
export const speedQuery = Type.Composite([
  RangeQuery,
  speedFilters,
  Type.Object({
    device: Type.Optional(SpeedDevice),
    environment: Type.Optional(SpeedEnvironment),
    interval: Type.Optional(SpeedInterval),
    group: Type.Optional(SpeedGroup),
    minShare: Type.Optional(
      Type.String({
        pattern: "^(0(\\.\\d+)?|1(\\.0+)?)$",
        description:
          "`speed/routes` only: leaves out routes with less than this share of the samples, from 0 to 1; default 0.005, `0` keeps them all.",
      }),
    ),
    percentile: Type.Optional(
      oneOf(["50", "75", "90", "95", "99"], {
        description: "Which percentile of the samples the values show; default 75.",
      }),
    ),
    metric: Type.Optional(
      Type.Union(VitalMetric.anyOf, {
        description:
          "The Web Vital: `lcp`, `inp`, `cls`, `fcp` or `ttfb`. Required on `speed/timeseries` and `speed/elements`.",
      }),
    ),
    release: Type.Optional(SpeedRelease),
    ...pageFields,
  }),
]);

/**
 * @name issuesQuery
 * @description The issue list's query: `status` and paging.
 *
 * @example
 * app.get("/projects/:project/issues", handler, { query: issuesQuery });
 */
export const issuesQuery = Type.Object({
  status: Type.Optional(
    Type.Union(IssueStatus.anyOf, { description: "Keep one status; every issue by default." }),
  ),
  ...pageFields,
});

/**
 * @name pagingQuery
 * @description `limit` and `cursor` alone, for paged answers without a download.
 *
 * @example
 * app.get("/projects/:project/issues/:issue/events", handler, { query: pagingQuery });
 */
export const pagingQuery = Type.Object(pageFields);

/**
 * @name annotationsQuery
 * @description The annotation list's query: the read range (`from` and `to`, or `period`) and
 * paging.
 *
 * @example
 * app.get("/projects/:project/annotations", handler, { query: annotationsQuery });
 */
export const annotationsQuery = Type.Composite([RangeQuery, Type.Object(pageFields)]);

/**
 * @name anomaliesQuery
 * @description The anomaly list's query: the contract's range and `status`, with `limit` read
 * from the query string as an integer of 1 to 100.
 *
 * @example
 * app.get("/projects/:project/anomalies", handler, { query: anomaliesQuery });
 */
export const anomaliesQuery = Type.Composite([
  Type.Omit(AnomaliesQuery, ["limit"]),
  Type.Object({
    limit: Type.Optional(t.Integer({ minimum: 1, maximum: 100, description: "Rows per page." })),
  }),
]);

/**
 * @name realtimeQuery
 * @description The realtime summary's query: `include=visitors` adds the active visitor rows, and
 * `limit` caps them (1 to 200, default 50).
 *
 * @example
 * app.get("/projects/:project/realtime", handler, { query: realtimeQuery });
 */
export const realtimeQuery = Type.Object({
  include: Type.Optional(
    Type.Literal("visitors", {
      description: "Adds the active visitor rows as `visitors`; needs `detail` access.",
    }),
  ),
  limit: Type.Optional(
    Type.String({
      pattern: "^[0-9]+$",
      description: "Caps the visitor rows, 1 to 200; default 50.",
    }),
  ),
});

const dimension = Type.String({
  minLength: 1,
  description:
    "A registered dimension such as `page`, `referrer_domain`, `country`, `browser`, `device` or `utm_source`, or `prop:<key>`, `trait:<key>` and `group:<type>`.",
});

/**
 * @name dimensionParams
 * @description The `:dimension` path parameter of the breakdown across projects.
 *
 * @example
 * app.get("/breakdown/:dimension", handler, { params: dimensionParams });
 */
export const dimensionParams = Type.Object({ dimension });

/**
 * @name breakdownParams
 * @description The `:project` and `:dimension` path parameters of a project's breakdown.
 *
 * @example
 * app.get("/projects/:project/breakdown/:dimension", handler, { params: breakdownParams });
 */
export const breakdownParams = Type.Composite([ProjectParams, dimensionParams]);

/**
 * @name releasesQuery
 * @description The query of the release list: the range, which defaults to `90d` there, and a
 * page of at most 100 rows.
 *
 * @example
 * app.get("/projects/:project/releases", handler, { query: releasesQuery });
 */
export const releasesQuery = Type.Composite([
  RangeQuery,
  Type.Object({
    limit: Type.Optional(
      t.Integer({ minimum: 1, maximum: 100, description: "Rows per page, 1 to 100 (default 20)." }),
    ),
    cursor: Type.Optional(cursor),
  }),
]);
