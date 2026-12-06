import { createAnalytics } from "@spoar/sdk";
import type { Analytics as Client, AnalyticsConfig, Props } from "@spoar/sdk";
import { Cause, Context, Effect, Layer } from "effect";

import { settle } from "./settle";

export type AnalyticsService = {
  track: (name: string, props?: Props) => Effect.Effect<void>;
  identify: (userId: string, traits?: Props) => Effect.Effect<void>;
  captureException: (error: unknown, tags?: Props) => Effect.Effect<void>;
  flush: () => Effect.Effect<void>;
};

export type Analytics = AnalyticsService;

export const Analytics = Context.GenericTag<Analytics, AnalyticsService>("@spoar/Analytics");

function browserService(client: Client): AnalyticsService {
  return {
    track: (name, props) =>
      settle("track", async () => {
        client.track(name, props);
        return null;
      }),
    identify: (userId, traits) =>
      settle("identify", async () => {
        client.identify(userId, traits);
        return null;
      }),
    captureException: (error, tags) =>
      settle("captureException", async () => {
        client.captureError(error, tags ? { tags } : {});
        return null;
      }),
    flush: () =>
      settle("flush", async () => {
        const { failed } = await client.flush();
        return failed > 0 ? `${failed} events could not be sent` : null;
      }),
  };
}

/**
 * @name AnalyticsLive
 * @description A scoped `Layer` that creates the browser client from `config` and provides it as
 * the `Analytics` service. When the scope closes it flushes the queue and stops the client's
 * plugins.
 *
 * @example
 * Effect.runFork(program.pipe(Effect.provide(AnalyticsLive({ project, key, plugins: [errors()] }))));
 */
export function AnalyticsLive(config: AnalyticsConfig): Layer.Layer<Analytics> {
  const client = Effect.acquireRelease(
    Effect.sync(() => createAnalytics(config)),
    (created) =>
      settle("shutdown", async () => {
        await created.shutdown();
        return null;
      }),
  );
  return Layer.scoped(Analytics, Effect.map(client, browserService));
}

/**
 * @name reportDefects
 * @description Sends the defects of an effect (thrown exceptions and `Effect.die`, not expected
 * failures from `Effect.fail`) through `captureException` and lets the cause through unchanged.
 *
 * @example
 * const checkout = submitOrder(cart).pipe(reportDefects);
 */
export function reportDefects<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | Analytics> {
  return Effect.tapErrorCause(effect, (cause) =>
    Effect.flatMap(Analytics, (analytics) =>
      Effect.forEach(Cause.defects(cause), (defect) => analytics.captureException(defect), {
        discard: true,
      }),
    ),
  );
}
