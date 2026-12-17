import { describe, expect, test } from "bun:test";
import { Type } from "@sinclair/typebox";

import { isOneOf, oneOf, valuesOf } from "../src/schema";

const Size = oneOf(["small", "large"]);

describe("valuesOf", () => {
  test("reads the values in their declared order", () => {
    const values: readonly ("small" | "large")[] = valuesOf(Size);
    expect(values).toEqual(["small", "large"]);
  });

  test("reads a union rebuilt from the literals", () => {
    expect(valuesOf(Type.Union(Size.anyOf, { description: "Size." }))).toEqual(["small", "large"]);
  });
});

describe("isOneOf", () => {
  test("accepts the values and rejects anything else", () => {
    const isSize = isOneOf(Size);
    expect(isSize("small")).toBe(true);
    expect(isSize("medium")).toBe(false);
  });
});
