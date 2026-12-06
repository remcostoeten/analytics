import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { AnomalyList, AnomalyResponse, JobResult } from "@spoar/contract";
import { createEngine } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";

const now = new Date("2026-12-06T02:17:00.000Z");
const checkedDay = "2026-12-05";
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const adapters = pgliteAdapters(database, clock);
const cron = { authorization: "Bearer cron-secret-for-tests" };
const admin = { authorization: "Bearer at_test_admin" };
const reader = { authorization: "Bearer at_test_reader" };

const api = createApp({
  engine: (logger) =>
    createEngine(
      { ...adapters, geo: geo.lookup, hasher, clock, logger },
      { stages: [], signals: [], enrichers: [], dimensions: [] },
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
    issues: stores.issues,
    live: { waitMs: 50, streamMs: 200 },
    limiter: adapters.limiter,
    hasher,
    ipSecret: "x".repeat(48),
    publicLimit: 1000,
    clock: () => clock.now(),
  },
  query: {
    runner: stores.queries,
    log: stores.queryLog,
    saved: stores.savedQueries,
    limiter: adapters.limiter,
    perMinute: 30,
  },
  annotations: stores.annotations,
  anomalies: { store: stores.anomalies, source: stores.anomalySource },
  authHandler: null,
  ops: stores.ops,
  widget: {
    store: stores.widget,
    logs: stores.logs,
    keys: adapters.projects,
    limiter: adapters.limiter,
    reportsPerMinute: 60,
  },
});

function send(method: string, path: string, headers: { [name: string]: string } = {}) {
  return api.handle(new Request(`http://localhost/v2${path}`, { method, headers }));
}

async function parsed<Schema extends TSchema>(
  schema: Schema,
  response: Response,
): Promise<Static<Schema>> {
  const json: unknown = await response.json();
  if (!Value.Check(schema, json)) {
    const [first] = Value.Errors(schema, json);
    throw new Error(`the answer does not match: ${first?.path} ${first?.message}`);
  }
  return json;
}

async function list(project: string, query: string, headers: { [name: string]: string } = reader) {
  const response = await send("GET", `/projects/${project}/anomalies?${query}`, headers);
  expect(response.status).toBe(200);
  return (await parsed(AnomalyList, response)).data;
}

async function seed(project: string, day: string, visitors: number) {
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, bot_score, bot_reasons, referrer_domain, fingerprint)
     SELECT $1, 'pageview', 'pageview', $2::timestamptz + make_interval(secs => n), '/', $1 || '-' || $3 || '-' || n,
       $1 || '-' || $3 || '-' || n, 0, '{}', CASE WHEN $3 = $4 AND n > 20 THEN 'news.ycombinator.com' ELSE 'google.com' END,
       $1 || '-' || $3 || '-' || n
     FROM generate_series(1, $5::int) AS n`,
    [project, `${day}T10:00:00Z`, day, checkedDay, visitors],
  );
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
    `INSERT INTO projects (id, name, domain, public_key, secret_key_hash, allowed_origins, visibility) VALUES
      ('spiky', 'spiky', 'spiky.test', 'pk_test_spiky', 'x', '{https://spiky.test}', 'public'),
      ('flat', 'flat', 'flat.test', 'pk_test_flat', 'y', '{https://flat.test}', 'private')`,
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_admin', 'admin', $1, 'admin', NULL), ('tok_reader', 'reader', $2, 'read', NULL)",
    [await hasher.sha256("at_test_admin"), await hasher.sha256("at_test_reader")],
  );
  for (let offset = 29; offset >= 1; offset -= 1) {
    const day = new Date(Date.parse(`${checkedDay}T00:00:00Z`) - (offset - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await seed("spiky", day, day === checkedDay ? 240 : 20);
    await seed("flat", day, 20);
  }
});

describe("the rollup job", () => {
  test("saves anomalies for a spike and none for flat traffic", async () => {
    const response = await send("POST", "/admin/jobs/rollup", cron);
    expect(response.status).toBe(200);
    const { data } = await parsed(JobResult, response);
    expect(data).toMatchObject({ job: "rollup", status: "ok", anomalies: 2 });
    const found = await list("spiky", "period=7d");
    expect(found.map((anomaly) => [anomaly.day, anomaly.metric, anomaly.direction])).toEqual([
      [checkedDay, "pageviews", "up"],
      [checkedDay, "visitors", "up"],
    ]);
    expect(found[1]?.id).toStartWith("anm_");
    expect(found[1]?.explanation).toMatchObject({
      dimension: "referrer_domain",
      broad: false,
      contributors: [expect.objectContaining({ value: "news.ycombinator.com" })],
    });
    expect(await list("flat", "period=7d")).toEqual([]);
  });

  test("writes the anomaly count on each project's jobs line", async () => {
    const lines = await database.query<{ project: string; anomalies: number }>(
      "SELECT project, (data->>'anomalies')::int AS anomalies FROM logs WHERE kind = 'jobs' ORDER BY project",
    );
    expect(lines.rows).toEqual([
      { project: "flat", anomalies: 0 },
      { project: "spiky", anomalies: 2 },
    ]);
  });

  test("a rerun for the day updates in place and keeps a dismissed anomaly dismissed", async () => {
    const [first] = await list("spiky", "period=7d");
    if (!first) throw new Error("no anomaly listed");
    const dismissed = await send("POST", `/projects/spiky/anomalies/${first.id}/dismiss`, admin);
    expect(dismissed.status).toBe(200);
    expect((await parsed(AnomalyResponse, dismissed)).data.status).toBe("dismissed");
    const rerun = await send("POST", `/admin/jobs/anomalies?day=${checkedDay}`, cron);
    expect(rerun.status).toBe(200);
    expect((await parsed(JobResult, rerun)).data).toMatchObject({ job: "anomalies", anomalies: 2 });
    const all = await list("spiky", "period=7d&status=all");
    expect(all).toHaveLength(2);
    expect(all.find((anomaly) => anomaly.id === first.id)?.status).toBe("dismissed");
    expect((await list("spiky", "period=7d")).map((anomaly) => anomaly.id)).not.toContain(first.id);
    expect((await list("spiky", "status=dismissed")).map((anomaly) => anomaly.id)).toEqual([
      first.id,
    ]);
    const restored = await send("POST", `/projects/spiky/anomalies/${first.id}/restore`, admin);
    expect((await parsed(AnomalyResponse, restored)).data).toMatchObject({
      status: "open",
      dismissedAt: null,
    });
  });

  test("the anomalies job refuses a day that is not past", async () => {
    expect((await send("POST", "/admin/jobs/anomalies?day=2026-12-06", cron)).status).toBe(400);
    expect((await send("POST", "/admin/jobs/anomalies?day=2026-02-31", cron)).status).toBe(400);
    expect((await send("POST", "/admin/jobs/anomalies", reader)).status).toBe(401);
  });
});

describe("the anomaly routes", () => {
  test("filter by period", async () => {
    expect(await list("spiky", "from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z")).toEqual([]);
    expect(await list("spiky", "from=2026-12-06T00:00:00Z&to=2026-12-06T02:00:00Z")).toEqual([]);
    expect(await list("spiky", "period=7d")).toHaveLength(2);
  });

  test("read the page size from the query string", async () => {
    expect(await list("spiky", "period=7d&limit=1")).toHaveLength(1);
    expect((await send("GET", "/projects/spiky/anomalies?limit=0", reader)).status).toBe(400);
  });

  test("dismiss and restore need an admin", async () => {
    const [first] = await list("spiky", "period=7d");
    if (!first) throw new Error("no anomaly listed");
    expect(
      (await send("POST", `/projects/spiky/anomalies/${first.id}/dismiss`, reader)).status,
    ).toBe(403);
    expect((await send("POST", `/projects/spiky/anomalies/${first.id}/restore`)).status).toBe(401);
    const missing = await send("POST", "/projects/spiky/anomalies/anm_nope/dismiss", admin);
    expect(missing.status).toBe(404);
  });

  test("follow the aggregate read rules for anonymous readers", async () => {
    expect(await list("spiky", "period=7d", {})).toHaveLength(2);
    const hidden = await send("GET", "/projects/flat/anomalies");
    expect(hidden.status).not.toBe(200);
  });

  test("deleting a project removes its anomalies", async () => {
    const removed = await stores.projects.remove("spiky");
    expect(removed).toEqual({ ok: true, value: true });
    const left = await database.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM traffic_anomalies WHERE project_id = 'spiky'",
    );
    expect(left.rows).toEqual([{ count: 0 }]);
  });
});
