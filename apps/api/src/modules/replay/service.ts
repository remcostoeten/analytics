import type { Replay, ReplayList, ReplaySummary, ReplayUploadParams } from "@spoar/contract";
import { deleteReplay, engineError, replayKey, storeReplayChunk, invalid } from "@spoar/engine";
import type {
  EngineReply,
  ReplayBucket,
  ReplayChunk,
  ReplayIndex,
  ReplayLimits,
  ReplayPorts,
  ReplayRecord,
  ReplayStore,
} from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { ProjectID, SessionID, VisitorID } from "@spoar/shared/semantic";

import { ingestCredentials } from "../events/service";
import { pageOut, readPage } from "../reads/params";

const missing = err(engineError("NOT_FOUND", "This session has no recording"));

function summaryOf(record: ReplayRecord): ReplaySummary {
  return {
    session: record.session,
    visitor: record.visitor,
    startedAt: record.startedAt.toISOString(),
    endedAt: record.endedAt.toISOString(),
    chunks: record.chunks,
    bytes: record.bytes,
  };
}

/**
 * @name uploadChunk
 * @description Reads the request's body and key and stores the chunk.
 *
 * @example
 * await uploadChunk(replay, request, { session: "s1", seq: 0, visitor: "v1" });
 */
export async function uploadChunk(
  ports: ReplayPorts & { limits: ReplayLimits },
  request: Request,
  chunk: ReplayUploadParams & { visitor: VisitorID },
): EngineReply<{ bytes: number }> {
  return storeReplayChunk(
    ports,
    {
      ...chunk,
      credentials: ingestCredentials(request),
      origin: request.headers.get("origin"),
      body: new Uint8Array(await request.arrayBuffer()),
    },
    ports.limits,
  );
}

/**
 * @name listReplays
 * @description A page of a project's recordings, newest first. `visitor`, `session` (comma
 * separated), `page` and `country` seen in the session, `errors=true` and `minSeconds` narrow it.
 *
 * @example
 * await listReplays(index, "docs", new URLSearchParams({ limit: "20" }));
 */
export async function listReplays(
  index: ReplayIndex,
  project: ProjectID,
  params: URLSearchParams,
): EngineReply<ReplayList> {
  const page = readPage(params);
  if (!page.ok) return page;
  const { limit, offset } = page.value;
  const minSeconds = Number(params.get("minSeconds") ?? 0);
  if (!Number.isInteger(minSeconds) || minSeconds < 0) {
    return invalid("minSeconds must be a whole number of seconds");
  }
  const sessions = params.get("session")?.split(",").slice(0, 100);
  const found = await index.list(project, {
    visitor: params.get("visitor"),
    ...(sessions ? { sessions } : {}),
    page: params.get("page"),
    country: params.get("country"),
    errors: params.get("errors") === "true",
    minSeconds,
    limit,
    offset,
  });
  if (!found.ok) return found;
  return ok(pageOut(page.value, found.value, summaryOf));
}

/**
 * @name readReplay
 * @description One recording with the numbers of its chunks, or `NOT_FOUND`.
 *
 * @example
 * await readReplay(index, "docs", "s1");
 */
export async function readReplay(
  index: ReplayIndex,
  project: ProjectID,
  session: SessionID,
): EngineReply<Replay> {
  const found = await index.find(project, session);
  if (!found.ok) return found;
  if (!found.value) return missing;
  return ok({ data: { ...summaryOf(found.value), seqs: found.value.seqs } });
}

/**
 * @name readChunk
 * @description The stored bytes of one chunk, or `NOT_FOUND`.
 *
 * @example
 * await readChunk(bucket, { projectId: "docs", session: "s1", seq: 0 });
 */
export async function readChunk(bucket: ReplayBucket, chunk: ReplayChunk) {
  const object = await bucket.get(replayKey(chunk));
  if (!object.ok) return object;
  return object.value ? ok(object.value) : missing;
}

/**
 * @name removeReplay
 * @description Deletes a recording, or `NOT_FOUND` when the session has none.
 *
 * @example
 * await removeReplay(store, "docs", "s1");
 */
export async function removeReplay(
  store: ReplayStore,
  project: ProjectID,
  session: SessionID,
): EngineReply<null> {
  const removed = await deleteReplay(store, project, session);
  if (!removed.ok) return removed;
  return removed.value ? ok(null) : missing;
}
