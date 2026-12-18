import { errorCatalog } from "@spoar/contract";
import type { ApiError } from "@spoar/contract";
import type { EngineError, Logger } from "@spoar/engine";
import type { Result } from "@spoar/shared/result";
import { Elysia, ValidationError } from "elysia";

import type { Capture } from "./capture";
import { readRequestId } from "./request-id";

type Headers = { [name: string]: unknown };

export type ReplySet = { status?: unknown; headers: Headers };

export type Failure = {
  status: number;
  body: ApiError;
};

type FieldError = { path: string; message: string };

type ValueErrorWithSummary = ValidationError["all"][number];

/**
 * @name failure
 * @description Turns an `EngineError` into the API's error envelope and status from the contract's
 * catalog, with the request id and a docs link. For `RATE_LIMITED` it also sets `Retry-After`.
 *
 * @example
 * const { status, body } = failure(error, set.headers, "https://api.analytics.remcostoeten.nl/v2/openapi");
 */
export function failure(error: EngineError, headers: Headers, docsBase: string): Failure {
  const retryAfter = error.details?.retryAfterSeconds;
  if (error.code === "RATE_LIMITED" && typeof retryAfter === "number") {
    headers["retry-after"] = String(retryAfter);
  }
  return {
    status: errorCatalog[error.code].status,
    body: {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
        requestId: readRequestId(headers),
        docs: `${docsBase}#errors/${error.code}`,
      },
    },
  };
}

/**
 * @name rejectWith
 * @description Builds the reply for a failed route: it sets the status from the error catalog on
 * the response and answers the error envelope with links to `docsBase`.
 *
 * @example
 * const reject = rejectWith(docsBase);
 * return listed.ok ? { data: listed.value } : reject(listed.error, set);
 */
export function rejectWith(docsBase: string) {
  return (error: EngineError, set: ReplySet) => {
    const failed = failure(error, set.headers, docsBase);
    set.status = failed.status;
    return failed.body;
  };
}

/**
 * @name replyWith
 * @description Builds the reply for a route's `Result`: the value when it succeeded, otherwise the
 * error envelope with the status from the error catalog, as `rejectWith` answers it.
 *
 * @example
 * const reply = replyWith(docsBase);
 * return reply(await listSaved(store), set);
 */
export function replyWith(docsBase: string) {
  const reject = rejectWith(docsBase);
  return <Value>(result: Result<Value, EngineError>, set: ReplySet) =>
    result.ok ? result.value : reject(result.error, set);
}

function closestVariant(item: ValueErrorWithSummary): FieldError[] {
  const variants = "errors" in item ? item.errors.map((variant) => [...variant]) : [];
  const [closest] = [...variants].sort((a, b) => a.length - b.length);
  const tied = variants.filter((variant) => variant.length === closest?.length).length > 1;
  if (!closest || closest.length === 0 || tied) return [];
  return closest.map((field) => ({ path: field.path, message: field.message }));
}

function fields(error: unknown): FieldError[] {
  if (!(error instanceof ValidationError)) return [];
  return error.all.flatMap((item) => {
    const variant = closestVariant(item);
    if (variant.length > 0) return variant;
    return [
      {
        path: "path" in item ? String(item.path) : "",
        message: item.summary ?? ("message" in item ? String(item.message) : "is invalid"),
      },
    ];
  });
}

function describe(error: unknown) {
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}

/**
 * @name errorHandler
 * @description Maps Elysia's own errors to the error envelope: a failed schema to
 * `VALIDATION_FAILED` with each field, unreadable JSON to `VALIDATION_FAILED`, an unknown route
 * to `NOT_FOUND`, and anything thrown to `INTERNAL`, logged with its stack. A thrown `status()`
 * is a deliberate response and passes through unchanged. The message of an
 * `INTERNAL` never includes internals; with `capture` it is also recorded as an error event.
 *
 * @example
 * new Elysia().use(errorHandler({ docsBase, logger: (requestId) => jsonLogger(console.log, { requestId }) }));
 */
export function errorHandler(options: {
  docsBase: string;
  logger: (requestId: string) => Logger;
  capture?: Capture;
}) {
  const reject = rejectWith(options.docsBase);
  return new Elysia({ name: "error-handler" }).onError(
    { as: "global" },
    async ({ code, error, set, request }) => {
      if (typeof code === "number") return;
      const engineError: EngineError =
        code === "VALIDATION"
          ? {
              code: "VALIDATION_FAILED",
              message: "The request does not match the schema",
              details: { fields: fields(error) },
            }
          : code === "PARSE"
            ? { code: "VALIDATION_FAILED", message: "The body is not valid JSON" }
            : code === "NOT_FOUND"
              ? { code: "NOT_FOUND", message: "No route matches this path" }
              : { code: "INTERNAL", message: "Internal error" };
      if (engineError.code === "INTERNAL") {
        options.logger(readRequestId(set.headers)).error("request failed", {
          method: request.method,
          path: new URL(request.url).pathname,
          code: String(code),
          stack: describe(error),
        });
        await options.capture?.(error, request, readRequestId(set.headers));
      }
      return reject(engineError, set);
    },
  );
}
