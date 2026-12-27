import { describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { ApiError } from "@spoar/contract";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { Value } from "@sinclair/typebox/value";

import { compileRoutes } from "../src/compile";
import { testApp } from "./fixtures/app";

const database = new PGlite();
const api = compileRoutes(
  testApp({
    database,
    clock: fixedClock(new Date("2026-12-27T12:00:00.000Z")),
    stores: pgliteAccess(database),
  }),
);

function call(path: string) {
  return api.handle(new Request(`http://localhost/v2${path}`));
}

describe("compileRoutes", () => {
  test("keeps the error envelope on compiled routes", async () => {
    const refused = await call("/tokens");
    expect(refused.status).toBe(401);
    expect(Value.Check(ApiError, await refused.json())).toBe(true);
  });

  test("leaves the OpenAPI error responses in place", async () => {
    const document = await (await call("/openapi/json")).json();
    expect(document).toMatchObject({
      paths: {
        "/v2/tokens": {
          get: {
            responses: {
              401: {
                content: {
                  "application/json": { schema: { $ref: "#/components/schemas/ApiError" } },
                },
              },
            },
          },
        },
      },
    });
  });
});
