import { ok } from "@spoar/shared/result";

import type { ReplayBucket } from "../ports/replay";
import { attempt } from "./drizzle-rows";
import { signS3 } from "./s3-sign";
import type { S3Credentials, Signable } from "./s3-sign";

export type S3Options = S3Credentials & {
  endpoint: string;
  bucket: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => Date;
};

const empty = new Uint8Array(new ArrayBuffer(0));

function withoutTrailingSlashes(url: string) {
  let end = url.length;
  while (url[end - 1] === "/") end -= 1;
  return url.slice(0, end);
}

/**
 * @name s3Bucket
 * @description The `ReplayBucket` on any S3-compatible service, such as AWS S3, MinIO, Backblaze
 * or R2 outside Workers, with path-style addresses. Keep the bucket private.
 *
 * @example
 * const bucket = s3Bucket({ endpoint: "https://s3.eu-west-1.amazonaws.com", bucket: "replays", region: "eu-west-1", accessKeyId, secretAccessKey });
 */
export function s3Bucket(options: S3Options): ReplayBucket {
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const root = `${withoutTrailingSlashes(options.endpoint)}/${options.bucket}`;

  async function call(method: Signable["method"], key: string, body = empty) {
    const url = new URL(`${root}/${key.split("/").map(encodeURIComponent).join("/")}`);
    const headers: { [name: string]: string } =
      method === "PUT" ? { "content-type": "application/gzip" } : {};
    const signed = await signS3({ method, url, headers, body, date: now() }, options);
    const response = await send(url.href, {
      method,
      headers: signed,
      ...(method === "PUT" ? { body } : {}),
    });
    if (response.ok || (response.status === 404 && method !== "PUT")) return response;
    throw new Error(`${method} ${url.pathname} answered ${response.status}`);
  }

  return {
    put: (key, body) =>
      attempt("Could not store the replay object", async () => {
        await call("PUT", key, body);
        return null;
      }),
    get: (key) =>
      attempt("Could not read the replay object", async () => {
        const response = await call("GET", key);
        return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
      }),
    remove: async (keys) => {
      if (keys.length === 0) return ok(null);
      return attempt("Could not delete the replay objects", async () => {
        for (const key of keys) await call("DELETE", key);
        return null;
      });
    },
  };
}
