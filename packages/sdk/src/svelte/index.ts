import { createAnalytics } from "@spoar/sdk";
import type { Analytics, AnalyticsConfig, EventMap } from "@spoar/sdk";
import { getContext, setContext } from "svelte";

import { noopClient } from "../react/noop-client";

type ClientError = { error: unknown; status: number; message: string };

const key = Symbol("spoar");
let current: Analytics = noopClient;

// A group segment such as `/(app)`, or a param in single or double brackets with an optional `=matcher`.
const routeIdPart = /\/\([^/()]*\)|\[\[?(\.\.\.)?(\w+)(?:=\w+)?\]\]?/g;

/**
 * @name setAnalytics
 * @description Creates the client from `config` and puts it in Svelte context for
 * `getAnalytics`. Call it once while the root component, such as the root `+layout.svelte`,
 * initialises. It also becomes the client `handleClientError` reports to.
 *
 * @example
 * const analytics = setAnalytics<Events>({ project, key, plugins: [errors()] });
 */
export function setAnalytics<Events extends EventMap = EventMap>(
  config: AnalyticsConfig,
): Analytics<Events> {
  const client = createAnalytics(config);
  setContext(key, client);
  current = client;
  return client;
}

/**
 * @name getAnalytics
 * @description The client from `setAnalytics`, typed with the app's `Events`. Outside a component
 * below `setAnalytics`, or outside component initialisation, it returns a client that does nothing.
 *
 * @example
 * const analytics = getAnalytics<Events>();
 * analytics.track("signup", { plan: "pro" });
 */
export function getAnalytics<Events extends EventMap = EventMap>(): Analytics<Events> {
  try {
    return getContext<Analytics<Events> | undefined>(key) ?? noopClient;
  } catch {
    return noopClient;
  }
}

/**
 * @name kitRoute
 * @description Turns a SvelteKit route id into the SDK's route template: group segments such as
 * `(app)` are dropped, optional `[[lang]]` becomes `[lang]`, and matchers such as `[id=integer]`
 * lose the matcher. A null id, for a page no route matched, stays null.
 *
 * @example
 * kitRoute("/(app)/blog/[slug=word]"); // "/blog/[slug]"
 */
export function kitRoute(id: string | null): string | null {
  if (id === null) return null;
  const route = id.replace(
    routeIdPart,
    (_match, dots: string | undefined, name: string | undefined) =>
      name ? `[${dots ?? ""}${name}]` : "",
  );
  return route || "/";
}

/**
 * @name handleClientError
 * @description A SvelteKit `handleError` hook for `hooks.client.ts`: records the error with
 * `captureError` on the client from `setAnalytics`, tagged with the status, and returns the message
 * Kit shows on the error page. A 404 is not recorded.
 *
 * @example
 * export const handleError = handleClientError;
 */
export function handleClientError(input: ClientError): { message: string } {
  if (input.status !== 404) current.captureError(input.error, { tags: { status: input.status } });
  return { message: input.message };
}
