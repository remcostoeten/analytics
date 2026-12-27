import {
  BoardList,
  BoardResponse,
  CreateBoard,
  CreateInsight,
  InsightList,
  InsightResponse,
  ProjectParams,
  PublicBoard,
  UpdateBoard,
  UpdateInsight,
} from "@spoar/contract";
import type { ProjectRecord } from "@spoar/engine";
import { Elysia, t } from "elysia";

import { isListed, refusal } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { failure, rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import {
  createBoard,
  createInsight,
  deleteBoard,
  deleteInsight,
  listBoards,
  listInsights,
  publicBoard,
  updateBoard,
  updateInsight,
} from "./service";
import type { InsightDeps } from "./service";

const insightParams = t.Composite([
  ProjectParams,
  t.Object({ insight: t.String({ description: "The insight id (`ins_...`)." }) }),
]);
const boardParams = t.Composite([
  ProjectParams,
  t.Object({ board: t.String({ description: "The board id (`brd_...`)." }) }),
]);
const tags = ["Insights"];

// Lists are for people and tokens of the project; anonymous readers get the public board only.
function memberOnly(caller: Caller, project: ProjectRecord) {
  return isListed(caller, project.id)
    ? null
    : refusal(caller, "Insights and boards need a member or token of the project");
}

/**
 * @name insightsModule
 * @description Saved reads and boards under `/v2/projects/:project`: members and tokens of the
 * project list them, its admins change them, and anyone who may read the project reads its public
 * board. Running an insight calls the read route its kind names.
 *
 * @example
 * app.use(insightsModule(deps, insights, docsBase));
 */
export function insightsModule(deps: AccessDeps, insights: InsightDeps, docsBase: string) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "insights" })
    .use(access(deps, docsBase))
    .get(
      "/projects/:project/insights",
      async ({ caller, project, set }) => {
        const refused = memberOnly(caller, project);
        if (refused) return reject(refused, set);
        const listed = await listInsights(insights, project.id);
        return listed.ok ? { data: listed.value, nextCursor: null } : reject(listed.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "project",
        response: { 200: InsightList, ...errorResponses },
        detail: {
          summary: "List insights",
          description:
            "For members and tokens of the project. `problem` names why stored parameters no longer validate; such an insight should not be run.",
          tags,
        },
      },
    )
    .post(
      "/projects/:project/insights",
      async ({ body, project, set, status }) => {
        const created = await createInsight(insights, project.id, body);
        if (!created.ok) {
          const failed = failure(created.error, set.headers, docsBase);
          set.status = failed.status;
          return failed.body;
        }
        return status(201, { data: created.value });
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        body: CreateInsight,
        response: { 201: InsightResponse, ...errorResponses },
        detail: {
          summary: "Save an insight",
          description:
            "A `kind` and the query parameters of its route. Parameters the route would refuse are `400`; a `sql` insight names a saved query.",
          tags,
        },
      },
    )
    .patch(
      "/projects/:project/insights/:insight",
      async ({ body, params, project, set }) => {
        const updated = await updateInsight(insights, project.id, params.insight, body);
        return updated.ok ? { data: updated.value } : reject(updated.error, set);
      },
      {
        params: insightParams,
        projectAccess: "admin",
        body: UpdateInsight,
        response: { 200: InsightResponse, ...errorResponses },
        detail: { summary: "Change an insight", description: "Changes the fields sent.", tags },
      },
    )
    .delete(
      "/projects/:project/insights/:insight",
      async ({ params, project, set, status }) => {
        const removed = await deleteInsight(insights, project.id, params.insight);
        return removed.ok ? status(204, undefined) : reject(removed.error, set);
      },
      {
        params: insightParams,
        projectAccess: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: {
          summary: "Delete an insight",
          description: "Also takes it off every board.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/boards",
      async ({ caller, project, set }) => {
        const refused = memberOnly(caller, project);
        if (refused) return reject(refused, set);
        const listed = await listBoards(insights, project.id);
        return listed.ok ? { data: listed.value, nextCursor: null } : reject(listed.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "project",
        response: { 200: BoardList, ...errorResponses },
        detail: {
          summary: "List boards",
          description: "For members and tokens of the project.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/public-board",
      async ({ project, set }) => {
        const shown = await publicBoard(insights, project.id);
        return shown.ok ? { data: shown.value } : reject(shown.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "project",
        response: { 200: PublicBoard, ...errorResponses },
        detail: {
          summary: "The public board",
          description:
            "The project's public board and its insights, for anyone who may read the project. `404` when none is public.",
          tags,
        },
      },
    )
    .post(
      "/projects/:project/boards",
      async ({ body, project, set, status }) => {
        const created = await createBoard(insights, project.id, body);
        if (!created.ok) {
          const failed = failure(created.error, set.headers, docsBase);
          set.status = failed.status;
          return failed.body;
        }
        return status(201, { data: created.value });
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        body: CreateBoard,
        response: { 201: BoardResponse, ...errorResponses },
        detail: {
          summary: "Create a board",
          description:
            "A `name`, `items` in order with a `width`, and `public`. A public board replaces the project's previous one and holds no SQL insight.",
          tags,
        },
      },
    )
    .patch(
      "/projects/:project/boards/:board",
      async ({ body, params, project, set }) => {
        const updated = await updateBoard(insights, project.id, params.board, body);
        return updated.ok ? { data: updated.value } : reject(updated.error, set);
      },
      {
        params: boardParams,
        projectAccess: "admin",
        body: UpdateBoard,
        response: { 200: BoardResponse, ...errorResponses },
        detail: {
          summary: "Change a board",
          description: "Rename, reorder, resize or publish it.",
          tags,
        },
      },
    )
    .delete(
      "/projects/:project/boards/:board",
      async ({ params, project, set, status }) => {
        const removed = await deleteBoard(insights, project.id, params.board);
        return removed.ok ? status(204, undefined) : reject(removed.error, set);
      },
      {
        params: boardParams,
        projectAccess: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: { summary: "Delete a board", description: "Its insights stay.", tags },
      },
    );
}
