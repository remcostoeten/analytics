import {
  IssueList,
  SpeedElementList,
  SpeedResponse,
  SpeedRouteList,
  SpeedTimeseries,
  BreakdownResponse,
  EventList,
  HeatmapResponse,
  LiveEvents,
  MapResponse,
  PathsResponse,
  RetentionResponse,
  LifecycleResponse,
  StickinessResponse,
  PeopleList,
  ProjectBreakdownResponse,
  PersonResponse,
  RealtimeResponse,
  SessionList,
  StatsResponse,
  TimeseriesResponse,
  VisitorList,
} from "@spoar/contract";
import type { EngineError, EngineReply, ProjectRecord } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import { Elysia, t } from "elysia";

import { canRead, canReadDetail, signInRequired } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { readResponses } from "../../plugins/error-responses";
import {
  listEvents,
  listPeople,
  listSessions,
  listVisitors,
  personDetail,
} from "../details/service";
import { heatmap, lifecycle, paths, places, retention, stickiness } from "../reads/explore";
import { readGate } from "../reads/guard";
import type { ReadsOptions, ScopedRead } from "../reads/guard";
import { eventStream, liveEvents, liveQuery, liveStream } from "../reads/live";
import { listIssues } from "../issues/service";
import { download } from "../reads/export";
import {
  readSpeedScope,
  speedElements,
  speedRoutes,
  speedSummary,
  speedTimeseries,
} from "../speed/service";
import type { SpeedScoped } from "../speed/service";
import type { Listing } from "../reads/export";
import { projectBreakdown } from "./service";
import { breakdown, readScope, realtime, stats, timeseries } from "../reads/service";
import type { ReadScoped } from "../reads/service";
import {
  breakdownQuery,
  dimensionParams,
  eventsQuery,
  heatmapQuery,
  issuesQuery,
  lifecycleQuery,
  stickinessQuery,
  listQuery,
  liveEventsQuery,
  mapQuery,
  pageQuery,
  pathsQuery,
  retentionQuery,
  statsQuery,
  speedQuery,
  timeseriesQuery,
} from "../reads/query";
import type { ReplySet } from "../../plugins/error-handler";

type Scoped = { params: URLSearchParams; projects: string[]; records: ProjectRecord[] };

type Across = { request: Request; caller: Caller; set: ReplySet };

type Level = "aggregate" | "detail";

const tags = ["All projects"];
const projectFilter = "filter[project]";

/**
 * @name readableProjects
 * @description The projects a caller may read at the aggregate or the detail level, narrowed by
 * `filter[project]=a,b`. The filter is taken out of the parameters, since the project list
 * replaces it.
 *
 * @example
 * await readableProjects(deps, caller, params, false);
 */
async function readableProjects(
  deps: AccessDeps,
  caller: Caller,
  params: URLSearchParams,
  detail: boolean,
): EngineReply<Scoped> {
  const listed = await deps.projects.list(null);
  if (!listed.ok) return listed;
  const rest = new URLSearchParams(params);
  const wanted = rest.get(projectFilter);
  rest.delete(projectFilter);
  const names = wanted ? new Set(wanted.split(",").map((name) => name.trim())) : null;
  const records = listed.value.filter(
    (project) =>
      (detail ? canReadDetail(caller, project) : canRead(caller, project)) &&
      (names === null || names.has(project.id)),
  );
  return ok({ params: rest, projects: records.map((project) => project.id), records });
}

/**
 * @name combinedModule
 * @description Every read route without the `/projects/:project` prefix: stats, timeseries,
 * breakdowns (with `project` as a dimension), paths, retention, lifecycle, stickiness, heatmap, map, realtime, the
 * live feed and speed over the projects the caller may read,
 * and events, visitors and sessions over the projects whose visitor-level data the caller may see.
 * `/people` and `/people/:userId` link identified users across projects and need a signed-in
 * member or a token.
 *
 * @example
 * app.use(combinedModule(deps, reads, docsBase));
 */
export function combinedModule(deps: AccessDeps, options: ReadsOptions, docsBase: string) {
  const gate = readGate(options, docsBase);

  function across<Value>(
    caller: Caller,
    level: Level,
    run: (scoped: Scoped) => EngineReply<Value>,
  ) {
    return async (params: URLSearchParams): EngineReply<Value> => {
      const scoped = await readableProjects(deps, caller, params, level === "detail");
      return scoped.ok ? run(scoped.value) : scoped;
    };
  }

  function exploreList<Page extends Listing>(
    name: string,
    read: ScopedRead<ReadsOptions["store"], ReadScoped, Page>,
  ) {
    return ({ request, caller, set }: Across) =>
      gate.listMany(
        request,
        caller,
        set,
        "aggregate",
        name,
        across(caller, "aggregate", async ({ params, projects }) => {
          const scope = readScope(params, projects, options.clock());
          return scope.ok ? read(options.store, scope.value, params) : scope;
        }),
      );
  }

  function scopedRead<Store, Scope, Value>(
    store: Store,
    readScoped: (
      params: URLSearchParams,
      projects: string[],
      now: Date,
    ) => Result<Scope, EngineError>,
    read: ScopedRead<Store, Scope, Value>,
  ) {
    return ({ request, caller, set }: Across) =>
      gate.answerMany(
        request,
        caller,
        set,
        "aggregate",
        across(caller, "aggregate", async ({ params, projects }) => {
          const scoped = readScoped(params, projects, options.clock());
          return scoped.ok ? read(store, scoped.value, params) : scoped;
        }),
      );
  }

  function speedRead<Value>(read: ScopedRead<ReadsOptions["speed"], SpeedScoped, Value>) {
    return scopedRead(options.speed, readSpeedScope, read);
  }

  function explore<Value>(read: ScopedRead<ReadsOptions["store"], ReadScoped, Value>) {
    return scopedRead(options.store, readScope, read);
  }

  function signedIn(caller: Caller): Result<null, EngineError> {
    return caller.kind === "anonymous" || caller.kind === "share"
      ? err(signInRequired())
      : ok(null);
  }

  return new Elysia({ name: "combined" })
    .use(access(deps, docsBase))
    .get("/stats", explore(stats), {
      query: statsQuery,
      access: "public",
      response: { 200: StatsResponse, ...readResponses },
      detail: {
        summary: "Headline numbers across projects",
        description: "Summed over every readable project.",
        tags,
      },
    })
    .get("/timeseries", explore(timeseries), {
      query: timeseriesQuery,
      access: "public",
      response: { 200: TimeseriesResponse, ...readResponses },
      detail: {
        summary: "One metric over time across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get(
      "/breakdown/project",
      ({ request, caller, set }) =>
        gate.listMany(
          request,
          caller,
          set,
          "aggregate",
          "breakdown_project",
          across(caller, "aggregate", async ({ params, projects, records }) => {
            const scope = readScope(params, projects, options.clock());
            if (!scope.ok) return scope;
            const detail = new Set(
              records
                .filter((project) => canReadDetail(caller, project))
                .map((project) => project.id),
            );
            return projectBreakdown(options, scope.value, params, { records, detail });
          }),
        ),
      {
        query: breakdownQuery,
        access: "public",
        response: { 200: t.Union([ProjectBreakdownResponse, download]), ...readResponses },
        detail: {
          summary: "One row per project",
          description:
            "Visitors and pageviews (or `metrics`), each metric's change against the previous range, name, visibility, the Real Experience Score (all devices, p75) and open issues, null without `detail` access. Only projects with traffic in the range.",
          tags,
        },
      },
    )
    .get(
      "/breakdown/:dimension",
      ({ request, caller, params: path, set }) =>
        gate.listMany(
          request,
          caller,
          set,
          "aggregate",
          `breakdown_${path.dimension}`,
          across(caller, "aggregate", async ({ params, projects }) => {
            const scope = readScope(params, projects, options.clock());
            return scope.ok ? breakdown(options.store, scope.value, path.dimension, params) : scope;
          }),
        ),
      {
        params: dimensionParams,
        query: breakdownQuery,
        access: "public",
        response: { 200: t.Union([BreakdownResponse, download]), ...readResponses },
        detail: {
          summary: "Top values of a dimension across projects",
          description: "`breakdown/project` has its own route with more columns.",
          tags,
        },
      },
    )
    .get(
      "/realtime",
      ({ request, caller, set }) =>
        gate.answerMany(
          request,
          caller,
          set,
          "live",
          across(caller, "aggregate", ({ projects }) =>
            realtime(options.store, projects, options.clock()),
          ),
        ),
      {
        access: "public",
        response: { 200: RealtimeResponse, ...readResponses },
        detail: {
          summary: "The last five minutes across projects",
          description: "As the per-project route.",
          tags,
        },
      },
    )
    .get(
      "/events",
      ({ request, caller, set }) =>
        gate.listMany(
          request,
          caller,
          set,
          "private",
          "events",
          across(caller, "detail", ({ params, projects }) =>
            listEvents(options.details, params, projects, options.clock()),
          ),
        ),
      {
        query: eventsQuery,
        access: "public",
        response: { 200: t.Union([EventList, download]), ...readResponses },
        detail: {
          summary: "Raw events across projects",
          description: "Projects whose visitor-level data you may see.",
          tags,
        },
      },
    )
    .get(
      "/visitors",
      ({ request, caller, set }) =>
        gate.listMany(
          request,
          caller,
          set,
          "private",
          "visitors",
          across(caller, "detail", ({ params, projects }) =>
            listVisitors(options.details, params, projects, options.clock()),
          ),
        ),
      {
        query: listQuery,
        access: "public",
        response: { 200: t.Union([VisitorList, download]), ...readResponses },
        detail: {
          summary: "Visitors across projects",
          description: "Each project's visitors counted separately.",
          tags,
        },
      },
    )
    .get(
      "/sessions",
      ({ request, caller, set }) =>
        gate.listMany(
          request,
          caller,
          set,
          "private",
          "sessions",
          across(caller, "detail", ({ params, projects }) =>
            listSessions(options.details, params, projects, options.clock()),
          ),
        ),
      {
        query: listQuery,
        access: "public",
        response: { 200: t.Union([SessionList, download]), ...readResponses },
        detail: { summary: "Sessions across projects", description: "Newest first.", tags },
      },
    )
    .get(
      "/people",
      ({ request, caller, set }) =>
        gate.listMany(
          request,
          caller,
          set,
          "private",
          "people",
          across(caller, "detail", async ({ params, projects }) => {
            const allowed = signedIn(caller);
            return allowed.ok ? listPeople(options.details, params, projects) : allowed;
          }),
        ),
      {
        query: pageQuery,
        access: "public",
        response: { 200: t.Union([PeopleList, download]), ...readResponses },
        detail: {
          summary: "Identified people",
          description: "One row per `userId` from `identify`, linked across projects.",
          tags,
        },
      },
    )
    .get(
      "/people/:userId",
      ({ request, caller, params: path, set }) =>
        gate.answerMany(
          request,
          caller,
          set,
          "private",
          across(caller, "detail", async ({ projects }) => {
            const allowed = signedIn(caller);
            return allowed.ok ? personDetail(options.details, projects, path.userId) : allowed;
          }),
        ),
      {
        params: t.Object({
          userId: t.String({
            minLength: 1,
            description: "The `userId` the SDK sent with `identify`.",
          }),
        }),
        access: "public",
        response: { 200: PersonResponse, ...readResponses },
        detail: {
          summary: "One person across projects",
          description:
            "Which project they came in through, from where, and every visit in time order.",
          tags,
        },
      },
    )
    .get("/paths", exploreList("paths", paths), {
      query: pathsQuery,
      access: "public",
      response: { 200: t.Union([PathsResponse, download]), ...readResponses },
      detail: {
        summary: "Where visitors went next, across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get("/retention", explore(retention), {
      query: retentionQuery,
      access: "public",
      response: { 200: RetentionResponse, ...readResponses },
      detail: {
        summary: "Returning visitors by cohort, across projects",
        description: "Each project's visitors counted separately.",
        tags,
      },
    })
    .get("/lifecycle", explore(lifecycle), {
      query: lifecycleQuery,
      access: "public",
      response: { 200: LifecycleResponse, ...readResponses },
      detail: {
        summary: "Visitor lifecycle across projects",
        description: "As the per-project route; each project's visitors counted separately.",
        tags,
      },
    })
    .get("/stickiness", explore(stickiness), {
      query: stickinessQuery,
      access: "public",
      response: { 200: StickinessResponse, ...readResponses },
      detail: {
        summary: "Visitors by days active, across projects",
        description: "As the per-project route; each project's visitors counted separately.",
        tags,
      },
    })
    .get("/heatmap", explore(heatmap), {
      query: heatmapQuery,
      access: "public",
      response: { 200: HeatmapResponse, ...readResponses },
      detail: {
        summary: "Weekday and hour heatmap across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get("/map", exploreList("map", places), {
      query: mapQuery,
      access: "public",
      response: { 200: t.Union([MapResponse, download]), ...readResponses },
      detail: {
        summary: "Visitors per place across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get(
      "/realtime/events",
      ({ request, caller, set }) =>
        gate.answerMany(
          request,
          caller,
          set,
          "private",
          async (params): EngineReply<LiveEvents | Response> => {
            const [readable, detailed] = await Promise.all([
              readableProjects(deps, caller, params, false),
              readableProjects(deps, caller, params, true),
            ]);
            if (!readable.ok) return readable;
            if (!detailed.ok) return detailed;
            const query = liveQuery(
              readable.value.params,
              readable.value.projects,
              request.headers.get("last-event-id"),
            );
            if (!query.ok) return query;
            const visible = new Set(detailed.value.projects);
            if (request.headers.get("accept")?.includes("text/event-stream")) {
              return ok(
                liveStream(options.feed, query.value, visible, options.live, request.signal),
              );
            }
            return liveEvents(options.feed, query.value, visible, {
              ms: options.live.waitMs,
              signal: request.signal,
            });
          },
        ),
      {
        query: liveEventsQuery,
        access: "public",
        response: { 200: t.Union([LiveEvents, eventStream]), ...readResponses },
        detail: {
          summary: "Live events across projects",
          description:
            "As the per-project route; visitor and session ids only for projects with `detail` access.",
          tags,
        },
      },
    )
    .get("/speed", speedRead(speedSummary), {
      query: speedQuery,
      access: "public",
      response: { 200: SpeedResponse, ...readResponses },
      detail: { summary: "Speed across projects", description: "As the per-project route.", tags },
    })
    .get("/speed/timeseries", speedRead(speedTimeseries), {
      query: speedQuery,
      access: "public",
      response: { 200: SpeedTimeseries, ...readResponses },
      detail: {
        summary: "One metric per day across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get("/speed/routes", speedRead(speedRoutes), {
      query: speedQuery,
      access: "public",
      response: { 200: SpeedRouteList, ...readResponses },
      detail: {
        summary: "Speed per route across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get("/speed/elements", speedRead(speedElements), {
      query: speedQuery,
      access: "public",
      response: { 200: SpeedElementList, ...readResponses },
      detail: {
        summary: "Elements behind slow values across projects",
        description: "As the per-project route.",
        tags,
      },
    })
    .get(
      "/issues",
      ({ request, caller, set }) =>
        gate.answerMany(
          request,
          caller,
          set,
          "private",
          across(caller, "detail", ({ params, projects }) =>
            listIssues(options.issues, params, projects),
          ),
        ),
      {
        query: issuesQuery,
        access: "public",
        response: { 200: IssueList, ...readResponses },
        detail: {
          summary: "Issues across projects",
          description: "Projects whose visitor-level data you may see, most recently seen first.",
          tags,
        },
      },
    );
}
