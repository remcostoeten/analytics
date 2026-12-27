import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { IssueEventList, SourceMapList } from "@spoar/contract";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { memoryBucket } from "@spoar/engine/adapters/replay-bucket";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import { Value } from "@sinclair/typebox/value";

import { testApp } from "./fixtures/app";

const database = new PGlite();
const stores = pgliteAccess(database);
const clock = fixedClock(new Date("2026-12-27T12:00:00.000Z"));
const api = testApp({
  database,
  clock,
  stores,
  app: { sourceMaps: { index: stores.sourceMaps, bucket: memoryBucket(new Map()) } },
});
const secret = "sk_live_shop_secret";
const admin = "at_test_admin";
const map = JSON.stringify({
  version: 3,
  sources: ["src/cart.ts"],
  names: ["total"],
  mappings: "AAAA,UAEIA",
});

function call(method: string, path: string, token: string, body?: string) {
  return api.handle(
    new Request(`http://localhost/v2${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body,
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
  const hasher = webCryptoHasher();
  await database.query(
    "INSERT INTO projects (id, name, domain, public_key, secret_key_hash) VALUES ('shop', 'Shop', 'shop.test', 'pk', $1)",
    [await hasher.sha256(secret)],
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope) VALUES ('tok_1', 'admin', $1, 'admin')",
    [await hasher.sha256(admin)],
  );
});

describe("source maps", () => {
  test("upload with the secret key, list, and read stacks through them", async () => {
    const uploaded = await call(
      "PUT",
      "/projects/shop/releases/1.4.0/sourcemaps/app-0123456789abcdef.js",
      secret,
      map,
    );
    expect(uploaded.status).toBe(201);
    const bad = await call("PUT", "/projects/shop/releases/1.4.0/sourcemaps/x.js", secret, "{}");
    expect(bad.status).toBe(400);
    const listed = await (await call("GET", "/projects/shop/sourcemaps", admin)).json();
    expect(Value.Check(SourceMapList, listed)).toBe(true);
    expect(listed).toMatchObject({ data: [{ file: "app-0123456789abcdef.js" }] });

    const sent = await call(
      "POST",
      "/events",
      secret,
      JSON.stringify({
        v: 1,
        sentAt: "2026-12-27T12:00:00.000Z",
        events: [
          {
            id: "01928c3e-7a4b-7c1d-9f00-2b7c1e5d8a11",
            name: "error",
            ts: "2026-12-27T11:59:00.000Z",
            visitor: "v1",
            session: "s1",
            page: { path: "/cart" },
            context: { release: "1.4.0" },
            props: {
              type: "TypeError",
              message: "x is undefined",
              stack: "TypeError\n    at t (https://shop.test/app-0123456789abcdef.js:1:40)",
            },
          },
        ],
      }),
    );
    expect(sent.status).toBe(202);
    const issues = (await (await call("GET", "/projects/shop/issues", admin)).json()) as {
      data: { id: string }[];
    };
    const events = await (
      await call("GET", `/projects/shop/issues/${issues.data[0]?.id}/events`, admin)
    ).json();
    expect(Value.Check(IssueEventList, events)).toBe(true);
    expect(events).toMatchObject({
      data: [
        {
          error: {
            stack: [{ original: { file: "src/cart.ts", line: 3, column: 5, function: "total" } }],
          },
        },
      ],
    });
  });
});
