import {
  CreateSavedQuery,
  ProjectParams,
  QueryHistory,
  QueryPlan,
  QueryRequest,
  QueryResult,
  QuerySchema,
  SavedQueryList,
  SavedQueryResponse,
  UpdateSavedQuery,
} from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError, EngineReply, ProjectRecord, QueryActor } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import { Elysia, t } from "elysia";

import { canQuery, isOwner, signInRequired } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith, replyWith } from "../../plugins/error-handler";
import { errorResponses, readResponses } from "../../plugins/error-responses";
import type { ReplySet } from "../../plugins/error-handler";
import {
  changeSaved,
  createSaved,
  explainQuery,
  getSaved,
  listSaved,
  queryActor,
  queryCsv,
  queryHistory,
  querySchema,
  runQuery,
} from "./service";
import type { QueryOptions } from "./service";

const tags = ["SQL"];
const savedQueryParams = t.Object({
  query: t.String({ description: "The saved query id (`sq_...`)." }),
});

function wantsCsv(request: Request) {
  return (
    new URL(request.url).searchParams.get("format") === "csv" ||
    Boolean(request.headers.get("accept")?.includes("text/csv"))
  );
}

function signedIn(caller: Caller): Result<QueryActor, EngineError> {
  const actor = queryActor(caller);
  return actor ? ok(actor) : err(signInRequired());
}

/**
 * @name queryModule
 * @description The SQL console: `POST /projects/:project/query` and `POST /query` run one
 * read-only `SELECT` against the documented views, for one project or every project the caller
 * may query; `POST /query/explain` estimates its cost; `GET /query/schema` lists the views and
 * `GET /queries/history` the latest runs; `/queries` and `/queries/:query` keep saved queries,
 * shared by everyone who may run SQL and changed only by their creator or the owner. SQL needs an owner, an admin or analyst who lists the
 * project, a `sql` token or the debug console's widget token, and the project's `sqlEnabled` switch. Results answer CSV for
 * `Accept: text/csv` or `format=csv`.
 *
 * @example
 * app.use(queryModule(deps, query, docsBase));
 */
export function queryModule(deps: AccessDeps, options: QueryOptions, docsBase: string) {
  const reject = rejectWith(docsBase);
  const answer = replyWith(docsBase);

  async function queryable(caller: Caller): EngineReply<string[]> {
    const listed = await deps.projects.list(null);
    if (!listed.ok) return listed;
    const allowed = listed.value.filter((project) => canQuery(caller, project));
    return allowed.length > 0
      ? ok(allowed.map((project) => project.id))
      : err(engineError("FORBIDDEN", "No project allows you to run SQL"));
  }

  function onProject(caller: Caller, project: ProjectRecord) {
    const actor = signedIn(caller);
    if (!actor.ok) return actor;
    return canQuery(caller, project)
      ? ok({ actor: actor.value, projectIds: [project.id] })
      : err(engineError("FORBIDDEN", "You may not run SQL on this project"));
  }

  async function sqlUser(caller: Caller) {
    const scope = await everywhere(caller);
    return scope.ok ? ok(scope.value.actor) : scope;
  }

  async function everywhere(caller: Caller) {
    const actor = signedIn(caller);
    if (!actor.ok) return actor;
    const projects = await queryable(caller);
    return projects.ok ? ok({ actor: actor.value, projectIds: projects.value }) : projects;
  }

  function reply(request: Request, set: ReplySet, result: Result<QueryResult, EngineError>) {
    if (!result.ok || !wantsCsv(request)) return answer(result, set);
    set.headers["content-type"] = "text/csv; charset=utf-8";
    return queryCsv(result.value);
  }

  return new Elysia({ name: "query" })
    .use(access(deps, docsBase))
    .post(
      "/projects/:project/query",
      async ({ request, caller, project, body, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const scope = onProject(caller, project);
        if (!scope.ok) return reject(scope.error, set);
        const result = await runQuery(options, scope.value.actor, scope.value.projectIds, body);
        return reply(request, set, result);
      },
      {
        params: ProjectParams,
        projectAccess: "project",
        body: QueryRequest,
        response: { 200: t.Union([QueryResult, t.String()]), ...readResponses },
        detail: {
          summary: "Run SQL on one project",
          description:
            "One `SELECT` or `WITH` against the views in `/v2/query/schema`, limited to this project, as a read-only role with a 10-second timeout and 10,000 rows. `:from`, `:to` and `:project` come from `params` as bound values.",
          tags,
        },
      },
    )
    .post(
      "/query",
      async ({ request, caller, body, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const scope = await everywhere(caller);
        if (!scope.ok) return reject(scope.error, set);
        const result = await runQuery(options, scope.value.actor, scope.value.projectIds, body);
        return reply(request, set, result);
      },
      {
        access: "public",
        body: QueryRequest,
        response: { 200: t.Union([QueryResult, t.String()]), ...readResponses },
        detail: {
          summary: "Run SQL across projects",
          description: "As the per-project route, over every project you may run SQL on.",
          tags,
        },
      },
    )
    .post(
      "/query/explain",
      async ({ caller, body, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const scope = await everywhere(caller);
        if (!scope.ok) return reject(scope.error, set);
        return answer(
          await explainQuery(options, scope.value.actor, scope.value.projectIds, body),
          set,
        );
      },
      {
        access: "public",
        body: QueryRequest,
        response: { 200: QueryPlan, ...readResponses },
        detail: {
          summary: "Estimate a query's cost",
          description: "Postgres' plan with its total cost and estimated rows, without running it.",
          tags,
        },
      },
    )
    .get(
      "/query/schema",
      ({ caller, set }) => {
        const actor = signedIn(caller);
        return actor.ok ? querySchema() : reject(actor.error, set);
      },
      {
        access: "public",
        response: { 200: QuerySchema, ...errorResponses },
        detail: {
          summary: "The queryable views",
          description: "Every view with its columns, types and a one-line description.",
          tags,
        },
      },
    )
    .get(
      "/queries/history",
      async ({ caller, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const actor = signedIn(caller);
        if (!actor.ok) return reject(actor.error, set);
        return answer(await queryHistory(options.log, actor.value, isOwner(caller)), set);
      },
      {
        access: "public",
        response: { 200: QueryHistory, ...errorResponses },
        detail: {
          summary: "Latest query runs",
          description:
            "Your last 100 runs with duration, rows and whether they were blocked; the owner sees everyone's.",
          tags,
        },
      },
    )
    .get(
      "/queries",
      async ({ caller, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const actor = await sqlUser(caller);
        if (!actor.ok) return reject(actor.error, set);
        return answer(await listSaved(options.saved), set);
      },
      {
        access: "public",
        response: { 200: SavedQueryList, ...errorResponses },
        detail: {
          summary: "Saved queries",
          description: "Every saved query, by name, for anyone who may run SQL.",
          tags,
        },
      },
    )
    .post(
      "/queries",
      async ({ caller, body, set }) => {
        const actor = await sqlUser(caller);
        if (!actor.ok) return reject(actor.error, set);
        const created = await createSaved(options.saved, actor.value, body);
        if (created.ok) set.status = 201;
        return answer(created, set);
      },
      {
        access: "public",
        body: CreateSavedQuery,
        response: { 201: SavedQueryResponse, ...errorResponses },
        detail: {
          summary: "Save a query",
          description:
            "Name, SQL, an optional description and an optional chart type (`table`, `line` or `bar`). The SQL passes the same checks as a run.",
          tags,
        },
      },
    )
    .get(
      "/queries/:query",
      async ({ caller, params, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const actor = await sqlUser(caller);
        if (!actor.ok) return reject(actor.error, set);
        return answer(await getSaved(options.saved, params.query), set);
      },
      {
        params: savedQueryParams,
        access: "public",
        response: { 200: SavedQueryResponse, ...errorResponses },
        detail: { summary: "One saved query", description: "By its id.", tags },
      },
    )
    .patch(
      "/queries/:query",
      async ({ caller, params, body, set }) => {
        const actor = await sqlUser(caller);
        if (!actor.ok) return reject(actor.error, set);
        const changed = await changeSaved(
          options.saved,
          actor.value,
          isOwner(caller),
          params.query,
          body,
        );
        if (!changed.ok) return reject(changed.error, set);
        return changed.value ?? reject(engineError("NOT_FOUND", "Saved query not found"), set);
      },
      {
        params: savedQueryParams,
        access: "public",
        body: UpdateSavedQuery,
        response: { 200: SavedQueryResponse, ...errorResponses },
        detail: {
          summary: "Change a saved query",
          description: "Its creator or the owner may change it.",
          tags,
        },
      },
    )
    .delete(
      "/queries/:query",
      async ({ caller, params, set, status }) => {
        const actor = await sqlUser(caller);
        if (!actor.ok) return reject(actor.error, set);
        const removed = await changeSaved(
          options.saved,
          actor.value,
          isOwner(caller),
          params.query,
          null,
        );
        return removed.ok ? status(204, undefined) : reject(removed.error, set);
      },
      {
        params: savedQueryParams,
        access: "public",
        response: { 204: t.Void(), ...errorResponses },
        detail: {
          summary: "Delete a saved query",
          description: "Its creator or the owner may delete it.",
          tags,
        },
      },
    );
}
