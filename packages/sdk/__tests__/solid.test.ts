import { afterEach, describe, expect, test } from "bun:test";

import { createMemoryHistory, MemoryRouter, Route, useNavigate } from "@solidjs/router";
import type { RouteSectionProps } from "@solidjs/router";
import { createComponent, ErrorBoundary } from "solid-js";
import type { JSX } from "solid-js";
import { render } from "solid-js/web";

import type { Analytics, Transport } from "../src/core/types";
import { AnalyticsProvider, useAnalytics, useReportError } from "../src/solid/index";
import { useRoutePageviews } from "../src/solid/router";
import { fresh, recorder, sent } from "./helpers";

const config = {
  project: "remcostoeten.nl",
  key: "pk_test",
  endpoint: "https://api.example.test/v2/events",
  mode: "production",
  pageviews: false,
} as const;

const mounted: (() => void)[] = [];

function mount(view: () => JSX.Element) {
  const container = document.createElement("div");
  document.body.append(container);
  const dispose = render(view, container);
  mounted.push(() => {
    dispose();
    container.remove();
  });
  return container;
}

function provide(transport: Transport, children: () => JSX.Element) {
  return createComponent(AnalyticsProvider, {
    config: { ...config, transport },
    get children() {
      return children();
    },
  });
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  fresh();
});

describe("solid", () => {
  test("useAnalytics gives the provider's client", async () => {
    const transport = recorder();
    const clients: Analytics[] = [];
    mount(() =>
      provide(transport, () => {
        const analytics = useAnalytics<{ signup: { plan: string } }>();
        analytics.track("signup", { plan: "pro" });
        clients.push(analytics);
        return null;
      }),
    );
    await clients[0]?.flush();
    expect(sent(transport).map((event) => [event.name, event.props])).toEqual([
      ["signup", { plan: "pro" }],
    ]);
  });

  test("useAnalytics is a noop outside a provider", async () => {
    const clients: Analytics[] = [];
    mount(() => {
      clients.push(useAnalytics());
      return null;
    });
    expect(clients[0]?.status().endpoint).toBe("");
    expect(await useAnalytics().flush()).toEqual({ accepted: 0, duplicates: 0, failed: 0 });
  });

  test("unmounting the provider flushes the queue", async () => {
    const transport = recorder();
    mount(() =>
      provide(transport, () => {
        useAnalytics().track("signup");
        return null;
      }),
    );
    mounted.splice(0).forEach((unmount) => unmount());
    await Promise.resolve();
    expect(sent(transport).map((event) => event.name)).toEqual(["signup"]);
  });

  test("useReportError in an ErrorBoundary fallback records the error", async () => {
    const transport = recorder();
    const clients: Analytics[] = [];
    function Broken(): JSX.Element {
      throw new TypeError("render failed");
    }
    const container = mount(() =>
      provide(transport, () => {
        clients.push(useAnalytics());
        const reportError = useReportError();
        return createComponent(ErrorBoundary, {
          fallback: (error) => {
            reportError(error, { area: "dashboard" });
            return "failed";
          },
          get children() {
            return createComponent(Broken, {});
          },
        });
      }),
    );
    expect(container.textContent).toBe("failed");
    await clients[0]?.flush();
    const [event] = sent(transport);
    expect(event?.name).toBe("error");
    expect(event?.props).toMatchObject({ area: "dashboard" });
  });

  test("useRoutePageviews reports the matched pattern on each navigation", async () => {
    const transport = recorder();
    const history = createMemoryHistory();
    history.set({ value: "/" });
    const navigations: ((to: string) => void)[] = [];
    function Root(props: RouteSectionProps) {
      useRoutePageviews();
      const navigate = useNavigate();
      navigations.push((to) => navigate(to));
      return props.children;
    }
    function Empty() {
      return null;
    }
    mount(() =>
      provide(transport, () =>
        createComponent(MemoryRouter, {
          history,
          root: Root,
          get children() {
            return [
              createComponent(Route, { path: "/", component: Empty }),
              createComponent(Route, { path: "/blog/:slug", component: Empty }),
              createComponent(Route, {
                path: "/docs",
                get children() {
                  return createComponent(Route, { path: "*rest", component: Empty });
                },
              }),
            ];
          },
        }),
      ),
    );
    const [navigate] = navigations;
    navigate?.("/blog/hello-world");
    await Promise.resolve();
    navigate?.("/docs/a/b");
    await Promise.resolve();
    navigate?.("/docs/a/b");
    await Promise.resolve();
    mounted.splice(0).forEach((unmount) => unmount());
    await Promise.resolve();
    const pageviews = sent(transport).filter((event) => event.name === "pageview");
    expect(pageviews.map((event) => event.page.route)).toEqual([
      "/",
      "/blog/[slug]",
      "/docs/[...rest]",
    ]);
  });
});
