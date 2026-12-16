import { beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { AnnotationResponse, JobResult } from "@spoar/contract";
import { createEngine, defaultEnrichers, defaultSignals, defaultStages } from "@spoar/engine";
import { fixedClock, memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Static, TSchema } from "@sinclair/typebox";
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
const admin = { authorization: "Bearer at_test_admin" };
const reader = { authorization: "Bearer at_test_reader" };
const writer = { authorization: "Bearer at_test_writer" };
const betaWriter = { authorization: "Bearer at_test_beta_writer" };
const secret = { authorization: "Bearer sk_live_alpha_secret" };
const otherSecret = { authorization: "Bearer sk_live_beta_secret" };
const publicKey = { authorization: "Bearer pk_test_alpha" };
const cron = { authorization: "Bearer cron-secret-for-tests" };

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
  authHandler: null,
});

type Headers = { [name: string]: string };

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

async function seen(project: string, release: string, ts: string, extra = "") {
  fingerprint += 1;
  await database.query(
    `INSERT INTO events (project_id, type, ts, received_at, path, host, fingerprint, bot_score, is_preview, meta)
     VALUES ($1, 'pageview', $2::timestamptz, $2::timestamptz, '/', 'alpha.test', $3, $4, $5, $6)`,
    [
      project,
      ts,
      `release-${fingerprint}`,
      extra === "bot" ? 100 : 0,
      extra === "preview",
      JSON.stringify({ release }),
    ],
  );
}

async function releaseAnnotations(project: string) {
  const rows = await database.query<{ title: string; date: Date; source: string }>(
    "SELECT title, date, source FROM annotations WHERE project_id = $1 AND kind = 'release' ORDER BY title, source",
    [project],
  );
  return rows.rows.map((row) => ({
    title: row.title,
    date: new Date(row.date).toISOString(),
    source: row.source,
  }));
}

async function rollup() {
  return parsed(await send("POST", "/admin/jobs/rollup", cron), 200, JobResult);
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
      ('alpha', 'alpha', 'alpha.test', 'public', 'pk_test_alpha', $1),
      ('beta', 'beta', 'beta.test', 'private', 'pk_test_beta', $2)`,
    [await hasher.sha256("sk_live_alpha_secret"), await hasher.sha256("sk_live_beta_secret")],
  );
  await database.query(
    `INSERT INTO api_tokens (id, name, token_hash, scope, project_ids) VALUES
      ('tok_admin', 'admin', $1, 'admin', NULL),
      ('tok_reader', 'reader', $2, 'read', NULL),
      ('tok_writer', 'writer', $3, 'write', NULL),
      ('tok_beta_writer', 'beta writer', $4, 'write', ARRAY['beta'])`,
    [
      await hasher.sha256("at_test_admin"),
      await hasher.sha256("at_test_reader"),
      await hasher.sha256("at_test_writer"),
      await hasher.sha256("at_test_beta_writer"),
    ],
  );
});

describe("the rollup marks releases it sees for the first time", () => {
  test("a first sighting creates exactly one annotation, dated at the first event", async () => {
    await seen("alpha", "v1.0.0", "2026-09-26T08:00:00Z");
    await seen("alpha", "v1.0.0", "2026-09-27T09:00:00Z");
    await seen("alpha", "v1.0.1", "2026-09-27T10:00:00Z", "bot");
    await seen("alpha", "v1.0.2", "2026-09-27T10:00:00Z", "preview");
    const first = await rollup();
    expect(first.data.releasesMarked).toBe(1);
    expect(await releaseAnnotations("alpha")).toEqual([
      { title: "Release v1.0.0", date: "2026-09-26T08:00:00.000Z", source: "auto" },
    ]);
    const second = await rollup();
    expect(second.data.releasesMarked).toBe(0);
    expect(await releaseAnnotations("alpha")).toHaveLength(1);
  });

  test("the date is the first sighting, even before the rolled-up days", async () => {
    await seen("alpha", "v0.9.0", "2026-08-01T08:00:00Z");
    await seen("alpha", "v0.9.0", "2026-09-27T08:00:00Z");
    expect((await rollup()).data.releasesMarked).toBe(1);
    expect(await releaseAnnotations("alpha")).toContainEqual({
      title: "Release v0.9.0",
      date: "2026-08-01T08:00:00.000Z",
      source: "auto",
    });
  });

  test("a manual annotation with the same title suppresses the automatic one", async () => {
    await parsed(
      await send("POST", "/projects/alpha/annotations", admin, {
        title: "Release v1.2.0",
        date: "2026-09-25",
        kind: "release",
      }),
      201,
      AnnotationResponse,
    );
    await seen("alpha", "v1.2.0", "2026-09-27T11:00:00Z");
    expect((await rollup()).data.releasesMarked).toBe(0);
    expect(
      (await releaseAnnotations("alpha")).filter((row) => row.title === "Release v1.2.0"),
    ).toEqual([{ title: "Release v1.2.0", date: "2026-09-25T00:00:00.000Z", source: "manual" }]);
  });

  test("the job history notes the releases it marked", async () => {
    await seen("beta", "b1", "2026-09-27T12:00:00Z");
    await rollup();
    const runs = await database.query<{ message: string | null }>(
      "SELECT message FROM job_runs WHERE job = 'rollup' ORDER BY started_at DESC, id DESC LIMIT 1",
    );
    expect(runs.rows).toEqual([{ message: "1 release marked" }]);
  });
});

describe("POST /v2/projects/:project/releases", () => {
  test("the secret key marks a release once, then answers the existing annotation", async () => {
    const created = await parsed(
      await send("POST", "/projects/alpha/releases", secret, {
        release: "v2.0.0",
        url: "https://github.com/remcostoeten/alpha/releases/tag/v2.0.0",
        note: "Deployed from CI",
      }),
      201,
      AnnotationResponse,
    );
    expect(created.data).toMatchObject({
      title: "Release v2.0.0",
      kind: "release",
      source: "auto",
      date: now.toISOString(),
      url: "https://github.com/remcostoeten/alpha/releases/tag/v2.0.0",
      note: "Deployed from CI",
    });
    const again = await parsed(
      await send("POST", "/projects/alpha/releases", secret, { release: "v2.0.0" }),
      200,
      AnnotationResponse,
    );
    expect(again.data.id).toBe(created.data.id);
    await seen("alpha", "v2.0.0", "2026-09-27T15:00:00Z");
    await rollup();
    expect(
      (await releaseAnnotations("alpha")).filter((row) => row.title === "Release v2.0.0"),
    ).toHaveLength(1);
  });

  test("an admin token marks with a date", async () => {
    const created = await parsed(
      await send("POST", "/projects/alpha/releases", admin, {
        release: "v2.1.0",
        date: "2026-09-27T12:00:00Z",
      }),
      201,
      AnnotationResponse,
    );
    expect(created.data).toMatchObject({ date: "2026-09-27T12:00:00.000Z", source: "auto" });
  });

  test("a write token marks a release on every project it lists, and changes nothing else", async () => {
    const created = await parsed(
      await send("POST", "/projects/alpha/releases", writer, { release: "a1b2c3d4e5f6" }),
      201,
      AnnotationResponse,
    );
    expect(created.data).toMatchObject({ title: "Release a1b2c3d4e5f6", source: "auto" });
    const repeated = await parsed(
      await send("POST", "/projects/alpha/releases", writer, { release: "a1b2c3d4e5f6" }),
      200,
      AnnotationResponse,
    );
    expect(repeated.data.id).toBe(created.data.id);
    const edit = await send("PATCH", `/projects/alpha/annotations/${created.data.id}`, writer, {
      note: "Not allowed",
    });
    expect(edit.status).toBe(403);
  });

  test("a write token that lists other projects cannot mark this one", async () => {
    const answer = await send("POST", "/projects/alpha/releases", betaWriter, {
      release: "v8.0.0",
    });
    expect(answer.status).toBe(403);
  });

  test("answers a manual release annotation instead of adding one", async () => {
    const answer = await parsed(
      await send("POST", "/projects/alpha/releases", secret, { release: "v1.2.0" }),
      200,
      AnnotationResponse,
    );
    expect(answer.data).toMatchObject({ title: "Release v1.2.0", source: "manual" });
  });

  test("refuses a public key, a read token, another project's secret and no credentials", async () => {
    const body = { release: "v9.0.0" };
    expect((await send("POST", "/projects/alpha/releases", publicKey, body)).status).toBe(401);
    expect((await send("POST", "/projects/alpha/releases", {}, body)).status).toBe(401);
    expect((await send("POST", "/projects/alpha/releases", reader, body)).status).toBe(403);
    expect((await send("POST", "/projects/alpha/releases", otherSecret, body)).status).toBe(401);
    expect((await send("POST", "/projects/beta/releases", secret, body)).status).toBe(401);
    expect((await send("POST", "/projects/nope/releases", secret, body)).status).toBe(404);
    expect(await releaseAnnotations("alpha")).not.toContainEqual(
      expect.objectContaining({ title: "Release v9.0.0" }),
    );
  });

  test("editing an automatic annotation makes it manual", async () => {
    const created = await parsed(
      await send("POST", "/projects/alpha/releases", secret, { release: "v3.0.0" }),
      201,
      AnnotationResponse,
    );
    const edited = await parsed(
      await send("PATCH", `/projects/alpha/annotations/${created.data.id}`, admin, {
        note: "Hotfix",
      }),
      200,
      AnnotationResponse,
    );
    expect(edited.data).toMatchObject({ source: "manual", note: "Hotfix" });
  });

  test("rejects a blank release", async () => {
    expect((await send("POST", "/projects/alpha/releases", secret, { release: " " })).status).toBe(
      400,
    );
  });
});
