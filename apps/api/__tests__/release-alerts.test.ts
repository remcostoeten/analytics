import { beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { AlertDeliveryList, JobResult, TargetChangesResponse } from "@spoar/contract";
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

const now = new Date("2026-09-29T12:00:00.000Z");
const hour = 3_600_000;
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const admin = { authorization: "Bearer at_test_admin" };
const cron = { authorization: "Bearer cron-secret-for-tests" };

const api = createApp({
  engine: (logger) =>
    createEngine(
      { ...pgliteAdapters(database, clock), geo: geo.lookup, hasher, clock, logger },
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

let fingerprint = 0;

async function pageviews(release: string, hoursAgo: number, count: number) {
  for (let index = 0; index < count; index += 1) {
    fingerprint += 1;
    const ts = new Date(now.getTime() - hoursAgo * hour + index * 1000).toISOString();
    await database.query(
      `INSERT INTO events (project_id, type, ts, received_at, path, host, fingerprint, bot_score, is_preview, meta)
       VALUES ('alpha', 'pageview', $1::timestamptz, $1::timestamptz, '/', 'alpha.test', $2, 0, false, $3)`,
      [ts, `release-alert-${fingerprint}`, JSON.stringify({ release })],
    );
  }
}

async function newIssues(release: string, count: number) {
  for (let index = 0; index < count; index += 1) {
    await database.query(
      `INSERT INTO issues (project_id, fingerprint, title, count, visitors, first_seen, last_seen, first_release, last_release)
       VALUES ('alpha', $1, $2, 1, 1, $3, $3, $4, $4)`,
      [`${release}-${index}`, `TypeError ${index}`, now.toISOString(), release],
    );
  }
}

async function deliveries(): Promise<AlertDelivery[]> {
  const list = await parsed(
    await send("GET", "/projects/alpha/alerts/deliveries", admin),
    200,
    AlertDeliveryList,
  );
  return list.data;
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
      ('alpha', 'alpha', 'alpha.test', 'public', 'pk_test_alpha', 'x')`,
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_admin', 'admin', $1, 'admin', NULL)",
    [await hasher.sha256("at_test_admin")],
  );
});

describe("release.regression", () => {
  test("a target subscribes to it, and the rollup queues a regressed release once", async () => {
    const synced = await parsed(
      await send("PUT", "/projects/alpha/alerts/targets", admin, {
        targets: [
          {
            channel: "webhook",
            name: "releases",
            url: "https://ops.example.com/hook",
            on: ["release.regression"],
          },
        ],
      }),
      200,
      TargetChangesResponse,
    );
    expect(synced.data.created).toEqual(["releases"]);
    await pageviews("1.4.1", 120, 3);
    await pageviews("1.4.2", 30, 3);
    await newIssues("1.4.2", 3);

    await parsed(await send("POST", "/admin/jobs/rollup", cron), 200, JobResult);
    const queued = await deliveries();
    expect(queued.map((delivery) => [delivery.event, delivery.subject])).toEqual([
      ["release.regression", "alpha@1.4.2"],
    ]);
    expect(queued[0]?.payload).toEqual({
      name: "release.regression",
      project: "alpha",
      release: {
        name: "1.4.2",
        previous: "1.4.1",
        firstSeen: new Date(now.getTime() - 30 * hour).toISOString(),
        reasons: [{ reason: "issues", before: 0, after: 3 }],
        url: "https://api.example.test/v2/projects/alpha/releases/compare?base=1.4.1&head=1.4.2",
      },
    });

    await parsed(await send("POST", "/admin/jobs/rollup", cron), 200, JobResult);
    expect(await deliveries()).toHaveLength(1);
  });
});
