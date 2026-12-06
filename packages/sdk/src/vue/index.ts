import { createAnalytics } from "@spoar/sdk";
import type { Analytics, AnalyticsConfig, EventMap } from "@spoar/sdk";
import { hasInjectionContext, inject } from "vue";
import type { InjectionKey, Plugin } from "vue";

import { patternRoute } from "../adapters/route-pattern";
import { noopClient } from "../react/noop-client";

type Location = { matched: { path: string }[] };

type Router = {
  afterEach: (guard: (to: Location, from: Location, failure?: Error | void) => void) => () => void;
};

export const analyticsKey: InjectionKey<Analytics> = Symbol("spoar");

/**
 * @name createSpoar
 * @description A Vue plugin that creates the client from `config` when installed, provides it to
 * `useAnalytics`, and reports component errors through `app.config.errorHandler` (after any handler
 * already set, with the component name and Vue's error info as tags).
 *
 * @example
 * createApp(App).use(createSpoar({ project, key, plugins: [errors()] })).mount("#app");
 */
export function createSpoar(config: AnalyticsConfig): Plugin {
  return {
    install: (app) => {
      const client = createAnalytics(config);
      app.provide(analyticsKey, client);
      const previous = app.config.errorHandler;
      app.config.errorHandler = (error, instance, info) => {
        if (previous) previous(error, instance, info);
        else console.error(error);
        const options = instance?.$options;
        client.captureError(error, {
          tags: { component: options?.name ?? options?.__name ?? "anonymous", info },
        });
      };
    },
  };
}

/**
 * @name useAnalytics
 * @description The client provided by `createSpoar`, typed with the app's `Events`. Outside the
 * plugin, or outside `setup`, it returns a client that does nothing.
 *
 * @example
 * const analytics = useAnalytics<Events>();
 * analytics.track("signup", { plan: "pro" });
 */
export function useAnalytics<Events extends EventMap = EventMap>(): Analytics<Events> {
  const client = hasInjectionContext() ? inject(analyticsKey, null) : null;
  return client ?? noopClient;
}

/**
 * @name trackRouter
 * @description A Vue plugin, installed after `createSpoar`, that sends a pageview after each
 * successful Vue Router navigation with the matched record's path as the route template, so
 * `/blog/:slug` is reported as `/blog/[slug]`. Create the client with `pageviews: false`, since
 * the default plugin stops once a route is set.
 *
 * @example
 * app.use(createSpoar({ ...config, pageviews: false })).use(trackRouter(router));
 */
export function trackRouter(router: Router): Plugin {
  return {
    install: (app) => {
      const client = app.runWithContext(() => inject(analyticsKey, noopClient));
      router.afterEach((to, _from, failure) => {
        if (failure) return;
        const record = to.matched.at(-1);
        client.route(record ? patternRoute(record.path) : null);
        client.page();
      });
    },
  };
}
