import {
  CreateSegment,
  ProjectParams,
  SegmentList,
  SegmentResponse,
  UpdateSegment,
} from "@spoar/contract";
import type { SegmentStore } from "@spoar/engine";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { createSegment, deleteSegment, listSegments, updateSegment } from "./service";

const tags = ["Segments"];
const named = t.Composite([
  ProjectParams,
  t.Object({ segment: t.String({ description: "The segment id (`seg_...`)." }) }),
]);

/**
 * @name segmentsModule
 * @description Saved filter sets under `/v2/projects/:project/segments`: anyone who may read the
 * project lists them, its admins create, change and delete them. Reads take one as
 * `segment=<name>`.
 *
 * @example
 * app.use(segmentsModule(deps, store, docsBase));
 */
export function segmentsModule(deps: AccessDeps, store: SegmentStore, docsBase: string) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "segments" })
    .use(access(deps, docsBase))
    .get(
      "/projects/:project/segments",
      async ({ project, set }) => {
        const listed = await listSegments(store, project.id);
        return listed.ok ? { data: listed.value, nextCursor: null } : reject(listed.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "project",
        response: { 200: SegmentList, ...errorResponses },
        detail: {
          summary: "List segments",
          description: "The saved filter sets, by name. Pass one to a read as `segment=<name>`.",
          tags,
        },
      },
    )
    .post(
      "/projects/:project/segments",
      async ({ body, project, set, status }) => {
        const created = await createSegment(store, project.id, body);
        return created.ok ? status(201, { data: created.value }) : reject(created.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        body: CreateSegment,
        response: { 201: SegmentResponse, ...errorResponses },
        detail: {
          summary: "Save a segment",
          description:
            "A `name` and up to 20 `filters`, one value per dimension. `409` when the name is taken; a project holds at most 50.",
          tags,
        },
      },
    )
    .patch(
      "/projects/:project/segments/:segment",
      async ({ body, params, project, set }) => {
        const updated = await updateSegment(store, project.id, params.segment, body);
        return updated.ok ? { data: updated.value } : reject(updated.error, set);
      },
      {
        params: named,
        projectAccess: "admin",
        body: UpdateSegment,
        response: { 200: SegmentResponse, ...errorResponses },
        detail: { summary: "Change a segment", description: "Changes the fields sent.", tags },
      },
    )
    .delete(
      "/projects/:project/segments/:segment",
      async ({ params, project, set, status }) => {
        const removed = await deleteSegment(store, project.id, params.segment);
        return removed.ok ? status(204, undefined) : reject(removed.error, set);
      },
      {
        params: named,
        projectAccess: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: { summary: "Delete a segment", description: "By its `seg_` id.", tags },
      },
    );
}
