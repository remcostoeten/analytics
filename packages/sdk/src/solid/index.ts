import { createAnalytics } from "@spoar/sdk";
import type { Analytics, AnalyticsConfig, EventMap, Props as EventProps } from "@spoar/sdk";
import { createComponent, createContext, onCleanup, useContext } from "solid-js";
import type { JSX } from "solid-js";

import { noopClient } from "../react/noop-client";

type Props = { config: AnalyticsConfig; children?: JSX.Element };

const AnalyticsContext = createContext<Analytics | null>(null);

/**
 * @name AnalyticsProvider
 * @description Creates the client from `config` once and makes it available to `useAnalytics`,
 * `useReportError` and `useRoutePageviews` below it. On unmount it flushes the queue and stops the
 * client's plugins.
 *
 * @example
 * <AnalyticsProvider config={{ project, key, plugins: [errors()] }}><App /></AnalyticsProvider>
 */
export function AnalyticsProvider(props: Props): JSX.Element {
  const client = createAnalytics(props.config);
  onCleanup(() => void client.shutdown());
  return createComponent(AnalyticsContext.Provider, {
    value: client,
    get children() {
      return props.children;
    },
  });
}

/**
 * @name useAnalytics
 * @description The client from the nearest `AnalyticsProvider`, typed with the app's `Events`.
 * Outside a provider it returns a client that does nothing.
 *
 * @example
 * const analytics = useAnalytics<Events>();
 * analytics.track("signup", { plan: "pro" });
 */
export function useAnalytics<Events extends EventMap = EventMap>(): Analytics<Events> {
  return useContext(AnalyticsContext) ?? noopClient;
}

/**
 * @name useReportError
 * @description Returns a `reportError(error, tags?)` function that records an error with
 * `captureError` on the nearest provider's client. Call the hook in a component below the
 * provider and use the function in the `fallback` of Solid's own `ErrorBoundary`.
 *
 * @example
 * const reportError = useReportError();
 * <ErrorBoundary fallback={(error, reset) => { reportError(error); return <Retry onClick={reset} />; }}>
 */
export function useReportError(): (error: unknown, tags?: EventProps) => void {
  const analytics = useAnalytics();
  return (error, tags) => analytics.captureError(error, tags ? { tags } : {});
}
