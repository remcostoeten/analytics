import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { createApp } from "@spoar/api/app";
import { openGeo } from "@spoar/api/geo";
import { createEngine, defaultEnrichers, defaultSignals, defaultStages } from "@spoar/engine";
import { memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { systemClock, webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";

const bin = join(import.meta.dir, "..", "..", "packages", "cli", "src", "bin.ts");
const fixtures = join(import.meta.dir, "fixtures");
const token = "at_live_check_reader";
const database = new PGlite();
const clock = systemClock();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const adapters = pgliteAdapters(database, clock);

const api = createApp({
  engine: (logger) =>
    createEngine(
      { ...adapters, geo: geo.lookup, hasher, clock, logger },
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
  authHandler: null,
});

let server: ReturnType<typeof Bun.serve>;

async function spoar(fixture: string, args: string[], secret = token) {
  const child = Bun.spawn(
    [
      "bun",
      bin,
      "check",
      "--project",
      "shop",
      "--api",
      server.url.origin,
      "--events",
      "events.ts",
      ...args,
    ],
    {
      cwd: join(fixtures, fixture),
      env: { PATH: process.env.PATH ?? "", SPOAR_TOKEN: secret },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, stdout, stderr };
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
     VALUES ('shop', 'shop', 'shop.test', 'private', 'pk_test_shop', 'x')`,
  );
  await database.query(
    `INSERT INTO api_tokens (id, name, token_hash, scope, project_ids)
     VALUES ('tok_reader', 'reader', $1, 'read', '{shop}')`,
    [await hasher.sha256(token)],
  );
  const ts = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const rows: [string, string][] = [
    ["signup", '{"plan":"pro","seats":5}'],
    ["signup", '{"plan":"free","seats":2}'],
    ["purchase", '{"amount":12}'],
  ];
  for (const [index, [name, meta]] of rows.entries()) {
    await database.query(
      `INSERT INTO events (project_id, type, name, ts, path, visitor_id, session_id, fingerprint, meta)
       VALUES ('shop', 'custom', $1, $2, '/', 'v1', 's1', $3, $4)`,
      [name, ts, `shop${index}`, meta],
    );
  }
  server = Bun.serve({ port: 0, fetch: (request) => api.handle(request) });
}, 60_000);

afterAll(async () => {
  await server.stop(true);
});

describe("spoar check against the API on PGlite", () => {
  test("exits 0 for an app whose declaration matches", async () => {
    const result = await spoar("clean", []);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("No drift");
    expect(result.code).toBe(0);
  });

  test("exits 1 for drift and lists each finding under its event", async () => {
    const result = await spoar("drift", []);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("signup\n");
    expect(result.stdout).toMatch(/error {2}prop-type +seats {2}received as number 2 times/);
    expect(result.stdout).toMatch(/error {2}prop-value +plan {2}received "pro"/);
    expect(result.stdout).toMatch(/error {2}undeclared-event +purchase {2}received once/);
    expect(result.stdout).toMatch(/warn {3}unseen-event +newsletter_subscribed/);
    expect(result.stdout).toContain("3 errors, 1 warning");
  });

  test("--json prints the findings and the summary", async () => {
    const result = await spoar("drift", ["--json"]);
    expect(result.code).toBe(1);
    const body = JSON.parse(result.stdout);
    expect(body.summary).toEqual({ error: 3, warn: 1, truncated: false });
    expect(body.findings[0]).toEqual({
      rule: "prop-value",
      severity: "error",
      event: "signup",
      prop: "plan",
      message: 'received "pro", declared "free", "team"',
    });
  });

  test("--fail-on warn fails on warnings alone", async () => {
    expect((await spoar("unseen", [])).code).toBe(0);
    const strict = await spoar("unseen", ["--fail-on", "warn"]);
    expect(strict.code).toBe(1);
    expect(strict.stdout).toContain("0 errors, 1 warning");
  });

  test("exits 2 with a clear message for a bad token", async () => {
    const result = await spoar("clean", [], "at_live_wrong");
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("rejected SPOAR_TOKEN");
  });

  test("exits 2 naming the URL when the API is unreachable", async () => {
    const child = Bun.spawn(
      [
        "bun",
        bin,
        "check",
        "--project",
        "shop",
        "--api",
        "http://127.0.0.1:9",
        "--events",
        "events.ts",
      ],
      {
        cwd: join(fixtures, "clean"),
        env: { PATH: process.env.PATH ?? "", SPOAR_TOKEN: token },
        stderr: "pipe",
      },
    );
    expect(await child.exited).toBe(2);
    expect(await new Response(child.stderr).text()).toContain(
      "Could not reach the API at http://127.0.0.1:9",
    );
  });
});
