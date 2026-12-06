import { afterEach, describe, expect, test } from "bun:test";

import { render } from "svelte/server";

import type { Analytics } from "../src/core/types";
import { getAnalytics, handleClientError, kitRoute, setAnalytics } from "../src/svelte/index";
import Harness from "./fixtures/harness.svelte";
import { fresh, recorder, sent } from "./helpers";

const config = {
  project: "remcostoeten.nl",
  key: "pk_test",
  endpoint: "https://api.example.test/v2/events",
  mode: "production",
  pageviews: false,
} as const;

function mount(run: () => void, inner?: () => void) {
  return render(Harness, { props: inner ? { run, inner } : { run } }).body;
}

afterEach(() => {
  fresh();
});

describe("svelte", () => {
  test("getAnalytics reads the client from setAnalytics in a child component", async () => {
    const transport = recorder();
    const clients: Analytics[] = [];
    mount(
      () => clients.push(setAnalytics({ ...config, transport })),
      () => {
        const analytics = getAnalytics<{ signup: { plan: string } }>();
        analytics.track("signup", { plan: "pro" });
        clients.push(analytics);
      },
    );
    const [created, read] = clients;
    expect(read).toBe(created);
    await read?.flush();
    expect(sent(transport).map((event) => [event.name, event.props])).toEqual([
      ["signup", { plan: "pro" }],
    ]);
  });

  test("getAnalytics is a noop outside setAnalytics and outside components", async () => {
    const clients: Analytics[] = [];
    mount(() => clients.push(getAnalytics()));
    expect(clients[0]?.status().endpoint).toBe("");
    expect(getAnalytics().status().endpoint).toBe("");
    expect(await getAnalytics().flush()).toEqual({ accepted: 0, duplicates: 0, failed: 0 });
  });

  test("handleClientError reports to the client and returns Kit's message", async () => {
    const transport = recorder();
    const clients: Analytics[] = [];
    mount(() => clients.push(setAnalytics({ ...config, transport })));
    const error = new TypeError("load failed");
    expect(handleClientError({ error, status: 500, message: "Internal Error" })).toEqual({
      message: "Internal Error",
    });
    expect(handleClientError({ error, status: 404, message: "Not Found" })).toEqual({
      message: "Not Found",
    });
    await clients[0]?.flush();
    const errors = sent(transport).filter((event) => event.name === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.props).toMatchObject({ status: 500 });
  });

  test("kitRoute maps route ids to route templates", () => {
    expect(kitRoute("/")).toBe("/");
    expect(kitRoute("/blog/[slug]")).toBe("/blog/[slug]");
    expect(kitRoute("/(app)/blog/[slug=word]")).toBe("/blog/[slug]");
    expect(kitRoute("/(marketing)")).toBe("/");
    expect(kitRoute("/[[lang]]/docs/[...path]")).toBe("/[lang]/docs/[...path]");
    expect(kitRoute("/files/[...rest=path]")).toBe("/files/[...rest]");
    expect(kitRoute(null)).toBeNull();
  });
});
