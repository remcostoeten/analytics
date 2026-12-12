import type { LlmUsage } from "@spoar/contract";

import { basePath, toQuery } from "../scope";
import type { ClientResult, ScopeState, Send } from "../types";

export type LlmReads = { llm: () => ClientResult<LlmUsage> };

/**
 * @name llmReads
 * @description The LLM cost read of a project scope: totals, days, models and features for the
 * scope's range, 30 days when it sets none. It takes only the range and needs access to the project.
 *
 * @example
 * await llmReads(send, { project: "skriuw", period: "30d", filter: {} }).llm();
 */
export function llmReads(send: Send, state: ScopeState): LlmReads {
  const { from, to, period } = toQuery({ ...state, filter: {} });
  return {
    llm: () =>
      send.json<LlmUsage>({
        method: "GET",
        path: `${basePath(state)}/llm`,
        query: { from, to, period },
      }),
  };
}
