import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { ActionList, ActionPreview, SegmentList } from "@spoar/contract";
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
const reader = "at_test_reader";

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

async function json(response: Response) {
  return (await response.json()) as Json;
}

async function insert(name: string, path: string, meta: Json) {
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, meta, visitor_id, session_id, bot_score)
     VALUES ('shop', $1, $1, '2026-12-26T10:00:00Z', $2, $3, 'v1', 's1', 0)`,
    [name, path, JSON.stringify(meta)],
  );
}

async function preview(matchers: Json[]) {
  const response = await call("POST", "/actions/preview", admin, { matchers });
  const body = await json(response);
  if (!Value.Check(ActionPreview, body)) throw new Error(JSON.stringify(body));
  return body.data.matches;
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
  const hasher = webCryptoHasher();
  for (const [token, scope] of [
    [admin, "admin"],
    [reader, "read"],
  ] as const) {
    await database.query(
      "INSERT INTO api_tokens (id, name, token_hash, scope) VALUES ($1, $1, $2, $3)",
      [`tok_${scope}`, await hasher.sha256(token), scope],
    );
  }
  await insert("signup", "/join", { plan: "pro", seats: 1 });
  await insert("signup", "/join", { plan: "free" });
  await insert("autocapture", "/pricing", {
    kind: "click",
    selector: 'div:nth-child(2)>button[id="upgrade"]',
    text: "Upgrade now",
    href: "/checkout/team",
  });
  await insert("pageview", "/blog/a_b", {});
  await insert("pageview", "/blog/axb", {});
});

describe("matchers", () => {
  test("match events by name and by props of the same JSON type", async () => {
    expect(await preview([{ event: "signup" }])).toBe(2);
    expect(await preview([{ event: "signup", props: { plan: "pro", seats: 1 } }])).toBe(1);
    expect(await preview([{ event: "signup", props: { seats: "1" } }])).toBe(0);
  });

  test("match autocaptured elements by selector end, text glob and href glob", async () => {
    expect(await preview([{ autocapture: { selector: 'button[id="upgrade"]' } }])).toBe(1);
    expect(await preview([{ autocapture: { text: "Upgrade*", href: "/checkout/*" } }])).toBe(1);
    expect(await preview([{ autocapture: { text: "Upgrade" } }])).toBe(0);
  });

  test("match paths with a glob in which only `*` is special", async () => {
    expect(await preview([{ pageview: { path: "/blog/*" } }])).toBe(2);
    expect(await preview([{ pageview: { path: "/blog/a_b" } }])).toBe(1);
  });

  test("count an event once when several matchers hit it", async () => {
    expect(await preview([{ event: "signup" }, { event: "signup", props: { plan: "pro" } }])).toBe(
      2,
    );
  });

  test("refuse matchers that are empty or unknown", async () => {
    for (const matchers of [[], [{ autocapture: {} }], [{ click: "button" }]]) {
      expect((await call("POST", "/actions/preview", admin, { matchers })).status).toBe(400);
    }
  });
});

describe("actions", () => {
  test("are admin only, unique by name, and filter and break down reads", async () => {
    const paid = { name: "paid", matchers: [{ event: "signup", props: { plan: "pro" } }] };
    expect((await call("POST", "/actions", reader, paid)).status).toBe(403);
    expect((await call("POST", "/actions", admin, paid)).status).toBe(201);
    expect((await call("POST", "/actions", admin, paid)).status).toBe(409);
    await call("POST", "/actions", admin, { name: "join", matchers: [{ event: "signup" }] });

    const listed = await json(await call("GET", "/actions"));
    expect(Value.Check(ActionList, listed)).toBe(true);
    expect(listed).toMatchObject({ data: [{ name: "join" }, { name: "paid" }] });

    const filtered = await json(await call("GET", "/stats?period=7d&filter[action]=paid"));
    expect(filtered).toMatchObject({ data: { visitors: { value: 1 } } });
    const unknown = await json(await call("GET", "/stats?period=7d&filter[action]=nope"));
    expect(unknown).toMatchObject({ data: { visitors: { value: 0 } } });

    const broken = await json(await call("GET", "/breakdown/action?period=7d&metrics=events"));
    expect(broken).toMatchObject({
      data: [
        { value: "join", events: 2 },
        { value: "paid", events: 1 },
      ],
    });
  });

  test("change and delete by id", async () => {
    const created = await json(
      await call("POST", "/actions", admin, { name: "read", matchers: [{ event: "read" }] }),
    );
    const { id } = created.data as { id: string };
    expect((await call("PATCH", `/actions/${id}`, admin, { name: "join" })).status).toBe(409);
    expect((await call("PATCH", `/actions/${id}`, admin, { name: "reader" })).status).toBe(200);
    expect((await call("DELETE", `/actions/${id}`)).status).toBe(204);
    expect((await call("DELETE", `/actions/${id}`)).status).toBe(404);
  });
});

describe("segments", () => {
  test("are saved by admins, read by name, and refuse unknown dimensions", async () => {
    const paidOnly = { name: "pricing", filters: { page: "/pricing" } };
    expect((await call("POST", "/segments", reader, paidOnly)).status).toBe(403);
    expect((await call("POST", "/segments", admin, paidOnly)).status).toBe(201);
    expect((await call("POST", "/segments", admin, paidOnly)).status).toBe(409);
    const unknown = { name: "bad", filters: { colour: "red" } };
    expect((await call("POST", "/segments", admin, unknown)).status).toBe(400);

    const listed = await json(await call("GET", "/segments", reader));
    expect(Value.Check(SegmentList, listed)).toBe(true);

    const read = await json(await call("GET", "/breakdown/page?period=7d&segment=pricing"));
    expect(read).toMatchObject({ data: [{ value: "/pricing" }] });
    expect((read.data as Json[]).length).toBe(1);
    const narrowed = await json(
      await call("GET", "/breakdown/page?period=7d&segment=pricing&filter[page]=/join"),
    );
    expect(narrowed).toMatchObject({ data: [{ value: "/join" }] });
    expect((await call("GET", "/stats?period=7d&segment=nope")).status).toBe(404);
  });
});
