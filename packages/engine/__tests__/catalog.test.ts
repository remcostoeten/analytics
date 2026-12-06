import { beforeAll, describe, expect, test } from "bun:test";

import { drizzle } from "drizzle-orm/pglite";

import { catalogReads } from "../src/adapters/drizzle-discovery";
import { memoryCatalog } from "../src/adapters/memory-catalog";
import { runMigrations } from "../src/db/migrate";
import { migrationsDirectory, readMigrations } from "../src/db/migration-files";
import { createDraft } from "../src/draft";
import type { EventDraft } from "../src/draft";
import type { CatalogPage, CatalogScope } from "../src/ports";
import { batchContext, browserEvents } from "./batch";
import { browserHeaders } from "./requests";
import { createClient, createDatabase } from "./pglite-client";

type Seed = [name: string, ts: string, props: { [key: string]: string | number | boolean | null }];

const database = createDatabase();
const db = drizzle(database);

const scope: CatalogScope = {
  projectId: "site",
  from: new Date("2026-09-01T00:00:00.000Z"),
  to: new Date("2026-10-01T00:00:00.000Z"),
};

const seeds: Seed[] = [
  ["signup", "2026-09-20T10:00:00.000Z", { plan: "pro", seats: 5 }],
  ["signup", "2026-09-21T10:00:00.000Z", { plan: "pro", seats: "5" }],
  ["signup", "2026-09-22T10:00:00.000Z", { plan: "free", seats: 2 }],
  ["purchase", "2026-09-23T10:00:00.000Z", { amount: 12, paid: true }],
  ["pageview", "2026-09-24T10:00:00.000Z", {}],
  ["web_vital", "2026-09-24T11:00:00.000Z", { metric: "lcp", value: 1200 }],
];

function value(
  result: { ok: true; value: CatalogPage } | { ok: false; error: { message: string } },
) {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function draft([name, ts, props]: Seed, index: number): EventDraft {
  const [event] = browserEvents();
  if (!event) throw new Error("browser-batch fixture has no events");
  const headers = new Headers(browserHeaders.chrome);
  const base = createDraft(
    { ...batchContext(), trusted: false, request: { headers, adminSession: false } },
    event,
    index,
  );
  return {
    ...base,
    projectId: "site",
    ts,
    event: { ...base.event, id: `00000000-0000-4000-8000-00000000000${index}`, name, props },
    bot: { score: 0, reasons: [] },
    flags: { localhost: false, preview: false, internal: false },
  };
}

beforeAll(async () => {
  const report = await runMigrations(createClient(database), readMigrations(migrationsDirectory), {
    dryRun: false,
    baseline: null,
  });
  if (!report.ok) throw new Error(report.error.message);
  for (const [index, [name, ts, props]] of seeds.entries()) {
    await database.query(
      `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, fingerprint, meta)
       VALUES ('site', 'custom', $1, $2, '/', 'v1', 's1', $3, $4)`,
      [name, ts, `catalog${index}`, JSON.stringify({ ...props, browser: "Firefox" })],
    );
  }
});

const reads = {
  database: () => catalogReads(db),
  memory: () =>
    memoryCatalog(new Map(seeds.map((seed, index) => [String(index), draft(seed, index)]))),
};

for (const [adapter, store] of Object.entries(reads)) {
  describe(`${adapter} event catalog`, () => {
    test("counts custom events and their prop types, without built-ins", async () => {
      const page = value(await store().eventCatalog(scope, { builtin: false, samples: true }));
      expect(page.truncated).toBe(false);
      expect(page.events.map((event) => [event.name, event.count])).toEqual([
        ["signup", 3],
        ["purchase", 1],
      ]);
      const [signup] = page.events;
      expect(signup?.firstSeen.toISOString()).toBe("2026-09-20T10:00:00.000Z");
      expect(signup?.lastSeen.toISOString()).toBe("2026-09-22T10:00:00.000Z");
      expect(signup?.props).toEqual([
        {
          key: "plan",
          types: { string: 3, number: 0, boolean: 0, null: 0, object: 0, array: 0 },
          samples: ["pro", "free"],
        },
        {
          key: "seats",
          types: { string: 1, number: 2, boolean: 0, null: 0, object: 0, array: 0 },
          samples: ["5"],
        },
      ]);
    });

    test("leaves samples out unless asked", async () => {
      const page = value(await store().eventCatalog(scope, { builtin: false, samples: false }));
      expect(page.events.flatMap((event) => event.props.flatMap((prop) => prop.samples))).toEqual(
        [],
      );
    });

    test("includes built-ins on request", async () => {
      const page = value(await store().eventCatalog(scope, { builtin: true, samples: false }));
      expect(page.events.map((event) => event.name).sort()).toEqual([
        "pageview",
        "purchase",
        "signup",
        "web_vital",
      ]);
    });
  });
}

test("truncated is true when the scan cap is reached", async () => {
  const page = value(
    await catalogReads(db, 3).eventCatalog(scope, { builtin: true, samples: false }),
  );
  expect(page.truncated).toBe(true);
  expect(page.events.reduce((sum, event) => sum + event.count, 0)).toBe(3);
  const memory = memoryCatalog(
    new Map(seeds.map((seed, index) => [String(index), draft(seed, index)])),
    3,
  );
  expect(value(await memory.eventCatalog(scope, { builtin: true, samples: false })).truncated).toBe(
    true,
  );
});
