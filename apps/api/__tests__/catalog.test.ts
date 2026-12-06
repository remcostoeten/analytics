import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { EventCatalog } from "@spoar/contract";
import { createEngine, defaultEnrichers, defaultSignals, defaultStages } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";

const now = new Date("2026-09-27T16:40:00.000Z");
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const reader = { authorization: "Bearer at_test_reader" };
const other = { authorization: "Bearer at_test_other" };

const api = createApp({
  engine: (logger) =>
    createEngine(
      { ...pgliteAdapters(database, clock), geo: geo.lookup, hasher, clock, logger },
      {
        stages: defaultStages,
        signals: defaultSignals,
        enrichers: defaultEnrichers,
        dimensions: [],
      },
      { ipSecret: "x".repeat(48), rateLimit: { limit: 1000, windowSeconds: 60 } },
    ),
  logger: () => memoryLogger(),
  clock: () => clock.now(),
  dashboardOrigin: null,
  docsBase: "https://api.example.test/v2/openapi",
  geo: { city: geo.city, asn: geo.asn, loadMs: geo.loadMs },
  access: {
    ...stores,
    sessions: async () => null,
    hasher,
    clock: () => clock.now(),
    cronSecret: null,
  },
  reads: {
    store: stores.reads,
    details: stores.details,
    feed: stores.feed,
    speed: stores.speed,
    issues: stores.issues,
    live: { waitMs: 50, streamMs: 200 },
    limiter: pgliteAdapters(database, clock).limiter,
    hasher,
    ipSecret: "x".repeat(48),
    publicLimit: 1000,
    clock: () => clock.now(),
    memo: { aggregateMs: 60_000, liveMs: 15_000 },
  },
  query: {
    runner: stores.queries,
    log: stores.queryLog,
    saved: stores.savedQueries,
    limiter: pgliteAdapters(database, clock).limiter,
    perMinute: 30,
  },
  annotations: stores.annotations,
  authHandler: null,
});

function call(path: string, headers: { [name: string]: string } = {}) {
  return api.handle(new Request(`http://localhost${path}`, { headers }));
}

async function catalog(path: string, headers: { [name: string]: string } = {}) {
  const response = await call(path, headers);
  expect(response.status).toBe(200);
  const json: unknown = await response.json();
  if (!Value.Check(EventCatalog, json)) {
    const [first] = Value.Errors(EventCatalog, json);
    throw new Error(`${path} does not match its schema: ${first?.path} ${first?.message}`);
  }
  return { body: json, cache: response.headers.get("cache-control") };
}

beforeAll(async () => {
  const report = await runMigrations(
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
  if (!report.ok) throw new Error(report.error.message);
  await database.query(
    `INSERT INTO projects (id, name, domain, visibility, public_key, secret_key_hash)
     VALUES ('shop', 'shop', 'shop.test', 'public', 'pk_test_shop', 'x')`,
  );
  await database.query(
    `INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES
      ('tok_reader', 'reader', $1, 'read', '{shop}'),
      ('tok_other', 'other', $2, 'read', '{elsewhere}')`,
    [await hasher.sha256("at_test_reader"), await hasher.sha256("at_test_other")],
  );
  const rows: [string, string, string][] = [
    ["signup", "2026-09-20T10:00:00Z", '{"plan":"pro","seats":5}'],
    ["signup", "2026-09-21T10:00:00Z", '{"plan":"pro","seats":"5","browser":"Firefox"}'],
    ["purchase", "2026-09-22T10:00:00Z", '{"amount":12}'],
    ["pageview", "2026-09-23T10:00:00Z", "{}"],
    ["web_vital", "2026-09-23T11:00:00Z", '{"metric":"lcp","value":1200}'],
  ];
  for (const [index, [name, ts, meta]] of rows.entries()) {
    await database.query(
      `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, fingerprint, meta)
       VALUES ('shop', 'custom', $1, $2, '/', 'v1', 's1', $3, $4)`,
      [name, ts, `shop${index}`, meta],
    );
  }
});

describe("event catalog", () => {
  test("reports custom events with prop types and hides built-ins", async () => {
    const { body } = await catalog("/v2/projects/shop/events/catalog");
    expect(body.builtin).toBe(false);
    expect(body.truncated).toBe(false);
    expect(body.range).toEqual({
      from: "2026-08-28T16:00:00.000Z",
      to: "2026-09-27T16:00:00.000Z",
    });
    expect(body.data).toEqual([
      {
        name: "signup",
        count: 2,
        firstSeen: "2026-09-20T10:00:00.000Z",
        lastSeen: "2026-09-21T10:00:00.000Z",
        props: [
          {
            key: "plan",
            types: { string: 2, number: 0, boolean: 0, null: 0, object: 0, array: 0 },
          },
          {
            key: "seats",
            types: { string: 1, number: 1, boolean: 0, null: 0, object: 0, array: 0 },
          },
        ],
      },
      {
        name: "purchase",
        count: 1,
        firstSeen: "2026-09-22T10:00:00.000Z",
        lastSeen: "2026-09-22T10:00:00.000Z",
        props: [
          {
            key: "amount",
            types: { string: 0, number: 1, boolean: 0, null: 0, object: 0, array: 0 },
          },
        ],
      },
    ]);
  });

  test("builtin=true adds the SDK's own events", async () => {
    const { body } = await catalog("/v2/projects/shop/events/catalog?builtin=true");
    expect(body.builtin).toBe(true);
    expect(body.data.map((event) => event.name).sort()).toEqual([
      "pageview",
      "purchase",
      "signup",
      "web_vital",
    ]);
  });

  test("samples are left out on public access and kept for a read token", async () => {
    const open = await catalog("/v2/projects/shop/events/catalog");
    expect(open.cache).toBe("public, s-maxage=60");
    const token = await catalog("/v2/projects/shop/events/catalog", reader);
    expect(token.cache).toBe("private, no-store");
    expect(token.body.data[0]?.props.map((prop) => [prop.key, prop.samples])).toEqual([
      ["plan", ["pro"]],
      ["seats", ["5"]],
    ]);
    const again = await catalog("/v2/projects/shop/events/catalog");
    expect(again.body.data.flatMap((event) => event.props.map((prop) => prop.samples))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("a token that does not list the project gets no samples", async () => {
    const { body } = await catalog("/v2/projects/shop/events/catalog", other);
    expect(body.data.flatMap((event) => event.props.map((prop) => prop.samples))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("an unknown period is a validation error", async () => {
    expect((await call("/v2/projects/shop/events/catalog?period=2d")).status).toBe(400);
  });
});
