import { afterEach, describe, expect, test } from "bun:test";

import { createApp, defineComponent, h, nextTick } from "vue";
import type { App, Component } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

import { patternRoute } from "../src/adapters/route-pattern";
import type { Transport } from "../src/core/types";
import { createSpoar, trackRouter, useAnalytics as injectAnalytics } from "../src/vue/index";
import { fresh, recorder, sent } from "./helpers";

const config = {
  project: "remcostoeten.nl",
  key: "pk_test",
  endpoint: "https://api.example.test/v2/events",
  mode: "production",
  pageviews: false,
} as const;

const mounted: App[] = [];

function mount(component: Component, setup: (app: App) => void) {
  const container = document.createElement("div");
  document.body.append(container);
  const app = createApp(component);
  setup(app);
  app.mount(container);
  mounted.push(app);
  return container;
}

function spoar(transport: Transport) {
  return createSpoar({ ...config, transport });
}

afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount();
  document.body.replaceChildren();
  fresh();
});

const Upgrade = defineComponent({
  name: "Upgrade",
  setup: () => {
    const analytics = injectAnalytics<{ signup: { plan: string } }>();
    return () =>
      h("button", { onClick: () => analytics.track("signup", { plan: "pro" }) }, "Upgrade");
  },
});

describe("vue", () => {
  test("useAnalytics injects the plugin's client", async () => {
    const transport = recorder();
    const container = mount(Upgrade, (app) => app.use(spoar(transport)));
    container.querySelector("button")?.click();
    const client = mounted[0]?.runWithContext(() => injectAnalytics());
    await client?.flush();
    expect(sent(transport).map((event) => [event.name, event.props])).toEqual([
      ["signup", { plan: "pro" }],
    ]);
  });

  test("useAnalytics is a noop outside the plugin and outside setup", async () => {
    const container = mount(Upgrade, () => undefined);
    container.querySelector("button")?.click();
    expect(injectAnalytics().status().endpoint).toBe("");
    expect(await injectAnalytics().flush()).toEqual({ accepted: 0, duplicates: 0, failed: 0 });
  });

  test("the error handler runs the previous handler, then reports the component", async () => {
    const transport = recorder();
    const seen: string[] = [];
    const Crash = defineComponent({
      name: "Crash",
      setup: () => {
        throw new TypeError("setup failed");
      },
      render: () => null,
    });
    mount(Crash, (app) => {
      app.config.errorHandler = (error) => {
        seen.push(error instanceof Error ? error.message : "other");
      };
      app.use(spoar(transport));
    });
    await mounted[0]?.runWithContext(() => injectAnalytics()).flush();
    const [event] = sent(transport);
    expect(seen).toEqual(["setup failed"]);
    expect(event?.name).toBe("error");
    expect(event?.props).toMatchObject({ component: "Crash", info: "setup function" });
  });

  test("trackRouter reports the matched record as the route", async () => {
    const transport = recorder();
    const empty = defineComponent({ render: () => null });
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/", component: empty },
        { path: "/blog/:slug", component: empty },
        { path: "/docs", children: [{ path: ":path(.*)*", component: empty }] },
      ],
    });
    const Root = defineComponent({ render: () => h("main") });
    mount(Root, (app) => app.use(spoar(transport)).use(trackRouter(router)).use(router));
    await router.push("/blog/hello-world");
    await router.push("/docs/a/b");
    await nextTick();
    const client = mounted[0]?.runWithContext(() => injectAnalytics());
    expect(client?.status().route).toBe("/docs/[...path]");
    await client?.flush();
    expect(sent(transport).map((event) => [event.name, event.page.route])).toEqual([
      ["pageview", "/blog/[slug]"],
      ["pageview", "/docs/[...path]"],
    ]);
  });
});

describe("patternRoute", () => {
  test("maps router patterns to route templates", () => {
    expect(patternRoute("/")).toBe("/");
    expect(patternRoute("")).toBe("/");
    expect(patternRoute("/blog/:slug")).toBe("/blog/[slug]");
    expect(patternRoute("/users/:id(\\d+)/:tab?")).toBe("/users/[id]/[tab]");
    expect(patternRoute("/:path(.*)*")).toBe("/[...path]");
    expect(patternRoute("/chapters/:chapters+")).toBe("/chapters/[...chapters]");
    expect(patternRoute("/files/*rest")).toBe("/files/[...rest]");
    expect(patternRoute("/*")).toBe("/[...splat]");
  });
});
