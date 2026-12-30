import { expect, test } from "bun:test";
import { err, ok } from "@spoar/shared/result";

import {
  formatClock,
  loadRecording,
  offsetOf,
  recordingLength,
  recordingSpan,
} from "../src/modules/analytics/replay";

function event(timestamp: number) {
  return { type: 3, timestamp, data: {} };
}

test("a recording is its chunks in time order", async () => {
  const chunks = [[event(1), event(4)], [event(3)], [event(9)], [event(7)], [event(8)]];
  const loaded = await loadRecording(async (seq) => ok(chunks[seq] ?? []), [0, 1, 2, 3, 4]);
  expect(loaded.ok && loaded.value.map((entry) => entry.timestamp)).toEqual([1, 3, 4, 7, 8, 9]);
});

test("a missing chunk fails the recording", async () => {
  const error = {
    code: "NOT_FOUND" as const,
    message: "gone",
    status: 404,
    details: null,
    requestId: null,
  };
  const loaded = await loadRecording(async (seq) => (seq === 1 ? err(error) : ok([])), [0, 1]);
  expect(loaded).toEqual({ ok: false, error });
});

test("a moment is kept inside the recording", () => {
  const span = { start: Date.parse("2026-12-12T10:00:00.000Z"), total: 60_000, first: 13 };
  expect(
    ["2026-12-12T09:00:00.000Z", "2026-12-12T10:00:05.000Z", "2026-12-12T11:00:00.000Z"].map((ts) =>
      offsetOf(ts, span),
    ),
  ).toEqual([13, 5000, 60_000]);
  expect(recordingSpan([event(5), { ...event(17), type: 2 }], 90)).toEqual({
    start: 5,
    total: 90,
    first: 13,
  });
  expect([0, 71_000, 3_600_000].map(formatClock)).toEqual(["0:00", "1:11", "60:00"]);
});

test("a single chunk has no length to measure", () => {
  const startedAt = "2026-12-12T10:00:00.000Z";
  expect(recordingLength({ startedAt, endedAt: startedAt, chunks: 1 })).toBe("< 0:10");
  expect(recordingLength({ startedAt, endedAt: "2026-12-12T10:01:11.000Z", chunks: 8 })).toBe(
    "1:11",
  );
});
