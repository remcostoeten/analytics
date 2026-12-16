import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { AlertDeliveryList, ExternalAlertSent } from "@spoar/contract";
import { createEngine } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { alerts, apiLinks, webhook } from "@spoar/engine/alerts";
import type { AlertsPlugin } from "@spoar/engine/alerts";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Nullable } from "@spoar/shared/semantic";
import type { TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";

type Json = { [key: string]: unknown };
type Headers = { [name: string]: string };

const now = new Date("2026-12-16T10:00:00.000Z");
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const admin = { authorization: "Bearer at_test_admin" };
const reader = { authorization: "Bearer at_test_reader" };
const writer = { authorization: "Bearer at_test_writer" };
const links = apiLinks("https://api.example.test");
const hookCalls: { url: string; init: RequestInit }[] = [];

async function hookFetch(url: string, init: RequestInit) {
  hookCalls.push({ url, init });
  return new Response("{}", { status: 200 });
}

function build(plugin: Nullable<AlertsPlugin>) {
  return createApp({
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
    alerts: plugin ? { plugin, store: stores.alerts, links } : null,
  });
}

const api = build(alerts({ channels: [webhook({ fetch: hookFetch })] }));

function send(path: string, method: string, headers: Headers = admin, payload?: Json) {
  return api.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: payload ? { ...headers, "content-type": "application/json" } : headers,
      body: payload ? JSON.stringify(payload) : undefined,
    }),
  );
}

async function checked(response: Response, schema: TSchema, status = 200) {
  const json: unknown = await response.json();
  expect(response.status).toBe(status);
  if (!Value.Check(schema, json)) {
    const [first] = Value.Errors(schema, json);
    throw new Error(`the answer does not match its schema: ${first?.path} ${first?.message}`);
  }
  return json as Json;
}

const external = "/v2/projects/alpha/alerts/external";
const hostDown = {
  source: "shiplog",
  kind: "host.down",
  severity: "critical",
  title: "alpha.test is not answering",
  detail: "HTTP 503 on two checks in a row",
  url: "https://shiplog.example.test/hosts/alpha.test",
  key: "host.down:alpha.test:2026-12-16",
} as const;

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
      ('beta', 'beta', 'beta.test', 'public', 'pk_test_beta', 'y')`,
  );
  await database.query(
    `INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES
      ('tok_admin', 'admin', $1, 'admin', NULL),
      ('tok_reader', 'reader', $2, 'read', NULL),
      ('tok_writer', 'writer', $3, 'write', NULL)`,
    [
      await hasher.sha256("at_test_admin"),
      await hasher.sha256("at_test_reader"),
      await hasher.sha256("at_test_writer"),
    ],
  );
  const subscribed = await send("/v2/projects/alpha/alerts/targets", "PUT", admin, {
    targets: [
      { channel: "webhook", name: "ops", url: "https://ops.example.test/hook", on: ["external"] },
      { channel: "webhook", name: "issues", url: "https://issues.example.test/hook" },
    ],
  });
  expect(subscribed.status).toBe(200);
});

describe("POST /v2/projects/:project/alerts/external", () => {
  test("needs a project admin or a write token", async () => {
    expect((await send(external, "POST", {}, hostDown)).status).toBe(401);
    expect((await send(external, "POST", reader, hostDown)).status).toBe(403);
    expect(hookCalls).toHaveLength(0);
  });

  test("a write token sends it at once to the targets that subscribe to external", async () => {
    const sent = await checked(await send(external, "POST", writer, hostDown), ExternalAlertSent);
    expect(sent.data).toEqual({ queued: 1, sent: 1, retrying: 0, failed: 0 });
    expect(hookCalls.map((call) => call.url)).toEqual(["https://ops.example.test/hook"]);
    const sentBody = hookCalls[0]?.init.body;
    const body: unknown = JSON.parse(typeof sentBody === "string" ? sentBody : "{}");
    expect(body).toMatchObject({
      v: 1,
      events: [
        {
          name: "external",
          project: "alpha",
          alert: { ...hostDown, occurredAt: "2026-12-16T10:00:00.000Z" },
        },
      ],
    });
  });

  test("the same source and key never alerts twice", async () => {
    const repeated = await checked(
      await send(external, "POST", writer, hostDown),
      ExternalAlertSent,
    );
    expect(repeated.data).toEqual({ queued: 0, sent: 0, retrying: 0, failed: 0 });
    expect(hookCalls).toHaveLength(1);
  });

  test("shows up in the delivery history", async () => {
    const history = await checked(
      await send("/v2/projects/alpha/alerts/deliveries", "GET"),
      AlertDeliveryList,
    );
    expect(history.data).toEqual([
      expect.objectContaining({
        target: "ops",
        event: "external",
        subject: "shiplog:host.down:alpha.test:2026-12-16",
        status: "sent",
      }),
    ]);
  });

  test("a project without subscribed targets queues nothing", async () => {
    const sent = await checked(
      await send("/v2/projects/beta/alerts/external", "POST", writer, { ...hostDown, key: "beta" }),
      ExternalAlertSent,
    );
    expect(sent.data).toEqual({ queued: 0, sent: 0, retrying: 0, failed: 0 });
  });

  test("a bad field answers VALIDATION_FAILED", async () => {
    const answer = await send(external, "POST", writer, { ...hostDown, severity: "fatal" });
    expect(answer.status).toBe(400);
  });
});
