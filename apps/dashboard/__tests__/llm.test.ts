import { expect, test } from "bun:test";

import { formatMetric } from "../src/modules/analytics/format";
import { errorShare, llmFacts } from "../src/modules/analytics/llm";

const totals = {
  calls: 40,
  errors: 1,
  costUsd: 0.39,
  unpricedCalls: 0,
  inputTokens: 12_000,
  outputTokens: 3000,
  cachedTokens: 0,
  durationP50: 820,
  durationP95: null,
  firstTokenP50: null,
};

test("dollars keep their cents and show small amounts", () => {
  expect(
    [0, 0.000023, 0.0142, 0.5, 4.2, 1234.5].map((value) => formatMetric(value, "dollars")),
  ).toEqual(["$0.00", "$0.000023", "$0.014", "$0.50", "$4.20", "$1,234.50"]);
});

test("facts price a call by the calls with a price and say what is left out", () => {
  expect(llmFacts(totals)[0]).toEqual({ label: "Cost", value: "$0.39", note: "$0.01 per call" });
  expect(llmFacts({ ...totals, unpricedCalls: 3 })[0]?.note).toBe(
    "leaves out 3 calls without a known price",
  );
  expect(llmFacts(totals).map((fact) => fact.value)).toEqual(["$0.39", "40", "15K", "820 ms", "–"]);
  expect(errorShare({ calls: 0, errors: 0 })).toBe("0.0%");
});
