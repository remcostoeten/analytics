import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { Range } from "./common";
import { nullable, oneOf } from "./schema";
import usage from "../fixtures/LlmUsage/valid/two-models.json";

const Tokens = Type.Integer({ minimum: 0 });
const Millis = Type.Number({ minimum: 0 });

export const LlmStatus = oneOf(["ok", "error"]);
export type LlmStatus = Static<typeof LlmStatus>;

export const LlmGenerationProps = Type.Object(
  {
    provider: Type.String({ minLength: 1, description: "Such as `anthropic.messages`." }),
    model: Type.String({ minLength: 1, description: "The model id the provider answered with." }),
    status: LlmStatus,
    durationMs: Millis,
    feature: Type.Optional(Type.String({ description: "Your label for what the call is for." })),
    finishReason: Type.Optional(Type.String()),
    inputTokens: Type.Optional(Tokens),
    outputTokens: Type.Optional(Tokens),
    cachedTokens: Type.Optional(Tokens),
    cacheWriteTokens: Type.Optional(Tokens),
    reasoningTokens: Type.Optional(Tokens),
    firstTokenMs: Type.Optional(Millis),
    errorType: Type.Optional(Type.String({ description: "The error's name, never its text." })),
    tools: Type.Optional(Type.String({ description: "Tool names the model called." })),
    trace: Type.Optional(Type.String({ description: "Groups the calls of one task." })),
  },
  { description: "The props of an `llm_generation` event. Ingest adds `costUsd`." },
);
export type LlmGenerationProps = Static<typeof LlmGenerationProps>;

const Cost = Type.Number({
  minimum: 0,
  description: "US dollars, from the price of the model when each call was recorded.",
});
const Calls = Type.Integer({ minimum: 0 });

const LlmTotals = Type.Object({
  calls: Calls,
  errors: Type.Integer({ minimum: 0, description: "Calls that failed." }),
  costUsd: Cost,
  unpricedCalls: Type.Integer({
    minimum: 0,
    description: "Successful calls without a known price, which `costUsd` leaves out.",
  }),
  inputTokens: Tokens,
  outputTokens: Tokens,
  cachedTokens: Type.Integer({ minimum: 0, description: "Input tokens read from the cache." }),
  durationP50: nullable(Type.Number({ description: "Median call duration in milliseconds." })),
  durationP95: nullable(Type.Number({ description: "95th percentile duration in milliseconds." })),
  firstTokenP50: nullable(
    Type.Number({ description: "Median time to the first token of streamed calls." }),
  ),
});
export type LlmTotals = Static<typeof LlmTotals>;

export const LlmGroup = Type.Object({
  ...LlmTotals.properties,
  name: nullable(Type.String({ description: "Null for calls without this label." })),
});
export type LlmGroup = Static<typeof LlmGroup>;

export const LlmUsage = Type.Object(
  {
    data: Type.Object({
      totals: LlmTotals,
      days: Type.Array(Type.Object({ bucket: Type.String(), calls: Calls, costUsd: Cost }), {
        description: "One entry per UTC day in the range, including days without calls.",
      }),
      models: Type.Array(LlmGroup, { description: "The 50 most expensive models." }),
      features: Type.Array(LlmGroup, { description: "The 50 most expensive features." }),
    }),
    range: Range,
  },
  { examples: [usage] },
);
export type LlmUsage = Static<typeof LlmUsage>;
