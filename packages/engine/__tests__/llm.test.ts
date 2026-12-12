import { describe, expect, test } from "bun:test";
import type { WireEvent } from "@spoar/contract";

import { admitGeneration } from "../src/llm/admit";
import { generationCost, modelPrice } from "../src/llm/cost";

const call = {
  provider: "anthropic.messages",
  model: "claude-sonnet-4-6",
  status: "ok" as const,
  durationMs: 830,
  inputTokens: 10_000,
  outputTokens: 1000,
};

function event(props: WireEvent["props"], name = "llm_generation"): WireEvent {
  return {
    id: "01930000-0000-7000-8000-000000000001",
    name,
    ts: "2026-12-12T10:00:00.000Z",
    visitor: "server",
    session: "server",
    page: { path: "/" },
    props,
    context: {},
  };
}

describe("generationCost", () => {
  test("adds uncached input, cache reads, cache writes and output", () => {
    expect(generationCost(call)).toBeCloseTo(0.045, 8);
    expect(generationCost({ ...call, cachedTokens: 6000, cacheWriteTokens: 2000 })).toBeCloseTo(
      0.006 + 0.0018 + 0.0075 + 0.015,
      8,
    );
  });

  test("finds gateway and dated ids, and never guesses", () => {
    const listed = modelPrice("anthropic.messages", "claude-sonnet-4-6");
    expect(listed).not.toBeNull();
    expect(modelPrice("gateway", "anthropic/claude-sonnet-4-6")).toEqual(listed);
    expect(modelPrice("vertex.anthropic.messages", "claude-sonnet-4-6-20260217")).toEqual(listed);
    expect(modelPrice("openai.responses", "claude-sonnet-4-6")).toBeNull();
    expect(modelPrice("anthropic", "constructor")).toBeNull();
    expect(generationCost({ ...call, model: "my-finetune" })).toBeNull();
    expect(generationCost({ ...call, inputTokens: undefined })).toBeNull();
  });

  test("uses the tier of a long prompt", () => {
    const long = { ...call, model: "claude-haiku-5-5", inputTokens: 200_000, outputTokens: 0 };
    const price = modelPrice(long.provider, long.model);
    const tier = price?.tiers[0];
    expect(tier?.above).toBeLessThan(200_000);
    expect(generationCost(long)).toBeCloseTo((tier?.input ?? 0) / 5, 8);
  });
});

describe("admitGeneration", () => {
  const open = { trusted: true, llmEnabled: true };

  test("leaves other events alone", () => {
    const other = event({ costUsd: 4 }, "signup");
    expect(admitGeneration(other, 0, { trusted: false, llmEnabled: false })).toEqual({
      ok: true,
      value: other,
    });
  });

  test("needs the secret key, the switch and valid props", () => {
    const codes = [
      admitGeneration(event(call), 0, { ...open, trusted: false }),
      admitGeneration(event(call), 0, { ...open, llmEnabled: false }),
      admitGeneration(event({ ...call, status: "done" }), 0, open),
    ].map((result) => (result.ok ? null : result.error.code));
    expect(codes).toEqual(["FORBIDDEN", "FORBIDDEN", "VALIDATION_FAILED"]);
  });

  test("stores its own cost over the sender's", () => {
    const admitted = admitGeneration(event({ ...call, costUsd: 99 }), 0, open);
    expect(admitted.ok && admitted.value.props.costUsd).toBeCloseTo(0.045, 8);
    const unknown = admitGeneration(event({ ...call, model: "mine", costUsd: 99 }), 0, open);
    expect(unknown.ok && "costUsd" in unknown.value.props).toBe(false);
  });
});
