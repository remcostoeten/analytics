import { ProjectParams, SourceMapList, SourceMapUploaded } from "@spoar/contract";
import { engineError } from "@spoar/engine";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { uploadSourceMap } from "./service";
import type { SourceMapDeps } from "./service";

const tags = ["Source maps"];
const uploadParams = t.Composite([
  ProjectParams,
  t.Object({
    release: t.String({ description: "The release the app reports.", maxLength: 128 }),
    file: t.String({
      description: "The script's file name, such as `app-9f8a.js`.",
      maxLength: 200,
    }),
  }),
]);

/**
 * @name sourceMapsModule
 * @description Source maps per release under `/v2/projects/:project`: deploy tools upload them,
 * admins list them. Error stacks read through them. Without a bucket the routes answer 503.
 *
 * @example
 * app.use(sourceMapsModule(deps, sourceMaps, () => new Date(), docsBase));
 */
export function sourceMapsModule(
  deps: AccessDeps,
  maps: SourceMapDeps | null,
  clock: () => Date,
  docsBase: string,
) {
  const reject = rejectWith(docsBase);
  const unavailable = engineError("UNAVAILABLE", "This install has no bucket for source maps");

  return new Elysia({ name: "source-maps" })
    .use(access(deps, docsBase))
    .put(
      "/projects/:project/releases/:release/sourcemaps/:file",
      async ({ params, project, request, set, status }) => {
        if (!maps) return reject(unavailable, set);
        const key = { projectId: project.id, release: params.release, file: params.file };
        const stored = await uploadSourceMap(maps, key, await request.text(), clock());
        return stored.ok ? status(201, { data: stored.value }) : reject(stored.error, set);
      },
      {
        parse: "none",
        params: uploadParams,
        projectAccess: "deploy",
        response: { 201: SourceMapUploaded, 413: errorResponses[400], ...errorResponses },
        detail: {
          summary: "Upload a source map",
          description:
            "The body is one script's version 3 source map as JSON, up to 16 MB. Needs a project admin, a `write` token or the project's secret key. `503` when the install has no bucket.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/sourcemaps",
      async ({ project, request, set }) => {
        if (!maps) return reject(unavailable, set);
        const release = new URL(request.url).searchParams.get("release");
        const listed = await maps.index.list(project.id, release);
        if (!listed.ok) return reject(listed.error, set);
        const data = listed.value.map((map) => ({
          release: map.release,
          file: map.file,
          bytes: map.bytes,
          createdAt: map.createdAt.toISOString(),
        }));
        return { data, nextCursor: null };
      },
      {
        params: ProjectParams,
        projectAccess: "admin",
        response: { 200: SourceMapList, ...errorResponses },
        detail: {
          summary: "List source maps",
          description: "Newest first, up to 500; `release` narrows it.",
          tags,
        },
      },
    );
}
