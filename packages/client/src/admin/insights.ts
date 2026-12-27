import type {
  BoardList,
  BoardResponse,
  CreateBoard,
  CreateInsight,
  InsightList,
  InsightResponse,
  PublicBoard,
  UpdateBoard,
  UpdateInsight,
} from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import { toBody } from "../body";
import type { ClientResult, Send } from "../types";

export type InsightsAdmin<Projects extends ProjectID> = {
  list: (project: Projects) => ClientResult<InsightList>;
  create: (project: Projects, insight: CreateInsight) => ClientResult<InsightResponse>;
  update: (project: Projects, id: string, changes: UpdateInsight) => ClientResult<InsightResponse>;
  remove: (project: Projects, id: string) => ClientResult<null>;
};

export type BoardsAdmin<Projects extends ProjectID> = {
  list: (project: Projects) => ClientResult<BoardList>;
  create: (project: Projects, board: CreateBoard) => ClientResult<BoardResponse>;
  update: (project: Projects, id: string, changes: UpdateBoard) => ClientResult<BoardResponse>;
  remove: (project: Projects, id: string) => ClientResult<null>;
  published: (project: Projects) => ClientResult<PublicBoard>;
};

/**
 * @name insightsAdmin
 * @description The saved reads of a project: members and tokens list them, admins change them.
 * Run one by calling the read its `kind` names with its `query`.
 *
 * @example
 * await insightsAdmin<"skriuw">(send).create("skriuw", { name: "Visitors", kind: "trend", query: { metric: "visitors" } });
 */
export function insightsAdmin<Projects extends ProjectID>(send: Send): InsightsAdmin<Projects> {
  function path(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/insights`;
  }

  return {
    list: (project) => send.json<InsightList>({ method: "GET", path: path(project) }),
    create: (project, insight) =>
      send.json<InsightResponse>({ method: "POST", path: path(project), body: toBody(insight) }),
    update: (project, id, changes) =>
      send.json<InsightResponse>({
        method: "PATCH",
        path: `${path(project)}/${encodeURIComponent(id)}`,
        body: toBody(changes),
      }),
    remove: (project, id) => send.remove(`${path(project)}/${encodeURIComponent(id)}`),
  };
}

/**
 * @name boardsAdmin
 * @description The boards of a project, and `published`, the public board anyone who may read
 * the project can fetch.
 *
 * @example
 * await boardsAdmin<"skriuw">(send).published("skriuw");
 */
export function boardsAdmin<Projects extends ProjectID>(send: Send): BoardsAdmin<Projects> {
  function path(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/boards`;
  }

  return {
    list: (project) => send.json<BoardList>({ method: "GET", path: path(project) }),
    create: (project, board) =>
      send.json<BoardResponse>({ method: "POST", path: path(project), body: toBody(board) }),
    update: (project, id, changes) =>
      send.json<BoardResponse>({
        method: "PATCH",
        path: `${path(project)}/${encodeURIComponent(id)}`,
        body: toBody(changes),
      }),
    remove: (project, id) => send.remove(`${path(project)}/${encodeURIComponent(id)}`),
    published: (project) =>
      send.json<PublicBoard>({
        method: "GET",
        path: `/v2/projects/${encodeURIComponent(project)}/public-board`,
      }),
  };
}
