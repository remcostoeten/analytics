import { describe, expect, test } from "bun:test";

import type { CatalogEvent, CatalogProp, EventCatalog } from "@spoar/contract";

import type { DeclaredEvent, DeclaredProp } from "../src/declared";
import { diffEvents, fails, summarize } from "../src/diff";

const none = { string: 0, number: 0, boolean: 0, null: 0, object: 0, array: 0 };

function prop(key: string, types: Partial<CatalogProp["types"]>, samples?: string[]): CatalogProp {
  return samples
    ? { key, types: { ...none, ...types }, samples }
    : { key, types: { ...none, ...types } };
}

function received(name: string, count: number, props: CatalogProp[] = []): CatalogEvent {
  return {
    name,
    count,
    firstSeen: "2026-11-01T10:00:00.000Z",
    lastSeen: "2026-12-01T10:00:00.000Z",
    props,
  };
}

function catalog(data: CatalogEvent[], truncated = false): EventCatalog {
  return {
    data,
    builtin: false,
    truncated,
    range: { from: "2026-11-06T00:00:00.000Z", to: "2026-12-06T00:00:00.000Z" },
  };
}

function declared(name: string, props: Partial<DeclaredProp>[] = []): DeclaredEvent {
  return {
    name,
    props: props.map((item) => ({
      key: item.key ?? "key",
      optional: item.optional ?? false,
      types: item.types ?? ["string"],
      literals: item.literals ?? null,
    })),
  };
}

describe("diffEvents", () => {
  test("finds nothing for two empty sides", () => {
    expect(diffEvents([], catalog([]))).toEqual([]);
  });

  test("finds nothing when the catalog matches the declaration", () => {
    const events = [declared("signup", [{ key: "plan", literals: ["free", "pro"] }])];
    const data = [received("signup", 4, [prop("plan", { string: 4 }, ["pro", "free"])])];
    expect(diffEvents(events, catalog(data))).toEqual([]);
  });

  test("undeclared-event: received but not in the type", () => {
    expect(diffEvents([], catalog([received("checkout_started", 1204)]))).toEqual([
      {
        rule: "undeclared-event",
        severity: "error",
        event: "checkout_started",
        prop: null,
        message: "received 1,204 times",
      },
    ]);
  });

  test("prop-type: a received type the declaration does not allow", () => {
    const events = [declared("signup", [{ key: "seats", types: ["number"] }])];
    const data = [received("signup", 33, [prop("seats", { number: 30, string: 3 })])];
    expect(diffEvents(events, catalog(data))).toEqual([
      {
        rule: "prop-type",
        severity: "error",
        event: "signup",
        prop: "seats",
        message: "received as string 3 times, declared number",
      },
    ]);
  });

  test("prop-type: a prop declared as an object or array, received or not", () => {
    const events = [
      declared("search", [
        { key: "filters", types: ["array"] },
        { key: "at", types: ["object"], optional: true },
      ]),
    ];
    const findings = diffEvents(events, catalog([received("search", 2)]));
    expect(findings.filter((item) => item.rule === "prop-type").map((item) => item.prop)).toEqual([
      "filters",
      "at",
    ]);
    expect(findings[0]?.message).toContain("props only hold strings, numbers, booleans and null");
    const unseen = diffEvents(events, catalog([]));
    expect(unseen.map((item) => item.rule)).toEqual(["unseen-event", "prop-type", "prop-type"]);
  });

  test("prop-value: a string sample outside a declared literal union", () => {
    const events = [declared("signup", [{ key: "plan", literals: ["free", "pro"] }])];
    const data = [received("signup", 5, [prop("plan", { string: 5 }, ["pro", "team", "free"])])];
    expect(diffEvents(events, catalog(data))).toEqual([
      {
        rule: "prop-value",
        severity: "error",
        event: "signup",
        prop: "plan",
        message: 'received "team", declared "free", "pro"',
      },
    ]);
  });

  test("prop-value is skipped without samples or for an open string", () => {
    const closed = [declared("signup", [{ key: "plan", literals: ["free"] }])];
    const open = [declared("signup", [{ key: "plan" }])];
    const withoutSamples = [received("signup", 1, [prop("plan", { string: 1 })])];
    const withSamples = [received("signup", 1, [prop("plan", { string: 1 }, ["team"])])];
    expect(diffEvents(closed, catalog(withoutSamples))).toEqual([]);
    expect(diffEvents(open, catalog(withSamples))).toEqual([]);
  });

  test("undeclared-prop: a received prop the type does not declare", () => {
    const data = [received("signup", 2, [prop("browser", { string: 1 })])];
    expect(diffEvents([declared("signup")], catalog(data))).toEqual([
      {
        rule: "undeclared-prop",
        severity: "warn",
        event: "signup",
        prop: "browser",
        message: "received once",
      },
    ]);
  });

  test("missing-prop: a required prop on fewer events than the count", () => {
    const events = [
      declared("signup", [{ key: "plan" }, { key: "coupon", optional: true }, { key: "source" }]),
    ];
    const data = [
      received("signup", 10, [prop("plan", { string: 7 }), prop("coupon", { string: 1 })]),
    ];
    expect(diffEvents(events, catalog(data))).toEqual([
      {
        rule: "missing-prop",
        severity: "warn",
        event: "signup",
        prop: "plan",
        message: "missing on 3 of 10 events",
      },
      {
        rule: "missing-prop",
        severity: "warn",
        event: "signup",
        prop: "source",
        message: "missing on 10 of 10 events",
      },
    ]);
  });

  test("missing-prop is skipped when the catalog is truncated", () => {
    const events = [declared("signup", [{ key: "plan" }])];
    expect(diffEvents(events, catalog([received("signup", 10)], true))).toEqual([]);
  });

  test("unseen-event: declared but not received", () => {
    expect(diffEvents([declared("newsletter_subscribed")], catalog([]))).toEqual([
      {
        rule: "unseen-event",
        severity: "warn",
        event: "newsletter_subscribed",
        prop: null,
        message: "declared but not received in the period",
      },
    ]);
  });

  test("groups findings by event: received in catalog order, then unseen", () => {
    const events = [declared("b"), declared("a", [{ key: "x" }]), declared("c")];
    const data = [received("z", 1), received("a", 1), received("b", 1)];
    expect(diffEvents(events, catalog(data)).map((item) => `${item.rule} ${item.event}`)).toEqual([
      "undeclared-event z",
      "missing-prop a",
      "unseen-event c",
    ]);
  });
});

describe("summarize and fails", () => {
  const findings = diffEvents([declared("unseen")], catalog([received("extra", 1)]));

  test("counts per severity", () => {
    expect(summarize(findings)).toEqual({ error: 1, warn: 1 });
    expect(summarize([])).toEqual({ error: 0, warn: 0 });
  });

  test("errors always fail, warnings only with --fail-on warn", () => {
    expect(fails({ error: 1, warn: 0 }, "error")).toBe(true);
    expect(fails({ error: 0, warn: 2 }, "error")).toBe(false);
    expect(fails({ error: 0, warn: 2 }, "warn")).toBe(true);
    expect(fails({ error: 0, warn: 0 }, "warn")).toBe(false);
  });
});
