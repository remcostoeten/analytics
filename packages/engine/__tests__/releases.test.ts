import { describe, expect, test } from "bun:test";

import { memoryReleases } from "../src/adapters/memory-releases";
import type { MemoryRelease } from "../src/adapters/memory-releases";
import { releasePair } from "../src/releases/pair";

function release(name: string, day: string, project = "docs"): MemoryRelease {
  return {
    project,
    name,
    firstSeen: new Date(`${day}T10:00:00Z`),
    lastSeen: new Date(`${day}T18:00:00Z`),
    visitors: 1,
    sessions: 1,
    pageviews: 1,
    errors: 0,
    newIssues: 0,
    vitals: [],
  };
}

const scope = {
  projectIds: ["docs"],
  from: new Date("2026-09-01T00:00:00Z"),
  to: new Date("2026-10-01T00:00:00Z"),
};

const rows = [
  release("v1.0.0", "2026-09-10"),
  release("v1.2.0", "2026-09-20"),
  release("v1.1.0", "2026-09-15"),
  release("v9.0.0", "2026-09-25", "other"),
];

describe("releasePair", () => {
  test("defaults head to the newest and base to the release before it", () => {
    expect(releasePair(rows.slice(0, 3), null, null)).toEqual({
      ok: true,
      value: { base: "v1.1.0", head: "v1.2.0" },
    });
    expect(releasePair(rows.slice(0, 3), null, "v1.1.0")).toEqual({
      ok: true,
      value: { base: "v1.0.0", head: "v1.1.0" },
    });
    expect(releasePair(rows.slice(0, 3), "v1.2.0", "v1.0.0")).toEqual({
      ok: true,
      value: { base: "v1.2.0", head: "v1.0.0" },
    });
  });

  test("an unknown release or nothing before head is NOT_FOUND", () => {
    for (const [base, head] of [
      [null, "v7.0.0"],
      ["v7.0.0", null],
      [null, "v1.0.0"],
    ] as const) {
      const pair = releasePair(rows.slice(0, 3), base, head);
      expect(pair.ok ? null : pair.error.code).toBe("NOT_FOUND");
    }
    const empty = releasePair([], null, null);
    expect(empty.ok ? null : empty.error.code).toBe("NOT_FOUND");
  });
});

describe("memoryReleases", () => {
  test("lists the scope's releases newest first, paged", async () => {
    const store = memoryReleases(rows);
    const first = await store.list(scope, { limit: 2, offset: 0 });
    expect(first.ok && first.value.rows.map((row) => row.name)).toEqual(["v1.2.0", "v1.1.0"]);
    expect(first.ok && first.value.total).toBe(3);
  });

  test("compares a pair", async () => {
    const compared = await memoryReleases(rows).compare(scope, null, null);
    expect(compared.ok && [compared.value.base.name, compared.value.head.name]).toEqual([
      "v1.1.0",
      "v1.2.0",
    ]);
  });
});
