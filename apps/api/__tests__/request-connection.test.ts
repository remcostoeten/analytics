import { describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { pgliteTransact } from "@spoar/engine/adapters/pglite";
import type { Connection } from "@spoar/engine/adapters/postgres";
import { drizzle } from "drizzle-orm/pglite";
import { pgTable, text } from "drizzle-orm/pg-core";

import { requestScoped, withConnection } from "../src/request-connection";

const source = pgTable("source", { label: text("label").notNull() });

async function labelled(label: string): Promise<Connection> {
  const client = new PGlite();
  await client.exec(`CREATE TABLE source (label text); INSERT INTO source VALUES ('${label}');`);
  return { db: drizzle(client), transact: pgliteTransact(client) };
}

async function labels(connection: Connection) {
  const rows = await connection.db.select().from(source);
  return rows.map((row) => row.label);
}

describe("requestScoped", () => {
  test("answers through the fallback outside a request", async () => {
    const connection = requestScoped(await labelled("fallback"));

    expect(await labels(connection)).toEqual(["fallback"]);
  });

  test("answers through the request's connection inside one", async () => {
    const connection = requestScoped(await labelled("fallback"));
    const request = await labelled("request");

    const inside = await withConnection(request, () => labels(connection));
    const transacted = await withConnection(request, () =>
      connection.transact([{ text: "SELECT label FROM source", params: [] }]),
    );

    expect(inside).toEqual(["request"]);
    expect(transacted.rows).toEqual([["request"]]);
  });

  test("keeps transactions on the request's connection", async () => {
    const connection = requestScoped(await labelled("fallback"));
    const request = await labelled("request");

    await withConnection(request, () =>
      connection.db.transaction(async (tx) => {
        await tx.insert(source).values({ label: "written" });
      }),
    );

    expect(await withConnection(request, () => labels(connection))).toEqual(["request", "written"]);
    expect(await labels(connection)).toEqual(["fallback"]);
  });
});
