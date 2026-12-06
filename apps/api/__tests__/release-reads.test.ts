import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { ApiError, ReleaseComparison, ReleaseList } from "@spoar/contract";
import {
  createEngine,
  defaultEnrichers,
  defaultSignals,
  defaultStages,
  experienceScore,
  metricScore,
} from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";

type Json = { [key: string]: unknown };

const now = new Date("2026-09-27T16:40:00.000Z");
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const reader = { authorization: "Bearer at_test_reader" };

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
    cronSecret: "cron-secret-for-tests",
  },
  reads: {
    store: stores.reads,
    details: stores.details,
    feed: stores.feed,
    speed: stores.speed,
    releases: stores.releases,
    issues: stores.issues,
    live: { waitMs: 50, streamMs: 200 },
    limiter: pgliteAdapters(database, clock).limiter,
    hasher,
    ipSecret: "x".repeat(48),
    publicLimit: 1000,
    clock: () => clock.now(),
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

async function body(path: string, schema: TSchema, headers: { [name: string]: string } = {}) {
  const response = await call(path, headers);
  expect(response.status).toBe(200);
  const json: unknown = await response.json();
  if (!Value.Check(schema, json)) {
    const [first] = Value.Errors(schema, json);
    throw new Error(`${path} does not match its schema: ${first?.path} ${first?.message}`);
  }
  return json as Json;
}

let sequence = 0;

async function event(
  project: string,
  values: {
    release: string | null;
    day: string;
    visitor: string;
    name?: string;
    bot?: number;
    preview?: boolean;
  },
) {
  sequence += 1;
  const name = values.name ?? "pageview";
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, fingerprint, bot_score, is_preview, meta)
     VALUES ($1, $2, $3, $4::timestamptz, '/', $5, $6, $7, $8, $9, $10::jsonb)`,
    [
      project,
      name === "pageview" ? "pageview" : "event",
      name,
      `${values.day}T10:00:00Z`,
      values.visitor,
      `${values.visitor}-session`,
      `release-${sequence}`,
      values.bot ?? 0,
      values.preview ?? false,
      JSON.stringify(values.release === null ? {} : { release: values.release }),
    ],
  );
}

async function vitals(
  project: string,
  release: string,
  metric: string,
  value: number,
  count: number,
) {
  await database.query(
    `INSERT INTO web_vitals (id, project_id, ts, metric, value, rating, route, path, device, release)
     SELECT $1 || g, $2, '2026-09-25T10:00:00Z'::timestamptz, $3, $4, 'good', '/', '/', 'mobile', $5
     FROM generate_series(1, $6) g`,
    [`${project}-${release}-${metric}-`, project, metric, value, release, count],
  );
}

function score(values: { lcp: number; cls: number; fcp: number }) {
  return experienceScore({
    lcp: metricScore("lcp", values.lcp),
    cls: metricScore("cls", values.cls),
    fcp: metricScore("fcp", values.fcp),
  });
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
    `INSERT INTO projects (id, name, domain, visibility, public_key, secret_key_hash) VALUES
      ('alpha', 'alpha', 'alpha.test', 'public', 'pk_test_alpha', 'x'),
      ('closed', 'closed', 'closed.test', 'private', 'pk_test_closed', 'z')`,
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_reader', 'reader', $1, 'read', NULL)",
    [await hasher.sha256("at_test_reader")],
  );
  for (const visitor of ["ada", "bob"]) {
    await event("alpha", { release: "v1.0.0", day: "2026-09-21", visitor });
    await event("alpha", { release: "v1.0.0", day: "2026-09-22", visitor });
  }
  await event("alpha", { release: "v1.0.0", day: "2026-09-22", visitor: "ada", name: "error" });
  for (const visitor of ["cyd", "dee", "eve"]) {
    await event("alpha", { release: "v2.0.0", day: "2026-09-24", visitor });
    await event("alpha", { release: "v2.0.0", day: "2026-09-25", visitor });
    await event("alpha", { release: "v2.0.0", day: "2026-09-25", visitor, name: "error" });
  }
  await event("alpha", { release: "v2.0.0", day: "2026-09-25", visitor: "bot", bot: 90 });
  await event("alpha", { release: "v2.0.0", day: "2026-09-25", visitor: "pre", preview: true });
  await event("alpha", { release: "v3.0.0", day: "2026-09-26", visitor: "pre", preview: true });
  await event("alpha", { release: null, day: "2026-09-23", visitor: "ada" });
  await event("alpha", { release: null, day: "2026-09-23", visitor: "ada", name: "error" });
  await event("closed", { release: "v9.0.0", day: "2026-09-25", visitor: "zed" });
  await database.query(
    `INSERT INTO issues (project_id, fingerprint, title, first_seen, last_seen, first_release, last_release) VALUES
      ('alpha', 'f-new', 'TypeError', '2026-09-25T10:00:00Z', '2026-09-25T10:00:00Z', 'v2.0.0', 'v2.0.0'),
      ('alpha', 'f-old', 'RangeError', '2026-09-21T10:00:00Z', '2026-09-25T10:00:00Z', 'v0.9.0', 'v2.0.0')`,
  );
  await vitals("alpha", "v1.0.0", "lcp", 2000, 20);
  await vitals("alpha", "v1.0.0", "inp", 150, 20);
  await vitals("alpha", "v1.0.0", "cls", 0.05, 20);
  await vitals("alpha", "v1.0.0", "fcp", 1500, 20);
  await vitals("alpha", "v2.0.0", "lcp", 3000, 20);
  await vitals("alpha", "v2.0.0", "inp", 150, 10);
  await vitals("alpha", "v2.0.0", "cls", 0.05, 20);
  await vitals("alpha", "v2.0.0", "fcp", 1500, 20);
});

describe("GET /v2/projects/:project/releases", () => {
  test("lists releases newest first with their counts", async () => {
    const list = await body("/v2/projects/alpha/releases", ReleaseList);
    expect(list.nextCursor).toBeNull();
    expect(list.data).toMatchObject([
      {
        name: "v2.0.0",
        firstSeen: "2026-09-24T10:00:00.000Z",
        lastSeen: "2026-09-25T10:00:00.000Z",
        visitors: 3,
        sessions: 3,
        pageviews: 6,
        errors: 3,
        errorRate: 500,
        newIssues: 1,
        score: score({ lcp: 3000, cls: 0.05, fcp: 1500 }),
        vitals: {
          lcp: { value: 3000, samples: 20 },
          inp: { value: null, samples: 10 },
          ttfb: { value: null, samples: 0 },
        },
      },
      {
        name: "v1.0.0",
        visitors: 2,
        sessions: 2,
        pageviews: 4,
        errors: 1,
        errorRate: 250,
        newIssues: 0,
        vitals: { lcp: { value: 2000, samples: 20 }, inp: { value: 150, samples: 20 } },
      },
    ]);
  });

  test("leaves out events without a release, bots and previews", async () => {
    const list = await body("/v2/projects/alpha/releases", ReleaseList);
    expect((list.data as Json[]).map((row) => row.name)).toEqual(["v2.0.0", "v1.0.0"]);
  });

  test("pages with limit and cursor", async () => {
    const first = await body("/v2/projects/alpha/releases?limit=1", ReleaseList);
    expect((first.data as Json[]).map((row) => row.name)).toEqual(["v2.0.0"]);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await body(
      `/v2/projects/alpha/releases?limit=1&cursor=${String(first.nextCursor)}`,
      ReleaseList,
    );
    expect((second.data as Json[]).map((row) => row.name)).toEqual(["v1.0.0"]);
    expect(second.nextCursor).toBeNull();
  });

  test("covers the range it is given", async () => {
    const list = await body(
      "/v2/projects/alpha/releases?from=2026-09-24T00:00:00.000Z&to=2026-09-28T00:00:00.000Z",
      ReleaseList,
    );
    expect((list.data as Json[]).map((row) => row.name)).toEqual(["v2.0.0"]);
  });
});

describe("GET /v2/projects/:project/releases/compare", () => {
  test("compares the newest release with the one before it", async () => {
    const compared = await body("/v2/projects/alpha/releases/compare", ReleaseComparison);
    const data = compared.data as Json;
    expect(data.base).toMatchObject({ name: "v1.0.0" });
    expect(data.head).toMatchObject({ name: "v2.0.0" });
    const before = score({ lcp: 2000, cls: 0.05, fcp: 1500 }) ?? 0;
    const after = score({ lcp: 3000, cls: 0.05, fcp: 1500 }) ?? 0;
    expect(data.metrics).toEqual({
      visitors: { base: 2, head: 3, delta: 1, deltaPercent: 50 },
      sessions: { base: 2, head: 3, delta: 1, deltaPercent: 50 },
      pageviews: { base: 4, head: 6, delta: 2, deltaPercent: 50 },
      errors: { base: 1, head: 3, delta: 2, deltaPercent: 200 },
      errorRate: { base: 250, head: 500, delta: 250, deltaPercent: 100 },
      newIssues: { base: 0, head: 1, delta: 1, deltaPercent: null },
      score: {
        base: before,
        head: after,
        delta: after - before,
        deltaPercent: Math.round(((after - before) / before) * 1000) / 10,
      },
    });
    expect(data.vitals).toMatchObject({
      lcp: {
        base: 2000,
        head: 3000,
        delta: 1000,
        deltaPercent: 50,
        samples: { base: 20, head: 20 },
      },
      inp: {
        base: null,
        head: null,
        delta: null,
        deltaPercent: null,
        samples: { base: 20, head: 10 },
      },
      cls: { base: 0.05, head: 0.05, delta: 0, deltaPercent: 0 },
    });
  });

  test("takes base and head by name", async () => {
    const compared = await body(
      "/v2/projects/alpha/releases/compare?base=v2.0.0&head=v1.0.0",
      ReleaseComparison,
    );
    const data = compared.data as Json;
    expect(data.base).toMatchObject({ name: "v2.0.0" });
    expect((data.metrics as Json).visitors).toEqual({
      base: 3,
      head: 2,
      delta: -1,
      deltaPercent: -33.3,
    });
  });

  test("answers 404 for an unknown release or nothing before head", async () => {
    for (const query of ["head=v7.0.0", "base=v7.0.0", "head=v1.0.0", "head=v3.0.0"]) {
      const response = await call(`/v2/projects/alpha/releases/compare?${query}`);
      expect(response.status).toBe(404);
      const json: unknown = await response.json();
      expect(Value.Check(ApiError, json)).toBe(true);
      expect(json).toMatchObject({ error: { code: "NOT_FOUND" } });
    }
  });
});

describe("release access", () => {
  test("a private project needs a read token", async () => {
    expect((await call("/v2/projects/closed/releases")).status).toBe(404);
    expect((await call("/v2/projects/closed/releases/compare")).status).toBe(404);
    const list = await body("/v2/projects/closed/releases", ReleaseList, reader);
    expect((list.data as Json[]).map((row) => row.name)).toEqual(["v9.0.0"]);
  });

  test("a public project answers anonymous reads with a public cache", async () => {
    const response = await call("/v2/projects/alpha/releases");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=60");
  });
});
