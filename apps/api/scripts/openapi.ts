import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { alerts, apiLinks, discord, mail, smtp, webhook } from "@spoar/engine/alerts";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { memoryBucket } from "@spoar/engine/adapters/replay-bucket";
import { pgliteAccess, pgliteAdapters } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";

import { localApp } from "../src/local-app";
import { githubDirectory } from "../src/modules/members/github";
import { googleConnection } from "../src/modules/seo/google-connection";

const target = join(import.meta.dir, "..", "openapi.json");

/**
 * @name openapiDocument
 * @description The API's OpenAPI 3 document as formatted JSON, built from the route schemas
 * without a database: the stores are created on an empty in-memory PGlite and never queried.
 * Alerts are on with every channel, and the dev widget and members are on, so their routes are
 * documented.
 *
 * @example
 * const json = await openapiDocument();
 */
async function openapiDocument(): Promise<string> {
  const database = new PGlite();
  const clock = fixedClock(new Date("2026-01-01T00:00:00.000Z"));
  const stores = pgliteAccess(database);
  const adapters = pgliteAdapters(database, clock);
  const hasher = webCryptoHasher();
  const app = localApp({
    database,
    clock,
    stores,
    publicLimit: 1,
    queriesPerMinute: 1,
    ingestLimit: 1,
    pipeline: "none",
    widgetReportsPerMinute: 1,
    reads: {
      releases: stores.releases,
      llm: stores.llm,
      live: { waitMs: 0, streamMs: 0 },
    },
    app: {
      docsBase: "https://api.analytics.remcostoeten.nl/v2/openapi",
      replay: {
        bucket: memoryBucket(new Map()),
        index: stores.replays,
        projects: adapters.projects,
        limiter: adapters.limiter,
        hasher,
        clock,
        limits: { perMinute: 1, dailyBytes: 1 },
      },
      anomalies: { store: stores.anomalies, source: stores.anomalySource },
      ops: stores.ops,
      privacy: {
        store: stores.privacy,
        deployment: { hosting: null, database: null, contact: null },
        clock: () => clock.now(),
      },
      seo: {
        send: fetch,
        clock: () => clock.now(),
        google: googleConnection({
          credentials: null,
          client: null,
          store: stores.google,
          secret: "x".repeat(48),
          callbackUrl: "https://api.analytics.remcostoeten.nl/v2/search-console/callback",
          origins: [],
          send: fetch,
          clock: () => clock.now(),
        }),
      },
      alerts: {
        plugin: alerts({
          channels: [mail({ transport: smtp(undefined), from: "a@b.co" }), webhook(), discord()],
        }),
        store: stores.alerts,
        links: apiLinks("https://api.analytics.remcostoeten.nl"),
      },
      github: githubDirectory({ send: fetch, token: null }),
    },
  });
  const response = await app.handle(new Request("http://localhost/v2/openapi/json"));
  const document: unknown = await response.json();
  await database.close();
  return `${JSON.stringify(document, null, 2)}\n`;
}

if (import.meta.main) {
  const json = await openapiDocument();
  if (process.argv.includes("--check")) {
    const current = readFileSync(target, "utf8");
    if (current !== json) {
      console.error("apps/api/openapi.json is stale; run bun run --cwd apps/api openapi");
      process.exit(1);
    }
    console.log("apps/api/openapi.json is current");
  } else {
    writeFileSync(target, json);
    console.log(`Wrote ${target}`);
  }
}
