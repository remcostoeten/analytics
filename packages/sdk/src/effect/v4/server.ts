import { createServerAnalytics } from "@spoar/sdk/server";
import type { ServerConfig } from "@spoar/sdk/server";
import { Effect, Layer } from "effect-v4";

import { problem, serverMethods } from "../methods";
import { Analytics } from "./index";
import { settle } from "./settle";

/**
 * @name ServerAnalyticsLive
 * @description An Effect 4 `Layer` that provides the `Analytics` service over
 * `createServerAnalytics` from `@spoar/sdk/server`, and flushes the queue when the scope closes.
 *
 * @example
 * const main = program.pipe(Effect.provide(ServerAnalyticsLive({ secret: env.SPOAR_SECRET })));
 */
export function ServerAnalyticsLive(config: ServerConfig): Layer.Layer<Analytics> {
  const client = Effect.acquireRelease(
    Effect.sync(() => createServerAnalytics(config)),
    (created) => settle("shutdown", async () => problem(await created.shutdown())),
  );
  return Layer.effect(
    Analytics,
    Effect.map(client, (created) => serverMethods(created, settle)),
  );
}
