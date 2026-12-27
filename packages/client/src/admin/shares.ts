import type {
  CreatedShareLink,
  CreateShareLink,
  SharedProject,
  ShareLinkList,
} from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import { toBody } from "../body";
import type { ClientResult, Send } from "../types";

export type SharesAdmin<Projects extends ProjectID> = {
  list: (project: Projects) => ClientResult<ShareLinkList>;
  create: (project: Projects, link: CreateShareLink) => ClientResult<CreatedShareLink>;
  remove: (project: Projects, id: string) => ClientResult<null>;
  current: () => ClientResult<SharedProject>;
};

/**
 * @name sharesAdmin
 * @description Share links of a project, admin only, and `current`, which names the project the
 * client's own `sl_` token reads.
 *
 * @example
 * await sharesAdmin<"skriuw">(send).create("skriuw", { name: "For the client" });
 */
export function sharesAdmin<Projects extends ProjectID>(send: Send): SharesAdmin<Projects> {
  function path(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/share-links`;
  }

  return {
    list: (project) => send.json<ShareLinkList>({ method: "GET", path: path(project) }),
    create: (project, link) =>
      send.json<CreatedShareLink>({ method: "POST", path: path(project), body: toBody(link) }),
    remove: (project, id) => send.remove(`${path(project)}/${encodeURIComponent(id)}`),
    current: () => send.json<SharedProject>({ method: "GET", path: "/v2/share" }),
  };
}
