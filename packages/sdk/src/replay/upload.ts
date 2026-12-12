import { ingestUrl } from "../transports/beacon";

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export type ReplayTarget = { endpoint: string; key: string; session: string; visitor: string };

export type Sent = "stored" | "retry" | "refused";

const ingestPath = /\/v2\/events\/?$/;
// Browsers refuse a keepalive body over 64 KB, counted over every request in flight.
const keepaliveBytes = 60 * 1024;

/**
 * @name replayUrl
 * @description Where a chunk goes: the API's replay route next to a direct `/v2/events` endpoint, or
 * the same-origin proxy with the chunk in its query.
 *
 * @example
 * replayUrl({ endpoint: "/_ra", key: "", session: "s1", visitor: "v1" }, 0);
 * // "/_ra?replay=s1&seq=0&visitor=v1"
 */
export function replayUrl({ endpoint, key, session, visitor }: ReplayTarget, seq: number) {
  if (ingestPath.test(endpoint)) {
    const url = endpoint.replace(ingestPath, `/v2/replay/${session}/${seq}?visitor=${visitor}`);
    return ingestUrl(url, key);
  }
  const mark = endpoint.includes("?") ? "&" : "?";
  return ingestUrl(`${endpoint}${mark}replay=${session}&seq=${seq}&visitor=${visitor}`, key);
}

/**
 * @name sendChunk
 * @description Posts one chunk as gzip. While the page closes it goes out as plain JSON with
 * `keepalive`, because compressing would finish too late; a chunk too large for that is compressed
 * and arrives only if the page stays open long enough, as when the visitor just switches tabs. `refused` means the API does not want this recording, so it should stop.
 *
 * @example
 * await sendChunk(fetch, replayUrl(target, 0), JSON.stringify(events), false);
 */
export async function sendChunk(
  send: Fetcher,
  url: string,
  json: string,
  closing: boolean,
): Promise<Sent> {
  const plain = new Blob([json]);
  const small = closing && plain.size < keepaliveBytes;
  try {
    const body = small
      ? plain
      : await new Response(plain.stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
    const response = await send(url, {
      method: "POST",
      body,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      keepalive: small,
    });
    if (response.ok) return "stored";
    return response.status >= 500 && response.status !== 503 ? "retry" : "refused";
  } catch {
    return "retry";
  }
}
