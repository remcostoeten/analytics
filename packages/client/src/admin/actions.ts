import type {
  ActionList,
  ActionMatcher,
  ActionPreview,
  ActionResponse,
  CreateAction,
  UpdateAction,
} from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import { toBody } from "../body";
import type { ClientResult, Send } from "../types";

export type ActionsAdmin<Projects extends ProjectID> = {
  list: (project: Projects) => ClientResult<ActionList>;
  create: (project: Projects, action: CreateAction) => ClientResult<ActionResponse>;
  update: (project: Projects, id: string, changes: UpdateAction) => ClientResult<ActionResponse>;
  remove: (project: Projects, id: string) => ClientResult<null>;
  preview: (project: Projects, matchers: ActionMatcher[]) => ClientResult<ActionPreview>;
};

/**
 * @name actionsAdmin
 * @description The action routes, admin only: named definitions over stored events. Filter or
 * break down on one with the `action` dimension, and `preview` counts what matchers hit before
 * saving.
 *
 * @example
 * await actionsAdmin<"skriuw">(send).create("skriuw", { name: "signup", matchers: [{ event: "signup" }] });
 */
export function actionsAdmin<Projects extends ProjectID>(send: Send): ActionsAdmin<Projects> {
  function path(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/actions`;
  }

  return {
    list: (project) => send.json<ActionList>({ method: "GET", path: path(project) }),
    create: (project, action) =>
      send.json<ActionResponse>({ method: "POST", path: path(project), body: toBody(action) }),
    update: (project, id, changes) =>
      send.json<ActionResponse>({
        method: "PATCH",
        path: `${path(project)}/${encodeURIComponent(id)}`,
        body: toBody(changes),
      }),
    remove: (project, id) => send.remove(`${path(project)}/${encodeURIComponent(id)}`),
    preview: (project, matchers) =>
      send.json<ActionPreview>({
        method: "POST",
        path: `${path(project)}/preview`,
        body: toBody({ matchers }),
      }),
  };
}
