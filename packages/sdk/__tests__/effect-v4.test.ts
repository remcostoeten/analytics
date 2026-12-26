import { afterEach, describe, expect, test } from "bun:test";

import { Effect, Exit, Logger } from "effect-v4";
import { HttpServerRequest, HttpServerResponse } from "effect-v4/http";

import type { Transport } from "../src/core/types";
import { proxyHandler } from "../src/effect/v4/http";
import { Analytics, AnalyticsLive, reportDefects } from "../src/effect/v4/index";
import { ServerAnalyticsLive } from "../src/effect/v4/server";
import { fresh, recorder, sent } from "./helpers";
import { bodyText, withNativeRuntime } from "./native";

const config = {
  project: "remcostoeten.nl",
  key: "pk_test",
  endpoint: "https://api.example.test/v2/events",
  mode: "production",
  pageviews: false,
} as const;

const server = {
  project: "remcostoeten.nl",
  secret: "sk_test",
  endpoint: "https://api.example.test",
};

function run<A, E>(transport: Transport, program: Effect.Effect<A, E, Analytics>) {
  const warnings: string[] = [];
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel === "Warn") warnings.push(String([message].flat()[0]));
  });
  const exit = Effect.runPromiseExit(
    program.pipe(
      Effect.provide(AnalyticsLive({ ...config, transport })),
      Effect.provide(Logger.layer([logger])),
    ),
  );
  return { exit, warnings };
}

function upstream() {
  const calls: { url: string; headers: Headers; body: string }[] = [];
  async function fetcher(url: string, init: RequestInit) {
    calls.push({ url, headers: new Headers(init.headers), body: bodyText(init) });
    return Response.json({ accepted: 1, duplicates: 0, rejected: [] }, { status: 202 });
  }
  return { calls, fetcher };
}

describe("effect 4 browser", () => {
  afterEach(() => fresh());

  test("the layer provides the service and flushes when the scope closes", async () => {
    const transport = recorder();
    const { exit } = run(
      transport,
      Effect.gen(function* () {
        const analytics = yield* Analytics;
        yield* analytics.track("signup", { plan: "pro" });
      }),
    );
    expect(Exit.isSuccess(await exit)).toBe(true);
    expect(sent(transport).map((event) => [event.name, event.props])).toEqual([
      ["signup", { plan: "pro" }],
    ]);
  });

  test("tracking never fails when the transport fails", async () => {
    const transport: Transport = {
      send: async () => ({ ok: false, retry: false, status: 500 }),
    };
    const { exit, warnings } = run(
      transport,
      Analytics.use((analytics) => Effect.andThen(analytics.track("signup"), analytics.flush())),
    );
    expect(Exit.isSuccess(await exit)).toBe(true);
    expect(warnings).toContain("[spoar] flush: 1 events could not be sent");
  });

  test("reportDefects reports a defect and not a typed failure", async () => {
    const transport = recorder();
    const defect = run(transport, reportDefects(Effect.die(new TypeError("broken"))));
    expect(Exit.isFailure(await defect.exit)).toBe(true);
    const failure = run(transport, reportDefects(Effect.fail("not found")));
    expect(Exit.isFailure(await failure.exit)).toBe(true);
    const errors = sent(transport).filter((event) => event.name === "error");
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors[0]?.props)).toContain("broken");
  });
});

describe("effect 4 server", () => {
  withNativeRuntime();

  test("the server layer sends through createServerAnalytics", async () => {
    const { calls, fetcher } = upstream();
    const exit = await Effect.runPromiseExit(
      Analytics.use((analytics) => analytics.track("checkout", { revenue: 49 })).pipe(
        Effect.provide(ServerAnalyticsLive({ ...server, fetch: fetcher })),
      ),
    );
    expect(Exit.isSuccess(exit)).toBe(true);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer sk_test");
    expect(calls[0]?.body).toContain("checkout");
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
