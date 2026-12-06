import { useCurrentMatches, useLocation } from "@solidjs/router";
import { createEffect, on } from "solid-js";

import { patternRoute } from "../adapters/route-pattern";
import { useAnalytics } from "./index";

/**
 * @name useRoutePageviews
 * @description Sends a pageview whenever the path or query changes under `@solidjs/router`, with
 * the matched route's pattern as the route template, so `/blog/:slug` is reported as
 * `/blog/[slug]`. Call it in the router's `root` component, and create the client with
 * `pageviews: false`, since the default plugin stops once a route is set.
 *
 * @example
 * function Root(props: RouteSectionProps) {
 *   useRoutePageviews();
 *   return props.children;
 * }
 */
export function useRoutePageviews() {
  const analytics = useAnalytics();
  const location = useLocation();
  const matches = useCurrentMatches();
  createEffect(
    on(
      () => location.pathname + location.search,
      () => {
        const match = matches().at(-1);
        analytics.route(match ? patternRoute(match.route.pattern) : null);
        analytics.page();
      },
    ),
  );
}
