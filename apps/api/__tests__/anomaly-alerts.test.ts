import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { AlertDeliveryList, AnomalyList, JobResult, TargetChangesResponse } from "@spoar/contract";
import type { AlertDelivery } from "@spoar/contract";
import { createEngine } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { alerts, apiLinks, webhook } from "@spoar/engine/alerts";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";

type Json = { [key: string]: unknown };
type Headers = { [name: string]: string };

const now = new Date("2026-12-06T02:17:00.000Z");
const checkedDay = "2026-12-05";
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const adapters = pgliteAdapters(database, clock);
const admin = { authorization: "Bearer at_test_admin" };
const cron = { authorization: "Bearer cron-secret-for-tests" };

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
  alerts: {
    plugin: alerts({ channels: [webhook({ fetch: async () => new Response("{}") })] }),
    store: stores.alerts,
    links: apiLinks("https://api.example.test"),
  },
});

function send(method: string, path: string, headers: Headers, json?: Json) {
  return api.handle(
    new Request(`http://localhost/v2${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: json ? JSON.stringify(json) : undefined,
    }),
  );
}

async function parsed<Schema extends TSchema>(
  response: Response,
  status: number,
  schema: Schema,
): Promise<Static<Schema>> {
  expect(response.status).toBe(status);
  const json: unknown = await response.json();
  if (!Value.Check(schema, json)) {
    const [first] = Value.Errors(schema, json);
    throw new Error(`The answer does not match its schema: ${first?.path} ${first?.message}`);
  }
  return json;
}

async function deliveries(): Promise<AlertDelivery[]> {
  const list = await parsed(
    await send("GET", "/projects/spiky/alerts/deliveries", admin),
    200,
    AlertDeliveryList,
  );
  return list.data;
}

async function seed(day: string, visitors: number) {
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, bot_score, bot_reasons, referrer_domain, fingerprint)
     SELECT 'spiky', 'pageview', 'pageview', $1::timestamptz + make_interval(secs => n), '/', 'spiky-' || $2 || '-' || n,
       'spiky-' || $2 || '-' || n, 0, '{}', CASE WHEN $2 = $3 AND n > 20 THEN 'news.ycombinator.com' ELSE 'google.com' END,
       'spiky-' || $2 || '-' || n
     FROM generate_series(1, $4::int) AS n`,
    [`${day}T10:00:00Z`, day, checkedDay, visitors],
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
    `INSERT INTO projects (id, name, domain, visibility, public_key, secret_key_hash) VALUES
      ('spiky', 'spiky', 'spiky.test', 'public', 'pk_test_spiky', 'x')`,
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_admin', 'admin', $1, 'admin', NULL)",
    [await hasher.sha256("at_test_admin")],
  );
  for (let offset = 29; offset >= 1; offset -= 1) {
    const day = new Date(Date.parse(`${checkedDay}T00:00:00Z`) - (offset - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await seed(day, day === checkedDay ? 240 : 20);
  }
});

describe("traffic.anomaly", () => {
  test("the rollup queues each new anomaly once, only to subscribed targets", async () => {
    const synced = await parsed(
      await send("PUT", "/projects/spiky/alerts/targets", admin, {
        targets: [
          {
            channel: "webhook",
            name: "traffic",
            url: "https://ops.example.com/hook",
            on: ["traffic.anomaly"],
          },
          { channel: "webhook", name: "issues", url: "https://ops.example.com/issues" },
        ],
      }),
      200,
      TargetChangesResponse,
    );
    expect(synced.data.created).toEqual(["traffic", "issues"]);

    const rollup = await parsed(await send("POST", "/admin/jobs/rollup", cron), 200, JobResult);
    expect(rollup.data).toMatchObject({ anomalies: 2 });
    const queued = await deliveries();
    expect(queued.map((delivery) => [delivery.target, delivery.event])).toEqual([
      ["traffic", "traffic.anomaly"],
      ["traffic", "traffic.anomaly"],
    ]);
    const visitors = queued.find(
      (delivery) =>
        delivery.payload.name === "traffic.anomaly" &&
        delivery.payload.anomaly.metric === "visitors",
    );
    if (visitors?.payload.name !== "traffic.anomaly") throw new Error("no visitors alert");
    expect(visitors.subject).toBe(visitors.payload.anomaly.id);
    expect(visitors.payload.anomaly).toMatchObject({
      day: checkedDay,
      direction: "up",
      observed: 240,
      expected: 20,
      explanation: { dimension: "referrer_domain", broad: false },
    });

    const link = new URL(visitors.payload.anomaly.url);
    expect(link.origin).toBe("https://api.example.test");
    const listed = await parsed(
      await api.handle(
        new Request(`http://localhost${link.pathname}${link.search}`, { headers: admin }),
      ),
      200,
      AnomalyList,
    );
    expect(listed.data.map((anomaly) => anomaly.id)).toContain(visitors.payload.anomaly.id);

    await parsed(await send("POST", "/admin/jobs/rollup", cron), 200, JobResult);
    await parsed(
      await send("POST", `/admin/jobs/anomalies?day=${checkedDay}`, cron),
      200,
      JobResult,
    );
    expect(await deliveries()).toHaveLength(2);
  });
});
