import type { ErrorCode, ErrorDetails } from "@spoar/contract";
import { err } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

export type EngineError = {
  code: ErrorCode;
  message: string;
  details?: ErrorDetails;
  cause?: Error;
};

export type EngineReply<Value> = Promise<Result<Value, EngineError>>;

/**
 * @name engineError
 * @description Builds an `EngineError` for a stage, signal, enricher or adapter to return in a
 * failed `Result`. The code comes from the contract's error catalog.
 *
 * @example
 * return err(engineError("VALIDATION_FAILED", "events[0].name is empty"));
 */
export function engineError(code: ErrorCode, message: string): EngineError {
  return { code, message };
}

/**
 * @name invalid
 * @description A failed `Result` with a `VALIDATION_FAILED` error. With a `path`, the error also
 * names the failed field in `details.fields`, as the API reference describes.
 *
 * @example
 * return invalid("endDate must not be before date", "/endDate");
 */
export function invalid<Value = never>(message: string, path?: string): Result<Value, EngineError> {
  if (path === undefined) return err(engineError("VALIDATION_FAILED", message));
  return err({ code: "VALIDATION_FAILED", message, details: { fields: [{ path, message }] } });
}

/**
 * @name messageOf
 * @description The message of a thrown value, or the value as text when it is not an `Error`.
 *
 * @example
 * messageOf(new Error("timeout")); // "timeout"
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
