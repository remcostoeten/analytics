import { ok } from "@spoar/shared/result";

import type { ReplayBucket } from "../ports/replay";
import { attempt } from "./drizzle-rows";

export type R2Like = {
  put: (
    key: string,
    body: Uint8Array,
    options: { httpMetadata: { contentType: string } },
  ) => Promise<unknown>;
  get: (key: string) => Promise<{ arrayBuffer: () => Promise<ArrayBuffer> } | null>;
  delete: (keys: string[]) => Promise<void>;
};

/**
 * @name r2Bucket
 * @description The `ReplayBucket` on a Cloudflare R2 binding. The bucket stays private; only the
 * binding reads it.
 *
 * @example
 * const bucket = r2Bucket(env.REPLAY_BUCKET);
 */
export function r2Bucket(binding: R2Like): ReplayBucket {
  return {
    put: (key, body) =>
      attempt("Could not store the replay object", async () => {
        await binding.put(key, body, { httpMetadata: { contentType: "application/gzip" } });
        return null;
      }),
    get: (key) =>
      attempt("Could not read the replay object", async () => {
        const object = await binding.get(key);
        return object ? new Uint8Array(await object.arrayBuffer()) : null;
      }),
    remove: async (keys) => {
      if (keys.length === 0) return ok(null);
      return attempt("Could not delete the replay objects", async () => {
        await binding.delete(keys);
        return null;
      });
    },
  };
}

/**
 * @name memoryBucket
 * @description A `ReplayBucket` in a map, for tests and local runs.
 *
 * @example
 * const objects = new Map<string, Uint8Array<ArrayBuffer>>();
 * const bucket = memoryBucket(objects);
 */
export function memoryBucket(objects: Map<string, Uint8Array<ArrayBuffer>>): ReplayBucket {
  return {
    put: async (key, body) => {
      objects.set(key, body);
      return ok(null);
    },
    get: async (key) => ok(objects.get(key) ?? null),
    remove: async (keys) => {
      for (const key of keys) objects.delete(key);
      return ok(null);
    },
  };
}
