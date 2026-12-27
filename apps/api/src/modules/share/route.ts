import {
  CreatedShareLink,
  CreateShareLink,
  ProjectParams,
  SharedProject,
  ShareLinkList,
} from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { ShareLinkRecord } from "@spoar/engine";
import { Elysia, t } from "elysia";

import { randomSecret } from "../../access/secrets";
import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";

const tags = ["Sharing"];
const named = t.Composite([
  ProjectParams,
  t.Object({ link: t.String({ description: "The share link id (`shr_...`)." }) }),
]);
const maxLinks = 20;

function linkShape(link: ShareLinkRecord) {
  return {
    id: link.id,
    name: link.name,
    lastUsedAt: link.lastUsedAt?.toISOString() ?? null,
    createdAt: link.createdAt.toISOString(),
  };
}

/**
 * @name shareModule
 * @description Share links under `/v2/projects/:project/share-links` for project admins, and
 * `GET /v2/share`, which names the project an `sl_` token reads.
 *
 * @example
 * app.use(shareModule(deps, docsBase));
 */
export function shareModule(deps: AccessDeps, docsBase: string) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "share" })
    .use(access(deps, docsBase))
    .get(
      "/share",
      async ({ caller, set }) => {
        if (caller.kind !== "share") {
          return reject(engineError("UNAUTHORIZED", "Send a share token"), set);
        }
        const found = await deps.projects.find(caller.projectId);
        if (!found.ok) return reject(found.error, set);
        if (!found.value) return reject(engineError("NOT_FOUND", "Project not found"), set);
        const { id, name, domain } = found.value;
        return { data: { id, name, domain } };
      },
      {
        access: "public",
        response: { 200: SharedProject, ...errorResponses },
        detail: {
          summary: "The shared project",
          description: "The project an `sl_` token reads, sent as `Authorization: Bearer`.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/share-links",
      async ({ project, set }) => {
        const listed = await deps.shares.list(project.id);
        return listed.ok
          ? { data: listed.value.map(linkShape), nextCursor: null }
          : reject(listed.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        response: { 200: ShareLinkList, ...errorResponses },
        detail: { summary: "List share links", description: "Oldest first.", tags },
      },
    )
    .post(
      "/projects/:project/share-links",
      async ({ body, project, set, status }) => {
        const listed = await deps.shares.list(project.id);
        if (!listed.ok) return reject(listed.error, set);
        if (listed.value.length >= maxLinks) {
          const full = `A project holds at most ${maxLinks} share links`;
          return reject(engineError("VALIDATION_FAILED", full), set);
        }
        const token = randomSecret("sl_", 24);
        const tokenHash = await deps.hasher.sha256(token);
        const created = await deps.shares.create(project.id, { name: body.name, tokenHash });
        return created.ok
          ? status(201, { data: { ...linkShape(created.value), token } })
          : reject(created.error, set);
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        body: CreateShareLink,
        response: { 201: CreatedShareLink, ...errorResponses },
        detail: {
          summary: "Create a share link",
          description:
            "A read link to the project's aggregate numbers, without sign-in: no visitor, session or event detail, no SQL. The token is in this answer only.",
          tags,
        },
      },
    )
    .delete(
      "/projects/:project/share-links/:link",
      async ({ params, project, set, status }) => {
        const removed = await deps.shares.remove(project.id, params.link);
        if (!removed.ok) return reject(removed.error, set);
        return removed.value
          ? status(204, undefined)
          : reject(engineError("NOT_FOUND", "Share link not found"), set);
      },
      {
        params: named,
        projectAccess: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: {
          summary: "Revoke a share link",
          description: "It stops working at once.",
          tags,
        },
      },
    );
}
