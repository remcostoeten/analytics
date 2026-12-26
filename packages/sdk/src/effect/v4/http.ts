import { createProxy } from "@spoar/sdk/proxy";
import type { ProxyConfig } from "@spoar/sdk/proxy";
import { Effect } from "effect-v4";
import { HttpServerRequest, HttpServerResponse } from "effect-v4/http";

/**
 * @name proxyHandler
 * @description `createProxy` from `@spoar/sdk/proxy` as an Effect 4 route handler: it turns the
 * `HttpServerRequest` from `effect/http` into a web `Request`, forwards it, and returns the answer
 * as an `HttpServerResponse`. A body that cannot be read gets a 400.
 *
 * @example
 * HttpRouter.add("POST", "/_ra", proxyHandler({ secret: env.SPOAR_SECRET }));
 */
export function proxyHandler(
  config: ProxyConfig = {},
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest
> {
  const proxy = createProxy(config);
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const web = yield* HttpServerRequest.toWeb(request);
    const response = yield* Effect.promise(() => proxy(web));
    return HttpServerResponse.fromWeb(response);
  }).pipe(
    Effect.catch(() =>
      Effect.succeed(
        HttpServerResponse.jsonUnsafe(
          { error: { code: "VALIDATION_FAILED", message: "The request body could not be read" } },
          { status: 400 },
        ),
      ),
    ),
  );
}
