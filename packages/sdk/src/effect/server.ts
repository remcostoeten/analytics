import { createServerAnalytics } from "@spoar/sdk/server";
import type { ServerAnalytics, ServerConfig, ServerResult } from "@spoar/sdk/server";
import { Effect, Layer } from "effect";

import { Analytics } from "./index";
import type { AnalyticsService } from "./index";
import { settle } from "./settle";

function problem(result: ServerResult) {
  return result.ok ? null : result.error.message;
}

function serverService(client: ServerAnalytics): AnalyticsService {
  return {
    track: (name, props) => settle("track", async () => problem(await client.track(name, props))),
    identify: (userId, traits) =>
      settle("identify", async () => problem(await client.identify(userId, traits))),
    captureException: (error, tags) =>
      settle("captureException", async () =>
        problem(await client.captureError(error, tags ? { tags } : {})),
      ),
    flush: () => settle("flush", async () => problem(await client.flush())),
  };
}

/**
 * @name ServerAnalyticsLive
 * @description A scoped `Layer` that provides the `Analytics` service over `createServerAnalytics`
 * from `@spoar/sdk/server`, and flushes the queue when the scope closes.
 *
 * @example
 * const main = program.pipe(Effect.provide(ServerAnalyticsLive({ secret: env.SPOAR_SECRET })));
 */
export function ServerAnalyticsLive(config: ServerConfig): Layer.Layer<Analytics> {
  const client = Effect.acquireRelease(
    Effect.sync(() => createServerAnalytics(config)),
    (created) => settle("shutdown", async () => problem(await created.shutdown())),
  );
  return Layer.scoped(Analytics, Effect.map(client, serverService));
}
