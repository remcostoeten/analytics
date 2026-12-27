import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { BoardList, InsightList, PublicBoard } from "@spoar/contract";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import { Value } from "@sinclair/typebox/value";

import { testApp } from "./fixtures/app";

type Json = { [key: string]: unknown };

const database = new PGlite();
const clock = fixedClock(new Date("2026-12-27T12:00:00.000Z"));
const api = testApp({ database, clock, stores: pgliteAccess(database) });
const admin = "at_test_admin";

function call(method: string, path: string, token: string | null = admin, body?: Json) {
  return api.handle(
    new Request(`http://localhost/v2/projects/shop${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
}

async function created(path: string, body: Json) {
  const response = await call("POST", path, admin, body);
  const json = (await response.json()) as { data: { id: string } };
  if (response.status !== 201) throw new Error(`${response.status} ${JSON.stringify(json)}`);
  return json.data.id;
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
    "INSERT INTO projects (id, name, domain, public_key, secret_key_hash) VALUES ('shop', 'Shop', 'shop.test', 'pk', 'sk')",
  );
  await database.query(
    "INSERT INTO api_tokens (id, name, token_hash, scope) VALUES ('tok_1', 'admin', $1, 'admin')",
    [await webCryptoHasher().sha256(admin)],
  );
});

describe("insights and boards", () => {
  test("refuse parameters the route would refuse", async () => {
    const cases: Json[] = [
      { name: "a", kind: "trend", query: {} },
      { name: "b", kind: "breakdown", query: { dimension: "colour" } },
      { name: "c", kind: "trend", query: { metric: "visitors", period: "5y" } },
      { name: "d", kind: "sql", query: {}, savedQuery: "qry_missing" },
    ];
    for (const body of cases) {
      expect((await call("POST", "/insights", admin, body)).status).toBe(400);
    }
  });

  test("show the public board to anyone, lists only to members, and keep boards in step", async () => {
    const trend = await created("/insights", {
      name: "Visitors",
      kind: "trend",
      query: { metric: "visitors" },
    });
    const pages = await created("/insights", {
      name: "Pages",
      kind: "breakdown",
      query: { dimension: "page" },
    });
    const items = [
      { insight: pages, width: "full" },
      { insight: trend, width: "half" },
    ];
    expect((await call("GET", "/public-board", null)).status).toBe(404);
    const first = await created("/boards", { name: "Launch", items, public: true });
    await created("/boards", { name: "Other", public: true });
    await call("PATCH", `/boards/${first}`, admin, { public: true });

    expect((await call("GET", "/insights", null)).status).toBe(401);
    expect((await call("GET", "/boards", null)).status).toBe(401);
    const listed = await (await call("GET", "/boards")).json();
    expect(Value.Check(BoardList, listed)).toBe(true);
    expect(listed).toMatchObject({ data: [{ public: true }, { public: false }] });

    const shown = await (await call("GET", "/public-board", null)).json();
    expect(Value.Check(PublicBoard, shown)).toBe(true);
    expect(shown).toMatchObject({
      data: { board: { name: "Launch" }, insights: [{ name: "Pages" }, { name: "Visitors" }] },
    });

    expect((await call("DELETE", `/insights/${pages}`)).status).toBe(204);
    const after = await (await call("GET", "/public-board", null)).json();
    expect(after).toMatchObject({ data: { board: { items: [{ insight: trend }] } } });
    const insights = await (await call("GET", "/insights")).json();
    expect(Value.Check(InsightList, insights)).toBe(true);

    await database.query("UPDATE projects SET visibility = 'private' WHERE id = 'shop'");
    expect((await call("GET", "/public-board", null)).status).toBe(404);
  });
});
