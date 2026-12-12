import type { LlmUsage } from "@spoar/contract";
import type { EngineError, LlmStore } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { readRange } from "../reads/params";

/**
 * @name readLlmUsage
 * @description A project's LLM usage for the range in the query, the last 30 days without one.
 *
 * @example
 * await readLlmUsage(store, "docs", new URLSearchParams({ period: "7d" }), new Date());
 */
export async function readLlmUsage(
  store: LlmStore,
  projectId: ProjectID,
  params: URLSearchParams,
  now: Date,
): Promise<Result<LlmUsage, EngineError>> {
  const range = readRange(params, now);
  if (!range.ok) return range;
  const { from, to } = range.value;
  const usage = await store.usage({ projectId, from, to });
  if (!usage.ok) return usage;
  return ok({ data: usage.value, range: { from: from.toISOString(), to: to.toISOString() } });
}
