import type { ClientError, ProjectScope, ReplayEvent } from "@spoar/client";
import type { Replay, ReplaySummary } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

const parallel = 4;
const fullSnapshot = 2;

export const speeds = [1, 2, 4, 8] as const;

/**
 * @name replayQuery
 * @description Whether a session has a recording: the recording, or null when there is none, when
 * the install has no bucket and when the reader may not watch recordings.
 *
 * @example
 * useReadOf(replayQuery(scope, session));
 */
export function replayQuery(scope: ProjectScope, session: string) {
  const hidden = new Set<ClientError["code"]>([
    "NOT_FOUND",
    "UNAVAILABLE",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "VALIDATION_FAILED",
  ]);
  return {
    queryKey: scope.key("replay", session),
    queryFn: async (): Promise<Result<Nullable<Replay["data"]>, ClientError>> => {
      const found = await scope.replay(session);
      if (found.ok) return ok(found.value.data);
      return hidden.has(found.error.code) ? ok(null) : err(found.error);
    },
  };
}

/**
 * @name loadRecording
 * @description Every event of a recording in time order, read a few chunks at a time. A chunk that
 * cannot be read fails the whole recording, because later events build on earlier ones.
 *
 * @example
 * const events = await loadRecording((seq) => scope.replayEvents(session, seq), [0, 1, 2]);
 */
export async function loadRecording(
  read: (seq: number) => Promise<Result<ReplayEvent[], ClientError>>,
  seqs: number[],
): Promise<Result<ReplayEvent[], ClientError>> {
  const events: ReplayEvent[] = [];
  for (let start = 0; start < seqs.length; start += parallel) {
    const chunks = await Promise.all(seqs.slice(start, start + parallel).map(read));
    for (const chunk of chunks) {
      if (!chunk.ok) return chunk;
      events.push(...chunk.value);
    }
  }
  return ok(events.sort((left, right) => left.timestamp - right.timestamp));
}

/**
 * @name recordingSpan
 * @description When a recording starts, how long it lasts and the first offset that shows a page,
 * just after its first full snapshot. Before that a paused player has nothing to draw.
 *
 * @example
 * recordingSpan(events, 60_000); // { start: 1797098400000, total: 60000, first: 13 }
 */
export function recordingSpan(events: ReplayEvent[], total: number) {
  const start = events[0]?.timestamp ?? 0;
  const snapshot = events.find((event) => event.type === fullSnapshot)?.timestamp ?? start;
  return { start, total, first: Math.min(snapshot - start + 1, total) };
}

/**
 * @name formatClock
 * @description Milliseconds as minutes and seconds on a player.
 *
 * @example
 * formatClock(71_000); // "1:11"
 */
export function formatClock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * @name offsetOf
 * @description Where a moment falls in a recording, kept between its first picture and its end.
 *
 * @example
 * offsetOf("2026-12-12T10:00:05.000Z", { start: Date.parse("2026-12-12T10:00:00.000Z"), total: 60_000, first: 1 }); // 5000
 */
export function offsetOf(ts: string, { start, total, first }: ReturnType<typeof recordingSpan>) {
  return Math.min(Math.max(Date.parse(ts) - start, first), total);
}

/**
 * @name recordingLength
 * @description How long a recording lasts, from its first to its last chunk. A single chunk has no
 * span to measure, and the recorder sends one every ten seconds, so it reads as under ten seconds.
 *
 * @example
 * recordingLength({ startedAt: "2026-12-12T10:00:00.000Z", endedAt: "2026-12-12T10:01:11.000Z", chunks: 8 }); // "1:11"
 */
export function recordingLength({
  startedAt,
  endedAt,
  chunks,
}: Pick<ReplaySummary, "startedAt" | "endedAt" | "chunks">) {
  if (chunks === 1) return "< 0:10";
  return formatClock(Date.parse(endedAt) - Date.parse(startedAt));
}
