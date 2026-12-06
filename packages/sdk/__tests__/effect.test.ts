import { afterEach, describe, expect, test } from "bun:test";

import { Effect, Exit, Logger } from "effect";

import type { Transport } from "../src/core/types";
import { Analytics, AnalyticsLive, reportDefects } from "../src/effect/index";
import { fresh, recorder, sent } from "./helpers";

const config = {
  project: "remcostoeten.nl",
  key: "pk_test",
  endpoint: "https://api.example.test/v2/events",
  mode: "production",
  pageviews: false,
} as const;

function run<A, E>(transport: Transport, program: Effect.Effect<A, E, Analytics>) {
  const warnings: string[] = [];
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel._tag === "Warning") warnings.push(String([message].flat()[0]));
  });
  const exit = Effect.runPromiseExit(
    program.pipe(
      Effect.provide(AnalyticsLive({ ...config, transport })),
      Effect.provide(Logger.replace(Logger.defaultLogger, logger)),
    ),
  );
  return { exit, warnings };
}

afterEach(() => fresh());

describe("effect", () => {
  test("the layer provides the service and flushes when the scope closes", async () => {
    const transport = recorder();
    const { exit } = run(
      transport,
      Effect.flatMap(Analytics, (analytics) => analytics.track("signup", { plan: "pro" })),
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
      Effect.flatMap(Analytics, (analytics) =>
        Effect.zipRight(analytics.track("signup"), analytics.flush()),
      ),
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
