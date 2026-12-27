import {
  ActionList,
  ActionPreview,
  ActionResponse,
  CreateAction,
  PreviewAction,
  ProjectParams,
  UpdateAction,
} from "@spoar/contract";
import type { ActionStore } from "@spoar/engine";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { createAction, deleteAction, listActions, previewAction, updateAction } from "./service";

const tags = ["Actions"];
const named = t.Composite([
  ProjectParams,
  t.Object({ action: t.String({ description: "The action id (`act_...`)." }) }),
]);

/**
 * @name actionsModule
 * @description Named definitions over stored events under `/v2/projects/:project/actions`, for
 * project admins: list, create, change, delete and a preview count. Reads filter and break down on
 * them with the `action` dimension.
 *
 * @example
 * app.use(actionsModule(deps, store, () => new Date(), docsBase));
 */
export function actionsModule(
  deps: AccessDeps,
  store: ActionStore,
  clock: () => Date,
  docsBase: string,
) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "actions" })
    .use(access(deps, docsBase))
    .get(
      "/projects/:project/actions",
      async ({ project, set }) => {
        const listed = await listActions(store, project.id);
        return listed.ok ? { data: listed.value, nextCursor: null } : reject(listed.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        response: { 200: ActionList, ...errorResponses },
        detail: { summary: "List actions", description: "By name. Admins only.", tags },
      },
    )
    .post(
      "/projects/:project/actions",
      async ({ body, project, set, status }) => {
        const created = await createAction(store, project.id, body);
        return created.ok ? status(201, { data: created.value }) : reject(created.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        body: CreateAction,
        response: { 201: ActionResponse, ...errorResponses },
        detail: {
          summary: "Create an action",
          description:
            "A `name` and up to 10 `matchers`: an event with optional props, an autocaptured element by selector, text or href, or a pageview by path. Any one matcher counts, over events stored before and after. `trigger` alerts on it. `409` when the name is taken; a project holds at most 50.",
          tags,
        },
      },
    )
    .post(
      "/projects/:project/actions/preview",
      async ({ body, project, set }) => {
        const previewed = await previewAction(store, project.id, body.matchers, clock());
        return previewed.ok ? { data: previewed.value } : reject(previewed.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        body: PreviewAction,
        response: { 200: ActionPreview, ...errorResponses },
        detail: {
          summary: "Count what matchers hit",
          description:
            "How many human production events of the last 7 days the matchers hit, without saving anything.",
          tags,
        },
      },
    )
    .patch(
      "/projects/:project/actions/:action",
      async ({ body, params, project, set }) => {
        const updated = await updateAction(store, project.id, params.action, body);
        return updated.ok ? { data: updated.value } : reject(updated.error, set);
      },
      {
        params: named,
        projectAccess: "admin",
        body: UpdateAction,
        response: { 200: ActionResponse, ...errorResponses },
        detail: {
          summary: "Change an action",
          description: "Changes the fields sent; `trigger: null` stops its alerts.",
          tags,
        },
      },
    )
    .delete(
      "/projects/:project/actions/:action",
      async ({ params, project, set, status }) => {
        const removed = await deleteAction(store, project.id, params.action);
        return removed.ok ? status(204, undefined) : reject(removed.error, set);
      },
      {
        params: named,
        projectAccess: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: { summary: "Delete an action", description: "By its `act_` id.", tags },
      },
    );
}
