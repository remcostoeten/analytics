import type { PGlite } from "@electric-sql/pglite";
import { createEngine, defaultEnrichers, defaultSignals, defaultStages } from "@spoar/engine";
import type { Clock } from "@spoar/engine";
import { memoryLogger } from "@spoar/engine/adapters/memory";
import { pgliteAdapters } from "@spoar/engine/adapters/pglite";
import type { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import type { Nullable } from "@spoar/shared/semantic";

import type { AccessDeps } from "./access/types";
import { createApp } from "./app";
import type { AppOptions } from "./app";
import { openGeo } from "./geo";
import type { GeoSource } from "./geo";
import type { ReadsOptions } from "./modules/reads/guard";

type LocalAppOptions = {
  database: PGlite;
  clock: Clock;
  stores: ReturnType<typeof pgliteAccess>;
  cronSecret?: Nullable<string>;
  sessions?: AccessDeps["sessions"];
  publicLimit?: number;
  queriesPerMinute?: number;
  ingestLimit?: number;
  pipeline?: "default" | "none";
  engineLogs?: boolean;
  widgetReportsPerMinute?: number;
  geo?: GeoSource;
  reads?: Partial<ReadsOptions>;
  app?: Partial<AppOptions>;
};

const defaultPipeline = {
  stages: defaultStages,
  signals: defaultSignals,
  enrichers: defaultEnrichers,
  dimensions: [],
};
const noPipeline = { stages: [], signals: [], enrichers: [], dimensions: [] };

/**
 * @name localApp
 * @description The API on an in-process PGlite database, for tests, the e2e stack and the
 * OpenAPI script: the default pipeline, no geo databases, no sign-in and the given clock.
 * `geo` replaces the empty geo databases, `pipeline: "none"` runs ingest without stages,
 * `engineLogs` writes the engine's log lines to `stores.logs`, `widgetReportsPerMinute` adds the
 * widget module, and `reads` and `app` replace single options. Production wiring lives in
 * `build.ts`.
 *
 * @example
 * const api = localApp({ database, clock, stores, cronSecret: "cron-secret-for-tests" });
 */
export function localApp({
  database,
  clock,
  stores,
  cronSecret = null,
  sessions = async () => null,
  publicLimit = 1000,
  queriesPerMinute = 30,
  ingestLimit = 1000,
  pipeline = "default",
  engineLogs = false,
  widgetReportsPerMinute,
  geo = openGeo([], []),
  reads,
  app,
}: LocalAppOptions) {
  const hasher = webCryptoHasher();
  const adapters = pgliteAdapters(database, clock);
  return createApp({
    engine: (logger) =>
      createEngine(
        {
          ...adapters,
          geo: geo.lookup,
          hasher,
          clock,
          logger,
          ...(engineLogs ? { logs: stores.logs } : {}),
        },
        pipeline === "default" ? defaultPipeline : noPipeline,
        { ipSecret: "x".repeat(48), rateLimit: { limit: ingestLimit, windowSeconds: 60 } },
      ),
    logger: () => memoryLogger(),
    clock: () => clock.now(),
    dashboardOrigin: null,
    docsBase: "https://api.example.test/v2/openapi",
    geo: { city: geo.city, asn: geo.asn, loadMs: geo.loadMs },
    access: { ...stores, sessions, hasher, clock: () => clock.now(), cronSecret },
    reads: {
      store: stores.reads,
      details: stores.details,
      feed: stores.feed,
      speed: stores.speed,
      issues: stores.issues,
      segments: stores.segments,
      live: { waitMs: 50, streamMs: 200 },
      limiter: adapters.limiter,
      hasher,
      ipSecret: "x".repeat(48),
      publicLimit,
      clock: () => clock.now(),
      ...reads,
    },
    query: {
      runner: stores.queries,
      log: stores.queryLog,
      saved: stores.savedQueries,
      limiter: adapters.limiter,
      perMinute: queriesPerMinute,
    },
    annotations: stores.annotations,
    actions: stores.actions,
    insights: stores.insights,
    authHandler: null,
    ...(widgetReportsPerMinute === undefined
      ? {}
      : {
          widget: {
            store: stores.widget,
            logs: stores.logs,
            keys: adapters.projects,
            limiter: adapters.limiter,
            reportsPerMinute: widgetReportsPerMinute,
          },
        }),
    ...app,
  });
}
