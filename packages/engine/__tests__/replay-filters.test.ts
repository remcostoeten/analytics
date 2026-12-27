import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";

import { pgliteAccess } from "../src/adapters/pglite";
import { runMigrations } from "../src/db/migrate";
import { migrationsDirectory, readMigrations } from "../src/db/migration-files";
import type { ReplayFilters } from "../src/ports/replay";

const database = new PGlite();
const replays = pgliteAccess(database).replays;

async function found(filters: Partial<ReplayFilters>) {
  const page = await replays.list("shop", { visitor: null, limit: 10, offset: 0, ...filters });
  return page.ok ? page.value.rows.map((row) => row.session).sort() : [];
}

beforeAll(async () => {
  await runMigrations(
    {
      execute: async (statement) => {
        await database.exec(statement);
      },
      applied: async () => [],
      record: async () => {},
    },
    readMigrations(migrationsDirectory),
    { dryRun: false, baseline: null },
  );
  const start = new Date("2026-12-27T10:00:00Z");
  for (const [session, seconds] of [
    ["long", 90],
    ["short", 5],
  ] as const) {
    for (const [seq, offset] of [
      [0, 0],
      [1, seconds],
    ] as const) {
      const at = new Date(start.getTime() + offset * 1000);
      await replays.add({ projectId: "shop", session, seq, visitor: "v1", bytes: 1 }, at, 1000);
    }
  }
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, meta, country, visitor_id, session_id)
     VALUES ('shop', 'error', 'error', now(), '/checkout', '{}', 'NL', 'v1', 'short'),
       ('shop', 'pageview', 'pageview', now(), '/pricing', '{}', 'DE', 'v1', 'long')`,
  );
});

describe("replay filters", () => {
  test("narrow by session, what the session saw, errors and length", async () => {
    expect(await found({})).toEqual(["long", "short"]);
    expect(await found({ sessions: ["short", "none"] })).toEqual(["short"]);
    expect(await found({ page: "/pricing" })).toEqual(["long"]);
    expect(await found({ country: "NL" })).toEqual(["short"]);
    expect(await found({ errors: true })).toEqual(["short"]);
    expect(await found({ minSeconds: 60 })).toEqual(["long"]);
  });
});
