import { writeFileSync } from "node:fs";
import { join } from "node:path";

type Cost = { input: number; output: number; cache_read?: number; cache_write?: number };
type Tier = Cost & { tier: { type: string; size: number } };
type Model = { cost?: Cost & { tiers?: Tier[] } };
type Catalog = { [provider: string]: { models: { [id: string]: Model } } };

const source = "https://models.dev/api.json";
const target = join(import.meta.dir, "..", "packages", "engine", "src", "llm", "prices.json");
const providers = ["openai", "anthropic", "google", "mistral", "xai", "deepseek", "groq", "cohere"];

function price(cost: Cost) {
  return {
    input: cost.input,
    output: cost.output,
    cacheRead: cost.cache_read ?? cost.input,
    cacheWrite: cost.cache_write ?? cost.input,
  };
}

const response = await fetch(source);
if (!response.ok) throw new Error(`${source} answered ${response.status}`);
const catalog = (await response.json()) as Catalog;
const prices = providers.map((provider) => {
  const models = Object.entries(catalog[provider]?.models ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([id, { cost }]) => {
      if (!cost) return [];
      const tiers = (cost.tiers ?? [])
        .filter((entry) => entry.tier.type === "context")
        .map((entry) => ({ above: entry.tier.size, ...price(entry) }));
      return [[id, { ...price(cost), tiers }]];
    });
  return [provider, Object.fromEntries(models)];
});
writeFileSync(target, `${JSON.stringify(Object.fromEntries(prices), null, 2)}\n`);
console.log(`Wrote ${prices.length} providers to ${target}`);
