import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { CreatedShareLink, SharedProject } from "@spoar/contract";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import { Value } from "@sinclair/typebox/value";

import { testApp } from "./fixtures/app";

const database = new PGlite();
const clock = fixedClock(new Date("2026-12-27T12:00:00.000Z"));
const api = testApp({ database, clock, stores: pgliteAccess(database) });
const admin = "at_test_admin";

function call(method: string, path: string, token: string | null, body?: { name: string }) {
  return api.handle(
    new Request(`http://localhost/v2${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
}

beforeAll(async () => {
  await runMigrations(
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
  await database.query(
    "INSERT INTO projects (id, name, domain, visibility, public_key, secret_key_hash) VALUES ('shop', 'Shop', 'shop.test', 'private', 'pk1', 'sk1'), ('other', 'Other', 'other.test', 'private', 'pk2', 'sk2')",
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope) VALUES ('tok_1', 'admin', $1, 'admin')",
    [await webCryptoHasher().sha256(admin)],
  );
});

describe("share links", () => {
  test("read one project's aggregates and nothing else, until revoked", async () => {
    const made = await call("POST", "/projects/shop/share-links", admin, { name: "client" });
    const body = await made.json();
    expect(made.status).toBe(201);
    expect(Value.Check(CreatedShareLink, body)).toBe(true);
    const { token, id } = (body as CreatedShareLink).data;

    const shared = await (await call("GET", "/share", token)).json();
    expect(Value.Check(SharedProject, shared)).toBe(true);
    expect(shared).toMatchObject({ data: { id: "shop" } });
    expect((await call("GET", "/projects/shop/stats", token)).status).toBe(200);
    expect((await call("GET", "/projects/shop/breakdown/page", token)).status).toBe(200);

    expect((await call("GET", "/projects/other/stats", token)).status).toBe(404);
    expect((await call("GET", "/projects/shop/events", token)).status).toBe(403);
    expect((await call("GET", "/projects/shop/visitors", token)).status).toBe(403);
    expect((await call("GET", "/projects/shop/insights", token)).status).toBe(403);
    expect((await call("GET", "/projects/shop/share-links", token)).status).toBe(403);
    expect((await call("GET", "/people", token)).status).toBe(401);
    expect((await call("GET", "/projects/shop/stats", null)).status).toBe(404);

    expect((await call("DELETE", `/projects/shop/share-links/${id}`, admin)).status).toBe(204);
    expect((await call("GET", "/projects/shop/stats", token)).status).toBe(401);
  });
});
