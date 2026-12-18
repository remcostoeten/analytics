import type { ProjectScope } from "@spoar/client";
import type { LlmTotals } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { formatMetric } from "./format";

type Fact = { label: string; value: string; note: string };

const missing = "–";

function timing(value: Nullable<number>) {
  return value === null ? missing : formatMetric(value, "millis");
}

/**
 * @name llmQuery
 * @description The LLM costs of a project in the scope's range.
 *
 * @example
 * useReadOf(llmQuery(scope));
 */
export function llmQuery(scope: ProjectScope) {
  return { queryKey: scope.key("llm"), queryFn: () => scope.llm() };
}

/**
 * @name errorShare
 * @description The share of calls that failed, as a percentage.
 *
 * @example
 * errorShare({ calls: 40, errors: 1 }); // "2.5%"
 */
export function errorShare({ calls, errors }: Pick<LlmTotals, "calls" | "errors">) {
  return formatMetric(calls === 0 ? 0 : errors / calls, "percent");
}

/**
 * @name llmFacts
 * @description The headline numbers of the AI costs page, with a note that says when the cost
 * leaves calls out.
 *
 * @example
 * llmFacts(usage.data.totals)[0]; // { label: "Cost", value: "$4.20", note: "$0.011 per call" }
 */
export function llmFacts(totals: LlmTotals): Fact[] {
  const priced = totals.calls - totals.unpricedCalls - totals.errors;
  return [
    {
      label: "Cost",
      value: formatMetric(totals.costUsd, "dollars"),
      note:
        totals.unpricedCalls > 0
          ? `leaves out ${formatMetric(totals.unpricedCalls, "count")} calls without a known price`
          : `${formatMetric(priced > 0 ? totals.costUsd / priced : 0, "dollars")} per call`,
    },
    {
      label: "Calls",
      value: formatMetric(totals.calls, "count"),
      note: `${errorShare(totals)} failed`,
    },
    {
      label: "Tokens",
      value: formatMetric(totals.inputTokens + totals.outputTokens, "count", true),
      note: `${formatMetric(totals.inputTokens, "count", true)} in, ${formatMetric(totals.outputTokens, "count", true)} out`,
    },
    {
      label: "Duration",
      value: timing(totals.durationP50),
      note: `median, 95% within ${timing(totals.durationP95)}`,
    },
    {
      label: "First token",
      value: timing(totals.firstTokenP50),
      note: "median of streamed calls",
    },
  ];
}
