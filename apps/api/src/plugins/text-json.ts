import { engineError, invalid } from "@spoar/engine";
import type { EngineError } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import { status } from "elysia";

import { failure } from "./error-handler";
import type { ReplySet } from "./error-handler";

type TextJsonContext = { body: unknown; set: ReplySet };

/**
 * @name readJson
 * @description Reads a raw request body: over `maxBytes` is `PAYLOAD_TOO_LARGE`, text that is not
 * JSON is `VALIDATION_FAILED`, and anything else is the parsed value for the schema to check.
 *
 * @example
 * readJson('{"v":1}', 60 * 1024); // ok({ v: 1 })
 */
function readJson(text: string, maxBytes: number): Result<unknown, EngineError> {
  if (new TextEncoder().encode(text).length > maxBytes) {
    return err(engineError("PAYLOAD_TOO_LARGE", `The body is over ${maxBytes / 1024} KB`));
  }
  try {
    return ok(JSON.parse(text));
  } catch {
    return invalid("The body is not valid JSON");
  }
}

/**
 * @name textJson
 * @description An Elysia `transform` for a route with `parse: "text"`: it reads the text body as
 * JSON with `readJson`, so browsers can send `text/plain` and skip the preflight. A body that is
 * too large answers 413 and one that is not JSON 400, both with the error envelope.
 *
 * @example
 * app.post("/events", handler, { parse: "text", transform: textJson(maxBodyBytes, docsBase) });
 */
export function textJson(maxBytes: number, docsBase: string) {
  return (context: TextJsonContext) => {
    const raw = context.body;
    if (typeof raw !== "string") return;
    const read = readJson(raw, maxBytes);
    if (read.ok) {
      Object.assign(context, { body: read.value });
      return;
    }
    const failed = failure(read.error, context.set.headers, docsBase);
    // Transform cannot return a response; a thrown status is Elysia's documented early exit.
    throw read.error.code === "PAYLOAD_TOO_LARGE"
      ? status(413, failed.body)
      : status(400, failed.body);
  };
}
