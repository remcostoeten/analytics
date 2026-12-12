import {
  maxReplayChunkBytes,
  maxReplaySeq,
  PageQuery,
  ProjectParams,
  Replay,
  ReplayList,
  ReplayUploaded,
  ReplayUploadParams,
  ReplayUploadQuery,
} from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError, ReplayLimits, ReplayPorts } from "@spoar/engine";
import { err } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";
import { Elysia, t } from "elysia";

import { isListed } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { failure } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions } from "../reads/guard";
import { listReplays, readChunk, readReplay, removeReplay, uploadChunk } from "./service";

export type ReplayDeps = ReplayPorts & { limits: ReplayLimits };

const tags = ["Session replay"];
const responses = { ...errorResponses, 429: errorResponses[400] };
const SessionParams = t.Object({
  ...ProjectParams.properties,
  session: ReplayUploadParams.properties.session,
});
const seq = t.Integer({ minimum: 0, maximum: maxReplaySeq });
const UploadParams = t.Object({ session: ReplayUploadParams.properties.session, seq });
const ChunkParams = t.Object({ ...SessionParams.properties, seq });

function canWatch(caller: Caller, project: ProjectID) {
  if (caller.kind === "user" && caller.role === "viewer") return false;
  return isListed(caller, project);
}

function refused(caller: Caller): EngineError {
  return caller.kind === "anonymous"
    ? engineError("UNAUTHORIZED", "Sign in or send an API token")
    : engineError("FORBIDDEN", "Recordings need an analyst, admin or API token");
}

/**
 * @name replayModule
 * @description Session replay (decision 45). `POST /v2/replay/:session/:seq` takes a chunk from the
 * browser or the proxy with the ingest keys. Under `/v2/projects/:project/replays` members who may
 * see visitor-level data and tokens that list the project read recordings, and admins delete them.
 * Recordings are never public, whatever `publicVisitorData` says. Without `replay`, the install has
 * no bucket and every route answers `UNAVAILABLE`.
 *
 * @example
 * app.use(replayModule(deps, reads, replay, docsBase));
 */
export function replayModule(
  deps: AccessDeps,
  reads: ReadsOptions,
  replay: Nullable<ReplayDeps>,
  docsBase: string,
) {
  const gate = readGate(reads, docsBase);

  async function withStore<Value>(
    run: (store: ReplayDeps) => Promise<Result<Value, EngineError>>,
  ): Promise<Result<Value, EngineError>> {
    return replay ? run(replay) : err(engineError("UNAVAILABLE", "Session replay has no bucket"));
  }

  return new Elysia({ name: "replay" })
    .use(access(deps, docsBase))
    .post(
      "/replay/:session/:seq",
      async ({ request, params, query, set, status }) => {
        const stored = await withStore(async (store) => {
          if (Number(request.headers.get("content-length") ?? 0) > maxReplayChunkBytes)
            return err(engineError("PAYLOAD_TOO_LARGE", "The chunk is over 1 MB"));
          return uploadChunk(store, request, { ...params, visitor: query.visitor });
        });
        if (stored.ok) return status(202, stored.value);
        const failed = failure(stored.error, set.headers, docsBase);
        set.status = failed.status;
        return failed.body;
      },
      {
        parse: "none",
        params: UploadParams,
        query: ReplayUploadQuery,
        access: "public",
        response: { 202: ReplayUploaded, ...responses, 413: errorResponses[400] },
        detail: {
          summary: "Upload a replay chunk",
          description:
            "One chunk of a recording as rrweb events: a gzipped JSON array, or a plain one that the API compresses, up to 1 MB. The key works as for events. `403` while the project's `replayEnabled` is off, `429` past the limit per session or the project's daily size, `503` when the install has no bucket. The same `seq` again replaces the chunk.",
          tags,
          security: [{ projectKey: [] }, { apiToken: [] }],
        },
      },
    )
    .get(
      "/projects/:project/replays",
      ({ request, caller, project, set }) =>
        gate.answer(request, caller, project, set, "private", async (params, id) =>
          canWatch(caller, id)
            ? withStore((store) => listReplays(store.index, id, params))
            : err(refused(caller)),
        ),
      {
        params: ProjectParams,
        query: t.Object({
          ...PageQuery.properties,
          visitor: t.Optional(t.String({ description: "Only this visitor's recordings." })),
        }),
        access: "project",
        response: { 200: ReplayList, ...responses },
        detail: {
          summary: "List replays",
          description:
            "The project's recordings, newest first. Never public: it needs an owner, admin or analyst who lists the project, or a token that does.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/replays/:session",
      ({ request, caller, project, params, set }) =>
        gate.answer(request, caller, project, set, "private", async (_, id) =>
          canWatch(caller, id)
            ? withStore((store) => readReplay(store.index, id, params.session))
            : err(refused(caller)),
        ),
      {
        params: SessionParams,
        access: "project",
        response: { 200: Replay, ...responses },
        detail: {
          summary: "Read a replay",
          description: "One recording and the chunks it is made of.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/replays/:session/chunks/:seq",
      async ({ caller, project, params, set }) => {
        const chunk = !project
          ? err(engineError("NOT_FOUND", "Project not found"))
          : canWatch(caller, project.id)
            ? await withStore((store) =>
                readChunk(store.bucket, {
                  projectId: project.id,
                  session: params.session,
                  seq: params.seq,
                }),
              )
            : err(refused(caller));
        if (chunk.ok) {
          set.headers["cache-control"] = "private, no-store";
          set.headers["content-type"] = "application/gzip";
          set.headers["x-content-type-options"] = "nosniff";
          return chunk.value;
        }
        const failed = failure(chunk.error, set.headers, docsBase);
        set.status = failed.status;
        return failed.body;
      },
      {
        params: ChunkParams,
        access: "project",
        detail: {
          summary: "Read a replay chunk",
          description:
            "The stored gzip of one chunk: a JSON array of rrweb events. Answers `application/gzip` and is never cached.",
          tags,
        },
      },
    )
    .delete(
      "/projects/:project/replays/:session",
      async ({ project, params, set, status }) => {
        const removed = await withStore(async (store) =>
          project
            ? removeReplay(store, project.id, params.session)
            : err(engineError("NOT_FOUND", "Project not found")),
        );
        if (removed.ok) return status(204, undefined);
        const failed = failure(removed.error, set.headers, docsBase);
        set.status = failed.status;
        return failed.body;
      },
      {
        params: SessionParams,
        access: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: {
          summary: "Delete a replay",
          description: "Deletes one recording for good. The session's events stay.",
          tags,
        },
      },
    );
}
