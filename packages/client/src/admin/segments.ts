import type { CreateSegment, SegmentList, SegmentResponse, UpdateSegment } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import { toBody } from "../body";
import type { ClientResult, Send } from "../types";

export type SegmentsAdmin<Projects extends ProjectID> = {
  list: (project: Projects) => ClientResult<SegmentList>;
  create: (project: Projects, segment: CreateSegment) => ClientResult<SegmentResponse>;
  update: (project: Projects, id: string, changes: UpdateSegment) => ClientResult<SegmentResponse>;
  remove: (project: Projects, id: string) => ClientResult<null>;
};

/**
 * @name segmentsAdmin
 * @description The saved filter sets of a project: anyone who may read it lists them, admins
 * change them. Read with one through `segment(name)` on a scope.
 *
 * @example
 * await segmentsAdmin<"skriuw">(send).create("skriuw", { name: "dutch", filters: { country: "NL" } });
 */
export function segmentsAdmin<Projects extends ProjectID>(send: Send): SegmentsAdmin<Projects> {
  function path(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/segments`;
  }

  return {
    list: (project) => send.json<SegmentList>({ method: "GET", path: path(project) }),
    create: (project, segment) =>
      send.json<SegmentResponse>({ method: "POST", path: path(project), body: toBody(segment) }),
    update: (project, id, changes) =>
      send.json<SegmentResponse>({
        method: "PATCH",
        path: `${path(project)}/${encodeURIComponent(id)}`,
        body: toBody(changes),
      }),
    remove: (project, id) => send.remove(`${path(project)}/${encodeURIComponent(id)}`),
  };
}
