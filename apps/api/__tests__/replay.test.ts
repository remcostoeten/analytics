import { beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { Replay, ReplayList } from "@spoar/contract";
import { createEngine, defaultEnrichers, defaultSignals, defaultStages } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { memoryBucket } from "@spoar/engine/adapters/replay-bucket";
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

const objects = new Map<string, Uint8Array<ArrayBuffer>>();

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
    issues: stores.issues,
    llm: stores.llm,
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
  ops: stores.ops,
  replay: {
    bucket: memoryBucket(objects),
    index: stores.replays,
    projects: pgliteAdapters(database, clock).projects,
    limiter: pgliteAdapters(database, clock).limiter,
    hasher,
    clock,
    limits: { perMinute: 20, dailyBytes: 4000 },
  },
  authHandler: null,
});

type Options = { key?: string; visitor?: string; origin?: string };

const events = JSON.stringify([{ type: 4, timestamp: 1, data: { href: "https://example.com/" } }]);
const admin = { authorization: "Bearer at_test_admin" };
const other = { authorization: "Bearer at_test_other" };

function call(path: string, init: RequestInit = {}) {
  return api.handle(new Request(`http://localhost/v2${path}`, init));
}

function upload(session: string, seq: number, body: BodyInit = events, options: Options = {}) {
  const { key = "pk_live_alpha", visitor = "v1", origin = "https://alpha.test" } = options;
  return call(`/replay/${session}/${seq}?visitor=${visitor}&key=${key}`, {
    method: "POST",
    headers: { origin, "content-type": "text/plain" },
    body,
  });
}

async function seedProject(id: string, replay: boolean) {
  await database.query(
    "INSERT INTO projects (id, name, domain, visibility, public_visitor_data, replay_enabled, allowed_origins, public_key, secret_key_hash) VALUES ($1, $1, $1, 'public', true, $2, $3, $4, $5)",
    [id, replay, `{https://${id}.test}`, `pk_live_${id}`, await hasher.sha256(`sk_live_${id}`)],
  );
}

async function text(bytes: ArrayBuffer) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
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
  await seedProject("alpha", true);
  await seedProject("beta", false);
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_reader', 'reader', $1, 'read', '{alpha}'), ('tok_other', 'other', $2, 'read', '{beta}'), ('tok_admin', 'admin', $3, 'admin', NULL)",
    [
      await hasher.sha256("at_test_reader"),
      await hasher.sha256("at_test_other"),
      await hasher.sha256("at_test_admin"),
    ],
  );
});

describe("session replay", () => {
  test("stores gzip and plain chunks and plays them back", async () => {
    const gzip = Bun.gzipSync(events);
    expect((await upload("s1", 1, gzip)).status).toBe(202);
    expect((await upload("s1", 0)).status).toBe(202);
    expect((await upload("s1", 0)).status).toBe(202);
    const replay = await (await call("/projects/alpha/replays/s1", { headers: reader })).json();
    expect(Value.Check(Replay, replay)).toBe(true);
    expect(replay).toMatchObject({ data: { visitor: "v1", chunks: 2, seqs: [0, 1] } });
    const chunk = await call("/projects/alpha/replays/s1/chunks/0", { headers: reader });
    expect(chunk.headers.get("content-type")).toBe("application/gzip");
    expect(chunk.headers.get("cache-control")).toBe("private, no-store");
    expect(await text(await chunk.arrayBuffer())).toBe(events);
    const list = await (
      await call("/projects/alpha/replays?visitor=v1", { headers: reader })
    ).json();
    expect(Value.Check(ReplayList, list)).toBe(true);
    expect(list).toMatchObject({ data: [{ session: "s1" }], nextCursor: null });
  });

  test("is never public, also with public visitor data on", async () => {
    for (const path of ["replays", "replays/s1", "replays/s1/chunks/0"]) {
      expect((await call(`/projects/alpha/${path}`)).status).toBe(401);
      expect((await call(`/projects/alpha/${path}`, { headers: other })).status).toBe(403);
    }
  });

  test("refuses the switch off, a wrong origin, a bad body and another visitor", async () => {
    const beta = { key: "pk_live_beta", origin: "https://beta.test" };
    expect((await upload("s2", 0, events, beta)).status).toBe(403);
    expect((await upload("s2", 0, events, { origin: "https://evil.test" })).status).toBe(403);
    expect((await upload("s2", 0, events, { key: "pk_nope" })).status).toBe(401);
    expect((await upload("s2", 0, "<html>")).status).toBe(400);
    expect((await upload("s1", 0, events, { visitor: "v2" })).status).toBe(403);
    expect((await upload("..%2Fs1", 0)).status).toBe(400);
    expect((await upload("s2", 1000)).status).toBe(400);
    expect((await upload("s2", 0, new Uint8Array(1024 * 1024 + 1))).status).toBe(413);
    expect((await call("/projects/alpha/replays/s2", { headers: reader })).status).toBe(404);
  });

  test("stops at the project's daily size and the session's rate", async () => {
    const noise = new Uint8Array(4100);
    crypto.getRandomValues(noise);
    noise.set([0x1f, 0x8b]);
    expect((await upload("s3", 0, noise)).status).toBe(429);
    const answers = [];
    for (let seq = 0; seq < 21; seq += 1) answers.push((await upload("s4", 5)).status);
    expect(answers.at(0)).toBe(202);
    expect(answers.at(-1)).toBe(429);
  });

  test("admins delete a recording, readers do not", async () => {
    const path = "/projects/alpha/replays/s4";
    expect((await call(path, { method: "DELETE", headers: reader })).status).toBe(403);
    expect(objects.has("replays/alpha/s4/5.json.gz")).toBe(true);
    expect((await call(path, { method: "DELETE", headers: admin })).status).toBe(204);
    expect(objects.has("replays/alpha/s4/5.json.gz")).toBe(false);
    expect((await call(path, { method: "DELETE", headers: admin })).status).toBe(404);
  });

  test("cleanup keeps recordings without retention and drops expired and orphaned ones", async () => {
    async function cleanup() {
      const response = await call("/admin/jobs/cleanup", {
        method: "POST",
        headers: { authorization: "Bearer cron-secret-for-tests" },
      });
      expect(response.status).toBe(200);
      return [...objects.keys()].sort();
    }
    await database.query("UPDATE replay_chunks SET created_at = created_at - interval '40 days'");
    expect(await cleanup()).toHaveLength(2);
    await database.query(
      "UPDATE projects SET retention_enabled = true, retention_days = 30 WHERE id = 'alpha'",
    );
    expect(await cleanup()).toEqual([]);
    await upload("s5", 0);
    await database.query("DELETE FROM projects WHERE id = 'alpha'");
    expect(await cleanup()).toEqual([]);
    const left = await database.query("SELECT 1 FROM replay_chunks");
    expect(left.rows).toEqual([]);
  });
});
