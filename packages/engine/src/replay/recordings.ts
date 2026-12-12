import { maxReplayChunkBytes } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID, SessionID, VisitorID } from "@spoar/shared/semantic";

import { authorize } from "../authorize";
import type { Credentials } from "../draft";
import { engineError } from "../errors";
import type { EngineError } from "../errors";
import type { Clock, Hasher, ProjectStore, RateLimiter } from "../ports";
import type { ReplayBucket, ReplayChunk, ReplayIndex } from "../ports/replay";

export type ReplayStore = { bucket: ReplayBucket; index: ReplayIndex };

export type ReplayPorts = ReplayStore & {
  projects: ProjectStore;
  hasher: Hasher;
  limiter: RateLimiter;
  clock: Clock;
};

export type ReplayUpload = {
  credentials: Credentials;
  origin: Nullable<string>;
  session: SessionID;
  visitor: VisitorID;
  seq: number;
  body: Uint8Array<ArrayBuffer>;
};

export type ReplayLimits = { perMinute: number; dailyBytes: number };

const bracket = "[".charCodeAt(0);
const windowSeconds = 60;
const removeBatch = 500;

/**
 * @name replayKey
 * @description Where a chunk lives in the bucket.
 *
 * @example
 * replayKey({ projectId: "docs", session: "s1", seq: 2 }); // "replays/docs/s1/2.json.gz"
 */
export function replayKey({ projectId, session, seq }: ReplayChunk) {
  return `replays/${projectId}/${session}/${seq}.json.gz`;
}

async function gzipped(body: Uint8Array<ArrayBuffer>): Promise<Nullable<Uint8Array<ArrayBuffer>>> {
  if (body[0] === 0x1f && body[1] === 0x8b) return body;
  if (body[0] !== bracket) return null;
  const stream = new Blob([body]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * @name storeReplayChunk
 * @description Stores one chunk of a recording: a gzip body, or the plain JSON array a closing page
 * sends, which is compressed here. The key is checked like ingest and the project needs
 * `replayEnabled` on. Each session gets `perMinute` uploads and each project `dailyBytes` per UTC
 * day. The same `seq` again replaces the chunk, unless another visitor sent it. The row is written
 * before the object, so a stored object always has a row that leads to it.
 *
 * @example
 * await storeReplayChunk(ports, upload, { perMinute: 60, dailyBytes: 200 * 1024 * 1024 });
 */
export async function storeReplayChunk(
  ports: ReplayPorts,
  upload: ReplayUpload,
  limits: ReplayLimits,
): Promise<Result<{ bytes: number }, EngineError>> {
  const access = await authorize(ports.projects, ports.hasher, upload.credentials, upload.origin);
  if (!access.ok) return access;
  if (!access.value.replayEnabled)
    return err(engineError("FORBIDDEN", "Session replay is off for this project"));
  if (upload.body.length > maxReplayChunkBytes)
    return err(engineError("PAYLOAD_TOO_LARGE", "The chunk is over 1 MB"));
  const { projectId } = access.value;
  const { session, visitor, seq } = upload;
  const decision = await ports.limiter.hit(
    `replay:${projectId}:${session}`,
    limits.perMinute,
    windowSeconds,
  );
  if (!decision.allowed) {
    return err({
      ...engineError("RATE_LIMITED", "Too many chunks for this session"),
      details: { retryAfterSeconds: decision.retryAfterSeconds },
    });
  }
  const body = await gzipped(upload.body);
  if (!body)
    return err(engineError("VALIDATION_FAILED", "The body is not gzip and not a JSON array"));
  const chunk = { projectId, session, seq };
  const added = await ports.index.add(
    { ...chunk, visitor, bytes: body.length },
    ports.clock.now(),
    limits.dailyBytes,
  );
  if (!added.ok) return added;
  if (added.value === "taken")
    return err(engineError("FORBIDDEN", "Another visitor recorded this session"));
  if (added.value === "full")
    return err(engineError("RATE_LIMITED", "The project's recordings are full for today"));
  const put = await ports.bucket.put(replayKey(chunk), body);
  return put.ok ? ok({ bytes: body.length }) : put;
}

async function removeChunks({ bucket, index }: ReplayStore, chunks: ReplayChunk[]) {
  let removed = 0;
  for (let start = 0; start < chunks.length; start += removeBatch) {
    const part = chunks.slice(start, start + removeBatch);
    const objects = await bucket.remove(part.map(replayKey));
    if (!objects.ok) return objects;
    const rows = await index.remove(part);
    if (!rows.ok) return rows;
    removed += rows.value;
  }
  return ok(removed);
}

/**
 * @name deleteReplay
 * @description Deletes one recording, objects first. False when the session has none.
 *
 * @example
 * await deleteReplay({ bucket, index }, "docs", "s1");
 */
export async function deleteReplay(
  store: ReplayStore,
  projectId: ProjectID,
  session: SessionID,
): Promise<Result<boolean, EngineError>> {
  const found = await store.index.find(projectId, session);
  if (!found.ok) return found;
  if (!found.value) return ok(false);
  const chunks = found.value.seqs.map((seq) => ({ projectId, session, seq }));
  const removed = await removeChunks(store, chunks);
  return removed.ok ? ok(true) : removed;
}

/**
 * @name sweepReplays
 * @description Deletes the recordings of projects that no longer exist, and those past the
 * retention of projects that turned automatic deletion on, up to `batch` chunks per run. Answers
 * how many chunks went.
 *
 * @example
 * await sweepReplays({ bucket, index }, new Date(), 5000);
 */
export async function sweepReplays(store: ReplayStore, now: Date, batch: number) {
  const due = await store.index.due(now, batch);
  return due.ok ? removeChunks(store, due.value) : due;
}
