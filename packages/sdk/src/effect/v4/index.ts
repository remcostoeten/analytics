import { createAnalytics } from "@spoar/sdk";
import type { AnalyticsConfig } from "@spoar/sdk";
import { Cause, Context, Effect, Layer } from "effect-v4";

import { browserMethods } from "../methods";
import type { AnalyticsMethods } from "../methods";
import { settle } from "./settle";

export type AnalyticsService = AnalyticsMethods<Effect.Effect<void>>;

export type Analytics = AnalyticsService;

export const Analytics = Context.Service<Analytics>("@spoar/Analytics");

/**
 * @name AnalyticsLive
 * @description An Effect 4 `Layer` that creates the browser client from `config` and provides it
 * as the `Analytics` service. When the layer's scope closes it flushes the queue and stops the
 * client's plugins.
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
  return Layer.effect(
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
  return Effect.tapCause(effect, (cause) =>
    Analytics.use((analytics) =>
      Effect.forEach(
        cause.reasons.filter(Cause.isDieReason),
        (reason) => analytics.captureException(reason.defect),
        { discard: true },
      ),
    ),
  );
}
