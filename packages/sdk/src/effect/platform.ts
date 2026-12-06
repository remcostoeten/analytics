import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { createProxy } from "@spoar/sdk/proxy";
import type { ProxyConfig } from "@spoar/sdk/proxy";
import { Effect } from "effect";

/**
 * @name proxyHandler
 * @description `createProxy` from `@spoar/sdk/proxy` as an `@effect/platform` route handler: it
 * turns the `HttpServerRequest` into a web `Request`, forwards it, and returns the answer as an
 * `HttpServerResponse`. A body that cannot be read gets a 400.
 *
 * @example
 * HttpRouter.empty.pipe(HttpRouter.post("/_ra", proxyHandler({ secret: env.SPOAR_SECRET })));
 */
export function proxyHandler(
  config: ProxyConfig = {},
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest
> {
  const proxy = createProxy(config);
  return HttpServerRequest.HttpServerRequest.pipe(
    Effect.flatMap((request) => HttpServerRequest.toWeb(request)),
    Effect.flatMap((request) => Effect.promise(() => proxy(request))),
    Effect.map((response) => HttpServerResponse.fromWeb(response)),
    Effect.catchTag("RequestError", () =>
      HttpServerResponse.json(
        { error: { code: "VALIDATION_FAILED", message: "The request body could not be read" } },
        { status: 400 },
      ).pipe(Effect.orDie),
    ),
  );
}
