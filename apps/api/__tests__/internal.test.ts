import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";

import { testApp } from "./fixtures/app";

const now = new Date("2026-09-27T16:40:00.000Z");
const clock = fixedClock(now);
const database = new PGlite();
const hasher = webCryptoHasher();
const stores = pgliteAccess(database);
const internalSecret = "sk_test_internal";

const api = testApp({
  database,
  clock,
  stores,
  cronSecret: "cron-secret-for-tests",
  app: {
    authHandler: async () => {
      throw new Error("Session store exploded");
    },
    internalSecret,
  },
});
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
    `INSERT INTO projects (id, name, domain, public_key, secret_key_hash, allowed_origins) VALUES
      ('internal', 'internal', 'api.internal', 'pk_test_internal', $1, '{}')`,
    [await hasher.sha256(internalSecret)],
  );
});

describe("internal errors", () => {
  test("an INTERNAL error answers 500 and is captured into the internal project", async () => {
    const response = await api.handle(new Request("http://localhost/v2/auth/sign-in/social"));
    expect(response.status).toBe(500);
    const json = (await response.json()) as { error: { message: string } };
    expect(json.error.message).toBe("Internal error");
    const issues = await database.query<{ project_id: string; title: string }>(
      "SELECT project_id, title FROM issues",
    );
    expect(issues.rows).toEqual([
      { project_id: "internal", title: "Error: Session store exploded" },
    ]);
  });
});
