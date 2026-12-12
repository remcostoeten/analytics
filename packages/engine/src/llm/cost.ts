import type { LlmGenerationProps } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import catalog from "./prices.json";

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
type ModelPrice = Price & { tiers: (Price & { above: number })[] };
type Prices = { [provider: string]: { [model: string]: ModelPrice } };

const prices: Prices = catalog;
const perMillion = 1_000_000;
// A release date at the end of a model id, such as -20251001 or -2025-10-01.
const dated = /-(\d{8}|\d{4}-\d{2}-\d{2})$/;

/**
 * @name modelPrice
 * @description The list price of a model in US dollars per million tokens, from the provider and
 * model id the AI SDK reports. A gateway id such as `anthropic/claude-haiku-5-5` names its own
 * provider, and a dated id falls back to the undated one. Null when the table has no price, never a
 * guess from another provider.
 *
 * @example
 * modelPrice("anthropic.messages", "claude-haiku-5-5")?.output;
 */
export function modelPrice(provider: string, model: string): Nullable<ModelPrice> {
  const slash = model.indexOf("/");
  const id = slash === -1 ? model : model.slice(slash + 1);
  const named = slash === -1 ? provider.split(/[.-]/) : [model.slice(0, slash)];
  for (const name of named) {
    const models = Object.hasOwn(prices, name) ? prices[name] : undefined;
    const key = [id, id.replace(dated, "")].find((entry) => models && Object.hasOwn(models, entry));
    if (models && key) return models[key] ?? null;
  }
  return null;
}

/**
 * @name generationCost
 * @description What one model call cost in US dollars: uncached input, cache reads, cache writes
 * and output at the model's price, at the tier of its input size. Null without a known price or
 * token counts.
 *
 * @example
 * generationCost({ provider: "anthropic.messages", model: "claude-haiku-5-5", status: "ok", durationMs: 830, inputTokens: 1200, outputTokens: 240 });
 */
export function generationCost(call: LlmGenerationProps): Nullable<number> {
  const { inputTokens, outputTokens, cachedTokens = 0, cacheWriteTokens = 0 } = call;
  const listed = modelPrice(call.provider, call.model);
  if (!listed || inputTokens === undefined || outputTokens === undefined) return null;
  const tiers = listed.tiers.filter((tier) => inputTokens > tier.above);
  const price: Price = tiers.sort((left, right) => right.above - left.above)[0] ?? listed;
  const uncached = Math.max(0, inputTokens - cachedTokens - cacheWriteTokens);
  const total =
    uncached * price.input +
    cachedTokens * price.cacheRead +
    cacheWriteTokens * price.cacheWrite +
    outputTokens * price.output;
  return total / perMillion;
}
