import { describe, expect, test } from "bun:test";

import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Exit } from "effect";

import { Analytics } from "../src/effect/index";
import { proxyHandler } from "../src/effect/platform";
import { ServerAnalyticsLive } from "../src/effect/server";
import { bodyText, withNativeRuntime } from "./native";

withNativeRuntime();

function upstream(status = 202) {
  const calls: { url: string; headers: Headers; body: string }[] = [];
  async function fetcher(url: string, init: RequestInit) {
    calls.push({ url, headers: new Headers(init.headers), body: bodyText(init) });
    return Response.json({ accepted: 1, duplicates: 0, rejected: [] }, { status });
  }
  return { calls, fetcher };
}

const server = {
  project: "remcostoeten.nl",
  secret: "sk_test",
  endpoint: "https://api.example.test",
};

describe("effect server", () => {
  test("the server layer sends through createServerAnalytics", async () => {
    const { calls, fetcher } = upstream(200);
    const exit = await Effect.runPromiseExit(
      Effect.flatMap(Analytics, (analytics) => analytics.track("checkout", { revenue: 49 })).pipe(
        Effect.provide(ServerAnalyticsLive({ ...server, fetch: fetcher })),
      ),
    );
    expect(Exit.isSuccess(exit)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer sk_test");
    expect(calls[0]?.body).toContain("checkout");
  });

  test("a rejected request does not fail the program", async () => {
    const { fetcher } = upstream(500);
    const exit = await Effect.runPromiseExit(
      Effect.flatMap(Analytics, (analytics) => analytics.track("checkout")).pipe(
        Effect.provide(ServerAnalyticsLive({ ...server, fetch: fetcher })),
      ),
    );
    expect(Exit.isSuccess(exit)).toBe(true);
  });

  test("proxyHandler forwards the request upstream and returns the answer", async () => {
    const { calls, fetcher } = upstream();
    const body = JSON.stringify({ v: 1, sentAt: "2026-09-28T12:00:00.000Z", events: [] });
    const request = new Request("https://remcostoeten.nl/_ra", {
      method: "POST",
      body,
      headers: { origin: "https://remcostoeten.nl", "x-real-ip": "203.0.113.7" },
    });
    const response = await Effect.runPromise(
      proxyHandler({ ...server, fetch: fetcher }).pipe(
        Effect.provideService(
          HttpServerRequest.HttpServerRequest,
          HttpServerRequest.fromWeb(request),
        ),
        Effect.map((answer) => HttpServerResponse.toWeb(answer)),
      ),
    );
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: 1, duplicates: 0, rejected: [] });
    expect(calls[0]?.url).toBe("https://api.example.test/v2/events");
    expect(calls[0]?.body).toBe(body);
    expect(calls[0]?.headers.get("x-visitor-ip")).toBe("203.0.113.7");
  });
});
