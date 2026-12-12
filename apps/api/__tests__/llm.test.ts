import { beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { LlmUsage } from "@spoar/contract";
import type { IngestResult } from "@spoar/contract";
import { createEngine, defaultEnrichers, defaultSignals, defaultStages } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Static } from "@sinclair/typebox";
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
    cronSecret: null,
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
  authHandler: null,
});

const call = {
  provider: "anthropic.messages",
  model: "claude-sonnet-4-6",
  status: "ok",
  feature: "summarize",
  durationMs: 800,
  inputTokens: 10_000,
  outputTokens: 1000,
};

async function seedProject(id: string, visibility: string, llmEnabled: boolean) {
  await database.query(
    "INSERT INTO projects (id, name, domain, visibility, llm_enabled, public_key, secret_key_hash) VALUES ($1, $1, $1, $2, $3, $4, $5)",
    [id, visibility, llmEnabled, `pk_live_${id}`, await hasher.sha256(`sk_live_${id}_secret`)],
  );
}

async function send(key: string, calls: Json[]) {
  const events = calls.map((props, index) => ({
    id: crypto.randomUUID(),
    name: "llm_generation",
    ts: new Date(now.getTime() - (index + 1) * 3_600_000).toISOString(),
    visitor: "server",
    session: "server",
    page: { path: "/" },
    props,
  }));
  const response = await api.handle(
    new Request("http://localhost/v2/events", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ v: 1, sentAt: now.toISOString(), events }),
    }),
  );
  return (await response.json()) as IngestResult;
}

function read(project: string, headers: { [name: string]: string } = {}, query = "") {
  return api.handle(
    new Request(`http://localhost/v2/projects/${project}/llm${query}`, { headers }),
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
  await seedProject("alpha", "public", true);
  await seedProject("beta", "public", false);
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_reader', 'reader', $1, 'read', '{alpha}'), ('tok_other', 'other', $2, 'read', '{beta}')",
    [await hasher.sha256("at_test_reader"), await hasher.sha256("at_test_other")],
  );
});

describe("LLM costs", () => {
  test("stores calls with their cost and reports them", async () => {
    const sent = await send("sk_live_alpha_secret", [
      call,
      { ...call, durationMs: 1200, feature: "chat" },
      { ...call, model: "my-finetune", feature: "chat" },
      { provider: "openai.responses", model: "gpt-4o", status: "error", durationMs: 50 },
    ]);
    expect(sent.rejected).toEqual([]);
    const response = await read("alpha", reader, "?period=7d");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const usage = (await response.json()) as Static<typeof LlmUsage>;
    expect([...Value.Errors(LlmUsage, usage)]).toEqual([]);
    expect(usage.data.totals).toMatchObject({
      calls: 4,
      errors: 1,
      costUsd: 0.09,
      unpricedCalls: 1,
      inputTokens: 30_000,
      durationP50: 800,
      firstTokenP50: null,
    });
    expect(usage.data.models[0]).toMatchObject({ name: "claude-sonnet-4-6", calls: 2 });
    expect(usage.data.features.map((row) => [row.name, row.calls])).toEqual([
      ["chat", 2],
      ["summarize", 1],
      [null, 1],
    ]);
    expect(usage.data.days.length).toBeGreaterThanOrEqual(7);
    expect(usage.data.days.at(-1)).toEqual({ bucket: "2026-09-27", calls: 4, costUsd: 0.09 });
  });

  test("refuses calls for a project with the switch off", async () => {
    const sent = await send("sk_live_beta_secret", [call]);
    expect(sent).toMatchObject({ accepted: 0, rejected: [{ index: 0, code: "FORBIDDEN" }] });
  });

  test("is never public, also on a public project", async () => {
    expect((await read("alpha")).status).toBe(401);
    expect((await read("alpha", { authorization: "Bearer at_test_other" })).status).toBe(403);
    expect((await read("missing", reader)).status).toBe(404);
  });
});
