import type { Analytics as Client, Props } from "@spoar/sdk";
import type { ServerAnalytics, ServerResult } from "@spoar/sdk/server";
import type { Nullable } from "@spoar/shared/semantic";

export type Settle<Run> = (label: string, run: () => Promise<Nullable<string>>) => Run;

export type AnalyticsMethods<Run> = {
  track: (name: string, props?: Props) => Run;
  identify: (userId: string, traits?: Props) => Run;
  captureException: (error: unknown, tags?: Props) => Run;
  flush: () => Run;
};

/**
 * @name browserMethods
 * @description The `Analytics` service methods over the browser client, each run through `settle`
 * so the Effect 3 and Effect 4 entries share everything but the Effect calls.
 *
 * @example
 * const service = browserMethods(createAnalytics(config), settle);
 */
export function browserMethods<Run>(client: Client, settle: Settle<Run>): AnalyticsMethods<Run> {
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
 * @name problem
 * @description The message of a failed server result, or null when it succeeded.
 *
 * @example
 * problem(await client.flush());
 */
export function problem(result: ServerResult): Nullable<string> {
  return result.ok ? null : result.error.message;
}

/**
 * @name serverMethods
 * @description The `Analytics` service methods over `createServerAnalytics`, each run through
 * `settle`.
 *
 * @example
 * const service = serverMethods(createServerAnalytics(config), settle);
 */
export function serverMethods<Run>(
  client: ServerAnalytics,
  settle: Settle<Run>,
): AnalyticsMethods<Run> {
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
