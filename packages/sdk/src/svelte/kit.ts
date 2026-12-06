import { afterNavigate } from "$app/navigation";

import { getAnalytics, kitRoute } from "./index";

/**
 * @name trackKitNavigation
 * @description Sends a pageview after the first render and after every SvelteKit navigation, with
 * the route id as the route template, so `/blog/[slug]` is reported for every post. Call it in the
 * root `+layout.svelte` after `setAnalytics`, and create the client with `pageviews: false`.
 *
 * @example
 * setAnalytics({ ...config, pageviews: false });
 * trackKitNavigation();
 */
export function trackKitNavigation() {
  const analytics = getAnalytics();
  afterNavigate((navigation) => {
    analytics.route(kitRoute(navigation.to?.route.id ?? null));
    analytics.page();
  });
}
