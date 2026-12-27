import type { Replay, ReplayList } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { SessionID, VisitorID } from "@spoar/shared/semantic";

import { basePath } from "../scope";
import type { ClientResult, Page, ScopeState, Send } from "../types";

export type ReplaysOptions = Page & {
  visitor?: VisitorID;
  sessions?: SessionID[];
  page?: string;
  country?: string;
  errors?: boolean;
  minSeconds?: number;
};

export type ReplayEvent = { type: number; timestamp: number; data: object };

export type ReplayReads = {
  replays: (options?: ReplaysOptions) => ClientResult<ReplayList>;
  replay: (session: SessionID) => ClientResult<Replay>;
  replayEvents: (session: SessionID, seq: number) => ClientResult<ReplayEvent[]>;
  deleteReplay: (session: SessionID) => ClientResult<null>;
};

// Far above a real chunk, so a crafted upload cannot fill the reader's memory.
const maxUnpackedBytes = 64 * 1024 * 1024;

async function unpack(gzip: ArrayBuffer): Promise<Result<ReplayEvent[], string>> {
  try {
    const reader = new Blob([gzip])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let json = "";
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      size += read.value.byteLength;
      if (size > maxUnpackedBytes) {
        await reader.cancel();
        return err("The chunk is too large to unpack");
      }
      json += decoder.decode(read.value, { stream: true });
    }
    const events: unknown = JSON.parse(json + decoder.decode());
    return Array.isArray(events) ? ok(events) : err("The chunk is not a list of events");
  } catch {
    return err("The chunk could not be read");
  }
}

/**
 * @name replayReads
 * @description The recordings of a project: a list, newest first, and one recording with its
 * chunks, the rrweb events of one chunk, and deleting a recording, for admins. They ignore the scope's range and filters, and are never public.
 *
 * @example
 * await replayReads(send, { project: "skriuw", filter: {} }).replay("s1");
 */
export function replayReads(send: Send, state: ScopeState): ReplayReads {
  const base = `${basePath(state)}/replays`;
  return {
    replays: (options = {}) =>
      send.json<ReplayList>({
        method: "GET",
        path: base,
        query: {
          visitor: options.visitor,
          session: options.sessions?.join(","),
          page: options.page,
          country: options.country,
          errors: options.errors,
          minSeconds: options.minSeconds,
          limit: options.limit,
          cursor: options.cursor,
        },
      }),
    replay: (session) =>
      send.json<Replay>({ method: "GET", path: `${base}/${encodeURIComponent(session)}` }),
    replayEvents: async (session, seq) => {
      const chunk = await send.bytes({
        method: "GET",
        path: `${base}/${encodeURIComponent(session)}/chunks/${seq}`,
      });
      if (!chunk.ok) return chunk;
      const events = await unpack(chunk.value);
      if (events.ok) return events;
      return err({
        code: "BAD_RESPONSE",
        message: events.error,
        status: 200,
        details: null,
        requestId: null,
      });
    },
    deleteReplay: async (session) => {
      const removed = await send.bytes({
        method: "DELETE",
        path: `${base}/${encodeURIComponent(session)}`,
      });
      return removed.ok ? ok(null) : removed;
    },
  };
}
