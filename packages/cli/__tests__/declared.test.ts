import { join } from "node:path";

import { describe, expect, test } from "bun:test";

import { readDeclaredEvents } from "../src/declared";

const fixtures = join(import.meta.dir, "fixtures");

function read(fixture: string, file: string, type = "Events") {
  const root = join(fixtures, fixture);
  return readDeclaredEvents({
    file: join(root, file),
    type,
    tsconfig: join(root, "tsconfig.json"),
  });
}

describe("readDeclaredEvents", () => {
  test("reads the Events example from the Vue docs page", async () => {
    const declared = await read("vue", "src/events.ts");
    expect(declared).toEqual({
      ok: true,
      value: {
        events: [
          {
            name: "signup",
            props: [{ key: "plan", optional: false, types: ["string"], literals: ["free", "pro"] }],
          },
          { name: "newsletter_subscribed", props: [] },
        ],
        warnings: [],
      },
    });
  });

  test("reads optional props, literal unions, null, NoProps and an interface", async () => {
    const declared = await read("shapes", "events.ts");
    if (!declared.ok) throw new Error(declared.error);
    expect(declared.value.events).toEqual([
      {
        name: "checkout",
        props: [
          { key: "total", optional: false, types: ["number"], literals: null },
          { key: "currency", optional: false, types: ["string"], literals: ["EUR", "USD"] },
          { key: "coupon", optional: true, types: ["string"], literals: null },
          { key: "gift", optional: false, types: ["boolean"], literals: null },
          { key: "referrer", optional: false, types: ["string", "null"], literals: null },
          { key: "tier", optional: true, types: ["string"], literals: ["free", "team"] },
        ],
      },
      {
        name: "search",
        props: [
          { key: "query", optional: false, types: ["string"], literals: null },
          { key: "filters", optional: false, types: ["array"], literals: null },
          { key: "context", optional: false, types: ["object"], literals: null },
          { key: "at", optional: false, types: ["object"], literals: null },
        ],
      },
      { name: "opened", props: [] },
      { name: "closed", props: [] },
      {
        name: "loose",
        props: [
          {
            key: "payload",
            optional: false,
            types: ["string", "number", "boolean", "null", "object", "array"],
            literals: null,
          },
          {
            key: "extra",
            optional: false,
            types: ["string", "number", "boolean", "null", "object", "array"],
            literals: null,
          },
        ],
      },
    ]);
    expect(declared.value.warnings).toEqual([
      "loose.payload has the type unknown, which cannot be checked; every value type is allowed",
      "loose.extra has the type any, which cannot be checked; every value type is allowed",
    ]);
  });

  test("follows a type imported from another file and re-exported under the name", async () => {
    const declared = await read("reexport", "src/events.ts");
    expect(declared).toEqual({
      ok: true,
      value: {
        events: [
          {
            name: "share",
            props: [
              { key: "channel", optional: false, types: ["string"], literals: ["x", "mail"] },
              { key: "count", optional: true, types: ["number"], literals: null },
            ],
          },
        ],
        warnings: [],
      },
    });
  });

  test("names the file and the type when the type is missing", async () => {
    const declared = await read("missing", "events.ts");
    expect(declared.ok).toBe(false);
    if (declared.ok) return;
    expect(declared.error).toContain("events.ts");
    expect(declared.error).toContain("Events");
  });

  test("errors on a missing events file without throwing", async () => {
    const declared = await read("missing", "nope.ts");
    expect(declared.ok).toBe(false);
  });

  test("still reads the type from a file with a type error and reports it as a warning", async () => {
    const declared = await read("type-error", "events.ts");
    if (!declared.ok) throw new Error(declared.error);
    expect(declared.value.events).toEqual([
      {
        name: "saved",
        props: [{ key: "id", optional: false, types: ["string"], literals: null }],
      },
    ]);
    expect(declared.value.warnings).toHaveLength(1);
    expect(declared.value.warnings[0]).toContain("events.ts:5:14");
    expect(declared.value.warnings[0]).toContain("not assignable");
  });
});
