import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { PrivacyPage } from "@spoar/contract";
import { createEngine } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import { Value } from "@sinclair/typebox/value";

import { createApp } from "../src/app";
import { openGeo } from "../src/geo";
import { privacyDeployment } from "../src/modules/privacy/service";

const now = new Date("2026-12-06T12:00:00.000Z");
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const geo = openGeo([], []);
const stores = pgliteAccess(database);
const adapters = pgliteAdapters(database, clock);
const admin = { authorization: "Bearer at_test_admin" };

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
  geo: { city: null, asn: null, loadMs: 0 },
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
  privacy: {
    store: stores.privacy,
    deployment: privacyDeployment({
      SPOAR_PRIVACY_HOSTING: "Example Cloud, EU",
      SPOAR_PRIVACY_DATABASE: " ",
    }),
    clock: () => clock.now(),
  },
});

function call(path: string, init: RequestInit = {}) {
  return api.handle(new Request(`http://localhost${path}`, init));
}

async function page(project: string) {
  const response = await call(`/v2/projects/${project}/privacy`);
  expect(response.status).toBe(200);
  const json: unknown = await response.json();
  if (!Value.Check(PrivacyPage, json)) throw new Error("The answer does not match PrivacyPage");
  return json;
}

async function event(project: string, name: string, ts: string) {
  await database.query(
    "INSERT INTO events (project_id, type, name, ts, fingerprint) VALUES ($1, 'event', $2, $3, $4)",
    [project, name, ts, `${project}-${name}-${ts}`],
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
    `INSERT INTO projects (id, name, domain, visibility, public_key, secret_key_hash, privacy_page) VALUES
      ('open', 'Open', 'open.test', 'public', 'pk_test_open', 'x', true),
      ('closed', 'Closed', 'closed.test', 'private', 'pk_test_closed', 'y', true),
      ('quiet', 'Quiet', 'quiet.test', 'public', 'pk_test_quiet', 'z', false)`,
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES ('tok_admin', 'admin', $1, 'admin', NULL)",
    [await hasher.sha256("at_test_admin")],
  );
  await event("open", "error", "2026-12-01T10:00:00.000Z");
  await event("open", "form_submit", "2026-10-01T10:00:00.000Z");
  await event("closed", "web_vital", "2026-12-05T10:00:00.000Z");
});

describe("GET /v2/projects/:project/privacy", () => {
  test("answers 404 while the switch is off, the same as for a missing project", async () => {
    const off = await call("/v2/projects/quiet/privacy");
    const missing = await call("/v2/projects/nope/privacy");
    expect(off.status).toBe(404);
    expect(missing.status).toBe(404);
    const same = {
      error: expect.objectContaining({ code: "NOT_FOUND", message: "Project not found" }),
    };
    expect(await off.json()).toEqual(same);
    expect(await missing.json()).toEqual(same);
  });

  test("answers a private project with the switch on, without signing in", async () => {
    const closed = await page("closed");
    expect(closed.project).toEqual({ name: "Closed", domain: "closed.test" });
    expect(closed.facts.map((fact) => fact.id)).toContain("speed-insights");
  });

  test("is cached for an hour", async () => {
    const response = await call("/v2/projects/open/privacy");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  test("states observed features only for events of the last 30 days", async () => {
    const ids = (await page("open")).facts.map((fact) => fact.id);
    expect(ids).toContain("errors");
    expect(ids).not.toContain("forms");
    expect(ids).not.toContain("speed-insights");
  });

  test("states deployment facts only for the variables that are set", async () => {
    const facts = (await page("open")).facts.filter((fact) => fact.source === "deployment");
    expect(facts).toEqual([
      {
        id: "hosting",
        group: "runs",
        source: "deployment",
        statement: "Hosting: Example Cloud, EU",
      },
    ]);
  });

  test("follows the project's settings", async () => {
    await call("/v2/projects/open", {
      method: "PATCH",
      headers: { ...admin, "content-type": "application/json" },
      body: JSON.stringify({ retentionEnabled: true, retentionDays: 30, replayEnabled: true }),
    });
    const facts = (await page("open")).facts;
    expect(facts.find((fact) => fact.id === "retention")?.statement).toBe(
      "Data is deleted after 30 days.",
    );
    expect(facts.find((fact) => fact.id === "session-replay")?.group).toBe("collected");
  });

  test("answers Markdown with format=md", async () => {
    const response = await call("/v2/projects/closed/privacy?format=md");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    const text = await response.text();
    expect(text.startsWith("# Privacy at closed.test\n")).toBe(true);
    expect(text).toContain("This is not a privacy policy.");
  });

  test("the switch is set through PATCH and read back with the settings", async () => {
    const patched = await call("/v2/projects/quiet", {
      method: "PATCH",
      headers: { ...admin, "content-type": "application/json" },
      body: JSON.stringify({ privacyPage: true }),
    });
    expect(await patched.json()).toEqual({
      data: { id: "quiet", privacyPage: true, updatedAt: expect.any(String) },
    });
    const read = await call("/v2/projects/quiet", { headers: admin });
    expect(await read.json()).toMatchObject({ data: { privacyPage: true } });
    expect((await call("/v2/projects/quiet/privacy")).status).toBe(200);
  });
});
