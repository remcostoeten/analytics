import { describe, expect, test } from "bun:test";

import { fileKey, originalPosition } from "../src/errors/source-map";
import { scrubText } from "../src/errors/scrub";

const map = {
  version: 3,
  sources: ["src/cart.ts"],
  names: ["total"],
  // Line 1: column 0 from line 1, column 10 from line 3 column 5 as `total`. Line 2: nothing.
  mappings: "AAAA,UAEIA;",
};

describe("originalPosition", () => {
  test("answers the mapping at or before the column", () => {
    expect(originalPosition(map, 1, 1)).toEqual({
      file: "src/cart.ts",
      line: 1,
      column: 1,
      function: null,
    });
    expect(originalPosition(map, 1, 40)).toEqual({
      file: "src/cart.ts",
      line: 3,
      column: 5,
      function: "total",
    });
    expect(originalPosition(map, 2, 1)).toBeNull();
    expect(originalPosition(map, 9, 1)).toBeNull();
  });

  test("matches scripts by their last segment, which scrubbing keeps", () => {
    const script = "https://site.test/_next/static/chunks/page-0123456789abcdef.js";

    expect(fileKey(`${script}?v=2`)).toBe("page-0123456789abcdef.js");
    expect(scrubText(`at total (${script}:1:40)`)).toContain("page-0123456789abcdef.js:1:40");
    expect(scrubText("token=abcdefghijklmnopqrstuvwxyz")).toBe("token=[x]");
  });
});
