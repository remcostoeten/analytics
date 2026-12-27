import type { StackFrame } from "@spoar/contract";
import { engineError, fileKey, invalid, originalPosition } from "@spoar/engine";
import type {
  EngineReply,
  ReplayBucket,
  SourceMap,
  SourceMapIndex,
  SourceMapKey,
} from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

export type SourceMapDeps = { index: SourceMapIndex; bucket: ReplayBucket };

const maxBytes = 16 * 1024 * 1024;

function objectKey({ projectId, release, file }: SourceMapKey) {
  return `sourcemaps/${[projectId, release, file].map(encodeURIComponent).join("/")}.gz`;
}

async function packed(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unpacked(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

// The fields a map needs to place a frame; anything else is refused at upload.
function readMap(text: string): Nullable<SourceMap> {
  try {
    const map: Partial<SourceMap> = JSON.parse(text);
    const usable =
      map.version === 3 &&
      Array.isArray(map.sources) &&
      Array.isArray(map.names) &&
      typeof map.mappings === "string";
    return usable ? (map as SourceMap) : null;
  } catch {
    return null;
  }
}

/**
 * @name uploadSourceMap
 * @description Stores one script's source map for a release, gzipped, in the private bucket. Only
 * a version 3 map of up to 16 MB is accepted; a second upload of the same file replaces it.
 *
 * @example
 * await uploadSourceMap(deps, { projectId: "shop", release: "1.4.0", file: "app.js" }, body, new Date());
 */
export async function uploadSourceMap(
  deps: SourceMapDeps,
  key: SourceMapKey,
  body: string,
  now: Date,
) {
  if (body.length > maxBytes) return err(engineError("PAYLOAD_TOO_LARGE", "The map is over 16 MB"));
  if (!readMap(body)) return invalid("The body is not a version 3 source map");
  const bytes = await packed(body);
  const stored = await deps.bucket.put(objectKey(key), bytes);
  if (!stored.ok) return stored;
  const added = await deps.index.add({ ...key, bytes: bytes.byteLength }, now);
  if (!added.ok) return added;
  return ok({
    release: key.release,
    file: key.file,
    bytes: bytes.byteLength,
    createdAt: now.toISOString(),
  });
}

/**
 * @name originalFrames
 * @description The frames of one stored error with `original` filled in where the release has a
 * map for the script. Frames without a map, or a map that cannot be read, are left as they are.
 *
 * @example
 * await originalFrames(deps, "shop", "1.4.0", frames, cache);
 */
export async function originalFrames(
  deps: SourceMapDeps,
  project: ProjectID,
  release: Nullable<string>,
  frames: StackFrame[],
  cache: Map<string, Promise<Nullable<SourceMap>>>,
): Promise<StackFrame[]> {
  if (!release) return frames;

  async function load(file: string): Promise<Nullable<SourceMap>> {
    const key = { projectId: project, release: release ?? "", file };
    const known = await deps.index.has(key);
    if (!known.ok || !known.value) return null;
    const object = await deps.bucket.get(objectKey(key));
    return object.ok && object.value ? readMap(await unpacked(object.value)) : null;
  }

  return Promise.all(
    frames.map(async (frame) => {
      if (frame.line === null || frame.column === null || !frame.inApp) return frame;
      const file = fileKey(frame.file);
      const loading = cache.get(`${release}/${file}`) ?? load(file);
      cache.set(`${release}/${file}`, loading);
      const map = await loading;
      const original = map ? originalPosition(map, frame.line, frame.column) : null;
      return original ? { ...frame, original } : frame;
    }),
  );
}

/**
 * @name sweepSourceMaps
 * @description Deletes the maps of deleted projects and, for projects with automatic deletion on,
 * those past retention, objects first. Returns how many it deleted.
 *
 * @example
 * await sweepSourceMaps(deps, new Date(), 500);
 */
export async function sweepSourceMaps(
  deps: SourceMapDeps,
  now: Date,
  batch: number,
): EngineReply<number> {
  const due = await deps.index.due(now, batch);
  if (!due.ok) return due;
  const removed = await deps.bucket.remove(due.value.map(objectKey));
  if (!removed.ok) return removed;
  return deps.index.remove(due.value);
}
