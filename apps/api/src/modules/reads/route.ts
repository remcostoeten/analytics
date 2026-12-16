import {
  BreakdownResponse,
  EventCatalog,
  EventCatalogQuery,
  EventNamesResponse,
  HeatmapResponse,
  LiveEvents,
  MapResponse,
  PathsResponse,
  ProjectParams,
  PropKeysResponse,
  RealtimeResponse,
  RetentionResponse,
  LifecycleResponse,
  StickinessResponse,
  StatsResponse,
  TimeseriesResponse,
} from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError, ProjectRecord } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import { Elysia, t } from "elysia";

import { canReadDetail, isListed } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { errorResponses } from "../../plugins/error-responses";
import { eventCatalog, eventNames, propKeys } from "./discovery";
import { heatmap, lifecycle, paths, places, retention, stickiness } from "./explore";
import { download } from "./export";
import type { Listing } from "./export";
import { readGate } from "./guard";
import type { ReadsOptions, Set } from "./guard";
import { eventStream, liveEvents, liveQuery, liveStream } from "./live";
import { activeVisitors } from "../widget/service";
import { breakdown, readScope, realtime, stats, timeseries } from "./service";
import {
  breakdownParams,
  breakdownQuery,
  eventNamesQuery,
  heatmapQuery,
  lifecycleQuery,
  liveEventsQuery,
  mapQuery,
  pathsQuery,
  propKeysQuery,
  realtimeQuery,
  retentionQuery,
  scopeQuery,
  stickinessQuery,
  timeseriesQuery,
} from "./query";

const tags = ["Reads"];

function readsSamples(caller: Caller, project: ProjectRecord | null) {
  if (!project || caller.kind !== "token") return false;
  return (
    (caller.scope === "read" || caller.scope === "write" || caller.scope === "admin") &&
    isListed(caller, project.id)
  );
}

type Route = { request: Request; caller: Caller; project: ProjectRecord | null; set: Set };
const readResponses = { ...errorResponses, 429: errorResponses[400] };

/**
 * @name readsModule
 * @description The aggregate reads under `/v2/projects/:project`: `stats`, `timeseries`,
 * `breakdown/:dimension`, `paths`, `retention`, `lifecycle`, `stickiness`, `heatmap`, `map`, the autocomplete lists `events/names` and `props/keys`, the `events/catalog` of event names and prop types, `realtime` and the live feed
 * `realtime/events`, all at the `project` level; the feed adds visitor and session ids only with
 * `detail` access. Public projects answer with
 * `Cache-Control: public, s-maxage=60`, private ones with `private, max-age=60` (`realtime`
 * 15 seconds), and anonymous
 * callers are rate limited per daily IP hash. `breakdown`, `paths` and `map` also answer
 * `format=csv|json|sql` (or `Accept: text/csv`) with every row as one download.
 *
 * @example
 * app.use(readsModule(deps, reads, docsBase));
 */
export function readsModule(deps: AccessDeps, options: ReadsOptions, docsBase: string) {
  const gate = readGate(options, docsBase);

  function answer<Value>(
    request: Request,
    caller: Caller,
    project: ProjectRecord | null,
    set: Set,
    run: (params: URLSearchParams, projectId: string) => Promise<Result<Value, EngineError>>,
  ) {
    return gate.answer(request, caller, project, set, "aggregate", run);
  }

  function scoped(params: URLSearchParams, projectId: string) {
    return readScope(params, [projectId], options.clock());
  }

  function explore<Value>(
    read: (
      store: ReadsOptions["store"],
      scope: Parameters<typeof paths>[1],
      params: URLSearchParams,
    ) => Promise<Result<Value, EngineError>>,
  ) {
    return ({ request, caller, project, set }: Route) =>
      answer(request, caller, project, set, async (params, id) => {
        const scope = scoped(params, id);
        return scope.ok ? read(options.store, scope.value, params) : scope;
      });
  }

  function exploreList<Page extends Listing>(
    name: string,
    read: (
      store: ReadsOptions["store"],
      scope: Parameters<typeof paths>[1],
      params: URLSearchParams,
    ) => Promise<Result<Page, EngineError>>,
  ) {
    return ({ request, caller, project, set }: Route) =>
      gate.list(request, caller, project, set, "aggregate", name, async (params, id) => {
        const scope = scoped(params, id);
        return scope.ok ? read(options.store, scope.value, params) : scope;
      });
  }

  async function withVisitors(
    caller: Caller,
    project: ProjectRecord | null,
    params: URLSearchParams,
    id: string,
  ): Promise<Result<RealtimeResponse, EngineError>> {
    if (!project || !canReadDetail(caller, project)) {
      return err(
        caller.kind === "anonymous"
          ? engineError("UNAUTHORIZED", "Sign in or send an API token")
          : engineError("FORBIDDEN", "Visitor-level data needs an analyst, admin or API token"),
      );
    }
    if (!options.widget) return err(engineError("UNAVAILABLE", "The widget store is not set"));
    const now = options.clock();
    const [summary, visitors] = await Promise.all([
      realtime(options.store, [id], now),
      activeVisitors(options.widget, id, params, now),
    ]);
    if (!summary.ok) return summary;
    if (!visitors.ok) return visitors;
    return ok({ ...summary.value, visitors: visitors.value.data });
  }

  return new Elysia({ name: "reads" })
    .use(access(deps, docsBase))
    .get(
      "/projects/:project/stats",
      ({ request, caller, project, set }) =>
        answer(request, caller, project, set, async (params, id) => {
          const scope = scoped(params, id);
          return scope.ok ? stats(options.store, scope.value) : scope;
        }),
      {
        params: ProjectParams,
        query: scopeQuery,
        access: "project",
        response: { 200: StatsResponse, ...readResponses },
        detail: {
          summary: "Headline numbers",
          description:
            "Visitors, sessions, pageviews, pages per session, bounce rate and session duration, each with the previous period.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/timeseries",
      ({ request, caller, project, set }) =>
        answer(request, caller, project, set, async (params, id) => {
          const scope = scoped(params, id);
          return scope.ok ? timeseries(options.store, scope.value, params) : scope;
        }),
      {
        params: ProjectParams,
        query: timeseriesQuery,
        access: "project",
        response: { 200: TimeseriesResponse, ...readResponses },
        detail: {
          summary: "One metric over time",
          description:
            "Buckets by `interval` (hour, day, week, month) in UTC; `compare=previous` adds the previous period.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/breakdown/:dimension",
      ({ request, caller, project, params: path, set }) =>
        gate.list(
          request,
          caller,
          project,
          set,
          "aggregate",
          `breakdown_${path.dimension}`,
          async (params, id) => {
            const scope = scoped(params, id);
            return scope.ok ? breakdown(options.store, scope.value, path.dimension, params) : scope;
          },
        ),
      {
        params: breakdownParams,
        query: breakdownQuery,
        access: "project",
        response: { 200: t.Union([BreakdownResponse, download]), ...readResponses },
        detail: {
          summary: "Top values of a dimension",
          description:
            "Any dimension from the registry, `prop:<key>` or `trait:<key>`, with the `metrics` list and each value's share of visitors.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/realtime",
      ({ request, caller, project, set, query }) =>
        query.include === "visitors"
          ? gate.answer(request, caller, project, set, "private", (params, id) =>
              withVisitors(caller, project, params, id),
            )
          : gate.answer(request, caller, project, set, "live", (_, id) =>
              realtime(options.store, [id], options.clock()),
            ),
      {
        params: ProjectParams,
        query: realtimeQuery,
        access: "project",
        response: { 200: RealtimeResponse, ...readResponses },
        detail: {
          summary: "The last five minutes",
          description:
            "Human visitors, pageviews per minute, top pages and countries. `include=visitors` adds `visitors`, the rows of `realtime/visitors`, which needs `detail` access.",
          tags,
        },
      },
    )
    .get("/projects/:project/paths", exploreList("paths", paths), {
      params: ProjectParams,
      query: pathsQuery,
      access: "project",
      response: { 200: t.Union([PathsResponse, download]), ...readResponses },
      detail: {
        summary: "Where visitors went next",
        description:
          "The pages viewed right after `page` in the same session, or right before it with `direction=previous`, with counts and drop-off.",
        tags,
      },
    })
    .get("/projects/:project/retention", explore(retention), {
      params: ProjectParams,
      query: retentionQuery,
      access: "project",
      response: { 200: RetentionResponse, ...readResponses },
      detail: {
        summary: "Returning visitors by cohort",
        description:
          "Cohorts by the `week` or `month` of the first visit in the range, with the share returning in each later period.",
        tags,
      },
    })
    .get("/projects/:project/lifecycle", explore(lifecycle), {
      params: ProjectParams,
      query: lifecycleQuery,
      access: "project",
      response: { 200: LifecycleResponse, ...readResponses },
      detail: {
        summary: "New, returning, resurrected and dormant visitors",
        description:
          "Per `day`, `week` (default) or `month`: visitors first seen then, active in the period before too, back after a gap, and gone since the period before.",
        tags,
      },
    })
    .get("/projects/:project/stickiness", explore(stickiness), {
      params: ProjectParams,
      query: stickinessQuery,
      access: "project",
      response: { 200: StickinessResponse, ...readResponses },
      detail: {
        summary: "Visitors by days active",
        description:
          "How many visitors were active on 1, 2, 3 and more distinct UTC days in the range, with shares and the average. `interval=week` or `month` adds one histogram per period as `periods`.",
        tags,
      },
    })
    .get(
      "/projects/:project/events/names",
      ({ request, caller, project, set }) =>
        answer(request, caller, project, set, (params, id) =>
          eventNames(options.store, id, params, options.clock()),
        ),
      {
        params: ProjectParams,
        query: eventNamesQuery,
        access: "project",
        response: { 200: EventNamesResponse, ...readResponses },
        detail: {
          summary: "Event names for autocomplete",
          description:
            "Distinct event names of the last 30 days with counts, most used first, from human production traffic. Reads at most the newest 100,000 events and sets `sampled` when it reached that cap.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/props/keys",
      ({ request, caller, project, set }) =>
        answer(request, caller, project, set, (params, id) =>
          propKeys(options.store, id, params, options.clock()),
        ),
      {
        params: ProjectParams,
        query: propKeysQuery,
        access: "project",
        response: { 200: PropKeysResponse, ...readResponses },
        detail: {
          summary: "Prop keys for autocomplete",
          description:
            "Distinct event prop keys of the last 30 days with counts, optionally for one `event`, from human production traffic. Reads at most the newest 20,000 events, or 5,000 for one event, and sets `sampled` when it reached that cap.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/events/catalog",
      ({ request, caller, project, set }) => {
        const samples = readsSamples(caller, project);
        return gate.answer(
          request,
          caller,
          project,
          set,
          samples ? "private" : "aggregate",
          (params, id) => eventCatalog(options.store, id, params, options.clock(), samples),
        );
      },
      {
        params: ProjectParams,
        query: EventCatalogQuery,
        access: "project",
        response: { 200: EventCatalog, ...readResponses },
        detail: {
          summary: "Event catalog",
          description:
            "Every custom event of the `period` (default `30d`) from human production traffic, with its count, first and last seen, and per prop the value types it arrived with. `builtin=true` adds the events the SDK sends on its own, such as `pageview` and `web_vital`. Callers with a `read` or `admin` API token also get up to 5 distinct string values per prop as `samples`; public access never does, as values can hold personal data. Reads at most the newest 100,000 events and sets `truncated` when it reached that cap.",
          tags,
        },
      },
    )
    .get("/projects/:project/heatmap", explore(heatmap), {
      params: ProjectParams,
      query: heatmapQuery,
      access: "project",
      response: { 200: HeatmapResponse, ...readResponses },
      detail: {
        summary: "Weekday and hour heatmap",
        description:
          "`visitors` or `pageviews` per weekday (1 is Monday) and hour in `timezone`, default UTC.",
        tags,
      },
    })
    .get("/projects/:project/map", exploreList("map", places), {
      params: ProjectParams,
      query: mapQuery,
      access: "project",
      response: { 200: t.Union([MapResponse, download]), ...readResponses },
      detail: {
        summary: "Visitors per place",
        description: "Per `country`, `region` or `city`, with coordinates for a map.",
        tags,
      },
    })
    .get(
      "/projects/:project/realtime/events",
      ({ request, caller, project, set }) =>
        gate.answer(
          request,
          caller,
          project,
          set,
          "private",
          async (params, id): Promise<Result<LiveEvents | Response, EngineError>> => {
            const query = liveQuery(params, [id], request.headers.get("last-event-id"));
            if (!query.ok) return query;
            const detailed = new Set(project && canReadDetail(caller, project) ? [id] : []);
            if (request.headers.get("accept")?.includes("text/event-stream")) {
              return ok(
                liveStream(options.feed, query.value, detailed, options.live, request.signal),
              );
            }
            return liveEvents(options.feed, query.value, detailed, {
              ms: options.live.waitMs,
              signal: request.signal,
            });
          },
        ),
      {
        params: ProjectParams,
        query: liveEventsQuery,
        access: "project",
        response: { 200: t.Union([LiveEvents, eventStream]), ...readResponses },
        detail: {
          summary: "Live events",
          description:
            "Long-polls: without `after` the last five minutes at once, with it the newer events as soon as they arrive or an empty page after 25 seconds. `Accept: text/event-stream` streams the same pages as server-sent events. Visitor and session ids need `detail` access.",
          tags,
        },
      },
    );
}
