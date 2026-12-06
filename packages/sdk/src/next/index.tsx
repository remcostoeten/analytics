import { lazy, Suspense, useEffect } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";

import { browserRelease } from "../core/release";
import { computeRoute } from "../react/route";
import { useAnalytics } from "../react/use-analytics";
import { useRoutePageviews } from "../react/use-route-pageviews";
import type { DebugConsole } from "./debug-console";

const Gate = lazy(() => import("./debug-console"));

type Props = {
  debugConsole?: DebugConsole;
};

function Tracker() {
  const analytics = useAnalytics();
  useEffect(() => {
    const release = browserRelease();
    if (!release) return;
    return analytics.use({
      name: "release",
      setup: (client) =>
        client.beforeSend((event) =>
          event.context?.release ? event : { ...event, context: { ...event.context, release } },
        ),
    });
  }, [analytics]);
  const pathname = usePathname();
  const params = useParams();
  const search = useSearchParams();
  const ready = pathname !== null;
  useRoutePageviews(
    ready ? `${pathname}?${search}` : null,
    ready ? computeRoute(pathname, params) : null,
  );
  return null;
}

/**
 * @name Analytics
 * @description The Next.js adapter: sends a pageview on every navigation, including a change of
 * only the query string, with the route template, such as `/blog/[slug]`, computed from
 * `usePathname` and `useParams`. It wraps itself in `Suspense` because `useSearchParams` needs a
 * boundary, so static pages keep rendering on the server. Place it inside `AnalyticsProvider` and
 * create the client with `pageviews: false`. When the client has no `release`, it fills one from
 * `NEXT_PUBLIC_SPOAR_RELEASE` or `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`. `debugConsole` lazily loads a small gate that lets
 * project admins open the debug console with Ctrl+Shift+K once the project's `debugConsole` switch
 * is on; visitors never download the console or send a request for it.
 *
 * @example
 * <AnalyticsProvider client={analytics}><Analytics debugConsole />{children}</AnalyticsProvider>
 */
export function Analytics({ debugConsole = false }: Props) {
  return (
    <>
      <Suspense fallback={null}>
        <Tracker />
      </Suspense>
      {debugConsole ? (
        <Suspense fallback={null}>
          <Gate option={debugConsole} />
        </Suspense>
      ) : null}
    </>
  );
}
export type { DebugConsole } from "./debug-console";
