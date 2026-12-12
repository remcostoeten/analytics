import { LlmGenerationProps, maxProps } from "@spoar/contract";
import type { WireEvent } from "@spoar/contract";
import { Value } from "@sinclair/typebox/value";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import type { Authorized } from "../authorize";
import { engineError } from "../errors";
import type { EngineError } from "../errors";
import { generationCost } from "./cost";

export const llmEvent = "llm_generation";

type Access = Pick<Authorized, "trusted" | "llmEnabled">;

function refuse(code: "FORBIDDEN" | "VALIDATION_FAILED", message: string, index: number) {
  return err({ ...engineError(code, message), details: { index } });
}

/**
 * @name admitGeneration
 * @description Lets every event through except `llm_generation`, which needs the secret key, the
 * project's `llmEnabled` switch and valid props. Its cost is worked out here and stored as
 * `costUsd`, replacing any value the sender gave, so a later price change leaves past spend alone.
 * A model without a known price gets no `costUsd`.
 *
 * @example
 * const admitted = admitGeneration(event, 0, { trusted: true, llmEnabled: true });
 */
export function admitGeneration(
  event: WireEvent,
  index: number,
  access: Access,
): Result<WireEvent, EngineError> {
  if (event.name !== llmEvent) return ok(event);
  if (!access.trusted) return refuse("FORBIDDEN", "LLM calls need the secret key", index);
  if (!access.llmEnabled)
    return refuse("FORBIDDEN", "LLM observability is off for this project", index);
  const props = Object.fromEntries(
    Object.entries(event.props).filter(([key]) => key !== "costUsd"),
  );
  if (!Value.Check(LlmGenerationProps, props)) {
    const [first] = Value.Errors(LlmGenerationProps, props);
    const field = first ? `${first.path.replaceAll("/", ".")}: ${first.message}` : " are not valid";
    return refuse("VALIDATION_FAILED", `events[${index}].props${field}`, index);
  }
  const costUsd = generationCost(props);
  if (costUsd === null) return ok({ ...event, props });
  if (Object.keys(props).length >= maxProps)
    return refuse("VALIDATION_FAILED", `events[${index}].props: no room for costUsd`, index);
  return ok({ ...event, props: { ...props, costUsd } });
}
