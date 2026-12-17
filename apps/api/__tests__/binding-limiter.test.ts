import { describe, expect, test } from "bun:test";

import { fixedClock, memoryLimiter } from "@spoar/engine/adapters/memory";

import { bindingLimiter } from "../src/binding-limiter";
import type { LimitBinding } from "../src/binding-limiter";

function countingBinding(allowed: number): LimitBinding & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    limit: async ({ key }) => {
      keys.push(key);
      return { success: keys.filter((seen) => seen === key).length <= allowed };
    },
  };
}

describe("bindingLimiter", () => {
  test("counts calls with the binding's limit and period on the binding", async () => {
    const binding = countingBinding(2);
    const limiter = bindingLimiter(
      binding,
      { limit: 2, period: 60 },
      memoryLimiter(fixedClock(new Date("2026-12-17T17:00:00.000Z"))),
    );

    const first = await limiter.hit("ingest:site:a", 2, 60);
    await limiter.hit("ingest:site:a", 2, 60);
    const third = await limiter.hit("ingest:site:a", 2, 60);

    expect(first).toEqual({ allowed: true, hits: 1, retryAfterSeconds: 0 });
    expect(third).toEqual({ allowed: false, hits: 3, retryAfterSeconds: 60 });
    expect(binding.keys).toEqual(["ingest:site:a", "ingest:site:a", "ingest:site:a"]);
  });

  test("sends calls with another limit or period to the fallback", async () => {
    const binding = countingBinding(100);
    const limiter = bindingLimiter(
      binding,
      { limit: 100, period: 60 },
      memoryLimiter(fixedClock(new Date("2026-12-17T17:00:00.000Z"))),
    );

    const first = await limiter.hit("origin:site:none", 1, 60);
    const second = await limiter.hit("origin:site:none", 1, 60);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(false);
    expect(binding.keys).toEqual([]);
  });
});
