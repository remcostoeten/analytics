import { createAnalytics } from "@spoar/sdk";
import type { AnalyticsConfig } from "@spoar/sdk";
import { Cause, Context, Effect, Layer } from "effect";

import { browserMethods } from "./methods";
import type { AnalyticsMethods } from "./methods";
import { settle } from "./settle";

export type AnalyticsService = AnalyticsMethods<Effect.Effect<void>>;

export type Analytics = AnalyticsService;

export const Analytics = Context.GenericTag<Analytics, AnalyticsService>("@spoar/Analytics");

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
  return Layer.scoped(
    Analytics,
    Effect.map(client, (created) => browserMethods(created, settle)),
  );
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
